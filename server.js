import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import * as G from './shared/game.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || undefined;
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const STATIC_DIRS = { '/shared/': path.join(ROOT, 'shared'), '/': path.join(ROOT, 'public') };
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4' };
const TICK_MS = 1000 / 30;
const LOBBY_IDLE_MS = Number(process.env.LOBBY_IDLE_MS) || 20 * 60 * 1000;
const RACE_IDLE_MS = Number(process.env.RACE_IDLE_MS) || 60 * 1000;
const SWEEP_MS = Number(process.env.SWEEP_MS) || 15 * 1000;
const HEARTBEAT_MS = 10 * 1000;
const IDLE_ACTIONS = new Set(['config', 'start', 'toLobby', 'st', 'hit', 'pickup', 'finish', 'oil', 'use', 'smash', 'ped']);

function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/') pathname = '/index.html';
  const prefix = pathname.startsWith('/shared/') ? '/shared/' : '/';
  const base = STATIC_DIRS[prefix];
  const file = path.normalize(path.join(base, pathname.slice(prefix.length)));
  if (!file.startsWith(base)) {
    res.writeHead(403).end();
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404).end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

const server = http.createServer(serveStatic);
const wss = new WebSocketServer({ server, path: '/ws' });
const rooms = new Map();
let nextId = 1;

const ROOM_CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/;

function roomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function send(ws, msg) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function broadcast(room, msg) {
  const data = JSON.stringify(msg);
  for (const p of room.players.values()) if (p.ws.readyState === p.ws.OPEN) p.ws.send(data);
}

function lobbyState(room) {
  return {
    t: 'lobby',
    roomId: room.id,
    hostId: room.hostId,
    phase: room.phase,
    config: room.config,
    players: [...room.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color, cash: p.cash, wins: p.wins })),
  };
}

function cleanName(name) {
  return String(name || '').replace(/[^\p{L}\p{N} _\-.]/gu, '').trim().slice(0, 14) || 'Rider';
}

function addPlayer(room, ws, name) {
  const used = new Set([...room.players.values()].map((p) => p.color));
  const color = G.RIDER_COLORS.find((c) => !used.has(c)) || G.RIDER_COLORS[0];
  const p = { id: ws.id, ws, name: cleanName(name), color, cash: 0, wins: 0, rider: null };
  room.players.set(ws.id, p);
  ws.roomId = room.id;
  send(ws, { t: 'joined', you: ws.id, roomId: room.id });
  broadcast(room, lobbyState(room));
}

function closeRoom(room, reason) {
  stopRace(room);
  rooms.delete(room.id);
  for (const p of room.players.values()) {
    p.ws.roomId = null;
    send(p.ws, { t: 'closed', reason });
  }
  room.players.clear();
  console.log(`room ${room.id} closed (${reason}); ${rooms.size} open`);
}

function leave(ws) {
  const room = rooms.get(ws.roomId);
  if (!room) return;
  const p = room.players.get(ws.id);
  room.players.delete(ws.id);
  ws.roomId = null;
  if (room.players.size === 0) return closeRoom(room, 'everyone left');
  if (room.hostId === ws.id) return closeRoom(room, `${p?.name || 'The host'} (host) left, so the room was closed`);
  if (room.phase === 'race' && p) broadcast(room, { t: 'feed', msg: `${p.name} left the race` });
  broadcast(room, lobbyState(room));
}

function sweepIdleRooms() {
  const now = Date.now();
  for (const room of [...rooms.values()]) {
    const racing = room.phase === 'race';
    if (now - room.lastActive < (racing ? RACE_IDLE_MS : LOBBY_IDLE_MS)) continue;
    closeRoom(room, racing ? 'Nobody was riding, so the race was closed' : 'Room closed after being idle too long');
  }
}

function startRace(room) {
  const cfg = room.config;
  const seed = (Math.random() * 2 ** 31) >>> 0;
  const track = G.buildTrack(seed, cfg.theme, cfg.length);
  const traffic = G.makeTraffic(track);
  const humans = [...room.players.values()];
  const botCount = G.clamp(cfg.bots | 0, 0, G.MAX_BOTS);
  const names = [...G.BOT_NAMES].sort(() => Math.random() - 0.5);

  const roster = [];
  const bots = [];
  for (let i = 0; i < botCount; i++) {
    const b = G.newRider(`b${i}`, 0, 0);
    b.bot = true;
    b.name = names[i];
    b.color = G.BOT_COLORS[i % G.BOT_COLORS.length];
    b.skill = 0.86 + Math.random() * 0.12;
    b.topSpeed = G.MAX_SPEED * 1.04;
    b.aggro = 0.4 + Math.random() * 0.6;
    b.weapon = Math.random() < 0.25 ? G.WEAPON_TYPES[Math.floor(Math.random() * G.WEAPON_TYPES.length)] : 'none';
    b.laneX = (Math.random() - 0.3) * 1.1;
    b.thinkCd = 0;
    bots.push(b);
  }
  const order = [...bots, ...humans];
  const grid = {};
  order.forEach((r, i) => {
    const row = Math.floor(i / 3);
    const col = i % 3;
    const z = track.startZ - G.SEG * (2 + row * 3);
    const x = [-0.5, 0, 0.5][col];
    grid[r.id] = { z, x };
    if (r.bot) {
      r.z = z;
      r.x = x;
    }
    roster.push({ id: r.id, name: r.name, color: r.color, bot: !!r.bot });
  });
  const cops = [{ id: G.COP.id, role: 'chase', cop: true, active: false, nextT: G.COP.firstSpawn }];
  const patrols = Math.round((humans.length + botCount) / 2);
  for (let i = 1; i <= patrols; i++) cops.push({ id: `cop${i}`, role: 'patrol', cop: true, active: false, nextT: G.PATROL.firstSpawn + (i - 1) * G.PATROL.stagger });
  for (const c of cops) roster.push({ id: c.id, name: G.COP.name, color: G.COP.color, bot: true, cop: true });
  for (const h of humans) {
    h.rider = G.newRider(h.id, grid[h.id].z, grid[h.id].x);
    h.rider.name = h.name;
  }

  stopRace(room);
  room.phase = 'race';
  room.race = {
    seed, track, traffic, bots, roster,
    startAt: Date.now() + G.COUNTDOWN * 1000,
    firstFinish: 0,
    endAt: 0,
    pickupUntil: new Map(),
    slicks: [],
    nextSlickId: 0,
    missiles: [],
    nextMissileId: 0,
    pedUntil: new Map(),
    cops,
    armors: Array.from({ length: Math.max(1, Math.round((humans.length + botCount) / 3)) }, (_, i) => ({ id: `armor${i}`, active: false, nextT: G.ARMOR.firstSpawn + i * G.ARMOR.stagger })),
    bullets: [],
    lastTick: Date.now(),
  };
  room.race.timer = setInterval(() => tick(room), TICK_MS);
  broadcast(room, { t: 'start', seed, config: cfg, startAt: room.race.startAt, roster, grid });
}

