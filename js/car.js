import {engineBuild,stockEngine} from './engine-types.js';
import {engineProfile,peakHorsepower} from './powertrain.js';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {VEHICLES} from './vehicles.js';
import {CUSTOM_VEHICLES,FIXED_ASSET_VEHICLES,SIREN_VEHICLES} from '../models/catalog.js';

const torque = [392, 431, 546, 136, 63];
export const cars = [...VEHICLES.map((car,i)=>({...car,torque:torque[i]})), ...CUSTOM_VEHICLES,{
  id:'grmn-yaris',name:'GRMNヤリス・特別仕様',secret:true,shape:'hatch',powertrain:'secret-yaris',cylinders:3,
  length:4.0,width:1.85,roof:1.43,color:'#efeff0',drive:'AWD',kg:1080,torque:2795,top:465,
  frontSplit:.43,cd:.30,downforce:1.65,tireGrip:3.8,yawResponse:1.04,spinGuard:1.8,
},...FIXED_ASSET_VEHICLES,...SIREN_VEHICLES];
export const wheelStyles=['gold','silver','black','mesh','black5','black8','black12'];
const colors = {black5:0x151820,black8:0x151820,black12:0x151820,gold:0xb98730,silver:0xadb9c4,black:0x333b45,mesh:0xc4ccd5};
const tau = Math.PI * 2;
const mat = (color, roughness=.55, metalness=0) => new T.MeshStandardMaterial({color,roughness,metalness});
const plate=mat(0xcad2d5,.45);
const rubber=mat(0x11131a,.84), disc=mat(0x727984,.32,.75), trim=mat(0x15191e,.33,.15);
const glass=new T.MeshPhysicalMaterial({color:0x182b39,roughness:.14,metalness:.35,clearcoat:1});
const head=new T.MeshStandardMaterial({color:0xe6f6ff,emissive:0x7799aa,emissiveIntensity:.7});
const tail=new T.MeshStandardMaterial({color:0xcf161e,emissive:0x710000,emissiveIntensity:.7});
const alloy=Object.fromEntries(Object.entries(colors).map(([key,c])=>[key,mat(c,.28,.74)]));
const standardGeometry = new Map();

export function specs(v, tune) {
  const boost = [1,1.15,1.3][tune.engine];
  const kg = Math.round(v.kg*[1,.94,.88][tune.weight]);
  const custom=tune.performance??{};
  const drive=custom.drive??v.drive;
  const layout=custom.layout??(drive==='MR'?'mid':drive==='RR'?'rear':v.layout??'front');
  const weight={front:{FF:.62,AWD:.55,FR:.52},mid:{FF:.50,AWD:.46,FR:.44},rear:{FF:.46,AWD:.42,FR:.39}};
  const build=engineBuild(v,custom);
  const chassisBaseline=custom.kg??kg;
  const baseMass=Math.round(chassisBaseline+build.massDelta),rawCenter=custom.frontWeight==null?(weight[layout][drive]??weight[layout].FR):custom.frontWeight/100;
  const center=T.MathUtils.clamp(rawCenter+(custom.cgOffset??0)/(100*v.length*.66),.28,.73);
  const ballast=custom.ballast??0;
  const frontWeight=(baseMass*center+ballast*(custom.ballastPosition??50)/100)/(baseMass+ballast);
  const baseTorque=v.secret?(custom.yarisTorque??Math.round(v.torque*boost)):custom.torque??Math.round(v.torque*boost);
  const powerPercent=T.MathUtils.clamp(custom.powerPercent??100,5,100);
  const torque=Math.round(baseTorque*build.torqueFactor*powerPercent/100);
  const cylinders=custom.cylinders??stockEngine(v);
  const engineSample={...v,drive,torque,intake:build.intake,cylinders,engineSetup:custom};
  const hp=peakHorsepower(engineSample,engineProfile(engineSample));
  const percent=key=>custom[key]==null?undefined:custom[key]/100;
  const defaultBrakeBalance=T.MathUtils.clamp(frontWeight+.14,.56,.76);
  return {...v,hp,kg:baseMass+ballast,baseMass,chassisBaseline,baseTorque,torque,
    displacement:build.litres,engineMass:Math.round(build.engineMass),intake:build.intake,maxSteer:custom.maxSteer??34,
    cgHeight:(custom.cgHeight??53)/100,springFront:(custom.springFront??100)/100,springRear:(custom.springRear??100)/100,
    damperFront:(custom.damperFront??100)/100,damperRear:(custom.damperRear??100)/100,
    toeFront:custom.toeFront??0,toeRear:custom.toeRear??0,
    top:custom.top??Math.round(v.top*Math.cbrt(boost)),speedLimiter:custom.speedLimitMode!=='off',drive,layout,frontWeight,baseFrontWeight:rawCenter,
    frontSplit:percent('frontSplit')??v.frontSplit,brakeBalance:percent('brakeBalance')??v.brakeBalance??defaultBrakeBalance,brakeForce:percent('brakeForce'),
    tireGrip:v.secret?(percent('yarisGrip')??v.tireGrip):(percent('tireGrip')??v.tireGrip),spinGuard:v.secret?(percent('yarisGuard')??v.spinGuard):0,yawResponse:percent('yawResponse')??v.yawResponse,aeroFront:percent('aeroFront'),
    cd:custom.cd??v.cd,downforce:v.secret?(custom.yarisAero??v.downforce):custom.downforce??v.downforce,cylinders,
    transmission:custom.gearbox==='cvt'?'AT':custom.transmission??v.transmission??'AT',engineSetup:custom};
}

