// Converted from the supplied FBX files. Specifications are game presets.
const supplied=[
  {file:'rz34',name:'フェアレディZ RZ34風',hp:405,torque:475,kg:1590,top:270,drive:'FR',length:4.38,width:1.85,roof:1.31,color:'#bf921b'},
  {file:'gtr',name:'GT-R風',hp:570,torque:637,kg:1760,top:305,drive:'AWD',length:4.71,width:1.90,roof:1.37,color:'#8a3034'},
  {file:'gr-sports',name:'GRスポーツ',hp:387,torque:500,kg:1520,top:265,drive:'FR',length:4.38,width:1.85,roof:1.29,color:'#aa3026'},
  {file:'anime',name:'アニメカスタム・スポーツ',hp:320,torque:440,kg:1480,top:255,drive:'AWD',length:4.42,width:1.78,roof:1.42,color:'#1d56bd',powertrain:'turbo',cylinders:4},
  {file:'black-sedan',name:'ブラックセダン',hp:340,torque:465,kg:1690,top:250,drive:'FR',length:4.74,width:1.82,roof:1.43,color:'#252832',shape:'sedan'},
  {file:'pro-box',name:'プロボックス風（FBXモデル）',hp:109,torque:136,kg:1090,top:165,drive:'FF',length:4.25,width:1.69,roof:1.52,color:'#dedfe2',shape:'wagon',powertrain:'utility',cylinders:4},
  {file:'moko',name:'モコ風（FBXモデル）',hp:54,torque:63,kg:850,top:140,drive:'FF',length:3.39,width:1.48,roof:1.62,color:'#e6a5ab',shape:'wagon',powertrain:'compact',cylinders:3},
  {file:'silver',name:'シルバーコンパクト',hp:145,torque:182,kg:1220,top:187,drive:'FF',length:4.12,width:1.72,roof:1.52,color:'#b4b9c4',shape:'wagon',powertrain:'utility',cylinders:4},
  {file:'rocket',name:'ロケットカスタム',hp:530,torque:625,kg:1360,top:285,drive:'AWD',length:4.59,width:1.85,roof:1.32,color:'#263143',powertrain:'v8',cylinders:8},
  {file:'mol',name:'モルカー風',hp:96,torque:112,kg:880,top:145,drive:'FF',length:3.18,width:1.70,roof:1.65,color:'#b58655',shape:'wagon',powertrain:'compact',cylinders:3,integratedWheels:true},
  {file:'toyota-race',name:'トヨタ風 レースプロトタイプ',hp:670,torque:690,kg:1020,top:330,drive:'MR',length:4.94,width:1.98,roof:1.08,color:'#c33b33',powertrain:'v8',cylinders:8,cd:.37,downforce:.86,integratedWheels:true},
  {file:'roba',name:'ロバ',hp:13,torque:21,kg:280,top:46,drive:'FR',length:2.38,width:.88,roof:1.76,
    color:'#896747',powertrain:'compact',cylinders:3,yaw:90,integratedWheels:true,camera:[0,1.88,.55],animal:true},
];
export const CUSTOM_VEHICLES=supplied.map(({file,...data})=>({
  id:'glb-'+file,shape:'coupe',powertrain:'gt',cylinders:6,cd:.33,downforce:.14,wing:false,
  url:'./models/'+file+'.glb',yaw:0,paintMaterials:['BodyPaint'],...data,
  wheelMode:data.integratedWheels?'auto':'manual',
  manualBodyLift:data.integratedWheels?0:.10
}));

// Original supplied meshes and textures, with game-specific specifications.
export const FIXED_ASSET_VEHICLES=[
  {id:'amg-gt-black-series',name:'Mercedes-AMG GT Black Series',length:4.60,width:2.02,roof:1.28,
    wheelFit:{radius:.34,front:.30,rear:.30,track:.77,lift:.16},kg:1615,torque:800,top:325,color:'#252832',cd:.37,downforce:.57},
  {id:'vantage-safety-car',name:'Aston Martin Vantage Safety Car',unlock:'safe',
    length:4.49,width:1.94,roof:1.31,wheelFit:{radius:.34,front:.30,rear:.30,track:.77,lift:.16},kg:1570,torque:685,top:310,color:'#25635c',cd:.34,downforce:.23},
].map(car=>({
  shape:'coupe',drive:'FR',powertrain:'v8',cylinders:8,wing:false,
  lockedAppearance:true,wheelMode:'manual',
  url:'./models/'+car.id+'.gltf',...car
}));

export const SIREN_VEHICLES=[
  {id:'police-21',name:'21パトカー',length:4.89,width:1.83,roof:1.60,kg:1720,torque:355,top:240,drive:'FR',shape:'sedan',
    color:'#eef0ef',siren:'police-siren03'},
  {id:'ambulance-overseas',name:'海外の救急車',length:5.42,width:2.10,roof:2.75,kg:2950,torque:390,top:160,drive:'FR',shape:'wagon',
    color:'#f3f0ea',siren:'police-siren01'},
  {id:'ambulance-jp',name:'日本の救急車',length:5.29,width:1.93,roof:2.66,kg:2700,torque:350,top:165,drive:'FR',shape:'wagon',
    color:'#f6f3ec',siren:'ambulance-siren03'},
  {id:'mcdelivery',name:'日本の救急車（McDelivery仕様）',length:3.39,width:1.48,roof:1.66,kg:865,torque:92,top:155,drive:'FF',shape:'hatch',
    color:'#bb2623',siren:'warning-alarm02',powertrain:'compact',cylinders:3},
].map(car=>({
  powertrain:'utility',cylinders:4,cd:car.shape==='wagon'?.42:.32,downforce:.08,wing:false,
  lockedAppearance:true,fixedDimensions:true,integratedWheels:true,wheelMode:'auto',
  ...car,url:'./models/'+car.id+'.glb',siren:'./sounds/'+car.siren+'.mp3',
}));
