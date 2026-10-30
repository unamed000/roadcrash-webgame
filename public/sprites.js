import { SCENERY, VEHICLES, makeRng } from './shared/game.js';

const cache = new Map();

function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  return c;
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v + amt * 255)));
  const r = f(n >> 16), g = f((n >> 8) & 255), b = f(n & 255);
  return `rgb(${r},${g},${b})`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function poly(ctx, pts, fill) {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

export const BIKER_PX = 7;
const SHEET_BG = [163, 73, 164];
const FRAMES = {
  wait: [5, 8, 32, 54],
  ride: [257, 12, 30, 50],
  lean1: [76, 89, 28, 49],
  lean2: [297, 97, 37, 44],
  lean3: [471, 101, 43, 41],
  hurt: [778, 95, 34, 47],
  punchWind: [3, 163, 30, 52],
  punch: [72, 164, 44, 51],
  kick: [306, 162, 42, 53],
  batonWind: [399, 154, 35, 61],
  baton: [483, 163, 62, 52],
  slide: [3, 261, 56, 38],
  wreck: [198, 508, 72, 31],
  victory: [358, 1, 42, 61],
  t1: [141, 259, 25, 38],
  t2: [177, 265, 25, 31],
  t3: [204, 255, 33, 49],
  t4: [248, 261, 28, 39],
  t5: [287, 272, 26, 23],
  t6: [323, 266, 24, 38],
  t7: [354, 270, 28, 32],
  lie: [390, 286, 62, 20],
  rise1: [461, 281, 46, 25],
  rise2: [511, 273, 35, 32],
  stand: [557, 264, 30, 42],
};
export const TUMBLE = ['t1', 't2', 't3', 't4', 't5', 't6', 't7'];

let sheet = null;
export const bikerReady = new Promise((resolve) => {
  const img = new Image();
  img.onload = () => {
    sheet = canvas(img.width, img.height, (ctx) => {
      ctx.drawImage(img, 0, 0);
      const im = ctx.getImageData(0, 0, img.width, img.height);
      const d = im.data;
      for (let i = 0; i < d.length; i += 4) {
        const diff = Math.abs(d[i] - SHEET_BG[0]) + Math.abs(d[i + 1] - SHEET_BG[1]) + Math.abs(d[i + 2] - SHEET_BG[2]);
        if (diff <= 30) d[i + 3] = 0;
      }
      ctx.putImageData(im, 0, 0);
    });
    resolve();
  };
  img.onerror = () => resolve();
  img.src = 'assets/biker.png';
});

const POLICE_CX = [58, 100, 140, 180, 220, 260, 300, 340, 382];
let policeSheet = null;
export const policeReady = new Promise((resolve) => {
  const img = new Image();
  img.onload = () => {
    policeSheet = img;
    resolve();
  };
  img.onerror = () => resolve();
  img.src = 'assets/police-car.png';
});

export function policeCarFrame(i) {
  if (!policeSheet) return null;
  const key = `police|${i}`;
  let c = cache.get(key);
  if (c) return c;
  c = canvas(40, 26, (ctx) => ctx.drawImage(policeSheet, POLICE_CX[i] - 20, 173, 40, 26, 0, 0, 40, 26));
  c.pixel = true;
  cache.set(key, c);
  return c;
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h, s, l) {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const hue = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue(p, q, h + 1 / 3) * 255, hue(p, q, h) * 255, hue(p, q, h - 1 / 3) * 255];
}

const hexHsl = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return rgbToHsl(n >> 16, (n >> 8) & 255, n & 255);
};

function recolor(c, color, bot) {
  const [th, ts, tl] = hexHsl(color);
  const keepRed = ts > 0.4 && (th < 0.03 || th > 0.97);
  const ctx = c.getContext('2d');
  const im = ctx.getImageData(0, 0, c.width, c.height);
  const d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const [h, s, l] = rgbToHsl(d[i], d[i + 1], d[i + 2]);
    let out = null;
    if (!keepRed && s > 0.35 && (h < 0.07 || h > 0.93)) {
      out = hslToRgb(th, ts < 0.15 ? ts : Math.max(0.55, ts), Math.min(0.92, l * (tl / 0.42)));
    } else if (bot && s < 0.25 && l > 0.45) {
      out = hslToRgb(th, 0.18, l * 0.38);
    }
    if (out) [d[i], d[i + 1], d[i + 2]] = out;
  }
  ctx.putImageData(im, 0, 0);
}