function mesh(parent, geometry, material, x=0,y=0,z=0) {
  const item=new T.Mesh(geometry,material);
  item.position.set(x,y,z);
  item.castShadow=true;
  item.receiveShadow=true;
  parent.add(item);
  return item;
}
function box(parent,x,y,z,w,h,l,material) {
  return mesh(parent,new T.BoxGeometry(w,h,l),material,x,y,z);
}

// Sections along the length carry width, sill, shoulder and top of the body.
function shell(parent, sections, material) {
  const vertices=[], triangles=[];
  for(const [z,w,sill,shoulder,top] of sections) {
    for(const [x,y] of [[-w*.85,sill],[-w,shoulder],[-w*.82,top],[w*.82,top],[w,shoulder],[w*.85,sill]]) {
      vertices.push(x,y,z);
    }
  }
  for(let i=0;i<sections.length-1;i++) {
    for(let j=0;j<6;j++) {
      const a=i*6+j,b=i*6+(j+1)%6;
      triangles.push(a,a+6,b,b,a+6,b+6);
    }
  }
  const end=(sections.length-1)*6;
  for(let j=1;j<5;j++) triangles.push(0,j,j+1,end,end+j+1,end+j);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  // Ring traversal as seen from +Z is clockwise.
  geo.setIndex(triangles);
  geo.computeVertexNormals();
  return mesh(parent,geo,material);
}

