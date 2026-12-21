import test from "node:test";
import assert from "node:assert/strict";
import worker,{createApp} from "../worker.mjs";
import {CONSENT_COOKIE} from "./server-consent.mjs";
import {POLICY_VERSION} from "./consent.mjs";

const origin="https://app.example.test";
const request=(method="GET",opts={})=>new Request(origin+"/cookie-settings",{method,...opts});
const submit=(choice,token,overrides={})=>request("POST",{
  body:"choice="+choice,
  headers:{"Content-Type":"application/x-www-form-urlencoded",Origin:origin,...(token?{Cookie:token}:{}),...overrides},
});
function storeFixture() {
  const records=new Map();
  return {
    records,
    read:async token=>records.get(token),
    save:async ({token,choice,version,ttlSeconds})=>{
      if(token) records.delete(token);
      const next={token:crypto.randomUUID().replaceAll("-",""),choice,version,expiresAt:Date.now()+ttlSeconds*1000};
      records.set(next.token,next);
      return next;
    },
  };
}
function toRequestCookie(response) {
  const header=response.headers.get("set-cookie");
  assert.match(header,/^__Host-fnp_consent=[A-Za-z0-9_-]{32,128}; Max-Age=\d+; Path=\/; Secure; HttpOnly; SameSite=Strict$/);
  assert.doesNotMatch(header,/Domain|accepted|declined|version/i);
  return header.split(";")[0];
}

test("anonymous visitor gets an equal button form in first-response HTML",async()=>{
  const app=createApp({consentStore:storeFixture()});
  const reply=await app(request());const html=await reply.text();
  assert.equal(reply.status,200);
  assert.match(html,/<form class="consent-choices" method="post" action="\/cookie-settings">/);
  assert.match(html,/<button name="choice" value="accepted">Accept analytics<\/button><button name="choice" value="declined">Decline analytics<\/button>/);
  assert.doesNotMatch(html,/<script/);
  assert.match(reply.headers.get("content-security-policy"),/form-action 'self'/);
  assert.equal(reply.headers.get("referrer-policy"),"same-origin");
  assert.match(reply.headers.get("cache-control"),/no-store/);
  assert.equal(await (await app(request("HEAD"))).text(),"");
});
test("accept persists across refresh and decline revokes prior token",async()=>{
  const store=storeFixture();
  const app=createApp({consentStore:store});
  const accepted=await app(submit("accepted"));
  assert.equal(accepted.status,303);
  assert.equal(accepted.headers.get("location"),"/cookie-settings");
  const acceptedCookie=toRequestCookie(accepted);
  const get=async token=>(await app(request("GET",{headers:{Cookie:token}}))).text();
  assert.match(await get(acceptedCookie),/Your saved choice: Accepted/);
  const declined=await app(submit("declined",acceptedCookie));
  assert.equal(declined.status,303);
  const declinedCookie=toRequestCookie(declined);
  assert.notEqual(acceptedCookie,declinedCookie);
  assert.match(await get(declinedCookie),/Your saved choice: Declined/);
  assert.match(await get(acceptedCookie),/no current analytics preference/);
  assert.equal(store.records.size,1);
});
test("cross-origin, null-origin, form pollution, large or malformed body fail closed",async()=>{
  const store={read:()=>null,save:()=>assert.fail("invalid write reached adapter")};
  const app=createApp({consentStore:store});
  for(const Origin of ["https://evil.test","null","https://fakenewsprank.com",""]) assert.equal((await app(submit("accepted",null,{Origin}))).status,403);
  for(const choice of ["accepted&choice=declined","unknown","accepted&next=evil","x".repeat(200)]) assert.equal((await app(submit(choice))).status,400);
  assert.equal((await app(submit("accepted",null,{"Content-Type":"text/plain"}))).status,400);
  assert.equal((await app(request("DELETE"))).status,405);
});
test("default worker sets no cookies; stale/unavailable adapters never show acceptance",async()=>{
  const disabled=await worker.fetch(request());assert.equal(disabled.headers.get("set-cookie"),null);assert.doesNotMatch(await disabled.text(),/<form/);
  assert.equal((await worker.fetch(submit("accepted"))).status,503);
  const token=CONSENT_COOKIE+"="+"X".repeat(32);
  const get=request("GET",{headers:{Cookie:token}});
  const expired=Date.now()-1;
  for(const record of [{expiresAt:Date.now()+100000,version:POLICY_VERSION+1,choice:"accepted"}, {expiresAt:expired,version:POLICY_VERSION,choice:"accepted"}]) {
    const app=createApp({consentStore:{read:async()=>record,save:()=>{throw Error();}}});
    assert.match(await (await app(get)).text(),/defaults to off/);
    const failed=await app(submit("declined",token));assert.equal(failed.status,503);assert.match(failed.headers.get("set-cookie"),/Max-Age=0/);
  }
  const app=createApp({consentStore:{read:()=>{throw Error();},save:()=>{throw Error();}}});
  const broken=await app(get);assert.equal(broken.status,503);assert.doesNotMatch(await broken.text(),/saved choice: Accepted/);
});