function stopRace(room) {
  if (room.race?.timer) clearInterval(room.race.timer);
  if (room.race) room.race.timer = null;
}

function allRiders(room) {
  const list = [...room.race.bots];
  for (const p of room.players.values()) if (p.rider) list.push(p.rider);
  return list;
}

function nameOf(room, id) {
  const p = room.players.get(id);
  if (p) return p.name;
  if (G.isCop(id)) return G.COP.name;
  if (G.isArmor(id)) return G.ARMOR.name;
  return room.race?.bots.find((b) => b.id === id)?.name || '???';
}

function avoidTraffic(b, race, tx, target) {
  for (const c of (race.liveTraffic || race.traffic).cars) {
    if (c.dead || b.shieldT > 0) continue;
    const dz = c.z - b.z;
    const look = c.oncoming ? G.SEG * 45 : G.SEG * 18;
    if (dz < -G.SEG || dz > look) continue;
    const inPath = Math.abs(c.x - b.x) < c.half + G.RIDER_HALF_W + 0.06;
    const closing = b.speed - c.v;
    if (inPath && closing > 0 && dz > 0) {
      const impactIn = dz / closing;
      const big = c.h > G.VEHICLES.van.h;
      if (impactIn > (big ? 0.25 : 0.1) && impactIn < (big ? 0.6 : 0.35)) b.jumpWish = big ? 'big' : 'hop';
    }
    if (inPath || Math.abs(c.x - tx) < c.half + 0.14) {
      tx = c.x > 0 ? c.x - c.half - 0.22 : c.x + c.half + 0.22;
      if (inPath && !c.oncoming && dz < G.SEG * 9) target = Math.min(target, c.v * 0.95);
    }
  }
  return [tx, target];
}

function steerToward(input, r, tx, target) {
  if (r.jumpWish && G.startJump(r)) r.jumpBigWish = r.jumpWish === 'big';
  r.jumpWish = null;
  input.jump = r.alt > 0 && !!r.jumpBigWish;
  if (r.speed > target) input.up = false;
  if (r.speed > target * 1.08) input.down = true;
  const err = tx - r.x;
  if (err > 0.03) input.right = true;
  else if (err < -0.03) input.left = true;
  return input;
}

const pedAvailable = (race, id) => (race.pedUntil.get(id) || 0) <= Date.now();

function claimPedestrian(room, rider, ped) {
  const race = room.race;
  if (!pedAvailable(race, ped.id)) return false;
  const until = Date.now() + G.PED.respawn * 1000;
  race.pedUntil.set(ped.id, until);
  broadcast(room, { t: 'pedHit', id: ped.id, until, by: rider.id, x: G.pedPos(ped, (Date.now() - race.startAt) / 1000).x });
  if (isHuman(room, rider.id)) broadcast(room, { t: 'feed', msg: `${nameOf(room, rider.id)} ran over a pedestrian!` });
  return true;
}

function avoidPedestrians(b, race, tx, t) {
  for (const p of race.track.peds) {
    const dz = p.z - b.z;
    if (dz < 0 || dz > G.SEG * 14 || !pedAvailable(race, p.id) || Math.random() < 0.15) continue;
    const px = G.pedPos(p, t + dz / Math.max(1, b.speed)).x;
    if (Math.abs(px - tx) < 0.22) tx = px > tx ? px - 0.3 : px + 0.3;
  }
  return tx;
}

const pickupAvailable = (race, id) => (race.pickupUntil.get(id) || 0) <= Date.now();

function claimPickup(room, rider, pickup) {
  const race = room.race;
  if (!pickupAvailable(race, pickup.id)) return false;
  const until = Date.now() + (pickup.type === 'box' ? G.BOX_ROW.respawn : G.PICKUP_RESPAWN) * 1000;
  race.pickupUntil.set(pickup.id, until);
  if (pickup.type === 'box') {
    rider.item = G.randomItem();
  } else if (G.ITEMS.includes(pickup.type)) {
    rider.item = pickup.type;
  } else {
    rider.weapon = pickup.type;
    rider.weaponHits = 0;
  }
  broadcast(room, { t: 'picked', id: pickup.id, until, by: rider.id });
  return true;
}


function dropOil(room, rider) {
  if (rider.item !== 'oil' || rider.state !== 'riding') return;
  rider.item = null;
  const race = room.race;
  const slick = { id: race.nextSlickId++, z: rider.z - G.OIL.behind, x: rider.x, until: Date.now() + G.OIL.life * 1000, by: rider.id, hit: new Set() };
  race.slicks.push(slick);
  broadcast(room, { t: 'slick', id: slick.id, z: Math.round(slick.z), x: slick.x, until: slick.until, by: slick.by });
}

function useItem(room, rider) {
  const item = rider.item;
  if (item === 'oil') dropOil(room, rider);
  else if (item === 'missile') fireMissile(room, rider);
  else if (item === 'minigun') fireBullet(room, rider);
  else if (item === 'shield' && rider.state === 'riding') {
    rider.item = null;
    if (rider.bot) rider.shieldT = G.SHIELD.time;
    broadcast(room, { t: 'used', by: rider.id, item });
  }
}

function fireBullet(room, rider) {
  const now = Date.now();
  if (rider.state !== 'riding' || now < (rider.gunAt || 0)) return;
  rider.gunAt = now + G.GUN.rate * 1000 * 0.9;
  room.race.bullets.push({ by: rider.id, z: rider.z + G.SEG * 0.4, x: rider.x, speed: rider.speed + G.GUN.speed, dist: 0 });
}

