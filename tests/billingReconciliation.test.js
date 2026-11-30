import test from 'node:test';
import assert from 'node:assert/strict';
import {createBillingReconciliationService} from '../services/billingReconciliationService.js';
import {createBillingService} from '../services/billingService.js';
const monthly='11111111-1111-4111-8111-111111111111',yearly='22222222-2222-4222-8222-222222222222';
const config={environment:'sandbox',products:{monthly,yearly}};
const subscription=(changes={})=>({id:'33333333-3333-4333-8333-333333333333',customer_id:'44444444-4444-4444-8444-444444444444',
 customer:{id:'44444444-4444-4444-8444-444444444444',external_id:'owner'},product_id:monthly,status:'active',amount:499,currency:'usd',recurring_interval:'month',
 current_period_start:'2026-11-01T00:00:00Z',current_period_end:'2026-12-01T00:00:00Z',created_at:'2026-11-01T00:00:00Z',modified_at:'2026-11-29T00:00:00Z',cancel_at_period_end:false,...changes});

test('reconciliation uses authenticated owner and stable event identity; concurrent requests share the provider read',async()=>{
 const calls=[],events=[];
 const service=createBillingReconciliationService({getConfig:()=>config,listSubscriptions:async query=>{calls.push(query);return{items:[subscription()]};},processEvent:async event=>events.push(event)});
 await Promise.all([service.reconcile('owner'),service.reconcile('owner')]);
 assert.equal(calls.length,1);assert.equal(calls[0].external_customer_id,'owner');assert.equal(events.length,1);
 await service.reconcile('owner');assert.equal(events[0].deliveryId,events[1].deliveryId);
 assert.equal(events[0].event.data.customer.external_id,'owner');assert.equal(events[0].event.type,'subscription.updated');
});

test('provider permission errors, wrong owners and malformed periods never grant entitlement',async()=>{
 for(const listSubscriptions of [async()=>{throw{status:403,message:'private-provider-data'};},async()=>({items:[subscription({customer:{id:'44444444-4444-4444-8444-444444444444',external_id:'other'}})]}),async()=>({items:[subscription({current_period_end:null})]})]){
  let writes=0;const service=createBillingReconciliationService({getConfig:()=>config,listSubscriptions,processEvent:async()=>writes++});
  await assert.rejects(service.reconcile('owner'));assert.equal(writes,0);
 }
});

test('empty provider results and unrelated products do not manufacture a subscription',async()=>{
 let writes=0;
 const service=createBillingReconciliationService({getConfig:()=>config,listSubscriptions:async()=>({items:[subscription({product_id:'55555555-5555-4555-8555-555555555555'})]}),processEvent:async()=>writes++});
 assert.deepEqual(await service.reconcile('owner'),{reconciled:0});assert.equal(writes,0);
});

test('billing reconciliation rejects client ownership or checkout claims before any provider access',async()=>{
 let calls=0;const service=createBillingService({Users:{findOne:()=>({select:async()=>({userId:'owner'})})},reconciliation:{reconcile:async user=>{calls++;assert.equal(user,'owner');return{reconciled:0};}}});
 for(const body of [{userId:'other'},{checkoutId:'forged'},{proActive:true}])await assert.rejects(service.reconcile('owner',body),{statusCode:400});
 assert.equal(calls,0);await service.reconcile('owner',{});assert.equal(calls,1);
});
