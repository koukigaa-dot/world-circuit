const storageKey='wc-replays-v1';
const fields=['x','y','z','heading','u','v','rpm','gear','steer','roll','dive','slip','frontTemp','rearTemp','elapsed','lap'];
const interval=.1;
const maxFrames=9000;
export function loadReplays(storage){
  let clips=[];
  try{
    const saved=JSON.parse(storage.getItem(storageKey));
    if(Array.isArray(saved))clips=saved.filter(clip=>Array.isArray(clip.frames)&&clip.frames.length>1);
  }catch{}
  let frames=[],clock=0,currentMeta=null,previous=null;
  function persist(next){
    try{storage.setItem(storageKey,JSON.stringify(next));clips=next;return true;}catch{return false;}
  }
  return {
    get clips(){return clips;},
    reset(){
      if(frames.length>=2&&currentMeta)previous={...currentMeta,frames,duration:(frames.length-1)*interval};
      frames=[];clock=0;currentMeta=null;
    },
    get duration(){return frames.length>=2?(frames.length-1)*interval:previous?.duration??0;},
    get source(){return frames.length>=2?'current':previous?'previous':null;},
    capture(dt,drive,input,metadata){
      if(frames.length>=maxFrames)return;
      clock+=dt;
      if(frames.length&&clock<interval)return;
      clock=frames.length?clock-interval:0;
      if(!frames.length&&metadata)currentMeta=metadata();
      frames.push(fields.map(key=>Math.round((drive[key]??0)*1000)/1000).concat(drive.contact.i,+drive.reverse,input?.throttle??0,input?.brake??0));
    },
    snapshot(){return {frames:frames.slice(),duration:(frames.length-1)*interval};},
    save(){
      const run=frames.length>=2&&currentMeta?{...currentMeta,frames,duration:(frames.length-1)*interval}:previous;
      if(!run)return {ok:false,reason:'short'};
      const id=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
      const retained=clips.slice(0,2);
      for(const stride of [1,2,4]){
        const sampled=run.frames.filter((_,i)=>i%stride===0);
        if(sampled.length<2)continue;
        const sampleInterval=interval*stride;
        const clip={...run,id,frames:sampled,interval:sampleInterval,duration:(sampled.length-1)*sampleInterval};
        if(persist([clip,...retained]))return {ok:true,clip,source:this.source};
      }
      return {ok:false,reason:'storage'};
    },
    remove(id){return persist(clips.filter(c=>c.id!==id));},
  };
}
export function applyReplay(clip,time,drive,track){
  const index=Math.min(clip.frames.length-1,Math.max(0,time/(clip.interval??interval)));
  const a=clip.frames[Math.floor(index)],b=clip.frames[Math.min(clip.frames.length-1,Math.ceil(index))];
  const f=index%1;
  fields.forEach((key,i)=>{
    if(key==='gear'||key==='lap')drive[key]=a[i];
    else if(key==='heading'){
      const delta=b[i]-a[i];drive[key]=a[i]+Math.atan2(Math.sin(delta),Math.cos(delta))*f;
    }else drive[key]=a[i]+(b[i]-a[i])*f;
  });
  drive.contact=track.project(drive.x,drive.z,a[fields.length],6);
  drive.reverse=Boolean(a[fields.length+1]);
  const pedal=i=>(a[i]??0)+((b[i]??0)-(a[i]??0))*f;
  return {throttle:pedal(fields.length+2),brake:pedal(fields.length+3),recorded:a.length>fields.length+2};
}