function bottomAnchor(c) {
  const ctx = c.getContext('2d');
  const rows = Math.min(5, c.height);
  const d = ctx.getImageData(0, c.height - rows, c.width, rows).data;
  let sum = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3]) {
      sum += (i / 4) % c.width;
      n++;
    }
  }
  return n ? sum / n + 0.5 : c.width / 2;
}

const WEAPON_TINT = {
  club: ['#3a2210', '#8a5428'],
  crowbar: ['#4a5060', '#b8c4d8'],
  chain: ['#788088', '#e8eef4'],
  hammer: ['#5a3412', '#9aa4b4'],
};

function tintWeapon(c, name, weapon, flip, anchor) {
  const tint = WEAPON_TINT[weapon];
  if (!tint || (name !== 'baton' && name !== 'batonWind')) return;
  const [dark, light] = tint.map((h) => parseInt(h.slice(1), 16));
  const ctx = c.getContext('2d');
  const im = ctx.getImageData(0, 0, c.width, c.height);
  const d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const x = (i / 4) % c.width;
    const y = Math.floor(i / 4 / c.width);
    const inWeapon = name === 'baton' ? (flip ? x < anchor - 18 : x > anchor + 18) : y < 16;
    if (!inWeapon) continue;
    const l = (Math.max(d[i], d[i + 1], d[i + 2]) + Math.min(d[i], d[i + 1], d[i + 2])) / 510;
    if (l > 0.32) continue;
    const col = l < 0.12 ? dark : light;
    d[i] = col >> 16;
    d[i + 1] = (col >> 8) & 255;
    d[i + 2] = col & 255;
  }
  ctx.putImageData(im, 0, 0);
}

export function weaponSprite(type) {
  const key = `w|${type}`;
  let c = cache.get(key);
  if (c) return c;
  c = canvas(22, 10, (ctx) => {
    const px = (x, y, w, h, col) => {
      ctx.fillStyle = col;
      ctx.fillRect(x, y, w, h);
    };
    if (type === 'club') {
      px(1, 3, 20, 4, '#140a04');
      px(2, 4, 18, 2, '#9a5e2a');
      px(2, 4, 18, 1, '#c88a4a');
      px(15, 2, 6, 6, '#140a04');
      px(16, 3, 4, 4, '#6a3c16');
      px(16, 3, 4, 1, '#9a5e2a');
    } else if (type === 'crowbar') {
      px(1, 5, 17, 3, '#101010');
      px(2, 6, 15, 1, '#c8d2e4');
      px(16, 1, 5, 6, '#101010');
      px(17, 2, 3, 2, '#c8d2e4');
      px(19, 4, 1, 2, '#c8d2e4');
      px(2, 5, 5, 3, '#101010');
      px(3, 6, 3, 1, '#c03020');
    } else if (type === 'missile') {
      px(2, 3, 16, 5, '#101010');
      px(3, 4, 13, 3, '#c8ccd4');
      px(3, 4, 13, 1, '#eef0f4');
      px(16, 4, 4, 3, '#101010');
      px(16, 4, 3, 3, '#e03020');
      px(19, 5, 2, 1, '#101010');
      px(1, 1, 4, 3, '#101010');
      px(2, 2, 2, 1, '#e03020');
      px(1, 7, 4, 3, '#101010');
      px(2, 7, 2, 2, '#e03020');
      px(0, 5, 2, 1, '#ffb020');
    } else if (type === 'hammer') {
      px(1, 4, 14, 3, '#101010');
      px(2, 5, 12, 1, '#9a5e2a');
      px(13, 0, 8, 10, '#101010');
      px(14, 1, 6, 8, '#8a94a8');
      px(14, 1, 6, 2, '#dfe4ec');
      px(19, 1, 1, 8, '#5a6272');
    } else if (type === 'shield') {
      px(6, 0, 10, 10, '#101010');
      px(7, 1, 8, 7, '#3fa9ff');
      px(8, 8, 6, 1, '#3fa9ff');
      px(10, 9, 2, 1, '#3fa9ff');
      px(8, 2, 3, 4, '#bfe4ff');
      px(11, 1, 1, 8, '#1a5fa8');
    } else if (type === 'jet') {
      px(4, 1, 12, 8, '#101010');
      px(5, 2, 10, 6, '#c8ccd4');
      px(5, 2, 10, 2, '#eef0f4');
      px(15, 3, 3, 4, '#101010');
      px(0, 3, 5, 4, '#ff8020');
      px(1, 4, 4, 2, '#fff080');
      px(9, 3, 2, 4, '#e03020');
      px(17, 3, 4, 4, '#ffb020');
    } else if (type === 'minigun') {
      px(1, 2, 17, 7, '#101010');
      px(2, 3, 15, 1, '#a8acb4');
      px(2, 5, 15, 1, '#a8acb4');
      px(2, 7, 15, 1, '#a8acb4');
      px(14, 1, 7, 9, '#101010');
      px(15, 2, 5, 7, '#505868');
      px(4, 8, 4, 2, '#5a3412');
      px(19, 4, 3, 3, '#ffd040');
    } else if (type === 'box') {
      px(5, 0, 12, 10, '#101010');
      px(6, 1, 10, 8, '#e8a020');
      px(6, 1, 10, 1, '#ffd060');
      px(6, 8, 10, 1, '#a06010');
      px(9, 2, 4, 1, '#ffffff');
      px(12, 3, 1, 2, '#ffffff');
      px(10, 5, 2, 1, '#ffffff');
      px(10, 7, 2, 1, '#ffffff');
    } else if (type === 'oil') {
      px(6, 0, 10, 10, '#101010');
      px(7, 1, 8, 8, '#2a2a30');
      px(7, 3, 8, 3, '#e8c020');
      px(10, 3, 2, 3, '#101010');
      px(14, 0, 3, 2, '#101010');
      px(8, 1, 1, 7, '#55555f');
    } else {
      for (let i = 0; i < 6; i++) {
        const x = 1 + i * 3;
        const y = i % 2 ? 4 : 3;
        px(x, y, 4, 3, '#101010');
        px(x + 1, y + 1, 2, 1, i % 2 ? '#a0a8b0' : '#eef2f6');
      }
    }
  });
  c.pixel = true;
  cache.set(key, c);
  return c;
}

