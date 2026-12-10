const BASE_RPM=2400;
const TAU=Math.PI*2;
const cylinderProfiles={
  3:{pulse:40,sub:.62,edge:.17,banks:.17},
  4:{pulse:48,sub:.48,edge:.21,banks:.11},
  6:{pulse:64,sub:.51,edge:.19,banks:.22},
  8:{pulse:72,sub:.66,edge:.16,banks:.39},
  10:{pulse:88,sub:.52,edge:.22,banks:.30},
  flat4:{pulse:44,sub:.72,edge:.16,banks:.44},
  flat6:{pulse:60,sub:.64,edge:.17,banks:.34},
  12:{pulse:104,sub:.53,edge:.18,banks:.20},
  v6:{pulse:68,sub:.61,edge:.20,banks:.32},
  r2:{pulse:76,sub:.23,edge:.31,banks:.08},
  r4:{pulse:100,sub:.28,edge:.36,banks:.12},
  v16:{pulse:120,sub:.58,edge:.14,banks:.30},
  w16:{pulse:124,sub:.73,edge:.16,banks:.45},
  w24:{pulse:144,sub:.72,edge:.14,banks:.42},
};

// Positions use metres, and radial speed is positive while the car approaches.
export function passbyAudio(carPosition,listener,heading,forward,lateral){
  const dx=listener.x-carPosition.x,dy=listener.y-carPosition.y,dz=listener.z-carPosition.z;
  const distance=Math.hypot(dx,dy,dz);
  const sin=Math.sin(heading),cos=Math.cos(heading);
  const radial=(dx*(sin*forward+cos*lateral)+dz*(cos*forward-sin*lateral))/Math.max(1,distance);
  const pitch=343/(343-Math.max(-155,Math.min(155,radial*1.18)));
  return {pitch,volume:1/(1+(distance/27)**1.32),cutoff:1/(1+distance/145)};
}

