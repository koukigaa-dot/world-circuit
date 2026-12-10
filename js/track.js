import {referenceCourses} from '../data/reference-courses.js';
import {terrainGrids} from '../data/terrain-grids.js';
import * as T from 'three';
import {gps} from '../data/circuits.js';
import {osmCircuits} from '../data/osm-circuits.js';
import {elevations} from '../data/elevations.js';
const {clamp,lerp,smoothstep}=T.MathUtils;

function gpsPoints(id) {
  const coordinates=gps[id]??osmCircuits[id];
  const [lon,lat]=coordinates[0];
  return coordinates.map(([x,z])=>[(x-lon)*111195*Math.cos(lat*Math.PI/180),(lat-z)*111195]);
}
const measured=(id,name,location,length,width,hill,extra={})=>({
  id,name,location,length,width,hill,profile:elevations[id],points:gpsPoints(id),osm:Boolean(osmCircuits[id]),...extra
});
const harborSpeedway={
  id:'harbor-speedway',name:'ハーバー・スピードウェイ',location:'架空コース / 湾岸試験場',
  length:21200,width:20,hill:9,original:true,highSpeed:true,
  profile:[0,0,4,14,22,22,16,7,3,3,7,13,10,4,0,0],
  points:[
    [0,0],[0,700],[-380,1470],[-1300,1730],[-2330,1340],[-3470,600],
    [-4750,-220],[-5920,-980],[-6830,-1630],[-7180,-2280],
    [-6910,-2950],[-6120,-3230],[-5120,-3150],[-3900,-3000],
    [-2830,-2820],[-1970,-2460],[-1180,-1830],[-560,-1120],[-150,-520],
  ],
};
export const courses=[
  measured('jp-1962','鈴鹿サーキット','日本 / 三重',5807,13,18,{bridge:true}),
  measured('osm-tsukuba','筑波サーキット・コース2000','日本 / 茨城',2045,12,3),
  measured('osm-fuji','富士スピードウェイ','日本 / 静岡',4563,15,18),
  measured('it-1922','モンツァ','イタリア / モンツァ',5793,13,4),
  measured('be-1925','スパ・フランコルシャン','ベルギー / スタヴロ',7004,13,27),
  measured('osm-nord','ニュルブルクリンク 北コース','ドイツ / ニュルブルク',20832,9,42,{carousel:.5173,startFraction:.93985,startGap:.6}),
  measured('de-1927','ニュルブルクリンク GP','ドイツ / ニュルブルク',5148,13,18),
  measured('us-2012','サーキット・オブ・ジ・アメリカズ','アメリカ / テキサス',5514,15,13),
  measured('br-1940','インテルラゴス','ブラジル / サンパウロ',4309,13,16),
  harborSpeedway,
  measured('gb-1948','シルバーストン','イギリス / シルバーストン',5891,14,9),
  measured('es-1991','カタルーニャ・サーキット','スペイン / モントメロー',4655,13,18),
  measured('at-1969','レッドブル・リンク','オーストリア / シュピールベルク',4318,13,31),
  measured('ca-1978','ジル・ヴィルヌーヴ・サーキット','カナダ / モントリオール',4361,12,5),
  ...referenceCourses,
  {id:'straight-10k',name:'直線テストコース 10 km',location:'架空コース / 直線試験場',
    length:10000,width:20,profile:[0,0,0,0],original:true,straight:true,highSpeed:true,
    points:[[0,0],[0,2500],[0,5000],[0,7500],[0,10000]]},
  {id:'driving-school',name:'自動車教習所・新レイアウト',location:'架空コース / 教習所',
    layoutVersion:2,rankingCourse:31,length:920,width:7.4,profile:[0,0,0,0,0,0,0,0],original:true,school:true,
    points:[[0,0],[0,70],[8,87],[26,91],[45,85],[60,78],[77,81],[93,91],
      [112,88],[124,76],[124,47],[116,34],[99,34],[90,27],[90,12],
      [105,4],[123,4],[137,-9],[137,-39],[126,-54],[99,-59],[73,-59],
      [57,-52],[45,-38],[30,-35],[15,-49],[3,-50],[-3,-36],[0,-20]]},
];
export function rng(seed) {
  return ()=> {
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    return seed/4294967296;
  };
}
function surfaceTexture(type) {
  const side=256,canvas=Object.assign(document.createElement('canvas'),{width:side,height:side});
  const context=canvas.getContext('2d'), image=context.createImageData(side,side), random=rng(11);
  for(let y=0;y<side;y++)for(let x=0;x<side;x++){
    const index=(y*side+x)*4, noise=(random()-.5)*38+4*Math.sin(x*.155)*Math.cos(y*.073);
    const color=type==='road'?[123,125,129]:[130,148,100];
    for(let c=0;c<3;c++)image.data[index+c]=color[c]+noise;
    image.data[index+3]=255;
  }
  context.putImageData(image,0,0);
  const texture=new T.CanvasTexture(canvas);
  texture.wrapS=texture.wrapT=T.RepeatWrapping;
  texture.colorSpace=T.SRGBColorSpace;
  texture.anisotropy=4;
  return texture;
}
export function trackMaterials() {
  const asphalt=surfaceTexture('road'),grass=surfaceTexture('grass');
  const road=new T.MeshStandardMaterial({color:0x686c72,map:asphalt,bumpMap:asphalt,bumpScale:.009,roughness:.91,metalness:.06});
  const wetness={value:0};
  road.onBeforeCompile=shader=>{
    shader.uniforms.wetness=wetness;
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`
      #include <common>
      uniform float wetness;
      float wetHash(vec2 p){return fract(sin(dot(p,vec2(27.16,61.83)))*45758.2);}
      float wetNoise(vec2 p){
        vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(wetHash(i),wetHash(i+vec2(1.,0.)),f.x),
                   mix(wetHash(i+vec2(0.,1.)),wetHash(i+vec2(1.,1.)),f.x),f.y);
      }
    `).replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      vec2 puddleUv=vMapUv*vec2(4.,.93);
      float water=smoothstep(.44,.67,wetNoise(puddleUv)*.76+wetNoise(puddleUv*4.3)*.24);
      roughnessFactor=mix(roughnessFactor,mix(.36,.105,water),wetness);
      float courseDistance=vMapUv.y*7.;
      float lane=vMapUv.x-.5+sin(courseDistance*.012)*.11+sin(courseDistance*.005)*.08;
      float rubber=(1.-smoothstep(.017,.062,abs(abs(lane)-.096)));
      float surfaceAge=wetNoise(vec2(vMapUv.x*5.,courseDistance*.075));
      float seam=1.-smoothstep(.002,.009,abs(vMapUv.x-.51));
      float repair=1.-smoothstep(.0015,.006,abs(fract(courseDistance/43.+.19)-.5));
      diffuseColor.rgb*=1.-rubber*(.055+.18*surfaceAge)-.07*seam-.075*repair;
      diffuseColor.rgb*=.91+surfaceAge*.18;
      diffuseColor.rgb*=mix(1.,1.-water*.24,wetness);
    `);
  };
  return {road,grass,asphalt,wetness};
}

function profile(values,t) {
  const n=values.length,x=t*n,i=Math.floor(x),u=x-i;
  const a=values[(i+n-1)%n],b=values[i%n],c=values[(i+1)%n],d=values[(i+2)%n];
  const m0=(c-a)*.5,m1=(d-b)*.5;
  return (2*u**3-3*u*u+1)*b+(u**3-2*u*u+u)*m0+(-2*u**3+3*u*u)*c+(u**3-u*u)*m1;
}
function buildCrossing(samples) {
  let closest=null,dist=3;
  for(let a=0;a<samples.length;a++)for(let b=a+45;b<samples.length-35;b++){
    const d=samples[a].distanceToSquared(samples[b]);
    if(d<dist*dist){closest=[a,b];dist=Math.sqrt(d);}
  }
  if(!closest)return null;
  const [low,high]=closest;
  const distance=(i,k)=>Math.min(Math.abs(i-k),samples.length-Math.abs(i-k));
  return {low,high,offset:i=>[1-smoothstep(distance(i,high),6,47),1-smoothstep(distance(i,low),4,34)]};
}

export function createTrack(config) {
  const nodes=config.points.filter(([x,z],i,a)=>!i||Math.hypot(x-a[i-1][0],z-a[i-1][1])>.2);
  if(Math.hypot(nodes[0][0]-nodes.at(-1)[0],nodes[0][1]-nodes.at(-1)[1])<2)nodes.pop();
  const dense=[];
  const open=config.straight;
  for(let i=0;i<nodes.length-(open?1:0);i++){
    const [x,z]=nodes[i],[nx,nz]=nodes[(i+1)%nodes.length];
    const pieces=config.highSpeed?1:Math.ceil(Math.hypot(nx-x,nz-z)/19);
    for(let j=0;j<pieces;j++)dense.push(new T.Vector3(lerp(x,nx,j/pieces),0,lerp(z,nz,j/pieces)));
  }
  if(open)dense.push(new T.Vector3(nodes.at(-1)[0],0,nodes.at(-1)[1]));
  const curve=new T.CatmullRomCurve3(dense,!open,'centripetal');
  curve.arcLengthDivisions=Math.max(dense.length*12,config.highSpeed?8000:1000);
  const scale=config.length/curve.getLength(),n=Math.ceil(config.length/3.5);
  const origin=curve.getPointAt(0);
  const samples=Array.from({length:n},(_,i)=>curve.getPointAt(i/(open?n-1:n)).sub(origin).multiplyScalar(scale));
  const bridge=config.bridge?buildCrossing(samples):null;
  const h=config.width/2;
  const wrap=open?i=>clamp(i,0,n-1):i=>(i%n+n)%n;
  const lowHeight=bridge?profile(config.profile,bridge.low/n):0;
  function smoothSamples(values,radius){
    return values.map((_,i)=>{
      let sum=0,total=0;
      for(let j=-radius;j<=radius;j++){
        const weight=Math.exp(-.5*(j/(radius/3))**2);
        sum+=values[wrap(i+j)]*weight;total+=weight;
      }
      return sum/total;
    });
  }
  const elevations=smoothSamples(samples.map((_,i)=>profile(config.profile,i/(open?n-1:n))),18).map((y,i)=>{
    if(!bridge)return y;
    const [up,down]=bridge.offset(i);
    return lerp(lerp(y,lowHeight+8.6,up),lowHeight,down);
  });
  const rawTurns=samples.map((point,i)=>{
    const before=point.clone().sub(samples[wrap(i-2)]).normalize();
    const after=samples[wrap(i+2)].clone().sub(point).normalize();
    return before.z*after.x-before.x*after.z;
  });
  const bowlCenter=Math.round((config.carousel??0)*n);
  let bowlTurn=0;
  for(let j=-16;j<=16;j++)bowlTurn+=rawTurns[wrap(bowlCenter+j)];
  const turns=smoothSamples(rawTurns,6);
  let points=samples.map((point,i)=>{
    const a=samples[wrap(i-2)],b=samples[wrap(i+2)];
    const heading=Math.atan2(b.x-a.x,b.z-a.z);
    const turn=turns[i];
    const bowl=config.carousel===undefined?0:(1-smoothstep(Math.abs(i/n-config.carousel),.0013,.0041))*.36*-Math.sign(bowlTurn);
    const bank=open||config.school?0:config.id==='daytona_oval'
      ?-Math.sign(turn)*.541*smoothstep(Math.abs(turn),0,.045)
      :config.highSpeed
      ?-Math.sign(turn)*.29*smoothstep(Math.abs(turn),.002,.016)
      :clamp(-turn*.38,-.15,.15)+.013*Math.sin(i/n*14*Math.PI)+bowl;
    return {x:point.x,z:point.z,y:elevations[i],heading,bank,turn,pitch:Math.atan2(elevations[wrap(i+1)]-elevations[wrap(i-1)],config.length/n*2)};
  });
  const banks=smoothSamples(points.map(point=>point.bank),4);
  points.forEach((point,i)=>{point.bank=banks[i];});
  if(config.startFraction!==undefined){
    const offset=wrap(Math.round(config.startFraction*n));
    points=[...points.slice(offset),...points.slice(0,offset)];
  }
  // Restrict projection to the currently driven branch, including at the Suzuka crossing.
  function project(x,z,index,range=18) {
    let best=null,dist=Infinity;
    for(let offset=-range;offset<=range;offset++){
      const i=wrap(index+offset),a=points[i],b=points[wrap(i+1)],dx=b.x-a.x,dz=b.z-a.z;
      if(!dx&&!dz)continue;
      const t=clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz),0,1);
      const px=a.x+dx*t,pz=a.z+dz*t, d=(x-px)**2+(z-pz)**2;
      if(d>=dist)continue;
      const side=((x-px)*dz-(z-pz)*dx)/Math.hypot(dx,dz);
      dist=d;
      const bank=lerp(a.bank,b.bank,t);
      const roadSide=clamp(side,-h-5.15,h+5.15);
      const pitch=lerp(a.pitch,b.pitch,t)+Math.atan2((b.bank-a.bank)*roadSide,Math.hypot(dx,dz));
      best={i,t,x:px,z:pz,d:Math.sqrt(d),side,bank,y:lerp(a.y,b.y,t)+bank*roadSide,pitch};
    }
    return best;
  }
  function edge(i,l=0,dy=0) {
    const p=points[wrap(i)];
    return new T.Vector3(p.x+Math.cos(p.heading)*l,p.y+p.bank*l+dy,p.z-Math.sin(p.heading)*l);
  }
  const bounds=new T.Box3().setFromPoints(points.map(p=>new T.Vector3(p.x,p.y,p.z)));
  return {config,points,n,h,wrap,edge,project,bounds,bridge,scale,origin};
}

export function makeTrackScene(track,materials) {
  const {points,n,h,wrap,edge,bounds,config,bridge}=track;
  const group=new T.Group(), random=rng(n);
  const localMaps=[];
  const material=(color,params={})=>new T.MeshStandardMaterial({color,...params});
  const turf=material(0x7c9e56,{map:materials.grass,roughness:1,vertexColors:true});
  const white=material(0xd9ded5),curbRed=material(0xba2927),curbWhite=material(0xe6e0d3);
  const dark=material(0x252b2e),concrete=material(0x6f7b78),steel=material(0x9ca8b2,{metalness:.4,roughness:.52});
  const gravel=surfaceTexture('grass');
  localMaps.push(gravel);
  const runoff=material(0x9d8e77,{map:gravel,bumpMap:gravel,bumpScale:.016,roughness:1});
  const green=material(0x3e7760,{map:materials.asphalt,roughness:.95});
  const mesh=(geometry,material,parent=group)=>{
    const object=new T.Mesh(geometry,material);
    object.receiveShadow=true;
    parent.add(object);
    return object;
  };
  const ribbon=(make,mat,filter=()=>true)=>{
    const vertex=[],uv=[],index=[];
    const meters=config.length/n;
    for(let i=0;i<n-(config.straight?1:0);i++){
      if(!filter(i))continue;
      const [a,b,c,d]=make(i),k=vertex.length/3;
      for(const v of [a,b,c,d])vertex.push(v.x,v.y,v.z);
      uv.push(0,i*meters/7,1,i*meters/7,0,(i+1)*meters/7,1,(i+1)*meters/7);
      index.push(k,k+2,k+1,k+1,k+2,k+3);
    }
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(vertex,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geo.setIndex(index);
    geo.computeVertexNormals();
    return mesh(geo,mat);
  };
  const strip=(a,b,y,m,filter)=>ribbon(i=>[edge(i,a,y),edge(i,b,y),edge(i+1,a,y),edge(i+1,b,y)],m,filter);
  const roadPositions=[],roadNormals=[],roadUV=[],roadIndices=[];
  for(let i=0;i<=n-(config.straight?1:0);i++){
    const left=edge(i,-h),right=edge(i,h),across=right.clone().sub(left);
    for(const [side,point,u] of [[-h,left,0],[h,right,1]]){
      const along=edge(i+1,side).sub(edge(i-1,side));
      const normal=along.cross(across).normalize();
      roadPositions.push(...point);
      roadNormals.push(...normal);
      roadUV.push(u,i*config.length/(n*7));
    }
    if(i>0){const k=2*i-2;roadIndices.push(k,k+2,k+1,k+1,k+2,k+3);}
  }
  const roadGeometry=new T.BufferGeometry();
  roadGeometry.setAttribute('position',new T.Float32BufferAttribute(roadPositions,3));
  roadGeometry.setAttribute('normal',new T.Float32BufferAttribute(roadNormals,3));
  roadGeometry.setAttribute('uv',new T.Float32BufferAttribute(roadUV,2));
  roadGeometry.setIndex(roadIndices);
  mesh(roadGeometry,materials.road);
  for(const side of [-1,1]) {
    const pair=(a,b)=>side>0?[a,b]:[-b,-a];
    if(!config.school)strip(...pair(h,h+1.4),-.017,green);
    if(!config.school)strip(...pair(h+1.4,h+5.15),-.035,runoff);
    strip(...pair(h-.22,h-.11),.018,white);
    const turn=i=>{
      const p=points[wrap(i)];
      const ahead=points[wrap(i+3)].turn;
      return Math.max(Math.abs(p.turn),Math.abs(ahead))>(config.highSpeed?.008:.035);
    };
    const curb=(a,b,y0,y1,mat,parity)=>{
      const [l,r]=pair(a,b);
      const yl=side>0?y0:y1,yr=side>0?y1:y0;
      return ribbon(i=>[edge(i,l,yl),edge(i,r,yr),edge(i+1,l,yl),edge(i+1,r,yr)],
        mat,i=>turn(i)&&i%2===parity);
    };
    if(!config.school)for(const [color,parity] of [[curbRed,0],[curbWhite,1]]){
      curb(h,h+.60,.014,.082,color,parity);
      curb(h+.60,h+.95,.082,-.009,color,parity);
    }
    if(!config.school)for(const [height,depth] of [[.49,.26],[.79,.19]]) {
      const obj=ribbon(i=>[edge(i,side*(h+4.9),height),edge(i,side*(h+4.9),height+depth),
        edge(i+1,side*(h+4.9),height),edge(i+1,side*(h+4.9),height+depth)],steel);
      obj.material.side=T.DoubleSide;
    }
  }
  const line=mesh(new T.PlaneGeometry(config.width-.28,1),checker());
  localMaps.push(line.material.map);
  line.rotation.set(-Math.PI/2,0,points[0].heading,'YXZ');
  line.quaternion.setFromEuler(new T.Euler(-Math.PI/2,points[0].heading,-Math.atan(points[0].bank),'YXZ'));
  line.position.copy(edge(0,0,.036));
  const paintBar=(i,side,width,length,offset=0)=>{
    const bar=mesh(new T.PlaneGeometry(width,length),white);
    const p=points[wrap(i)];
    bar.position.copy(edge(i,side,.043));
    bar.position.x+=Math.sin(p.heading)*offset;
    bar.position.z+=Math.cos(p.heading)*offset;
    const pose=new T.Euler(-p.pitch,p.heading,Math.atan(p.bank),'YXZ');
    bar.quaternion.setFromEuler(pose).multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),-Math.PI/2));
  };
  if(!config.straight&&!config.school)for(let slot=0;slot<8;slot++){
    const i=n-8-Math.floor(slot/2)*3;
    const lane=Math.min(2.1,h*.48),side=(slot%2?1:-1)*lane;
    const half=Math.min(1.2,lane*.82);
    paintBar(i,side-half,.12,5.6);
    paintBar(i,side+half,.12,5.6);
    paintBar(i,side,half*2+.1,.12,-2.8);
  }
  for(let j=0;!config.school&&j<11;j++){
    const i=-2-j*2,side=(j%2?1:-1)*h*.47;
    paintBar(i,side,2.1,.14);
    paintBar(i,side-1.0,.13,1.55);
    paintBar(i,side+1.0,.13,1.55);
  }
  const pitPavement=material(0x6f767b,{map:materials.asphalt,roughness:.87});
  const pitSection=i=>!config.school&&(i>n-34||i<13);
  strip(h+5.25,h+8.0,-.012,pitPavement,pitSection);
  strip(h+5.28,h+5.42,.007,white,pitSection);

  const buckets=new Map(), cell=38;
  const key=(x,z)=>Math.floor(x/cell)+','+Math.floor(z/cell);
  for(let i=0;i<n;i++){
    const p=points[i],k=key(p.x,p.z);
    if(!buckets.has(k))buckets.set(k,[]);
    buckets.get(k).push(i);
  }
  function nearby(x,z,range=1) {
    const bx=Math.floor(x/cell),bz=Math.floor(z/cell), result=[];
    for(let dx=-range;dx<=range;dx++)for(let dz=-range;dz<=range;dz++){
      const values=buckets.get((bx+dx)+','+(bz+dz));
      if(values)result.push(...values);
    }
    return result;
  }
  const grid=terrainGrids[config.id];
  const pad=480,size=bounds.getSize(new T.Vector3()),dx=size.x+pad*2,dz=size.z+pad*2;
  const nx=Math.min(360,Math.ceil(dx/6)),nz=Math.min(360,Math.ceil(dz/6));
  const margin=Math.hypot(dx/nx,dz/nz);
  function naturalHeight(x,z) {
    if(!grid)return config.highSpeed?-2.5:0;
    const [x0,z0,w,h,step,elevations]=grid;
    const gx=clamp((x/track.scale+track.origin.x-x0)/step,0,w-1.00001);
    const gz=clamp((z/track.scale+track.origin.z-z0)/step,0,h-1.00001);
    const i=Math.floor(gx),j=Math.floor(gz),a=j*w+i;
    return lerp(lerp(elevations[a],elevations[a+1],gx-i),
      lerp(elevations[a+w],elevations[a+w+1],gx-i),gz-j);
  }
  function ground(x,z) {
    if(config.school)return -.10;
    const natural=naturalHeight(x,z);
    let closest=Infinity,grade=natural,ceiling=Infinity;
    for(const i of nearby(x,z,2)){
      const p=points[i],q=points[wrap(i+1)],dx=q.x-p.x,dz=q.z-p.z;
      if(!dx&&!dz)continue;
      const t=clamp(((x-p.x)*dx+(z-p.z)*dz)/(dx*dx+dz*dz),0,1);
      const rx=x-p.x-dx*t,rz=z-p.z-dz*t,d=Math.hypot(rx,rz);
      if(d>67)continue;
      const side=(rx*dz-rz*dx)/Math.hypot(dx,dz);
      const level=lerp(p.y,q.y,t);
      const slope=lerp(p.bank,q.bank,t);
      const road=level+slope*clamp(side,-h-8,h+8);
      if(d<closest){
        closest=d;
        grade=lerp(road-.25,natural,smoothstep(d,h+7,58));
      }
      // Include an extra grid cell so terrain interpolation cannot cut into the road.
      const width=h+(config.school?1.25:5.3)+margin;
      if(d<width+12){
        const lower=road-.65-Math.abs(slope)*margin-.11*margin;
        ceiling=Math.min(ceiling,lerp(lower,Math.max(lower,natural),smoothstep(d,width,width+12)));
      }
    }
    return Math.min(grade,ceiling);
  }
  // Continuous shoulders join the road and embankment. Leave the upper bridge deck clear.
  const shoulderGrass=material(0x769652,{map:materials.grass,roughness:1});
  for(const side of [-1,1]){
    if(config.school){strip(...(side>0?[h,h+1.2]:[-h-1.2,-h]),-.025,shoulderGrass);continue;}
    const shoulder=(i,d)=>{
      const p=edge(i,side*d,-.05);
      if(d>h+5.17)p.y=ground(p.x,p.z)-.04;
      return p;
    };
    const clear=i=>!bridge||Math.abs(i-bridge.high)>13;
    for(const [inner,outer] of [[h+5.16,h+8],[h+8,h+12],[h+12,h+19]]){
      const a=side>0?inner:outer,b=side>0?outer:inner;
      ribbon(i=>[shoulder(i,a),shoulder(i,b),shoulder(i+1,a),shoulder(i+1,b)],shoulderGrass,clear);
    }
  }
  const terrain=new T.PlaneGeometry(dx,dz,nx,nz);
  terrain.rotateX(-Math.PI/2);
  const center=bounds.getCenter(new T.Vector3()), pos=terrain.attributes.position, uvs=terrain.attributes.uv,cols=[];
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i)+center.x,z=pos.getZ(i)+center.z;
    pos.setXYZ(i,x,ground(x,z),z);
    uvs.setXY(i,x/12,z/12);
    const f=.83+.17*Math.sin(x*.028)*Math.cos(z*.042)+.09*random();
    cols.push(f,f,Math.min(1,f*.89));
  }
  terrain.setAttribute('color',new T.Float32BufferAttribute(cols,3));
  terrain.computeVertexNormals();
  mesh(terrain,turf);
  const stamps=new Map();
  function instance(id,geometry,mat,position,scale,yaw=0,color=null) {
    if(!stamps.has(id))stamps.set(id,{geometry:geometry(),mat,items:[]});
    stamps.get(id).items.push({position,scale,yaw,color});
  }
  const cube=()=>new T.BoxGeometry(1,1,1);
  const log=material(0x665142);
  const leaves=material(0xffffff,{roughness:1});
  const cone=()=>new T.ConeGeometry(1,1,7);
  const bough=()=>new T.IcosahedronGeometry(1,1);
  for(let i=0;i<n;i+=3){
    for(const side of [-1,1]){
      const feet=edge(i,side*(h+4.93),.55);
      if(!config.school)instance('posts',cube,steel,feet,[.14,1.2,.14],points[i].heading);
      const p=edge(i,side*(h+18+random()*95));
      if(i>n-55||i<46||random()<(config.highSpeed?.68:.15))continue;
      if(nearby(p.x,p.z).some(j=>Math.hypot(points[j].x-p.x,points[j].z-p.z)<h+12))continue;
      p.y=ground(p.x,p.z);
      const tall=4+random()*10,r=tall*(.22+random()*.13),angle=random()*6.28;
      instance('logs',cube,log,p.clone().add(new T.Vector3(0,tall*.24,0)),[r*.19,tall*.48,r*.19],angle);
      const color=new T.Color().setHSL(.22+random()*.11,.29+random()*.19,.18+random()*.13);
      const evergreen=random()<.57;
      instance(evergreen?'conifers':'crowns',evergreen?cone:bough,leaves,p.clone().add(new T.Vector3(0,tall*.64,0)),[r,tall*(evergreen?.94:.47),r],angle,color);
    }
  }

  function building(i,side,distance,w,height,depth,kind) {
    const yaw=points[wrap(i)].heading;
    const anchor=edge(i,side*distance);
    const local=(x,y,z)=>new T.Vector3(x,y,z).applyAxisAngle(T.Object3D.DEFAULT_UP,yaw).add(anchor);
    const block=(id,x,y,z,a,b,c,m)=>instance(id,cube,m,local(x,y,z),[a,b,c],yaw);
    block('concrete',0,height/2-.4,0,w,height+.8,depth,concrete);
    if(kind==='pit'){
      block('glass',0,height*.72,0,w+.05,height*.42,depth+.12,dark);
      block('roof',0,height+.15,0,w+1,.3,depth+2,steel);
      for(let z=-depth/2+2;z<depth/2;z+=3.8)block('pit-door',-side*(w/2+.05),1.2,z,.1,2.3,2.9,dark);
    }else{
      for(let row=0;row<7;row++){
        block('steps',side*row*.83-side*2.1,height+row*.38,0,1.15,.39,depth+.2,steel);
        for(let z=-depth/2+.7;z<depth/2;z+=.90){
          const colors=[0xc45645,0xbfd0d2,0x4482a5,0x29485e];
          const color=new T.Color(colors[Math.floor(random()*colors.length)]);
          instance('seats',cube,white,local(side*row*.83-side*2.1,height+row*.38+.24,z),[.47,.35,.55],yaw,color);
        }
      }
      for(const z of [-depth*.44,0,depth*.44])block('stand-post',side*3.35,height+3,z,.19,6,.22,steel);
      block('stand-roof',.6*side,height+5.3,0,w+3,.31,depth+2,steel);
    }
  }
  if(!config.school){
    for(let i=-24;i<=-4;i+=10)building(i,1,h+13,10,4.8,30,'pit');
    for(let i=-25;i<=-7;i+=18)building(i,-1,h+16,9,1.6,44,'stand');
  }
  const hotelWall=material(0xc2b8a5),hotelGlass=material(0x3a5466,{roughness:.22,metalness:.24});
  const roofTile=material(0x663e36);
  function roadsideBuilding(i,side,offset,floors,frontage){
    const anchor=edge(i,side*offset);
    if(nearby(anchor.x,anchor.z).some(j=>Math.hypot(points[j].x-anchor.x,points[j].z-anchor.z)<h+frontage*.65+10))return;
    anchor.y=ground(anchor.x,anchor.z);
    const yaw=points[wrap(i)].heading,height=3.4*floors;
    const block=(id,x,y,z,dims,m)=>{
      const p=new T.Vector3(x,y,z).applyAxisAngle(T.Object3D.DEFAULT_UP,yaw).add(anchor);
      instance(id,cube,m,p,dims,yaw);
    };
    block('hotel-wall',0,height/2-1,0,[12,height+2,frontage],hotelWall);
    block('hotel-roof',0,height+.1,0,[12.8,.65,frontage+.8],roofTile);
    for(let row=0;row<floors;row++)for(let z=-frontage/2+2;z<frontage/2-1;z+=3.2){
      block('hotel-window',-side*6.03,2.25+row*3.4,z,[.13,1.55,1.85],hotelGlass);
    }
    block('hotel-canopy',-side*6.9,2.7,0,[2.9,.25,4.2],steel);
    block('hotel-foundation',0,-1.9,0,[12,3.8,frontage],concrete);
  }
  if(!config.school){
    roadsideBuilding(-43,-1,h+61,5,29);
    roadsideBuilding(-33,-1,h+91,3,20);
    roadsideBuilding(Math.round(n*.31),1,h+47,2,13);
    roadsideBuilding(Math.round(n*.67),-1,h+55,2,18);
  }
  // Track furniture stays outside the guardrail and is batched by material.
  const lampPanel=material(0xe4e9dd,{emissive:0x8d9c96,emissiveIntensity:.65});
  const stripePaint=material(config.highSpeed?0x28a6ac:0x318389);
  const fixtureStep=config.highSpeed?38:63;
  for(let i=-30;!config.school&&i<n-30;i+=fixtureStep){
    const side=(Math.floor((i+30)/fixtureStep)%2===0)?1:-1;
    const base=edge(i,side*(h+6.5));
    const floor=ground(base.x,base.z),p=points[wrap(i)],yaw=p.heading;
    const lightY=Math.max(floor,p.y)+7.5;
    instance('light-pole',cube,steel,base.clone().setY((lightY+floor)/2),[.18,lightY-floor,.18],yaw);
    const arm=edge(i,side*(h+5.85)).setY(lightY);
    instance('light-head',cube,lampPanel,arm,[1.55,.16,.48],yaw);
  }
  const markerCount=config.school?0:config.highSpeed?22:Math.ceil(config.length/900);
  for(let k=0;k<markerCount;k++){
    const i=Math.round(k*n/markerCount)+14,side=k%2?1:-1,p=points[wrap(i)];
    const sign=edge(i,side*(h+5.38));
    const floor=ground(sign.x,sign.z),top=Math.max(floor,p.y)+2.25;
    instance('sector-support',cube,steel,sign.clone().setY((floor+top)/2),[.11,top-floor,.20],p.heading);
    instance('sector-flag',cube,stripePaint,sign.clone().setY(top),[.19,.76,1.7],p.heading);
    instance('sector-stripe',cube,white,sign.clone().setY(top+.15),[.21,.11,1.74],p.heading);
  }
  function brakeBoard(value){
    const canvas=Object.assign(document.createElement('canvas'),{width:192,height:96});
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#151b20';ctx.fillRect(0,0,192,96);
    ctx.fillStyle='#f1eee3';ctx.fillRect(5,5,182,86);
    ctx.fillStyle='#18212a';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.font='bold 57px sans-serif';ctx.fillText(value,95,49);
    const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;localMaps.push(map);
    return material(0xffffff,{map,roughness:.8,side:T.DoubleSide});
  }
  const boardMaterials=[200,150,100,50].map(brakeBoard);
  const meters=config.length/n;
  const cornerSpacing=Math.round(590/meters);
  const cabin=material(0xd9c7ab),marshalRoof=material(0x273f4a),marshalWindow=material(0x43677a,{roughness:.2});
  let lastCorner=-cornerSpacing;
  for(let i=75;i<n-65;i+=3){
    if(i-lastCorner<cornerSpacing)continue;
    const p=points[i],prev=points[i-8],next=points[i+7];
    const threshold=config.highSpeed?.006:.066;
    if(Math.abs(p.turn)<threshold||Math.abs(next.turn)<threshold*.32||Math.abs(prev.turn)>threshold*.62)continue;
    lastCorner=i;
    const side=p.turn>0?-1:1;
    for(const [j,distance] of [200,150,100,50].entries()){
      const k=wrap(i-Math.round(distance/meters)),pose=points[k];
      const post=edge(k,side*(h+5.82)),base=ground(post.x,post.z);
      const y=Math.max(base,pose.y)+1.65;
      instance('braking-post',cube,steel,post.clone().setY((base+y)/2),[.11,y-base,.11],pose.heading);
      instance('braking-board-'+j,()=>new T.PlaneGeometry(1.65,.76),boardMaterials[j],post.setY(y),[1,1,1],pose.heading+Math.PI);
    }
    const anchor=edge(i,side*(h+13.4));
    if(nearby(anchor.x,anchor.z).some(k=>Math.hypot(points[k].x-anchor.x,points[k].z-anchor.z)<h+7.5))continue;
    anchor.y=ground(anchor.x,anchor.z);
    const add=(id,y,dims,m)=>instance(id,cube,m,anchor.clone().add(new T.Vector3(0,y,0)),dims,p.heading);
    add('marshal-cabin',.9,[2.6,2.1,3.4],cabin);
    add('marshal-window',1.53,[2.63,.65,3.43],marshalWindow);
    add('marshal-roof',2.12,[2.98,.23,3.75],marshalRoof);
  }
  if(config.highSpeed){
    const sea=material(0x17485d,{roughness:.33,metalness:.15});
    const water=new T.Mesh(new T.PlaneGeometry(dx*2.1,dz*2.1),sea);
    water.rotation.x=-Math.PI/2;
    water.position.copy(center).setY(-2.12);
    group.add(water);
    const cargo=[material(0x3a878a),material(0xa65e43),material(0x647485),material(0xb6a27e)];
    for(const fraction of [.012,.16,.29,.49,.71,.85]){
      const i=Math.floor(n*fraction),yaw=points[i].heading;
      roadsideBuilding(i,-1,h+72,fraction===.16?5:2,31);
      const base=edge(i,-(h+32));
      const dockY=Math.max(ground(base.x,base.z),-1.7);
      const placed=(x,y,z)=>new T.Vector3(x,y,z).applyAxisAngle(T.Object3D.DEFAULT_UP,yaw).add(base).setY(dockY+y);
      instance('cargo-pier',cube,concrete,placed(-8,-.8,0),[35,3.1,94],yaw);
      for(let j=0;j<10;j++){
        const x=-16+(j%3)*4,z=-32+j*7;
        instance('cargo-'+(j%4),cube,cargo[j%4],placed(x,2,z),[2.9,2.7,6.2],yaw);
        if(j%3===0)instance('cargo-'+((j+1)%4),cube,cargo[(j+1)%4],placed(x,4.7,z),[2.9,2.7,6.2],yaw);
      }
      for(const end of [-1,1]){
        instance('crane-leg',cube,stripePaint,placed(-14,10,end*6),[.55,20,.55],yaw);
      }
      instance('crane-beam',cube,stripePaint,placed(-14,20,0),[.72,.72,17],yaw);
      instance('crane-arm',cube,stripePaint,placed(-21,20,0),[15,.72,.68],yaw);
    }
  }
  for(let i=-41;!config.school&&i<=1;i+=3) {
    const k=wrap(i);
    for(const side of [-1,1]){
      const fence=edge(k,side*(h+5.02),1.45);
      instance('catchposts',cube,steel,fence,[.093,2.7,.093],points[k].heading);
      const q=edge(k+3,side*(h+5.02),2.68),p=edge(k,side*(h+5.02),2.68);
      instance('fence-wire',cube,steel,p.clone().lerp(q,.5),[.035,.04,p.distanceTo(q)],Math.atan2(q.x-p.x,q.z-p.z));
    }
  }
  // Lattice wire panels on the straight, above the guardrail.
  const wireCanvas=Object.assign(document.createElement('canvas'),{width:64,height:64});
  const wc=wireCanvas.getContext('2d');
  wc.strokeStyle='#a9b0b8';wc.lineWidth=2;
  wc.beginPath();wc.moveTo(0,0);wc.lineTo(64,64);wc.moveTo(64,0);wc.lineTo(0,64);wc.stroke();
  const wire=new T.CanvasTexture(wireCanvas);
  wire.wrapS=wire.wrapT=T.RepeatWrapping;wire.repeat.set(6,6);
  localMaps.push(wire);
  const wireMaterial=material(0x939da7,{map:wire,alphaTest:.42,side:T.DoubleSide});
  for(const side of [-1,1])ribbon(i=>[edge(i,side*(h+5.01),1.03),edge(i,side*(h+5.01),2.71),
    edge(i+1,side*(h+5.01),1.03),edge(i+1,side*(h+5.01),2.71)],wireMaterial,i=>!config.school&&(i>n-43||i<5));

  if(bridge) {
    const i=bridge.high;
    const deck=ribbon(k=>[edge(k,-h-1.5,-.65),edge(k,h+1.5,-.65),edge(k+1,-h-1.5,-.65),edge(k+1,h+1.5,-.65)],
      material(0x555d62,{side:T.DoubleSide}),k=>Math.abs(k-i)<13);
    deck.castShadow=true;
    for(const side of [-1,1]){
      ribbon(k=>[edge(k,side*(h+1.45),-.67),edge(k,side*(h+1.45),.35),edge(k+1,side*(h+1.45),-.67),edge(k+1,side*(h+1.45),.35)],
        material(0x798183,{side:T.DoubleSide}),k=>Math.abs(k-i)<13);
      for(const step of [-8,8]){
        const p=edge(i+step,side*(h+2),-.56),y=ground(p.x,p.z),height=Math.max(0,p.y-y);
        if(height>1)instance('concrete',cube,concrete,p.clone().setY(y+height/2),[1.5,height,1.5],points[i].heading);
      }
    }
  }

  if(!config.school){
    const gantry=checker('WORLD CIRCUIT');
    localMaps.push(gantry.map);
    const sign=mesh(new T.BoxGeometry(config.width+.75,1.14,.55),gantry);
    const p0=points[0];
    const signal=material(0x392224,{emissive:0x72150f,emissiveIntensity:.65});
    for(let i=-2;i<=2;i++)instance('start-lights',cube,signal,edge(0,i*.65,5.43),[.31,.24,.57],p0.heading);
    sign.position.copy(edge(0,0,6.2));
    sign.rotation.y=p0.heading;
    for(const side of [-1,1])instance('stand-post',cube,steel,edge(0,side*(h+.48),3.05),[.25,6.2,.35],p0.heading);
  }
  if(config.school){
    const x=bounds.min.x-h-11,z=(bounds.min.z+bounds.max.z)/2,y=ground(x,z);
    instance('school-shelter-roof',cube,steel,new T.Vector3(x,y+2.48,z),[3.4,.18,7],0);
    for(const side of [-1,1])for(const end of [-1,1]){
      instance('school-shelter-post',cube,steel,new T.Vector3(x+side*1.36,y+1.19,z+end*3.05),[.12,2.5,.12],0);
    }
    instance('school-shelter-bench',cube,concrete,new T.Vector3(x,y+.32,z),[1,.65,5.1],0);
    const orange=material(0xfb6f26),cones=()=>new T.ConeGeometry(.22,.56,9);
    for(let i=3;i<n;i+=4){
      if(Math.abs(points[i].turn)>.032)for(const side of [-1,1]){
        instance('school-cones',cones,orange,edge(i,side*(h+.15),.28),[1,1,1],0);
      }
    }
    for(let stripe=-2;stripe<=2;stripe++){
      instance('school-crosswalk',cube,white,edge(9,stripe*.94,.026),[.42,.035,2.7],points[9].heading);
    }
    for(const i of [14,Math.floor(n*.36),Math.floor(n*.66)]){
      instance('school-stop-lines',cube,white,edge(i,0,.023),[config.width-.35,.04,.23],points[i].heading);
    }
  }
  if(config.straight){
    instance('straight-end',cube,white,edge(n-2,0,.023),[config.width,.04,.5],0);
  }
  const transform=new T.Object3D();
  for(const {items,geometry,mat} of stamps.values()){
    const batch=new T.InstancedMesh(geometry,mat,items.length);
    items.forEach(({position,scale,yaw,color},i)=>{
      transform.position.copy(position);transform.scale.set(...scale);transform.rotation.y=yaw;transform.updateMatrix();
      batch.setMatrixAt(i,transform.matrix);
      if(color)batch.setColorAt(i,color);
    });
    batch.receiveShadow=true;
    group.add(batch);
  }
  return {group,dispose(){
    group.traverse(node=>{
      node.geometry?.dispose();
      if(node.isInstancedMesh)node.dispose();
      if(node.material&&node.material!==materials.road)node.material.dispose();
    });
    localMaps.forEach(map=>map.dispose());
  }};
}
function checker(title='') {
  const canvas=Object.assign(document.createElement('canvas'),{width:512,height:64});
  const ctx=canvas.getContext('2d');
  if(title){
    ctx.fillStyle='#172028';ctx.fillRect(0,0,512,64);
    ctx.fillStyle='#ddf67d';ctx.fillRect(0,0,512,6);
    ctx.fillStyle='white';ctx.font='italic bold 33px sans-serif';
    ctx.textAlign='center';ctx.fillText(title,256,45);
  }else{
    for(let y=0;y<2;y++)for(let x=0;x<16;x++){
      ctx.fillStyle=(x+y)%2?'#202329':'#e8e9da';
      ctx.fillRect(x*32,y*32,32,32);
    }
  }
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
  return new T.MeshStandardMaterial({map,roughness:.67,side:T.DoubleSide});
}
