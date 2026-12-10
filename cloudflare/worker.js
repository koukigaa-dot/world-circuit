import {ppRules} from '../scripts/pp.js';
import {raceEligibility,raceRulesOK} from '../scripts/race-rules.js';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validPose=pose=>Array.isArray(pose)&&pose.length===7&&
  pose.every(value=>Number.isFinite(value)&&Math.abs(value)<100000)&&Number.isInteger(pose[6])&&pose[6]>0;
const conditions=['sun','cloud','damp','rain'];
const startModes=['standing','rolling'];
const rules=['open',...Object.keys(ppRules)];
const courseOK=n=>Number.isInteger(n)&&n>=0&&n<31&&n!==29;
const rankingCourseOK=n=>courseOK(n)||n===31; // Revised driving-school layout.
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const invalid=(message='入力が不正です。',status=400)=>json({error:message},status);

async function bodyOf(request){
  const reader=request.body?.getReader();
  if(!reader)throw new Error('body');
  const decoder=new TextDecoder();
  let total=0,body='';
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    total+=value.byteLength;
    if(total>24000){await reader.cancel();throw new Error('body too large');}
    body+=decoder.decode(value,{stream:true});
  }
  return JSON.parse(body+decoder.decode());
}
const safeText=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max&&!/[\u0000-\u001f\u007f]/.test(value);

export default {
  async fetch(request,env){
    const url=new URL(request.url),path=url.pathname;
    if(!path.startsWith('/api/'))return env.ASSETS.fetch(request);
    if(path==='/api/status'&&request.method==='GET')return json({online:true,rooms:true});
    if(path==='/api/rankings'&&request.method==='GET'){
      const course=Number(url.searchParams.get('course')),weather=url.searchParams.get('weather'),rule=url.searchParams.get('rule');
      if(!url.searchParams.has('course')||!rankingCourseOK(course)||!conditions.includes(weather)||!rules.includes(rule))return invalid();
      const {results}=await env.RANKINGS.prepare(
        'SELECT name, car, ms, pp FROM best_laps WHERE course=? AND weather=? AND rule=? ORDER BY ms, updated_at, player LIMIT 30'
      ).bind(course,weather,rule).all();
      return json({results});
    }
    if(request.method!=='POST')return invalid('未対応の操作です。',405);
    if(request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)return invalid('オリジンが異なります。',403);
    let input;
    try{input=await bodyOf(request);}catch{return invalid();}
    if(!input||typeof input!=='object')return invalid();
    if(path==='/api/room'){
      const {code,ticket,action,signal,to,settings,car}=input;
      if(typeof code!=='string'||!/^[A-HJ-NP-Z2-9]{6}$/.test(code)||
        typeof ticket!=='string'||!uuid.test(ticket)||
        !['create','join','poll','signal','ready','prepared','unprepare','vote','start','finish','leave'].includes(action))return invalid();
      if(action==='prepared'&&(!safeText(input.name,32)||!conditions.includes(input.weather)||!startModes.includes(input.startMode??'standing')))return invalid('名前と天候を入力してください。');
      if(action==='vote'&&!courseOK(input.course))return invalid('このコースには投票できません。');
      if(action==='create'&&(!settings||!courseOK(settings.course)||!conditions.includes(settings.weather)||
        !Number.isInteger(settings.capacity)||settings.capacity<2||settings.capacity>8||
        !Number.isInteger(settings.laps)||settings.laps<1||settings.laps>10||!raceRulesOK(settings.rules)))return invalid();
      if((['create','join'].includes(action)&&!safeText(input.name,32))||(['create','join','prepared'].includes(action)&&(!car||
        ![car.hp,car.kg,car.width,car.height,car.length].every(Number.isFinite)||
        car.hp<0||car.kg<1||car.width<.3||car.width>6||car.height<.25||car.height>5||car.length<.5||car.length>14||
        (car.assetId!=null&&(typeof car.assetId!=='string'||!/^[a-z0-9-]{1,40}$/.test(car.assetId)))||
        !Number.isInteger(car.model)||car.model<0||car.model>99)))return invalid();
      if(input.pose!==undefined&&(action!=='poll'||!validPose(input.pose)))return invalid();
      if(action==='signal'&&(!Number.isInteger(to)||to<0||to>7||
        !['offer','answer'].includes(signal?.type)||typeof signal.sdp!=='string'||signal.sdp.length>22000))return invalid();
      return env.MATCHMAKER.get(env.MATCHMAKER.idFromName('room:'+code))
        .fetch('https://match.internal/room',{method:'POST',body:JSON.stringify(input)});
    }
    const {course,weather,rule}=input;
    if(!rankingCourseOK(course)||!conditions.includes(weather)||!rules.includes(rule))return invalid();
    if(path==='/api/rankings'){
      const {player,name,car,ms,pp}=input;
      if(!Number.isInteger(pp)||pp<0||pp>3000||pp>(ppRules[rule]??Infinity))return invalid();
      if((typeof player!=='string'||!uuid.test(player))||!safeText(name,32)||!safeText(car,90)||!Number.isInteger(ms)||ms<5000||ms>3600000)return invalid();
      await env.RANKINGS.prepare(`INSERT INTO best_laps(course,weather,rule,player,name,car,ms,updated_at,pp)
        VALUES(?,?,?,?,?,?,?,unixepoch(),?)
        ON CONFLICT(course,weather,rule,player) DO UPDATE SET name=excluded.name,car=excluded.car,
        ms=excluded.ms,pp=excluded.pp,updated_at=excluded.updated_at WHERE excluded.ms<best_laps.ms`)
        .bind(course,weather,rule,player,name.trim(),car.trim(),ms,pp).run();
      return json({saved:true});
    }
    return invalid('見つかりません。',404);
  }
};