const PED_SHIRTS = ['#e04040', '#3070d0', '#30a050', '#e0b020', '#a040c0', '#f08030', '#20a0a0', '#f0f0f0'];
const PED_PANTS = ['#203060', '#303030', '#604020', '#506070'];
const PED_SKIN = ['#f0c8a0', '#d8a070', '#a06840', '#704020'];
const PED_HAIR = ['#201008', '#604020', '#d0a040', '#303030', '#a03010'];

export function pedestrianSprite(look, frame) {
  const key = `ped|${look % 997}|${frame}`;
  let c = cache.get(key);
  if (c) return c;
  const pick = (arr, k) => arr[Math.floor(look / k) % arr.length];
  const shirt = pick(PED_SHIRTS, 1), pants = pick(PED_PANTS, 7), skin = pick(PED_SKIN, 31), hair = pick(PED_HAIR, 113);
  c = canvas(12, 26, (ctx) => {
    const px = (x, y, w, h, col) => {
      ctx.fillStyle = col;
      ctx.fillRect(x, y, w, h);
    };
    px(4, 0, 4, 2, hair);
    px(4, 2, 4, 4, skin);
    px(3, 6, 6, 8, shirt);
    if (frame === 'fly') {
      px(0, 5, 3, 2, shirt);
      px(9, 5, 3, 2, shirt);
      px(0, 4, 1, 1, skin);
      px(11, 4, 1, 1, skin);
      px(2, 14, 3, 6, pants);
      px(7, 14, 3, 6, pants);
      px(1, 20, 3, 2, '#111');
      px(8, 20, 3, 2, '#111');
      return;
    }
    const swing = frame === 1;
    px(swing ? 1 : 2, 7, 2, 6, shirt);
    px(swing ? 9 : 8, 7, 2, 6, shirt);
    px(swing ? 1 : 2, 13, 2, 1, skin);
    px(swing ? 9 : 8, 13, 2, 1, skin);
    px(3, 14, 6, 3, pants);
    px(swing ? 2 : 3, 17, 3, 7, pants);
    px(swing ? 7 : 6, 17, 3, 7, pants);
    px(swing ? 1 : 3, 24, 4, 2, '#111');
    px(swing ? 7 : 6, 24, 4, 2, '#111');
  });
  c.pixel = true;
  cache.set(key, c);
  return c;
}

