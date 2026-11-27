import {test, expect} from 'bun:test';
import {Database} from 'bun:sqlite';
import {createModelApp} from '../src/model-app.ts';
import {createStellarPaymentConfig} from '../src/stellar-payment-config.ts';
import {decodePaymentRequiredHeader, encodePaymentSignatureHeader} from '@x402/core/http';

const config = createStellarPaymentConfig({STELLAR_NETWORK:'stellar:pubnet',
  STELLAR_PAY_TO:'GBX7H2GRCWFPDUGCDGJXUEXE3MYPERWIF5LMFRKYI7Z7CKQH2M56ICOA', STELLAR_FACILITATOR_URL:'https://facilitator.example'});

test('Stellar manager exposes catalog but refuses purchases until the integration is verified', async () => {
  let providerCalls = 0;
  const app = createModelApp({db:new Database(':memory:'),apiKey:'fixture',dataKey:'fixture',config,enabled:true,durable:true,
    authenticate:()=> 'owner', fetcher:async()=>{providerCalls++; return Response.json({data:[{id:'lab/text',architecture:{output_modalities:['text']}}]});}});
  const catalog = await (await app.request('/v2/models')).json();
  expect(catalog.paymentsEnabled).toBe(false);
  expect(catalog.paymentMode).toBe('unavailable');
  const callsBefore = providerCalls;
  const response = await app.request('/v2/models/quotes',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
  expect(response.status).toBe(503);
  expect(providerCalls).toBe(callsBefore);
  expect((await app.request('/v2/models/mandates',{method:'POST',body:'{}'})).status).toBe(404);
});

for (const outcome of ['completed', 'settlement_uncertain', 'refund_due'] as const) {
  test(`Stellar checkout preserves ${outcome} on restart without settling again`, async () => {
    let db = new Database(':memory:');
    const events: string[] = [];
    const options = {
      apiKey:'fixture', dataKey:'fixture', config, enabled:true, durable:true,
      authenticate:() => 'owner',
      facilitator: {
        async getSupported() { return { kinds:[{x402Version:2,scheme:'exact',network:config.network,extra:{feePayer:config.payTo}}],extensions:[],signers:{}}; },
        async verify() { return {isValid:true,payer:config.payTo}; },
        async settle() {
          events.push('settlement');
          return {success:outcome!=='settlement_uncertain',transaction:outcome==='settlement_uncertain'?'':'fixture-tx',network:config.network,payer:config.payTo};
        },
      },
      fetcher: (async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          events.push('generation');
          if (outcome === 'refund_due') return Response.json({error:'Unavailable'}, {status:503});
          return Response.json({id:'fixture-result',choices:[{message:{content:'Useful provider output'},finish_reason:'stop'}],usage:{cost:0.0002}});
        }
        const pricing = {prompt:'0.000001',completion:'0.000002'};
        return Response.json(String(url).includes('/endpoints')
          ? {data:{endpoints:[{tag:'lab', status:0, pricing, supported_parameters:['max_tokens']}]}}
          : {data:[{id:'lab/code',name:'Code',architecture:{output_modalities:['text']},endpoints:['/api/v1/chat/completions'],pricing}]});
      }) as typeof fetch,
    };
    try {
      const app = createModelApp({...options,db});
      await app.ready;
      const quote = await app.request('/v2/models/quotes', {method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({modelId:'lab/code',kind:'chat',prompt:'Explain this',consent:true})});
      expect(quote.status).toBe(201);
      const job = await quote.json();
      const path = `/v2/models/purchases/${job.id}`;
      const challenge = await app.request(`${path}/pay`, {method:'POST'});
      expect(challenge.status).toBe(402);
      expect(events).toEqual([]);
      const required = decodePaymentRequiredHeader(challenge.headers.get('payment-required')!);
      const signed = encodePaymentSignatureHeader({x402Version:2,resource:required.resource,accepted:required.accepts[0],
        payload:{transaction:Buffer.from('local synthetic transaction').toString('base64')}});
      const submit = {method:'POST',headers:{'payment-signature':signed}};
      expect((await (await app.request(`${path}/pay`,submit)).json()).state).toBe(outcome);

      const snapshot = db.serialize();
      db.close();
      db = Database.deserialize(snapshot);
      const restarted = createModelApp({...options,db});
      await restarted.ready;
      const replay = await (await restarted.request(`${path}/pay`,submit)).json();
      expect(replay.state).toBe(outcome);
      expect(replay.result?.text ?? null).toBe(outcome==='completed'?'Useful provider output':null);
      expect(replay.transaction).toBe(outcome==='settlement_uncertain'?null:'stellar:pubnet:fixture-tx');
      expect(events).toEqual(outcome==='settlement_uncertain'?['settlement']:['settlement','generation']);
    } finally { db.close(); }
  });
}