function stepBullets(room, dt, view) {
  const race = room.race;
  const targets = [...view, ...race.cops.filter((c) => c.active)];
  race.bullets = race.bullets.filter((b) => {
    const z0 = b.z;
    b.z += b.speed * dt;
    b.dist += b.speed * dt;
    for (const r of targets) {
      if (r.id === b.by || r.state !== 'riding' || r.fin || (r.alt || 0) > 200) continue;
      if (r.z < z0 - G.SEG * 0.3 || r.z > b.z) continue;
      const half = r.armor ? G.VEHICLES.armored.w / G.ROAD_W / 2 : G.GUN.half;
      if (Math.abs(r.x - b.x) > half) continue;
      if (r.armor) {
        r.armor.hp -= G.GUN.dmg;
        broadcast(room, { t: 'fx', target: r.id, from: b.by, dmg: G.GUN.dmg, crit: 0, rev: 0, w: 'bullet', side: 1 });
        if (r.armor.hp <= 0) destroyArmor(room, r.armor, b.by);
      } else {
        hitRider(room, { id: b.by, weapon: 'bullet' }, r.id, r.x > b.x ? 1 : -1);
      }
      return false;
    }
    return b.dist < G.GUN.range;
  });
}

function smashCar(room, rider, carId) {
  const car = room.race.traffic.cars[carId];
  if (!car || car.dead) return;
  car.deadUntil = Date.now() + 20000;
  car.dead = true;
  broadcast(room, { t: 'carBoom', id: carId, until: car.deadUntil, z: Math.round(car.z), x: car.x, by: rider.id });
}

function shieldRams(room, view) {
  for (const s of view) {
    if (!(s.shieldT > 0) || s.state !== 'riding') continue;
    const victims = [...view, ...room.race.cops.filter((c) => c.active)];
    for (const v of victims) {
      if (v.id === s.id || v.state !== 'riding' || v.invuln > 0 || v.shieldT > 0 || G.isAirborne(v)) continue;
      if (Math.abs(v.z - s.z) > G.RIDER_LEN || Math.abs(v.x - s.x) > G.RIDER_HALF_W * 2.2) continue;
      const p = room.players.get(v.id);
      if (p) {
        if ((v.rammedAt || 0) > Date.now() - 1500) continue;
        riderOf(room, v.id).rammedAt = Date.now();
        send(p.ws, { t: 'rammed', from: s.id, fromName: nameOf(room, s.id) });
        continue;
      }
      const npc = riderOf(room, v.id);
      if (npc && G.crash(npc, 0.2)) {
        broadcast(room, { t: 'boom', id: -1, by: s.id, tg: v.id, z: Math.round(npc.z), x: npc.x, dmg: 0 });
        if (isHuman(room, s.id)) broadcast(room, { t: 'feed', msg: `${nameOf(room, s.id)} shield-rammed ${nameOf(room, v.id)}!` });
      }
    }
  }
}

function botItems(room, b, view) {
  const race = room.race;
  if (!b.item || b.state !== 'riding') return;
  if (b.item === 'shield') {
    const threat = race.missiles.some((m) => m.tg === b.id && b.z - m.z < G.SEG * 6) || race.armors.some((a) => a.active && a.phase === 'brake' && a.z - b.z < G.SEG * 6 && a.z > b.z);
    if (threat || Math.random() < 0.002) useItem(room, b);
  } else if (b.item === 'minigun') {
    if (view.some((o) => o.id !== b.id && o.state === 'riding' && o.z > b.z && o.z - b.z < G.SEG * 25 && Math.abs(o.x - b.x) < 0.08)) useItem(room, b);
  }
}

function retarget(room, m, fromZ, view) {
  const tg = G.missileTarget(fromZ, view, (id) => id === m.by || m.dodged.has(id));
  m.tg = tg ? tg.id : null;
  m.botDodge = Math.random() < 0.55;
  if (tg) broadcast(room, { t: 'lock', id: m.id, by: m.by, tg: m.tg });
  return tg;
}

function fireMissile(room, rider) {
  const race = room.race;
  if (rider.item !== 'missile' || rider.state !== 'riding') return false;
  const m = { id: race.nextMissileId++, by: rider.id, z: rider.z + G.MISSILE.lead, x: rider.x, speed: rider.speed, born: Date.now(), dodged: new Set(), tg: null };
  if (!retarget(room, m, rider.z, missileView(room))) return false;
  rider.item = null;
  race.missiles.push(m);
  if (isHuman(room, rider.id) || isHuman(room, m.tg)) broadcast(room, { t: 'feed', msg: `${nameOf(room, rider.id)} fired a missile at ${nameOf(room, m.tg)}` });
  return true;
}

function missileView(room) {
  const now = Date.now();
  const view = allRiders(room).map((r) => {
    if (r.bot) return r;
    const age = G.clamp((now - (r.ts || now)) / 1000, 0, 0.3);
    return { ...r, z: r.z + r.speed * age, alt: G.predictAlt(r.alt, r.vy, age) };
  });
  for (const a of room.race.armors) if (a.active) view.push({ id: a.id, armor: a, z: a.z, x: a.x, speed: a.v, state: 'riding', alt: 0 });
  return view;
}

function stepMissiles(room, dt, view) {
  const race = room.race;
  const now = Date.now();
  race.missiles = race.missiles.filter((m) => {
    if (now - m.born > G.MISSILE.life * 1000) return false;
    let tg = m.tg && view.find((r) => r.id === m.tg);
    if (!tg || tg.state !== 'riding' || tg.fin) tg = retarget(room, m, m.z, view);
    if (tg) m.speed = tg.speed + (tg.z - m.z > G.MISSILE.near ? G.MISSILE.cruise : G.MISSILE.closing);
    m.z += m.speed * dt;
    if (!tg) {
      m.lostAt ||= now;
      return now - m.lostAt < 1500;
    }
    m.lostAt = 0;
    m.x += G.clamp(tg.x - m.x, -G.MISSILE.turn * dt, G.MISSILE.turn * dt);
    const bot = race.bots.find((b) => b.id === tg.id);
    if (bot && m.botDodge && !bot.alt) {
      const eta = (bot.z - m.z) / G.MISSILE.closing;
      if (eta > 0.08 && eta < 0.3) G.startJump(bot);
    }
    if (m.z < tg.z) return true;
    if (G.dodgesMissile(tg)) {
      m.dodged.add(tg.id);
      broadcast(room, { t: 'dodge', id: m.id, by: tg.id });
      if (isHuman(room, tg.id)) broadcast(room, { t: 'feed', msg: `${nameOf(room, tg.id)} dodged ${nameOf(room, m.by)}'s missile!` });
      retarget(room, m, tg.z, view);
      return true;
    }
    explodeMissile(room, m, tg);
    return false;
  });
}

