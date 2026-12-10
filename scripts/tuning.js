import {engineTypes,engineType} from '../js/engine-types.js';
import {drawDyno} from './dyno.js';
import {engineProfile} from '../js/powertrain.js';

const drivetrain=[
  ['drive','駆動方式',[['FF','FF'],['FR','FR'],['MR','MR'],['RR','RR'],['AWD','AWD']]],
  ['layout','エンジン配置',[['front','フロント'],['mid','ミッド'],['rear','リア']]],
  ['frontSplit','AWDの駆動力配分',10,90,1,'%',v=>'前 '+v+'% / 後 '+(100-v)+'%'],
  ['kg','基準車重',650,2600,10,'kg'],
  ['frontWeight','基準重量配分',30,70,1,'%',v=>'前 '+v+'% / 後 '+(100-v)+'%'],
  ['cgOffset','重心の前後（＋で前）',-45,45,1,'cm'],
  ['cgHeight','重心高',28,78,1,'cm'],
  ['ballast','バラスト重量',0,300,1,'kg'],
  ['ballastPosition','バラスト位置',0,100,1,'%',v=>'前 '+v+'% / 後 '+(100-v)+'%'],
];
const categories=[
  ['エンジン',[
    ['cylinders','エンジン形式',engineTypes.map(([id,code,name,litres,rpm])=>
      [id,code+' · '+name,litres.toFixed(2)+' L / 基準 '+rpm.toLocaleString('ja-JP')+' rpm'])],
    ['displacement','排気量',.6,22,.01,'L'],
    ['intake','吸気方式',[['na','NA / 自然吸気'],['turbo','ターボ'],['supercharger','スーパーチャージャー']]],
    ['induction','過給特性',[['stock','標準'],['low','低回転型'],['high','高回転型']]],
    ['powerPercent','出力リミッター',5,100,1,'%'],
    ['torque','基準トルク',50,1400,5,'Nm'],
    ['limit','レブリミット',4500,20000,50,'rpm'],['peakRpm','最大出力回転数',3000,19800,50,'rpm'],

  ]],
  ['駆動・車体',drivetrain],
  ['ミッション',[
    ['transmission','変速モード',[['AT','AT'],['MT','MT']]],
    ['gearbox','変速機',[['standard','標準'],['dct','DCT'],['cvt','CVT']]],
    ['gearCount','ギア段数',4,12,1,'速'],
    ['finalDrive','ファイナルギア',2,6,.05,''],
    ['speedLimitMode','速度リミッター',[['on','制限あり'],['off','制限なし']]],
    ['top','設定速度',130,420,5,'km/h'],
    ...Array.from({length:12},(_,i)=>['gear'+(i+1),(i+1)+'速 ギア比',.45,5.8,.01,'']),
  ]],
  ['足回り・ブレーキ',[
    ['springFront','前スプリング',65,155,1,'%'],['springRear','後スプリング',65,155,1,'%'],
    ['damperFront','前ダンパー',60,160,1,'%'],['damperRear','後ダンパー',60,160,1,'%'],
    ['toeFront','前トー角（＋でトーイン）',-2,2,.05,'°'],['toeRear','後トー角（＋でトーイン）',-2,2,.05,'°'],
    ['brakeBalance','ブレーキ前後配分',48,78,1,'%',v=>'前 '+v+'% / 後 '+(100-v)+'%'],
    ['brakeForce','ブレーキ強度',65,150,1,'',v=>(v/100).toFixed(2)+' 倍'],
    ['tireGrip','タイヤのグリップ補正',80,120,1,'%'],
    ['maxSteer','最大舵角',15,65,1,'°'],
    ['yawResponse','旋回応答',75,125,1,'%'],
  ]],
  ['空力',[
    ['cd','空気抵抗係数 Cd',.20,.65,.01,''],
    ['downforce','ダウンフォース係数',-.10,1.2,.01,''],
    ['aeroFront','ダウンフォース前方配分',20,65,1,'%'],
  ]],
];
const yarisCategory=['ヤリス専用チート',[
  ['yarisTorque','チート最大トルク',1000,2800,5,'Nm'],
  ['yarisGrip','チートタイヤグリップ',100,500,5,'%'],
  ['yarisGuard','スピン抑制',0,250,5,'%'],
  ['yarisAero','チートダウンフォース',0,3,.05,''],
]];
function tuningValues(car,tune){
  const p=engineProfile(car);
  const raw=car.engineSetup;
  const defaults={...car,powerPercent:raw.powerPercent??100,induction:raw.induction??'stock',gearbox:raw.gearbox??'standard',gearCount:p.ratios.length,speedLimitMode:car.speedLimiter?'on':'off',kg:car.chassisBaseline,torque:car.baseTorque,cgOffset:raw.cgOffset??0,cgHeight:Math.round(car.cgHeight*100),
    ballast:raw.ballast??0,ballastPosition:raw.ballastPosition??50,
    springFront:car.springFront*100,springRear:car.springRear*100,damperFront:car.damperFront*100,damperRear:car.damperRear*100,
    limit:p.redline,peakRpm:p.peak,cylinders:car.cylinders??(car.powertrain==='compact'?3:['gt','hybrid'].includes(car.powertrain)?6:4),
    frontSplit:Math.round((car.frontSplit??.41)*100),frontWeight:Math.round(car.baseFrontWeight*100),finalDrive:p.final,
    brakeBalance:Math.round((car.brakeBalance??.64)*100),brakeForce:(car.brakeForce??1)*100,tireGrip:(car.tireGrip??1)*100,yawResponse:(car.yawResponse??1)*100,
    aeroFront:(car.aeroFront??(tune.wing?.27:.45))*100};
  Object.assign(defaults,{yarisTorque:car.baseTorque,yarisGrip:Math.round((car.tireGrip??1)*100),
    yarisGuard:Math.round(car.spinGuard*100),yarisAero:car.downforce});
  p.ratios.forEach((ratio,i)=>{defaults['gear'+(i+1)]=ratio;});
  return defaults;
}
export function setupTuning(garage,save){
  const pane=garage.querySelector('.tuningPane');
  const ids=['engine','chassis','gearbox','suspension','aero','yaris'];
  garage.querySelector('.tuningReset').onclick=()=>save();
  return function refresh(car,tune){
    const values=tuningValues(car,tune);
    const sections=car.secret?[...categories,yarisCategory]:categories;
    const expanded=new Set(Array.from(pane.querySelectorAll('details[open]'),row=>row.dataset.key));
    const focused=document.activeElement;
    const focusKey=pane.contains(focused)?focused.closest('details')?.dataset.key:null;
    drawDyno(garage.querySelector('.dyno'),car,car.engine);
    pane.replaceChildren();
    sections.forEach(([title,fields],index)=>{
      const section=document.createElement('section'),heading=document.createElement('h3');
      section.className='setupGroup';
      section.id='setup-'+ids[index];
      heading.textContent=title;section.append(heading);
      for(const [key,title,min,max,step,unit,format] of fields){
        if(values.gearbox==='cvt'&&(key==='transmission'||key==='gearCount'||/^gear\d+$/.test(key)))continue;
        if(car.secret&&['torque','tireGrip','downforce'].includes(key))continue;
        if(values[key]===undefined||key==='frontSplit'&&car.drive!=='AWD'||key==='top'&&!car.speedLimiter||key==='induction'&&car.intake!=='turbo')continue;
        const row=document.createElement('details'),name=document.createElement('summary');
        row.dataset.key=key;row.open=expanded.has(key);
        row.className='tuningRow';name.textContent=title;row.append(name);
        if(Array.isArray(min)){
          const group=document.createElement('div');group.className='tuningChoices';
          name.dataset.selected=min.find(([value])=>value===values[key])?.[1]??'';
          if(key==='cylinders'){
            group.classList.add('engineChoices');
            const current=engineType(values[key]);
            name.dataset.selected=current?.[1]??'';
          }
          for(const [value,label,detail] of min){
            const button=document.createElement('button');
            button.textContent=label;button.setAttribute('aria-pressed',String(value===values[key]));
            if(detail){
              const description=document.createElement('small');
              description.textContent=detail;button.append(description);
            }
            button.onclick=()=>save(key,value);
            group.append(button);
          }
          row.append(group);
        }else{
          const input=document.createElement('input'),output=document.createElement('output');
          input.type='range';input.min=Math.min(min,values[key]);input.max=Math.max(max,values[key]);input.step=step;input.value=values[key];
          input.setAttribute('aria-label',title);
          const show=value=>{output.textContent=format?format(value):value+(unit?' '+unit:'');};
          show(values[key]);name.append(output);
          input.oninput=()=>show(Number(input.value));
          input.onchange=()=>save(key,Number(input.value));
          row.append(input);
        }
        section.append(row);
      }
      pane.append(section);
    });
    if(focusKey){
      const row=pane.querySelector('[data-key="'+focusKey+'"]');
      (row?.querySelector('[aria-pressed=true],input')??row?.querySelector('summary'))?.focus({preventScroll:true});
    }
  };
}
