import {rpmRange} from './powertrain.js';

export function makeGauges(canvas){
  const ctx=canvas.getContext('2d');
  const start=Math.PI*.79,end=Math.PI*2.21;
  function arc(x,y,r,a,b,color,width){
    ctx.beginPath();ctx.arc(x,y,r,a,b);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  }
  function gauge(x,value,max,step,title,valueText,red=Infinity){
    const y=73,r=47,angle=v=>start+(end-start)*v/max;
    arc(x,y,r,start,end,'#526370',3);
    if(red<max)arc(x,y,r,angle(red),end,'#f35159',5);
    ctx.textAlign='center';ctx.textBaseline='middle';
    for(let n=0;n<=max;n+=step){
      const a=angle(n),c=Math.cos(a),s=Math.sin(a);
      ctx.beginPath();ctx.moveTo(x+c*39,y+s*39);ctx.lineTo(x+c*45,y+s*45);
      ctx.lineWidth=1.5;ctx.strokeStyle=n>=red?'#ff6b70':'#c4d0d9';ctx.stroke();
      ctx.font='9px monospace';ctx.fillStyle=ctx.strokeStyle;
      ctx.fillText(title==='RPM'?n/1000:n,x+c*32,y+s*32);
    }
    const needle=angle(Math.min(max,Math.max(0,value)));
    ctx.beginPath();ctx.moveTo(x+Math.cos(needle)*14,y+Math.sin(needle)*14);
    ctx.lineTo(x+Math.cos(needle)*44,y+Math.sin(needle)*44);
    ctx.strokeStyle=value>=red?'#ff535a':'#deff8d';ctx.lineWidth=2.5;ctx.stroke();
    ctx.font='bold 15px monospace';ctx.fillStyle='#fff';ctx.fillText(valueText,x,99);
    ctx.font='9px monospace';ctx.fillStyle='#b6c5cf';ctx.fillText(title,x,115);
  }
  function gMeter(longitudinal,lateral){
    const x=160,y=73,r=31;
    const magnitude=Math.hypot(longitudinal,lateral);
    const scale=r/Math.max(2,magnitude);
    for(const radius of [r/3,2*r/3,r])arc(x,y,radius,0,2*Math.PI,'#b6d0e17d',.7);
    ctx.beginPath();
    ctx.moveTo(x-r,y);ctx.lineTo(x+r,y);
    ctx.moveTo(x,y-r);ctx.lineTo(x,y+r);
    ctx.strokeStyle='#b6d0e18f';ctx.lineWidth=.7;ctx.stroke();
    ctx.save();
    ctx.shadowColor='#ff596b';ctx.shadowBlur=6;
    ctx.fillStyle='#ff596b';ctx.beginPath();
    ctx.arc(x+lateral*scale,y+longitudinal*scale,3.2,0,2*Math.PI);ctx.fill();
    ctx.restore();
    ctx.font='bold 8px monospace';ctx.fillStyle='#eaf1f7';ctx.fillText('G-METER',x,34);
    ctx.fillText(magnitude.toFixed(2)+' G',x,116);
  }
  return (car,speed,rpm,gear,longitudinal,lateral)=>{
    const {redline,limit}=rpmRange(car);
    ctx.setTransform(2,0,0,2,0,0);
    ctx.clearRect(0,0,320,132);
    const speedMax=Math.ceil(Math.max(car.top,car.speedLimiter===false?speed+12:0)/20)*20;
    gauge(57,speed,speedMax,speedMax>=220?40:20,'KM/H',Math.round(speed));
    gauge(263,rpm,Math.ceil(limit/1000)*1000,limit>11000?2000:1000,'RPM',Math.round(rpm),redline);
    ctx.font='bold 17px monospace';ctx.fillStyle='#deff8d';ctx.fillText(gear,160,15);
    if(longitudinal!=null)gMeter(longitudinal,lateral);
  };
}