function explodeMissile(room, m, tg) {
  broadcast(room, { t: 'boom', id: m.id, by: m.by, tg: tg.id, z: Math.round(tg.z), x: tg.x, dmg: G.MISSILE.dmg });
  if (tg.armor) return destroyArmor(room, tg.armor, m.by);
  const p = room.players.get(tg.id);
  if (p) {
    send(p.ws, { t: 'missileHit', from: m.by, fromName: nameOf(room, m.by) });
    return;
  }
  const bot = room.race.bots.find((b) => b.id === tg.id);
  if (!bot) return;
  const weapon = bot.weapon;
  const res = G.missileHit(bot);
  if (res === 'ko') {
    bot.weapon = 'none';
    onKnockout(room, bot.id, m.by, weapon);
  } else if (res && isHuman(room, m.by)) {
    broadcast(room, { t: 'feed', msg: `${nameOf(room, m.by)} blew up ${bot.name}!` });
  }
}

function markSlip(room, slick, rider) {
  slick.hit.add(rider.id);
  if (isHuman(room, slick.by) || isHuman(room, rider.id)) broadcast(room, { t: 'feed', msg: `${nameOf(room, rider.id)} slipped on ${nameOf(room, slick.by)}'s oil` });
}

function npcSlips(room, rider) {
  const slick = G.findSlick(rider, room.race.slicks, (s) => s.hit.has(rider.id));
  if (!slick) return;
  G.slip(rider, slick.by);
  markSlip(room, slick, rider);
}

function riderOf(room, id) {
  if (G.isCop(id)) return room.race.cops.find((c) => c.id === id) || null;
  return room.players.get(id)?.rider || room.race.bots.find((b) => b.id === id) || null;
}

function setRevenge(room, victimId, attackerId) {
  if (!attackerId || G.isCop(attackerId) || G.isCop(victimId)) return;
  const victim = riderOf(room, victimId);
  const attacker = riderOf(room, attackerId);
  if (attacker && attacker.revengeOn === victimId) {
    attacker.revengeOn = null;
    const ap = room.players.get(attackerId);
    if (ap) send(ap.ws, { t: 'revenge', on: null });
  }
  if (!victim) return;
  victim.revengeOn = attackerId;
  victim.revengeHits = G.REVENGE.hits;
  const vp = room.players.get(victimId);
  if (vp) send(vp.ws, { t: 'revenge', on: attackerId, name: nameOf(room, attackerId) });
}

function revengeMult(room, attackerId, targetId) {
  const r = riderOf(room, attackerId);
  if (!r || r.revengeOn !== targetId || !(r.revengeHits > 0)) return 1;
  r.revengeHits--;
  if (r.revengeHits <= 0) r.revengeOn = null;
  return G.REVENGE.mult;
}

function botThink(b, room, riders, t) {
  const input = { up: true, down: false, left: false, right: false };
  if (b.state !== 'riding') return input;
  if (b.fin) return { down: true };
  const race = room.race;
  const humans = riders.filter((r) => !r.bot);
  let target = b.skill * G.MAX_SPEED;
  if (humans.length) {
    const lead = Math.max(...humans.map((h) => h.z));
    const last = Math.min(...humans.map((h) => h.z));
    if (b.z > lead + G.SEG * 80) target *= 0.84;
    else if (b.z < last - G.SEG * 50) target = G.MAX_SPEED * 1.04;
  }

  b.thinkCd -= 1 / 30;
  if (b.thinkCd <= 0) {
    b.thinkCd = 2 + Math.random() * 4;
    if (Math.random() < 0.4) b.laneX = (Math.random() - 0.4) * 1.2;
  }
  let tx = b.laneX;

  let foe = null;
  let foeD = Infinity;
  for (const o of riders) {
    if (o.id === b.id || o.state !== 'riding') continue;
    const dz = Math.abs(o.z - b.z);
    if (dz > G.SEG * 4) continue;
    const score = dz / G.SEG + Math.abs(o.x - b.x) * 6 - (o.bot ? 0 : 3) - (o.id === b.revengeOn ? 6 : 0);
    if (score < foeD) {
      foeD = score;
      foe = o;
    }
  }
  if (foe && Math.random() < b.aggro) {
    const side = foe.x >= b.x ? 1 : -1;
    const dz = foe.z - b.z;
    if (Math.abs(dz) < G.SEG * 3) {
      tx = foe.x - side * 0.2;
      if (dz > G.SEG * 0.6) target = G.MAX_SPEED * 1.04;
      else target = Math.min(target, Math.max(target * 0.75, foe.speed));
    }
    const d = (foe.x - b.x) * side;
    const reach = G.WEAPONS[b.weapon].reach;
    if (Math.abs(dz) < G.SEG * 1.2 && d > 0.04 && d < reach && Math.random() < 0.08 * b.aggro + 0.02) {
      G.startAttack(b, side);
    }
  }

  if (b.weapon === 'none' || b.weapon === 'club') {
    for (const p of race.track.pickups) {
      const dz = p.z - b.z;
      if (dz < 0 || dz > G.SEG * 30 || p.type === b.weapon || !pickupAvailable(race, p.id)) continue;
      if (Math.abs(p.x - b.x) < 0.7) tx = p.x;
      break;
    }
  }

  tx = avoidPedestrians(b, race, tx, t);
  [tx, target] = avoidTraffic(b, race, tx, target);

  tx = G.clamp(tx, -0.85, 0.85);
  target = Math.min(target, G.safeCurveRatio(race.track, b.z) * G.MAX_SPEED);
  return steerToward(input, b, tx, target);
}

function raceLeader(view, currentId) {
  let lead = null;
  for (const r of view) if (!r.cop && !r.fin && (!lead || r.z > lead.z)) lead = r;
  const current = view.find((r) => r.id === currentId && !r.fin);
  if (current && lead && lead.z - current.z < G.SEG * 5) return current;
  return lead;
}

function notifyCopTarget(room, id) {
  const p = room.players.get(id);
  if (p) send(p.ws, { t: 'cop' });
}

