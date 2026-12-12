import {engineTorque} from '../js/powertrain.js';
export function drawDyno(canvas,car,profile){
  const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  const samples=Array.from({length:90},(_,i)=>{
    const rpm=profile.idle+(profile.redline-profile.idle)*i/89,torque=engineTorque(car,profile,rpm);
    return [rpm,torque,torque*rpm/7023.5];
  });
  const maxima=[Math.max(...samples.map(s=>s[1])),Math.max(...samples.map(s=>s[2]))];
  ctx.clearRect(0,0,w,h);
  ctx.font='14px monospace';ctx.textBaseline='middle';
  const left=23,right=w-22,top=29,bottom=h-27;
  ctx.strokeStyle='#31434e';
  for(let i=0;i<=4;i++){
    const y=top+(bottom-top)*i/4;ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke();
  }
  for(let i=0;i<=5;i++){
    const x=left+(right-left)*i/5;ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,bottom);ctx.stroke();
  }
  for(const [series,color,unit] of [[1,'#f1b07a','Nm'],[2,'#dcf777','PS']]){
    const max=maxima[series-1];
    let peakIndex=0;
    ctx.beginPath();
    samples.forEach((s,i)=>{
      if(s[series]>=samples[peakIndex][series])peakIndex=i;
      const x=left+(right-left)*i/(samples.length-1),y=bottom-(bottom-top)*s[series]/max;
      if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);
    });
    ctx.lineWidth=3;ctx.strokeStyle=color;ctx.stroke();
    const px=left+(right-left)*peakIndex/(samples.length-1);
    const py=bottom-(bottom-top)*samples[peakIndex][series]/max;
    ctx.fillStyle=color;
    ctx.beginPath();ctx.arc(px,py,4,0,Math.PI*2);ctx.fill();
    const peakRpm=Math.round(samples[peakIndex][0]/50)*50;
    ctx.fillText(Math.round(max)+' '+unit+' @ '+peakRpm,series===1?left:w/2-20,13);
  }
  ctx.fillStyle='#c2d0d7';ctx.fillText(profile.idle+' rpm',left,h-11);
  ctx.textAlign='right';ctx.fillText(profile.redline+' rpm',right,h-11);ctx.textAlign='left';
}
