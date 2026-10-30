export const SEG = 200;
export const RUMBLE = 3;
export const ROAD_W = 2000;
export const LANES = 3;
export const TOP_MPH = 80;
export const MAX_SPEED = SEG * 32;
export const ACCEL = MAX_SPEED / 12;
export const BRAKE = -MAX_SPEED;
export const DECEL = -MAX_SPEED / 15;
export const OFFROAD_DECEL = -MAX_SPEED / 1.5;
export const OFFROAD_LIMIT = MAX_SPEED / 4;
export const CENTRIFUGAL = 0.135;
export const MAX_HEALTH = 100;
export const CRASH_TIME = 0.5;
export const INVULN_TIME = 1.8;
export const ATTACK_TIME = 0.38;
export const ATTACK_HIT_AT = 0.15;
export const ATTACK_COOLDOWN = 0.55;
export const RIDER_HALF_W = 0.06;
export const RIDER_LEN = SEG * 0.6;
export const MAX_PLAYERS = 12;
export const MAX_BOTS = 8;
export const COUNTDOWN = 4;
export const MAX_STAMINA = 100;
export const STRIKE_COST = MAX_STAMINA / 5;
export const HOP_COST = MAX_STAMINA / 3;
export const JUMP_COST = MAX_STAMINA / 2;
export const STAMINA_REGEN = MAX_STAMINA / 5 / 2;
export const STAMINA_DELAY = 1;
export const EXHAUSTED_MULT = 3;
export const GRAVITY = 7600;
export const HOP_HEIGHT = 520;
export const JUMP_HEIGHT = 950;
export const JUMP_HOLD = 0.15;
export const HEALTH_REGEN_DELAY = 5;
export const HEALTH_REGEN = 4;
export const TUCK_DRAIN = MAX_STAMINA / 10 / 0.5;
export const TUCK_BOOST = 1.2;
export const TUCK_ACCEL = MAX_SPEED * 0.06;
export const TAP_MAX_S = 0.2;
const AIR_STEER = 0.4;
const EXHAUSTED_STEER = 0.35;
const AIRBORNE = 200;

export const WEAPONS = {
  none: { reach: 0.3, dmg: 9, knock: 0.75, stun: 0.7, label: 'Fists' },
  club: { reach: 0.38, dmg: 15, knock: 1.35, stun: 1.1, label: 'Club' },
  crowbar: { reach: 0.42, dmg: 18, knock: 1.65, stun: 1.3, label: 'Crowbar' },
  chain: { reach: 0.5, dmg: 21, knock: 1.95, stun: 1.5, label: 'Chain' },
  hammer: { reach: 0.3, dmg: 30, knock: 2.2, stun: 1.7, label: 'Hammer' },
  baton: { reach: 0.4, dmg: 12, knock: 1.4, stun: 1.1, label: 'Baton' },
  bullet: { reach: 0, dmg: 20, knock: 0.35, stun: 0.25, label: 'Minigun' },
};
export const WEAPON_TYPES = ['club', 'crowbar', 'chain', 'hammer'];
export const WEAPON_DURABILITY = 5;
export const OIL = { life: 20, len: SEG * 0.9, half: 0.16, stun: 1.6, kick: 1.1, slow: 0.7, behind: SEG * 1.2 };
export const MISSILE = { closing: SEG * 14, cruise: SEG * 70, near: SEG * 30, life: 25, dmg: 30, dodgeAlt: 150, alt: 170, turn: 1.6, lead: SEG * 0.5 };
export const PICKUP_TABLE = [['club', 0.24], ['crowbar', 0.42], ['chain', 0.52], ['hammer', 0.6], ['oil', 0.67], ['missile', 0.79], ['shield', 0.9], ['minigun', 1.01]];
export const ITEMS = ['oil', 'missile', 'shield', 'minigun'];
export const SHIELD = { time: 3 };
export const BOX_ROW = { every: 450, count: 5, respawn: 6 };
export const randomItem = () => ITEMS[Math.floor(Math.random() * ITEMS.length)];
export const TILE = { segs: 3, launchHeight: JUMP_HEIGHT * 2, firstAt: 60, gapMin: 90, gapMax: 170, launchChance: 0.4, fullRoadChance: 0.25 };
export const JET = { time: 1, boost: 2, accel: MAX_SPEED * 1.2 };
export const GUN = { rate: 0.22, speed: SEG * 70, range: SEG * 45, half: 0.07, dmg: 20 };
export const REVENGE = { hits: 3, mult: 2 };
export const PED = { span: 1.3, hitHalf: 0.09, respawn: 20, px: 11 };

export function wearWeapon(r) {
  if (!r.weapon || r.weapon === 'none' || r.cop) return false;
  r.weaponHits = (r.weaponHits || 0) + 1;
  if (r.weaponHits < WEAPON_DURABILITY) return false;
  r.weapon = 'none';
  r.weaponHits = 0;
  return true;
}
export const PICKUP_RESPAWN = 25;
const KNOCK_DECAY = 3;
const STUN_STEER = 0.3;
const STEER = 2.2;
const TURN_DRAG = 0.12;

