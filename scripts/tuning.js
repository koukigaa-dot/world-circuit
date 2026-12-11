import {engineTypes,engineType} from '../js/engine-types.js';
import {drawDyno} from './dyno.js';
import {engineProfile,gearTopSpeed} from '../js/powertrain.js';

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
    ['speedLimitMode','速度リミッター',[['on','制限あり'],['off','制限なし']]],
    ['top','設定速度',130,420,5,'km/h'],
    ['gearRatios','ファイナル・各ギア比','gears'],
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
const descriptions={
  cylinders:'気筒数やエンジン構造を切り替えます。基準回転数・低回転の扱いやすさ・エンジン音・エンジン重量が変化します。',
  displacement:'シリンダー容積の合計です。大きくするほどトルクと馬力が上がりますが、エンジン重量も増えます。',
  intake:'空気の取り込み方です。NAは軽量で素直、ターボは最も高出力（+24 kg）、スーパーチャージャーは低回転から力強く反応します（+33 kg）。',
  induction:'ターボの効き方です。「低回転型」は立ち上がりが扱いやすく、「高回転型」は高回転域の伸びを重視します。',
  powerPercent:'エンジン出力の上限を割合で絞ります。レギュレーション（PP）合わせや、ホイールスピンを抑えたいときに使います。',
  torque:'エンジンの基礎となる回転力（Nm）です。上げるほど加速力と最高出力が伸びます。',
  limit:'エンジンを回せる上限回転数です。高くすると各ギアで引っ張れる速度域が広がります。',
  peakRpm:'最高出力（馬力）を発揮する回転数です。高めにすると高回転の伸びが増し、低めにすると中回転域が扱いやすくなります。',
  drive:'動力を伝えるタイヤです。FFは安定志向、FRは軽快な回頭性、MR/RRはトラクション重視、AWDは加速と悪天候での安定性に優れます。',
  layout:'エンジンの搭載位置です。基本の前後重量配分と旋回特性が決まり、フロントは安定、ミッドは機敏、リアはトラクション寄りになります。',
  frontSplit:'AWD時の前後駆動力配分です。前寄りにすると安定（アンダー寄り）、後寄りにするとFRに近い軽快な曲がりやすさになります。',
  kg:'車体のベース重量です。軽いほど加速・ブレーキ・コーナリングのすべてが鋭くなります。',
  frontWeight:'静止時の前後重量バランスです。前寄りで直進・進入が安定し、後寄りで回頭性とリアトラクションが上がります。',
  cgOffset:'重心位置を前後に微調整します。＋（前寄り）で安定性が増し、−（後寄り）でノーズが入りやすくなります。',
  cgHeight:'重心の高さです。低くするほどコーナリング時のロールやブレーキング時のノーズダイブが抑えられ、姿勢が安定します。',
  ballast:'車体に積むおもりです。車重を増やしてPP調整をしたり、搭載位置と組み合わせて重量バランスを整えられます。',
  ballastPosition:'バラストを積む前後位置です。前寄り（値を上げる）で安定側、後寄り（値を下げる）でリア荷重・トラクション側へ調整できます。',
  transmission:'変速操作を自動（AT）にするか手動（MT）にするかを選びます。MTは任意のタイミングでシフト操作できます。',
  gearbox:'変速機の種類です。DCTは変速時間が短く加速ロスが少ない、CVTは変速ショックなく高効率回転を保ち続けます。',
  gearCount:'前進ギアの段数です。増やすと各段のつながりが細かくなり、パワーバンドを保ちやすくなります。',
  gearRatios:'全ギアに掛かる最終減速比（ファイナル）と各段のギア比をまとめて調整できます。値を大きくすると加速重視、小さくすると最高速重視になります。',
  speedLimitMode:'設定速度による速度リミッターのON/OFFを切り替えます。OFFにすると出力と空力の限界まで加速できます。',
  top:'速度リミッターが作動する上限速度です。リミッター有効時はこの速度付近で加速が抑えられます。',
  springFront:'前輪サスペンションのバネの硬さです。硬くするとノーズダイブとロールが減り応答が鋭くなりますが、硬すぎると旋回時にアンダー寄りになります。',
  springRear:'後輪サスペンションのバネの硬さです。硬くすると加速時の沈み込みとロールが減りオーバー寄り、柔らかくするとリアの接地感が増します。',
  damperFront:'前輪ショックアブソーバーの減衰力（バネの動きを抑える力）です。硬くすると姿勢の揺り返しが減り進入が安定（アンダー寄り）、柔らかくするとターンインでノーズが入りやすくなります。',
  damperRear:'後輪ショックアブソーバーの減衰力です。硬くすると揺り返しが減り切り始めや切り返しが鋭く（オーバー寄り）、柔らかくするとリアの動きが穏やかになります。',
  toeFront:'前輪の向き（＋で内向きのトーイン、−で外向きのトーアウト）です。トーインで直進安定性が増し、トーアウトで回頭性が鋭くなります（大きく付けるとタイヤが発熱します）。',
  toeRear:'後輪の向き（＋でトーイン、−でトーアウト）です。トーインにするほど旋回・ブレーキング時のリア安定性が増し、トーアウトでリアが回りやすくなります。',
  brakeBalance:'前後輪にかける制動力の比率です。前寄りでブレーキング姿勢が安定し、後寄りで進入時にノーズがインを向きやすくなります（強すぎるとスピンしやすくなります）。',
  brakeForce:'フルブレーキ時の最大制動力です。上げるほど強く減速できますが、ABS OFF時はタイヤがロックしやすくなります。',
  tireGrip:'タイヤ全体のグリップ補正です。上げるほど加速・旋回・ブレーキングの限界が高まります。',
  maxSteer:'ハンドルを最大に切ったときのタイヤの切れ角です。大きくすると低速コーナーやヘアピンで小回りが利きます。',
  yawResponse:'ステア入力に対する車体の向き変わりやすさです。高くするとキビキビ曲がり、低くすると落ち着いた挙動になります。',
  cd:'空気抵抗係数です。小さくするほど高速域の抵抗が減り、最高速と高速加速が伸びます。',
  downforce:'走行風で車体を路面へ押し付ける力です。大きくするほど高速コーナーでのグリップと安定性が増します。',
  aeroFront:'ダウンフォースの前後配分です。前寄りにすると高速コーナーでノーズが入りやすく、後寄りにすると高速域のリア安定性が高まります。',
  yarisTorque:'特別仕様ヤリス専用のエンジン基準トルクです。',
  yarisGrip:'特別仕様ヤリス専用のタイヤグリップ倍率です。',
  yarisGuard:'高速域での過度な舵角と横滑りを強力に抑える専用スタビリティ制御の強さです。',
  yarisAero:'特別仕様ヤリス専用の空力ダウンフォース係数です。',
};
const descriptionFor=key=>descriptions[key]??'';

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
    const focusInputKey=pane.contains(focused)?focused.dataset?.inputKey??null:null;
    drawDyno(garage.querySelector('.dyno'),car,car.engine);
    pane.replaceChildren();
    sections.forEach(([title,fields],index)=>{
      const section=document.createElement('section'),heading=document.createElement('h3');
      section.className='setupGroup';
      section.id='setup-'+ids[index];
      heading.textContent=title;section.append(heading);
      for(const [key,title,min,max,step,unit,format] of fields){
        if(values.gearbox==='cvt'&&(key==='transmission'||key==='gearCount'))continue;
        if(car.secret&&['torque','tireGrip','downforce'].includes(key))continue;
        if(min!=='gears'&&(values[key]===undefined||key==='frontSplit'&&car.drive!=='AWD'||key==='top'&&!car.speedLimiter||key==='induction'&&car.intake!=='turbo'))continue;
        const row=document.createElement('details'),name=document.createElement('summary');
        row.dataset.key=key;row.open=expanded.has(key);
        row.className='tuningRow';name.textContent=title;row.append(name);
        const helpText=min==='gears'
          ? descriptionFor(key)+' 速度はレブリミット（'+values.limit.toLocaleString('ja-JP')+' rpm）まで引っ張った場合の理論値です。'
          : descriptionFor(key);
        if(helpText){
          const help=document.createElement('p');
          help.className='tuningHelp';
          help.textContent=helpText;
          row.append(help);
        }
        if(min==='gears'){
          const summaryOut=document.createElement('output');
          name.append(summaryOut);
          const list=document.createElement('div');
          list.className='gearGroup';
          const finalValue=values.finalDrive;
          const finalRow=document.createElement('div'),finalHead=document.createElement('div');
          const finalLabel=document.createElement('span'),finalOut=document.createElement('output');
          const finalInput=document.createElement('input');
          finalRow.className='gearItem gearFinal';finalHead.className='gearItemHead';
          finalLabel.textContent='ファイナルギア';
          finalInput.type='range';finalInput.min=Math.min(2,finalValue);finalInput.max=Math.max(6,finalValue);
          finalInput.step=.05;finalInput.value=finalValue;finalInput.dataset.inputKey='finalDrive';
          finalInput.setAttribute('aria-label','ファイナルギア');
          finalHead.append(finalLabel,finalOut);finalRow.append(finalHead,finalInput);list.append(finalRow);
          const gearEntries=[];
          let cvtNote=null;
          if(values.gearbox==='cvt'){
            cvtNote=document.createElement('div');
            cvtNote.className='gearCvtNote';
            list.append(cvtNote);
          }else{
            for(let i=1;i<=values.gearCount;i++){
              const gKey='gear'+i,ratio=values[gKey];
              if(ratio===undefined)continue;
              const item=document.createElement('div'),head=document.createElement('div');
              const label=document.createElement('span'),meta=document.createElement('span');
              const ratioOut=document.createElement('output'),speedOut=document.createElement('span');
              const input=document.createElement('input');
              item.className='gearItem';head.className='gearItemHead';
              label.textContent=i+'速';meta.className='gearMeta';speedOut.className='gearSpeed';
              input.type='range';input.min=Math.min(.45,ratio);input.max=Math.max(5.8,ratio);
              input.step=.01;input.value=ratio;input.dataset.inputKey=gKey;
              input.setAttribute('aria-label',i+'速 ギア比');
              meta.append(ratioOut,speedOut);head.append(label,meta);item.append(head,input);list.append(item);
              gearEntries.push({key:gKey,input,ratioOut,speedOut});
            }
          }
          const syncGears=()=>{
            const final=Number(finalInput.value);
            finalOut.textContent=final.toFixed(2);
            if(cvtNote){
              const top=Math.round(gearTopSpeed(car,.46,final,values.limit));
              cvtNote.textContent='CVT 理論最高速（最小減速比 0.46 時）: 約 '+top+' km/h';
              summaryOut.textContent='最終 '+final.toFixed(2)+' · 理論 '+top+' km/h';
              return;
            }
            let maxSpeed=0;
            for(const entry of gearEntries){
              const r=Number(entry.input.value);
              const kmh=Math.round(gearTopSpeed(car,r,final,values.limit));
              if(kmh>maxSpeed)maxSpeed=kmh;
              entry.ratioOut.textContent=r.toFixed(2);
              entry.speedOut.textContent='理論 '+kmh+' km/h';
            }
            summaryOut.textContent='最終 '+final.toFixed(2)+' · 最高 '+maxSpeed+' km/h';
          };
          syncGears();
          finalInput.oninput=syncGears;
          finalInput.onchange=()=>save('finalDrive',Number(finalInput.value));
          for(const entry of gearEntries){
            entry.input.oninput=syncGears;
            entry.input.onchange=()=>save(entry.key,Number(entry.input.value));
          }
          row.append(list);
        }else if(Array.isArray(min)){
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
    if(focusInputKey){
      pane.querySelector('input[data-input-key="'+focusInputKey+'"]')?.focus({preventScroll:true});
    }else if(focusKey){
      const row=pane.querySelector('[data-key="'+focusKey+'"]');
      (row?.querySelector('[aria-pressed=true],input')??row?.querySelector('summary'))?.focus({preventScroll:true});
    }
  };
}
