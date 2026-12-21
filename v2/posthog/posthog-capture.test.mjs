import test from "node:test";
import assert from "node:assert/strict";
import {createPostHogCapture} from "./posthog-capture.mjs";
const ANON="f144692a-d707-4bda-b203-1c28ff8a0975";
const config={enabled:true,host:"https://us.i.posthog.com",projectToken:"phc_not_a_real_token",
  readVerifiedConsent:async()=>({choice:"accepted",version:1,expiresAt:Date.now()+60000,anonymousId:ANON})};
const input={context:{neverForward:"sensitive context"},name:"screen_view",properties:{screen:"landing"}};
test("disabled by default, invalid hosts/token fail closed",async()=>{
  let calls=0;const fetchImpl=async()=>{calls++;};
  for(const opt of [{enabled:false},{enabled:"true"},{host:"https://us.i.posthog.com.evil.test"},{host:"https://us.i.posthog.com/"},{host:"https://eu.i.posthog.com:443"},{projectToken:"phx_nope"}]) {
    assert.deepEqual(await createPostHogCapture({...config,...opt,fetchImpl})(input),{status:"disabled"});
  }
  assert.equal(calls,0);
});
test("cannot send legacy, declined, expired, client-supplied or account consent",async()=>{
  const expired=Date.now()-1;
  const fetchImpl=()=>assert.fail("network never reached");
  for(const values of [null,{choice:"declined"},{version:2},{expiresAt:expired},{anonymousId:"account-id"}]){
    const readVerifiedConsent=async()=>values===null ? null : {...await config.readVerifiedConsent(),...values};
    const capture=createPostHogCapture({...config,readVerifiedConsent,fetchImpl});
    assert.equal((await capture({...input,consent:await config.readVerifiedConsent()})).status,"consent_required");
  }
});
test("only exact event schemas can proceed",async()=>{
  const readVerifiedConsent=()=>assert.fail("invalid events cannot even read consent");
  const capture=createPostHogCapture({...config,readVerifiedConsent,fetchImpl:()=>assert.fail("no fetch")});
  for(const invalid of [{name:"$pageview"},{properties:{screen:"landing",email:"example@example.test"}},{properties:{screen:"https://example.com/draft"}},{properties:{get screen(){throw Error("unsafe");}}}]) {
    assert.equal((await capture({...input,...invalid})).status,"event_rejected");
  }
});
test("wire body includes only approved enums, rotating pseudonym and fixed options",async()=>{
  let count=0;
  const capture=createPostHogCapture({...config,host:"https://eu.i.posthog.com",fetchImpl:async(url,init)=>{
    count++;
    assert.equal(url,"https://eu.i.posthog.com/i/v1/analytics/events");assert.equal(init.redirect,"error");
    assert.equal(init.headers["PostHog-Attempt"],"1");assert.equal(init.headers["User-Agent"],"FakeNewsPrankCapture/0.1");
    const body=JSON.parse(init.body);const [event]=body.batch;
    assert.equal(body.batch.length,1);assert.equal(event.event,"screen_view");assert.equal(event.distinct_id,ANON);
    assert.notEqual(event.uuid,ANON);assert.notEqual(event.uuid,init.headers["PostHog-Request-Id"]);
    assert.equal(event.timestamp,body.created_at);
    assert.deepEqual(event.options,{process_person_profile:false});
    assert.deepEqual(event.properties,{screen:"landing",$geoip_disable:true});
    assert.doesNotMatch(init.body,/sensitive context|example\.test|user_id/);
    return Response.json({results:{[event.uuid]:{result:"ok"}}});
  }});
  assert.deepEqual(await capture(input),{status:"provider_acknowledged"});
  assert.equal(count,1);
});
test("non-ack responses not accepted, and timeout bounds both consent and provider",async()=>{
  for (const response of [new Response(null,{status:302}),new Response(null,{status:503}),Response.json({results:{}})]) {
    assert.equal((await createPostHogCapture({...config,fetchImpl:async()=>response})(input)).status,"not_accepted");
  }
  const hangs=()=>new Promise(()=>{});
  assert.equal((await createPostHogCapture({...config,timeoutMs:15,fetchImpl:hangs})(input)).status,"timed_out");
  assert.equal((await createPostHogCapture({...config,timeoutMs:15,readVerifiedConsent:hangs,fetchImpl:()=>assert.fail("no fetch")})(input)).status,"timed_out");
});
