const key='wc-best-ghost-v1';
const step=.1;
const lerp=(a,b,f)=>a+(b-a)*f;
const angle=(a,b,f)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*f;

export function buildAIGhost(track,pp,wet,level='normal'){
  const {points,n}=track;
  const distance=points.map((p,i)=>Math.hypot(points[(i+1)%n].x-p.x,points[(i+1)%n].z-p.z));
  const power=Math.max(.45,Math.min(2.2,(pp-220)/340));
  const grip=(8+power*2.1)*(1-wet*.27);
  const limit=36+power*20;
  const speed=points.map((p,i)=>{
    const before=points[(i-2+n)%n],after=points[(i+2)%n];
    const curve=Math.abs(angle(before.heading,after.heading,1)-before.heading)/
      Math.max(1,Math.hypot(after.x-before.x,after.z-before.z));
    return Math.min(limit,Math.sqrt(grip/Math.max(curve,.0001)));
  });
  for(let pass=0;pass<3;pass++){
    for(let i=n-1;i>=0;i--)speed[i]=Math.min(speed[i],Math.sqrt(speed[(i+1)%n]**2+2*grip*distance[i]));
    for(let i=0;i<n;i++){
      const next=(i+1)%n;
      speed[next]=Math.min(speed[next],Math.sqrt(speed[i]**2+2*(3+power*2)*distance[i]));
    }
  }
  let seconds=0,nextFrame=0;
  const frames=[];
  for(let i=0;i<n;i++){
    const j=(i+1)%n,p=points[i],q=points[j],duration=distance[i]/Math.max(1,(speed[i]+speed[j])*.5);
    while(nextFrame<=seconds+duration&&frames.length<9000){
      const f=duration?Math.max(0,(nextFrame-seconds)/duration):0;
      frames.push([lerp(p.x,q.x,f),lerp(p.y,q.y,f)+.035,lerp(p.z,q.z,f),angle(p.heading,q.heading,f)]);
      nextFrame+=step;
    }
    seconds+=duration;
  }
  const pace={easy:.62,normal:.79,hard:1}[level]??.79;
  return {seconds:seconds/pace,frames,step:step/pace,ai:true};
}

export function ghostPose(run,time){
  if(!run?.frames.length||time>run.seconds)return null;
  const sampleStep=run.step??step;
  const i=Math.min(run.frames.length-1,Math.floor(Math.max(0,time)/sampleStep));
  const f=Math.max(0,time)/sampleStep-i,a=run.frames[i],b=run.frames[i+1]??a;
  return [lerp(a[0],b[0],f),lerp(a[1],b[1],f),lerp(a[2],b[2],f),angle(a[3],b[3],f)];
}

export function loadGhosts(storage){
  let best={};
  try{best=JSON.parse(storage.getItem(key))??{};}catch{}
  return {
    get(id){return best[id];},
    save(id,seconds,replay,benchmark){
      if(!replay||replay.frames.length<2||replay.duration+step*2<seconds||seconds>=Math.min(benchmark,best[id]?.seconds??Infinity))return 'skipped';
      for(const stride of [2,4,8]){
        const frames=replay.frames.filter((_,i)=>i%stride===0).map(frame=>frame.slice(0,4));
        if(frames.length<2)continue;
        const entries=Object.entries(best).filter(([k])=>k!==id).slice(-11);
        entries.push([id,{seconds,frames,step:step*stride}]);
        const next=Object.fromEntries(entries);
        try{storage.setItem(key,JSON.stringify(next));best=next;return 'saved';}catch{}
      }
      return 'storage';
    }
  };
}