export const COP = {
  id: 'cop',
  name: 'Cop',
  color: '#2a5bd7',
  health: Math.round(MAX_HEALTH / 3),
  strikeDelay: 2,
  firstSpawn: 20,
  respawnMin: 15,
  respawnMax: 25,
  topSpeed: MAX_SPEED * 1.2,
  accelMul: 4,
  steerMul: 1.3,
  bounty: 250,
};

export const PATROL = { firstSpawn: 10, stagger: 4, respawnMin: 8, respawnMax: 16, chaseTime: 30 };
export const ARMOR = {
  name: 'Armored car', firstSpawn: 25, stagger: 10, respawnMin: 15, respawnMax: 25, killRespawn: 10, health: 200, waitAhead: SEG * 150, waitClose: SEG * 13,
  lead: SEG * 5, holdMin: 1.5, holdMax: 3, warn: 2, brakeTime: 1.3, brakeDecel: MAX_SPEED * 1.6, brakeTo: 0.12,
  cycles: 3, bounty: 500, passSpeed: SEG * 10, passX: 0.5, turn: 0.45, leaveTime: 6,
};
export const isArmor = (id) => typeof id === 'string' && id.startsWith('armor');
export const isCop = (id) => typeof id === 'string' && id.startsWith('cop');

export function armorCar(a) {
  if (!a) return null;
  const v = VEHICLES.armored;
  return { id: a.id, type: 'armored', armored: true, oncoming: false, z: a.z, x: a.x, v: a.v, half: v.w / ROAD_W / 2, h: v.h, len: v.len };
}

export const withArmor = (traffic, cars) => (cars.length ? { cars: [...traffic.cars, ...cars] } : traffic);

export const WIND = {
  len: SEG * 100,
  minGap: SEG * 0.6,
  half: 0.12,
  boost: 1.1,
  accel: MAX_SPEED * 0.04,
  linger: 0.8,
  sampleEvery: SEG * 2,
  minSpeed: MAX_SPEED * 0.35,
};

export function trailX(trail, headZ, headX, z) {
  if (z > headZ) return null;
  let nz = headZ;
  let nx = headX;
  for (let i = trail.length - 1; i >= 0; i--) {
    const s = trail[i];
    if (s.z <= z) return s.x + ((nx - s.x) * (z - s.z)) / Math.max(1, nz - s.z);
    nz = s.z;
    nx = s.x;
  }
  return null;
}

export function findWindTrace(r, leaders) {
  if (r.state !== 'riding') return null;
  let best = null;
  for (const { rider: o, trail } of leaders) {
    if (o.id === r.id || o.cop || o.state !== 'riding' || o.speed < WIND.minSpeed) continue;
    const gap = o.z - r.z;
    if (gap < WIND.minGap || gap > WIND.len) continue;
    const x = trailX(trail, o.z, o.x, r.z);
    if (x === null || Math.abs(x - r.x) > WIND.half) continue;
    if (!best || gap < best.z - r.z) best = o;
  }
  return best;
}

export const HANDLING_CAP = 1.1;
export const launchBoost = (ratio) => 1 + 2 * clamp((0.55 - ratio) / 0.1, 0, 1);

export function steerFactor(ratio) {
  return ratio < 0.3 ? ratio / 0.3 : 1 - (0.55 * (ratio - 0.3)) / 0.7;
}

export function safeCurveRatio(track, z, ahead = 25) {
  let c = 0;
  const i0 = Math.floor(z / SEG);
  for (let i = i0; i < i0 + ahead && i < track.segments.length; i++) c = Math.max(c, Math.abs(track.segments[i].curve));
  return c >= 4.5 ? 0.7 : c >= 3 ? 0.82 : c >= 1.5 ? 0.95 : 1;
}

export const LENGTHS = {
  short: { label: 'Short (~1.5 min)', segments: 4000 },
  medium: { label: 'Medium (~2.5 min)', segments: 6500 },
  long: { label: 'Long (~4 min)', segments: 10500 },
};

