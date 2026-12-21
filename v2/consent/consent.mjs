export const STORAGE_KEY = "fnp.analytics.consent";
export const POLICY_VERSION = 1;
const decisions = new Set(["accepted","declined"]);
const routes = new Set(["landing","login","dashboard","create","drafts","edit","published","account","credits"]);
const placements = new Set(["header","hero","footer","how_it_works"]);
const schemas = new Map([
  ["screen_view",new Map([["screen",routes]])],
  ["create_cta_click",new Map([["placement",placements]])],
  ["article_stage_view",new Map([["step",new Set(["text_review","image_selection"]) ]])],
]);
function approvedProperties(name, properties) {
  const schema=schemas.get(name);
  if (!schema || !properties || typeof properties !== "object") return null;
  const fields=Object.getOwnPropertyDescriptors(properties);
  const keys=Reflect.ownKeys(fields);
  if (keys.length!==schema.size || !keys.every(key=>schema.get(key)?.has(fields[key].value))) return null;
  return Object.fromEntries(keys.map(key=>[key,fields[key].value]));
}
export function createConsent({storage, createAdapter}={}) {
  let unavailable=false, adapter;
  function stop() {
    const current=adapter;
    adapter=undefined;
    try { current?.stop(); } catch { /* consent remains off */ }
  }
  function choice() {
    if (unavailable) return "unknown";
    try {
      const record=JSON.parse(storage.getItem(STORAGE_KEY));
      return record && Object.keys(record).length===2 &&
        record.version===POLICY_VERSION && decisions.has(record.choice) ? record.choice : "unknown";
    } catch {
      return "unknown";
    }
  }
  function refresh() {
    const current=choice();
    if (current!=="accepted") stop();
    return current;
  }
  function choose(value) {
    if (!decisions.has(value)) return false;
    if (value==="declined") stop();
    try {
      const serialized=JSON.stringify({version:POLICY_VERSION,choice:value});
      storage.setItem(STORAGE_KEY,serialized);
      if (storage.getItem(STORAGE_KEY)!==serialized) throw new Error("Preference was not saved");
      unavailable=false;
      return true;
    } catch {
      unavailable=true;
      stop();
      try { storage.removeItem(STORAGE_KEY); } catch { /* this tab remains disabled */ }
      return false;
    }
  }
  function track(name, properties) {
    if (refresh()!=="accepted" || typeof createAdapter!=="function") return false;
    try {
      const fields=approvedProperties(name,properties);
      if (!fields) return false;
      adapter ??= createAdapter();
      if (typeof adapter?.send!=="function" || typeof adapter?.stop!=="function") {
        adapter=undefined;
        return false;
      }
      adapter.send(name,fields);
      return true;
    } catch {
      stop();
      return false;
    }
  }
  return {choose,refresh,track};
}
