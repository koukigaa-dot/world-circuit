import {spawn} from 'node:child_process';
import {access} from 'node:fs/promises';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import './build.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const wrangler=fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js',import.meta.url));
const url='http://127.0.0.1:8787/';
const env={...process.env,WRANGLER_SEND_METRICS:'false'};
const run=(...args)=>spawn(process.execPath,[wrangler,...args],{cwd:root,env,stdio:'inherit'});
const closed=child=>new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
const [major,minor]=process.versions.node.split('.').map(Number);
if(major<22||major===22&&minor<12)throw new Error('Node.js 22.12.0 or newer is required. On Windows, run START_ONLINE_WINDOWS.bat.');
if(!await access(wrangler).then(()=>true,()=>false)){
  console.log('Installing dependencies. An internet connection is required the first time.');
  const npm=process.env.npm_execpath;
  const install=npm?spawn(process.execPath,[npm,'ci'],{cwd:root,env,stdio:'inherit'}):
    spawn(process.platform==='win32'?'npm.cmd':'npm',['ci'],{cwd:root,env,stdio:'inherit',shell:process.platform==='win32'});
  if(await closed(install)!==0)throw new Error('Dependency installation failed. See the npm output above.');
}
const port=createServer();
try{
  await new Promise((resolve,reject)=>{
    port.once('error',reject);
    port.listen(8787,'127.0.0.1',()=>port.close(resolve));
  });
}catch(error){
  throw new Error('Port 8787 is unavailable. Close the previous online server and try again.',{cause:error});
}

if(await closed(run('d1','migrations','apply','world-circuit-rankings','--local'))!==0){
  throw new Error('Local D1 setup failed. See the Wrangler output above.');
}
const worker=run('dev','--ip','127.0.0.1','--port','8787');
const exit=closed(worker);
const stop=()=>worker.kill();
process.once('SIGINT',stop);
process.once('SIGTERM',stop);
let started=false;
for(let i=0;i<60;i++){
  if(worker.exitCode!==null||worker.signalCode!==null)break;
  try{
    const response=await fetch(url+'api/status',{signal:AbortSignal.timeout(750)});
    if(response.ok&&(await response.json()).rooms){started=true;break;}
  }catch{}
  await delay(500);
}
if(!started){
  worker.kill();
  await exit;
  throw new Error('Online server did not become ready. See the Wrangler output above.');
}
console.log('\nWORLD CIRCUIT ONLINE: '+url+'\nKeep this window open. Press Ctrl+C to stop.\n');
if(process.platform==='win32'){
  const browser=spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{stdio:'ignore',windowsHide:true});
  browser.on('error',()=>console.log('Open '+url+' in Chrome or Edge.'));
  browser.unref();
}
process.exitCode=(await exit)??0;
