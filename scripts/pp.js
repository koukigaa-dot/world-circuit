export const ppLimits=[400,500,600,700,800,1000,1200];
export const ppRules=Object.fromEntries(ppLimits.map(pp=>['pp'+pp,pp]));
export const tirePoints={street:0,sport:33,race:66,raceSoft:82,rain:20};
const bounded=(value,min,max,fallback)=>Number.isFinite(value)?Math.max(min,Math.min(max,value)):fallback;

export function performancePoints(car){
  const hp=bounded(car.hp,0,30000,0),kg=bounded(car.kg,250,10000,1500);
  const drive={FF:0,FR:9,MR:14,RR:9,AWD:13}[car.drive]??0;
  const aero=bounded(car.aero,-.2,3.4,0),drag=bounded(car.drag,.18,.8,.33);
  const brakes=bounded(car.brakes,.5,1.5,1),grip=bounded(car.grip,.65,4,1);
  const speed=bounded(car.speed,60,440,260);
  return Math.round(188+158*Math.log2(1+hp*10/kg)+(tirePoints[car.tire]??33)+drive+
    38*aero+50*(.34-drag)+38*(brakes-1)+80*Math.log2(grip)+.18*(speed-200));
}

export function ppProfile(car,tune){
  return {hp:car.hp,kg:car.kg,drive:car.drive,tire:tune.tires,
    aero:(car.downforce??0)+(tune.wing?.29:0),drag:(car.cd??.33)+(tune.wing?.038:0),
    brakes:car.brakeForce??1,grip:car.tireGrip??1,speed:car.speedLimiter?car.top:320};
}

export function suggestTune(tune,target,style,evaluate,vehicle){
  const preferences={
    grip:{tires:['raceSoft','race','sport','street'],weight:2,wing:!vehicle.lockedAppearance,
      performance:{brakeForce:115,top:260,finalDrive:4.20}},
    normal:{tires:['sport','street','race'],weight:0,wing:false,
      performance:{brakeForce:100,top:285,finalDrive:3.65}},
    straight:{tires:['street','sport'],weight:0,wing:false,
      performance:{brakeForce:95,top:420,finalDrive:2.80}},
  };
  const preset=preferences[style];
  if(!preset||!Number.isFinite(target))return null;
  const {transmission,gearbox}=tune.performance??{};
  const performance={transmission,gearbox,...preset.performance,speedLimitMode:'on'};
  if(vehicle.secret)Object.assign(performance,{
    yarisTorque:style==='straight'?2800:style==='grip'?1400:1000,
    yarisGrip:style==='grip'?150:100,yarisAero:style==='grip'?.85:.2,yarisGuard:130,
  });
  const candidate={...tune,performance,engine:style==='straight'?2:0,weight:preset.weight,wing:preset.wing,
    assist:'normal',abs:true,tcs:true};
  const limits=[performance.top,Math.min(performance.top,220),Math.min(performance.top,170),130];
  for(const [tier,top] of limits.entries())for(const ballast of [0,150,300]){
    for(const tires of preset.tires){
      const setup={...candidate,tires,performance:{...performance,top,ballast,powerPercent:5}};
      if(tier===3&&vehicle.secret)Object.assign(setup.performance,{yarisGrip:style==='grip'?115:100,yarisAero:style==='grip'?.35:.2});
      if(evaluate(setup)>target)continue;
      let low=5,high=100;
      while(low<high){
        const mid=Math.ceil((low+high)/2);
        setup.performance.powerPercent=mid;
        if(evaluate(setup)<=target)low=mid;
        else high=mid-1;
      }
      setup.performance.powerPercent=low;
      if(evaluate(setup)<=target)return setup;
    }
  }
  return null;
}