export const THEMES = {
  coast: {
    name: 'Pacific Coast',
    sky: ['#2060c0', '#a8d8f0'],
    fog: '#a8d8f0',
    hills: ['#7fa86a', '#5d8a4f'],
    far: '#9db7c9',
    light: { road: '#707070', grass: '#d0b878', rumble: '#e0e0e0', lane: '#e0e0e0' },
    dark: { road: '#686868', grass: '#c0a868', rumble: '#a8a8a8' },
    scenery: ['palm', 'palm', 'palm', 'bush', 'rock', 'house', 'billboard'],
    density: 0.32,
    night: false,
  },
  forest: {
    name: 'Redwood Forest',
    sky: ['#6aa9d8', '#e3f1e8'],
    fog: '#e3f1e8',
    hills: ['#3f7a3f', '#2d5f30'],
    far: '#7c9aa0',
    light: { road: '#707070', grass: '#40a030', rumble: '#e0e0e0', lane: '#e0e0e0' },
    dark: { road: '#686868', grass: '#389028', rumble: '#888888' },
    scenery: ['pine', 'pine', 'pine', 'tree', 'tree', 'bush', 'rock', 'billboard'],
    density: 0.5,
    night: false,
  },
  desert: {
    name: 'Desert Valley',
    sky: ['#e8843a', '#f7d9a0'],
    fog: '#f7d9a0',
    hills: ['#c4733f', '#a85d33'],
    far: '#d99a6a',
    light: { road: '#787068', grass: '#e0b068', rumble: '#e0e0e0', lane: '#e0e0e0' },
    dark: { road: '#706860', grass: '#d0a058', rumble: '#a07050' },
    scenery: ['cactus', 'cactus', 'rock', 'rock', 'bush', 'sign', 'billboard'],
    density: 0.22,
    night: false,
  },
  night: {
    name: 'Night City',
    sky: ['#05060f', '#1d1a3a'],
    fog: '#1d1a3a',
    hills: ['#1a1830', '#121022'],
    far: '#2a2550',
    light: { road: '#3a3a40', grass: '#24242c', rumble: '#d8d8d8', lane: '#e6d84a' },
    dark: { road: '#36363c', grass: '#202027', rumble: '#686870' },
    scenery: ['building', 'building', 'building', 'lamp', 'lamp', 'billboard'],
    density: 0.45,
    night: true,
  },
};

export const SCENERY = {
  palm: { w: 800, hit: 0.18 },
  pine: { w: 750, hit: 0.18 },
  tree: { w: 1100, hit: 0.2 },
  bush: { w: 550, hit: 0.6 },
  rock: { w: 600, hit: 0.7 },
  cactus: { w: 480, hit: 0.35 },
  sign: { w: 380, hit: 0.3 },
  billboard: { w: 1800, hit: 0.85 },
  house: { w: 2000, hit: 0.85 },
  building: { w: 2800, hit: 0.9 },
  lamp: { w: 260, hit: 0.3 },
  pole: { w: 140, hit: 0.6 },
};

export const VEHICLES = {
  car: { w: 580, len: SEG * 1.1, h: 355 },
  van: { w: 620, len: SEG * 1.3, h: 480 },
  truck: { w: 700, len: SEG * 1.9, h: 780 },
  armored: { w: 720, len: SEG * 1.6, h: 640 },
};

export const CAR_COLORS = ['#c0392b', '#2471a3', '#f1c40f', '#ecf0f1', '#27ae60', '#8e44ad', '#34495e', '#d35400'];
export const RIDER_COLORS = ['#e74c3c', '#3498db', '#2ecc71', '#f1c40f', '#ff7ab8', '#00e0ff', '#ff9f1a', '#b6ff3a', '#c070ff', '#ffffff', '#ff4040', '#40ffa0'];
export const BOT_COLORS = ['#9b59b6', '#e67e22', '#1abc9c', '#ecf0f1', '#7f8c8d', '#8d6e63', '#34495e', '#ff79c6'];
export const BOT_NAMES = ['Viper', 'Natasha', 'Slater', 'Axle', 'Rocco', 'Biff', 'Helldog', 'Ratchet', 'Luigi', 'Sergio', 'Nikki', 'Spike'];
export const PRIZES = [1500, 1000, 750, 500, 350, 250, 150, 100, 50, 50, 25, 25];

export function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;
const easeIn = (a, b, t) => a + (b - a) * Math.pow(t, 2);
const easeInOut = (a, b, t) => a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5);

