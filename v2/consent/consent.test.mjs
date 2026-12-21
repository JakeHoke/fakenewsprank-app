import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createConsent,STORAGE_KEY,POLICY_VERSION} from "./consent.mjs";
function fixture(initial=null) {
  let persisted=initial, initialized=0, stopped=0;
  const captured=[];
  const storage={
    getItem:key=>(assert.equal(key,STORAGE_KEY),persisted),
    setItem:(key,value)=>{assert.equal(key,STORAGE_KEY);persisted=value;},
    removeItem:()=>{persisted=null;},
  };
  const options={storage,createAdapter:()=>{initialized++;return {send:(...args)=>captured.push(args),stop:()=>stopped++};}};
  return {options,storage,captured,statistics:()=>[initialized,stopped]};
}
const event=["screen_view",{screen:"landing"}];
test("off by default: missing, corrupt, wrong version, extra fields, or read failure",()=>{
  for(const value of [null,"{bad",JSON.stringify({version:POLICY_VERSION-1,choice:"accepted"}),JSON.stringify({version:POLICY_VERSION,choice:"accepted",email:"private"})]) {
    const f=fixture(value);const c=createConsent(f.options);
    assert.equal(c.refresh(),"unknown");assert.equal(c.track(...event),false);assert.deepEqual(f.statistics(),[0,0]);
  }
  const f=fixture();f.storage.getItem=()=>{throw new Error("blocked");};
  assert.equal(createConsent(f.options).track(...event),false);assert.deepEqual(f.statistics(),[0,0]);
});
test("accept persists without starting adapter; tested events explicitly allowed",()=>{
  const f=fixture();const c=createConsent(f.options);
  assert.equal(c.choose("accepted"),true);assert.deepEqual(f.statistics(),[0,0]);
  const reload=createConsent(f.options);
  for (const data of [{screen:"https://x.test"}, {screen:"landing",email:"person@example.test"}, {screen:"landing",prompt:"draft"}, {}]) assert.equal(reload.track(event[0],data),false);
  assert.equal(reload.track("$pageview",{screen:"landing"}),false);
  assert.equal(reload.track("screen_view",{get screen(){throw Error("not safe");}}),false);
  assert.deepEqual(f.statistics(),[0,0]);assert.ok(reload.track(...event));
  assert.deepEqual(f.captured,[event]);assert.deepEqual(f.statistics(),[1,0]);
});
test("decline/withdraw stops tracking across reloaded or already-open instances",()=>{
  const f=fixture();const c=createConsent(f.options);const other=createConsent(f.options);
  assert.ok(c.choose("declined"));assert.equal(c.track(...event),false);
  assert.ok(c.choose("accepted"));assert.ok(c.track(...event));
  assert.ok(other.choose("declined"));assert.equal(c.track(...event),false);
  assert.deepEqual(f.statistics(),[1,1]);assert.equal(createConsent(f.options).refresh(),"declined");
});
test("storage refusing writes prevents acceptance and stops an active adapter",()=>{
  const f=fixture();const c=createConsent(f.options);
  f.storage.setItem=()=>{};
  assert.equal(c.choose("accepted"),false);assert.equal(c.track(...event),false);
  const existing=fixture(JSON.stringify({version:POLICY_VERSION,choice:"accepted"}));const tab=createConsent(existing.options);
  assert.ok(tab.track(...event));existing.storage.setItem=()=>{throw Error("blocked");};
  assert.equal(tab.choose("declined"),false);assert.equal(tab.track(...event),false);assert.deepEqual(existing.statistics(),[1,1]);
});
test("preview includes both controls and has no production provider code",async()=>{
  const read=name=>readFile(new URL(name,import.meta.url),"utf8");
  const site=await read("index.html");const controls=await read("controls.mjs");const policy=await read("cookie-policy.html");
  assert.match(site,/>Accept analytics<\/button>/);assert.match(site,/>Decline analytics<\/button>/);
  assert.doesNotMatch(site+controls,/posthog|fetch\(|sendBeacon|https?:\/\//i);
  assert.match(policy,/Staging only/);assert.match(policy,/Change your analytics choice/);
});
