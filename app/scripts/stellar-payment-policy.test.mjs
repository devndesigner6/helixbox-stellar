import assert from 'node:assert/strict';
import test from 'node:test';
import { requireStellarApproval } from '../lib/stellar-payment-policy.mjs';

const url = 'https://manager.example/v2/models/purchases/abc/pay';
const asset = 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75';
const payment = {network:'stellar:pubnet',asset,payTo:'GBX7H2GRCWFPDUGCDGJXUEXE3MYPERWIF5LMFRKYI7Z7CKQH2M56ICOA'};
const job = {id:'abc',state:'quoted',terms:{amount:'10000',expiresAt:200000,payment}};
const requirement = {scheme:'exact',amount:'10000',...payment, maxTimeoutSeconds:40, extra:{memo:'abc',areFeesSponsored:true}};
const challenge = {x402Version:2,resource:{url},accepts:[requirement]};

test('only signs the Mainnet sponsored authorization shown in the approved quote',()=>{
  assert.equal(requireStellarApproval(job,challenge,url,100000),requirement);
  for (const change of [{network:'stellar:testnet'},{amount:'10001'},{payTo:'other'},{asset:'other'},{scheme:'upto'},
    {extra:{...requirement.extra,memo:'other'}},{extra:{...requirement.extra,areFeesSponsored:false}}]) {
    assert.throws(()=>requireStellarApproval(job,{...challenge,accepts:[{...requirement,...change}]},url,100000));
  }
  assert.throws(()=>requireStellarApproval(job,{...challenge,resource:{url:`${url}/other`}},url,100000));
  assert.throws(()=>requireStellarApproval(job,challenge,url,200001));
});
