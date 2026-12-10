import {performancePoints} from './pp.js';
export const tireOptions=['street','sport','race','raceSoft','rain'];
const drivetrains=['FF','FR','MR','RR','AWD'];
const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;

export function raceRulesOK(rules){
  return rules&&typeof rules.enabled==='boolean'&&typeof rules.trackLimits==='boolean'&&
    (rules.maxPP===undefined||integer(rules.maxPP,0,3000))&&
    (rules.maxPower===undefined||integer(rules.maxPower,0,100000))&&integer(rules.minWeight,0,5000)&&integer(rules.maxSpeed,0,2000)&&
    Array.isArray(rules.tires)&&rules.tires.length>0&&rules.tires.every(tire=>tireOptions.includes(tire))&&
    ['any',...drivetrains].includes(rules.drive)&&typeof rules.noAssists==='boolean';
}

export function raceEligibility(rules,car){
  if(rules.maxPP&&performancePoints(car)>rules.maxPP)return 'PP上限を超えています。';
  if(!rules.enabled)return '';
  if(rules.maxPower&&car.hp>rules.maxPower)return '出力上限を超えています。';
  if(rules.minWeight&&car.kg<rules.minWeight)return '最低重量を下回っています。';
  if(!rules.tires.includes(car.tire))return '指定されたタイヤを装着してください。';
  if(rules.drive!=='any'&&rules.drive!==car.drive)return '指定された駆動方式に合わせてください。';
  if(rules.noAssists&&car.assists)return '走行アシスト・ABS・TCSをOFFにしてください。';
  return '';
}

export function contactBetween(a,b){
  if(a.y+a.height<=b.y||b.y+b.height<=a.y)return null;
  const dx=b.x-a.x,dz=b.z-a.z;
  const directions=p=>[[Math.cos(p.heading),-Math.sin(p.heading)],[Math.sin(p.heading),Math.cos(p.heading)]];
  const ax=directions(a),bx=directions(b);
  const radius=(p,axes,x,z)=>.5*(p.width*Math.abs(x*axes[0][0]+z*axes[0][1])+
    p.length*Math.abs(x*axes[1][0]+z*axes[1][1]));
  let result=null;
  for(const [x,z] of [...ax,...bx]){
    const d=dx*x+dz*z;
    const overlap=radius(a,ax,x,z)+radius(b,bx,x,z)-Math.abs(d);
    if(overlap<=0)return null;
    if(!result||overlap<result.depth){
      const side=d<0?-1:1;
      result={x:x*side,z:z*side,depth:overlap};
    }
  }
  return result;
}

export function raceOrder(members,progress){
  return [...members].sort((a,b)=>{
    if(a.finish!=null||b.finish!=null)return (a.finish??Infinity)-(b.finish??Infinity)||a.slot-b.slot;
    if(a.dnf&&b.dnf)return a.slot-b.slot;
    return Number(a.dnf)-Number(b.dnf)||(progress[b.id]??-1)-(progress[a.id]??-1)||a.slot-b.slot;
  });
}