function stock(body,v,paint) {
  const w=v.width/2,l=v.length/2, hatch=v.shape==='hatch',wagon=v.shape==='wagon'||hatch;
  const shoulder=wagon?.73:.69;
  shell(body,[
    [-l,w*.86,.39,shoulder-.05,shoulder+.10],
    [-l+.13,w*.99,.35,shoulder,shoulder+.15],
    [-l*.68,w,.34,shoulder,shoulder+.20],
    [l*.39,w*.98,.32,shoulder-.02,shoulder+.17],
    [l*.75,w,.33,shoulder-.06,shoulder+.11],
    [l-.08,w*.88,.37,shoulder-.08,shoulder+.065],
    [l,w*.75,.42,shoulder-.10,shoulder+.018]
  ],paint);
  const rear=hatch?-.78:wagon?-.92:-.67;
  shell(body,[[l*rear,w*.84,.79,.84,.86],[l*(rear+.19),w*.72,.86,v.roof-.13,v.roof-.025],
    [l*.07,w*.71,.84,v.roof-.11,v.roof],[l*.42,w*.84,.76,.83,.86]],glass);
  shell(body,[[l*(rear+.18),w*.69,v.roof-.036,v.roof-.027,v.roof-.018],
    [l*(rear+.25),w*.71,v.roof-.035,v.roof-.011,v.roof+.009],
    [l*.05,w*.70,v.roof-.028,v.roof-.009,v.roof+.009],
    [l*.10,w*.67,v.roof-.055,v.roof-.032,v.roof-.025]],paint);
  for(const side of [-1,1]) {
    box(body,side*w*.59,shoulder-.012,l-.031,w*.52,.108,.075,head);
    box(body,side*w*.60,shoulder,-l-.007,w*.51,.115,.075,tail);
    box(body,side*(w+.023),.93,l*.30,.17,.105,.235,paint);
    box(body,side*w*.97,.39,0,.075,.13,l*.89,trim);
    box(body,side*w*.98,.71,-l*.13,.018,.023,.165,trim);
  }
  box(body,0,.445,l-.009,w*1.12,.16,.062,trim);
  box(body,0,.44,-l-.015,w*1.08,.115,.05,trim);
  box(body,0,.57,-l-.041,.42,.10,.02,plate);
}

function cylinder(parent,r1,r2,width,material,x=0,segments=32) {
  const object=mesh(parent,new T.CylinderGeometry(r1,r2,width,segments),material,x);
  object.rotation.z=Math.PI/2;
  return object;
}
function wheelStyle(style,r,side) {
  r=Math.round(r*1000)/1000;
  if(!wheelStyles.includes(style))style='gold';
  const key=[style,r,side].join('/');
  if(standardGeometry.has(key)) return standardGeometry.get(key).clone();
  const group=new T.Group(),width=r*.72;
  const section=[[.74,-.48],[.89,-.51],[.97,-.40],[1,-.28],[1,.28],[.97,.40],[.89,.51],[.74,.48],[.74,-.48]];
  const tire=mesh(group,new T.LatheGeometry(section.map(([radial,axial])=>new T.Vector2(radial*r,axial*width)),40),rubber);
  tire.rotation.z=-Math.PI/2;
  cylinder(group,r*.64,r*.64,width*.9,disc);
  const lip=mesh(group,new T.TorusGeometry(r*.735,r*.042,8,32),alloy[style],side*width*.52);
  lip.rotation.y=Math.PI/2;
  cylinder(group,r*.20,r*.20,width*.12,alloy[style],side*width*.54);
  const count={gold:5,silver:10,black:6,mesh:16,black5:5,black8:8,black12:12}[style];
  for(let i=0;i<count;i++) {
    const a=i/count*tau;
    const spoke=box(group,side*width*.545,Math.cos(a)*r*.46,Math.sin(a)*r*.46,.034,r*.55,r*(count>=8?.09:.16),alloy[style]);
    spoke.rotation.x=a;
    if(style==='mesh'){
      const bridge=box(group,side*width*.54,Math.cos(a+.10)*r*.60,Math.sin(a+.10)*r*.60,.023,r*.29,r*.07,alloy[style]);
      bridge.rotation.x=a+.64;
    }
  }
  standardGeometry.set(key,group);
  return group.clone();
}

const flameCore=new T.Color('#fff1d7');
let flameTexture;
function flameMap(){
  if(flameTexture)return flameTexture;
  const size=48,data=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=(x+.5)/size*2-1,v=(y+.5)/size*2-1;
    const r=Math.hypot(u,v),noise=.86+.14*Math.sin(u*17+v*13)*Math.cos(v*21);
    const k=(y*size+x)*4;
    data[k]=data[k+1]=data[k+2]=255;
    data[k+3]=Math.round(Math.max(0,1-r)**1.75*noise*255);
  }
  flameTexture=new T.DataTexture(data,size,size);
  flameTexture.magFilter=T.LinearFilter;flameTexture.minFilter=T.LinearFilter;
  flameTexture.needsUpdate=true;
  return flameTexture;
}