export function buildTrack(seed, themeId, lengthKey) {
  const rng = makeRng(seed);
  const theme = THEMES[themeId] ? themeId : 'coast';
  const target = (LENGTHS[lengthKey] || LENGTHS.medium).segments;
  const segments = [];
  const lastY = () => (segments.length ? segments[segments.length - 1].y2 : 0);
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];

  function addSegment(curve, y) {
    const i = segments.length;
    segments.push({ index: i, y1: lastY(), y2: y, curve, sprites: [], color: Math.floor(i / RUMBLE) % 2 ? 'dark' : 'light' });
  }
  function addRoad(enter, hold, leave, curve, height) {
    const startY = lastY();
    const endY = startY + height * SEG;
    const total = enter + hold + leave;
    for (let n = 0; n < enter; n++) addSegment(easeIn(0, curve, n / enter), easeInOut(startY, endY, n / total));
    for (let n = 0; n < hold; n++) addSegment(curve, easeInOut(startY, endY, (enter + n) / total));
    for (let n = 0; n < leave; n++) addSegment(easeInOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total));
  }

  addRoad(10, 40, 10, 0, 0);
  const curveSigns = [];
  while (segments.length < target) {
    const kind = rng();
    const dir = rng() < 0.5 ? -1 : 1;
    const hill = (rng() - 0.5) * 2 * (rng() < 0.5 ? 20 : 50);
    if (kind < 0.18) {
      addRoad(20, 30 + Math.floor(rng() * 60), 20, 0, hill);
    } else if (kind < 0.55) {
      curveSigns.push({ at: segments.length, dir });
      const c = pick([2, 3.5, 3.5, 5]);
      addRoad(15 + Math.floor(rng() * 30), 20 + Math.floor(rng() * 60), 15 + Math.floor(rng() * 30), dir * c, hill);
    } else if (kind < 0.75) {
      curveSigns.push({ at: segments.length, dir });
      const c = pick([2, 3.5]);
      addRoad(25, 25, 25, dir * c, hill * 0.5);
      addRoad(25, 25, 25, -dir * c, -hill * 0.5);
    } else if (kind < 0.9) {
      const n = 3 + Math.floor(rng() * 3);
      for (let i = 0; i < n; i++) addRoad(12, 12, 12, 0, (i % 2 ? -1 : 1) * (10 + rng() * 25));
    } else {
      addRoad(30, 50, 30, dir * 1.2, hill);
    }
  }
  const finishIndex = segments.length;
  addRoad(20, 300, 20, 0, 0);

  const t = THEMES[theme];
  for (let i = 12; i < segments.length - 5; i++) {
    if (i % 2) continue;
    if (rng() < t.density) {
      const side = rng() < 0.5 ? -1 : 1;
      const type = pick(t.scenery);
      const big = type === 'house' || type === 'building' || type === 'billboard';
      const offset = side * ((big ? 1.9 : 1.3) + rng() * (big ? 1.6 : 2.2));
      segments[i].sprites.push({ type, offset, seed: Math.floor(rng() * 1e6) });
    }
    if (t.night && i % 24 === 0) {
      segments[i].sprites.push({ type: 'lamp', offset: -1.15, seed: 1 });
      segments[i].sprites.push({ type: 'lamp', offset: 1.15, seed: 2 });
    }
  }
  for (const s of curveSigns) {
    const i = s.at - 4;
    if (i > 12) segments[i].sprites.push({ type: 'sign', offset: -s.dir * 1.2, dir: s.dir, seed: 3 });
  }

  const startIndex = 30;
  for (const idx of [startIndex, finishIndex]) {
    for (let k = 0; k < 2; k++) segments[idx + k].color = 'check';
    segments[idx].banner = idx === startIndex ? 'START' : 'FINISH';
    segments[idx].sprites = segments[idx].sprites.filter((sp) => Math.abs(sp.offset) > 1.6);
    segments[idx].sprites.push({ type: 'pole', offset: -1.12, seed: 0 }, { type: 'pole', offset: 1.12, seed: 0 });
  }

  const prng = makeRng((seed ^ 0x51ed27) >>> 0);
  const pickups = [];
  for (let i = startIndex + 50; i < finishIndex - 20; i += 70 + Math.floor(prng() * 70)) {
    const roll = prng();
    pickups.push({
      id: pickups.length,
      z: i * SEG + SEG / 2,
      x: (prng() - 0.5) * 1.4,
      type: PICKUP_TABLE.find(([, p]) => roll < p)[0],
    });
  }

  for (let i = startIndex + 110; i < finishIndex - 30; i += BOX_ROW.every) {
    for (let k = 0; k < BOX_ROW.count; k++) pickups.push({ id: pickups.length, z: i * SEG + SEG / 2, x: -0.8 + (1.6 * k) / (BOX_ROW.count - 1), type: 'box' });
  }

  const qrng = makeRng((seed ^ 0xbeef77) >>> 0);
  const peds = [];
  for (let i = startIndex + 40; i < finishIndex - 10; i += 80 + Math.floor(qrng() * 70)) {
    peds.push({ id: peds.length, z: i * SEG + SEG / 2, phase: qrng() * PED.span * 4, speed: 0.15 + qrng() * 0.15, look: Math.floor(qrng() * 1e6) });
  }

  const trng = makeRng((seed ^ 0x7177e5) >>> 0);
  const tiles = [];
  for (let i = startIndex + TILE.firstAt; i < finishIndex - 40; i += TILE.gapMin + Math.floor(trng() * (TILE.gapMax - TILE.gapMin))) {
    const type = trng() < TILE.launchChance ? 'launch' : 'boost';
    const full = trng() < TILE.fullRoadChance;
    const lane = Math.floor(trng() * LANES);
    const tile = { id: tiles.length, type, x: full ? 0 : -1 + (2 * lane + 1) / LANES, half: full ? 1 : 1 / LANES };
    tiles.push(tile);
    for (let k = 0; k < TILE.segs; k++) segments[i + k].tile = tile;
  }

  return {
    seed,
    theme,
    segments,
    pickups,
    peds,
    tiles,
    startZ: startIndex * SEG,
    finishZ: finishIndex * SEG,
    length: segments.length * SEG,
  };
}