function copThink(cop, target, race) {
  const input = { up: true };
  const dz = target.z - cop.z;
  let speed;
  if (dz > G.SEG * 1.5) speed = G.COP.topSpeed;
  else if (dz < -G.SEG * 0.6) speed = target.speed * 0.85;
  else speed = Math.max(0, target.speed + (dz / G.SEG) * 600);
  const side = cop.x <= target.x ? -1 : 1;
  let tx = target.x + side * 0.2;
  if (Math.abs(tx) > 0.9) tx = target.x - side * 0.2;
  [tx, speed] = avoidTraffic(cop, race, tx, speed);
  tx = G.clamp(tx, -0.9, 0.9);
  speed = Math.min(speed, G.safeCurveRatio(race.track, cop.z) * G.COP.topSpeed);
  const gap = Math.abs(target.x - cop.x);
  if (Math.abs(dz) < G.SEG * 1.2 && gap > 0.04 && gap < G.WEAPONS.baton.reach && Math.random() < 0.2 && Date.now() >= (cop.strikeAt || 0)) {
    if (G.startAttack(cop, target.x > cop.x ? 1 : -1)) cop.strikeAt = Date.now() + G.COP.strikeDelay * 1000;
  }
  return steerToward(input, cop, tx, speed);
}

const raceT = (race) => (Date.now() - race.startAt) / 1000;

function despawnCop(room, cop, t, msg) {
  cop.active = false;
  cop.nextT = cop.role === 'chase'
    ? t + G.COP.respawnMin + Math.random() * (G.COP.respawnMax - G.COP.respawnMin)
    : t + G.PATROL.respawnMin + Math.random() * (G.PATROL.respawnMax - G.PATROL.respawnMin);
  if (msg) broadcast(room, { t: 'feed', msg });
}

function pickPatrolTarget(race, view, cop, near) {
  const taken = new Set(race.cops.filter((c) => c.active && c !== cop).map((c) => c.targetId));
  let pool = view.filter((r) => !r.cop && !r.fin && r.state === 'riding' && r.z > race.track.startZ + G.SEG * 20);
  if (near) pool = pool.filter((r) => Math.abs(r.z - near.z) < G.SEG * 40);
  const free = pool.filter((r) => !taken.has(r.id));
  const list = free.length ? free : pool;
  return list.length ? list[Math.floor(Math.random() * list.length)] : null;
}

function spawnCop(room, cop, target, t) {
  const race = room.race;
  const behind = cop.role === 'chase' || Math.random() < 0.6;
  const z = behind ? Math.max(race.track.startZ, target.z - G.SEG * 30) : Math.min(race.track.finishZ - G.SEG * 20, target.z + G.SEG * 25);
  Object.assign(cop, G.newRider(cop.id, z, target.x > 0 ? -0.4 : 0.4), {
    cop: true, active: true, weapon: 'baton', health: G.COP.health, maxHealth: G.COP.health, topSpeed: G.COP.topSpeed, steerMul: G.COP.steerMul, accelMul: G.COP.accelMul,
    speed: behind ? target.speed : target.speed * 0.6, targetId: target.id, name: G.COP.name, chaseUntil: t + G.PATROL.chaseTime,
  });
  if (cop.role === 'chase' || isHuman(room, target.id)) broadcast(room, { t: 'feed', msg: `A cop is chasing ${nameOf(room, target.id)}!` });
  notifyCopTarget(room, target.id);
}

function manageCops(room, t, dt, view, traffic) {
  const race = room.race;
  for (const cop of race.cops) {
    let target;
    if (cop.role === 'chase') {
      target = raceLeader(view, cop.active ? cop.targetId : null);
    } else {
      target = cop.active ? view.find((r) => r.id === cop.targetId && !r.fin) : null;
      if (cop.active && (!target || t > cop.chaseUntil)) {
        target = pickPatrolTarget(race, view, cop, cop);
        if (target) {
          cop.chaseUntil = t + G.PATROL.chaseTime;
          if (target.id !== cop.targetId) {
            cop.targetId = target.id;
            notifyCopTarget(room, target.id);
          }
        }
      }
    }
    if (!cop.active) {
      if (t < cop.nextT) continue;
      if (cop.role !== 'chase') target = pickPatrolTarget(race, view, cop);
      if (target) spawnCop(room, cop, target, t);
      continue;
    }
    if (!target) {
      despawnCop(room, cop, t);
      continue;
    }
    if (cop.state === 'crashed' && cop.crashT < G.CRASH_TIME * 0.35) {
      despawnCop(room, cop, t);
      continue;
    }
    if (Math.abs(cop.z - target.z) > G.SEG * 90) {
      despawnCop(room, cop, t, cop.role === 'chase' && cop.z < target.z ? `${nameOf(room, target.id)} lost the cop` : null);
      continue;
    }
    if (target.id !== cop.targetId) {
      cop.targetId = target.id;
      notifyCopTarget(room, target.id);
    }
    const pusher = cop.lastHitBy;
    const res = G.stepRider(cop, cop.state === 'riding' ? copThink(cop, target, race) : {}, dt, race.track, traffic);
    npcSlips(room, cop);
    if (res && isHuman(room, pusher)) broadcast(room, { t: 'feed', msg: crashMessage(room, 'The cop', res, pusher) });
    G.separateRiders(cop, view);
    const victim = G.resolveAttack(cop, [target]);
    if (victim) hitRider(room, cop, victim.id, cop.atkSide);
  }
}

function spawnArmor(room, a, view) {
  const race = room.race;
  const taken = new Set(race.armors.filter((o) => o.active && o !== a).map((o) => o.targetId));
  const pool = view.filter((r) => !r.cop && !r.fin && r.state === 'riding' && !taken.has(r.id) && r.z > race.track.startZ + G.SEG * 40 && r.z < race.track.finishZ - G.SEG * 200);
  if (!pool.length) return;
  const tg = pool[Math.floor(Math.random() * pool.length)];
  Object.assign(a, {
    active: true, targetId: tg.id, phase: 'wait', timer: 0, cycles: 0, hp: G.ARMOR.health,
    z: tg.z + G.ARMOR.waitAhead, x: G.clamp(tg.x, -0.6, 0.6), v: Math.max(0, tg.speed - G.ARMOR.waitClose), side: tg.x > 0 ? -1 : 1,
  });
  if (isHuman(room, tg.id)) {
    broadcast(room, { t: 'feed', msg: `An armored car is waiting for ${nameOf(room, tg.id)}!` });
    send(room.players.get(tg.id).ws, { t: 'armor' });
  }
}

function endArmor(a, t, delay) {
  a.active = false;
  a.nextT = t + delay;
}