// One small shared roughness map for the standard PBR shader.
let paintRoughness;
function finishMap(){
  if(!paintRoughness){
    const size=32,data=new Uint8Array(size*size*4);
    for(let i=0;i<size*size;i++){
      data[i*4+1]=210+((Math.imul(i+1,2654435761)>>>24)%45);
      data[i*4+3]=255;
    }
    paintRoughness=new T.DataTexture(data,size,size);
    paintRoughness.magFilter=T.LinearFilter;
    paintRoughness.minFilter=T.LinearMipmapLinearFilter;
    paintRoughness.generateMipmaps=true;
    paintRoughness.needsUpdate=true;
  }
  return paintRoughness;
}
export function makeCar(v,tune,imported=null) {
  const root=new T.Group(), attitude=new T.Group(), body=new T.Group();
  root.add(attitude);
  attitude.add(body);
  body.position.y=tune.ride/1000;
  const paint=new T.MeshStandardMaterial({color:tune.paint,roughness:.31,roughnessMap:finishMap(),metalness:.49,envMapIntensity:1.25});
  let width=v.width,length=v.length,roof=v.roof;
  const removedWheels={},outlets=[];
  let colored=0,sideways=false;
  const ownedMaterials=new Set([paint]);
  if(imported) {
    const source=clone(imported);
    const model=new T.Group();
    const oriented=new T.Group();
    oriented.rotation.y=T.MathUtils.degToRad(tune.yaw);
    oriented.add(source);
    model.add(oriented);
    const bounds=new T.Box3().setFromObject(oriented,!v.lockedAppearance);
    const size=bounds.getSize(new T.Vector3());
    if(bounds.isEmpty()||size.x<.001||size.z<.001)throw new Error('モデルの幅または奥行きが不足しています。');
    sideways=size.x>size.z*1.1;
    const scale=length/size.z;
    const center=bounds.getCenter(new T.Vector3());
    const widthRatio=v.lockedAppearance?1:(tune.modelWidth??100)/100;
    width=(v.fixedDimensions?v.width:v.lockedAppearance||tune.widthMode==='original'?size.x*scale:v.width)*widthRatio;
    const widthScale=width/size.x;
    const heightScale=v.fixedDimensions?v.roof/size.y:scale;
    model.scale.set(widthScale,heightScale,scale);
    model.position.set(-center.x*widthScale,-bounds.min.y*heightScale,-center.z*scale);
    roof=size.y*heightScale;
    body.add(model);
    root.updateMatrixWorld(true);
    const names=v.wheelNodes ?? {FL:'Wheel_FL',FR:'Wheel_FR',RL:'Wheel_RL',RR:'Wheel_RR'};
    const matched=new Set();
    function register(position,object){
      if(v.lockedAppearance||!object||object===source||matched.has(object)||removedWheels[position])return false;
      const box=new T.Box3().setFromObject(object),size=box.getSize(new T.Vector3());
      const center=box.getCenter(new T.Vector3());
      const r=Math.max(size.y,size.z)/2;
      if(box.isEmpty()||r<.03||r>.85)return false;
      center.y-=body.position.y;
      removedWheels[position]={center,r};
      matched.add(object);
      object.visible=false;
      return true;
    }
    for(const [position,name] of Object.entries(names))register(position,source.getObjectByName(name));
    // Prefer the whole wheel assembly. Geometry checks exclude spare wheels and body groups.
    source.traverse(object=>{
      if(!/wheel|tyre|tire|roue|ホイール|タイヤ/i.test(object.name))return;
      for(let ancestor=object;ancestor!==source&&ancestor;ancestor=ancestor.parent) {
        if(matched.has(ancestor))return;
      }
      const box=new T.Box3().setFromObject(object);
      if(box.isEmpty())return;
      const size=box.getSize(new T.Vector3()),center=box.getCenter(new T.Vector3());
      if(Math.abs(center.x)<width*.21||Math.abs(center.z)<length*.17||center.y-body.position.y>.70||
          size.x>width*.47||size.z>length*.32||size.y<size.z*.55)return;
      const position=(center.z>0?'F':'R')+(center.x>0?'L':'R');
      register(position,object);
    });
    if(v.wheelFit){model.position.y+=v.wheelFit.lift;roof+=v.wheelFit.lift;}
    else if(!v.lockedAppearance&&tune.wheelMode==='manual'&&!matched.size)model.position.y+=v.manualBodyLift??.21;
    root.updateMatrixWorld(true);
    source.traverse(object=>{
      if(!/^exhaust[ _.-]?(tip|outlet)(?:[ _.-].*|\d*)$/i.test(object.name))return;
      const location=body.worldToLocal(object.getWorldPosition(new T.Vector3()));
      if(location.z<-length*.28)outlets.push(location);
    });
    const isPaint=(m)=>v.paintMaterials?.length
      ? v.paintMaterials.includes(m.name)
      : /body[_ .-]?paint|car[_ .-]?paint|^paint$/i.test(m.name);
    const painted=new Map();
    source.traverse(object=>{
      if(!object.isMesh)return;
      object.castShadow=true;
      object.receiveShadow=true;
      const apply=m=>{
        if(v.lockedAppearance||!isPaint(m))return m;
        if(painted.has(m))return painted.get(m);
        const copy=m.clone();
        painted.set(m,copy);
        ownedMaterials.add(copy);
        copy.color?.set(tune.paint);
        if(copy.isMeshStandardMaterial){
          copy.roughness=Math.min(copy.roughness??1,.48);
          copy.roughnessMap??=finishMap();
          copy.envMapIntensity=1.2;
        }
        colored++;
        return copy;
      };
      object.material=Array.isArray(object.material)?object.material.map(apply):apply(object.material);
    });
  } else stock(body,v,paint);
  if(tune.wing&&!v.lockedAppearance) {
    const z=-length*.42, y=imported?Math.min(roof*.8,1.0):.87;
    for(const s of [-1,1]) box(body,s*width*.28,y+.105,z,.052,.28,.115,trim);
    const blade=box(body,0,y+.25,z,width*.96,.058,.31,paint);
    blade.rotation.x=-.095;
    for(const side of [-1,1])box(body,side*width*.48,y+.24,z,.045,.17,.31,trim);
  }
  const ownedGeometry=new Set();
  if(imported){
    body.children.slice(1).forEach(object=>{if(object.geometry)ownedGeometry.add(object.geometry);});
  }else{
    body.traverse(object=>{if(object.geometry)ownedGeometry.add(object.geometry);});
  }
  const wheels=[];
  for(const [position,side,front] of [['FL',1,true],['FR',-1,true],['RL',1,false],['RR',-1,false]]) {
    const placement=removedWheels[position];
    if(imported&&!placement&&!v.wheelFit&&tune.wheelMode!=='manual') continue;
    const offset=imported?tune.wheelOffsets?.[front?'front':'rear']:null;
    const baseRadius=placement?.r ?? v.wheelFit?.radius ?? (v.shape==='wagon'?.29:.33);
    const r=T.MathUtils.clamp(baseRadius+(offset?.radius??0)/1000,.12,.70);
    if(r<.03)continue;
    const knuckle=new T.Group(),tilt=new T.Group(),hub=wheelStyle(tune.wheels,r,placement?Math.sign(placement.center.x)||side:side);
    root.add(knuckle);
    if(placement)knuckle.position.copy(placement.center);
    else if(v.wheelFit)knuckle.position.set(side*width*v.wheelFit.track/2,r,length*(front?v.wheelFit.front:-v.wheelFit.rear));
    else knuckle.position.set(side*(width*.50-r*.13),r,length*(front?.333:-.325));
    knuckle.position.x+=side*(offset?.width??0)/1000;
    knuckle.position.y+=(offset?.height??0)/1000;
    knuckle.position.z+=(offset?.length??0)/1000;
    tilt.rotation.z=-T.MathUtils.degToRad(tune.camber)*Math.sign(knuckle.position.x);
    knuckle.add(tilt);
    tilt.add(hub);
    wheels.push({knuckle,hub,r,front,side:Math.sign(knuckle.position.x)});
  }
  for(const w of wheels)w.knuckle.rotation.y=-w.side*T.MathUtils.degToRad(tune.performance?.[w.front?'toeFront':'toeRear']??0);
  const pivotY=wheels.length?wheels.reduce((sum,w)=>sum+w.r,0)/wheels.length:0;
  attitude.position.y=pivotY;
  body.position.y-=pivotY;
  const eye=v.camera ?? [0,Math.max(.92,roof*.84),length*.24];
  const exhaust=new T.Group(),flames=[];
  exhaust.visible=false;
  body.add(exhaust);
  if(!v.animal){
    const layout=tune.exhaustLayout??'auto',countSetting=tune.exhaustCount??'auto';
    if(!v.lockedAppearance&&(!outlets.length||layout!=='auto'||countSetting!=='auto')){
      const detected=outlets.splice(0);
      const count=countSetting==='auto'?Math.max(layout==='split'?2:1,Math.min(4,detected.length))
        :T.MathUtils.clamp(Number(countSetting)||1,1,4);
      const pipe=new T.TorusGeometry(.046,.009,9,24);
      const opening=new T.CircleGeometry(.044,22);
      ownedGeometry.add(pipe);ownedGeometry.add(opening);
      const leftCount=Math.ceil(count/2);
      for(let i=0;i<count;i++){
        const split=layout==='split'&&count>1;
        const side=split?(i<leftCount?1:-1):(layout==='left'?1:layout==='right'?-1:layout==='center'?0:1);
        const groupSize=split?(side>0?leftCount:count-leftCount):count;
        const slot=split&&side<0?i-leftCount:i;
        const x=width*.29*side+(slot-(groupSize-1)*.5)*Math.min(.115,width*.09);
        const outlet=new T.Vector3(x,Math.min(.27,roof*.22),-length*.5-.025);
        outlets.push(outlet);
        for(const [geometry,material,offset] of [[pipe,alloy.silver,0],[opening,trim,.006]]){
          const part=new T.Mesh(geometry,material);
          part.rotation.y=Math.PI;
          part.position.copy(outlet);part.position.z+=offset;
          body.add(part);
        }
      }
    }
    for(const outlet of outlets){
      for(let i=0;i<10;i++){
        const material=new T.SpriteMaterial({map:flameMap(),transparent:true,
          depthWrite:false,blending:T.AdditiveBlending,rotation:i*1.73});
        ownedMaterials.add(material);
        const ember=new T.Sprite(material);
        exhaust.add(ember);flames.push({ember,outlet,i});
      }
    }
  }
  function puff(age,strength){
    exhaust.visible=flames.length>0&&age>=0&&age<1;
    if(!exhaust.visible)return;
    const plume=(.32+.89*strength)*(1-Math.pow(age,1.35));
    for(const {ember,outlet,i} of flames){
      const t=i/9;
      const spread=(.095+.34*strength)*(1-.68*t)*(1-age*.45);
      ember.position.copy(outlet);
      ember.position.z-=.025+plume*t;
      ember.position.x+=Math.sin(t*7+age*12)*spread*t*.25;
      ember.position.y+=spread*t*.15;
      ember.scale.set(spread,spread*.88,1);
      ember.material.color.set(tune.flameColor??'#ff922f').lerp(flameCore,i===0?.78:.14);
      ember.material.opacity=(1-age)**1.4*(.42+.56*strength)*(1-t*.4);
    }
  }
  return {root,attitude,puff,wheels,eye,colored,width,length,height:roof,sideways,detected:Object.keys(removedWheels).length,dispose(){
    ownedMaterials.forEach(material=>material.dispose());
    ownedGeometry.forEach(geometry=>geometry.dispose());
  }};
}

const loader=new GLTFLoader();
export const loadCarUrl=url=>loader.loadAsync(url).then(g=>g.scene);
export const loadCarFile=async file=>(await loader.parseAsync(await file.arrayBuffer(),'')).scene;
