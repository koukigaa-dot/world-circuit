import {raceOrder} from './race-rules.js';
export async function onlineRequest(path,data,signal){
  const response=await fetch('/api/'+path,{
    ...(data==null?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),
    signal,cache:'no-store'
  });
  if(!response.headers.get('content-type')?.includes('application/json'))throw new Error('オンラインサービスに接続できません。');
  const value=await response.json();
  if(!response.ok)throw new Error(value.error??'通信に失敗しました。');
  return value;
}

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function gather(pc,signal){
  const until=performance.now()+7500;
  while(pc.iceGatheringState!=='complete'&&performance.now()<until){
    signal.throwIfAborted();
    await wait(100);
  }
  signal.throwIfAborted();
  const {type,sdp}=pc.localDescription;
  if(!/^a=candidate:/m.test(sdp)){
    throw new Error('P2Pで使えるネットワーク経路が見つかりませんでした。');
  }
  return {type,sdp};
}

export function createOnlineRace({status,update,started,opponent,left,returned}){
  let session;
  const request=(s,action,extra)=>onlineRequest('room',{code:s.code,ticket:s.ticket,action,...extra},
    action==='leave'?undefined:s.abort.signal);
  function stop(message=''){
    const old=session;
    session=null;
    if(old){
      old.abort.abort();
      for(const peer of old.peers.values())peer.pc.close();
      void request(old,'leave').catch(()=>{});
      left();
    }
    status(message);
  }
  function bind(s,peer,ch){
    if(ch.label!=='race'){ch.close();return;}
    peer.channel=ch;
    ch.onmessage=e=>{
      if(session!==s||!s.running||s.room.members.find(p=>p.id===peer.member.id)?.dnf||typeof e.data!=='string'||e.data.length>260)return;
      try{
        const p=JSON.parse(e.data);
        if(!Array.isArray(p)||p.length!==7||!p.every(v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<100000))return;
        if(p[6]<=peer.sequence)return;
        peer.sequence=p[6];
        s.progress[peer.member.id]=Math.max(-1,Math.min(s.settings.laps,p[4]));
        opponent(peer.member,p);
      }catch{}
    };
  }
  async function sendDescription(s,peer,type){
    const pc=peer.pc;
    await pc.setLocalDescription(type==='offer'?await pc.createOffer():await pc.createAnswer());
    await request(s,'signal',{to:peer.member.slot,signal:await gather(pc,s.abort.signal)});
  }
  function establish(s,room){
    const self=room.members.find(p=>p.id===room.self);
    function launch(task){void task.catch(error=>{if(session===s)stop(error.message);});}
    for(const member of room.members){
      if(member.id===room.self||s.peers.has(member.slot))continue;
      const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
      const peer={pc,member,sequence:-1};
      s.peers.set(member.slot,peer);
      pc.ondatachannel=e=>bind(s,peer,e.channel);
      if(self.slot<member.slot){
        bind(s,peer,pc.createDataChannel('race',{ordered:false,maxRetransmits:0}));
        launch(sendDescription(s,peer,'offer'));
      }
    }
    for(const {from,value} of room.signals){
      const peer=s.peers.get(from);
      if(!peer||peer.received)continue;
      peer.received=true;
      launch((async()=>{
        await peer.pc.setRemoteDescription(value);
        if(value.type==='offer')await sendDescription(s,peer,'answer');
      })());
    }
  }
  async function join(code,settings,profile){
    if(session)return;
    const s={code,ticket:crypto.randomUUID(),abort:new AbortController(),peers:new Map(),progress:{},lastSend:0,sequence:0};
    session=s;status('部屋に接続中…');
    try{
      let sent=performance.now();
      let room=await request(s,settings?'create':'join',{settings,...profile});
      while(session===s){
        s.room=room;s.settings=room.settings;
        if(room.phase==='cancelled')throw new Error('参加者の切断または接続待ちの時間切れです。');
        if(room.phase==='lobby'&&s.phase==='done'){
          s.start=null;s.running=false;s.finished=false;s.progress={};s.lastSend=0;s.retry=0;s.sending=false;
          left();returned();
        }
        if(room.phase==='connecting')establish(s,room);
        if(room.startAt&&!s.start){
          const halfRTT=Math.min(400,(performance.now()-sent)/2);
          s.start=performance.now()+room.startAt-room.serverNow-halfRTT;
          started(room.settings,room.members.find(p=>p.id===room.self).grid);
        }
        if(room.phase!==s.phase){
          s.phase=room.phase;
          status({lobby:'部屋コード '+code,connecting:'参加者とP2P接続中…',race:'対戦開始を準備中…',done:'順位確定'}[room.phase]);
        }
        update(room,raceOrder(room.members,s.progress));
        if(room.phase==='done'){
          for(const peer of s.peers.values())peer.pc.close();
          s.peers.clear();
        }
        await wait(800);
        if(session!==s)return;
        const ready=room.phase==='connecting'&&s.peers.size===room.members.length-1&&
          [...s.peers.values()].every(peer=>peer.channel?.readyState==='open');
        sent=performance.now();
        room=await request(s,ready?'ready':'poll');
      }
    }catch(error){
      if(session===s)stop(error.message);
    }
  }
  return {
    join,stop,
    get code(){return session?.code;},
    get active(){return !!session;},
    get settings(){return session?.settings;},
    get phase(){return session?.phase;},
    get finished(){return Boolean(session?.finished);},
    get roster(){return session?.room?.members??[];},
    async prepare(car,name,weather,startMode){
      const s=session;
      if(!s||s.phase!=='lobby')return false;
      try{
        const room=await request(s,car?'prepared':'unprepare',car?{car,name,weather,startMode}:undefined);
        if(session!==s)return false;
        s.room=room;
        update(room,raceOrder(room.members,s.progress));
        return true;
      }catch(error){if(session===s)status(error.message);return false;}
    },
    async vote(course){
      const s=session;
      if(!s||s.phase!=='lobby')return false;
      try{
        const room=await request(s,'vote',{course});
        if(session!==s)return false;
        s.room=room;update(room,raceOrder(room.members,s.progress));
        return true;
      }catch(error){if(session===s)status(error.message);return false;}
    },
    async start(){
      const s=session;
      if(!s)return;
      try{await request(s,'start');}catch(error){if(session===s)status(error.message);}
    },
    tick(now,drive,progress){
      const s=session;
      if(!s?.start||s.phase==='done')return s?.phase==='done';
      if(now<s.start){
        status('スタートまで '+Math.ceil((s.start-now)/1000)+' 秒');
        return true;
      }
      if(!s.running){s.running=true;status('対戦中 · '+s.settings.laps+'周');}
      s.progress[s.room.self]=progress;
      if(now-s.lastSend>=50){
        s.lastSend=now;
        const payload=JSON.stringify([drive.x,drive.y,drive.z,drive.heading,progress,drive.u,++s.sequence]);
        for(const {channel} of s.peers.values()){
          if(channel?.readyState==='open'&&channel.bufferedAmount<2048)channel.send(payload);
        }
        const own=s.room.members.find(p=>p.id===s.room.self);
        if(s.finished&&!s.sending&&own.finish==null&&!own.dnf&&now>=(s.retry??0)){
          s.sending=true;s.retry=now+1000;
          void request(s,'finish').catch(()=>{}).finally(()=>{s.sending=false;});
        }
      }
      if(now-(s.lastOrder??0)>=250){
        s.lastOrder=now;update(s.room,raceOrder(s.room.members,s.progress));
      }
      return Boolean(s.finished);
    },
    record(){if(session?.running)session.finished=true;}
  };
}