function manageArmor(room, a, t, dt, view) {
  const race = room.race;
  const A = G.ARMOR;
  if (!a.active) {
    if (t >= a.nextT) spawnArmor(room, a, view);
    return;
  }
  const tg = view.find((r) => r.id === a.targetId);
  const respawn = A.respawnMin + Math.random() * (A.respawnMax - A.respawnMin);
  if (!tg || tg.fin || a.z > race.track.finishZ - G.SEG * 15) return endArmor(a, t, respawn);
  if (tg.state === 'crashed' && a.phase !== 'leave') {
    a.phase = 'leave';
    a.timer = A.leaveTime;
    if (isHuman(room, tg.id)) broadcast(room, { t: 'feed', msg: `The armored car stopped ${nameOf(room, tg.id)}` });
  }
  const dz = a.z - tg.z;
  const holdSpeed = () => tg.speed + G.clamp(((A.lead - dz) / G.SEG) * 900, -4000, 4000);
  const steer = (tx, rate) => (a.x += G.clamp(tx - a.x, -rate * dt, rate * dt));
  a.timer -= dt;
  switch (a.phase) {
    case 'wait':
      a.v = Math.max(0, tg.speed - A.waitClose);
      steer(tg.x, A.turn);
      if (dz < -G.SEG) a.phase = 'approach';
      else if (dz <= A.lead) {
        a.phase = 'hold';
        a.timer = A.holdMin + Math.random() * (A.holdMax - A.holdMin);
      }
      break;
    case 'approach':
      a.v = Math.max(a.v - G.MAX_SPEED * 0.5 * dt, tg.speed + A.passSpeed * (dz < A.lead - G.SEG * 3 ? 1 : 0.3));
      steer(dz > G.SEG * 1.5 ? tg.x : G.clamp(tg.x + a.side * A.passX, -0.75, 0.75), 1.2);
      if (dz >= A.lead) {
        a.phase = 'hold';
        a.timer = A.holdMin + Math.random() * (A.holdMax - A.holdMin);
      }
      break;
    case 'hold':
    case 'warn':
      a.v = holdSpeed();
      steer(tg.x, a.phase === 'warn' ? A.turn * 0.6 : A.turn);
      if (dz < -G.SEG) a.phase = 'approach';
      else if (a.timer <= 0 && a.phase === 'hold') {
        a.phase = 'warn';
        a.timer = A.warn;
      } else if (a.timer <= 0) {
        a.phase = 'brake';
        a.timer = A.brakeTime;
        a.brakeFloor = a.v * A.brakeTo;
      }
      break;
    case 'brake':
      a.v = Math.max(a.brakeFloor, a.v - A.brakeDecel * dt);
      if (a.timer <= 0) {
        a.cycles++;
        a.side = tg.x > a.x ? -1 : 1;
        a.phase = a.cycles >= A.cycles ? 'leave' : 'approach';
        a.timer = A.leaveTime;
        if (a.phase === 'approach') a.v = Math.max(a.v, tg.speed * 0.8);
      }
      break;
    case 'leave':
      a.v = Math.min(G.MAX_SPEED * 1.6, a.v + G.MAX_SPEED * 0.8 * dt);
      if (a.timer <= 0 || dz > G.SEG * 120) return endArmor(a, t, respawn);
      break;
  }
  a.x = G.clamp(a.x, -0.75, 0.75);
  a.z += a.v * dt;
  if (dz < -G.SEG * 60) return endArmor(a, t, respawn);
}

function destroyArmor(room, a, byId) {
  if (!a.active) return;
  endArmor(a, raceT(room.race), G.ARMOR.killRespawn);
  broadcast(room, { t: 'boom', id: -1, by: byId, tg: a.id, z: Math.round(a.z), x: a.x, dmg: 0 });
  const p = room.players.get(byId);
  if (p) {
    p.cash += G.ARMOR.bounty;
    send(p.ws, { t: 'bounty', amount: G.ARMOR.bounty, what: 'armor' });
  }
  broadcast(room, { t: 'feed', msg: `${nameOf(room, byId)} blew up the armored car!${p ? ` +$${G.ARMOR.bounty}` : ''}` });
}

const armorState = (a) => ({ id: a.id, z: Math.round(a.z), x: Math.round(a.x * 1000) / 1000, v: Math.round(a.v), ph: a.phase, tm: Math.round(Math.max(0, a.timer) * 100) / 100, tg: a.targetId, hp: a.hp });

const isHuman = (room, id) => !!id && room.players.has(id);

function onKnockout(room, victimId, attackerId, victimWeapon) {
  setRevenge(room, victimId, attackerId);
  const victimName = nameOf(room, victimId);
  const attackerName = nameOf(room, attackerId);
  let msg = `${attackerName} knocked out ${victimName}`;
  if (victimWeapon && victimWeapon !== 'none' && !G.isCop(attackerId)) {
    msg += ` and stole a ${victimWeapon}`;
    const ap = room.players.get(attackerId);
    if (ap) {
      send(ap.ws, { t: 'loot', weapon: victimWeapon, from: victimName });
      if (ap.rider) ap.rider.weapon = victimWeapon;
    } else {
      const ab = room.race.bots.find((b) => b.id === attackerId);
      if (ab) {
        ab.weapon = victimWeapon;
        ab.weaponHits = 0;
      }
    }
  }
  if (isHuman(room, victimId) || isHuman(room, attackerId)) broadcast(room, { t: 'feed', msg });
}

function hitFx(room, attacker, victim, weapon, side, mult) {
  const dmg = G.hitDamage(victim, weapon, mult);
  broadcast(room, { t: 'fx', target: victim.id, from: attacker.id, dmg: Math.round(dmg), crit: victim.stamina > 0 ? 0 : 1, rev: mult > 1 ? 1 : 0, w: weapon, side });
}

function applyNpcHit(room, attacker, npc, weapon, side, mult) {
  const fx = npc.state === 'riding' && !(npc.invuln > 0) && !G.isAirborne(npc);
  if (fx) hitFx(room, attacker, npc, weapon, side, mult);
  return G.applyHit(npc, weapon, side, attacker.id, mult);
}

