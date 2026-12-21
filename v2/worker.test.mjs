import test from "node:test";
import assert from "node:assert/strict";
import worker,{createApp} from "./worker.mjs";

const calls=[];
const rows=[
  {id:"safe-one",authorUid:"alice",status:"draft",title:"<b>Alice fiction</b>",body:["<img src=x>"]},
  {id:"secret",authorUid:"bob",status:"draft",title:"Bob secret"},
  {id:"listed",authorUid:"alice",status:"published",title:"Alice published"},
  {id:"restricted",authorUid:"alice",status:"restricted",title:"Restricted text"},
];
const app=createApp({
  authenticate: async request => request.headers.get("X-Test-Viewer")==="alice" ? {uid:"alice",email:"alice@example.test"} : null,
  listArticles: async (...a) => (calls.push(a),rows),
  readArticle: async (uid,id) => (calls.push([uid,id]),rows.find(row=>row.id===id)),
  readAccount: async uid => (calls.push([uid]),{uid,balance:3}),
});
const request = (path,auth=false,method="GET") => new Request("https://example.test"+path,{method,headers:auth?{"X-Test-Viewer":"alice"}:{}});
const routes = [
  ["/login","Sign in"],["/dashboard","Create an article"],["/create","photo you have permission"],["/drafts","&lt;b&gt;Alice fiction&lt;/b&gt;"],
  ["/edit?id=safe-one","&lt;img src=x&gt;"],["/published","Alice published"],["/account","alice@example.test"],["/credits","Balance: 3 credits"],
];

test("every GET route delivers primary HTML without browser scripts",async()=>{
  for (const [path,main] of routes) {
    const r=await app(request(path,true));const body=await r.text();
    assert.equal(r.status,200,path);assert.match(r.headers.get("content-type"),/text\/html/);assert.match(r.headers.get("cache-control"),/no-store/);
    assert.ok(body.includes(main),path);assert.doesNotMatch(body,/<script|Bob secret|Restricted text/);
  }
});
test("absent auth never calls reads, and default Worker fails closed",async()=>{
  const count=calls.length;
  for (const [path] of routes.slice(1)) {
    const r=await app(request(path));assert.equal(r.status,302);assert.equal(r.headers.get("location"),"/login");
    assert.equal((await worker.fetch(request(path))).status,503);
  }
  assert.equal(calls.length,count);
});
test("private article ownership and status enforced; bad ID not queried",async()=>{
  for (const id of ["secret","restricted","listed","unknown"]) {
    const r=await app(request("/edit?id="+id,true));assert.equal(r.status,404);assert.doesNotMatch(await r.text(),/Bob secret|Restricted text|Alice published/);
  }
  const count=calls.length;
  assert.equal((await app(request("/edit?id=%3C%3E",true))).status,404);
  assert.equal(calls.length,count);
});
test("HEAD is empty and POST outside dedicated write routes is unsupported",async()=>{
  assert.equal(await (await app(request("/drafts",true,"HEAD"))).text(),"");
  const r=await app(request("/published",true,"POST"));assert.equal(r.status,405);assert.equal(r.headers.get("allow"),"GET, HEAD");
});
