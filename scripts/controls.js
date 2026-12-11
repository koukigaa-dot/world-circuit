export function rampPedal(value,held,dt,pressSeconds,releaseSeconds){
  const step=Math.max(0,dt)/(held?pressSeconds:releaseSeconds);
  return held?Math.min(1,value+step):Math.max(0,value-step);
}

const rows=[
  ['throttle','アクセル','KeyW','ArrowUp'],['brake','ブレーキ','KeyS','ArrowDown'],
  ['left','左ステア','KeyA','ArrowLeft'],['right','右ステア','KeyD','ArrowRight'],
  ['handbrake','サイドブレーキ','Space',null],['up','シフトアップ','KeyE',null],
  ['reverse','前進・後退切替','KeyX',null],['down','シフトダウン','KeyQ',null],['camera','視点切替','KeyC',null],
  ['restart','再スタート','KeyR',null],['garage','ガレージ','KeyG',null],['sound','ミュート','KeyM',null],
];
const storageKey='wc-keys-v1';
const valid=code=>typeof code==='string'&&/^(Key[A-Z]|Digit[0-9]|Arrow(Up|Down|Left|Right)|Space|Numpad[0-9]|(Shift|Control)(Left|Right)|Bracket(Left|Right)|Comma|Period|Slash|Semicolon|Minus|Equal)$/.test(code);
export function keyLabel(code){
  if(!code)return 'なし';
  const labels={Space:'Space',ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',BracketLeft:'[',BracketRight:']',Comma:',',Period:'.',Slash:'/',Semicolon:';',Minus:'-',Equal:'='};
  return labels[code]??code.replace(/^(Key|Digit)/,'').replace(/^Numpad/,'テンキー ');
}
const defaults=()=>Object.fromEntries(rows.map(([id,,main,alt])=>[id,[main,alt]]));
function load(){
  let saved;
  try{saved=JSON.parse(localStorage.getItem(storageKey));}catch{}
  const initial=defaults(),result={};
  const used=new Set();
  for(const [id] of rows){
    const pair=Array.isArray(saved?.[id])?saved[id]:initial[id];
    result[id]=[0,1].map(i=>{
      const code=pair[i];
      if(!valid(code)||used.has(code))return null;
      used.add(code);return code;
    });
  }
  return result;
}
export function configureControls(dialog,onChange){
  let bindings=load(),capture=null;
  const list=dialog.querySelector('#keyboardBindings'),status=dialog.querySelector('.keyStatus');
  function render(){
    list.replaceChildren();
    for(const [id,label] of rows){
      const row=document.createElement('div'),title=document.createElement('span');
      title.textContent=label;row.append(title);
      for(const [index,code] of bindings[id].entries()){
        const button=document.createElement('button');
        button.textContent=keyLabel(code);
        button.setAttribute('aria-label',label+' '+(index?'予備':'メイン')+' '+keyLabel(code));
        button.onclick=()=>{
          if(capture)capture.button.textContent=keyLabel(bindings[capture.id][capture.index]);
          capture={id,index,button};
          button.focus({preventScroll:true});
          status.textContent=label+'のキーを押してください。Deleteで解除、Escでキャンセル。';
          button.textContent='入力待ち';
        };
        row.append(button);
      }
      list.append(row);
    }
  }
  function changed(){
    try{localStorage.setItem(storageKey,JSON.stringify(bindings));}catch{}
    render();onChange();
  }
  dialog.addEventListener('keydown',e=>{
    if(!capture)return;
    e.preventDefault();e.stopPropagation();
    if(e.repeat)return;
    const {id,index}=capture;
    if(e.code==='Escape'){capture=null;status.textContent='変更をキャンセルしました。';render();return;}
    const code=e.code==='Delete'||e.code==='Backspace'?null:e.code;
    if(code&&!valid(code)){status.textContent='英数字・矢印・Spaceなどのキーを選んでください。';return;}
    const conflict=code&&rows.find(([name])=>bindings[name].some((value,slot)=>value===code&&(name!==id||slot!==index)));
    if(conflict){
      const [other]=conflict;
      const slot=bindings[other].indexOf(code);
      bindings[other][slot]=bindings[id][index];
    }
    bindings[id][index]=code;capture=null;
    status.textContent=conflict?'「'+conflict[1]+'」の割り当てと入れ替えました。':'設定を保存しました。';
    changed();
  });
  dialog.querySelector('.keysReset').onclick=()=>{capture=null;bindings=defaults();status.textContent='初期配置に戻しました。';changed();};
  dialog.querySelector('.keysClose').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{capture=null;onChange();});
  return {
    open(){capture=null;status.textContent='キーを変更するには、操作名の右のボタンを押してください。';render();dialog.showModal();},
    action(code){return rows.find(([id])=>bindings[id].includes(code))?.[0];},
    labels(id){return bindings[id].filter(Boolean).map(keyLabel).join(' / ')||'なし';},
    primary(id){return keyLabel(bindings[id].find(Boolean));}
  };
}