function hitRider(room, attacker, targetId, side) {
  const weapon = G.WEAPONS[attacker.weapon] ? attacker.weapon : 'none';
  if (attacker.bot) G.wearWeapon(attacker);
  const mult = revengeMult(room, attacker.id, targetId);
  const cop = G.isCop(targetId) && room.race.cops.find((c) => c.id === targetId);
  if (cop) {
    if (cop.active && applyNpcHit(room, attacker, cop, weapon, side, 1) === 'ko') {
      const p = room.players.get(attacker.id);
      if (p) {
        p.cash += G.COP.bounty;
        send(p.ws, { t: 'bounty', amount: G.COP.bounty });
      }
      broadcast(room, { t: 'feed', msg: `${nameOf(room, attacker.id)} took down the cop!${p ? ` +$${G.COP.bounty}` : ''}` });
    }
    return;
  }
  const bot = room.race.bots.find((b) => b.id === targetId);
  if (bot) {
    const botWeapon = bot.weapon;
    if (applyNpcHit(room, attacker, bot, weapon, side, mult) === 'ko') {
      bot.weapon = 'none';
      onKnockout(room, bot.id, attacker.id, botWeapon);
    }
    return;
  }
  const p = room.players.get(targetId);
  if (!p) return;
  send(p.ws, { t: 'hit', from: attacker.id, fromName: nameOf(room, attacker.id), side, weapon, mult });
  const v = p.rider;
  if (v && v.state === 'riding' && !(v.invuln > 0) && !G.isAirborne(v)) hitFx(room, attacker, v, weapon, side, mult);
}

function tick(room) {
  const race = room.race;
  const now = Date.now();
  const dt = Math.min(0.1, (now - race.lastTick) / 1000);
  race.lastTick = now;
  const t = (now - race.startAt) / 1000;
  const riders = allRiders(room);
  const view = riders.map((r) => (r.bot ? r : { ...r, z: r.z + r.speed * G.clamp((now - (r.ts || now)) / 1000, 0, 0.3) }));

  race.slicks = race.slicks.filter((sl) => sl.until > now);
  if (t > 0) {
    G.updateTraffic(race.traffic, t);
    for (const c of race.traffic.cars) c.dead = (c.deadUntil || 0) > now;
    for (const a of race.armors) manageArmor(room, a, t, dt, view);
    const traffic = G.withArmor(race.traffic, race.armors.filter((a) => a.active).map(G.armorCar));
    race.liveTraffic = traffic;
    for (const b of race.bots) {
      const input = botThink(b, room, view, t);
      const pusher = b.lastHitBy;
      const res = G.stepRider(b, input, dt, race.track, traffic);
      if (res && isHuman(room, pusher)) broadcast(room, { t: 'feed', msg: crashMessage(room, b.name, res, pusher) });
      const ped = G.findPedestrian(b, race.track, t, (id) => pedAvailable(race, id));
      if (ped && claimPedestrian(room, b, ped)) G.hitPedestrian(b);
      const pickup = G.findPickup(b, race.track, (id) => pickupAvailable(race, id));
      if (pickup && G.wantsPickup(b, pickup)) claimPickup(room, b, pickup);
      npcSlips(room, b);
      if (b.smashed != null) {
        smashCar(room, b, b.smashed);
        b.smashed = null;
      }
      botItems(room, b, view);
      if (b.item === 'missile' && Math.random() < 0.02 && view.some((o) => o.id !== b.id && !o.cop && o.z > b.z && o.z - b.z < G.SEG * 60)) fireMissile(room, b);
      if (b.item === 'oil' && Math.random() < 0.05 && view.some((o) => o.id !== b.id && b.z - o.z > G.SEG * 2 && b.z - o.z < G.SEG * 14 && Math.abs(o.x - b.x) < 0.35)) dropOil(room, b);
      G.separateRiders(b, view);
      const target = G.resolveAttack(b, view);
      if (target) hitRider(room, b, target.id, b.atkSide);
      if (!b.fin && b.z >= race.track.finishZ) b.fin = t;
    }
    manageCops(room, t, dt, view, traffic);
    const mview = missileView(room);
    stepMissiles(room, dt, mview);
    stepBullets(room, dt, mview);
    shieldRams(room, view);
  }

  const humans = [...room.players.values()];
  const humansDone = humans.every((h) => h.rider?.fin);
  if (!race.firstFinish && humans.some((h) => h.rider?.fin)) race.firstFinish = now;
  if (!race.endAt && (humansDone || (race.firstFinish && now - race.firstFinish > 45000) || t > 900)) race.endAt = now + 3000;
  if (race.endAt && now >= race.endAt) {
    finishRace(room);
    return;
  }

  const live = [...riders, ...race.cops.filter((c) => c.active)];
  broadcast(room, { t: 'w', ts: now, r: live.map((r) => ({ ...G.packRider(r), ts: r.bot || r.cop ? now : r.ts || now })), ar: race.armors.filter((a) => a.active).map(armorState), bl: race.bullets.map((b) => ({ z: Math.round(b.z), x: Math.round(b.x * 1000) / 1000, s: Math.round(b.speed) })), ms: race.missiles.map((m) => ({ id: m.id, z: Math.round(m.z), s: Math.round(m.speed), x: Math.round(m.x * 1000) / 1000, tg: m.tg, by: m.by })) });
}

function crashMessage(room, name, cause, pusherId) {
  if (cause === 'shield') return `${nameOf(room, pusherId)} shield-rammed ${name}!`;
  if (cause === 'armor') return `${name} slammed into the armored car!`;
  if (cause === 'missile') return `${nameOf(room, pusherId)}'s missile blew up ${name}!`;
  if (pusherId) return `${nameOf(room, pusherId)} slammed ${name} into ${cause === 'traffic' ? 'traffic' : 'the scenery'}!`;
  return cause === 'traffic' ? `${name} ate a windshield` : `${name} wiped out`;
}

function finishRace(room) {
  stopRace(room);
  const race = room.race;
  const riders = allRiders(room);
  const ranked = G.rankRiders(riders);
  const list = ranked.map((r, i) => {
    const p = room.players.get(r.id);
    const prize = r.fin ? G.PRIZES[i] || 0 : 0;
    if (p) {
      p.cash += prize;
      if (i === 0) p.wins++;
    }
    return { id: r.id, name: p ? p.name : r.name, bot: !p, pos: i + 1, time: r.fin || 0, prize, dist: Math.min(1, (r.z - race.track.startZ) / (race.track.finishZ - race.track.startZ)) };
  });
  room.phase = 'results';
  broadcast(room, { t: 'results', list });
  broadcast(room, lobbyState(room));
}

