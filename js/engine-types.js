// Factory presets. The editable rev limit is independent of the preset.
export const engineTypes=[
  [3,'I3','直列3気筒',1.50,12000,.52,.42],
  [4,'I4','直列4気筒',2.00,13000,.54,.38],
  [6,'I6','直列6気筒',3.00,14000,.63,.35],
  ['flat4','F4','水平対向4気筒',2.00,13000,.59,.37],
  ['flat6','F6','水平対向6気筒',3.00,14000,.66,.35],
  ['r2','R2','2ローター',1.31,11000,.34,.52],
  ['r4','R4','4ローター',2.62,11500,.42,.48],
  ['v6','V6','V型6気筒',4.50,9000,.65,.36],
  [8,'V8','V型8気筒',6.00,9200,.69,.33],
  [10,'V10','V型10気筒',7.50,9600,.60,.41],
  [12,'V12','V型12気筒',9.00,9800,.67,.37],
  ['v16','V16','V型16気筒',12.00,9400,.71,.35],
  ['w16','W16','W型16気筒',14.40,7200,.77,.31],
  ['w24','W24','W型24気筒',21.60,7000,.80,.30],
];
export const engineType=value=>engineTypes.find(([id])=>id===value);

export function stockEngine(car){
  return car.cylinders??({compact:3,gt:6,hybrid:'v6',v8:8}[car.powertrain]??4);
}

export function engineBuild(car,tune){
  const stock=engineType(stockEngine(car))??engineType(4);
  const selected=engineType(tune.cylinders)??stock;
  const count=type=>Number(type[1].match(/\d+/)[0]);
  const volume=car.displacement??(car.powertrain==='compact'?.66:stock[3]);
  const litres=tune.displacement??(selected===stock?volume:selected[3]);
  const originalIntake=['turbo','secret-yaris','gt'].includes(car.powertrain)?'turbo':'na';
  const intake=tune.intake??originalIntake;
  const multiplier={na:1,turbo:1.48,supercharger:1.32};
  const hardware={na:0,turbo:24,supercharger:33};
  const mass=(type,l,mode)=>58+19*l+5.4*count(type)+hardware[mode];
  const originalMass=mass(stock,volume,originalIntake),engineMass=mass(selected,litres,intake);
  return {litres,intake,engineMass,massDelta:engineMass-originalMass,
    torqueFactor:(litres/volume)**.82*(count(selected)/count(stock))**.12*multiplier[intake]/multiplier[originalIntake]};
}
