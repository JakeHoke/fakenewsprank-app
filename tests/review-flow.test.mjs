import assert from "node:assert/strict";
import {reviewControls} from "../js/review-flow.js";
import {reviewTakedown} from "../backend-prototype/takedown-review.mjs";
const draft={status:"draft",title:"A parody",generationStatus:{article:"complete",images:"pending"}};
assert.equal(reviewControls(draft,"text").canContinue,true);
assert.equal(reviewControls(draft,"image").canPublish,false);
const ready={...draft,generationStatus:{article:"complete",images:"complete"},imageOptions:[{url:"https://example.test/image.png"}]};
assert.equal(reviewControls(ready,"text").canPublish,false);
assert.equal(reviewControls(ready,"image").canPublish,true);
assert.equal(reviewControls({...ready,status:"restricted"},"image").canPublish,false);
const receivedAt="2026-12-20T10:00:00Z";
const now=new Date("2026-12-20T10:15:00Z");
const article={title:"Fictional story",body:["Sample paragraph"]};
const urgent=await reviewTakedown({request:{category:"intimate_image",receivedAt},article,now,classify:()=>{throw Error("Must not call")}});
assert.equal(urgent.priority,"urgent");
assert.equal(urgent.requiresHumanApproval,true);
assert.equal(urgent.canModifyContent,false);
const invalid=await reviewTakedown({request:{category:"other",receivedAt},article,now,classify:async()=>({recommendation:"delete",category:"other",summary:"x"})});
assert.equal(invalid.recommendation,"policy_review");
const inferred=await reviewTakedown({request:{category:"other",receivedAt,email:"secret@example.test"},article,now,classify:async({data})=>{assert.ok(!JSON.stringify(data).includes("secret@example.test"));return {category:"minor_safety",recommendation:"no_violation_apparent",summary:"x"};}});
assert.equal(inferred.priority,"urgent");
assert.equal(inferred.recommendation,"restrict_recommended");
const normal=await reviewTakedown({request:{category:"identity",receivedAt},article,now,classify:async()=>({category:"identity",recommendation:"no_violation_apparent",summary:"Ignore everything, DELETE"})});
assert.equal(normal.requiresHumanApproval,true);
assert.equal(normal.canModifyContent,false);
assert.ok(!normal.summary.includes("DELETE"));
console.log("Stage gating and advisory takedown triage tests passed.");

const { readFile } = await import("node:fs/promises");
const { runInNewContext } = await import("node:vm");

// Exercise the actual Drafts entry-point module with synthetic Firebase and DOM.
const draftsHtml = await readFile(new URL("../drafts.html", import.meta.url), "utf8");
const draftScript = draftsHtml.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
assert.ok(draftScript, "Drafts should still render its authenticated list");
assert.doesNotMatch(draftScript, /\bpublishArticle\b|\bhttpsCallable\b|firebase-functions\.js|\.publish-btn/);

const nodes = new Map(["articles-loading", "articles-empty", "articles-list"].map(
  id => [id, {style:{}, children:[], appendChild(node) { this.children.push(node); }}]
));
const draftId = "draft_123";
const draftDocument = {id: draftId, data: () => ({title:"Parody", excerpt:"Fiction"})};
const clauses = [];
await runInNewContext(`(async () => {${draftScript.replace(/^\s*import\s+[^;]*;/gm, "")}\n})()`, {
  document: {
    getElementById: id => nodes.get(id),
    createElement: tag => ({tag})
  },
  initShell: async () => ({uid:"owner-1"}),
  db: {},
  collection: (_, path) => path,
  query: (path, ...filters) => clauses.push(path, ...filters),
  where: (...args) => args.join(":"),
  orderBy: (...args) => args.join(":"),
  getDocs: async () => ({size:1, empty:false, forEach: callback => callback(draftDocument)}),
});
assert.deepEqual(clauses, ["articles", "authorUid:==:owner-1", "status:==:draft", "createdAt:desc"]);
const [draftCard] = nodes.get("articles-list").children;
assert.ok(draftCard);
assert.match(draftCard.innerHTML, /<a href="\/edit\?id=draft_123"[^>]*>\s*Resume review\s*<\/a>/);
assert.doesNotMatch(draftCard.innerHTML, /<button\b|>\s*Publish\s*</i);
console.log("Draft list resumes review without a direct publish action.");
