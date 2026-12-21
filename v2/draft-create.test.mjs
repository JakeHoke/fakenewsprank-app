import test from "node:test";
import assert from "node:assert/strict";
import worker,{createApp} from "./worker.mjs";

const origin="https://app.example.test";
const authorization=request=>request.headers.get("x-demo") === "alice" ? {uid:"alice"} :
  request.headers.get("x-demo") === "bob" ? {uid:"bob"} : null;
function post(body="title=Local+Parody&story=First+paragraph",opts={}) {
  return new Request(origin+"/create",{method:"POST",body,headers:{
    "Content-Type":"application/x-www-form-urlencoded",Origin:origin,"x-demo":"alice",...opts,
  }});
}
const get=(path="/create",who="alice")=>new Request(origin+path,{headers:{"x-demo":who}});

test("default/unwired app refuses writes and signed-out form isn't shown",async()=>{
  const receiver=()=>assert.fail("unauthenticated write");
  const app=createApp({authenticate:authorization,writeDraft:receiver});
  assert.equal((await worker.fetch(post())).status,503);
  assert.doesNotMatch(await (await createApp({authenticate:authorization})(get())).text(),/<form/);
  assert.equal((await createApp({authenticate:authorization})(post())).status,503);
  assert.equal((await app(get("/create",""))).headers.get("location"),"/login");
  const login=await app(post(undefined,{"x-demo":""}));
  assert.equal(login.status,303);
  assert.equal(login.headers.get("location"),"/login");
});
test("accepts native form and redirects to private review of synthetic saved draft",async()=>{
  const rows=new Map();const seen=[];
  const app=createApp({authenticate:authorization,
    writeDraft:async data=>{ seen.push(data);const row={id:"fresh-draft",...data};rows.set(row.id,row);return row; },
    readArticle:async (uid,id)=>rows.get(id) ?? null,
  });
  const page=await app(get());
  assert.equal(page.status,200);
  assert.match(page.headers.get("content-security-policy"),/form-action 'self'/);
  const html=await page.text();
  assert.match(html,/<form[^>]+method="post" action="\/create"/);
  assert.match(html,/name="title" required maxlength="120"/);
  assert.match(html,/name="story" rows="8" required maxlength="3000"/);
  assert.doesNotMatch(html,/<script/);
  const saved=await app(post(new URLSearchParams({title:" <b>Local parody</b> ",story:"First <story>\r\nSecond"})));
  assert.equal(saved.status,303);
  assert.equal(saved.headers.get("location"),"/edit?id=fresh-draft");
  assert.match(saved.headers.get("cache-control"),/private, no-store/);
  assert.equal(await saved.text(),"");
  assert.deepEqual(seen,[{authorUid:"alice",status:"draft",title:"<b>Local parody</b>",body:"First <story>\nSecond"}]);
  const draft=await app(get(saved.headers.get("location")));
  assert.match(await draft.text(),/&lt;story&gt;/);
  assert.equal((await app(get("/edit?id=fresh-draft","bob"))).status,404);
});
test("rejects foreign or absent Origin before auth, and rejects oversized or smuggled inputs",async()=>{
  let authCount=0;
  const app=createApp({authenticate:r=>(authCount++,authorization(r)),writeDraft:()=>assert.fail("invalid write")});
  for (const Origin of ["https://evil.test","null",""]) assert.equal((await app(post(undefined,{Origin}))).status,403);
  assert.equal(authCount,0);
  for(const [body,code] of [
    ["title=A&story=B&authorUid=another",400],["title=A&story=B&status=published",400],
    ["title=A&story=B&title=C",400],["title=A&story=",400],["title=A%0AB&story=C",400],
    ["title=%FC&story=B",400],["title=A&story=%00",400],["title="+"a".repeat(121)+"&story=B",400],
    ["title=A&story="+"a".repeat(3001),400],["title=A&story="+"a".repeat(32769),413],
  ]) {
    const response=await app(post(body));
    assert.equal(response.status,code,body.slice(0,40));assert.doesNotMatch(await response.text(),/role="alert">[^<]*another/);
  }
  assert.equal((await app(post(undefined,{"Content-Type":"application/json"}))).status,415);
});
test("adapter failure or unexpected returned id/owner/status cannot redirect or leak",async()=>{
  for(const row of [{id:"https://bad.test/",authorUid:"alice",status:"draft"}, {id:"ok",authorUid:"bob",status:"draft"},{id:"ok",authorUid:"alice",status:"published"},null]) {
    const app=createApp({authenticate:authorization,writeDraft:async()=>{if(!row) throw Error("private secret"); return row;}});
    const reply=await app(post());assert.equal(reply.status,503);assert.equal(reply.headers.get("location"),null);assert.doesNotMatch(await reply.text(),/bad\.test|private secret/);
  }
});
