import {mkdir,cp,rm,readdir} from "node:fs/promises";
await rm("dist",{recursive:true,force:true});
await mkdir("dist");
for(const name of await readdir(".")){if(name.endsWith(".html")||["_headers","css","js"].includes(name)) await cp(name,"dist/"+name,{recursive:true});}
