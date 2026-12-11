import {performancePoints,ppProfile,ppLimits,ppRules,suggestTune} from '../scripts/pp.js';
import {buildAIGhost,ghostPose,loadGhosts} from '../scripts/ghost.js';
import {contactBetween,raceEligibility} from '../scripts/race-rules.js';
import {createOnlineRace,onlineRequest,sampleRelayPose} from '../scripts/online.js';
import {loadReplays,applyReplay} from '../scripts/replay.js';
import {setupTouch} from '../scripts/mobile.js';
import {createGamepad} from '../scripts/gamepad.js';
import {regulations,eligible,loadRanking,formatLap} from '../scripts/ranking.js';
import {configureControls,rampPedal} from '../scripts/controls.js';
import {createEngineAudio,passbyAudio} from '../scripts/audio.js';
import {setupTuning} from '../scripts/tuning.js';
import {engineProfile,shiftManual} from './powertrain.js';
import {makeGauges} from './gauges.js';
import * as T from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {cars,specs,makeCar,loadCarUrl,loadCarFile,wheelStyles} from './car.js';
import {courses,createTrack,makeTrackScene,trackMaterials} from './track.js';
import {DrivingState} from './physics.js';
import {conditions,sunDirection,makeWeatherEnvironments,TrackEffects} from './effects.js';

const $=id=>document.getElementById(id);
const storageKey='wc-garage-v3';
const unlockKeys={yaris:'wc-unlock-yaris',safe:'wc-unlock-safe'};
const unlocked=new Set();
for(const [command,key] of Object.entries(unlockKeys)){
  try{if(localStorage.getItem(key)==='1')unlocked.add(command);}catch{}
}
const unlockCommand=car=>car.secret?'yaris':car.unlock;
const vehicleUnlocked=car=>car&&(!unlockCommand(car)||unlocked.has(unlockCommand(car)));
try {
  await start();
} catch(error) {
  console.error(error);
  $('error').hidden=false;
  $('error').textContent='起動できませんでした。Chrome / Edge のハードウェア アクセラレーションと WebGL 2 を確認してください。 '+error.message;
}

