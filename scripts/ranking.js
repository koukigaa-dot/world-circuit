import {performancePoints,ppProfile,ppRules} from './pp.js';
export const regulations={
  open:{name:'PP無制限',rule:'PP上限なし'},
  ...Object.fromEntries(Object.entries(ppRules).map(([id,pp])=>[id,{name:pp+' PP以下',rule:'車両の上限 '+pp+' PP'}]))
};
export function eligible(rule,car,tune){
  return !(rule in ppRules)||performancePoints(ppProfile(car,tune))<=ppRules[rule];
}
export function loadRanking(storage){
  const key='wc-ranking-v1';
  const initial={players:[{id:'local',name:'プレイヤー1'}],records:[],player:'local',rule:'open'};
  let data=initial;
  try{
    const saved=JSON.parse(storage.getItem(key));
    if(saved?.players?.length&&Array.isArray(saved.records))data={...initial,...saved};
  }catch{}
  if(!Object.hasOwn(regulations,data.rule))data.rule='open';
  const save=()=>{try{storage.setItem(key,JSON.stringify(data));}catch{}};
  return {
    data,save,
    addPlayer(name){
      const existing=data.players.find(p=>p.name===name);
      const id=existing?.id??crypto.randomUUID();
      if(!existing)data.players.push({id,name});
      data.player=id;save();
    },
    matching(course,weather,rule){
      return data.records.filter(r=>r.course===course&&r.weather===weather&&r.rule===rule).sort((a,b)=>a.ms-b.ms);
    },
    record(context,seconds,car){
      const ms=Math.round(seconds*1000);
      if(!Number.isFinite(ms)||ms<=0)return;
      const match=r=>['course','weather','rule','player'].every(k=>r[k]===context[k]);
      const index=data.records.findIndex(match);
      if(index>=0&&data.records[index].ms<=ms)return;
      const entry={...context,ms,car};
      if(index<0)data.records.push(entry);else data.records[index]=entry;
      save();
    }
  };
}
export function formatLap(ms){
  return Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')+'.'+String(ms%1000).padStart(3,'0');
}
