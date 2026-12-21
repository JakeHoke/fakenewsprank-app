const HOSTS=new Set(["https://us.i.posthog.com","https://eu.i.posthog.com"]);
const UUID4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SCHEMA=new Map([
  ["screen_view",["screen",new Set(["landing","login","dashboard","create","drafts","edit","published","account","credits"])]],
  ["create_cta_click",["placement",new Set(["header","hero","footer","how_it_works"])]],
  ["article_stage_view",["step",new Set(["text_review","image_selection"])]],
]);
function eventProperties(name, properties) {
  const field=SCHEMA.get(name);
  if (!field || !properties || typeof properties!=="object") return null;
  const descriptors=Object.getOwnPropertyDescriptors(properties);
  const keys=Reflect.ownKeys(descriptors);
  if (keys.length!==1 || keys[0]!==field[0] || !field[1].has(descriptors[field[0]].value)) return null;
  return {[field[0]]:descriptors[field[0]].value};
}
async function bounded(task, signal) {
  let listener;
  const canceled=new Promise((_, reject)=>{
    listener=()=>reject(signal.reason);
    if (signal.aborted) listener();
    else signal.addEventListener("abort",listener,{once:true});
  });
  try {
    return await Promise.race([canceled,Promise.resolve().then(()=>{
      signal.throwIfAborted();
      return task();
    })]);
  } finally {signal.removeEventListener("abort",listener);}
}

export function createPostHogCapture({
  enabled=false,host,projectToken,consentVersion=1,readVerifiedConsent,fetchImpl=globalThis.fetch,
  timeoutMs=1500,
}={}) {
  const configured=enabled===true && HOSTS.has(host) &&
    typeof projectToken==="string" && /^phc_[A-Za-z0-9_]{8,200}$/.test(projectToken) &&
    typeof readVerifiedConsent==="function" && typeof fetchImpl==="function" &&
    Number.isSafeInteger(consentVersion) && consentVersion>0 &&
    Number.isSafeInteger(timeoutMs) && timeoutMs>=10 && timeoutMs<=5000;
  return async function capture({context,name,properties}={}) {
    if (!configured) return {status:"disabled"};
    let fields;
    try { fields=eventProperties(name,properties); } catch { /* untrusted event */ }
    if (!fields) return {status:"event_rejected"};
    const controller=new AbortController();
    const {signal}=controller;
    const timer=setTimeout(()=>controller.abort(),timeoutMs);
    try {
      // Verify current consent through a trusted server-side source. No request body
      // consent or supplied visitor/account identifiers are accepted here.
      const consent=await bounded(()=>readVerifiedConsent(context,{signal}),signal);
      if (consent?.choice!=="accepted" || consent.version!==consentVersion ||
          !Number.isSafeInteger(consent.expiresAt) || consent.expiresAt<=Date.now() ||
          typeof consent.anonymousId!=="string" || !UUID4.test(consent.anonymousId)) return {status:"consent_required"};
      const uuid=globalThis.crypto.randomUUID();
      const timestamp=new Date().toISOString();
      const response=await bounded(()=>fetchImpl(host+"/i/v1/analytics/events",{
        method:"POST",redirect:"error",credentials:"omit",referrerPolicy:"no-referrer",signal,
        headers:{
          Authorization:"Bearer "+projectToken,"Content-Type":"application/json","User-Agent":"FakeNewsPrankCapture/0.1",
          "PostHog-Sdk-Info":"fnp-capture/0.1","PostHog-Request-Id":globalThis.crypto.randomUUID(),
          "PostHog-Attempt":"1","PostHog-Request-Timestamp":timestamp,
        },
        body:JSON.stringify({created_at:timestamp,batch:[{
          event:name,uuid,distinct_id:consent.anonymousId,timestamp,
          options:{process_person_profile:false},properties:{...fields,$geoip_disable:true},
        }]}),
      }),signal);
      if (response.status!==200) {
        void response.body?.cancel().catch(()=>{});
        return {status:"not_accepted"};
      }
      const body=await bounded(()=>response.json(),signal);
      return {status:body?.results?.[uuid]?.result==="ok"?"provider_acknowledged":"not_accepted"};
    } catch {
      return {status:signal.aborted?"timed_out":"not_accepted"};
    } finally {clearTimeout(timer);}
  };
}