export function findSegment(track, z) {
  const i = clamp(Math.floor(z / SEG), 0, track.segments.length - 1);
  return track.segments[i];
}

export function makeTraffic(track) {
  const rng = makeRng((track.seed ^ 0x9e3779b9) >>> 0);
  const cars = [];
  const minZ = SEG * 150;
  const span = track.finishZ + SEG * 40 - minZ;
  const n = Math.floor(span / (SEG * 60));
  const types = ['car', 'car', 'car', 'van', 'truck'];
  for (let i = 0; i < n; i++) {
    const oncoming = rng() < 0.45;
    const type = types[Math.floor(rng() * types.length)];
    cars.push({
      id: i,
      type,
      oncoming,
      x: oncoming ? -0.62 + (rng() - 0.5) * 0.12 : rng() < 0.5 ? 0.32 : 0.66,
      v: (oncoming ? -1 : 1) * (0.22 + rng() * 0.18) * MAX_SPEED,
      z0: rng() * span,
      color: CAR_COLORS[Math.floor(rng() * CAR_COLORS.length)],
      half: VEHICLES[type].w / ROAD_W / 2,
      h: VEHICLES[type].h,
      len: VEHICLES[type].len,
      z: 0,
    });
  }
  return { cars, minZ, span };
}

export function updateTraffic(traffic, t) {
  const tt = Math.max(0, t);
  for (const c of traffic.cars) {
    let z = (c.z0 + c.v * tt) % traffic.span;
    if (z < 0) z += traffic.span;
    c.z = traffic.minZ + z;
  }
}

export function newRider(id, z, x) {
  return {
    id, z, x, speed: 0, health: MAX_HEALTH, state: 'riding', crashT: 0, invuln: 0,
    atk: 0, atkSide: 0, atkHit: true, atkCd: 0, weapon: 'none', lean: 0, fin: 0, hurtT: 0,
    kx: 0, stunT: 0, lastHitBy: null, boostT: 0, drafting: false,
    stamina: MAX_STAMINA, staminaDelay: 0, alt: 0, vy: 0, jumpAge: 0, jumpDecided: false, jumpBig: false,
  };
}

export const isAirborne = (r) => (r.alt || 0) > AIRBORNE;

export function predictAlt(alt, vy, age) {
  if (!(alt > 0)) return 0;
  return Math.max(0, alt + vy * age - 0.5 * GRAVITY * age * age);
}

function spendStamina(r, cost) {
  r.stamina = Math.max(0, r.stamina - cost);
  if (r.stamina <= 0) r.staminaDelay = STAMINA_DELAY;
}

export function startJump(r) {
  if (r.state !== 'riding' || r.alt > 0 || r.stunT > 0 || r.stamina < HOP_COST) return false;
  spendStamina(r, HOP_COST);
  r.alt = 0.01;
  r.vy = Math.sqrt(2 * GRAVITY * HOP_HEIGHT);
  r.jumpAge = 0;
  r.jumpDecided = false;
  r.jumpBig = false;
  r.atk = 0;
  return true;
}

function stepJump(r, holding, dt) {
  if (!(r.alt > 0)) return;
  r.jumpAge += dt;
  if (!r.jumpDecided && r.jumpAge >= JUMP_HOLD) {
    r.jumpDecided = true;
    if (holding && r.stamina >= JUMP_COST - HOP_COST) {
      spendStamina(r, JUMP_COST - HOP_COST);
      r.vy = Math.sqrt(Math.max(0, 2 * GRAVITY * (JUMP_HEIGHT - r.alt)));
      r.jumpBig = true;
    }
  }
  r.vy -= GRAVITY * dt;
  r.alt += r.vy * dt;
  if (r.alt <= 0) {
    r.alt = 0;
    r.vy = 0;
  }
}

function enterTile(r, tile) {
  if (!tile || r.lastTile === tile.id || r.alt > 0 || Math.abs(r.x - tile.x) > tile.half) return;
  r.lastTile = tile.id;
  r.tileFx = tile.type;
  if (tile.type === 'boost') {
    r.jetT = Math.max(r.jetT || 0, JET.time);
  } else {
    r.alt = 0.01;
    r.vy = Math.sqrt(2 * GRAVITY * TILE.launchHeight);
    r.jumpAge = 0;
    r.jumpDecided = true;
    r.jumpBig = true;
    r.tuck = false;
  }
}

export function crash(r, keepSpeed = 0.35) {
  if (r.state !== 'riding' || r.invuln > 0 || r.shieldT > 0) return false;
  r.state = 'crashed';
  r.crashT = CRASH_TIME;
  r.speed *= keepSpeed;
  r.atk = 0;
  r.kx = 0;
  r.boostT = 0;
  r.jetT = 0;
  r.drafting = false;
  r.alt = 0;
  r.vy = 0;
  return true;
}

