import {POLICY_VERSION} from "./consent.mjs";

export const CONSENT_COOKIE="__Host-fnp_consent";
const validToken=value=>typeof value==="string" && /^[A-Za-z0-9_-]{32,128}$/.test(value);
const TTL_SECS=180*24*60*60;
const cookie=(token, seconds)=>CONSENT_COOKIE+"="+token+"; Max-Age="+seconds+"; Path=/; Secure; HttpOnly; SameSite=Strict";
const sameOriginUrl=request=>new URL(request.url).origin;
const adaptersReady=store=>typeof store?.read==="function" && typeof store?.save==="function";

function readToken(request) {
  const hits=(request.headers.get("cookie")||"").split(";").map(value=>value.trim())
    .filter(value=>value.startsWith(CONSENT_COOKIE+"="));
  if(hits.length!==1) return null;
  const token=hits[0].slice(CONSENT_COOKIE.length+1);
  return validToken(token)?token:null;
}

function validRecord(record) {
  return record && record.version===POLICY_VERSION &&
    ["accepted","declined"].includes(record.choice) &&
    Number.isSafeInteger(record.expiresAt) && record.expiresAt>Date.now();
}

async function readChoice(request) {
  const type=request.headers.get("content-type")?.split(";")[0]?.trim()?.toLowerCase();
  if(type!=="application/x-www-form-urlencoded" || +(request.headers.get("content-length")||0)>64 || !request.body) return null;
  const reader=request.body.getReader();
  const decoder=new TextDecoder("utf-8",{fatal:true});
  let count=0, text="";
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if(done) break;
      count+=value.byteLength;
      if(count>64) { await reader.cancel();return null; }
      text+=decoder.decode(value,{stream:true});
    }
    text+=decoder.decode();
  } catch { return null; }
  finally { reader.releaseLock(); }
  if(text==="choice=accepted") return "accepted";
  if(text==="choice=declined") return "declined";
  return null;
}

export function createConsentSettings({store,page,headers}) {
  const formHeaders={
    "Content-Security-Policy":headers["Content-Security-Policy"].replace("form-action 'none'","form-action 'self'"),
    // A navigation form's Origin may be null under no-referrer. Restrict
    // referral to this same-origin settings submission, with no offsite links.
    "Referrer-Policy":"same-origin",
  };
  const render=(request,message,status=200,form=false,extra={})=>page(
    request,"Cookie settings",
    '<p>Optional analytics is not active in this preview.</p><p role="status">'+message+'</p>'+
    (form?'<form class="consent-choices" method="post" action="/cookie-settings"><button name="choice" value="accepted">Accept analytics</button><button name="choice" value="declined">Decline analytics</button></form><p>You can change your choice at any time on this page.</p>':""),
    status,false,{...formHeaders,...extra},
  );
  return async function handle(request) {
    if(!["GET","HEAD","POST"].includes(request.method)) return new Response(null,{status:405,headers:{...headers,Allow:"GET, HEAD, POST"}});
    const origin=sameOriginUrl(request);
    const token=readToken(request);
    if(request.method==="POST") {
      if(!origin.startsWith("https://") || request.headers.get("origin")!==origin) return render(request,"This submission was not from this site's settings page.",403);
      const choice=await readChoice(request);
      if(!choice) return render(request,"No choice was saved. Select one of the settings options.",400,adaptersReady(store));
      if(!adaptersReady(store)) return render(request,"Preferences are not connected. Analytics stays off.",503);
      try {
        // Store owns opaque token generation, binding, atomic replacement / revocation and expiry enforcement.
        const saved=await store.save({token,choice,version:POLICY_VERSION,ttlSeconds:TTL_SECS});
        if(!validToken(saved?.token)||!validRecord(saved)||saved.choice!==choice) throw Error();
        const maxAge=Math.min(TTL_SECS,Math.floor((saved.expiresAt-Date.now())/1000));
        if(maxAge<1) throw Error();
        return new Response(null,{status:303,headers:{...headers,Location:"/cookie-settings","Set-Cookie":cookie(saved.token,maxAge)}});
      } catch {
        return render(request,"Your choice could not be saved. Analytics stays off in this preview.",503,true,{"Set-Cookie":cookie("",0)});
      }
    }
    if(!origin.startsWith("https://")||!adaptersReady(store)) return render(request,"Preferences are not connected. Analytics stays off.");
    let record=null;
    try { if(token) record=await store.read(token); }
    catch { return render(request,"Preferences could not be loaded. Analytics stays off.",503,true); }
    const message=validRecord(record) ? (record.choice==="accepted" ? "Your saved choice: Accepted." : "Your saved choice: Declined.") : "You have no current analytics preference. Analytics defaults to off.";
    return render(request,message,200,true);
  };
}
