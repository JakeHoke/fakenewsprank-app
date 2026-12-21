import {createConsentSettings} from "./consent/server-consent.mjs";

const NAV = [
  ["/dashboard", "Dashboard"], ["/create", "Create"], ["/drafts", "Drafts"],
  ["/published", "Published"], ["/account", "Account"], ["/credits", "Credits"],
];
const PRIVATE = new Set([...NAV.map(([path]) => path), "/edit"]);
const LABEL = new Map(NAV);
const safeId = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const escape = (value = "") => String(value ?? "").replace(/[&<>"']/g, char =>
  ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]);
const appHeaders = {
  "Cache-Control": "private, no-store",
  "Content-Security-Policy": "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; style-src 'self'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex",
};
const stylesheet = "body{max-width:50rem;margin:auto;padding:1.25rem;font:1rem/1.6 system-ui;color:#17213a;background:#f6f8fb}header,main,footer{margin:0 0 1rem;padding:1rem;background:white;border-radius:.75rem}nav{display:flex;flex-wrap:wrap;gap:1rem}a{color:#163990}h1{line-height:1.2}li{margin:.4rem 0}.consent-choices{display:flex;flex-wrap:wrap;gap:.75rem}.consent-choices button{flex:1 1 12rem;padding:.65rem;border:2px solid #315b9a;background:white;border-radius:.5rem;color:#17213a;font:inherit;font-weight:600}.consent-choices button:focus-visible{outline:3px solid #ad4900;outline-offset:3px}";
function page(request, title, content, status = 200, authenticated = false, extraHeaders = {}) {
  const nav = authenticated ? '<nav aria-label="App">' + NAV.map(([href, label]) =>
    '<a href="' + href + '">' + label + '</a>').join("") + '</nav>' : "";
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escape(title) + ' | FakeNewsPrank</title><link rel="stylesheet" href="/app.css"></head><body><header><strong>FakeNewsPrank</strong>' + nav + '</header><main id="main"><h1>' + escape(title) + '</h1>' + content + '</main><footer>Fictional parody, not real news. <a href="/cookie-settings">Cookie settings</a></footer></body></html>';
  return new Response(request.method === "HEAD" ? null : html, {status,headers:{...appHeaders,"Content-Type":"text/html; charset=utf-8",...extraHeaders}});
}
function go(location) {
  return new Response(null,{status:302,headers:{...appHeaders,Location:location}});
}
const unavailable = request => page(request, "Service unavailable", "<p>This preview is not connected. No account data was loaded.</p>", 503);

export function createApp({authenticate, listArticles, readArticle, readAccount, consentStore} = {}) {
  const consentSettings=createConsentSettings({store:consentStore,page,headers:appHeaders});
  return async request => {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\.html$/, "");
    if(path==="/cookie-settings") return consentSettings(request);
    if (!["GET", "HEAD"].includes(request.method)) {
      return new Response(null,{status:405,headers:{...appHeaders,Allow:"GET, HEAD"}});
    }
    if (path === "/app.css") return new Response(request.method === "HEAD" ? null : stylesheet, {
      headers:{...appHeaders,"Content-Type":"text/css; charset=utf-8"},
    });
    if (path === "/" || path === "/index") return go("/login");
    if (path === "/login") return page(request, "Sign in", "<p>Server-rendered preview. Sign-in is not connected yet.</p>");
    if (!PRIVATE.has(path)) return page(request, "Page not found", "<p>This page is not available.</p>", 404);
    if (typeof authenticate !== "function") return unavailable(request);
    try {
      const user = await authenticate(request);
      if (!user) return go("/login");
      if (typeof user.uid !== "string" || !user.uid) return unavailable(request);
      switch (path) {
        case "/dashboard":
          return page(request,LABEL.get(path),'<p>Review your drafts or start a new fictional story.</p><p><a href="/create">Create an article</a> · <a href="/drafts">Review drafts</a></p>',200,true);
        case "/create":
          return page(request,LABEL.get(path),"<p>Start with a fictional idea and a photo you have permission to use. Saving and generation are not connected in this preview.</p>",200,true);
        case "/drafts":
        case "/published": {
          if (typeof listArticles !== "function") return unavailable(request);
          const status = path === "/drafts" ? "draft" : "published";
          const rows = await listArticles(user.uid, status);
          const items = rows.filter(row=>row && row.authorUid===user.uid && row.status===status && safeId(row.id))
            .map(row=>status==="draft" ? '<li><a href="/edit?id=' + encodeURIComponent(row.id) + '">' + escape(row.title || "Untitled draft") + '</a></li>' : '<li>' + escape(row.title || "Untitled article") + '</li>');
          return page(request,LABEL.get(path),items.length ? "<ul>" + items.join("") + "</ul>" : "<p>No articles to show.</p>",200,true);
        }
        case "/edit": {
          const id = url.searchParams.get("id");
          const missing = () => page(request,"Draft not found","<p>This draft is not available.</p>",404,true);
          if (!safeId(id)) return missing();
          if (typeof readArticle !== "function") return unavailable(request);
          const row = await readArticle(user.uid,id);
          if (!row || row.id !== id || row.authorUid !== user.uid || row.status !== "draft") return missing();
          const paras = Array.isArray(row.body) ? row.body : [row.body];
          const article = '<article><h2>' + escape(row.title || "Untitled draft") + '</h2>' +
            paras.filter(p=>typeof p==="string").map(p=>"<p>"+escape(p)+"</p>").join("") + '</article>';
          return page(request,"Review your draft",article+'<p>Editing and image selection are not connected in this preview.</p>',200,true);
        }
        case "/account":
          return page(request,LABEL.get(path),"<p>Signed in" + (user.email ? " as " + escape(user.email) : "") + ".</p>",200,true);
        case "/credits": {
          if (typeof readAccount !== "function") return unavailable(request);
          const account = await readAccount(user.uid);
          const balance = account?.uid === user.uid && Number.isSafeInteger(account.balance) && account.balance >= 0
            ? "<p>Balance: " + account.balance + " credits.</p>" : "<p>Balance unavailable.</p>";
          return page(request,LABEL.get(path),"<p>New purchases are paused.</p>"+balance,200,true);
        }
      }
    } catch {
      return unavailable(request);
    }
  };
}
const fetch = createApp();
export default {fetch};
