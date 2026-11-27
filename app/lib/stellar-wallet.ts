import {createMultichainClient} from '@metamask/connect-multichain';
import {Linking} from 'react-native';
import {stellarSessionAddress,stellarSessionCanSign} from './stellar-wallet-session.mjs';

const NETWORK = 'stellar:pubnet';
const PASSPHRASE = 'Public Global Stellar Network ; September 2015';
let clientPromise: ReturnType<typeof createMultichainClient> | undefined;

function getClient() {
  if (!clientPromise) {
    clientPromise = createMultichainClient({
      dapp:{name:'HelixBox Stellar',url:'https://helixboxide.xyz'},
      api:{supportedNetworks:{}},
      mobile:{preferredOpenLink:(url:string)=>Linking.openURL(url)},
    }).catch(error=>{clientPromise=undefined;throw error;});
  }
  return clientPromise;
}

export async function connectStellarWallet(): Promise<string> {
  const client = await getClient();
  await client.connect([NETWORK as never], []);
  const session = await client.provider.getSession();
  const address = stellarSessionAddress(session);
  if (stellarSessionCanSign(session)) return address;
  // The native SDK's default connection requests an empty method list.
  const upgraded = await client.provider.createSession({optionalScopes:{
    [NETWORK]:{accounts:[`${NETWORK}:${address}`],methods:['signAuthEntry'],notifications:[]},
  }} as never);
  if (!stellarSessionCanSign(upgraded)) throw new Error('This MetaMask session did not grant Stellar payment signing');
  return stellarSessionAddress(upgraded);
}

export async function disconnectStellarWallet(): Promise<void> {
  const client = await getClient();
  await client.disconnect([NETWORK as never]);
}

export async function stellarPaymentSigner() {
  const client = await getClient();
  const session = await client.provider.getSession();
  const address = stellarSessionAddress(session);
  if (!stellarSessionCanSign(session)) throw new Error('Reconnect MetaMask in Wallet Settings to approve Stellar payments');
  return {address, async signAuthEntry(authEntry: string, opts?: {networkPassphrase?:string;address?:string}) {
    if ((opts?.networkPassphrase && opts.networkPassphrase !== PASSPHRASE) || (opts?.address && opts.address !== address)) {
      throw new Error('The Stellar signing account or network changed');
    }
    // Use the existing native transport with MetaMask Connect Stellar's SEP-43 RPC shape.
    // https://github.com/MetaMask/connect-stellar/blob/main/src/adapter.ts
    const result = await client.provider.invokeMethod({scope:NETWORK,
      request:{method:'signAuthEntry',params:{authEntry,opts:{address,networkPassphrase:PASSPHRASE}}}} as never) as unknown as
      {signedAuthEntry?:unknown;signerAddress?:unknown;error?:unknown} | null;
    if (result?.error || result?.signerAddress !== address || typeof result.signedAuthEntry !== 'string' || !result.signedAuthEntry) {
      throw new Error('MetaMask did not approve this Stellar payment');
    }
    return {signedAuthEntry:result.signedAuthEntry,signerAddress:address};
  }};
}
