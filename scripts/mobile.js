export function setupTouch(panel){
  const held=new Map();
  const clear=()=>held.clear();
  for(const button of panel.querySelectorAll('[data-input]')){
    button.addEventListener('pointerdown',e=>{
      e.preventDefault();button.setPointerCapture(e.pointerId);
      held.set(e.pointerId,button.dataset.input);
    });
    for(const event of ['pointerup','pointercancel','lostpointercapture']){
      button.addEventListener(event,e=>held.delete(e.pointerId));
    }
  }
  addEventListener('blur',clear);
  document.addEventListener('visibilitychange',clear);
  let gyro=false,zero=null,value=0;
  const disableGyro=()=>{gyro=false;zero=null;value=0;};
  screen.orientation?.addEventListener('change',()=>{zero=null;value=0;});
  addEventListener('deviceorientation',e=>{
    if(!gyro||e.gamma==null)return;
    const rotation=screen.orientation?.angle??window.orientation??0;
    const landscape=rotation===90||rotation===-90||rotation===270;
    const axis=landscape?(e.beta==null?null:e.beta*(rotation===90?1:-1)):e.gamma;
    if(axis==null)return;
    zero??=axis;
    value=Math.max(-1,Math.min(1,-(axis-zero)/28));
  });
  return {
    clear,disableGyro,pressed:action=>[...held.values()].includes(action),
    steer:()=>gyro?value:0,
    async toggleGyro(){
      if(gyro){disableGyro();return false;}
      if(!window.DeviceOrientationEvent)throw new Error('この端末では傾きセンサーを利用できません。');
      if(typeof DeviceOrientationEvent.requestPermission==='function'&&await DeviceOrientationEvent.requestPermission()!=='granted'){
        throw new Error('傾きセンサーへのアクセスが許可されていません。');
      }
      gyro=true;return true;
    },
  };
}
