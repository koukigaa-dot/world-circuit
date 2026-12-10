import {cp,mkdir} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
const out=new URL('public/',root);
await mkdir(out,{recursive:true});
for(const path of ['index.html','style.css','js','scripts','data','models','sounds','vendor']){
  await cp(new URL(path,root),new URL(path,out),{recursive:true});
}