export function createEngineAudio(buttons,onAfterfire){
  let context,filter,bass,gain,output,intakeTone,intakeGain,custom,source,voice,popBuffer,
    previousLoad=0,burstUntil=0,nextPop=0,muted=false,sonic=false,pending,error=false;
  let sirenPath=null,sirenSource,sirenGain;
  const sirens=new Map();
  function updateSiren(path,spatial){
    if(path!==sirenPath){
      sirenPath=path;
      if(sirenSource){sirenSource.stop();sirenSource.disconnect();sirenSource=null;}
      if(path&&!sirens.has(path)){
        sirens.set(path,{});
        fetch(path).then(response=>{
          if(!response.ok)throw new Error('Siren audio unavailable');
          return response.arrayBuffer();
        }).then(bytes=>context.decodeAudioData(bytes)).then(buffer=>{
          sirens.set(path,{buffer});
        }).catch(error=>console.warn(error));
      }
    }
    if(!path)return;
    const buffer=sirens.get(path)?.buffer;
    if(!sirenSource&&buffer){
      if(!sirenGain){sirenGain=context.createGain();sirenGain.gain.value=0;sirenGain.connect(output);}
      sirenSource=context.createBufferSource();sirenSource.buffer=buffer;sirenSource.loop=true;
      sirenSource.connect(sirenGain);sirenSource.start();
    }
    if(sirenSource){
      sirenSource.playbackRate.setTargetAtTime(spatial.pitch??1,context.currentTime,.04);
      sirenGain.gain.setTargetAtTime(spatial.silent?0:.38*(spatial.volume??1),context.currentTime,.026);
    }
  }
  const buffers=new Map();
  function label(){
    const state=muted?'muted':context?.state==='running'?'on':error?'error':'ready';
    const titles={muted:'音声 OFF',on:'音声 ON',error:'音声を再試行',ready:'音声を有効化'};
    for(const button of buttons){
      button.firstElementChild.textContent=titles[state];
      button.dataset.sound=state;
      button.setAttribute('aria-pressed',String(state==='on'));
    }
  }
  function loop(cylinders){
    if(custom)return custom;
    if(buffers.has(cylinders))return buffers.get(cylinders);
    const buffer=context.createBuffer(1,context.sampleRate,context.sampleRate);
    const samples=buffer.getChannelData(0);
    const {pulse,sub,edge,banks}=cylinderProfiles[cylinders];
    for(let i=0;i<samples.length;i++){
      const t=i/samples.length,cycle=pulse*t,phase=TAU*cycle;
      const firing=cycle%1;
      const variation=1+banks*.42*Math.sin(Math.floor(cycle)*Math.PI/2);
      const exhaust=(Math.exp(-firing*8)*Math.sin(firing*TAU*1.8)-
        Math.exp(-(((firing-.39)/.19)**2))*.26)*variation;
      const resonance=sub*.48*Math.sin(phase*.25-.24)+.22*Math.sin(phase*.5+.20);
      const valve=edge*.65*Math.sin(phase*4+.6)*Math.exp(-firing*5);
      const texture=(Math.sin(TAU*1079*t)+Math.sin(TAU*1303*t))*.027;
      samples[i]=.76*Math.tanh((exhaust*1.45+resonance+valve+texture)*1.4);
    }
    buffers.set(cylinders,buffer);
    return buffer;
  }
  function replace(cylinders){
    const rate=source?.playbackRate.value??1;
    if(source){source.stop();source.disconnect();}
    source=context.createBufferSource();
    source.buffer=loop(cylinders);source.loop=true;source.playbackRate.value=rate;
    source.connect(filter);source.start();
    voice=cylinders;
  }
  function pop(now,volume,pitch){
    if(!popBuffer){
      popBuffer=context.createBuffer(1,Math.round(context.sampleRate*.12),context.sampleRate);
      const samples=popBuffer.getChannelData(0);
      let low=0;
      for(let i=0;i<samples.length;i++){
        const t=i/context.sampleRate,noise=Math.random()*2-1;
        low+=.24*(noise-low);
        samples[i]=(1-Math.exp(-t*2200))*Math.exp(-t*39)*
          (.78*low+.30*noise+.38*Math.sin(TAU*(127*t-290*t*t)));
      }
    }
    const shot=context.createBufferSource(),level=context.createGain();
    shot.buffer=popBuffer;
    shot.playbackRate.value=(.78+Math.random()*.48)*pitch;
    level.gain.value=volume;
    shot.connect(level).connect(output);
    shot.onended=()=>{shot.disconnect();level.disconnect();};
    shot.start(now);
  }
  async function startContext(){
    if(!context){
      const Audio=window.AudioContext||window.webkitAudioContext;
      if(!Audio)throw new Error('Web Audio unavailable');
      context=new Audio();
      context.addEventListener('statechange',label);
      filter=context.createBiquadFilter();filter.type='lowpass';filter.frequency.value=300;filter.Q.value=.48;
      bass=context.createBiquadFilter();bass.type='lowshelf';bass.frequency.value=180;bass.gain.value=4.5;
      gain=context.createGain();gain.gain.value=0;
      output=context.createGain();output.gain.value=1;
      const compressor=context.createDynamicsCompressor();
      compressor.threshold.value=-13;compressor.ratio.value=4;
      filter.connect(bass).connect(gain).connect(output);
      intakeTone=context.createOscillator();intakeTone.type='triangle';
      intakeGain=context.createGain();intakeGain.gain.value=0;
      intakeTone.connect(intakeGain).connect(output);intakeTone.start();
      output.connect(compressor).connect(context.destination);
      // The optional file can be absent in an offline installation.
      fetch('./sounds/engine.wav').then(r=>{
        if(r.ok&&r.status!==204)return r.arrayBuffer();
      }).then(data=>data&&context.decodeAudioData(data)).then(buffer=>{
        if(!buffer)return;
        custom=buffer;
        if(source)replace(voice);
      }).catch(()=>{});
    }
    if(context.state!=='running')await context.resume();
  }
  function unlock(){
    if(muted||context?.state==='running')return Promise.resolve();
    if(!pending){
      pending=startContext().then(()=>{error=context.state!=='running';})
        .catch(()=>{error=true;})
        .finally(()=>{pending=null;label();});
    }
    return pending;
  }
  function toggle(){
    muted=!muted&&context?.state==='running';
    if(context)output.gain.setTargetAtTime(muted||sonic?0:1,context.currentTime,.012);
    label();
    return unlock();
  }
  function enable(){
    muted=false;
    if(context)output.gain.setTargetAtTime(sonic?0:1,context.currentTime,.012);
    label();
    return unlock();
  }
  for(const button of buttons)button.onclick=toggle;
  label();
  return {unlock,toggle,enable,update(car,rpm,throttle,garage,limiter,spatial=null){
    if(context?.state!=='running')return;
    const aboveMach=Boolean(spatial?.sonic);
    if(aboveMach!==sonic){
      sonic=aboveMach;
      output.gain.setTargetAtTime(muted||sonic?0:1,context.currentTime,.008);
    }
    updateSiren(spatial?.siren,spatial);
    if(car.animal){
      gain.gain.setTargetAtTime(0,context.currentTime,.03);
      intakeGain.gain.setTargetAtTime(0,context.currentTime,.03);
      previousLoad=0;burstUntil=0;
      return;
    }
    const cylinders=cylinderProfiles[car.cylinders]?car.cylinders:(car.powertrain==='compact'?3:['gt','hybrid'].includes(car.powertrain)?6:4);
    if(!source||voice!==cylinders)replace(cylinders);
    const now=context.currentTime;
    const rev=Math.min(1,rpm/Math.max(1,limiter.limit));
    const cut=limiter.active&&throttle>.5&&Math.floor(now*31)%3!==0;
    source.playbackRate.setTargetAtTime(Math.max(.17,.84*(rpm/BASE_RPM)**.83)*(cut?.966:1)*(spatial?.pitch??1),now,.034);
    filter.frequency.setTargetAtTime((330+rev*390+throttle*960)*(spatial?.cutoff??1),now,.045);
    const quiet=muted||spatial?.silent;
    const distance=spatial?.volume??1;
    const pitch=spatial?.pitch??1;
    const supercharged=car.intake==='supercharger';
    const whine=car.intake==='turbo'||supercharged;
    intakeTone.frequency.setTargetAtTime((supercharged?rpm*.056+100:290+760*rev)*pitch,now,.08);
    intakeGain.gain.setTargetAtTime(quiet||!whine?0:throttle**2*rev*(supercharged?.014:.009)*distance*(garage?.25:1),now,.075);
    if(spatial?.silent||garage||spatial?.noPops){burstUntil=0;previousLoad=0;}
    else{
      if(previousLoad>.44&&throttle<.23&&rpm>2350){
        burstUntil=now+Math.min(1.35,.68+rev*.75);
        nextPop=now+.025;
      }
      if(now>=nextPop&&now<burstUntil&&throttle<.3){
        const strength=Math.min(1,(.3+rev*.66)*(.65+Math.random()*.55));
        if(!muted)pop(now,(.12+.27*strength)*distance,pitch);
        onAfterfire?.(strength);
        nextPop=now+.09+Math.random()*.16;
      }
      if(throttle>.35)burstUntil=0;
      previousLoad=throttle;
    }
    gain.gain.setTargetAtTime(muted||spatial?.silent?0:(.14+throttle*.15+rev*.045)*(garage?.37:1)*(cut?.34:1)*(spatial?.volume??1),now,.026);
  }};
}
