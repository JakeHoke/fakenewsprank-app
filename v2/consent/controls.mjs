import {createConsent,STORAGE_KEY} from "./consent.mjs";
let storage;
try { storage=window.localStorage; } catch { /* analytics remains off */ }
const consent=createConsent({storage}); // Deliberately no SDK, provider, endpoint, or network adapter.
const state=document.querySelector("#status");
const accept=document.querySelector("#accept");
const decline=document.querySelector("#decline");
function show(failed=false) {
  const current=consent.refresh();
  state.textContent=failed ? "This browser could not save your choice. Analytics is off in this tab." :
    current==="accepted" ? "You accepted analytics. This preview sends no data." :
    current==="declined" ? "Analytics is off. Your choice was saved on this site." : "Analytics is off until you make a choice.";
}
accept.disabled=decline.disabled=false;
accept.addEventListener("click",()=>show(!consent.choose("accepted")));
decline.addEventListener("click",()=>show(!consent.choose("declined")));
window.addEventListener("storage",event=>{if(event.key===null||event.key===STORAGE_KEY)show();});
show();