const axis = (v) => (v === true ? 1 : typeof v === 'number' ? clamp(v, 0, 1) : 0);

export function stepRider(r, input, dt, track, traffic) {
  r.invuln = Math.max(0, r.invuln - dt);
  r.atkCd = Math.max(0, r.atkCd - dt);
  r.hurtT = Math.max(0, r.hurtT - dt);
  r.stunT = Math.max(0, r.stunT - dt);
  r.slipT = Math.max(0, (r.slipT || 0) - dt);
  r.boostT = Math.max(0, (r.boostT || 0) - dt);
  r.tuck = !!input.tuck && r.state === 'riding' && !(r.alt > 0) && r.stamina > 0;
  if (r.tuck) spendStamina(r, TUCK_DRAIN * dt);
  else if (r.staminaDelay > 0) r.staminaDelay = Math.max(0, r.staminaDelay - dt);
  else r.stamina = Math.min(MAX_STAMINA, (r.stamina ?? MAX_STAMINA) + STAMINA_REGEN * dt);
  r.hurtAge = (r.hurtAge || 0) + dt;
  const maxHealth = r.maxHealth || MAX_HEALTH;
  if (r.state === 'riding' && r.hurtAge >= HEALTH_REGEN_DELAY && r.health < maxHealth) r.health = Math.min(maxHealth, r.health + HEALTH_REGEN * dt);
  if (r.stunT <= 0 && Math.abs(r.kx) < 0.01) r.lastHitBy = null;
  if (r.atk > 0) r.atk = Math.max(0, r.atk - dt);

  if (r.state === 'crashed') {
    r.crashT -= dt;
    r.speed = Math.max(0, r.speed - MAX_SPEED * 0.9 * dt);
    r.z += r.speed * dt;
    if (r.crashT <= 0) {
      r.state = 'riding';
      r.x = clamp(r.x, -0.75, 0.75);
      r.health = r.maxHealth || MAX_HEALTH;
      r.invuln = INVULN_TIME;
    }
    return null;
  }

  const seg = findSegment(track, r.z);
  r.shieldT = Math.max(0, (r.shieldT || 0) - dt);
  r.jetT = Math.max(0, (r.jetT || 0) - dt);
  const handling = Math.min(r.speed / MAX_SPEED, r.jetT > 0 ? 1 : HANDLING_CAP);
  const top = (r.topSpeed || MAX_SPEED) * (r.boostT > 0 ? WIND.boost : 1) * (r.tuck ? TUCK_BOOST : 1) * (r.jetT > 0 ? JET.boost : 1);
  const ratio = r.speed / MAX_SPEED;
  stepJump(r, !!input.jump, dt);
  const inAir = r.alt > 0;
  const steerIn = typeof input.steer === 'number' ? clamp(input.steer, -1, 1) : input.left ? -1 : input.right ? 1 : 0;
  const throttle = inAir ? 0 : axis(input.up);
  const brake = inAir ? 0 : axis(input.down);
  const exhausted = !(r.stamina > 0);
  const steer = dt * STEER * steerFactor(handling) * (r.steerMul || 1) * (r.stunT > 0 ? STUN_STEER : 1) * (inAir ? AIR_STEER : 1) * (exhausted ? EXHAUSTED_STEER : 1);
  r.lean = Math.round(steerIn * 10) / 10;
  r.x += steer * steerIn;
  r.speed -= TURN_DRAG * MAX_SPEED * handling * handling * dt * Math.abs(steerIn);
  r.x -= dt * 2 * handling * handling * seg.curve * CENTRIFUGAL;
  r.x += r.kx * dt;
  r.kx *= Math.exp(-KNOCK_DECAY * dt);

  if (throttle > 0) r.speed += (ACCEL * (r.accelMul || 1) * launchBoost(ratio) * dt * (1 - 0.55 * ratio) + (r.drafting ? WIND.accel * dt : 0) + (r.tuck ? TUCK_ACCEL * dt : 0)) * throttle;
  else if (brake > 0) r.speed += BRAKE * dt * brake;
  else r.speed += DECEL * dt;
  if (r.jetT > 0) r.speed += JET.accel * dt;

  if (Math.abs(r.x) > 1.05 && r.speed > OFFROAD_LIMIT) r.speed += OFFROAD_DECEL * dt;
  if (r.speed > top) r.speed = r.jetT > 0 ? top : Math.max(top, r.speed - MAX_SPEED * (r.speed > top * 1.25 ? 0.45 : 0.12) * dt);
  r.speed = Math.max(0, r.speed);
  r.x = clamp(r.x, -3.2, 3.2);
  r.z = Math.min(r.z + r.speed * dt, track.length - SEG * 10);
  enterTile(r, findSegment(track, r.z).tile);

  if (r.invuln > 0) return null;
  const alt = r.alt || 0;

  if (Math.abs(r.x) > 1 && alt < 250) {
    for (let k = 0; k < 2; k++) {
      const s = track.segments[seg.index + k];
      if (!s) continue;
      for (const sp of s.sprites) {
        const def = SCENERY[sp.type];
        const half = (def.w / ROAD_W / 2) * def.hit;
        if (Math.abs(r.x - sp.offset) < half + RIDER_HALF_W) {
          if (r.shieldT > 0) continue;
          if (r.speed > MAX_SPEED * 0.12) {
            crash(r, 0.1);
            return 'scenery';
          }
          r.speed = 0;
          r.x += r.x > sp.offset ? 0.02 : -0.02;
        }
      }
    }
  }

  if (traffic) {
    for (const c of traffic.cars) {
      if (c.dead) continue;
      const dz = c.z - r.z;
      if (Math.abs(dz) > (c.len + RIDER_LEN) / 2) continue;
      if (Math.abs(c.x - r.x) > c.half + RIDER_HALF_W) continue;
      if (alt > c.h * 0.7) continue;
      const rel = r.speed - c.v;
      if (r.shieldT > 0) {
        if (!c.armored) r.smashed = c.id;
        continue;
      }
      if (rel > MAX_SPEED * 0.18) {
        crash(r, c.oncoming ? 0.05 : 0.3);
        return c.armored ? 'armor' : 'traffic';
      }
      if (dz > 0) r.speed = Math.max(0, c.v * 0.9);
      r.x += r.x > c.x ? 0.03 : -0.03;
    }
  }
  return null;
}

