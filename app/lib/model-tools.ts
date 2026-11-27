import AsyncStorage from '@react-native-async-storage/async-storage';
import {formatStellarUSDC} from './stellar-amount.mjs';
import {requireStellarApproval} from './stellar-payment-policy.mjs';
import {decodePaymentRequiredHeader,encodePaymentSignatureHeader} from '@x402/core/http';
import {ExactStellarScheme} from '@x402/stellar/exact/client';
import {stellarPaymentSigner} from './stellar-wallet';

export type ModelKind = 'chat' | 'image' | 'voice';
export interface ToolModel {
  id:string; name:string; kind:ModelKind; description:string; contextLength:number;
  pricing:Record<string,string>; voices:string[]; inputModalities:string[]; outputModalities:string[];
}
export interface ModelCatalog {models:ToolModel[];configured:boolean;paymentsEnabled:boolean;generationStatus:string;fetchedAt:number;warnings:string[]}
export interface ModelPurchase {
  id:string;state:string;terms:{modelId:string;kind:ModelKind;amount:string;expiresAt:number;provider:string;markupBps:number;limits:Record<string,unknown>;
    payment?:{network:string;asset:string;payTo:string};requestedByAgent?:boolean};
  reviewPrompt?:string;
  transaction:string|null;error:string|null;commitmentId?:string|null;channelId?:string|null;
  result:{kind:ModelKind;text?:string;base64?:string;mediaType?:string;generationId:string|null;providerCost:number|null}|null;
}
export const MODEL_MANAGER_URL = process.env.EXPO_PUBLIC_MANAGER_URL || 'https://helixbox-stellar-manager-43f4.onrender.com';
const MANAGER=MODEL_MANAGER_URL;
export function formatUSDC(amount:string):string {
  return formatStellarUSDC(amount);
}
export async function modelRequest<T>(path:string,password?:string,body?:unknown):Promise<T> {
  if (!MANAGER) throw new Error('Configure a separate Stellar manager before using model tools');
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),30000);
  try {
  const response = await fetch(`${MANAGER}/v2/models${path}`,{
    method:body===undefined?'GET':'POST',
    signal:controller.signal,
    headers:{Accept:'application/json',...(password?{Authorization:`Bearer ${password}`} :{}),...(body===undefined?{}:{'Content-Type':'application/json'})},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),
  });
  const data=await response.json().catch(()=>null);
  if(controller.signal.aborted) throw new Error('Model request timed out');
  if(!response.ok) throw new Error(typeof data?.error==='string'?data.error:`Model service unavailable (${response.status})`);
  return data as T;
  } catch(error) {
    if(controller.signal.aborted) throw new Error('Model request timed out. Check the existing purchase or mandate status before trying again.');
    throw error;
  } finally { clearTimeout(timeout); }
}
export async function payForModelCall(job:ModelPurchase,password:string,isCurrent:()=>boolean):Promise<ModelPurchase> {
  if (!/^[a-f0-9-]{36}$/.test(job.id)) throw new Error('Invalid model purchase');
  const url = `${MANAGER}/v2/models/purchases/${job.id}/pay`;
  if (new URL(url).protocol !== 'https:') throw new Error('Stellar payments require an HTTPS manager');
  const headers = {Authorization:`Bearer ${password}`,Accept:'application/json'};
  const response = await fetch(url,{method:'POST',headers});
  if (response.ok) return await response.json();
  const challengeHeader = response.headers.get('payment-required');
  if (response.status !== 402 || !challengeHeader) throw new Error('The manager could not prepare the Stellar payment. Refresh the purchase first.');
  const challenge = decodePaymentRequiredHeader(challengeHeader);
  const requirement = requireStellarApproval(job,challenge,url);
  const signer = await stellarPaymentSigner();
  const rpc = process.env.EXPO_PUBLIC_STELLAR_RPC_URL;
  const payment = await new ExactStellarScheme(signer,rpc?{url:rpc}:undefined).createPaymentPayload(2,requirement);
  if (!isCurrent() || job.terms.expiresAt <= Date.now()) throw new Error('The workspace changed or the quote expired. No payment was submitted.');
  const submitted = await fetch(url,{method:'POST',headers:{...headers,
    ...(job.terms.requestedByAgent?{'x-helixbox-reviewed':'true'}:{}),
    'payment-signature':encodePaymentSignatureHeader({...payment,resource:challenge.resource,accepted:requirement})}});
  if (!submitted.ok) throw new Error('Payment status could not be confirmed. Refresh this purchase before trying again.');
  return await submitted.json();
}
export const activeModelPurchase = {
  get:(code:string)=>AsyncStorage.getItem(`helixbox:model-purchase:${code}`),
  set:(code:string,id:string)=>AsyncStorage.setItem(`helixbox:model-purchase:${code}`,id),
};