export class Matchmaker {
  constructor(ctx){this.storage=ctx.storage;}
  async fetch(request){
    const input=await request.json();
    const {ticket,action,signal,to,settings,car,name}=input;
    return this.storage.transaction(async tx=>{
      const now=Date.now();
      let state=await tx.get('room');
      if(state?.expires<=now){
        const keys=[...await tx.list({prefix:'signal:'})].map(([key])=>key);
        if(keys.length)await tx.delete(keys);
        await tx.delete('room');state=null;
      }
      if(action==='create'){
        if(state)return invalid('部屋コードが使用中です。',409);
        state={settings,phase:'lobby',expires:now+15*60000,members:[]};
      }
      if(!state)return invalid('部屋が見つかりません。',404);
      if(state.phase==='done'&&state.returnAt&&now>=state.returnAt){
        state.members=state.members.filter(p=>!p.left&&now-p.seen<22000);
        for(const p of state.members){
          delete p.finish;delete p.grid;delete p.vote;delete p.weather;
          p.prepared=false;p.ready=false;p.dnf=false;
        }
        delete state.startAt;delete state.returnAt;delete state.finishBy;
        state.phase='lobby';state.expires=now+15*60000;
      }
      if(state.phase==='lobby')state.members=state.members.filter(p=>now-p.seen<18000);
      let self=state.members.find(p=>p.ticket===ticket);
      if(!self&&['create','join'].includes(action)){
        if(state.phase!=='lobby'||state.members.length>=state.settings.capacity)return invalid('入室できません。',409);
        const slot=Array.from({length:8},(_,i)=>i).find(i=>!state.members.some(p=>p.slot===i));
        self={ticket,id:crypto.randomUUID(),name:name.trim(),car,slot,seen:now,ready:false,dnf:false};
        state.members.push(self);
      }
      if(!self)return invalid('部屋から退出しました。',403);
      self.seen=now;
      if(action==='poll'||action==='ready')self.supportsRelay=input.relay===true;
      if(action==='leave'){
        if(state.phase==='done'&&state.returnAt&&now>=state.returnAt){
        state.members=state.members.filter(p=>!p.left&&now-p.seen<22000);
        for(const p of state.members){
          delete p.finish;delete p.grid;delete p.vote;delete p.weather;
          p.prepared=false;p.ready=false;p.dnf=false;
        }
        delete state.startAt;delete state.returnAt;delete state.finishBy;
        state.phase='lobby';state.expires=now+15*60000;
      }
      if(state.phase==='lobby')state.members=state.members.filter(p=>p!==self);
        else{self.left=true;if(self.finish==null)self.dnf=true;}
      }
      if(action==='prepared'||action==='unprepare'){
        if(state.phase!=='lobby')return invalid('対戦開始後は準備状態を変更できません。',409);
        if(action==='prepared'){
          const issue=raceEligibility(state.settings.rules,car);
          if(issue)return invalid(issue);
          if(!courseOK(self.vote))return invalid('コースに投票してから準備してください。');
          self.car=car;self.name=name.trim();self.weather=input.weather;self.startMode=input.startMode??'standing';
        }
        self.prepared=action==='prepared';
      }
      if(action==='vote'){
        if(state.phase!=='lobby')return invalid('投票は締め切られました。',409);
        self.vote=input.course;self.prepared=false;
      }
      const counts=new Map();
      for(const member of state.members){
        if(courseOK(member.vote))counts.set(member.vote,(counts.get(member.vote)??0)+1);
      }
      const initial=state.settings.course;
      const tally=[...counts].sort(([a,n],[b,m])=>m-n||Number(b===initial)-Number(a===initial)||a-b);
      if(action==='start'){
        if(state.members[0]!==self||state.phase!=='lobby'||state.members.length<2)return invalid('ホストと参加者が2人以上必要です。',409);
        if(!state.members.every(p=>p.prepared))return invalid('全員が準備OKになるまで開始できません。',409);
        state.settings.course=tally[0]?.[0]??initial;
        const weatherVotes=conditions.map(value=>[value,state.members.filter(p=>p.weather===value).length])
          .sort(([a,n],[b,m])=>m-n||Number(b===state.settings.weather)-Number(a===state.settings.weather));
        state.settings.weather=weatherVotes[0][0];
        const rollingVotes=state.members.filter(p=>p.startMode==='rolling').length;
        state.settings.startMode=rollingVotes*2===state.members.length
          ? self.startMode??'standing' : rollingVotes*2>state.members.length?'rolling':'standing';
        const previous=state.previous??[],known=state.members.filter(p=>previous.includes(p.id))
          .sort((a,b)=>previous.indexOf(b.id)-previous.indexOf(a.id));
        const newcomers=state.members.filter(p=>!previous.includes(p.id));
        for(let i=newcomers.length-1;i>0;i--){
          const j=Math.floor(Math.random()*(i+1));[newcomers[i],newcomers[j]]=[newcomers[j],newcomers[i]];
        }
        [...known,...newcomers].forEach((p,i)=>{p.grid=i;});
        state.round=(state.round??0)+1;
        state.phase='connecting';state.connectBy=now+65000;state.relayAt=now+12500;
        state.transport='p2p';
        for(const member of state.members){member.ready=false;delete member.pose;}
        const staleSignals=[...await tx.list({prefix:'signal:'})].map(([key])=>key);
        if(staleSignals.length)await tx.delete(staleSignals);
      }
      if(action==='signal'){
        const peer=state.members.find(p=>p.slot===to&&p!==self);
        const type=self.slot<to?'offer':'answer';
        if(state.phase!=='connecting'||!peer||signal.type!==type)return invalid();
        await tx.put('signal:'+self.slot+':'+to,signal);
      }
      if(action==='ready'&&state.phase==='connecting')self.ready=true;
      if(state.phase==='connecting'){
        if(state.members.some(p=>p.dnf)||now>state.connectBy)state.phase='cancelled';
        else if(state.members.every(p=>p.ready)||
          now>=state.relayAt&&state.members.every(p=>p.supportsRelay&&now-p.seen<5000)){
          state.transport=state.members.every(p=>p.ready)?'p2p':'relay';
          state.phase='race';state.startAt=now+6500;state.raceBy=state.startAt+30*60000;
          state.expires=state.raceBy+15*60000;
          const keys=[...await tx.list({prefix:'signal:'})].map(([key])=>key);
          if(keys.length)await tx.delete(keys);
        }
      }
      if(action==='finish'&&state.phase==='race'&&!self.dnf&&self.finish==null&&now>=state.startAt+5000){
        self.finish=now-state.startAt;

      }
      if(action==='poll'&&state.phase==='race'&&state.transport==='relay'&&now>=state.startAt&&
        !self.dnf&&!self.left&&validPose(input.pose)&&input.pose[6]>(self.pose?.values[6]??0)&&now-(self.pose?.at??0)>=150){
        self.pose={values:input.pose,at:now};
      }
      if(state.phase==='race'){
        for(const p of state.members)if(p.finish==null&&(now-p.seen>22000||now>=state.raceBy))p.dnf=true;
        if(state.members.every(p=>p.dnf||p.finish!=null)){
          state.phase='done';state.returnAt=now+10000;
          state.previous=[...state.members].sort((a,b)=>(a.finish??Infinity)-(b.finish??Infinity)||a.slot-b.slot).map(p=>p.id);
        }
      }
      const members=state.members.map(({id,name,car,slot,grid,finish,dnf,prepared})=>({id,name,car,slot,grid,finish,dnf,prepared:Boolean(prepared)}));
      const signals=[];
      if(state.phase==='connecting')for(const peer of members){
        if(peer.slot===self.slot)continue;
        const value=await tx.get('signal:'+peer.slot+':'+self.slot);
        if(value)signals.push({from:peer.slot,value});
      }
      const relayPoses=state.phase==='race'&&state.transport==='relay'?state.members
        .filter(p=>p!==self&&!p.dnf&&!p.left&&p.pose&&now-p.pose.at<1400)
        .map(p=>({id:p.id,pose:p.pose.values,at:p.pose.at})):undefined;
      await tx.put('room',state);
      return json({self:self.id,phase:state.phase,host:state.members[0]===self,members,signals,
        relayPoses,transport:state.transport,tally,myVote:self.vote,settings:state.settings,round:state.round,serverNow:now,startAt:state.startAt});
    });
  }
}
