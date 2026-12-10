const defaults=[
  ['throttle','アクセル',7],['brake','ブレーキ',6],['handbrake','サイドブレーキ',0],
  ['camera','視点',3],['down','シフトダウン',4],['up','シフトアップ',5],
  ['restart','再スタート',8],['garage','ガレージ',9],['reverse','前進 / R',14]
];
const labels=['A / ✕','B / ○','X / □','Y / △','LB / L1','RB / R1','LT / L2','RT / R2',
  'View / Share','Menu / Options','左スティック押込','右スティック押込','十字 ↑','十字 ↓','十字 ←','十字 →'];
const neutral={steer:0,throttle:0,brake:0,handbrake:false};
const axis=value=>Math.abs(value)>.15?-Math.sign(value)*(Math.abs(value)-.15)/.85:0;
const trigger=value=>value>.035?(value-.035)/.965:0;
export function createGamepad(status,list,reset){
  const storage='wc-pad-bindings-v1';
  const initial=Object.fromEntries(defaults.map(([action,,button])=>[action,button]));
  let bindings={...initial},previous=new Set(),previousPad=null,caption='';
  try{
    const saved=JSON.parse(localStorage.getItem(storage));
    const values=Object.keys(initial).map(key=>saved?.[key]);
    if(values.every(i=>Number.isInteger(i)&&i>=0&&i<labels.length)&&new Set(values).size===values.length)bindings=saved;
  }catch{}
  function render(){
    list.replaceChildren();
    for(const [action,title] of defaults){
      const row=document.createElement('div'),label=document.createElement('label'),select=document.createElement('select');
      select.setAttribute('aria-label',title);
      labels.forEach((name,index)=>select.add(new Option(name,index)));
      select.value=bindings[action];
      select.onchange=()=>{
        const next=Number(select.value);
        const other=Object.keys(initial).find(key=>key!==action&&bindings[key]===next);
        if(other)bindings[other]=bindings[action];
        bindings[action]=next;
        changed();
      };
      label.textContent=title;label.append(select);row.append(label);list.append(row);
    }
  }
  function changed(){
    try{localStorage.setItem(storage,JSON.stringify(bindings));}catch{}
    render();previousPad=null;
  }
  reset.onclick=()=>{bindings={...initial};changed();};
  render();
  return {
    poll(focused){
      const pads=Array.from(navigator.getGamepads?.()??[]).filter(p=>p?.connected);
      const p=pads.find(p=>p.mapping==='standard'&&p.index===previousPad)??pads.find(p=>p.mapping==='standard');
      const message=p?'接続済み · '+p.id:pads.length?'標準配列で認識できません。':'未検出 · 接続後、ボタンを押してください。';
      if(message!==caption){caption=message;status.textContent=message;}
      if(!p||!focused){previousPad=null;previous.clear();return {input:neutral,actions:[]};}
      const button=action=>p.buttons[bindings[action]];
      const held=new Set(defaults.slice(3).map(([action])=>action).filter(action=>button(action)?.pressed));
      const actions=previousPad===p.index?[...held].filter(action=>!previous.has(action)):[];
      previousPad=p.index;previous=held;
      return {input:{steer:axis(p.axes[0]??0),throttle:trigger(button('throttle')?.value??0),
        brake:trigger(button('brake')?.value??0),handbrake:Boolean(button('handbrake')?.pressed)},actions};
    }
  };
}
