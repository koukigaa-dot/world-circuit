const trackLimitGrace = .25;
import { driveForce } from './powertrain.js';
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
const approach = (x, target, rate, dt) => target + (x - target) * Math.exp(-rate * dt);
const radians = Math.PI / 180;
const g = 9.81;
const friction = {
  raceSoft: [1.43, .76, .77, .62],
  rain: [.99, 1.09, .84, .71],
  street: [1.09, .90, .80, .73],
  sport: [1.22, .93, .82, .70],
  race: [1.36, .83, .78, .64],
};
const assists = { off: 0, sport: .45, normal: 1 };

export function brakeAtAxle(demand, limit, slip, speed, absOn) {
  const cornering = clamp(Math.abs(slip) * 4, 0, 1);
  const lockThreshold = limit * (.94 - .28 * cornering);
  const locked = !absOn && speed > 2 && demand > lockThreshold;
  // Leave more of the tyre's grip available for steering while braking.
  const absThreshold = limit * (.90 - .39 * cornering);
  return {
    force: absOn ? Math.min(demand, absThreshold) : locked ? Math.min(demand, limit) * .77 : demand,
    locked, active: absOn && speed > 2 && demand > absThreshold
  };
}

export class DrivingState {
  constructor(track) {
    this.track = track;
    this.reset();
  }
  reset() {
    const track = this.track, gap = track.config?.startGap, i = track.config.straight ? 4 : track.n - (gap ? 1 : 8), p = track.points[i];
    this.x = p.x; this.z = p.z; this.y = p.y; this.heading = p.heading;
    this.u = 0; this.v = 0; this.yawRate = 0; this.steer = 0; this.acceleration = 0; this.lateralG = 0;
    if (gap) {
      const start = track.points[0], length = Math.hypot(start.x - p.x, start.z - p.z);
      const f = clamp(1 - gap / length, 0, 1);
      this.x += (start.x - p.x) * f; this.z += (start.z - p.z) * f; this.y += (start.y - p.y) * f;
      this.heading = start.heading;
    }
    this.contact = track.project(this.x, this.z, i);
    this.roll = 0; this.rollRate = 0; this.dive = 0; this.diveRate = 0; this.endOfStraight = false; this.off = false; this.slip = 0; this.rearSlip = 0;
    this.gear = 1; this.reverse = false; this.frontTemp = null; this.rearTemp = null; this.rpm = 0; this.revCut = false; this.speedLimitActive = false; this.shiftTime = 0; this.tcs = false; this.abs = false; this.esc = false; this.launch = false; this.launchBlend = 0; this.frontLocked = false; this.rearLocked = false;
    this.lap = 1; this.elapsed = 0; this.best = Infinity; this.progress = 0; this.timing = false; this.lapInvalid = false; this.trackLimitTime = 0;
  }
  step(dt, input, car, setup, wet) {
    const { throttle, brake, steer, handbrake } = input;
    const { track } = this, old = this.contact, u = this.u, v = this.v;
    const speed = Math.hypot(u, v), length = car.length * .66;
    const isFront = car.drive === 'FF', isAll = car.drive === 'AWD';
    const frontShare = car.frontWeight ?? (isFront ? .62 : isAll ? .55 : .52);
    const a = length * (1 - frontShare), b = length * frontShare;
    const cg = (car.cgHeight ?? .53) + setup.ride / 1000;
    const mass = car.kg, top = car.speedLimiter === false ? Infinity : car.top / 3.6;
    const assist = assists[setup.assist] ?? 1;
    const help = handbrake ? 0 : assist;
    const spinGuard = handbrake ? 0 : car.spinGuard ?? 0;
    const maxSteer = (car.maxSteer ?? 34) * Math.PI / 180;
    const steeringLimit = spinGuard > 0 ? Math.atan(length * (22 + 8 * spinGuard) / Math.max(90, speed ** 2)) : maxSteer;
    const steerAngle = steer * Math.min(steeringLimit, maxSteer / (1 + speed * (.048 + .016 * help)));
    this.steer = approach(this.steer, steerAngle, steer ? 9 : 12, dt);
    const delta = this.steer, cos = Math.cos(delta), sin = Math.sin(delta);
    const [dryGrip, rainGrip, shoulderGrip, gravelGrip] = friction[setup.tires] ?? friction.sport;
    const shoulder = clamp((old.d - track.h + .24) / 1.18, 0, 1);
    const gravel = clamp((old.d - track.h - 1.25) / 1.7, 0, 1);
    const asphaltGrip = dryGrip + (rainGrip - dryGrip) * Number(wet);
    const grip = ((asphaltGrip + (shoulderGrip * (1 - .11 * Number(wet)) - asphaltGrip) * shoulder) * (1 - gravel) + gravelGrip * gravel) * (car.tireGrip ?? 1);
    const area = car.width * car.roof * .82;
    const pressure = .5 * 1.225 * speed ** 2;
    const wing = setup.wing ? .29 : 0;
    const aeroLoad = pressure * area * ((car.downforce ?? 0) + wing);
    const dragForce = pressure * area * ((car.cd ?? .33) + (setup.wing ? .038 : 0) + .14 * Math.abs(v) / Math.max(1, speed));
    const ambient = 29 - 10 * Number(wet);
    this.frontTemp ??= ambient; this.rearTemp ??= ambient;
    const heatTarget = { street: 63, sport: 77, race: 91, raceSoft: 94, rain: 57 }[setup.tires] ?? 77;
    const thermal = temp => 1.055 - .10 * clamp((heatTarget - temp) / 66, 0, 1) - .22 * clamp((temp - heatTarget - 7) / 43, 0, 1);
    const springFront = car.springFront ?? 1, springRear = car.springRear ?? 1;
    const damperFront = car.damperFront ?? 1, damperRear = car.damperRear ?? 1;
    const springBias = springFront / (springFront + springRear);
    const damperBias = damperFront / (damperFront + damperRear);
    const rollBias = springBias + (damperBias - springBias) * clamp(Math.abs(this.rollRate) * 5, 0, 1) * .85;
    const lateralLoad = clamp(Math.abs(this.yawRate * u) * cg / (g * car.width), 0, .27);
    const staticFront = mass * g * clamp(frontShare - this.acceleration * (this.acceleration < 0 ? .65 : 1) * cg / (length * g), .29, .70);
    const aeroFront = car.aeroFront ?? (setup.wing ? .27 : .45);
    const frontLoad = staticFront + aeroLoad * aeroFront;
    const rearLoad = mass * g - staticFront + aeroLoad * (1 - aeroFront);
    const camber = 1 - Math.abs(setup.camber) * .007;
    const frontLimit = frontLoad * grip * thermal(this.frontTemp) * camber * (1 - lateralLoad * (.43 + .36 * rollBias));
    const rearLimit = rearLoad * grip * thermal(this.rearTemp) * (car.rearGrip ?? 1) * camber * (1 - lateralLoad * (.55 + .38 * (1 - rollBias))) * (handbrake ? .50 : 1);
    const staging = !this.reverse && brake > 0 && speed < .55 && throttle > 0 && this.gear === 1;
    if (staging) { this.launch = !handbrake; this.launchBlend = 0; }
    else if (!throttle || brake || speed > 12 || this.gear !== 1) { this.launch = false; this.launchBlend = 0; }
    else if (this.launch) this.launchBlend += dt;
    const launching = this.launch && !staging;
    const power = driveForce(this, dt, car, throttle, staging, this.launch ? (.59 - .11 * Number(wet)) : 0);
    const stop = brake > 0;
    const pedal = stop ? brake * mass * g * 1.45 * (car.brakeForce ?? 1) : 0;
    const direction = Math.sign(u || 1);
    const reverse = this.reverse && !brake ? -throttle * mass * 2.8 * clamp((8 + u) / 2, 0, 1) : 0;
    const split = isFront ? 1 : isAll ? (car.frontSplit ?? .41) : 0;
    const frontSlip = Math.atan2(v + a * this.yawRate, Math.max(2.8, Math.abs(u))) - delta * Math.sign(u || 1);
    const rearSlip = Math.atan2(v - b * this.yawRate, Math.max(2.8, Math.abs(u)));
    const sideSlip = Math.abs(Math.atan2(v, Math.max(3, Math.abs(u))));
    const tractionHelp = handbrake || setup.tcs === false ? 0 : setup.tcs === true ? assist || 1 : help;
    const driveBoost = { street: 1.08, rain: 1.05, sport: 1.18, race: 1.32, raceSoft: 1.42 }[setup.tires] ?? 1.18;
    const frontDriveLimit = frontLimit * driveBoost;
    const rearDriveLimit = rearLimit * driveBoost;
    const reserve = (slip) => clamp((tractionHelp > 0 ? .97 : 1) - tractionHelp * (.02 + .44 * Math.tanh(Math.abs(slip) * 5) + .22 * Math.tanh(sideSlip * 5)), .32, 1);
    const launchGrip = slip => (.99 - .04 * Number(wet)) - .3 * Math.min(1, Math.abs(slip) * 3);
    const cornerReserve = 1 - clamp((Math.abs(delta) * 2 + sideSlip) * spinGuard, 0, .5);
    const frontCapacity = cornerReserve * frontDriveLimit * (launching ? launchGrip(frontSlip) : reserve(frontSlip));
    // Preserve some cornering force on the Supra's rear axle under full throttle.
    const rearCapacity = cornerReserve * rearDriveLimit * (launching ? launchGrip(rearSlip) : reserve(rearSlip)) * (car.rearGrip ? 1 - .13 * Math.tanh(sideSlip * 5 + Math.abs(delta) * 2) : 1);
    const frontRequest = power * split, rearRequest = power * (1 - split);
    const frontPower = Math.min(frontCapacity, frontRequest + (isAll ? .58 * Math.max(0, rearRequest - rearCapacity) : 0));
    const rearPower = Math.min(rearCapacity, rearRequest + (isAll ? .58 * Math.max(0, frontRequest - frontCapacity) : 0));
    this.tcs = (tractionHelp > 0 || launching) && power - frontPower - rearPower > 180;
    const brakeBalance = car.brakeBalance ?? clamp(frontShare + .14, .56, .76);
    const absOn = setup.abs !== false;
    const braking = (demand, limit, slip, rear = false) => {
      const lockThreshold = limit * (.94 - .28 * Math.min(1, Math.abs(slip) * 4));
      const absThreshold = rear
        ? limit * (.86 - .46 * Math.min(1, Math.max(Math.abs(slip), sideSlip) * 4))
        : limit * (.94 - .26 * Math.min(1, Math.abs(slip) * 4));
      const locked = !absOn && speed > 2 && demand > lockThreshold;
      return {
        force: absOn ? Math.min(demand, absThreshold) : locked ? Math.min(demand, limit) * .74 : demand,
        locked, active: absOn && speed > 2 && demand > absThreshold
      };
    };
    const frontBraking = braking(pedal * brakeBalance, frontLimit, frontSlip, false);
    const rearBraking = braking(pedal * (1 - brakeBalance), rearLimit, rearSlip, true);
    this.abs = frontBraking.active || rearBraking.active;
    this.frontLocked = frontBraking.locked; this.rearLocked = rearBraking.locked;
    const frontBrake = frontBraking.force, rearBrake = rearBraking.force;
    const frontLong = clamp(frontPower + reverse * split - frontBrake * direction, -frontLimit, frontDriveLimit);
    const rearLong = clamp(rearPower + reverse * (1 - split) - rearBrake * direction - (handbrake && u > 1 ? mass * 4.9 : 0), -rearLimit, rearDriveLimit);
    const frontLongRatio = clamp(frontLong / Math.max(1, frontLong > 0 ? frontDriveLimit : frontLimit), -1, 1);
    const rearLongRatio = clamp(rearLong / Math.max(1, rearLong > 0 ? rearDriveLimit : rearLimit), -1, 1);
    const frontRoom = (this.frontLocked ? .13 : 1) * frontLimit * Math.sqrt(Math.max(0, 1 - frontLongRatio ** 2));
    const rearRoom = (this.rearLocked ? .13 : 1) * rearLimit * Math.sqrt(Math.max(0, 1 - rearLongRatio ** 2));
    const frontPeak = 1 - (isFront ? .21 : .13) * clamp((Math.abs(frontSlip) - .14) / .58, 0, 1);
    const rearPeak = 1 - (isFront || car.rearGrip ? .12 : isAll ? .16 : .23) * clamp((Math.abs(rearSlip) - .15) / .48, 0, 1);
    const fyf = -frontRoom * Math.tanh(frontSlip * 8.5) * frontPeak;
    const fyr = -rearRoom * Math.tanh(rearSlip * 8) * rearPeak;
    const bankGravity = g * old.bank * Math.cos(this.heading - track.points[old.i].heading);
    const grade = g * Math.sin(old.pitch) * Math.cos(this.heading - track.points[old.i].heading);
    const rolling = mass * g * (.014 + .012 * shoulder + .019 * gravel);
    const drag = rolling * Math.tanh(u * .44) + dragForce * u / Math.max(1, speed);
    const forward = (frontLong * cos - fyf * sin + rearLong - drag) / mass - grade;
    const stability = help * clamp((speed - 4) / 8, 0, 1) * clamp((sideSlip - .045) / .16, 0, 1);
    this.esc = stability > .08;
    const toeFront = car.toeFront ?? 0, toeRear = car.toeRear ?? 0;
    const steerDamping = clamp(1 + toeRear * .23 + toeFront * .09, .46, 1.55);
    const heating = (temp, slip, load, locked, toe) => {
      const moving = clamp(speed / 4, 0, 1);
      const work = Math.abs(slip) * speed * .08 + Math.abs(load) * .00005 + (locked ? 1 : 0) + Math.abs(toe) * speed * .006;
      const generated = moving * Math.min(1.55, speed * .011 + work * .24);
      const cooling = .008 + clamp(speed / 75, 0, 1) * .009 + Number(wet) * .009;
      return clamp(temp + dt * (generated - (temp - ambient) * cooling), ambient, 138);
    };
    this.frontTemp = heating(this.frontTemp, frontSlip, frontLong, this.frontLocked, toeFront);
    this.rearTemp = heating(this.rearTemp, rearSlip, rearLong, this.rearLocked || handbrake, toeRear);
    const lateral = (fyf * cos + frontLong * sin + fyr) / mass - bankGravity - clamp(v * 1.65, -2.6, 2.6) * stability - clamp(v * spinGuard, -9, 9);
    this.lateralG = approach(this.lateralG, lateral / g, 9, dt);
    const held = stop && speed < .35;
    const effectiveForward = held ? 0 : forward;
    const frontLoaded = effectiveForward < -.5 || (Math.abs(effectiveForward) <= .5 && this.dive >= 0);
    const pitchSpring = frontLoaded ? springFront * .75 + springRear * .25 : springRear * .75 + springFront * .25;
    const pitchDamper = frontLoaded ? damperFront * .75 + damperRear * .25 : damperRear * .75 + damperFront * .25;
    this.acceleration = approach(this.acceleration, effectiveForward, 8 * (.65 + .35 * pitchDamper), dt);
    this.u = clamp(u + (forward + v * this.yawRate) * dt, -top, top);
    if (stop && (Math.abs(u) < .35 || u * this.u <= 0)) { this.u = 0; if (Math.abs(this.v) < .6) this.v = 0; }
    const lowSpeed = clamp((speed - 1.2) / 5, 0, 1);
    this.v = (v + (lateral - u * this.yawRate) * dt) * Math.exp(-dt * (1 - lowSpeed) * 11);
    const moment = a * (fyf * cos + frontLong * sin) - b * fyr;
    const alignedYaw = u * Math.tan(delta) / length;
    const yawTarget = clamp(alignedYaw, -grip * g / Math.max(6, speed), grip * g / Math.max(6, speed));
    const correction = clamp((yawTarget - this.yawRate) * 2.8, -2.1, 2.1) * stability
      + clamp((yawTarget - this.yawRate) * spinGuard * 2.3, -7, 7);
    const inertialYaw = this.yawRate + (moment * (car.yawResponse ?? 1) * (car.layout === 'mid' ? 1.10 : car.layout === 'rear' ? .94 : 1) / (mass * (length * .49) ** 2) - this.yawRate * (.49 * steerDamping + (!steer ? .19 : 0)) + correction) * dt;
    const parkingYaw = this.u * Math.tan(delta) / length;
    this.yawRate = clamp(approach(inertialYaw, parkingYaw, (1 - lowSpeed) * 13, dt), -2.9, 2.9);
    if (speed < .37 && !throttle && !brake && Math.abs(grade) < 1.2) { this.u = 0; this.v = 0; this.yawRate = 0; }
    if (staging || held) { this.u = 0; this.v = 0; this.yawRate = 0; }
    const pace = car.formationSpeed;
    if (pace) {
      const magnitude = Math.hypot(this.u, this.v);
      if (magnitude > pace) { this.u *= pace / magnitude; this.v *= pace / magnitude; }
    }
    this.heading = (this.heading + this.yawRate * dt) % (2 * Math.PI);
    const sx = Math.sin(this.heading), cx = Math.cos(this.heading);
    this.x += (sx * this.u + cx * this.v) * dt;
    this.z += (cx * this.u - sx * this.v) * dt;
    if (track.config.straight) {
      const end = track.points.at(-1).z;
      this.endOfStraight = this.z >= end - 1;
      if (this.endOfStraight) { this.z = end - 1; this.u = 0; this.v = 0; }
    }
    let contact = track.project(this.x, this.z, old.i);
    const outside = track.h + 4.45;
    if (contact.d > outside) {
      const nx = (this.x - contact.x) / contact.d, nz = (this.z - contact.z) / contact.d;
      this.x = contact.x + nx * outside; this.z = contact.z + nz * outside;
      let vx = sx * this.u + cx * this.v, vz = cx * this.u - sx * this.v;
      const impact = Math.max(0, vx * nx + vz * nz);
      const scrape = 1 - .25 * clamp(impact / 8, 0, 1);
      vx = (vx - 1.18 * impact * nx) * scrape; vz = (vz - 1.18 * impact * nz) * scrape;
      this.u = vx * sx + vz * cx; this.v = vx * cx - vz * sx;
      this.yawRate *= .6;
      contact = track.project(this.x, this.z, contact.i);
    }
    this.y = contact.y + .035;
    this.off = contact.d > track.h + .65;
    this.slip = Math.atan2(this.v, Math.max(2, Math.abs(this.u))) / radians;
    this.rearSlip = Math.max(Math.abs(rearSlip), handbrake && speed > 6 ? .27 : 0);
    const rollSpring = (springFront + springRear) * .5, rollDamper = (damperFront + damperRear) * .5;
    const rollTarget = clamp(lateral * (cg / car.width) * .017 / rollSpring, -.072, .072);
    const rollOmega = 9.5, rollZeta = .76;
    this.rollRate = (this.rollRate + rollOmega * rollOmega * rollSpring * (rollTarget - this.roll) * dt) / (1 + 2 * rollZeta * rollOmega * rollDamper * dt);
    const nextRoll = this.roll + this.rollRate * dt;
    this.roll = clamp(nextRoll, -.082, .082);
    if (this.roll !== nextRoll) this.rollRate = 0;
    const diveTarget = clamp(-effectiveForward * (cg / length) * .014 / pitchSpring, -.036, .044);
    const diveOmega = 10.5, diveZeta = .78;
    this.diveRate = (this.diveRate + diveOmega * diveOmega * pitchSpring * (diveTarget - this.dive) * dt) / (1 + 2 * diveZeta * diveOmega * pitchDamper * dt);
    const nextDive = this.dive + this.diveRate * dt;
    this.dive = clamp(nextDive, -.042, .052);
    if (this.dive !== nextDive) this.diveRate = 0;
    const n = track.n;
    let advance = contact.i - old.i;
    if (advance > n / 2) advance -= n;
    if (advance < -n / 2) advance += n;
    // Ranking tolerates the kerb and paved shoulder independently of surface grip.
    const excursion = contact.d - track.h;
    this.trackLimitTime = excursion > 1.4 ? this.trackLimitTime + dt : 0;
    const exceeded = excursion > 2.4 || this.trackLimitTime + 1e-9 >= trackLimitGrace;
    let finished = null;
    if (this.timing) {
      this.elapsed += dt;
      if (exceeded) this.lapInvalid = true;
    }
    if (advance > 0 && contact.i < old.i && old.i > n - 8 && contact.i < 8) {
      if (!this.timing) {
        this.timing = true; this.progress = 0; this.elapsed = 0; this.lapInvalid = exceeded;
      } else if (this.progress > n * .91) {
        finished = { seconds: this.elapsed, valid: !this.lapInvalid };
        if (finished.valid) this.best = Math.min(this.best, this.elapsed);
        this.lap++; this.elapsed = 0; this.progress = 0; this.lapInvalid = exceeded;
      }
    }
    if (this.timing) this.progress += advance;
    this.contact = contact;
    return finished;
  }
}
