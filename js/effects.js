import * as T from 'three';
import {rng} from './track.js';

export const conditions={
  sun:{label:'DRY',sky:0,sun:3.2,ambient:1.55,fog:0xa1b6c5,density:.00105},
  cloud:{label:'DRY / OVERCAST',sky:1,sun:1.35,ambient:1.62,fog:0xa1abb6,density:.00185},
  damp:{label:'DAMP',sky:1,sun:1.06,ambient:1.43,fog:0x94a5b3,density:.0026},
  rain:{label:'WET',sky:2,sun:.83,ambient:1.38,fog:0x8798a9,density:.0037},
};
export const sunDirection=new T.Vector3(-.42,.67,.61).normalize();
function makeSky() {
  const uniforms={weather:{value:0},sun:{value:sunDirection}};
  const material=new T.ShaderMaterial({
    uniforms,side:T.BackSide,depthWrite:false,
    vertexShader:`
      varying vec3 vDirection;
      void main(){
        vDirection=normalize(position);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
    fragmentShader:`
      varying vec3 vDirection;
      uniform int weather;
      uniform vec3 sun;
      float rand(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){
        vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(rand(i),rand(i+vec2(1.,0.)),f.x),mix(rand(i+vec2(0.,1.)),rand(i+vec2(1.)),f.x),f.y);
      }
      void main(){
        vec3 d=normalize(vDirection);
        float up=max(0.,d.y),s=max(0.,dot(d,sun));
        vec3 horizon=vec3(.53,.70,.93),zenith=vec3(.035,.22,.64);
        if(weather==1){horizon=vec3(.59,.65,.73);zenith=vec3(.37,.44,.55);}
        if(weather==2){horizon=vec3(.40,.49,.61);zenith=vec3(.16,.21,.30);}
        vec3 color=mix(horizon,zenith,smoothstep(0.,.89,up));
        vec2 p=d.xz/(up+.23)*2.55;
        float n=noise(p)*.53+noise(p*2.0+2.)*.26+noise(p*4.1)*.14+noise(p*8.7)*.07;
        float c=smoothstep(weather==0?.58:.29,weather==0?.77:.71,n)*smoothstep(.015,.23,up);
        vec3 cloud=weather==0?vec3(.91,.97,1.):weather==1?vec3(.65,.69,.76):vec3(.25,.29,.37);
        color=mix(color,cloud,c);
        if(weather==0)color+=vec3(1.,.77,.44)*(.22*pow(s,12.)+2.6*pow(s,560.));
        color=mix(color,horizon,smoothstep(.02,.45,-d.y));
        gl_FragColor=vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  const mesh=new T.Mesh(new T.SphereGeometry(1800,42,24),material);
  mesh.frustumCulled=false;
  mesh.renderOrder=-5;
  return {mesh,uniforms};
}

export function makeWeatherEnvironments(renderer) {
  const scene=new T.Scene(), sky=makeSky();
  scene.add(sky.mesh);
  const pmrem=new T.PMREMGenerator(renderer);
  const maps={};
  for(const [name,condition] of Object.entries(conditions)){
    sky.uniforms.weather.value=condition.sky;
    const background=new T.WebGLCubeRenderTarget(128,{type:T.HalfFloatType,generateMipmaps:false});
    const camera=new T.CubeCamera(.1,2200,background);
    camera.update(renderer,scene);
    maps[name]={background,reflection:pmrem.fromCubemap(background.texture)};
  }
  pmrem.dispose();
  sky.mesh.geometry.dispose();
  sky.mesh.material.dispose();
  return maps;
}

export class TrackEffects {
  constructor(scene) {
    this.random=rng(70531);
    this.group=new T.Group();
    scene.add(this.group);
    this.rainCount=560;
    this.rainPositions=new Float32Array(this.rainCount*6);
    this.drops=Array.from({length:this.rainCount},()=>this.makeDrop());
    const rainGeometry=new T.BufferGeometry();
    rainGeometry.setAttribute('position',new T.BufferAttribute(this.rainPositions,3).setUsage(T.DynamicDrawUsage));
    this.rainMesh=new T.LineSegments(rainGeometry,new T.LineBasicMaterial({
      color:0xb7d5ef,transparent:true,opacity:.53,depthWrite:false,blending:T.AdditiveBlending
    }));
    this.rainMesh.frustumCulled=false;
    this.group.add(this.rainMesh);

    this.puffs=Array.from({length:260},()=>({life:0,p:new T.Vector3(),v:new T.Vector3(),size:0,alpha:0}));
    const puffGeometry=new T.BufferGeometry();
    const create=(name,m)=>puffGeometry.setAttribute(name,new T.BufferAttribute(new Float32Array(this.puffs.length*m),m).setUsage(T.DynamicDrawUsage));
    create('position',3);create('size',1);create('opacity',1);
    this.puffMesh=new T.Points(puffGeometry,new T.ShaderMaterial({
      uniforms:{pixelRatio:{value:1},color:{value:new T.Color(0xd4d9d7)}},
      depthWrite:false,transparent:true,
      vertexShader:`
        attribute float size;
        attribute float opacity;
        varying float alpha;
        uniform float pixelRatio;
        void main(){
          vec4 p=modelViewMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*p;
          gl_PointSize=clamp(size*pixelRatio*460./max(.15,-p.z),1.,84.);
          alpha=opacity;
        }
      `,
      fragmentShader:`
        uniform vec3 color;
        varying float alpha;
        void main(){
          float d=length(gl_PointCoord-.5)*2.;
          gl_FragColor=vec4(color,alpha*(1.-smoothstep(.03,.96,d)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    }));
    this.puffMesh.frustumCulled=false;
    this.group.add(this.puffMesh);
    this.markLimit=3600;
    const marks=new T.BufferGeometry();
    this.markPositions=new T.Float32BufferAttribute(new Float32Array(this.markLimit*18),3).setUsage(T.DynamicDrawUsage);
    marks.setAttribute('position',this.markPositions);
    marks.setDrawRange(0,0);
    this.marks=new T.Mesh(marks,new T.MeshBasicMaterial({
      color:0x1c1a18,transparent:true,opacity:.64,depthWrite:false,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2
    }));
    this.marks.frustumCulled=false;
    this.group.add(this.marks);
    this.reset();
  }
  reset(){
    this.mark=0;this.markCount=0;this.markClock=0;this.puffIndex=0;this.puffClock=0;
    this.prev=[null,null,null,null];
    this.marks.geometry.setDrawRange(0,0);
    this.puffs.forEach(p=>{p.life=0;});
  }
  makeDrop(){
    const rand=this.random;
    return [(rand()-.5)*37,rand()*19-3,rand()*40-9,13+rand()*13];
  }
  stain(a,b) {
    const diff=b.clone().sub(a);
    const length=diff.lengthSq();
    if(length>.0001&&length<20){
      const normal=new T.Vector3(diff.z,0,-diff.x).normalize().multiplyScalar(.105);
      const c=a.clone().sub(normal),d=a.clone().add(normal),e=b.clone().sub(normal),f=b.clone().add(normal);
      [c,d,e,d,f,e].forEach((v,j)=>this.markPositions.setXYZ(this.mark*6+j,v.x,v.y,v.z));
      this.mark=(this.mark+1)%this.markLimit;
      this.markCount=Math.min(this.markCount+1,this.markLimit);
      this.marks.geometry.setDrawRange(0,this.markCount*6);
      this.markPositions.needsUpdate=true;
    }
  }
  emit(position,wet,drive,speed){
    const p=this.puffs[this.puffIndex];
    this.puffIndex=(this.puffIndex+1)%this.puffs.length;
    const rand=this.random;
    p.p.copy(position);
    p.p.y+=.12+rand()*.11;
    const drift=wet?Math.min(9, speed*.14):.55;
    p.v.set(-Math.sin(drive.heading)*drift+(rand()-.5)*2,wet?.9+rand()*2:.46+rand()*.54,-Math.cos(drive.heading)*drift+(rand()-.5)*2);
    p.life=wet?.40+rand()*.23:.73+rand()*.40;
    p.alpha=wet?.22+rand()*.28:.24+rand()*.31;
    p.size=wet?.34+rand()*.43:.58+rand()*.43;
  }
  step(dt,drive,car,wet){
    this.markClock+=dt;
    this.puffClock+=dt;
    const speed=Math.hypot(drive.u,drive.v);
    const rearSmoke=(drive.rearSlip>.156||drive.rearLocked)&&speed>7&&!drive.off;
    const frontSmoke=drive.frontLocked&&speed>7&&!drive.off;
    const addMark=this.markClock>.032;
    const addPuff=this.puffClock>(wet?.022:.045);
    if(addMark)this.markClock=0;
    if(addPuff)this.puffClock=0;
    if(!rearSmoke||wet){this.prev[0]=null;this.prev[1]=null;}
    if(!frontSmoke||wet){this.prev[2]=null;this.prev[3]=null;}
    const x=Math.sin(drive.heading),z=Math.cos(drive.heading);
    const halfTrack=(car?.width??1.8)*.42;
    const axles=[[false,rearSmoke,0],[true,frontSmoke,2]];
    for(const [front,smoke,base] of axles){
      const spray=!front&&wet&&speed>4;
      if(!((addMark&&smoke&&!wet)||(addPuff&&(smoke||spray))))continue;
      const axleWheels=car?.wheels.filter(w=>w.front===front)??[];
      const fallbackZ=(car?.length??4.2)*(front?.33:-.325);
      for(let i=0;i<2;i++){
        const wheel=axleWheels[i];
        const side=wheel?.knuckle.position.x??(i?-halfTrack:halfTrack),long=wheel?.knuckle.position.z??fallbackZ;
        const px=drive.x+z*side+x*long,pz=drive.z-x*side+z*long;
        const sample=drive.track.project(px,pz,drive.contact.i,5);
        if(sample.d>drive.track.h+.4){this.prev[base+i]=null;continue;}
        const p=new T.Vector3(px,sample.y+.031,pz);
        if(addMark&&smoke&&!wet){
          if(this.prev[base+i])this.stain(this.prev[base+i],p);
          this.prev[base+i]=p;
        }
        if(addPuff&&(smoke||spray))this.emit(p,wet,drive,speed);
      }
    }
    const attr=this.puffMesh.geometry.attributes;
    for(let i=0;i<this.puffs.length;i++){
      const p=this.puffs[i];
      p.life-=dt;
      if(p.life<=0){attr.opacity.setX(i,0);continue;}
      p.p.addScaledVector(p.v,dt);
      p.size+=dt*(wet?1:2.2);
      attr.position.setXYZ(i,p.p.x,p.p.y,p.p.z);
      attr.size.setX(i,p.size);
      attr.opacity.setX(i,p.alpha*Math.min(1,p.life*2.2));
    }
    for(const a of Object.values(attr))a.needsUpdate=true;
  }
  frame(camera,dt,wet,pixelRatio){
    this.puffMesh.material.uniforms.pixelRatio.value=pixelRatio;
    this.rainMesh.visible=wet;
    if(!wet)return;
    const v=this.rainPositions;
    const x=camera.position.x,z=camera.position.z,y=camera.position.y;
    const direction=camera.getWorldDirection(new T.Vector3());
    const magnitude=Math.hypot(direction.x,direction.z)||1;
    const sin=direction.x/magnitude,cos=direction.z/magnitude;
    for(let i=0;i<this.drops.length;i++){
      let d=this.drops[i];
      d[1]-=d[3]*dt;
      d[0]-=dt*2;
      if(d[1]<-4){
        d=this.makeDrop();d[1]=15;this.drops[i]=d;
      }
      const k=i*6, px=x+d[0]*cos+d[2]*sin,pz=z-d[0]*sin+d[2]*cos,py=y+d[1];
      v[k]=px;v[k+1]=py;v[k+2]=pz;
      v[k+3]=px+.12;v[k+4]=py+.84;v[k+5]=pz+.07;
    }
    this.rainMesh.geometry.attributes.position.needsUpdate=true;
  }
}