export function missileSprite(frame) {
  const key = `missile|${frame}`;
  let c = cache.get(key);
  if (c) return c;
  c = canvas(12, 14, (ctx) => {
    const px = (x, y, w, h, col) => {
      ctx.fillStyle = col;
      ctx.fillRect(x, y, w, h);
    };
    px(0, 4, 12, 2, '#101010');
    px(1, 4, 10, 1, '#e03020');
    px(5, 0, 2, 10, '#101010');
    px(5, 1, 1, 8, '#e03020');
    px(3, 2, 6, 6, '#101010');
    px(4, 3, 4, 4, '#a8acb4');
    px(4, 3, 2, 1, '#eef0f4');
    px(5, 4, 2, 2, '#ffe070');
    const f = frame % 2;
    px(4, 8, 4, 3 + f, '#ff8020');
    px(5, 9, 2, 3 + f * 2, '#fff080');
  });
  c.pixel = true;
  cache.set(key, c);
  return c;
}

export function oilSlickSprite() {
  const key = 'oilslick';
  let c = cache.get(key);
  if (c) return c;
  c = canvas(48, 12, (ctx) => {
    ctx.fillStyle = '#0c0c10';
    ctx.beginPath();
    ctx.ellipse(24, 6, 23, 5.5, 0, 0, Math.PI * 2);
    ctx.ellipse(10, 7, 9, 4, 0.3, 0, Math.PI * 2);
    ctx.ellipse(38, 5, 9, 4, -0.2, 0, Math.PI * 2);
    ctx.fill();
    const sheen = ['#5a2a8a', '#2a5a9a', '#2a8a6a', '#9a8a2a'];
    sheen.forEach((col, i) => {
      ctx.fillStyle = col;
      ctx.fillRect(14 + i * 5, 4 + (i % 2), 5, 1);
    });
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(30, 3, 4, 1);
  });
  c.pixel = true;
  cache.set(key, c);
  return c;
}

const flashCache = new Map();

export function flashFrame(img, color = '#ffffff') {
  let byImg = flashCache.get(color);
  if (!byImg) flashCache.set(color, (byImg = new WeakMap()));
  let c = byImg.get(img);
  if (!c) {
    c = canvas(img.width, img.height, (ctx) => {
      ctx.drawImage(img, 0, 0);
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, img.width, img.height);
    });
    c.pixel = true;
    byImg.set(img, c);
  }
  return c;
}