async function start(){
  const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(1.6,devicePixelRatio));
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.18;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  renderer.domElement.tabIndex=-1;
  $('viewport').append(renderer.domElement);
  const world=new T.Scene(),garageScene=new T.Scene();
  const camera=new T.PerspectiveCamera(64,1,.07,2100);
  const garageCam=new T.PerspectiveCamera(40,1,.05,80);
  const environment=makeWeatherEnvironments(renderer);
  const materials=trackMaterials();
  const hemi=new T.HemisphereLight(0xc4def4,0x62705a,1.55);
  const sun=new T.DirectionalLight(0xffefd6,3.2);
  sun.castShadow=true;
  sun.shadow.mapSize.set(1024,1024);
  Object.assign(sun.shadow.camera,{left:-34,right:34,top:34,bottom:-34,near:2,far:175});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias=-.00027;sun.shadow.normalBias=.16;
  world.add(hemi,sun,sun.target);
  const effects=new TrackEffects(world);
  prepareGarage(garageScene,renderer);

  let track,trackScene,drive,roadCar,displayCar,cameraMode=0,carSpec;
  let frameMode='',weather='sun',wet=0,weatherBlend=0;
  let routeIndex=0,playback=null,recordFingerprint='';
  const replays=loadReplays(localStorage),lapReplay=loadReplays({});
  const savedGhosts=loadGhosts(localStorage);
  const ghostMenu=$('ghostLevel');
  const ghostLabels={easy:'イージー',normal:'ノーマル',hard:'ハード'};
  try{
    const saved=localStorage.getItem('wc-ghost-level');
    ghostMenu.value=Object.hasOwn(ghostLabels,saved)?saved:'normal';
  }catch{ghostMenu.value='normal';}
  ghostMenu.onchange=()=>{
    try{localStorage.setItem('wc-ghost-level',ghostMenu.value);}catch{}
    refreshGhost();
  };
  let referenceGhost,referenceRun,referenceKey,referenceLoading,ghostResult='';
  const safetyCarIndex=cars.findIndex(car=>car.unlock==='safe');
  function makeGhost(car,asset){
    const ghost=makeCar(car,defaults(cars.indexOf(car)),asset);
    const materials=new Map();
    const ghostMaterial=material=>{
      if(!materials.has(material)){
        const copy=material.clone();
        copy.transparent=true;copy.opacity=.56;copy.depthWrite=false;
        if(copy.emissive){copy.emissive.setHex(0x25567c);copy.emissiveIntensity=.55;}
        materials.set(material,copy);
      }
      return materials.get(material);
    };
    ghost.root.traverse(obj=>{
      obj.castShadow=false;obj.receiveShadow=false;
      if(obj.isMesh)obj.material=Array.isArray(obj.material)?obj.material.map(ghostMaterial):ghostMaterial(obj.material);
    });
    ghost.root.visible=false;
    world.add(ghost.root);
    ghost.release=()=>{
      world.remove(ghost.root);
      for(const material of materials.values())material.dispose();
      ghost.dispose();
    };
    return ghost;
  }
  function updateGhostStatus(){
    const status=$('ghostStatus');
    status.hidden=online.active||Boolean(playback)||!track;
    if(status.hidden)return;
    if(!referenceRun){status.textContent='ゴーストなし · 直線コース';return;}
    const saved=savedGhosts.get(referenceKey);
    const label=referenceRun.ai?'AI基準ゴースト'+(race.rule==='open'?'（700 PP相当）':''):'自己ベストゴースト';
    status.textContent=label+' · '+ghostLabels[ghostMenu.value]+' '+timeText(referenceRun.seconds)+' · '+(ghostResult||
      (saved?'自己ベスト保存済み':'有効ラップでAIを更新すると保存'));
  }
  function refreshGhost(){
    if(referenceGhost)referenceGhost.root.visible=false;
    if(!track||track.config.straight||online.active||playback){
      referenceRun=null;updateGhostStatus();return;
    }
    const level=ghostMenu.value;
    const id=JSON.stringify(level==='hard'?[track.config.name,weather,race.rule]:[track.config.name,weather,race.rule,level]);
    if(referenceKey!==id)ghostResult='';
    if(referenceKey!==id||!referenceRun){
      referenceKey=id;
      const ai=buildAIGhost(track,ppRules[race.rule]??700,wet,level);
      const saved=savedGhosts.get(id);
      referenceRun=saved?.seconds<ai.seconds?saved:ai;
    }
    if(!referenceGhost)referenceGhost=makeGhost(cars[safetyCarIndex]);
    if(!referenceLoading){
      referenceLoading=loadCatalogAsset(safetyCarIndex).then(asset=>{
        const replacement=makeGhost(cars[safetyCarIndex],asset);
        referenceGhost.release();referenceGhost=replacement;
      }).catch(error=>console.warn('ゴースト車両の代替モデルを使用します。',error));
    }
    updateGhostStatus();
  }
  const touch=setupTouch($('touchDrive'));
  let modelSequence=0,source=null,sourceLabel='';
  const temporary=new Map(),catalog=new Map(),assetLoads=new Map();
  function loadCatalogAsset(index){
    if(catalog.has(index))return Promise.resolve(catalog.get(index));
    if(!assetLoads.has(index)){
      assetLoads.set(index,loadCarUrl(cars[index].url).then(asset=>{
        catalog.set(index,asset);
        return asset;
      }).finally(()=>assetLoads.delete(index)));
    }
    return assetLoads.get(index);
  }
  const keys=new Set();
  const gamepad=createGamepad($('padStatus'),$('padBindings'),$('padReset'));
  const ranking=loadRanking(localStorage);
  const race=ranking.data;
  let service=false,connectionMessage='対戦サーバーを確認中です。',rankingView=0,completedLaps=0,soloResult=null,lobbyGarage=false,lobbyHome=false,lobbyBusy=false;
  const ghosts=new Map();
  const scope=()=>({course:courses[routeIndex].rankingCourse??routeIndex,weather,rule:race.rule});
  const home=$('homeScreen'),roomDialog=$('roomDialog');
  let canPrepare=false;
  function refreshReadyButton(){
    const ready=$('roomReady').dataset.prepared==='true';
    $('roomReady').disabled=lobbyBusy||!ready&&(!canPrepare||!$('roomPlayerName').value.trim()||!$('roomPlayerWeather').value);
    $('roomPlayerName').disabled=ready;$('roomPlayerWeather').disabled=ready;$('roomStartMode').disabled=ready;
  }
  function lockRaceControls(locked){document.body.classList.toggle('online-racing',locked);}
  const online=createOnlineRace({
    status(message){
      if($('onlineHud').textContent!==message)$('onlineHud').textContent=message;
      $('onlineHud').hidden=!message||!online.active;
      $('roomStatus').textContent=message;
      $('onlineMatch').textContent=online.active?'対戦を退出':'オンライン対戦';
    },
    update(room,order){
      const {members,settings,phase,self}=room;
      $('roomChoices').hidden=true;$('roomLobby').hidden=false;
      const rules=settings.rules;
      $('roomSummary').textContent='部屋コード '+online.code+' · '+members.length+' / '+settings.capacity+'人 · '+courses[settings.course].name+
        ' · '+conditions[settings.weather].label+' · '+settings.laps+'周 · 上限 '+(rules.maxPP?rules.maxPP+' PP':'なし')+' · 規定'+(rules.enabled?
          'あり / 車重 '+(rules.minWeight||'自由')+' / 速度 '+(rules.maxSpeed||'自由')+
          ' / '+rules.drive+' / '+rules.tires.join(', ')+' / アシスト '+(rules.noAssists?'禁止':'自由')+
          ' / 脱輪 '+(rules.trackLimits?'判定あり':'自由'):'なし');
      $('roomStart').hidden=phase!=='lobby'||!room.host;
      const lobby=phase==='lobby';
      const me=members.find(member=>member.id===self);
      $('roomVote').hidden=!lobby;
      const votes=room.tally??[];
      const own=room.myVote==null?'未投票':courses[room.myVote].name;
      $('roomVoteResult').textContent=lobby?'自分の投票：'+own+' ／ '+(votes.length?
        votes.map(([id,count])=>courses[id].name+' '+count+'票').join('、'):'まだ投票がありません。'):
        '決定コース：'+courses[settings.course].name;
      $('roomGarage').hidden=!lobby;$('roomReady').hidden=!lobby;
      $('roomReady').textContent=me?.prepared?'準備を取り消す':'準備OK';
      $('roomReady').dataset.prepared=String(Boolean(me?.prepared));
      canPrepare=room.myVote!=null;refreshReadyButton();
      $('roomStart').disabled=lobbyBusy||members.length<2||!members.every(member=>member.prepared);
      if(phase==='lobby')$('roomRoster').replaceChildren(...members.map(member=>{
        const li=document.createElement('li');
        const car=member.car;
        li.textContent=member.name+(member.prepared?' · 準備OK ｜ '+(cars[car.model]?.name??'車両')+
          ' ['+(car.assetId??cars[car.model]?.id??'—')+'] ｜ '+performancePoints(car)+' PP / '+car.hp+' PS / '+car.kg+' kg / '+car.drive+' / '+car.tire:' · 準備中');
        return li;
      }));
      else if(phase==='race'||phase==='done'){
        $('roomSummary').textContent+=' · '+(settings.startMode==='rolling'?'ローリング':'スタンディング');
        $('racePositions').hidden=false;
        $('positionsTitle').textContent=phase==='done'?'最終順位':'走行順位';
        $('positionRows').replaceChildren(...order.map(member=>{
          const li=document.createElement('li');
          li.textContent=member.name+(member.dnf?' · DNF':member.finish!=null?' · '+formatLap(member.finish):'');
          li.classList.toggle('self',member.id===self);return li;
        }));
      }
      for(const member of members)if(member.dnf&&ghosts.has(member.id)){
        const ghost=ghosts.get(member.id);
        world.remove(ghost.car.root);ghost.car.dispose();ghosts.delete(member.id);
      }
    },
    started(settings,slot){
      lockRaceControls(true);
      if(settings.course!==routeIndex)changeCourse(settings.course,true);
      if(settings.weather!==weather)changeWeather(settings.weather,true);
      $('track').value=routeIndex;$('weather').value=weather;
      restart();completedLaps=0;
      $('spectatorStatus').hidden=true;
      const rolling=settings.startMode==='rolling';
      const gridIndex=track.wrap(track.n-(rolling?34:8)-Math.floor(slot/2)*(rolling?5:3));
      $('rollingStatus').hidden=!rolling;
      const p=track.points[gridIndex];
      const lateral=(slot%2?1:-1)*Math.min(2.1,track.h*.48);
      const position=track.edge(gridIndex,lateral,.035);
      drive.x=position.x;drive.z=position.z;drive.y=position.y;
      drive.heading=p.heading;drive.contact=track.project(drive.x,drive.z,gridIndex);
      home.hidden=true;roomDialog.close();keys.clear();renderer.domElement.focus({preventScroll:true});
    },
    opponent(member,pose,relayTime){
      let ghost=ghosts.get(member.id);
      const data=member.car.assetId?cars.find(car=>car.id===member.car.assetId):cars[member.car.model];
      if(!ghost&&data){
        const appearance=defaults(cars.indexOf(data));
        if(/^#[0-9a-f]{6}$/i.test(member.car.paint))appearance.paint=member.car.paint;
        if(wheelStyles.includes(member.car.wheels))appearance.wheels=member.car.wheels;
        const {width,length,height}=member.car;
        const build=asset=>{
          const car=makeCar(data,appearance,asset);
          car.root.scale.set(width/car.width,height/car.height,length/car.length);
          car.root.traverse(object=>{object.castShadow=false;});
          return car;
        };
        const cached=catalog.get(cars.indexOf(data));
        const car=build(cached);
        car.root.position.set(...pose.slice(0,3));
        world.add(car.root);
        const entry=ghost={car,dimensions:member.car};ghosts.set(member.id,entry);
        if(data.url&&!cached){
          void loadCatalogAsset(cars.indexOf(data)).then(asset=>{
            if(ghosts.get(member.id)!==entry)return;
            const replacement=build(asset);
            replacement.root.position.copy(entry.car.root.position);
            replacement.root.rotation.copy(entry.car.root.rotation);
            replacement.root.visible=entry.car.root.visible;
            world.remove(entry.car.root);entry.car.dispose();
            entry.car=replacement;world.add(replacement.root);
          }).catch(()=>{});
        }
      }
      if(ghost){
        const now=performance.now();
        if(Number.isFinite(relayTime)){
          if(!ghost.relaySamples||now-ghost.seen>1250)ghost.relaySamples=[];
          const samples=ghost.relaySamples;
          if(!samples.length||samples.at(-1).at<relayTime)samples.push({pose,at:relayTime});
          if(samples.length>12)samples.shift();
        }
        ghost.pose=pose;ghost.seen=now;
      }
    },
    returned(){
      $('roomPlayerWeather').value='';
      if(!roomDialog.open)roomDialog.showModal();
    },
    left(){
      for(const {car} of ghosts.values()){world.remove(car.root);car.dispose();}
      ghosts.clear();$('racePositions').hidden=true;$('spectatorStatus').hidden=true;lockRaceControls(false);
      $('roomChoices').hidden=false;$('roomLobby').hidden=true;
    }
  });
  async function checkOnline(){
    try{
      const status=await onlineRequest('status',undefined,AbortSignal.timeout(3000));
      service=status.rooms===true;
      connectionMessage=service?'部屋を作成するか、招待コードで参加できます。':
        status.mode==='solo'?'ソロ版で起動中です。Windowsでは START_ONLINE_WINDOWS.bat を起動し、http://127.0.0.1:8787/ を開いてください。':
        'このサーバーは対戦ルームに未対応です。最新版のWorkers版を起動してください。';
    }catch{
      service=false;
      connectionMessage='対戦サーバーに接続できません。起動ウィンドウを確認し、ページを再読み込みしてください。';
    }
    $('onlineMatch').hidden=!service;
    $('rankingOnlineLabel').hidden=!service;
    if(service)$('rankingOnline').checked=true;
    if($('rankingDialog').open)showRanking();
    if(roomDialog.open&&!online.active)$('roomStatus').textContent=connectionMessage;
  }
  void checkOnline();
  function openRoom(){
    if(online.active){online.stop();return;}
    if(!$('garage').hidden)setGarage(false);
    $('roomTrack').value=track.config.straight?'0':String(routeIndex);
    $('roomWeather').value=weather;
    $('roomStatus').textContent=connectionMessage;
    if(!service)void checkOnline();
    roomDialog.showModal();
  }
  const currentProfile=()=>({
    name:race.players.find(p=>p.id===race.player)?.name.slice(0,32)||'プレイヤー',
    car:{...ppProfile(carSpec,tune),model:tune.index,assetId:carSpec.id,width:roadCar.width,height:roadCar.height,length:roadCar.length,
      paint:tune.paint,wheels:tune.wheels,tire:tune.tires,drive:carSpec.drive,assists:tune.abs||tune.tcs||tune.assist!=='off'}
  });
  const roomSubmit=(code,settings)=>{
    if(!service){
      $('roomStatus').textContent=connectionMessage;
      void checkOnline();return;
    }
    if(!isSecureContext||!globalThis.RTCPeerConnection){
      $('roomStatus').textContent='Chrome / Edgeで、localhost・127.0.0.1またはHTTPSのURLを開いてください。';return;
    }
    if(!roadCar||playback)return;
    if(cars[tune.index].lockedAppearance&&!source){
      $('roomStatus').textContent='登録3Dモデルの読み込み完了後に参加できます。';return;
    }
    $('roomPlayerName').value='';$('roomPlayerWeather').value='';
    const profile=currentProfile();
    void online.join(code,settings,profile);
  };
  $('roomCreate').onsubmit=e=>{
    e.preventDefault();
    const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code=Array.from(crypto.getRandomValues(new Uint8Array(6)),n=>alphabet[n%alphabet.length]).join('');
    const tires=[...document.querySelectorAll('#roomTires input:checked')].map(input=>input.value);
    if(!tires.length){$('roomStatus').textContent='タイヤを1種類以上選んでください。';return;}
    roomSubmit(code,{course:Number($('roomTrack').value),weather:$('roomWeather').value,
      capacity:Number($('roomCapacity').value),laps:Number($('roomLaps').value),
      rules:{enabled:$('roomRules').checked,maxPP:Number($('roomPP').value),minWeight:Number($('roomWeight').value),
        maxSpeed:Number($('roomSpeed').value),drive:$('roomDrive').value,tires,
        noAssists:$('roomNoAssists').checked,trackLimits:$('roomTrackLimits').checked}});
  };
  $('roomJoin').onsubmit=e=>{e.preventDefault();roomSubmit($('roomCode').value.toUpperCase());};
  $('roomRules').onchange=e=>{$('roomRuleFields').hidden=!e.target.checked;$('roomRuleFields').disabled=!e.target.checked;};
  $('roomClose').onclick=()=>{online.stop();roomDialog.close();};
  roomDialog.addEventListener('cancel',()=>online.stop());
  async function lobbyAction(action){
    if(lobbyBusy||online.phase!=='lobby')return;
    lobbyBusy=true;
    $('roomGarage').disabled=true;$('roomReady').disabled=true;$('roomStart').disabled=true;
    try{await action();}
    finally{$('roomGarage').disabled=false;lobbyBusy=false;refreshReadyButton();}
  }
  $('roomPlayerName').oninput=refreshReadyButton;
  $('roomPlayerWeather').onchange=refreshReadyButton;
  $('roomReady').onclick=()=>void lobbyAction(async()=>{
    const prepared=$('roomReady').dataset.prepared==='true';
    if(!prepared&&(cars[tune.index].lockedAppearance&&!source||$('notice').textContent.startsWith('GLBを読み込んで'))){
      $('roomStatus').textContent='車両の読み込みが終わってから準備OKを押してください。';return;
    }
    const car=prepared?undefined:currentProfile().car;
    if(car){
      const issue=raceEligibility(online.settings.rules,car);
      if(issue){$('roomStatus').textContent=issue;return;}
    }
    if(await online.prepare(car,$('roomPlayerName').value.trim(),$('roomPlayerWeather').value,$('roomStartMode').value))$('roomStatus').textContent=prepared?'準備を取り消しました。':'準備OKです。全員が揃うまでお待ちください。';
  });
  $('roomGarage').onclick=()=>void lobbyAction(async()=>{
    if(!await online.prepare()||!roomDialog.open)return;
    lobbyGarage=true;lobbyHome=!home.hidden;
    home.hidden=true;roomDialog.close();
    document.querySelector('body > header').inert=true;
    $('closeGarage').textContent='ロビーに戻る';
    setGarage(true);
  });
  $('roomVote').onsubmit=e=>{
    e.preventDefault();
    void lobbyAction(async()=>{
      $('roomVoteButton').disabled=true;
      try{await online.vote(Number($('roomVoteTrack').value));}
      finally{$('roomVoteButton').disabled=false;}
    });
  };
  $('roomStart').onclick=()=>void lobbyAction(()=>online.start());
  $('onlineMatch').onclick=openRoom;
  $('homeMulti').onclick=openRoom;
  $('homeSolo').onclick=()=>{online.stop();home.hidden=true;restart();$('openPaddock').click();};
  $('homeBack').onclick=()=>{online.stop();if(playback)stopReplay();setGarage(false);home.hidden=false;keys.clear();};
  function submitOnline(ms){
    if(!service)return;
    const person=race.players.find(p=>p.id===race.player);
    if(!person)return;
    let player=person.id;
    if(player==='local'){
      try{
        player=localStorage.getItem('wc-online-player')??crypto.randomUUID();
        localStorage.setItem('wc-online-player',player);
      }catch{return;}
    }
    void onlineRequest('rankings',{...scope(),player,name:person.name.slice(0,32),car:carSpec.name,ms,pp:performancePoints(ppProfile(carSpec,tune))}).catch(()=>{});
  }
  let lapContext=null;
  function raceStatus(){
    if(!carSpec||!track)return;
    const player=race.players.find(p=>p.id===race.player)?.name??'';
    const rule=regulations[race.rule];
    const compliant=eligible(race.rule,carSpec,tune);
    $('raceContext').textContent=player+' / '+rule.name+' / '+performancePoints(ppProfile(carSpec,tune))+' PP'+
      (!compliant?' · 規定外':drive.lapInvalid?' · ラップ無効':drive.timing&&drive.trackLimitTime>0?' · トラックリミット注意':'');
  }
  function showRanking(){
    $('racePlayer').replaceChildren(...race.players.map(p=>new Option(p.name,p.id)));
    $('racePlayer').value=race.player;
    $('raceRegulation').value=race.rule;
    $('ruleDescription').textContent=regulations[race.rule].rule+'。縁石・緑の路肩は走行可。車体中心が舗装端から1.4 m超の状態が0.25秒続くか、2.4 mを超えるとラップ無効。';
    $('rankingScope').textContent=track.config.name+' / '+({sun:'晴れ',cloud:'曇り',damp:'小雨',rain:'雨'}[weather]);
    const view=++rankingView;
    if(service&&$('rankingOnline').checked&&!track.config.straight){
      renderRanking([], '読み込み中…');
      const query=new URLSearchParams(scope());
      void onlineRequest('rankings?'+query).then(({results})=>{
        if(view===rankingView)renderRanking(results);
      }).catch(()=>{
        if(view===rankingView)renderRanking([], 'オンラインランキングに接続できません。');
      });
    }else{
      const items=ranking.matching(track.config.name,weather,race.rule);
      renderRanking(items.map(r=>({...r,name:race.players.find(p=>p.id===r.player)?.name??'—'})));
    }
  }
  function renderRanking(items,empty='この条件の記録はまだありません。'){
    $('rankingRows').replaceChildren(...items.map((r,i)=>{
      const row=document.createElement('tr');
      for(const value of [i+1,r.name,formatLap(r.ms),r.car,r.pp??'—']){
        const cell=document.createElement('td');cell.textContent=value;row.append(cell);
      }
      return row;
    }));
    if(!items.length){
      const row=document.createElement('tr'),cell=document.createElement('td');cell.colSpan=5;
      cell.textContent=empty;row.append(cell);$('rankingRows').append(row);
    }
  }
  for(const [id,rule] of Object.entries(regulations)){
    $('raceRegulation').add(new Option(rule.name,id));$('pitPP').add(new Option(rule.name,id));
  }
  $('roomPP').add(new Option('PP制限なし','0'));
  for(const pp of ppLimits){
    $('roomPP').add(new Option(pp+' PP以下',pp));$('presetPP').add(new Option(pp+' PP以下',pp));
  }
  $('presetPP').value='600';
  for(const button of document.querySelectorAll('[data-pp-preset]'))button.onclick=()=>{
    const target=Number($('presetPP').value);
    const evaluate=setup=>performancePoints(ppProfile(specs(cars[tune.index],setup),setup));
    const next=suggestTune(tune,target,button.dataset.ppPreset,evaluate,cars[tune.index]);
    if(!next){$('presetStatus').textContent='この車両では上限 '+target+' PP に収まる組み合わせがありません。';return;}
    tune=next;syncControls();rebuildCar();restart();
    $('presetStatus').textContent=button.textContent.trim()+'を適用 · '+evaluate(tune)+' / '+target+' PP（出力 '+tune.performance.powerPercent+'%）';
  };
  $('openRanking').onclick=()=>{keys.clear();showRanking();$('rankingDialog').showModal();};
  $('rankingOnline').onchange=showRanking;
  $('closeRanking').onclick=()=>$('rankingDialog').close();
  $('racePlayer').onchange=e=>{if(online.active)online.stop('プレイヤー変更で対戦を終了しました。');race.player=e.target.value;ranking.save();restart();showRanking();};
  $('raceRegulation').onchange=e=>{if(online.active)online.stop('ルール変更で対戦を終了しました。');race.rule=e.target.value;ranking.save();restart();showRanking();};
  $('playerForm').onsubmit=e=>{
    e.preventDefault();
    const input=$('playerName'),name=input.value.trim();
    if(!name)return;
    ranking.addPlayer(name);input.value='';restart();showRanking();
  };
  const controls=configureControls($('keyConfig'),()=>{keys.clear();showBindings();});
  $('keySettings').onclick=()=>{keys.clear();controls.open();};
  const pressed=action=>[...keys].some(code=>controls.action(code)===action);
  function showBindings(){
    for(const [button,action] of [['camera','camera'],['reset','restart'],['garageToggle','garage'],['sound','sound']]){
      $(button).querySelector('kbd').textContent=controls.primary(action);
    }
    const shift=carSpec?.transmission==='MT'?'　シフト '+controls.labels('down')+' ↓ / '+controls.labels('up')+' ↑':'';
    $('drivingKeys').textContent='加速 '+controls.labels('throttle')+'　ブレーキ '+controls.labels('brake')+
      '　操舵 '+controls.labels('left')+' / '+controls.labels('right')+'　サイド '+controls.labels('handbrake')+'　前進 / 後退 '+controls.labels('reverse')+shift;
  }
  let previewStart=-Infinity;
  let fireAt=-Infinity,fireStrength=0;
  const audio=createEngineAudio([$('sound'),$('pitSound')],strength=>{
    fireAt=performance.now();fireStrength=strength;
  });
  $('previewEngine').onclick=async()=>{
    await audio.enable();
    previewStart=performance.now();
  };
  const unlockAudio=e=>{
    if(e.target.closest?.('#sound,#pitSound')||controls.action(e.code)==='sound')return;
    void audio.unlock();
  };
  addEventListener('click',unlockAudio);
  addEventListener('keydown',unlockAudio);
  const refreshTuning=setupTuning($('garage'),(key,value)=>{
    tune.performance=key?{...tune.performance,[key]:value}:{};
    rebuildCar();
  });
  const garageScroll=$('garage').querySelector('.tune');
  $('garage').querySelector('.garageNav').onclick=e=>{
    const link=e.target.closest('a');
    if(!link)return;
    e.preventDefault();
    const section=document.querySelector(link.hash);
    garageScroll.scrollTop+=section.getBoundingClientRect().top-garageScroll.getBoundingClientRect().top-10;
  };
  const compass={azimuth:-.85,elevation:.24,distance:7.4};
  let drag=null,tune=readTune(),accumulator=0;
  const map=setupMap();
  const drawGauges=makeGauges($('gauges'));
  const axisY=new T.Vector3(0,1,0),target=new T.Vector3(),eye=new T.Vector3();
  const roadRotation=new T.Euler(0,0,0,'YXZ');
  let cameraReady=false;

  function changeCourse(index,keepRace=false){
    if(!keepRace&&online.active)online.stop('コース変更で対戦を終了しました。');
    routeIndex=index;soloResult=null;
    if(!playback)replays.reset();
    const next=createTrack(courses[index]);
    const build=makeTrackScene(next,materials);
    if(trackScene){world.remove(trackScene.group);trackScene.dispose();}
    track=next;trackScene=build;
    world.add(trackScene.group);
    drive=new DrivingState(track);lapContext=null;raceStatus();
    effects.reset();
    map.build(track);
    $('courseName').textContent=track.config.name;
    $('trackDetail').textContent=track.config.location+(track.config.original?'':' · 公開座標ベース');
    $('osmCredit').hidden=!track.config.osm;
    $('trackLength').textContent=(track.config.length/1000).toFixed(3)+' km';
    cameraReady=false;refreshGhost();
  }
  function changeWeather(name,keepRace=false){
    if(name!==weather&&drive){if(!keepRace&&online.active)online.stop('天候変更で対戦を終了しました。');restart();}
    weather=name;wet=name==='rain'?1:name==='damp'?.48:name==='cloud'?.04:0;raceStatus();
    const c=conditions[name];
    sun.intensity=c.sun;hemi.intensity=c.ambient;
    world.background=environment[name].background.texture;
    world.environment=environment[name].reflection.texture;
    world.environmentIntensity=wet?.83:.61;
    world.fog=new T.FogExp2(c.fog,c.density);
    $('surface').textContent=c.label;refreshGhost();
  }
  function changeCamera(){
    cameraMode=(cameraMode+1)%3;
    cameraReady=false;
    $('cameraName').textContent=['CHASE','FAR CHASE','BONNET'][cameraMode];
  }
  function restart(){
    soloResult=null;lapReplay.reset();$('rollingStatus').hidden=true;
    if(!playback)replays.reset();
    fireAt=-Infinity;
    drive.reset();lapContext=null;raceStatus();effects.reset();cameraReady=false;accumulator=0;refreshGhost();
  }
  function rebuildCar(save=true){
    const data=cars[tune.index];
    carSpec=specs(data,tune);
    carSpec.engine=engineProfile(carSpec);
    raceStatus();
    showBindings();
    const next=makeCar(data,tune,source);
    const preview=makeCar(data,tune,source);
    if(roadCar){world.remove(roadCar.root);roadCar.dispose();}
    if(displayCar){garageScene.remove(displayCar.root);displayCar.dispose();}
    roadCar=next;displayCar=preview;
    world.add(roadCar.root);garageScene.add(displayCar.root);
    const stat=[['PP',performancePoints(ppProfile(carSpec,tune))],['車両ID',carSpec.id],['出力',carSpec.hp+' PS'],['トルク',carSpec.torque+' Nm'],['車重',carSpec.kg+' kg'],['エンジン重量',carSpec.engineMass+' kg'],['排気量',carSpec.displacement.toFixed(2)+' L'],
      ['駆動',carSpec.drive],['速度制限',carSpec.speedLimiter?carSpec.top+' km/h':'なし'],['重量出力比',(carSpec.kg/carSpec.hp).toFixed(2)+' kg/PS']];
    $('specs').replaceChildren(...stat.map(([name,value])=>{
      const box=document.createElement('div'),strong=document.createElement('b');
      box.textContent=name;strong.textContent=value;box.append(strong);return box;
    }));
    $('garageVehicle').textContent=carSpec.name;
    syncSiren();
    refreshTuning(carSpec,tune);
    $('rideOut').textContent=(tune.ride>0?'+':'')+tune.ride+' mm';
    $('camberOut').textContent=tune.camber+'°';
    $('notice').textContent=source
      ? sourceLabel+' ｜ 塗装材 '+next.colored+' ｜ 自動検出 '+next.detected+'/4 ｜ 装着 '+next.wheels.length+'/4'
      : '標準3Dモデル';
    for(const field of ['paint','model','yaw','wing','exhaustCount','exhaustLayout'])$(field).disabled=Boolean(data.lockedAppearance);
    if(source&&data.lockedAppearance)$('notice').textContent='オリジナルの外観を使用 ｜ '+data.id;
    $('bodyFit').hidden=!source||Boolean(data.lockedAppearance);
    $('widthMode').value=tune.widthMode;
    $('modelWidth').value=tune.modelWidth;
    $('modelWidthOut').value=tune.modelWidth+'% / '+next.width.toFixed(2)+' m';
    if(source&&next.sideways)$('notice').textContent+=' ｜ 横向きの可能性があります。「モデルの向き」を確認してください。';
    $('wheelFit').hidden=!source||Boolean(data.lockedAppearance&&!data.wheelFit);
    $('wheelMode').disabled=Boolean(data.wheelFit);
    $('wheelMode').value=tune.wheelMode;
    showWheelOffsets();
    $('removeModel').disabled=Boolean(data.lockedAppearance)||!source&&!data.url;
    if(save)writeTune(tune);
  }
  async function activateVehicle(){
    const token=++modelSequence;
    const index=tune.index, data=cars[index];
    const override=temporary.get(index);
    source=override===null?null:override?.root??catalog.get(index)??null;
    sourceLabel=override?.name??data.url??'';
    rebuildCar();
    if(!data.url||override!==undefined||source)return;
    $('notice').textContent='登録3Dモデルを読み込んでいます…';
    try{
      const root=await loadCatalogAsset(index);
      if(token!==modelSequence)return;
      source=root;sourceLabel=data.url;rebuildCar();
    }catch(error){
      if(token===modelSequence)$('notice').textContent='登録3Dモデルの読込に失敗しました。 '+error.message;
    }
  }
  $('model').onchange=async event=>{
    const file=event.target.files?.[0];
    event.target.value='';
    if(!file)return;
    const token=++modelSequence,index=tune.index;
    $('notice').textContent='GLBを読み込んでいます…';
    try{
      const root=await loadCarFile(file);
      if(token!==modelSequence)return;
      if(new T.Box3().setFromObject(root).isEmpty())throw new Error('モデルに表示可能なメッシュがありません。');
      const oldSource=source,oldLabel=sourceLabel;
      source=root;sourceLabel=file.name;
      try{rebuildCar();}
      catch(error){source=oldSource;sourceLabel=oldLabel;throw error;}
      temporary.set(index,{root,name:file.name});
    }catch(error){
      if(token===modelSequence)$('notice').textContent='GLBの読込に失敗しました。 '+error.message;
    }
  };
  const wheelControls=[];
  function showWheelOffsets(){
    const offsets=tune.wheelOffsets?.[$('wheelAxle').value];
    for(const {field,input,output} of wheelControls){
      input.value=offsets?.[field]??0;
      output.value=input.value+' mm';
    }
  }
  for(const [field,label,max] of [['length','前後（＋で前）',1000],['height','上下（＋で上）',500],['width','左右（＋で外）',400],['radius','半径',180]]){
    const wrapper=document.createElement('label'),input=document.createElement('input'),output=document.createElement('output');
    input.type='range';input.min=-max;input.max=max;input.step=10;
    input.oninput=()=>{output.value=input.value+' mm';};
    input.onchange=()=>{
      const axle=$('wheelAxle').value;
      tune.wheelOffsets={...tune.wheelOffsets,[axle]:{...tune.wheelOffsets?.[axle],[field]:Number(input.value)}};
      rebuildCar();
    };
    wrapper.append(label,output,input);$('wheelOffsets').append(wrapper);
    wheelControls.push({field,input,output});
  }
  $('widthMode').onchange=e=>{tune.widthMode=e.target.value;rebuildCar();};
  $('modelWidth').oninput=e=>{$('modelWidthOut').value=e.target.value+'%';};
  $('modelWidth').onchange=e=>{tune.modelWidth=Number(e.target.value);rebuildCar();};
  $('wheelAxle').onchange=showWheelOffsets;
  $('wheelMode').onchange=e=>{tune.wheelMode=e.target.value;rebuildCar();};
  $('resetWheelFit').onclick=()=>{tune.wheelOffsets={};rebuildCar();};
  $('removeModel').onclick=()=>{temporary.set(tune.index,null);void activateVehicle();};
  for(const [i,c] of cars.entries()){
    if(vehicleUnlocked(c))$('vehicle').add(new Option(c.name,i));
  }
  let secretInput='';
  for(const [i,c] of courses.entries()){
    $('track').add(new Option(c.name,i));
    if(!c.straight){$('roomTrack').add(new Option(c.name,i));$('roomVoteTrack').add(new Option(c.name,i));}
  }
  for(const option of $('weather').options)$('roomWeather').add(option.cloneNode(true));
  function syncControls(){
    for(const name of ['paint','flameColor','exhaustCount','exhaustLayout','wheels','engine','weight','tires','ride','camber','yaw','assist'])$(name).value=tune[name];
    $('vehicle').value=tune.index;
    for(const name of ['wing','abs','tcs'])$(name).checked=tune[name];
  }
  for(const name of ['paint','wheels','engine','weight','tires','wing','ride','camber','yaw','assist']){
    const type=['engine','weight','ride','camber','yaw'].includes(name)?'number':name==='wing'?'boolean':'string';
    $(name).addEventListener(['ride','camber','paint'].includes(name)?'input':'change',e=>{
      const input=e.target;
      tune[name]=type==='number'?Number(input.value):type==='boolean'?input.checked:input.value;
      if(name==='assist')writeTune(tune);
      else rebuildCar();
    });
  }
  for(const name of ['exhaustCount','exhaustLayout'])$(name).onchange=e=>{
    tune[name]=e.target.value;
    if(name==='exhaustLayout'&&tune.exhaustLayout==='split'&&tune.exhaustCount==='1'){
      tune.exhaustCount='2';$('exhaustCount').value='2';
    }else if(name==='exhaustCount'&&tune.exhaustCount==='1'&&tune.exhaustLayout==='split'){
      tune.exhaustLayout='center';$('exhaustLayout').value='center';
    }
    rebuildCar();
  };
  function syncSiren(){
    const button=$('sirenDrive'),on=Boolean(tune.sirenOn);
    button.hidden=!carSpec.siren;$('sirenRow').hidden=!carSpec.siren;
    button.textContent=on?'サイレン ON':'サイレン OFF';button.setAttribute('aria-pressed',String(on));
    $('sirenSwitch').checked=on;
  }
  function setSiren(on){tune.sirenOn=on;syncSiren();writeTune(tune);if(on)void audio.enable();}
  $('sirenSwitch').onchange=e=>setSiren(e.target.checked);
  $('sirenDrive').onclick=e=>{setSiren(!tune.sirenOn);e.currentTarget.blur();};
  $('flameColor').onchange=e=>{tune.flameColor=e.target.value;writeTune(tune);};
  for(const name of ['abs','tcs'])$(name).onchange=e=>{tune[name]=e.target.checked;writeTune(tune);};
  $('vehicle').onchange=e=>selectVehicle(Number(e.target.value));
  function selectVehicle(index){
    if(!vehicleUnlocked(cars[index]))return;
    if(online.active&&!lobbyGarage)online.stop('車両変更で対戦を終了しました。');
    tune={...defaults(index),...readSaved().perCar[index],index};
    syncControls();
    void activateVehicle();
    restart();
  }
  $('track').onchange=e=>{changeCourse(Number(e.target.value));e.target.blur();};
  $('weather').onchange=e=>{changeWeather(e.target.value);e.target.blur();};
  $('camera').onclick=e=>{changeCamera();e.currentTarget.blur();};
  $('reset').onclick=e=>{driveAction('restart');e.currentTarget.blur();};
  function setGarage(open){
    if(open&&document.body.classList.contains('online-racing'))return;
    if(open&&online.active&&!lobbyGarage)online.stop('ガレージを開いたため対戦を終了しました。');
    secretInput='';touch.clear();
    $('garage').hidden=!open;$('raceHud').hidden=open;
    $('garageToggle').setAttribute('aria-expanded',String(open));
    keys.clear();drag=null;cameraReady=false;accumulator=0;
    if(!open&&lobbyGarage){
      lobbyGarage=false;
      document.querySelector('body > header').inert=false;
      $('closeGarage').textContent='走行に戻る';
      home.hidden=!lobbyHome;
      if(!roomDialog.open)roomDialog.showModal();
    }
  }
  $('garageToggle').onclick=e=>{setGarage($('garage').hidden);e.currentTarget.blur();};
  $('closeGarage').onclick=e=>{setGarage(false);e.currentTarget.blur();};
  addEventListener('keydown',e=>{
    if($('keyConfig').open||['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName))return;
    const action=controls.action(e.code);
    if(action==='sound'&&!e.repeat){e.preventDefault();audio.toggle();return;}
    if(!home.hidden||roomDialog.open||playback||$('paddock').open||$('rankingDialog').open)return;
    if(!$('garage').hidden&&!e.repeat&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&/^Key[A-Z]$/.test(e.code)){
      secretInput=(secretInput+e.code.slice(3)).slice(-5);
      const command=Object.keys(unlockKeys).find(key=>secretInput.endsWith(key.toUpperCase()));
      if(command){
        secretInput='';
        const index=cars.findIndex(car=>unlockCommand(car)===command);
        if(!unlocked.has(command)){
          unlocked.add(command);
          try{localStorage.setItem(unlockKeys[command],'1');}catch{}
          $('vehicle').add(new Option(cars[index].name,index));
        }
        selectVehicle(index);
        return;
      }
    }
    if(e.target.tagName==='BUTTON'&&e.code==='Space')return;
    if(action==='garage'&&!e.repeat){e.preventDefault();setGarage($('garage').hidden);return;}
    if(!$('garage').hidden){if(e.code==='Escape')setGarage(false);return;}
    if(inputMode!=='keyboard'||!action||e.altKey||e.metaKey||e.ctrlKey&&e.code!=='ControlLeft'&&e.code!=='ControlRight')return;
    e.preventDefault();
    keys.add(e.code);
    if(e.repeat)return;
    driveAction(action);
  });
  function driveAction(action){
    if(action==='camera')changeCamera();
    if(document.body.classList.contains('online-racing')&&action==='restart')return;
    if(action==='restart'){if(online.active)online.stop('再スタートで対戦を終了しました。');restart();}
    if(action==='reverse'&&Math.hypot(drive.u,drive.v)<.4){
      drive.reverse=!drive.reverse;drive.gear=drive.reverse?0:1;drive.u=0;drive.v=0;drive.launch=false;
    }
    if(action==='up'||action==='down')shiftManual(drive,carSpec,action==='up'?1:-1);
  }
  addEventListener('keyup',e=>keys.delete(e.code));
  addEventListener('blur',()=>keys.clear());
  const canvas=renderer.domElement,previewSurface=$('garage').querySelector('.preview');
  function inPreview(e){
    const r=$('garage').querySelector('.preview').getBoundingClientRect();
    return e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom;
  }
  previewSurface.addEventListener('pointerdown',e=>{
    if($('garage').hidden||e.button!==0||!inPreview(e))return;
    drag={id:e.pointerId,x:e.clientX,y:e.clientY};
    previewSurface.setPointerCapture(e.pointerId);
  });
  previewSurface.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    compass.azimuth-=(e.clientX-drag.x)*.009;
    compass.elevation=T.MathUtils.clamp(compass.elevation+(e.clientY-drag.y)*.007,.055,1.36);
    drag.x=e.clientX;drag.y=e.clientY;
  });
  for(const event of ['pointerup','pointercancel','lostpointercapture'])previewSurface.addEventListener(event,()=>{drag=null;});
  previewSurface.addEventListener('wheel',e=>{
    if($('garage').hidden||!inPreview(e))return;
    e.preventDefault();
    compass.distance=T.MathUtils.clamp(compass.distance+e.deltaY*.007,3.9,13);
  },{passive:false});
  canvas.addEventListener('webglcontextlost',e=>{
    e.preventDefault();$('error').hidden=false;
    $('error').textContent='3D描画が中断されました。ページを再読み込みしてください。';
  });

  function fit(){
    const stage=$('stage');
    const width=stage.clientWidth,height=stage.clientHeight;
    renderer.setSize(width,height,false);
    camera.aspect=width/height;camera.updateProjectionMatrix();
    return {width,height};
  }
  let viewport=fit();
  new ResizeObserver(()=>{viewport=fit();}).observe($('stage'));

  function drivingPose(dt){
    const {x,y,z,heading,contact,u,roll,dive}=drive;
    const directionDelta=heading-track.points[contact.i].heading;
    const slope=contact.pitch*Math.cos(directionDelta)+contact.bank*Math.sin(directionDelta);
    const bank=contact.bank*Math.cos(directionDelta)-contact.pitch*Math.sin(directionDelta);
    roadRotation.set(-slope,heading,Math.atan(bank),'YXZ');
    roadCar.root.position.set(x,y,z);
    roadCar.root.rotation.copy(roadRotation);
    roadCar.attitude.rotation.set(dive,0,roll);
    roadCar.puff((performance.now()-fireAt)/(55+105*fireStrength),fireStrength);
    for(const w of roadCar.wheels){
      w.knuckle.rotation.y=(w.front?drive.steer:0)-w.side*T.MathUtils.degToRad(w.front?carSpec.toeFront:carSpec.toeRear);
      if(!(w.front?drive.frontLocked:drive.rearLocked))w.hub.rotation.x+=u/w.r*dt;
    }
    roadCar.root.updateMatrixWorld(true);
    if(cameraMode===2){
      eye.set(...roadCar.eye);
      eye.y+=tune.ride/1000-roadCar.attitude.position.y;
      eye.z-=.32;
      roadCar.attitude.localToWorld(eye);
      target.set(0,roadCar.eye[1]-.92,34).applyQuaternion(roadCar.root.quaternion).add(roadCar.root.position);
      camera.up.set(0,1,0).applyQuaternion(roadCar.root.quaternion).lerp(axisY,.72);
    }else{
      const yaw=heading+T.MathUtils.degToRad(drive.slip)*.39;
      const dist=cameraMode===0?7.9:14.5;
      const height=cameraMode===0?2.62:6.5;
      eye.set(x-Math.sin(yaw)*dist,y+height,z-Math.cos(yaw)*dist);
      const floor=track.project(eye.x,eye.z,contact.i,9);
      eye.y=Math.max(eye.y,floor.y+1.67);
      target.set(x+Math.sin(yaw)*(cameraMode===0?7.2:12),y+.67,z+Math.cos(yaw)*(cameraMode===0?7.2:12));
      camera.up.copy(axisY);
    }
    if(!cameraReady||cameraMode===2)camera.position.copy(eye);
    else camera.position.lerp(eye,1-Math.exp(-11*dt));
    camera.lookAt(target);
    cameraReady=true;
    sun.target.position.copy(roadCar.root.position);
    sun.position.copy(roadCar.root.position).addScaledVector(sunDirection,85);
  }
  const pit=$('paddock'),replayControls=$('replayTransport');
  const previewTracks=new Map();
  function picker(select,container,options){
    for(const [value,label,detail] of options){
      select.add(new Option(label,value));
      const button=document.createElement('button');
      button.value=value;
      button.textContent=label;
      if(detail){
        const caption=document.createElement('small');
        caption.textContent=detail;
        button.append(caption);
      }
      button.onclick=()=>{select.value=value;previewCourse();};
      container.append(button);
    }
  }
  picker($('pitTrack'),$('circuitList'),courses.map((course,i)=>
    [i,course.name,course.length.toLocaleString('ja-JP')+' m']));
  picker($('pitWeather'),$('conditionList'),Array.from($('weather').options,opt=>[opt.value,opt.text]));
  $('circuitSearch').oninput=e=>{
    const query=e.currentTarget.value.trim().toLocaleLowerCase('ja-JP');
    for(const button of $('circuitList').children){
      const course=courses[Number(button.value)];
      button.hidden=!(course.name+' '+course.location+' '+course.id).toLocaleLowerCase('ja-JP').includes(query);
    }
  };
  const driveModes=['keyboard','gamepad','mobile'];
  let inputMode='keyboard';
  try{
    const savedMode=localStorage.getItem('wc-input-mode');
    if(driveModes.includes(savedMode))inputMode=savedMode;
    else if(localStorage.getItem('wc-touch')==='1')inputMode='mobile';
  }catch{}
  function showTouch(){
    $('pedals').hidden=false;
    $('touchDrive').hidden=inputMode!=='mobile'||!home.hidden||roomDialog.open||!$('garage').hidden||pit.open||Boolean(playback);
  }
  for(const button of $('touchDrive').querySelectorAll('[data-drive-action]')){
    button.onclick=()=>driveAction(button.dataset.driveAction);
  }
  const gyroButton=$('gyroToggle');
  $('inputMode').value=inputMode;
  function showGyro(active){
    gyroButton.disabled=inputMode!=='mobile';
    gyroButton.textContent=active?'ジャイロ ON':'ジャイロ OFF';
    gyroButton.setAttribute('aria-pressed',String(active));
  }
  showGyro(false);
  $('inputMode').onchange=e=>{
    inputMode=e.target.value;keys.clear();touch.clear();touch.disableGyro();showGyro(false);showTouch();
    try{localStorage.setItem('wc-input-mode',inputMode);}catch{}
  };
  gyroButton.onclick=async()=>{
    try{
      const active=await touch.toggleGyro();
      if(inputMode!=='mobile'){touch.disableGyro();showGyro(false);return;}
      showGyro(active);
      $('pitStatus').textContent=active?'傾きステア ON · 現在の角度を基準にします。':'傾きステア OFF';
    }catch(error){$('pitStatus').textContent=error.message;}
  };
  const graphics={low:{ratio:.8,shadow:0,anisotropy:2},balanced:{ratio:1.25,shadow:1024,anisotropy:4},
    high:{ratio:2,shadow:2048,anisotropy:12}};
  const graphicsMenu=$('graphicsMode');
  try{
    const savedQuality=localStorage.getItem('wc-graphics');
    graphicsMenu.value=Object.hasOwn(graphics,savedQuality)?savedQuality:'balanced';
  }catch{graphicsMenu.value='balanced';}
  function applyGraphics(){
    const preset=graphics[graphicsMenu.value];
    renderer.setPixelRatio(Math.min(devicePixelRatio*(graphicsMenu.value==='high'?1.45:1),preset.ratio));
    renderer.shadowMap.enabled=preset.shadow>0;
    if(preset.shadow&&sun.shadow.mapSize.x!==preset.shadow){
      sun.shadow.map?.dispose();sun.shadow.map=null;
      sun.shadow.mapSize.setScalar(preset.shadow);
    }
    const anisotropy=Math.min(preset.anisotropy,renderer.capabilities.getMaxAnisotropy());
    for(const texture of [materials.grass,materials.asphalt]){texture.anisotropy=anisotropy;texture.needsUpdate=true;}
    viewport=fit();
  }
  graphicsMenu.onchange=()=>{
    applyGraphics();
    try{localStorage.setItem('wc-graphics',graphicsMenu.value);}catch{}
  };
  applyGraphics();
  function showPedals(throttle,brake){
    $('gasInput').value=throttle;$('brakeInput').value=brake;
    $('gasPercent').value=Math.round(throttle*100)+'%';
    $('brakePercent').value=Math.round(brake*100)+'%';
  }
  $('switchDirection').onclick=()=>{
    driveAction('reverse');$('pitStatus').textContent=drive.reverse?'Rに設定しました。':'前進に設定しました。';
  };
  function previewCourse(){
    const index=Number($('pitTrack').value);
    for(const [list,select] of [['circuitList','pitTrack'],['conditionList','pitWeather']]){
      for(const button of $(list).children)button.setAttribute('aria-pressed',String(button.value===$(select).value));
    }
    if(!previewTracks.has(index))previewTracks.set(index,createTrack(courses[index]));
    const course=previewTracks.get(index),cv=$('pitMap'),ctx=cv.getContext('2d');
    const {min,max}=course.bounds,scale=Math.min((cv.width-40)/(max.x-min.x),(cv.height-40)/(max.z-min.z));
    const point=p=>[cv.width/2+(p.x-(min.x+max.x)/2)*scale,cv.height/2+(p.z-(min.z+max.z)/2)*scale];
    ctx.clearRect(0,0,cv.width,cv.height);ctx.beginPath();
    course.points.forEach((p,i)=>i?ctx.lineTo(...point(p)):ctx.moveTo(...point(p)));
    if(!course.config.straight)ctx.closePath();ctx.strokeStyle='#dcf777';ctx.lineWidth=3;ctx.stroke();
    ctx.beginPath();ctx.arc(...point(course.points[0]),5,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();
    const grip={sun:1,cloud:.98,damp:.85,rain:.70}[$('pitWeather').value];
    const best=ranking.matching(course.config.name,$('pitWeather').value,race.rule)[0];
    $('pitCourseStats').textContent=course.config.length.toLocaleString('ja-JP')+' m / 高低差 '+
      (max.y-min.y).toFixed(1)+' m / グリップ目安 '+grip.toFixed(2)+(best?' / ベスト '+formatLap(best.ms):'');
  }
  function showReplays(){
    $('replayCaptureStatus').textContent= replays.source ? (replays.source==='previous'?'直前の走行':'現在の走行')+' · '+timeText(replays.duration)+' 記録済み' : '車を少し走らせると記録が始まります。';
    $('replayList').replaceChildren(...replays.clips.map(clip=>{
      const item=document.createElement('article'),label=document.createElement('span');
      label.textContent=(courses[clip.route]?.name??'コース')+' / '+(cars[clip.tune.index]?.name??'車両')+' / '+timeText(clip.duration);
      const play=document.createElement('button'),remove=document.createElement('button');
      const compatible=(clip.layoutVersion??1)===(courses[clip.route]?.layoutVersion??1);
      play.textContent=compatible?'見る':'旧レイアウト';play.disabled=!compatible;play.onclick=()=>void startReplay(clip);
      remove.textContent='削除';remove.onclick=()=>{
        if(confirm('このリプレイを削除しますか？')){
          if(replays.remove(clip.id))showReplays();
          else $('pitStatus').textContent='リプレイの削除に失敗しました。';
        }
      };
      item.append(label,play,remove);return item;
    }));
    if(!replays.clips.length)$('replayList').textContent='保存したリプレイはありません。';
  }
  $('openPaddock').onclick=()=>{
    keys.clear();touch.clear();
    $('pitTrack').value=routeIndex;$('pitWeather').value=weather;$('pitPP').value=race.rule;
    $('pitStatus').textContent='';previewCourse();showReplays();pit.showModal();showTouch();
  };
  pit.addEventListener('close',showTouch);
  $('pitClose').onclick=()=>pit.close();
  $('pitTrack').onchange=previewCourse;$('pitWeather').onchange=previewCourse;
  $('pitDrive').onclick=()=>{
    const index=Number($('pitTrack').value),condition=$('pitWeather').value;
    if(index!==routeIndex)changeCourse(index);
    if(condition!==weather)changeWeather(condition);
    $('track').value=index;$('weather').value=condition;
    race.rule=$('pitPP').value;ranking.save();restart();
    setGarage(false);pit.close();renderer.domElement.focus({preventScroll:true});
  };
  $('pitGarage').onclick=()=>{pit.close();setGarage(true);};
  $('pitRanking').onclick=()=>{pit.close();$('openRanking').click();};
  $('pitControls').onclick=()=>{pit.close();$('keySettings').click();};
  $('pitFullscreen').onclick=async()=>{
    try{
      if(document.fullscreenElement)await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    }catch{$('pitStatus').textContent='このブラウザでは全画面に切り替えられません。';}
  };
  $('saveReplay').onclick=()=>{
    const result=replays.save();
    $('pitStatus').textContent=result.ok
      ? (result.source==='previous'?'直前':'現在')+'の走行を保存しました · '+timeText(result.clip.duration)
      :result.reason==='short'?'保存できる走行がまだありません。車を少し走らせてください。'
      :'ブラウザの保存領域に書き込めませんでした。保存済みのリプレイを整理してください。';
    showReplays();
  };
  async function startReplay(clip){
    if(online.active)online.stop('リプレイ開始で対戦を終了しました。');
    if(playback||!courses[clip.route]||!cars[clip.tune.index]||
      (clip.layoutVersion??1)!==(courses[clip.route].layoutVersion??1))return;
    const previous={routeIndex,weather,tune,source,sourceLabel,drive,lapContext,cameraMode,garage:!$('garage').hidden};
    playback={clip,previous,time:0,paused:true,loading:true};
    modelSequence++;
    document.querySelector('body > header').inert=true;
    try{
      const replayCar=cars[clip.tune.index];
      source=temporary.get(clip.tune.index)?.root??catalog.get(clip.tune.index)??null;
      if(!source&&replayCar.url){
        source=await loadCarUrl(replayCar.url);
        catalog.set(clip.tune.index,source);
      }
      tune=clip.tune;
      if(routeIndex!==clip.route)changeCourse(clip.route);
      drive=new DrivingState(track);
      changeWeather(clip.weather);
      rebuildCar(false);setGarage(false);
      playback.loading=false;playback.paused=false;
      $('replaySeek').max=clip.duration;$('replaySeek').value=0;
      $('pauseReplay').textContent='一時停止';
      replayControls.hidden=false;pit.close();showTouch();
    }catch(error){
      stopReplay();
      $('pitStatus').textContent='リプレイを開始できませんでした。 '+error.message;
    }
  }
  function stopReplay(){
    if(!playback)return;
    const previous=playback.previous;
    if(routeIndex!==previous.routeIndex)changeCourse(previous.routeIndex);
    changeWeather(previous.weather);
    ({tune,source,sourceLabel,drive,lapContext,cameraMode}=previous);
    rebuildCar(false);
    $('cameraName').textContent=['CHASE','FAR CHASE','BONNET'][cameraMode];
    playback=null;setGarage(previous.garage);showTouch();$('replayPedalsStatus').hidden=true;refreshGhost();
    document.querySelector('body > header').inert=false;
    replayControls.hidden=true;
  }
  $('stopReplay').onclick=stopReplay;
  $('replaySeek').oninput=e=>{if(playback)playback.time=Number(e.target.value);cameraReady=false;};
  $('pauseReplay').onclick=()=>{
    if(!playback)return;
    if(playback.time>=playback.clip.duration)playback.time=0;
    playback.paused=!playback.paused;
    $('pauseReplay').textContent=playback.paused?'再生':'一時停止';
  };
  function drawReplay(dt){
    if(playback.loading)return;
    if(!playback.paused)playback.time=Math.min(playback.clip.duration,playback.time+dt);
    if(playback.time>=playback.clip.duration){playback.paused=true;$('pauseReplay').textContent='再生';}
    $('replaySeek').value=playback.time;
    const pedals=applyReplay(playback.clip,playback.time,drive,track);
    $('pedals').hidden=false;
    $('replayPedalsStatus').hidden=false;
    $('replayPedalsStatus').textContent=pedals.recorded?'GAS '+Math.round(pedals.throttle*100)+'% / BRK '+Math.round(pedals.brake*100)+'%':'このリプレイはペダルログなし';
    showPedals(pedals.throttle,pedals.brake);
    if(referenceGhost)referenceGhost.root.visible=false;
    cameraMode=0;
    drivingPose(playback.paused?0:dt);
    const trackside=$('replayCamera').value==='tv';
    if(trackside){
      // Place a fixed camera inside each sector so the car approaches and passes it.
      const sector=Math.floor(drive.contact.i/56);
      const i=Math.min(track.n-1,sector*56+32);
      camera.position.copy(track.edge(i,track.h+6.5,4.7));
      camera.lookAt(roadCar.root.position);
    }
    renderer.setViewport(0,0,viewport.width,viewport.height);
    renderer.render(world,camera);
    map.draw(drive);
    const spatial=trackside?passbyAudio(roadCar.root.position,camera.position,drive.heading,drive.u,drive.v):{};
    spatial.silent=playback.paused;
    spatial.siren=tune.sirenOn?carSpec.siren:null;
    spatial.sonic=updateSonicNotice();
    const rev=drive.rpm||carSpec.engine.idle;
    const load=Math.min(.85,Math.abs(drive.u)/65+.18);
    audio.update(carSpec,rev,load,false,{limit:carSpec.engine.redline,active:rev>=carSpec.engine.redline-50},spatial);
    $('cameraName').textContent='REPLAY';
    $('time').textContent=timeText(playback.time);
    $('lap').textContent=String(drive.lap).padStart(2,'0');
    drawGauges(carSpec,Math.hypot(drive.u,drive.v)*3.6,drive.rpm,gearText());
  }
  function updateSonicNotice(inGarage=false){
    const sonic=!inGarage&&Math.hypot(drive.u,drive.v)>=343;
    $('sonicNotice').hidden=!sonic;
    return sonic;
  }
  const gearText=()=>drive.reverse?'R':!drive.gear?'N':carSpec.engineSetup.gearbox==='cvt'?'D':drive.gear;
  let keyboardThrottle=0,keyboardBrake=0;
  function paintFrame(now){
    requestAnimationFrame(paintFrame);
    const dt=Math.min(.125,(now-last)/1000);last=now;
    const blocked=!home.hidden||roomDialog.open||Boolean(playback)||pit.open||$('keyConfig').open||$('rankingDialog').open;
    const pad=gamepad.poll(inputMode==='gamepad'&&!blocked&&document.hasFocus()&&!document.hidden);
    if(!blocked){
      for(const action of pad.actions){
        if(action==='garage')setGarage($('garage').hidden);
        else if($('garage').hidden)driveAction(action);
      }
    }
    const isGarage=!$('garage').hidden;
    const digital=action=>inputMode==='keyboard'?pressed(action):inputMode==='mobile'&&touch.pressed(action);
    if(inputMode==='keyboard'&&!blocked&&!isGarage&&document.hasFocus()&&!document.hidden){
      keyboardThrottle=rampPedal(keyboardThrottle,pressed('throttle'),dt,.48,.23);
      keyboardBrake=rampPedal(keyboardBrake,pressed('brake'),dt,.30,.14);
    }else{
      keyboardThrottle=0;keyboardBrake=0;
    }
    const throttle=inputMode==='gamepad'?pad.input.throttle:inputMode==='keyboard'?keyboardThrottle:Number(digital('throttle'));
    const audition=(now-previewStart)/1000;
    const preview=isGarage&&audition>=0&&audition<2.65;
    const envelope=preview?Math.sin(Math.PI*Math.min(audition,2.3)/2.3)**1.5:0;
    const previewThrottle=audition<1.16?envelope:0;
    const audioRpm=preview?carSpec.engine.idle+(carSpec.engine.redline-carSpec.engine.idle)*.84*envelope
      :drive.rpm||carSpec.engine.idle;
    if(!playback||playback.loading)audio.update(carSpec,audioRpm,preview?previewThrottle:blocked||isGarage?0:throttle,isGarage&&!preview,
      {limit:carSpec.engine.redline,active:drive.revCut&&!isGarage},{noPops:blocked,sonic:updateSonicNotice(isGarage),siren:!blocked&&!isGarage&&tune.sirenOn?carSpec.siren:null});
    if(!home.hidden||roomDialog.open||pit.open||$('keyConfig').open||$('rankingDialog').open){accumulator=0;return;}
    if(weather!==frameMode){
      frameMode=weather;
      effects.puffMesh.material.uniforms.color.value.set(wet>=.4?0xb8d2e4:0xd4d9d7);
    }
    weatherBlend+=((wet>=.4?wet:0)-weatherBlend)*(1-Math.exp(-dt*4));
    materials.wetness.value=weatherBlend;
    materials.road.metalness=T.MathUtils.lerp(.06,.44,weatherBlend);
    materials.road.color.setRGB(1-weatherBlend*.44,1-weatherBlend*.41,1-weatherBlend*.37).multiplyScalar(.30);
    materials.road.envMapIntensity=T.MathUtils.lerp(.48,2.35,weatherBlend);
    if(playback){drawReplay(dt);return;}
    showTouch();
    if(isGarage){
      const box=document.querySelector('.preview');
      const {left,top,width:w,height:h}=box.getBoundingClientRect();
      const stage=$('stage').getBoundingClientRect();
      const x=left-stage.left,y=viewport.height-(top-stage.top)-h;
      garageCam.aspect=w/h;
      garageCam.updateProjectionMatrix();
      const {azimuth,elevation,distance}=compass,r=Math.cos(elevation)*distance;
      garageCam.position.set(Math.sin(azimuth)*r,.68+Math.sin(elevation)*distance,Math.cos(azimuth)*r);
      garageCam.lookAt(0,.67,0);
      renderer.setScissorTest(false);
      renderer.setViewport(0,0,viewport.width,viewport.height);
      renderer.setClearColor(0x111920);renderer.clear();
      renderer.setViewport(x,y,w,h);
      renderer.setScissor(x,y,w,h);
      renderer.setScissorTest(true);
      displayCar.puff(preview?(performance.now()-fireAt)/(55+105*fireStrength):1,fireStrength);
      renderer.render(garageScene,garageCam);
      renderer.setScissorTest(false);
    }else{
      const digitalSteer=Number(digital('left'))-Number(digital('right'));
      const input=inputMode==='gamepad'?pad.input:{
        throttle,brake:inputMode==='keyboard'?keyboardBrake:Number(digital('brake')),steer:digitalSteer||(inputMode==='mobile'?touch.steer():0),
        handbrake:digital('handbrake')
      };
      showPedals(input.throttle,input.brake);
      const longitudinal=drive.acceleration/9.81,lateral=drive.lateralG;
      const signed=value=>(value>=0?'+':'')+value.toFixed(2);
      $('steerReadout').textContent='舵角 '+T.MathUtils.radToDeg(drive.steer).toFixed(1)+'°';
      $('gLoads').textContent='縦 '+signed(longitudinal)+' / 横 '+signed(lateral)+' G';
      const qualifying=eligible(race.rule,carSpec,tune);
      const fingerprint=JSON.stringify([tune.index,tune.engine,tune.weight,tune.tires,tune.ride,tune.camber,tune.wing,
        tune.assist,tune.abs,tune.tcs,tune.performance??{}]);
      if(recordFingerprint!==fingerprint){replays.reset();recordFingerprint=fingerprint;}
      if(lapContext&&lapContext.fingerprint!==fingerprint)drive.lapInvalid=true;
      const room=online.settings;
      const inRace=online.phase==='race'||online.phase==='done';
      const rules=inRace?room.rules:null;
      const speedCap=rules?.enabled?rules.maxSpeed:0;
      const regulatedCar=speedCap?{...carSpec,speedLimiter:true,top:carSpec.speedLimiter?Math.min(speedCap,carSpec.top):speedCap}:carSpec;
      const formationCar=inRace&&room.startMode==='rolling'?{...regulatedCar,formationSpeed:80/3.6}:null;
      $('rollingStatus').hidden=!formationCar||drive.timing;
      const progress=completedLaps+(drive.timing?Math.max(0,Math.min(.999,drive.progress/track.n)):-.01);
      const countdown=online.tick(now,drive,progress);
      accumulator=countdown?0:accumulator+dt;
      while(accumulator>=1/120){
        const started=drive.timing;
        const finished=drive.step(1/120,input,formationCar&&!started?formationCar:regulatedCar,tune,wet);
        if(inRace&&finished&&(!rules.enabled||!rules.trackLimits||finished.valid)){
          completedLaps++;
          if(completedLaps>=room.laps){online.record();drive.u=0;drive.v=0;accumulator=1/120;}
        }
        if(Math.abs(drive.u)>.05||Math.abs(drive.v)>.05||drive.timing)
          replays.capture(1/120,drive,input,()=>({
            route:routeIndex,weather,tune:structuredClone(tune),layoutVersion:track.config.layoutVersion??1}));
        if(!online.active&&drive.timing){
          if(!started)lapReplay.reset();
          lapReplay.capture(1/120,drive,input);
        }
        if(!online.active&&finished){
          const valid=finished.valid&&qualifying&&Boolean(lapContext?.qualifying);
          soloResult={seconds:finished.seconds,valid,showUntil:now+5000};
          if(valid){
            ranking.record({course:track.config.name,weather,rule:race.rule,player:race.player,pp:performancePoints(ppProfile(carSpec,tune))},finished.seconds,carSpec.name);
            submitOnline(Math.round(finished.seconds*1000));
            if(referenceRun){
              const result=savedGhosts.save(referenceKey,finished.seconds,lapReplay.snapshot(),referenceRun.seconds);
              ghostResult=result==='saved'?'自己ベストを保存しました':result==='storage'?'保存領域に書き込めませんでした':'基準タイムを更新せず';
              if(result==='saved'){referenceRun=null;refreshGhost();}
              else updateGhostStatus();
            }
          }else if(referenceRun){ghostResult='無効ラップ・保存対象外';updateGhostStatus();}
        }
        if(finished&&!online.active){lapReplay.reset();lapReplay.capture(1/120,drive,input);}
        if(finished||!started&&drive.timing)lapContext={fingerprint,qualifying};
        accumulator-=1/120;
      }
      if(referenceGhost){
        const pose=!online.active?ghostPose(referenceRun,drive.timing?drive.elapsed:0):null;
        referenceGhost.root.visible=Boolean(pose);
        if(pose){referenceGhost.root.position.set(...pose.slice(0,3));referenceGhost.root.rotation.y=pose[3];}
      }
      const finishedPeers=new Set(online.roster.filter(member=>member.finish!=null).map(member=>member.id));
      for(const [id,{car,pose,seen,dimensions,relaySamples}] of ghosts){
        const fresh=now-seen<1250;
        car.root.visible=fresh;
        if(!fresh)continue;
        const [x,y,z,heading]=pose;
        if(relaySamples?.length){
          const [drawX,drawY,drawZ,drawHeading]=sampleRelayPose(relaySamples,now);
          car.root.position.set(drawX,drawY,drawZ);
          car.root.rotation.y=drawHeading;
        }else{
          car.root.position.lerp(target.set(x,y,z),Math.min(1,dt*15));
          car.root.rotation.y+=Math.atan2(Math.sin(heading-car.root.rotation.y),Math.cos(heading-car.root.rotation.y))*Math.min(1,dt*15);
        }
        if(countdown||finishedPeers.has(id))continue;
        const local={x:drive.x,y:drive.y,z:drive.z,heading:drive.heading,
          width:roadCar.width,height:roadCar.height,length:roadCar.length};
        const contact=contactBetween(local,{...dimensions,x,y,z,heading});
        if(!contact)continue;
        drive.x-=contact.x*contact.depth*.61;
        drive.z-=contact.z*contact.depth*.61;
        const sin=Math.sin(drive.heading),cos=Math.cos(drive.heading);
        const closing=(drive.u*sin+drive.v*cos-pose[5]*Math.sin(heading))*contact.x+
          (drive.u*cos-drive.v*sin-pose[5]*Math.cos(heading))*contact.z;
        const push=Math.max(0,closing)*.58;
        drive.u-=push*(sin*contact.x+cos*contact.z);
        drive.v-=push*(cos*contact.x-sin*contact.z);
        drive.contact=track.project(drive.x,drive.z,drive.contact.i);
      }
      drivingPose(dt);
      const watching=inRace&&online.finished&&online.phase!=='done';
      const unfinished=new Set(online.roster.filter(p=>p.finish==null&&!p.dnf).map(p=>p.id));
      const watchingCar=watching&&[...ghosts].find(([id,g])=>unfinished.has(id)&&g.car.root.visible)?.[1];
      $('spectatorStatus').hidden=!watching;
      if(watchingCar){
        const root=watchingCar.car.root,heading=root.rotation.y;
        camera.position.copy(root.position).add(eye.set(-Math.sin(heading)*9,4,-Math.cos(heading)*9));
        camera.lookAt(target.copy(root.position).add(eye.set(0,1,0)));
      }
      effects.step(dt,drive,roadCar,wet>=.4);
      effects.frame(camera,dt,wet>=.4,renderer.getPixelRatio());
      renderer.setViewport(0,0,viewport.width,viewport.height);
      renderer.render(world,camera);
      const markers=[];
      if(referenceGhost?.root.visible)markers.push({position:referenceGhost.root.position,color:'#5bd7ff'});
      for(const {car} of ghosts.values())if(car.root.visible)markers.push({position:car.root.position,color:'#ff9960'});
      map.draw(drive,markers);
      $('km').textContent=String(Math.round(Math.hypot(drive.u,drive.v)*3.6)).padStart(3,'0');
      $('lap').textContent=String(drive.lap).padStart(2,'0');
      $('time').textContent=timeText(drive.elapsed);
      $('best').textContent=Number.isFinite(drive.best)?timeText(drive.best):'–';
      $('surface').textContent=(drive.off?'OFF TRACK · ':'')+conditions[weather].label;
      drawGauges(carSpec,Math.hypot(drive.u,drive.v)*3.6,drive.rpm,gearText(),longitudinal,lateral);
      $('powerHud').textContent=(gearText())+'速  /  '+(Math.round(drive.rpm/50)*50)+' RPM';
      $('lampMode').textContent=carSpec.engineSetup.gearbox==='cvt'?'CVT':carSpec.transmission;
      $('lampAbs').classList.toggle('active',drive.abs);
      $('lampTcs').classList.toggle('active',drive.tcs&&tune.tcs);
      $('lampEsc').classList.toggle('active',drive.esc);
      $('lampLaunch').classList.toggle('active',drive.launch);
      $('lampLimit').classList.toggle('active',drive.speedLimitActive);
      $('lampRev').classList.toggle('active',drive.revCut);
      raceStatus();
      $('tireTemps').textContent='タイヤ温度  前 '+Math.round(drive.frontTemp??29)+'°C / 後 '+Math.round(drive.rearTemp??29)+'°C';
      $('slip').textContent=soloResult&&now<soloResult.showUntil?'前周 '+timeText(soloResult.seconds)+(soloResult.valid?'':' · 記録無効'):drive.endOfStraight?'終点 · Rキーでリスタート':Math.abs(drive.slip)>9&&Math.abs(drive.u)>5?'DRIFT '+Math.round(Math.abs(drive.slip))+'°':'';
    }
  }
  syncControls();
  changeCourse(0);
  changeWeather('sun');
  await activateVehicle();
  $('error').hidden=true;
  let last=performance.now();
  requestAnimationFrame(paintFrame);
}

function setupMap(){
  const canvas=$('map'),ctx=canvas.getContext('2d'),w=canvas.width/2,h=canvas.height/2;
  ctx.setTransform(2,0,0,2,0,0);
  let scale,offsetX,offsetZ,path;
  return {
    build(track){
      const {min,max}=track.bounds,dx=max.x-min.x,dz=max.z-min.z;
      scale=Math.min((w-28)/dx,(h-24)/dz);
      offsetX=(w-dx*scale)/2-min.x*scale;
      offsetZ=(h-dz*scale)/2-min.z*scale;
      path=new Path2D();
      track.points.forEach((p,i)=>{
        const x=p.x*scale+offsetX,y=p.z*scale+offsetZ;
        if(i)path.lineTo(x,y);else path.moveTo(x,y);
      });
      if(!track.config.straight)path.closePath();
    },
    draw(state,markers=[]){
      ctx.clearRect(0,0,w,h);
      ctx.lineJoin='round';ctx.strokeStyle='#7f98a8';ctx.lineWidth=2.7;ctx.stroke(path);
      for(const {position,color} of markers){
        ctx.beginPath();ctx.arc(position.x*scale+offsetX,position.z*scale+offsetZ,3.5,0,Math.PI*2);
        ctx.fillStyle=color;ctx.fill();ctx.strokeStyle='#131c21';ctx.lineWidth=1.1;ctx.stroke();
      }
      ctx.beginPath();ctx.arc(state.x*scale+offsetX,state.z*scale+offsetZ,4.6,0,Math.PI*2);
      ctx.fillStyle='#ddf886';ctx.fill();ctx.strokeStyle='#131c21';ctx.lineWidth=1.1;ctx.stroke();
    }
  };
}
function prepareGarage(scene,renderer){
  scene.background=new T.Color(0x151e26);
  scene.fog=new T.Fog(0x151e26,9,26);
  const env=new RoomEnvironment(),pmrem=new T.PMREMGenerator(renderer);
  scene.environment=pmrem.fromScene(env,.045).texture;
  scene.environmentIntensity=1.25;
  env.dispose();pmrem.dispose();
  scene.add(new T.HemisphereLight(0xc7e7ff,0x717b9a,2.15));
  const key=new T.DirectionalLight(0xf3f7ff,3.3);
  key.position.set(-4,8,4);
  key.castShadow=true;
  key.shadow.mapSize.set(1024,1024);
  Object.assign(key.shadow.camera,{left:-6,right:6,top:6,bottom:-6});
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias=.03;
  scene.add(key);
  const floor=new T.Mesh(new T.PlaneGeometry(100,100),new T.MeshStandardMaterial({
    color:0x333e47,roughness:.53,metalness:.25
  }));
  floor.rotation.x=-Math.PI/2;floor.position.y=-.068;floor.receiveShadow=true;scene.add(floor);
  const grid=new T.GridHelper(42,42,0x596775,0x596775);
  grid.position.y=-.066;
  grid.material.transparent=true;grid.material.opacity=.20;
  scene.add(grid);
  const base=new T.Mesh(new T.CylinderGeometry(4.05,4.1,.084,96),new T.MeshStandardMaterial({
    color:0x3c4853,roughness:.59,metalness:.24
  }));
  base.position.y=-.049;base.receiveShadow=true;scene.add(base);
  const ring=new T.Mesh(new T.RingGeometry(3.97,4,96),new T.MeshBasicMaterial({color:0xa7bf72}));
  ring.rotation.x=-Math.PI/2;ring.position.y=-.003;scene.add(ring);
}
function defaults(index){
  const car=cars[index];
  return {index,exhaustCount:'auto',exhaustLayout:'auto',flameColor:'#ff922f',paint:car.color??'#283d60',wheels:'gold',engine:0,weight:0,tires:'sport',wing:car.wing??true,ride:0,camber:0,yaw:car.yaw??0,assist:'normal',abs:true,tcs:true,wheelMode:car.wheelMode??'auto',wheelOffsets:{},widthMode:car.lockedAppearance?'original':'match',modelWidth:100};
}
function readSaved(){
  try{
    const data=JSON.parse(localStorage.getItem(storageKey));
    if(data&&typeof data.perCar==='object'&&data.perCar)return data;
  }catch{}
  try{
    const legacy=JSON.parse(localStorage.getItem('wc-garage-v2'));
    if(legacy&&cars[legacy.index])return {selected:legacy.index,perCar:{[legacy.index]:legacy}};
  }catch{}
  return {selected:0,perCar:{}};
}
function readTune(){
  const data=readSaved(),index=vehicleUnlocked(cars[data.selected])?Number(data.selected):0;
  return {...defaults(index),...data.perCar[index],index};
}
function writeTune(tune){
  const data=readSaved();
  data.selected=tune.index;
  data.perCar[tune.index]=tune;
  try{localStorage.setItem(storageKey,JSON.stringify(data));}catch{}
}
function timeText(seconds){
  const ms=Math.max(0,Math.floor(seconds*1000));
  return Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')+'.'+String(ms%1000).padStart(3,'0');
}