function handle(ws, m) {
  if (m.t === 'ping') {
    send(ws, { t: 'pong', c: m.c, s: Date.now() });
    return;
  }
  if (m.t === 'host') {
    openRoom(ws, roomCode(), m.name);
    return;
  }
  if (m.t === 'rooms') {
    send(ws, { t: 'roomList', rooms: openRooms() });
    return;
  }
  if (m.t === 'join') {
    const code = String(m.roomId || '').toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      if (!ROOM_CODE_RE.test(code)) return send(ws, { t: 'error', msg: 'Room not found. Ask the host for a fresh link.' });
      openRoom(ws, code, m.name);
      return;
    }
    if (room.players.size >= G.MAX_PLAYERS) return send(ws, { t: 'error', msg: `Room is full (${G.MAX_PLAYERS} riders max).` });
    if (room.phase === 'race') return send(ws, { t: 'error', msg: 'A race is in progress. Try again when it finishes.' });
    if (ws.roomId) leave(ws);
    room.lastActive = Date.now();
    addPlayer(room, ws, m.name);
    return;
  }

  const room = rooms.get(ws.roomId);
  if (!room) return;
  const me = room.players.get(ws.id);
  const isHost = room.hostId === ws.id;
  if (IDLE_ACTIONS.has(m.t)) room.lastActive = Date.now();
  handleRoom(ws, m, room, me, isHost);
}

function openRooms() {
  return [...rooms.values()]
    .filter((r) => r.phase === 'lobby' && r.players.size >= 1 && r.players.size < G.MAX_PLAYERS)
    .sort((a, b) => b.players.size - a.players.size || b.lastActive - a.lastActive)
    .slice(0, 50)
    .map((r) => ({
      id: r.id,
      host: r.players.get(r.hostId)?.name || '???',
      players: r.players.size,
      max: G.MAX_PLAYERS,
      track: G.THEMES[r.config.theme]?.name || r.config.theme,
      length: r.config.length,
      bots: r.config.bots,
    }));
}

function openRoom(ws, id, name) {
  if (ws.roomId) leave(ws);
  const room = {
    id,
    hostId: ws.id,
    players: new Map(),
    phase: 'lobby',
    config: { theme: 'coast', length: 'medium', bots: 6 },
    race: null,
    lastActive: Date.now(),
  };
  rooms.set(room.id, room);
  console.log(`room ${room.id} opened; ${rooms.size} open`);
  addPlayer(room, ws, name);
}

function handleRoom(ws, m, room, me, isHost) {
  switch (m.t) {
    case 'config':
      if (!isHost || room.phase === 'race') return;
      if (G.THEMES[m.theme]) room.config.theme = m.theme;
      if (G.LENGTHS[m.length]) room.config.length = m.length;
      if (m.bots !== undefined) room.config.bots = G.clamp(m.bots | 0, 0, G.MAX_BOTS);
      broadcast(room, lobbyState(room));
      break;
    case 'start':
      if (isHost && room.phase !== 'race') startRace(room);
      break;
    case 'toLobby':
      if (isHost && room.phase === 'results') {
        room.phase = 'lobby';
        broadcast(room, lobbyState(room));
      }
      break;
    case 'st': {
      if (room.phase !== 'race' || !me.rider) return;
      const fin = me.rider.fin;
      G.unpackRider({ ...m.s, id: ws.id }, me.rider);
      me.rider.fin = fin;
      const now = Date.now();
      me.rider.ts = G.clamp(Number(m.ts) || now, now - 1000, now);
      break;
    }
    case 'hit':
      if (room.phase === 'race' && me.rider) hitRider(room, { id: ws.id, weapon: me.rider.weapon }, m.target, m.side > 0 ? 1 : -1);
      break;
    case 'ko':
      if (room.phase === 'race' && me.rider) {
        me.rider.weapon = 'none';
        onKnockout(room, ws.id, m.by, m.weapon);
      }
      break;
    case 'crash':
      if (room.phase === 'race') broadcast(room, { t: 'feed', msg: crashMessage(room, me.name, m.cause, typeof m.by === 'string' ? m.by : null) });
      break;
    case 'ped': {
      if (room.phase !== 'race' || !me.rider) return;
      const ped = room.race.track.peds[m.id | 0];
      if (ped && Math.abs(ped.z - me.rider.z) < G.SEG * 8) claimPedestrian(room, me.rider, ped);
      break;
    }
    case 'pickup': {
      if (room.phase !== 'race' || !me.rider) return;
      const pickup = room.race.track.pickups[m.id | 0];
      if (pickup && Math.abs(pickup.z - me.rider.z) < G.SEG * 8 && claimPickup(room, me.rider, pickup)) {
        send(ws, pickup.type === 'box' || G.ITEMS.includes(pickup.type) ? { t: 'item', item: me.rider.item, box: pickup.type === 'box' } : { t: 'loot', weapon: pickup.type, pickup: true });
      }
      break;
    }
    case 'oil':
    case 'use':
      if (room.phase === 'race' && me.rider) {
        const had = me.rider.item;
        useItem(room, me.rider);
        if (had === 'missile' && me.rider.item) send(ws, { t: 'item', item: had, kept: true });
      }
      break;
    case 'smash':
      if (room.phase === 'race' && me.rider && me.rider.shieldT > 0) smashCar(room, me.rider, m.id | 0);
      break;
    case 'slip': {
      if (room.phase !== 'race' || !me.rider) return;
      const slick = room.race.slicks.find((s) => s.id === m.id);
      if (slick && !slick.hit.has(ws.id)) markSlip(room, slick, me.rider);
      break;
    }
    case 'finish':
      if (room.phase === 'race' && me.rider && !me.rider.fin) {
        me.rider.fin = Math.max(0.1, (Date.now() - room.race.startAt) / 1000);
        broadcast(room, { t: 'feed', msg: `${me.name} crossed the finish line!` });
      }
      break;
  }
}

wss.on('connection', (ws) => {
  ws.id = `p${nextId++}`;
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));
  ws.on('message', (data) => {
    let m;
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (m && typeof m.t === 'string') handle(ws, m);
  });
  ws.on('close', () => leave(ws));
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, HEARTBEAT_MS);
setInterval(sweepIdleRooms, SWEEP_MS);

server.listen(PORT, HOST, () => {
  console.log(`Road Crash Multiplayer running on http://localhost:${PORT}`);
  for (const nets of Object.values(os.networkInterfaces())) {
    for (const n of nets || []) if (n.family === 'IPv4' && !n.internal) console.log(`  LAN: http://${n.address}:${PORT}`);
  }
});
