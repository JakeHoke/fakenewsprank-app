const MAX_FORM_BYTES=32768;
const TITLE_LIMIT=120;
const STORY_LIMIT=3000;
export const draftForm=(message="")=>
  '<p>Write a fictional story. The draft is private and cannot be published from this page.</p>'+
  (message?'<p role="alert">'+message+'</p>':"")+
  '<form class="draft-form" method="post" action="/create" enctype="application/x-www-form-urlencoded">'+
  '<label for="title">Headline</label><input id="title" name="title" required maxlength="'+TITLE_LIMIT+'">'+
  '<label for="story">Story</label><textarea id="story" name="story" rows="8" required maxlength="'+STORY_LIMIT+'"></textarea>'+
  '<button type="submit">Save private draft</button></form>';

function field(value) { return decodeURIComponent(value.replace(/\+/g," ")); }

export async function parseDraft(request) {
  const type=request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if(type!=="application/x-www-form-urlencoded" || !request.body) return {error:415};
  const length=request.headers.get("content-length");
  if(length!==null && (!/^\d+$/.test(length) || Number(length)>MAX_FORM_BYTES)) return {error:413};
  const reader=request.body.getReader();
  const decoder=new TextDecoder("utf-8",{fatal:true});
  let bytes=0, text="";
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if(done) break;
      bytes+=value.byteLength;
      if(bytes>MAX_FORM_BYTES) { void reader.cancel().catch(()=>{}); return {error:413}; }
      text+=decoder.decode(value,{stream:true});
    }
    text+=decoder.decode();
    const input=new Map();
    for(const pair of text.split("&")) {
      const offset=pair.indexOf("=");
      if(offset<=0) return {error:400};
      const name=field(pair.slice(0,offset)), value=field(pair.slice(offset+1));
      if(!["title","story"].includes(name)||input.has(name)) return {error:400};
      input.set(name,value);
    }
    if(input.size!==2) return {error:400};
    const title=input.get("title").trim();
    const story=input.get("story").replace(/\r\n/g,"\n").trim();
    // Single-line headline and plain text body; line feed and tab are permitted in the story.
    if(!title || title.length>TITLE_LIMIT || /[\u0000-\u001f\u007f-\u009f]/.test(title) ||
      !story || story.length>STORY_LIMIT || /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/.test(story)) return {error:400};
    return {title,body:story};
  } catch { return {error:400}; }
  finally { reader.releaseLock(); }
}