export function bikerFrame(name, color, bot, flip, weapon = 'none') {
  if (!sheet) return null;
  const key = `b|${name}|${color}|${bot}|${flip}|${weapon}`;
  let c = cache.get(key);
  if (!c) {
    const [x, y, w, h] = FRAMES[name];
    c = canvas(w, h, (ctx) => {
      if (flip) {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(sheet, x, y, w, h, 0, 0, w, h);
    });
    recolor(c, color, bot);
    c.anchor = name.startsWith('t') || name === 'lie' || name.startsWith('rise') || name === 'stand' || name === 'wreck' ? w / 2 : bottomAnchor(c);
    tintWeapon(c, name, weapon, flip, c.anchor);
    c.pixel = true;
    cache.set(key, c);
  }
  return c;
}

function drawCar(ctx, W, H, type, color, front, night) {
  const dark = shade(color, -0.25);
  const tireY = H - 18;
  ctx.fillStyle = '#111';
  ctx.fillRect(14, tireY, 30, 18);
  ctx.fillRect(W - 44, tireY, 30, 18);

  if (type === 'armored') {
    ctx.fillStyle = '#0c0f16';
    ctx.fillRect(4, 18, W - 8, H - 34);
    ctx.fillStyle = '#232a3a';
    ctx.fillRect(8, 22, W - 16, H - 42);
    ctx.fillStyle = '#2f3850';
    ctx.fillRect(8, 22, W - 16, 10);
    ctx.fillStyle = '#0c0f16';
    ctx.fillRect(W / 2 - 2, 32, 4, H - 54);
    ctx.fillStyle = '#e8e8f0';
    ctx.fillRect(12, 60, W - 24, 22);
    ctx.fillStyle = '#10182c';
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('POLICE', W / 2, 78);
    ctx.fillStyle = '#0c0f16';
    for (const x of [24, W - 60]) {
      ctx.fillRect(x, 38, 36, 16);
      ctx.fillStyle = '#5a6a88';
      for (let i = 0; i < 4; i++) ctx.fillRect(x + 3 + i * 9, 40, 3, 12);
      ctx.fillStyle = '#0c0f16';
    }
    ctx.fillStyle = '#60687a';
    ctx.fillRect(0, H - 44, W, 14);
    ctx.fillStyle = '#383e4c';
    for (let x = 6; x < W; x += 22) ctx.fillRect(x, H - 42, 10, 10);
    ctx.fillStyle = '#7a1010';
    ctx.fillRect(12, 90, 22, 14);
    ctx.fillRect(W - 34, 90, 22, 14);
    ctx.fillStyle = '#0c0f16';
    ctx.fillRect(W / 2 - 40, 6, 80, 14);
    ctx.fillStyle = '#801818';
    ctx.fillRect(W / 2 - 38, 8, 38, 10);
    ctx.fillStyle = '#182c80';
    ctx.fillRect(W / 2, 8, 38, 10);
  } else if (type === 'truck') {
    if (front) {
      roundRect(ctx, 22, 10, W - 44, 80, 10);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.fillStyle = '#9fd3ea';
      roundRect(ctx, 32, 22, W - 64, 46, 6);
      ctx.fill();
      ctx.fillStyle = '#888';
      ctx.fillRect(10, 90, W - 20, H - 108);
      ctx.fillStyle = '#333';
      for (let y = 104; y < H - 40; y += 10) ctx.fillRect(W / 2 - 34, y, 68, 5);
      ctx.fillStyle = '#ffe9a8';
      ctx.fillRect(18, H - 50, 26, 16);
      ctx.fillRect(W - 44, H - 50, 26, 16);
    } else {
      ctx.fillStyle = '#d8d2c4';
      ctx.fillRect(6, 4, W - 12, H - 30);
      ctx.strokeStyle = '#a9a396';
      ctx.lineWidth = 3;
      ctx.strokeRect(6, 4, W - 12, H - 30);
      ctx.beginPath();
      ctx.moveTo(W / 2, 4);
      ctx.lineTo(W / 2, H - 26);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.fillRect(12, 40, W - 24, 26);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 18px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('HAULIN', W / 2, 60);
      ctx.fillStyle = '#e33';
      ctx.fillRect(10, H - 40, 18, 10);
      ctx.fillRect(W - 28, H - 40, 18, 10);
    }
  } else {
    const roofTop = type === 'van' ? 8 : 26;
    const bodyTop = type === 'van' ? 50 : 56;
    poly(ctx, [36, roofTop, W - 36, roofTop, W - 18, bodyTop, 18, bodyTop], dark);
    ctx.fillStyle = front ? '#9fd3ea' : '#1e2a3a';
    poly(ctx, [44, roofTop + 6, W - 44, roofTop + 6, W - 28, bodyTop - 3, 28, bodyTop - 3], ctx.fillStyle);
    roundRect(ctx, 8, bodyTop, W - 16, H - bodyTop - 14, 10);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.fillStyle = '#222';
    ctx.fillRect(10, H - 30, W - 20, 10);
    if (front) {
      ctx.fillStyle = '#333';
      ctx.fillRect(W / 2 - 30, bodyTop + 16, 60, 18);
      ctx.fillStyle = '#ffe9a8';
      roundRect(ctx, 16, bodyTop + 12, 30, 16, 5);
      ctx.fill();
      roundRect(ctx, W - 46, bodyTop + 12, 30, 16, 5);
      ctx.fill();
    } else {
      ctx.fillStyle = '#e22';
      ctx.fillRect(14, bodyTop + 10, 28, 12);
      ctx.fillRect(W - 42, bodyTop + 10, 28, 12);
      ctx.fillStyle = '#f4f4f4';
      ctx.fillRect(W / 2 - 18, bodyTop + 16, 36, 12);
    }
  }
  if (night && front) {
    for (const x of [30, W - 30]) {
      const g = ctx.createRadialGradient(x, H - 44, 2, x, H - 44, 30);
      g.addColorStop(0, 'rgba(255,250,210,0.95)');
      g.addColorStop(1, 'rgba(255,250,210,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 30, H - 74, 60, 60);
    }
  }
}

export function carSprite(type, color, front, night) {
  const key = `c|${type}|${color}|${front}|${night}`;
  let c = cache.get(key);
  if (!c) {
    const h = type === 'truck' ? 200 : type === 'armored' ? 160 : type === 'van' ? 140 : 110;
    c = canvas(180, h, (ctx, W, H) => drawCar(ctx, W, H, type, color, front, night));
    cache.set(key, c);
  }
  return c;
}

export const carWorldW = (type) => VEHICLES[type].w;

const SCENERY_DRAW = {
  palm: [200, 340, (ctx, W, H, rng) => {
    ctx.strokeStyle = '#8a5a2b';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    const bend = (rng() - 0.5) * 50;
    ctx.beginPath();
    ctx.moveTo(W / 2, H);
    ctx.quadraticCurveTo(W / 2 + bend, H * 0.5, W / 2 + bend * 0.6, 70);
    ctx.stroke();
    const tx = W / 2 + bend * 0.6;
    ctx.strokeStyle = '#2f8f3a';
    ctx.lineWidth = 10;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(tx, 70);
      ctx.quadraticCurveTo(tx + Math.cos(a) * 60, 40 + Math.sin(a) * 20, tx + Math.cos(a) * 95, 80 + Math.abs(Math.sin(a)) * 30);
      ctx.stroke();
    }
  }],
  pine: [160, 320, (ctx, W, H) => {
    ctx.fillStyle = '#5b3a1e';
    ctx.fillRect(W / 2 - 10, H - 60, 20, 60);
    for (let i = 0; i < 4; i++) {
      const y = 20 + i * 60;
      const w = 40 + i * 22;
      poly(ctx, [W / 2, y, W / 2 + w, y + 90, W / 2 - w, y + 90], i % 2 ? '#1f5e2c' : '#256b33');
    }
  }],
  tree: [220, 260, (ctx, W, H, rng) => {
    ctx.fillStyle = '#5b3a1e';
    ctx.fillRect(W / 2 - 14, H - 110, 28, 110);
    const g = rng() < 0.5 ? '#3c8c3a' : '#4d9a35';
    for (const [x, y, r] of [[110, 90, 70], [60, 120, 50], [160, 120, 50], [110, 50, 50]]) {
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.15)';
    ctx.beginPath();
    ctx.arc(130, 130, 50, 0, Math.PI * 2);
    ctx.fill();
  }],
  bush: [140, 80, (ctx) => {
    for (const [x, y, r, c] of [[40, 50, 30, '#2e7d32'], [100, 50, 30, '#2e7d32'], [70, 36, 34, '#388e3c']]) {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }],
  rock: [160, 100, (ctx) => {
    poly(ctx, [10, 100, 30, 40, 80, 10, 130, 30, 155, 100], '#7d7466');
    poly(ctx, [30, 40, 80, 10, 90, 50, 40, 70], '#9a9182');
  }],
  cactus: [120, 220, (ctx) => {
    ctx.fillStyle = '#3f8a3a';
    roundRect(ctx, 46, 10, 28, 210, 14);
    ctx.fill();
    roundRect(ctx, 10, 70, 20, 70, 10);
    ctx.fill();
    roundRect(ctx, 10, 120, 50, 20, 10);
    ctx.fill();
    roundRect(ctx, 90, 50, 20, 70, 10);
    ctx.fill();
    roundRect(ctx, 64, 100, 46, 20, 10);
    ctx.fill();
  }],
  sign: [100, 170, (ctx, W, H, rng, dir) => {
    ctx.fillStyle = '#777';
    ctx.fillRect(W / 2 - 4, 60, 8, H - 60);
    ctx.save();
    ctx.translate(W / 2, 50);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#f2c500';
    ctx.fillRect(-32, -32, 64, 64);
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 4;
    ctx.strokeRect(-28, -28, 56, 56);
    ctx.restore();
    ctx.fillStyle = '#111';
    const d = dir || 1;
    poly(ctx, [W / 2 - d * 18, 40, W / 2 + d * 4, 40, W / 2 + d * 4, 30, W / 2 + d * 22, 50, W / 2 + d * 4, 70, W / 2 + d * 4, 60, W / 2 - d * 18, 60], '#111');
  }],
  billboard: [360, 230, (ctx, W, H, rng) => {
    ctx.fillStyle = '#555';
    ctx.fillRect(60, 120, 14, 110);
    ctx.fillRect(W - 74, 120, 14, 110);
    const msgs = [['ROAD CRASH', '#c0392b', '#f1c40f'], ['EAT DIRT', '#111', '#e67e22'], ['NO BRAKES', '#2c3e50', '#ecf0f1'], ['BIKE WEEK', '#8e44ad', '#f1c40f']];
    const [txt, bg, fg] = msgs[Math.floor(rng() * msgs.length)];
    ctx.fillStyle = bg;
    ctx.fillRect(4, 4, W - 8, 130);
    ctx.strokeStyle = '#ddd';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, W - 8, 130);
    ctx.fillStyle = fg;
    ctx.font = 'italic 900 54px Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(txt, W / 2, 92);
  }],
  house: [300, 200, (ctx, W, H, rng) => {
    const wall = ['#e8d8b8', '#c9dfe8', '#f0c8a0'][Math.floor(rng() * 3)];
    ctx.fillStyle = wall;
    ctx.fillRect(20, 80, W - 40, H - 80);
    poly(ctx, [0, 90, W / 2, 10, W, 90], '#8b3a2e');
    ctx.fillStyle = '#6b4226';
    ctx.fillRect(W / 2 - 20, H - 70, 40, 70);
    ctx.fillStyle = '#7fb6d9';
    ctx.fillRect(50, 110, 50, 40);
    ctx.fillRect(W - 100, 110, 50, 40);
  }],
  building: [280, 520, (ctx, W, H, rng, dir, night) => {
    const base = ['#3b3f58', '#4a4458', '#2f3d4a', '#55505f'][Math.floor(rng() * 4)];
    ctx.fillStyle = base;
    const top = 20 + Math.floor(rng() * 160);
    ctx.fillRect(0, top, W, H - top);
    for (let y = top + 20; y < H - 40; y += 34) {
      for (let x = 18; x < W - 30; x += 40) {
        const lit = rng() < (night ? 0.55 : 0.15);
        ctx.fillStyle = lit ? '#ffe28a' : '#1c2030';
        ctx.fillRect(x, y, 22, 20);
      }
    }
  }],
  lamp: [70, 360, (ctx, W, H, rng, dir, night) => {
    ctx.fillStyle = '#444';
    ctx.fillRect(W / 2 - 4, 30, 8, H - 30);
    ctx.fillRect(W / 2 - 30, 26, 34, 6);
    ctx.fillStyle = '#ffe9a8';
    ctx.fillRect(W / 2 - 34, 30, 18, 8);
    if (night) {
      const g = ctx.createRadialGradient(W / 2 - 25, 36, 2, W / 2 - 25, 36, 34);
      g.addColorStop(0, 'rgba(255,240,180,0.9)');
      g.addColorStop(1, 'rgba(255,240,180,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, 80);
    }
  }],
  pole: [30, 420, (ctx, W, H) => {
    for (let y = 0; y < H; y += 30) {
      ctx.fillStyle = (y / 30) % 2 ? '#eee' : '#c0392b';
      ctx.fillRect(0, y, W, 30);
    }
  }],
};

export function scenerySprite(sp, night) {
  const variant = sp.type === 'sign' ? sp.dir : sp.seed % 4;
  const key = `s|${sp.type}|${variant}|${night}`;
  let c = cache.get(key);
  if (!c) {
    const [w, h, draw] = SCENERY_DRAW[sp.type];
    const rng = makeRng(variant * 977 + 13);
    c = canvas(w, h, (ctx, W, H) => draw(ctx, W, H, rng, sp.dir, night));
    cache.set(key, c);
  }
  return c;
}

export const sceneryWorldW = (type) => SCENERY[type].w;

export function hillsLayer(colors, far, night, seed) {
  const key = `hills|${colors}|${far}|${night}`;
  let c = cache.get(key);
  if (c) return c;
  const rng = makeRng(seed);
  c = canvas(2048, 300, (ctx, W, H) => {
    const ridge = (color, base, amp, freq) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, H);
      const p1 = rng() * 10, p2 = rng() * 10;
      for (let x = 0; x <= W; x += 8) {
        const t = (x / W) * Math.PI * 2;
        const y = base - amp * (0.6 * Math.sin(t * freq + p1) + 0.4 * Math.sin(t * freq * 2.3 + p2));
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, H);
      ctx.fill();
    };
    ridge(far, 170, 70, 3);
    ridge(colors[0], 220, 40, 5);
    ridge(colors[1], 260, 25, 8);
    if (night) {
      for (let i = 0; i < 260; i++) {
        ctx.fillStyle = rng() < 0.5 ? '#ffe28a' : '#9fb4ff';
        ctx.fillRect(rng() * W, 200 + rng() * 100, 2, 2);
      }
    }
  });
  cache.set(key, c);
  return c;
}
