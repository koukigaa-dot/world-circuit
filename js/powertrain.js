import {engineType,engineCharacter,stockEngine} from './engine-types.js';
const profiles={
  'secret-yaris':{ratios:[3.28,2.29,1.70,1.32,1.06,.86],final:3.55,idle:950,peak:9800,shift:10300,redline:10800,rise:2800,low:.68},
  turbo:{ratios:[3.64,2.38,1.76,1.35,1.06,.84],final:3.90,idle:850,peak:6200,shift:6800,redline:7300,rise:2600,low:.47},
  gt:{ratios:[3.83,2.36,1.68,1.31,1,.79],final:3.27,idle:800,peak:5800,shift:6500,redline:6900,rise:2300,low:.61},
  hybrid:{ratios:[4.78,3.10,1.98,1.37,1,.87,.72],final:2.94,idle:750,peak:6700,shift:7200,redline:7500,rise:1700,low:.76},
  utility:{ratios:[3.55,1.91,1.31,.97,.77],final:4.05,idle:800,peak:6000,shift:6450,redline:6750,rise:3300,low:.56},
  v8:{ratios:[3.10,2.29,1.72,1.38,1.12,.93,.79],final:3.45,idle:920,peak:8100,shift:8500,redline:8900,rise:3800,low:.57},
  compact:{ratios:[3.55,2.19,1.51,1.12,.86],final:4.32,idle:850,peak:6400,shift:6750,redline:7000,rise:3400,low:.52},
};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
const profile=car=>profiles[car.powertrain]??profiles[car.drive==='FF'?'utility':'gt'];
export function engineProfile(car){
  const tune=car.engineSetup,stock=profile(car),preset=engineType(tune?.cylinders);
  const base=preset?{...stock,redline:preset[4],shift:preset[4]*.95,peak:Math.round(preset[4]*.84/50)*50,
    low:preset[5],rise:Math.round(preset[4]*preset[6]/50)*50}:stock;
  if(!tune||!Object.keys(tune).some(key=>key==='limit'||key==='peakRpm'||key==='finalDrive'||key.startsWith('gear')||key==='induction'||key==='cylinders'))return base;
  const redline=tune.limit??base.redline;
  const count=clamp(tune.gearCount??base.ratios.length,1,12);
  const lastRatio=base.ratios.at(-1);
  const extraStep=(.45/lastRatio)**(1/(12-base.ratios.length));
  const ratios=Array.from({length:count},(_,i)=>
    tune['gear'+(i+1)]??base.ratios[i]??lastRatio*extraStep**(i-base.ratios.length+1));
  const boost=tune.induction??'stock';
  return {...base,redline,rise:Math.min(base.rise,redline-400),shift:redline-(base.redline-base.shift),
    peak:clamp(tune.peakRpm??base.peak,Math.min(base.rise+100,redline-300),redline-200),
    final:tune.finalDrive??base.final,
    ratios,boost};
}
export function rpmRange(car){
  const p=car.engine??engineProfile(car);
  return {redline:p.shift,limit:p.redline};
}
const tireRadius=car=>car.shape==='wagon'?.29:.33;
export function gearTopSpeed(car,ratio,final,redline){
  const p=car.engine??engineProfile(car);
  const total=Math.max(.01,(ratio||1)*(final??p.final));
  return (redline??p.redline)*2*Math.PI*tireRadius(car)/(60*total)*3.6;
}
const wheelRpm=(state,car)=>Math.max(0,state.u)*60/(2*Math.PI*tireRadius(car));

export function shiftManual(state,car,direction){
  if(car.transmission!=='MT'||car.engineSetup?.gearbox==='cvt')return false;
  const current=state.reverse?-1:state.gear;
  const next=current+direction;
  const p=car.engine??engineProfile(car);
  if(next< -1||next>p.ratios.length)return false;
  if((next===-1||current===-1&&next===0)&&Math.hypot(state.u,state.v??0)>=.4)return false;
  if(next<=0){
    state.reverse=next===-1;
    state.gear=0;
    state.shiftTime=0;
    state.launch=false;
    return true;
  }
  if(state.shiftTime>0||state.u<-.3)return false;
  if(direction<0&&wheelRpm(state,car)*p.ratios[next-1]*p.final>p.redline)return false;
  state.gear=next;
  state.shiftTime=car.engineSetup?.gearbox==='dct'?.09:direction>0?.18:.15;
  return true;
}

