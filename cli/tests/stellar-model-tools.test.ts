import test from 'node:test';
import assert from 'node:assert/strict';
import {createModelToolClient, MODEL_TOOL_DEFINITIONS} from '../src/ai/model-tools.ts';

test('does not expose or execute legacy delegated purchase tools during the Stellar migration', async () => {
  assert.deepEqual(MODEL_TOOL_DEFINITIONS.map(tool => tool.name), ['helixbox_model_catalog','helixbox_model_quote','helixbox_model_status']);
  let calls = 0;
  const client = createModelToolClient(() => ({managerUrl:'https://example.test',password:'paired'}), async () => {
    calls++; return Response.json({});
  });
  await assert.rejects(client.call('helixbox_model_purchase', {purchaseId:'anything'}), /unknown|unavailable/i);
  assert.equal(calls,0);
});

test('the agent prepares a phone approval and retrieves the same result without posting a payment', async () => {
  const id='9cb64703-5d85-4c0d-b001-25a62ca1596a';
  const calls: string[]=[];
  const client=createModelToolClient(()=>({managerUrl:'https://example.test',password:'paired'}),async(url,init)=>{
    calls.push(`${init?.method} ${new URL(String(url)).pathname}`);
    if(init?.method==='POST'){
      assert.equal(JSON.parse(String(init.body)).source,'agent');
      assert.equal(new Headers(init.headers).has('payment-signature'),false);
      return Response.json({id,state:'quoted'});
    }
    return Response.json({id,state:'completed',result:{kind:'chat',text:'paid result'}});
  });
  assert.deepEqual(await client.call('helixbox_model_quote',{modelId:'lab/code',kind:'chat',prompt:'Review this'}),{id,state:'quoted'});
  assert.deepEqual(await client.call('helixbox_model_status',{purchaseId:id}),{id,state:'completed',result:{kind:'chat',text:'paid result'}});
  assert.deepEqual(calls,['POST /v2/models/quotes',`GET /v2/models/purchases/${id}`]);
});
