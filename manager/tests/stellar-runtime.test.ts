import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Keypair} from '@stellar/stellar-sdk';
import {readStellarModelRuntime} from '../src/stellar-model-runtime.ts';

const env = {
  MODEL_ENABLE_PAYMENTS: 'true',
  STELLAR_NETWORK: 'stellar:pubnet',
  STELLAR_PAY_TO: Keypair.random().publicKey(),
  STELLAR_FACILITATOR_URL: 'https://channels.openzeppelin.com/x402',
  STELLAR_FACILITATOR_API_KEY: 'fixture',
  MODEL_DATA_KEY: 'a'.repeat(32),
  OPENROUTER_API_KEY: 'fixture',
  MODEL_MAX_PAYMENT_STROOPS: '100000',
};

test('disabled runtime does not require credentials or durable storage', () => {
  assert.equal(readStellarModelRuntime({}, false), null);
});

test('live checkout refuses unverified storage, Testnet and a missing cap', () => {
  assert.throws(() => readStellarModelRuntime(env, false), /durable/);
  assert.throws(() => readStellarModelRuntime({...env,STELLAR_NETWORK:'stellar:testnet'}, true), /Mainnet/);
  assert.throws(() => readStellarModelRuntime({...env,MODEL_MAX_PAYMENT_STROOPS:''}, true), /cap/);
});

test('wires Mainnet USDC and the explicit cap', () => {
  const runtime = readStellarModelRuntime(env, true);
  assert.equal(runtime?.config.network, 'stellar:pubnet');
  assert.equal(runtime?.config.asset, 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75');
  assert.equal(runtime?.maxAmount, '100000');
});