export function startAttack(r, side) {
  if (r.state !== 'riding' || r.atk > 0 || r.atkCd > 0 || r.alt > 0 || !(r.stamina > 0)) return false;
  spendStamina(r, STRIKE_COST);
  r.atk = ATTACK_TIME;
  r.atkSide = side;
  r.atkHit = false;
  r.atkCd = ATTACK_COOLDOWN;
  return true;
}

export function resolveAttack(r, others) {
  if (r.atkHit || r.atk <= 0 || ATTACK_TIME - r.atk < ATTACK_HIT_AT) return null;
  r.atkHit = true;
  const reach = WEAPONS[r.weapon]?.reach ?? WEAPONS.none.reach;
  let best = null;
  let bestD = Infinity;
  for (const o of others) {
    if (o.id === r.id || o.state !== 'riding' || o.invuln > 0 || isAirborne(o)) continue;
    if (Math.abs(o.z - r.z) > SEG * 1.5) continue;
    const d = (o.x - r.x) * r.atkSide;
    if (d < 0.02 || d > reach) continue;
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}

export function hitDamage(victim, weapon, mult = 1) {
  return (WEAPONS[weapon] || WEAPONS.none).dmg * (victim.stamina > 0 ? 1 : EXHAUSTED_MULT) * mult;
}

export function findSlick(r, slicks, alreadyHit) {
  if (r.state !== 'riding' || (r.alt || 0) > 150 || r.invuln > 0) return null;
  for (const s of slicks) {
    if (s.by === r.id || alreadyHit(s)) continue;
    if (Math.abs(s.z - r.z) < OIL.len / 2 && Math.abs(s.x - r.x) < OIL.half) return s;
  }
  return null;
}

export function slip(r, byId) {
  if (r.shieldT > 0) return;
  r.stunT = OIL.stun;
  r.slipT = OIL.stun;
  r.kx = (Math.random() < 0.5 ? -1 : 1) * OIL.kick;
  r.speed *= OIL.slow;
  r.lastHitBy = byId;
  r.tuck = false;
}

export function applyHit(victim, weapon, side, attackerId, mult = 1) {
  if (victim.shieldT > 0 || victim.state !== 'riding' || victim.invuln > 0 || isAirborne(victim)) return false;
  const w = WEAPONS[weapon] || WEAPONS.none;
  victim.health -= hitDamage(victim, weapon, mult);
  victim.hurtT = 0.3;
  victim.hurtAge = 0;
  victim.kx = side * w.knock;
  victim.stunT = w.stun;
  victim.lastHitBy = attackerId ?? null;
  victim.speed *= 0.94;
  if (victim.health <= 0) {
    victim.health = 0;
    crash(victim, 0.4);
    return 'ko';
  }
  return 'hit';
}

export const wantsPickup = (r, pickup) => pickup.type === 'box' || (ITEMS.includes(pickup.type) ? r.item !== pickup.type : pickup.type !== r.weapon);

export function missileTarget(z, riders, skip) {
  let best = null;
  for (const r of riders) {
    if (r.cop || r.fin || r.state !== 'riding' || skip(r.id)) continue;
    if (r.z <= z) continue;
    if (!best || r.z < best.z) best = r;
  }
  return best;
}

export const dodgesMissile = (r) => (r.alt || 0) > MISSILE.dodgeAlt || r.invuln > 0;

export function missileHit(r) {
  if (r.state !== 'riding' || r.shieldT > 0) return false;
  r.health = Math.max(0, r.health - MISSILE.dmg);
  r.hurtT = 0.3;
  r.hurtAge = 0;
  r.tuck = false;
  crash(r, 0.15);
  return r.health <= 0 ? 'ko' : 'crash';
}

export function pedPos(p, t) {
  const span = PED.span * 2;
  const d = (Math.max(0, t) * p.speed + p.phase) % (span * 2);
  return d < span ? { x: -PED.span + d, dir: 1 } : { x: PED.span - (d - span), dir: -1 };
}

export function findPedestrian(r, track, t, isAvailable) {
  if (r.state !== 'riding' || (r.alt || 0) > 150) return null;
  for (const p of track.peds) {
    if (Math.abs(p.z - r.z) > SEG * 0.6) continue;
    if (Math.abs(pedPos(p, t).x - r.x) > PED.hitHalf + RIDER_HALF_W * 0.5) continue;
    if (isAvailable(p.id)) return p;
  }
  return null;
}

export function hitPedestrian(r) {
  if (r.shieldT > 0) return 0;
  const before = r.health;
  r.health = Math.max(1, Math.ceil(r.health * 0.5));
  r.stamina = 0;
  r.staminaDelay = STAMINA_DELAY;
  r.tuck = false;
  r.hurtT = 0.3;
  r.hurtAge = 0;
  r.stunT = 0.6;
  r.speed *= 0.75;
  return before - r.health;
}

export function findPickup(r, track, isAvailable) {
  if (r.state !== 'riding') return null;
  for (const p of track.pickups) {
    if (Math.abs(p.z - r.z) > SEG * 0.8 || Math.abs(p.x - r.x) > 0.13) continue;
    if (isAvailable(p.id)) return p;
  }
  return null;
}

export function separateRiders(r, others) {
  if (r.state !== 'riding' || isAirborne(r)) return;
  for (const o of others) {
    if (o.id === r.id || o.state !== 'riding' || isAirborne(o)) continue;
    if (Math.abs(o.z - r.z) > RIDER_LEN) continue;
    const dx = r.x - o.x;
    if (Math.abs(dx) < RIDER_HALF_W * 2) {
      r.x += (dx >= 0 ? 1 : -1) * 0.012;
      if (o.z > r.z && r.speed > o.speed) r.speed = o.speed * 0.98 + r.speed * 0.02;
    }
  }
}

export function rankRiders(riders) {
  return riders.filter((r) => !r.cop).sort((a, b) => {
    if (a.fin && b.fin) return a.fin - b.fin;
    if (a.fin) return -1;
    if (b.fin) return 1;
    return b.z - a.z;
  });
}

export function packRider(r) {
  return {
    id: r.id,
    z: Math.round(r.z),
    x: Math.round(r.x * 1000) / 1000,
    s: Math.round(r.speed),
    st: r.state === 'crashed' ? 1 : 0,
    ct: Math.round(r.crashT * 100) / 100,
    l: r.lean,
    a: r.atk > 0 ? r.atkSide : 0,
    at: Math.round(r.atk * 100) / 100,
    w: r.weapon,
    h: Math.round(r.health),
    i: r.invuln > 0 ? 1 : 0,
    hu: r.hurtT > 0 ? 1 : 0,
    tk: r.tuck ? 1 : 0,
    sh: r.shieldT > 0 ? Math.round(r.shieldT * 10) / 10 : 0,
    jt: r.jetT > 0 ? 1 : 0,
    sn: r.stunT > 0 ? 1 : 0,
    sl: r.slipT > 0 ? 1 : 0,
    al: Math.round(r.alt || 0),
    vy: Math.round(r.vy || 0),
    sp: Math.round(r.stamina ?? MAX_STAMINA),
    f: r.fin || 0,
  };
}

export function unpackRider(p, into = {}) {
  into.id = p.id;
  into.z = p.z;
  into.x = p.x;
  into.speed = p.s;
  into.state = p.st ? 'crashed' : 'riding';
  into.crashT = p.ct;
  into.lean = p.l;
  into.atkSide = p.a;
  into.atk = p.at;
  into.weapon = p.w;
  into.health = p.h;
  into.invuln = p.i;
  into.hurtT = p.hu ? 0.3 : 0;
  into.tuck = !!p.tk;
  into.shieldT = p.sh || 0;
  into.jetT = p.jt ? 0.5 : 0;
  into.stunT = p.sn ? 0.5 : 0;
  into.slipT = p.sl ? 0.5 : 0;
  into.alt = p.al || 0;
  into.vy = p.vy || 0;
  into.stamina = p.sp ?? MAX_STAMINA;
  into.fin = p.f;
  return into;
}