function torqueCurveParams(car,p){
  const id=car.cylinders??stockEngine(car);
  const [basePos,baseRiseExp,baseRiseS,baseFallExp]=engineCharacter(id);
  const intake=car.intake??(['turbo','secret-yaris','gt'].includes(car.powertrain)?'turbo':'na');
  const boost=p.boost??car.engineSetup?.induction??'stock';
  let pos=basePos,riseExp=baseRiseExp,riseS=baseRiseS,fallExp=baseFallExp,low=p.low;
  if(car.powertrain==='hybrid'&&!car.engineSetup?.cylinders){
    pos-=.10;riseExp*=.82;riseS*=.55;low=Math.max(low,.74);
  }
  if(intake==='supercharger'){
    pos-=.14;riseExp*=.75;riseS*=.25;fallExp=Math.max(1.75,fallExp-.18);low+=.16;
  }else if(intake==='turbo'){
    if(boost==='high'){
      pos+=.11;riseExp*=1.55;riseS=Math.min(1,riseS+.38);fallExp=Math.max(1.85,fallExp-.05);low-=.16;
    }else if(boost==='low'){
      pos-=.15;riseExp*=.92;riseS=Math.min(1,riseS+.12);fallExp+=.12;low+=.04;
    }else{
      pos-=.04;riseExp*=1.20;riseS=Math.min(1,riseS+.26);fallExp+=.22;low-=.07;
    }
  }
  const span=Math.max(400,p.redline-p.idle);
  const x0=p.idle/span;
  const xP=clamp((p.peak-p.idle)/span,.15,.97);
  const xT=clamp(pos*xP,.08,xP-.06);
  const uP=(xP-xT)/Math.max(.02,1-xT);
  const decay=(1-xT)/(fallExp*(x0+xP)*Math.pow(uP,fallExp-1));
  return {idle:p.idle,span,xT,low:clamp(low,.22,.90),riseExp:clamp(riseExp,.55,2.6),riseS:clamp(riseS,0,1),fallExp,decay};
}

export function engineTorque(car,p,rpm){
  const c=torqueCurveParams(car,p);
  const x=clamp((rpm-c.idle)/c.span,0,1);
  let ratio;
  if(x<=c.xT){
    const s=Math.pow(x/c.xT,c.riseExp);
    const w=(1-c.riseS)*(2*s-s*s)+c.riseS*(s*s*(3-2*s));
    ratio=c.low+(1-c.low)*w;
  }else{
    const u=(x-c.xT)/Math.max(.02,1-c.xT);
    ratio=Math.max(.18,Math.exp(-c.decay*Math.pow(u,c.fallExp)));
  }
  return car.torque*ratio;
}

export function peakHorsepower(car,p=engineProfile(car)){
  let best=0;
  for(let i=0;i<=60;i++){
    const rpm=p.idle+(p.redline-p.idle)*i/60;
    const ps=engineTorque(car,p,rpm)*rpm/7023.5;
    if(ps>best)best=ps;
  }
  return Math.round(best);
}

export function driveForce(state,dt,car,throttle,stationaryRev=false,launchSetting=0){
  const p=car.engine??engineProfile(car);
  state.shiftTime=Math.max(0,state.shiftTime-dt);
  state.speedLimitActive=false;
  if(state.reverse){
    state.rpm=p.idle+Math.min(2100,Math.abs(state.u)*210+throttle*580);
    state.revCut=false;
    return 0;
  }
  if(stationaryRev||state.gear===0){
    const target=p.idle+(p.redline-p.idle)*throttle*(launchSetting||1);
    state.rpm=target+((state.rpm||p.idle)-target)*Math.exp(-dt*7.2);
    state.revCut=state.rpm>p.redline-65;
    return 0;
  }
  const radius=tireRadius(car),wheelRPM=wheelRpm(state,car);
  const cvt=car.engineSetup?.gearbox==='cvt';
  const automatic=cvt||car.transmission!=='MT';
  state.gear=clamp(state.gear,1,p.ratios.length);
  const ratioAt=gear=>p.ratios[gear-1]*p.final;
  const rpmInGear=wheelRPM*ratioAt(state.gear);
  if(automatic&&!cvt&&state.shiftTime===0&&state.gear<p.ratios.length&&rpmInGear>p.shift+(p.redline-p.shift)*throttle*.35) {
    state.gear++;state.shiftTime=car.engineSetup?.gearbox==='dct'?.09:.19;
  }else if(automatic&&!cvt&&state.shiftTime===0&&state.gear>1&&rpmInGear<(throttle>.6?2300:1500)&&wheelRPM*ratioAt(state.gear-1)<p.shift-650){
    state.gear--;state.shiftTime=car.engineSetup?.gearbox==='dct'?.09:.17;
  }
  let ratio=ratioAt(state.gear);
  if(cvt){
    state.gear=1;
    state.shiftTime=0;
    const cruise=Math.max(p.idle+450,p.peak*.31);
    const target=cruise+(p.peak-cruise)*throttle**1.4;
    ratio=clamp(target/Math.max(1,wheelRPM),.46*p.final,3.65*p.final);
  }
  const coupled=wheelRPM*ratio;
  const floor=p.idle+throttle*1150;
  const hold=launchSetting?(p.idle+(p.redline-p.idle)*launchSetting-floor)*Math.exp(-(state.launchBlend??0)*.85):0;
  const targetRpm=clamp(Math.max(coupled,floor+hold),p.idle,p.redline);
  const rpm=launchSetting?targetRpm+((state.rpm||targetRpm)-targetRpm)*Math.exp(-dt*12):targetRpm;
  state.rpm=rpm;
  state.revCut=coupled>=p.redline-35;
  const rpmLimiter=1-smooth((coupled-p.redline+200)/350);
  const speedLimiter=car.speedLimiter===false?1:1-smooth((state.u-car.top/3.6+1.6)/1.6);
  state.speedLimitActive=throttle>0&&speedLimiter<.99;
  const shift=state.shiftTime>0?.28:1;
  const launch=automatic||launchSetting?1:clamp((coupled+1400)/1900,.74,1);
  return throttle*engineTorque(car,p,rpm)*ratio*.85/radius*shift*launch*rpmLimiter*speedLimiter;
}
