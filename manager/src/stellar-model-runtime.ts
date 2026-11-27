import {HTTPFacilitatorClient} from '@x402/core/server';
import {createStellarPaymentConfig} from './stellar-payment-config.ts';

export function readStellarModelRuntime(env: Record<string,string|undefined>, durable: boolean) {
  if (env.MODEL_ENABLE_PAYMENTS !== 'true') return null;
  if (!durable) throw new Error('Stellar checkout requires verified durable storage');
  if (env.STELLAR_NETWORK !== 'stellar:pubnet') throw new Error('Model checkout requires Stellar Mainnet');
  const config = createStellarPaymentConfig(env);
  const maxAmount = env.MODEL_MAX_PAYMENT_STROOPS ?? '';
  if (!/^[1-9][0-9]{4,7}$/.test(maxAmount) || BigInt(maxAmount) > 10000000n) {
    throw new Error('Set MODEL_MAX_PAYMENT_STROOPS to an explicit USDC cap between 10000 and 10000000 stroops');
  }
  if (!env.OPENROUTER_API_KEY?.trim() || (env.MODEL_DATA_KEY?.length ?? 0) < 32) {
    throw new Error('Stellar checkout requires the OpenRouter key and a dedicated model data key');
  }
  const apiKey = env.STELLAR_FACILITATOR_API_KEY?.trim();
  if (!apiKey) throw new Error('Set the server-side Stellar facilitator API key');
  const headers = {Authorization:`Bearer ${apiKey}`};
  // OpenZeppelin Relayer authenticates each x402 route with a backend-only bearer key.
  // https://docs.openzeppelin.com/relayer/guides/stellar-x402-facilitator-guide#x402-express-example
  const facilitator = new HTTPFacilitatorClient({url:config.facilitatorUrl, timeoutMs:20000,
    createAuthHeaders:async()=>({verify:headers,settle:headers,supported:headers})});
  return {config,maxAmount,facilitator};
}
