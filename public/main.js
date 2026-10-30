import * as G from './shared/game.js';
import * as S from './sprites.js';
import { initAudio, toggleMute, startEngine, stopEngine, setEngine, setSiren, sfx, startMusic, toggleMusic } from './audio.js';

const HW = 960;
const HH = 540;
const W = 480;
const H = 270;
const PX = HW / W;
const TUCK_GLOW = '#3fa9ff';
const PIXEL_FONT = "'Press Start 2P', monospace";
const STEP = 1 / 60;
const FOV = 100;
const CAMERA_HEIGHT = 1000;
const CAMERA_DEPTH = 1 / Math.tan(((FOV / 2) * Math.PI) / 180);
const PLAYER_Z = CAMERA_HEIGHT * CAMERA_DEPTH;
const DRAW_DISTANCE = 420;
const FOG_DENSITY = 3.5;
const MAX_PREDICT_S = 0.35;
const SEND_MS = 50;

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const hud = canvas.getContext('2d');
const low = document.createElement('canvas');
low.width = W;
low.height = H;
const ctx = low.getContext('2d');

const net = { ws: null, you: null, offset: 0, bestRtt: Infinity, rtts: [] };
let lobby = null;
let game = null;
let pendingAction = null;

function fitCanvas() {
  const s = Math.min(window.innerWidth / HW, window.innerHeight / HH);
  canvas.style.width = `${HW * s}px`;
  canvas.style.height = `${HH * s}px`;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

function toast(msg, ms = 3500) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.add('hidden'), ms);
}

const IS_TOUCH = matchMedia('(hover: none) and (pointer: coarse)').matches;
document.body.classList.toggle('touch', IS_TOUCH);

function showScreen(id) {
  for (const s of ['menu', 'lobby', 'results', 'browse']) $(s).classList.toggle('hidden', s !== id);
  if (id !== 'browse') clearInterval(browseTimer);
  $('touch').classList.toggle('hidden', id !== null || !IS_TOUCH);
  if (id === null) resetStick();
}

function checkOrientation() {
  $('rotate').classList.toggle('hidden', !(IS_TOUCH && window.innerHeight > window.innerWidth));
}
window.addEventListener('resize', checkOrientation);
window.addEventListener('orientationchange', checkOrientation);
checkOrientation();

function goLandscape() {
  if (!IS_TOUCH || document.fullscreenElement) return;
  const el = document.documentElement;
  el.requestFullscreen?.({ navigationUI: 'hide' })
    .then(() => screen.orientation?.lock?.('landscape'))
    .catch(() => {});
}

const serverNow = () => Date.now() + net.offset;

function send(msg) {
  if (net.ws?.readyState === WebSocket.OPEN) net.ws.send(JSON.stringify(msg));
}

function connect() {
  return new Promise((resolve, reject) => {
    if (net.ws?.readyState === WebSocket.OPEN) return resolve();
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${location.pathname.replace(/[^/]*$/, '')}ws`);
    net.ws = ws;
    ws.onopen = () => {
      let n = 0;
      const burst = setInterval(() => {
        send({ t: 'ping', c: Date.now() });
        if (++n >= 6) clearInterval(burst);
      }, 150);
      setInterval(() => send({ t: 'ping', c: Date.now() }), 3000);
      resolve();
    };
    ws.onerror = () => reject(new Error('Could not reach the game server'));
    ws.onclose = () => {
      toast('Disconnected from server. Reload the page to reconnect.', 1e9);
      game = null;
      stopEngine();
    };
    ws.onmessage = (e) => onMessage(JSON.parse(e.data));
  });
}

function onMessage(m) {
  switch (m.t) {
    case 'pong': {
      const now = Date.now();
      const rtt = now - m.c;
      net.rtts.push({ rtt, off: m.s + rtt / 2 - now });
      if (net.rtts.length > 10) net.rtts.shift();
      net.offset = net.rtts.reduce((a, b) => (b.rtt < a.rtt ? b : a)).off;
      net.ping = rtt;
      break;
    }
    case 'joined':
      net.you = m.you;
      history.replaceState(null, '', `?room=${m.roomId}`);
      break;
    case 'error':
      toast(m.msg);
      break;
    case 'roomList':
      renderRoomList(m.rooms);
      break;
    case 'closed':
      onRoomClosed(m.reason);
      break;
    case 'lobby':
      lobby = m;
      renderLobby();
      if (m.phase === 'lobby' && !(game && !game.over)) {
        endGame();
        showScreen('lobby');
      }
      if (m.phase === 'results') updateResultsButtons();
      break;
    case 'start':
      startGame(m);
      break;
    case 'w':
      if (game) {
        game.armorSnap = { list: m.ar || [], ts: m.ts };
        game.bulletSnap = { list: m.bl || [], ts: m.ts };
        game.snaps.push(m);
        if (game.snaps.length > 40) game.snaps.shift();
      }
      break;
    case 'hit':
      onHit(m);
      break;
    case 'loot':
      if (game) {
        game.me.weapon = m.weapon;
        game.me.weaponHits = 0;
        sfx.loot();
        say(m.pickup ? `GOT A ${m.weapon.toUpperCase()}!` : `You grabbed ${m.from}'s ${m.weapon.toUpperCase()}!`, '#f8d820');
      }
      break;
    case 'fx':
      if (game && m.from !== net.you && m.target !== net.you) spawnHitFx(m.target, m.dmg, !!m.crit, m.w, m.side, m.rev ? G.REVENGE.mult : 1);
      break;
    case 'cop':
      if (game) say('COP ON YOUR TAIL!', '#5aa0ff', 2.2);
      break;
    case 'armor':
      if (game) say('ARMORED CAR!', '#ffb020', 1.8);
      break;
    case 'bounty':
      if (game) {
        sfx.loot();
        say(`${m.what === 'armor' ? 'ARMORED CAR' : 'COP'} DOWN! +$${m.amount}`, '#f8d820', 2);
      }
      break;
    case 'pedHit':
      if (game) {
        game.pedUntil.set(m.id, m.until);
        if (m.by !== net.you && !game.pedFly.has(m.id)) launchPedestrian(m.id, m.x, m.by);
      }
      break;
    case 'item':
      if (game) {
        game.me.item = m.item;
        if (m.kept) sfx.deny();
        else sfx.loot();
        if (m.box) say({ oil: 'OIL', missile: 'MISSILE', shield: 'SHIELD', minigun: 'MINIGUN' }[m.item] + '!', '#f8d820', 0.9);
      }
      break;
    case 'lock':
      if (game) {
        if (m.tg === net.you) {
          game.lockedBy = m.id;
          say('MISSILE LOCKED!', '#ff4030', 1.2);
        }
        if (m.by === net.you && !game.fired.has(m.id)) {
          game.fired.add(m.id);
          sfx.launch();
        }
      }
      break;
    case 'dodge':
      if (game && m.by === net.you) {
        sfx.whoosh();
        say('DODGED!', '#5fbf3a', 1);
      }
      break;
    case 'boom':
      if (game) onBoom(m);
      break;
    case 'missileHit':
      onMissileHit(m);
      break;
    case 'rammed':
      onRammed(m);
      break;
    case 'carBoom':
      if (game) {
        const car = game.traffic.cars[m.id];
        if (car) car.deadUntil = m.until;
        if (m.by !== net.you) {
          game.booms.push({ z: m.z, x: m.x, born: performance.now() });
          sfx.explode(G.clamp(1 - Math.abs(m.z - game.me.z) / (G.SEG * 40), 0.1, 0.8));
        }
      }
      break;
    case 'used':
      if (game && m.by !== net.you && m.item === 'shield') sfx.shieldUp(0.4);
      break;
    case 'slick':
      if (game) {
        game.slicks.push({ ...m, hitMe: false });
        if (m.by === net.you) sfx.splat();
      }
      break;
    case 'revenge':
      if (game) {
        game.revengeOn = m.on;
        game.revengeHits = m.on ? G.REVENGE.hits : 0;
        if (m.on) say(`REVENGE ON ${m.name.toUpperCase()}!`, '#ff4030', 1.6);
      }
      break;
    case 'picked':
      if (game) game.pickupUntil.set(m.id, m.until);
      break;
    case 'feed':
      if (game) game.feed.push({ msg: m.msg, t: performance.now() });
      break;
    case 'results':
      showResults(m.list);
      break;
  }
}

const nameInput = $('name');
nameInput.value = localStorage.getItem('rc-name') || '';
const urlRoom = new URLSearchParams(location.search).get('room');
if (urlRoom) {
  $('joinBtn').textContent = `Join room ${urlRoom.toUpperCase()}`;
  $('joinBtn').classList.remove('hidden');
  $('hostBtn').classList.remove('primary');
}

async function act(msg) {
  const name = nameInput.value.trim() || 'Rider';
  localStorage.setItem('rc-name', name);
  goLandscape();
  initAudio();
  startMusic();
  try {
    await connect();
    send({ ...msg, name });
  } catch (e) {
    toast(e.message);
  }
}
$('hostBtn').onclick = () => act({ t: 'host' });
$('joinBtn').onclick = () => act({ t: 'join', roomId: urlRoom });
$('codeBtn').onclick = () => {
  const code = $('codeInput').value.trim().toUpperCase();
  if (code.length === 5) act({ t: 'join', roomId: code });
  else toast('Room codes are 5 characters');
};
let browseTimer = 0;
$('browseBtn').onclick = async () => {
  try {
    await connect();
  } catch (e) {
    return toast(e.message);
  }
  showScreen('browse');
  renderRoomList(null);
  send({ t: 'rooms' });
  clearInterval(browseTimer);
  browseTimer = setInterval(() => send({ t: 'rooms' }), 3000);
};
$('refreshBtn').onclick = () => send({ t: 'rooms' });
$('browseBack').onclick = () => showScreen('menu');

function renderRoomList(list) {
  const ul = $('roomList');
  ul.innerHTML = '';
  $('roomEmpty').classList.toggle('hidden', !list || list.length > 0);
  if (!list) {
    const li = document.createElement('li');
    li.textContent = 'LOOKING FOR RACES...';
    ul.appendChild(li);
    return;
  }
  for (const r of list) {
    const li = document.createElement('li');
    li.tabIndex = 0;
    li.innerHTML = `<span class="code">${r.id}</span><span><span class="host"></span><br><span class="meta"></span></span><span class="count">${r.players}/${r.max}</span><span>JOIN</span>`;
    li.querySelector('.host').textContent = `${r.host}'s race`;
    li.querySelector('.meta').textContent = `${r.track} · ${r.length} · ${r.bots ? r.bots + ' AI' : 'no AI'}`;
    const join = () => act({ t: 'join', roomId: r.id });
    li.onclick = join;
    li.onkeydown = (e) => e.key === 'Enter' && join();
    ul.appendChild(li);
  }
}

$('codeInput').addEventListener('keydown', (e) => e.key === 'Enter' && $('codeBtn').click());
nameInput.addEventListener('keydown', (e) => e.key === 'Enter' && (urlRoom ? $('joinBtn') : $('hostBtn')).click());

for (const [id, val] of Object.entries(G.THEMES)) $('cfgTheme').add(new Option(val.name, id));
for (const [id, val] of Object.entries(G.LENGTHS)) $('cfgLength').add(new Option(val.label, id));
for (let i = 0; i <= G.MAX_BOTS; i++) $('cfgBots').add(new Option(i === 0 ? 'None' : String(i), String(i)));

function makeCycler(sel) {
  const ui = document.createElement('div');
  ui.className = 'cycler-ui';
  const prev = document.createElement('button');
  const label = document.createElement('span');
  const next = document.createElement('button');
  prev.textContent = '<';
  next.textContent = '>';
  ui.append(prev, label, next);
  sel.after(ui);
  const step = (d) => {
    if (sel.disabled) return;
    const n = sel.options.length;
    sel.selectedIndex = (sel.selectedIndex + d + n) % n;
    sel.dispatchEvent(new Event('change'));
    sel.refresh();
  };
  prev.onclick = () => step(-1);
  next.onclick = () => step(1);
  sel.refresh = () => {
    label.textContent = (sel.options[sel.selectedIndex]?.text || '').toUpperCase();
    ui.classList.toggle('locked', sel.disabled);
  };
  sel.refresh();
}
for (const id of ['cfgTheme', 'cfgLength', 'cfgBots']) makeCycler($(id));
const sendConfig = () => send({ t: 'config', theme: $('cfgTheme').value, length: $('cfgLength').value, bots: Number($('cfgBots').value) });
for (const id of ['cfgTheme', 'cfgLength', 'cfgBots']) $(id).onchange = sendConfig;
$('startBtn').onclick = () => {
  initAudio();
  send({ t: 'start' });
};
$('lobbyBtn').onclick = () => send({ t: 'toLobby' });
$('copyBtn').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('shareLink').value);
    toast('Link copied. Send it to up to 3 friends!');
  } catch {
    $('shareLink').select();
  }
};

function onRoomClosed(reason) {
  endGame();
  lobby = null;
  history.replaceState(null, '', location.pathname);
  $('joinBtn').classList.add('hidden');
  $('hostBtn').classList.add('primary');
  showScreen('menu');
  toast(reason, 6000);
}

function renderLobby() {
  if (!lobby) return;
  const isHost = lobby.hostId === net.you;
  $('roomCode').textContent = lobby.roomId;
  $('shareLink').value = `${location.origin}${location.pathname}?room=${lobby.roomId}`;
  $('shareHint').textContent = ['localhost', '127.0.0.1'].includes(location.hostname)
    ? 'You are on localhost: friends need your LAN IP or a public URL (see README) instead of "localhost".'
    : 'Anyone with this link can join while you are in the lobby.';
  const ul = $('players');
  ul.innerHTML = '';
  const slots = Math.min(G.MAX_PLAYERS, lobby.players.length + 1);
  for (let i = 0; i < slots; i++) {
    const p = lobby.players[i];
    const li = document.createElement('li');
    if (p) {
      li.innerHTML = `<span class="swatch" style="background:${p.color}"></span><span></span>${p.id === lobby.hostId ? '<span class="badge">HOST</span>' : ''}${p.id === net.you ? '<span class="badge">YOU</span>' : ''}<span class="cash">$${p.cash}</span>`;
      li.children[1].textContent = p.name;
    } else {
      li.className = 'empty';
      li.textContent = `${G.MAX_PLAYERS - lobby.players.length} open slot${G.MAX_PLAYERS - lobby.players.length > 1 ? 's' : ''}`;
    }
    ul.appendChild(li);
  }
  $('cfgTheme').value = lobby.config.theme;
  $('cfgLength').value = lobby.config.length;
  $('cfgBots').value = String(lobby.config.bots);
  for (const id of ['cfgTheme', 'cfgLength', 'cfgBots']) {
    $(id).disabled = !isHost;
    $(id).refresh();
  }
  $('startBtn').classList.toggle('hidden', !isHost);
  $('waitHost').classList.toggle('hidden', isHost);
}

function updateResultsButtons() {
  const isHost = lobby?.hostId === net.you;
  $('lobbyBtn').classList.toggle('hidden', !isHost);
  $('waitHost2').classList.toggle('hidden', isHost);
}

function fmtTime(t) {
  if (!t) return '--:--.-';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
}

function showResults(list) {
  if (game) game.over = true;
  stopEngine();
  const tb = $('resultRows');
  tb.innerHTML = '';
  for (const r of list) {
    const tr = document.createElement('tr');
    tr.className = r.bot ? 'bot' : 'human';
    const cells = [r.pos, r.name, r.time ? fmtTime(r.time) : `DNF ${Math.round(r.dist * 100)}%`, r.prize ? `$${r.prize}` : '-'];
    for (const c of cells) {
      const td = document.createElement('td');
      td.textContent = c;
      tr.appendChild(td);
    }
    tb.appendChild(tr);
  }
  const st = $('standings');
  st.innerHTML = '';
  const players = [...(lobby?.players || [])].sort((a, b) => b.cash - a.cash);
  for (const p of players) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="swatch" style="background:${p.color}"></span><span></span><span class="cash">$${p.cash} · ${p.wins} win${p.wins === 1 ? '' : 's'}</span>`;
    li.children[1].textContent = p.name;
    st.appendChild(li);
  }
  const mine = list.find((r) => r.id === net.you);
  const title = $('resultTitle');
  const sub = $('resultSub');
  title.className = 'sa-banner';
  if (mine?.time && mine.pos === 1) {
    title.textContent = 'MISSION PASSED!';
    title.classList.add('passed');
  } else if (mine?.time) {
    title.textContent = 'RACE COMPLETE';
  } else {
    title.textContent = 'WASTED';
    title.classList.add('wasted');
  }
  sub.innerHTML = '';
  if (mine) {
    sub.append(`${ordinal(mine.pos).toUpperCase()} PLACE`);
    if (mine.prize) {
      const money = document.createElement('span');
      money.className = 'money';
      money.textContent = `  +$${mine.prize}`;
      sub.append(money);
    }
  }
  updateResultsButtons();
  showScreen('results');
}

const keys = {};
const pressed = {};
const holdStart = {};
const HIT_KEYS = ['atkL', 'atkR', 'atk'];

function keyDown(k) {
  if (!keys[k]) {
    if (HIT_KEYS.includes(k)) holdStart[k] = performance.now();
    else pressed[k] = true;
  }
  keys[k] = true;
}

function keyUp(k) {
  if (HIT_KEYS.includes(k) && keys[k] && performance.now() - holdStart[k] < G.TAP_MAX_S * 1000) pressed[k] = true;
  keys[k] = false;
}

function tucking() {
  const now = performance.now();
  return HIT_KEYS.some((k) => keys[k] && now - holdStart[k] >= G.TAP_MAX_S * 1000);
}
const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  KeyZ: 'atkL', KeyJ: 'atkL', KeyX: 'atkR', KeyK: 'atkR', Space: 'atk',
  ControlLeft: 'jump', ControlRight: 'jump', ShiftLeft: 'jump', ShiftRight: 'jump',
  KeyC: 'oil', KeyL: 'oil',
};
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (game && !game.over && (e.ctrlKey || e.metaKey) && e.code !== 'KeyR') e.preventDefault();
  const k = KEYMAP[e.code];
  if (k) {
    e.preventDefault();
    keyDown(k);
  }
  initAudio();
  if (e.code === 'KeyM') toast(toggleMute() ? 'Sound off' : 'Sound on', 1200);
  if (e.code === 'KeyN') toast(toggleMusic() ? 'Music on' : 'Music off', 1200);
});
window.addEventListener('keyup', (e) => {
  const k = KEYMAP[e.code];
  if (k) keyUp(k);
});
window.addEventListener('beforeunload', (e) => {
  if (game && !game.over) e.preventDefault();
});
window.addEventListener('blur', () => Object.keys(keys).forEach((k) => (keys[k] = false)));
for (const b of document.querySelectorAll('#touch button')) {
  const k = b.dataset.k;
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    initAudio();
    keyDown(k);
    b.classList.add('down');
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) {
    b.addEventListener(ev, () => {
      if (keys[k]) keyUp(k);
      b.classList.remove('down');
    });
  }
}
$('touch').addEventListener('contextmenu', (e) => e.preventDefault());

const STICK_RADIUS = 60;
const STICK_DEAD = { steer: 0.12, gas: 0.22, brake: 0.35 };
const stick = { id: null, ox: 0, oy: 0, dx: 0, dy: 0 };

function resetStick() {
  stick.id = null;
  stick.dx = stick.dy = 0;
  $('stick').classList.add('hidden');
}

function moveStick(x, y) {
  let dx = (x - stick.ox) / STICK_RADIUS;
  let dy = (y - stick.oy) / STICK_RADIUS;
  const len = Math.hypot(dx, dy);
  if (len > 1) {
    dx /= len;
    dy /= len;
  }
  stick.dx = dx;
  stick.dy = dy;
  $('knob').style.transform = `translate(${dx * STICK_RADIUS}px, ${dy * STICK_RADIUS}px)`;
}

const zone = $('stickZone');
zone.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  initAudio();
  if (stick.id !== null) return;
  stick.id = e.pointerId;
  stick.ox = e.clientX;
  stick.oy = e.clientY;
  try {
    zone.setPointerCapture(e.pointerId);
  } catch {}
  const el = $('stick');
  el.style.left = `${e.clientX}px`;
  el.style.top = `${e.clientY}px`;
  el.classList.remove('hidden');
  $('stickHint').classList.add('gone');
  moveStick(e.clientX, e.clientY);
});
zone.addEventListener('pointermove', (e) => {
  if (e.pointerId === stick.id) moveStick(e.clientX, e.clientY);
});
for (const ev of ['pointerup', 'pointercancel']) {
  zone.addEventListener(ev, (e) => {
    if (e.pointerId === stick.id) resetStick();
  });
}

const deadzone = (v, dead) => (v > dead ? (v - dead) / (1 - dead) : 0);

function stickInput() {
  if (stick.id === null) return null;
  const steer = Math.sign(stick.dx) * deadzone(Math.abs(stick.dx), STICK_DEAD.steer);
  return { steer, up: deadzone(-stick.dy, STICK_DEAD.gas), down: deadzone(stick.dy, STICK_DEAD.brake) };
}

function startGame(m) {
  const track = G.buildTrack(m.seed, m.config.theme, m.config.length);
  const theme = G.THEMES[track.theme];
  const roster = new Map(m.roster.map((r) => [r.id, r]));
  const g = m.grid[net.you];
  const me = G.newRider(net.you, g.z, g.x);
  me.color = roster.get(net.you)?.color || G.RIDER_COLORS[0];
  me.name = roster.get(net.you)?.name || 'You';
  game = {
    track,
    theme,
    traffic: G.makeTraffic(track),
    roster,
    me,
    startAt: m.startAt,
    snaps: [],
    smooth: new Map(),
    remote: [],
    feed: [],
    msgs: [],
    lastCount: null,
    hillOffset: 0,
    shake: 0,
    leans: new Map(),
    wrecks: new Map(),
    tags: [],
    fx: [],
    slicks: [],
    missiles: [],
    armors: [],
    armorView: new Map(),
    bullets: [],
    gunAt: 0,
    booms: [],
    fired: new Set(),
    lockedBy: null,
    lockBeep: 0,
    revengeOn: null,
    revengeHits: 0,
    boxes: new Map(),
    pickupUntil: new Map(),
    pedUntil: new Map(),
    pedFly: new Map(),
    prevRemote: new Map(),
    recentHits: new Map(),
    wasThrottle: false,
    draftLeader: null,
    trails: new Map(),
    flash: 0,
    lastSend: 0,
    over: false,
    hills: S.hillsLayer(theme.hills, theme.far, theme.night, m.seed),
    proj: Array.from({ length: DRAW_DISTANCE }, () => ({ p1: {}, p2: {}, clip: 0, fog: 1, seg: null })),
  };
  for (const k of Object.keys(keys)) keys[k] = false;
  for (const k of Object.keys(pressed)) pressed[k] = false;
  showScreen(null);
  startEngine();
  startMusic();
}

function endGame() {
  game = null;
  stopEngine();
}

function say(text, color = '#fff', dur = 1.6) {
  if (!game) return;
  game.msgs.push({ text, color, until: performance.now() + dur * 1000, born: performance.now() });
  if (game.msgs.length > 3) game.msgs.shift();
}

function onHit(m) {
  if (!game || game.over) return;
  const me = game.me;
  const mult = m.mult || 1;
  const dmg = G.hitDamage(me, m.weapon, mult);
  const crit = !(me.stamina > 0);
  const res = G.applyHit(me, m.weapon, m.side, m.from, mult);
  if (!res) return;
  spawnHitFx(me.id, dmg, crit, m.weapon, m.side, mult);
  sfx.hurt();
  game.shake = 0.25;
  game.flash = 0.25;
  if (res === 'ko') {
    const weapon = me.weapon;
    me.weapon = 'none';
    send({ t: 'ko', by: m.from, weapon });
    sfx.crash(0.8);
    say(`KNOCKED OUT by ${m.fromName}!`, '#e74c3c', 2.2);
  }
}

function onBoom(m) {
  game.booms.push({ z: m.z, x: m.x, born: performance.now() });
  if (m.tg !== net.you) {
    spawnHitFx(m.tg, m.dmg, true, 'missile', 1);
    sfx.explode(G.clamp(1 - Math.abs(m.z - game.me.z) / (G.SEG * 40), 0.15, 1));
  }
}

function onRammed(m) {
  if (!game || game.over) return;
  const me = game.me;
  if (!G.crash(me, 0.2)) return;
  game.booms.push({ z: me.z, x: me.x, born: performance.now() });
  sfx.explode();
  game.shake = 0.6;
  say(`RAMMED BY ${m.fromName.toUpperCase()}!`, '#e74c3c', 1.6);
  send({ t: 'crash', cause: 'shield', by: m.from });
}

function onMissileHit(m) {
  if (!game || game.over) return;
  const me = game.me;
  game.lockedBy = null;
  const res = G.missileHit(me);
  if (!res) return;
  spawnHitFx(me.id, G.MISSILE.dmg, true, 'missile', 1);
  sfx.explode();
  game.shake = 0.7;
  game.flash = 0.35;
  if (res === 'ko') {
    const weapon = me.weapon;
    me.weapon = 'none';
    send({ t: 'ko', by: m.from, weapon });
  } else {
    send({ t: 'crash', cause: 'missile', by: m.from });
  }
  say(`BLOWN UP BY ${m.fromName.toUpperCase()}!`, '#e74c3c', 2);
}

function predictMissiles() {
  const latest = game.snaps[game.snaps.length - 1];
  if (!latest?.ms) return [];
  const age = G.clamp((serverNow() - latest.ts) / 1000, 0, MAX_PREDICT_S);
  return latest.ms.map((m) => ({ ...m, z: m.z + m.s * age }));
}

function predictArmor() {
  const snap = game.armorSnap;
  if (!snap) return [];
  const age = G.clamp((serverNow() - snap.ts) / 1000, 0, MAX_PREDICT_S);
  return snap.list.map((a) => {
    const view = game.armorView.get(a.id) || {};
    game.armorView.set(a.id, view);
    return Object.assign(view, a, { z: a.z + a.v * age, tm: Math.max(0, a.tm - age) });
  });
}

function predictBullets() {
  const snap = game.bulletSnap;
  if (!snap) return [];
  const age = G.clamp((serverNow() - snap.ts) / 1000, 0, MAX_PREDICT_S);
  return snap.list.map((b) => ({ ...b, z: b.z + b.s * age }));
}

function raceTime() {
  return (serverNow() - game.startAt) / 1000;
}

function predictRemote(dt) {
  const latest = game.snaps[game.snaps.length - 1];
  if (!latest) return [];
  const now = serverNow();
  const k = Math.min(1, dt * 12);
  const out = [];
  const seen = new Set();
  for (const p of latest.r) {
    if (p.id === net.you) continue;
    const info = game.roster.get(p.id);
    if (!info) continue;
    const r = G.unpackRider(p);
    const age = G.clamp((now - (p.ts || latest.ts)) / 1000, 0, MAX_PREDICT_S);
    const z = p.z + r.speed * age;
    let sm = game.smooth.get(p.id);
    if (!sm || Math.abs(sm.z - z) > G.SEG * 8) {
      sm = { z, x: p.x };
      game.smooth.set(p.id, sm);
    } else {
      sm.z += r.speed * dt;
      sm.z += (z - sm.z) * k;
      sm.x += (p.x - sm.x) * k;
    }
    r.z = sm.z;
    r.x = sm.x;
    r.alt = G.predictAlt(r.alt, r.vy, age);
    r.name = info.name;
    r.color = info.color;
    r.bot = info.bot;
    r.cop = !!info.cop;
    seen.add(p.id);
    out.push(r);
  }
  for (const id of game.smooth.keys()) if (!seen.has(id)) game.smooth.delete(id);
  return out;
}

function update(dt) {
  const { me, track, traffic } = game;
  const t = raceTime();
  G.updateTraffic(traffic, t);

  if (t < 0) {
    const n = Math.ceil(-t);
    if (n !== game.lastCount && n <= 3) {
      game.lastCount = n;
      sfx.count();
    }
    me.speed = 0;
    pressed.atkL = pressed.atkR = pressed.atk = pressed.jump = false;
    return;
  }
  if (game.lastCount !== 0) {
    game.lastCount = 0;
    sfx.go();
    say('GO!', '#2ecc71', 1);
  }

  let input;
  if (me.fin) {
    input = { down: true, left: me.x > 0.3, right: me.x < -0.3 };
  } else {
    input = { ...(stickInput() || { up: keys.up, down: keys.down, left: keys.left, right: keys.right }), jump: keys.jump, tuck: tucking() };
  }
  const leader = me.fin ? null : G.findWindTrace(me, windLeaders());
  me.drafting = !!leader;
  if (leader) {
    me.boostT = G.WIND.linger;
  }
  game.draftLeader = leader?.id || null;
  const startZ = me.z;
  const pusher = me.lastHitBy;
  const wasAir = me.alt > 0;
  const wasBig = me.jumpBig;
  const sNowDead = serverNow();
  for (const c of traffic.cars) c.dead = (c.deadUntil || 0) > sNowDead;
  const res = G.stepRider(me, input, dt, track, G.withArmor(traffic, game.armors.map(G.armorCar)));
  if (me.tileFx) {
    if (me.tileFx === 'boost') sfx.jet();
    else sfx.launch();
    game.shake = Math.max(game.shake, 0.25);
    me.tileFx = null;
  }
  if (me.smashed != null) {
    send({ t: 'smash', id: me.smashed });
    const car = traffic.cars[me.smashed];
    if (car) {
      car.deadUntil = sNowDead + 20000;
      car.dead = true;
      game.booms.push({ z: car.z, x: car.x, born: performance.now() });
      sfx.explode(0.8);
      game.shake = Math.max(game.shake, 0.4);
    }
    me.smashed = null;
  }
  if (me.jumpBig && !wasBig) sfx.jump(0.7);
  if (wasAir && me.alt === 0 && me.state === 'riding') {
    sfx.land();
    game.shake = Math.max(game.shake, 0.15);
  }
  if (res) {
    sfx.crash();
    game.shake = 0.5;
    const pusherName = pusher && game.roster.get(pusher)?.name;
    say(pusherName ? `SLAMMED BY ${pusherName.toUpperCase()}!` : res === 'armor' ? 'RAMMED THE ARMORED CAR!' : res === 'traffic' ? 'CRASH!' : 'WIPEOUT!', '#e74c3c', 2);
    send({ t: 'crash', cause: res, by: pusher });
  }
  G.separateRiders(me, game.remote);

  if (!me.fin && me.state === 'riding') {
    let side = 0;
    if (pressed.atkL) side = -1;
    else if (pressed.atkR) side = 1;
    else if (pressed.atk) {
      const near = nearestFoe();
      side = near && near.x < me.x ? -1 : 1;
    }
    if (side) {
      if (G.startAttack(me, side)) sfx.swing(me.weapon);
      else if (!(me.stamina > 0) && me.alt === 0) noStamina();
    }
    if (pressed.jump) {
      if (G.startJump(me)) sfx.jump();
      else if (me.alt === 0 && me.stunT <= 0) noStamina();
    }
  }
  const canUse = me.state === 'riding' && !me.fin;
  if (me.item === 'minigun' && keys.oil && canUse) {
    const now = performance.now();
    if (now >= game.gunAt) {
      game.gunAt = now + G.GUN.rate * 1000;
      send({ t: 'use' });
      sfx.gun();
      game.muzzle = 0.06;
    }
  } else if (pressed.oil && me.item && me.item !== 'minigun' && canUse) {
    if (me.item === 'shield') {
      me.shieldT = G.SHIELD.time;
      sfx.shieldUp();
      me.item = null;
      send({ t: 'use' });
    } else if (me.item === 'missile' && !G.missileTarget(me.z, [...game.remote, ...game.armors.map((a) => ({ id: a.id, z: a.z, state: 'riding' }))], () => false)) {
      sfx.deny();
      say('NO ONE AHEAD', '#c8c8c8', 0.8);
    } else {
      me.item = null;
      send({ t: 'use' });
    }
  }
  pressed.atkL = pressed.atkR = pressed.atk = pressed.jump = pressed.oil = false;

  const sNowMs = serverNow();
  game.slicks = game.slicks.filter((sl) => sl.until > sNowMs);
  const slick = G.findSlick(me, game.slicks, (sl) => sl.hitMe);
  if (slick) {
    slick.hitMe = true;
    G.slip(me, slick.by);
    send({ t: 'slip', id: slick.id });
    sfx.slip();
    game.shake = Math.max(game.shake, 0.3);
  }

  const target = G.resolveAttack(me, game.remote);
  if (target) {
    send({ t: 'hit', target: target.id, side: me.atkSide });
    game.recentHits.set(target.id, performance.now());
    let mult = 1;
    if (game.revengeOn === target.id && game.revengeHits > 0) {
      mult = G.REVENGE.mult;
      if (--game.revengeHits <= 0) game.revengeOn = null;
    }
    const dmg = G.hitDamage(target, me.weapon, mult);
    const crit = !(target.stamina > 0);
    spawnHitFx(target.id, dmg, crit, me.weapon, me.atkSide, mult);
    if (target.health - dmg <= 0 && game.revengeOn === target.id) game.revengeOn = null;
    const used = me.weapon;
    if (G.wearWeapon(me)) {
      sfx.breakWeapon();
      say(`${G.WEAPONS[used].label.toUpperCase()} BROKE!`, '#c8c8c8', 1.1);
    }
    game.shake = Math.max(game.shake, (me.weapon === 'none' ? 0.15 : 0.24) + (crit ? 0.15 : 0));
    if (target.health - dmg <= 0) say(`KNOCKED OUT ${target.name}!`, '#f8d820', 1.4);
  }

  if (!me.fin) {
    const sNow = serverNow();
    const ped = G.findPedestrian(me, track, t, (id) => (game.pedUntil.get(id) || 0) <= sNow);
    if (ped) {
      const x = G.pedPos(ped, t).x;
      const lost = G.hitPedestrian(me);
      game.pedUntil.set(ped.id, sNow + G.PED.respawn * 1000);
      launchPedestrian(ped.id, x, me.id);
      send({ t: 'ped', id: ped.id });
      spawnHitFx(me.id, lost, true, 'none', me.x > x ? -1 : 1);
      sfx.pedHit();
      game.shake = Math.max(game.shake, 0.35);
      game.staminaFlash = 0.8;
    }
    const p = G.findPickup(me, track, (id) => (game.pickupUntil.get(id) || 0) <= sNow);
    if (p && G.wantsPickup(me, p)) {
      send({ t: 'pickup', id: p.id });
      game.pickupUntil.set(p.id, sNow + 1500);
    }
  }

  if (!me.fin && me.z >= track.finishZ) {
    me.fin = Math.max(0.1, t);
    send({ t: 'finish' });
    const place = G.rankRiders([...game.remote, me]).findIndex((r) => r.id === me.id) + 1;
    say(`FINISHED ${ordinal(place)}!`, '#f1c40f', 6);
  }

  const seg = G.findSegment(track, me.z);
  game.hillOffset += 0.0015 * seg.curve * ((me.z - startZ) / G.SEG);
  game.shake = Math.max(0, game.shake - dt);
  game.flash = Math.max(0, game.flash - dt);
  game.staminaFlash = Math.max(0, (game.staminaFlash || 0) - dt);
}

const FX_COLORS = {
  none: ['#ffffff', '#fff36b', '#ffd040'],
  club: ['#a86a34', '#5a3412', '#fff36b'],
  crowbar: ['#ffb040', '#ff7020', '#fff36b'],
  chain: ['#ffffff', '#c8d2e4', '#8a94a8'],
  hammer: ['#ffffff', '#ffd040', '#8a94a8'],
  baton: ['#ffffff', '#5aa0ff', '#2a5bd7'],
  missile: ['#fff6c0', '#ff9020', '#e03020'],
  bullet: ['#fff6a0', '#ffb020', '#ffffff'],
};

function spawnHitFx(id, dmg, crit, weapon, side, mult = 1) {
  game.fx.push({ id, dmg: Math.round(dmg), crit, rev: mult > 1, weapon: FX_COLORS[weapon] ? weapon : 'none', side: side || 1, born: performance.now(), parts: null, box: null });
  const r = id === game.me.id ? game.me : game.remote.find((o) => o.id === id);
  const vol = r ? G.clamp(1 - Math.abs(r.z - game.me.z) / (G.SEG * 25), 0.15, 1) : 0.5;
  sfx.impact(weapon, vol);
  if (crit) sfx.crit(vol);
}

function drawStar(x, y, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const rr = i % 2 ? radius * 0.45 : radius;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.fill();
}

function drawHitFx(nowMs) {
  game.fx = game.fx.filter((f) => nowMs - f.born < 1100);
  for (const f of game.fx) {
    const box = game.boxes.get(f.id) || f.box;
    if (!box) continue;
    f.box = box;
    const age = (nowMs - f.born) / 1000;
    const ix = box.dx + box.dw * (0.5 - f.side * 0.22);
    const iy = box.dy + box.dh * 0.32;
    const unit = Math.max(0.4, box.dw / 34);
    if (!f.parts) {
      const colors = FX_COLORS[f.weapon];
      f.parts = Array.from({ length: f.crit ? 18 : 12 }, (_, i) => ({
        x: ix,
        y: iy,
        vx: (-f.side * (0.4 + Math.random()) + (Math.random() - 0.5) * 1.6) * 60 * unit,
        vy: -(0.3 + Math.random() * 1.2) * 60 * unit,
        c: colors[i % colors.length],
        s: Math.random() < 0.3 ? 2 : 1,
      }));
      f.t = nowMs;
    }
    const dt = Math.min(0.05, (nowMs - f.t) / 1000);
    f.t = nowMs;
    if (age < 0.45) {
      for (const p of f.parts) {
        p.vy += 260 * unit * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        ctx.fillStyle = p.c;
        const size = Math.max(1, Math.round(p.s * unit));
        ctx.fillRect(Math.round(p.x), Math.round(p.y), size, size);
      }
    }
    if (age < 0.14) {
      const r = box.dw * (0.28 + age * 2.2) * (f.crit ? 1.35 : 1);
      ctx.globalAlpha = 1 - age / 0.14;
      drawStar(Math.round(ix), Math.round(iy), r, f.crit ? '#ff5030' : '#fff36b');
      drawStar(Math.round(ix), Math.round(iy), r * 0.55, '#ffffff');
      ctx.globalAlpha = 1;
    }
  }
}

function drawDamageNumbers(nowMs) {
  hud.textAlign = 'center';
  for (const f of game.fx) {
    if (!f.box) continue;
    const age = (nowMs - f.born) / 1000;
    if (age > 1) continue;
    const pop = age < 0.12 ? 1.6 - age * 5 : 1;
    const size = Math.round((f.crit ? 20 : 14) * pop);
    const x = (f.box.dx + f.box.dw * (0.5 + f.side * 0.25)) * PX;
    const y = f.box.dy * PX - 6 - age * 70;
    hud.globalAlpha = age > 0.65 ? Math.max(0, 1 - (age - 0.65) / 0.35) : 1;
    hud.font = `${size}px ${PIXEL_FONT}`;
    const tag = f.crit && f.rev ? ' x6!' : f.crit ? ' x3!' : f.rev ? ' x2!' : '';
    const text = `-${f.dmg}${tag}`;
    hud.fillStyle = '#000';
    for (const [ox, oy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [3, 3]]) hud.fillText(text, x + ox, y + oy);
    hud.fillStyle = f.crit ? '#ff4030' : f.rev ? '#ff8020' : f.id === game.me.id ? '#ff9080' : '#fff36b';
    hud.fillText(text, x, y);
  }
  hud.globalAlpha = 1;
}

function launchPedestrian(id, x, by) {
  const rider = by === game.me.id ? game.me : game.remote.find((r) => r.id === by);
  const ped = game.track.peds[id];
  if (!ped) return;
  game.pedFly.set(id, { born: performance.now(), x, z: ped.z, vz: (rider?.speed || G.MAX_SPEED * 0.5) * 0.6, vx: (Math.random() - 0.5) * 1.5, spin: Math.random() < 0.5 ? -1 : 1 });
  if (by !== game.me.id && rider) sfx.pedHit(G.clamp(1 - Math.abs(rider.z - game.me.z) / (G.SEG * 25), 0, 1));
}

function drawPedestrian(it, cx, cy, scale, clip, nowMs) {
  const unit = scale * (W / 2);
  const worldW = 12 * G.PED.px;
  if (it.fly) {
    const f = it.fly;
    const age = (nowMs - f.born) / 1000;
    const img = S.pedestrianSprite(it.ped.look, 'fly');
    const dw = worldW * unit;
    const dh = (dw * img.height) / img.width;
    const lift = Math.sin(Math.min(1, age / 0.9) * Math.PI) * 900 * unit;
    ctx.save();
    ctx.translate(Math.round(cx + it.dx * G.ROAD_W * unit), Math.round(cy - dh / 2 - lift));
    ctx.rotate(age * 12 * f.spin);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
    return;
  }
  const pos = G.pedPos(it.ped, raceTime());
  const frame = Math.floor(nowMs / 220 + it.ped.id) % 2;
  const img = S.pedestrianSprite(it.ped.look, frame);
  const sx = cx + pos.x * G.ROAD_W * unit;
  if (pos.dir < 0) {
    ctx.save();
    ctx.translate(Math.round(sx) * 2, 0);
    ctx.scale(-1, 1);
    drawSprite(img, worldW, scale, Math.round(sx), cy, -0.5, -1, clip);
    ctx.restore();
  } else {
    drawSprite(img, worldW, scale, sx, cy, -0.5, -1, clip);
  }
}

function noStamina() {
  sfx.deny();
  game.staminaFlash = 0.6;
}

function remoteSounds() {
  const me = game.me;
  const nowMs = performance.now();
  for (const r of game.remote) {
    const prev = game.prevRemote.get(r.id);
    game.prevRemote.set(r.id, { hurt: r.hurtT > 0, crashed: r.state === 'crashed', atk: r.atk > 0, air: r.alt > 0 });
    if (!prev) continue;
    const vol = G.clamp(1 - Math.abs(r.z - me.z) / (G.SEG * 25), 0, 1);
    if (vol <= 0) continue;
    if (r.atk > 0 && !prev.atk) sfx.swing(r.weapon, vol * 0.6);
    if (r.alt > 0 && !prev.air) sfx.jump(vol * 0.6);
    if (r.state === 'crashed' && !prev.crashed) sfx.crash(vol * 0.8);
  }
}

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function nearestFoe() {
  const me = game.me;
  let best = null;
  let bd = Infinity;
  for (const r of game.remote) {
    if (r.state !== 'riding') continue;
    const dz = Math.abs(r.z - me.z);
    if (dz > G.SEG * 3) continue;
    const d = dz / G.SEG + Math.abs(r.x - me.x) * 5;
    if (d < bd) {
      bd = d;
      best = r;
    }
  }
  return best;
}

function project(p, worldY, worldZ, camX, camY, camZ) {
  p.camZ = worldZ - camZ;
  p.camY = worldY - camY;
  p.scale = CAMERA_DEPTH / p.camZ;
  p.x = Math.round(W / 2 + p.scale * -camX * (W / 2));
  p.y = Math.round(H / 2 - p.scale * p.camY * (H / 2));
  p.w = Math.round(p.scale * G.ROAD_W * (W / 2));
}

function quad(x1, y1, w1, x2, y2, w2, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1 - w1, y1);
  ctx.lineTo(x1 + w1, y1);
  ctx.lineTo(x2 + w2, y2);
  ctx.lineTo(x2 - w2, y2);
  ctx.closePath();
  ctx.fill();
}

function drawSegment(pr, seg, theme) {
  const { p1, p2 } = pr;
  const c = seg.color === 'dark' ? theme.dark : theme.light;
  ctx.fillStyle = c.grass;
  ctx.fillRect(0, p2.y, W, p1.y - p2.y);
  const r1 = p1.w / 7;
  const r2 = p2.w / 7;
  quad(p1.x - p1.w - r1 / 2, p1.y, r1 / 2, p2.x - p2.w - r2 / 2, p2.y, r2 / 2, c.rumble);
  quad(p1.x + p1.w + r1 / 2, p1.y, r1 / 2, p2.x + p2.w + r2 / 2, p2.y, r2 / 2, c.rumble);
  quad(p1.x, p1.y, p1.w, p2.x, p2.y, p2.w, c.road);
  if (seg.color === 'check') {
    const n = 10;
    for (let k = 0; k < n; k++) {
      if ((k + seg.index) % 2) continue;
      const a = -1 + (2 * k) / n + 1 / n;
      quad(p1.x + a * p1.w, p1.y, p1.w / n, p2.x + a * p2.w, p2.y, p2.w / n, '#f4f4f4');
    }
  } else if (c.lane) {
    if (seg.tile) drawTile(p1, p2, seg);
    const l1 = p1.w / 32;
    const l2 = p2.w / 32;
    for (let lane = 1; lane < G.LANES; lane++) {
      const a = -1 + (2 * lane) / G.LANES;
      quad(p1.x + a * p1.w, p1.y, l1, p2.x + a * p2.w, p2.y, l2, c.lane);
    }
  }
  if (pr.fog < 1) {
    ctx.globalAlpha = 1 - pr.fog;
    ctx.fillStyle = theme.fog;
    ctx.fillRect(0, p2.y, W, p1.y - p2.y);
    ctx.globalAlpha = 1;
  }
}

const TILE_COLORS = {
  boost: ['#1a8cff', '#7fe0ff', '#ffffff'],
  launch: ['#ff8a00', '#ffd040', '#ffffff'],
};

function drawTile(p1, p2, seg) {
  const t = seg.tile;
  const cols = TILE_COLORS[t.type];
  const inset = t.half === 1 ? 0.97 : 0.9;
  const pulse = (seg.index + Math.floor(performance.now() / 90)) % 3;
  quad(p1.x + t.x * p1.w, p1.y, t.half * inset * p1.w, p2.x + t.x * p2.w, p2.y, t.half * inset * p2.w, cols[pulse === 0 ? 1 : 0]);
  const lanes = Math.round(t.half * G.LANES);
  for (let k = 0; k < lanes; k++) {
    const cx = t.x - t.half + (2 * k + 1) / G.LANES;
    const w = 0.12;
    if (t.type === 'boost') {
      quad(p1.x + (cx - w) * p1.w, p1.y, w * 0.45 * p1.w, p2.x + cx * p2.w, p2.y, w * 0.45 * p2.w, cols[2]);
      quad(p1.x + (cx + w) * p1.w, p1.y, w * 0.45 * p1.w, p2.x + cx * p2.w, p2.y, w * 0.45 * p2.w, cols[2]);
    } else {
      quad(p1.x + cx * p1.w, p1.y, w * p1.w, p2.x + cx * p2.w, p2.y, w * 0.6 * p2.w, cols[pulse === 1 ? 2 : 1]);
    }
  }
}

function drawSprite(img, worldW, scale, x, y, ox, oy, clipY) {
  const dw = worldW * scale * (W / 2);
  const dh = (dw * img.height) / img.width;
  if (dw < 0.5 || dw > W * 4) return null;
  const dx = x + dw * ox;
  const dy = y + dh * oy;
  const clipH = clipY ? Math.max(0, dy + dh - clipY) : 0;
  if (clipH >= dh) return null;
  ctx.imageSmoothingEnabled = !img.pixel;
  ctx.drawImage(img, 0, 0, img.width, img.height - (img.height * clipH) / dh, dx, dy, dw, dh - clipH);
  return { dx, dy, dw, dh };
}

function drawBiker(name, flip, r, scale, sx, sy, clip) {
  const img = S.bikerFrame(name, r.color, !!r.bot, flip, r.weapon);
  if (!img) return null;
  const worldW = img.width * S.BIKER_PX;
  const ox = -img.anchor / img.width;
  const tucked = r.tuck && r.state === 'riding';
  if (tucked) {
    const glow = S.flashFrame(img, TUCK_GLOW);
    for (const [gx, gy] of [[-1, 0], [1, 0], [0, -1]]) drawSprite(glow, worldW, scale, sx + gx, sy + gy, ox, -1, clip);
  }
  const box = drawSprite(img, worldW, scale, sx, sy, ox, -1, clip);
  if (box && tucked) {
    ctx.globalAlpha = 0.35 + 0.2 * Math.sin(performance.now() / 90);
    drawSprite(S.flashFrame(img, TUCK_GLOW), worldW, scale, sx, sy, ox, -1, clip);
    ctx.globalAlpha = 1;
  }
  if (box && r.hurtT > 0 && Math.floor(performance.now() / 45) % 2 === 0) {
    const flash = S.flashFrame(img);
    drawSprite(flash, flash.width * S.BIKER_PX, scale, sx, sy, -img.anchor / img.width, -1, clip);
  }
  return box;
}

function riderFrame(r) {
  if (r.hurtT > 0) return ['hurt', false];
  if (r.slipT > 0 && !(r.atk > 0)) {
    const t = performance.now();
    return [Math.floor(t / 70) % 2 ? 'lean2' : 'lean3', Math.floor(t / 140) % 2 === 0];
  }
  if (r.stunT > 0 && !(r.atk > 0)) {
    const t = performance.now();
    return [Math.floor(t / 110) % 2 ? 'lean1' : 'lean2', Math.floor(t / 220) % 2 === 0];
  }
  if (r.atk > 0 && r.atkSide) {
    const p = 1 - r.atk / G.ATTACK_TIME;
    const armed = r.weapon && r.weapon !== 'none';
    if (p < 0.4) return [armed ? 'batonWind' : 'punchWind', r.atkSide < 0];
    if (p < 0.85) return [armed ? 'baton' : 'punch', r.atkSide < 0];
  }
  if (r.fin && r.speed < G.MAX_SPEED * 0.25) return ['victory', false];
  if (r.speed < G.MAX_SPEED * 0.03) return ['wait', false];
  const lean = game.leans.get(r.id) || 0;
  const a = Math.abs(lean) * Math.min(1, 0.4 + r.speed / G.MAX_SPEED);
  const name = a < 0.2 ? 'ride' : a < 0.5 ? 'lean1' : a < 0.85 ? 'lean2' : 'lean3';
  return [name, lean < 0];
}

const crashProgress = (r) => 1 - r.crashT / G.CRASH_TIME;

function crashFrame(p) {
  if (p < 0.14) return 'slide';
  if (p < 0.55) return S.TUMBLE[Math.min(S.TUMBLE.length - 1, Math.floor(((p - 0.14) / 0.41) * S.TUMBLE.length))];
  if (p < 0.78) return 'lie';
  if (p < 0.86) return 'rise1';
  if (p < 0.93) return 'rise2';
  return 'stand';
}

function drawRiderAt(r, sx, sy, scale, clip, isMe) {
  const alt = (r.alt || 0) * (isMe ? 0.4 : 1);
  if (alt > 0) {
    const unit = scale * (W / 2);
    const sw = 200 * unit * Math.max(0.4, 1 - alt / 2000);
    if (!isMe && sy < (clip || H)) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(Math.round(sx - sw / 2), Math.round(sy - Math.max(1, sw * 0.12)), Math.max(1, Math.round(sw)), Math.max(1, Math.round(sw * 0.14)));
    }
    sy -= alt * unit;
    clip = 0;
  }
  const blink = r.invuln && Math.floor(performance.now() / 90) % 2;
  if (blink) ctx.globalAlpha = 0.35;
  let box;
  if (r.state === 'crashed') {
    const p = crashProgress(r);
    const name = crashFrame(p);
    const tumbling = p >= 0.14 && p < 0.55;
    const fly = tumbling ? Math.sin(((p - 0.14) / 0.41) * Math.PI) * 300 * scale * (W / 2) : 0;
    box = drawBiker(name, r.atkSide < 0, r, scale, sx, sy - fly, tumbling ? 0 : clip);
  } else {
    const [name, flip] = riderFrame(r);
    box = drawBiker(name, flip, r, scale, sx, sy, clip);
  }
  ctx.globalAlpha = 1;
  if (box && r.state === 'riding') drawPowerFx(r, box);
  if (box && r.cop && r.state === 'riding') drawCopLights(box);
  if (box && !isMe && r.id === game.revengeOn) drawRevengeMark(box);
  if (box && r.state === 'riding') game.boxes.set(r.id, box);
  if (box && !isMe && (!r.bot || r.cop) && box.dw > 6) game.tags.push({ name: r.cop ? 'COP' : r.name, color: r.cop ? '#5aa0ff' : r.color, x: sx, y: box.dy - (r.cop ? box.dh * 0.12 : 0) });
}

function drawPowerFx(r, box) {
  const now = performance.now();
  if (r.jetT > 0) {
    const f = Math.floor(now / 50) % 2;
    const w = Math.max(1, Math.round(box.dw * 0.16));
    const h = Math.max(2, Math.round(box.dh * (0.25 + f * 0.1)));
    for (const x of [0.32, 0.68]) {
      ctx.fillStyle = '#ff7020';
      ctx.fillRect(Math.round(box.dx + box.dw * x - w / 2), Math.round(box.dy + box.dh * 0.92), w, h);
      ctx.fillStyle = '#fff080';
      ctx.fillRect(Math.round(box.dx + box.dw * x - w / 4), Math.round(box.dy + box.dh * 0.92), Math.max(1, Math.round(w / 2)), Math.round(h * 0.6));
    }
  }
  if (r.shieldT > 0) {
    const fading = r.shieldT < 0.8 && Math.floor(now / 70) % 2;
    if (fading) return;
    const cx = box.dx + box.dw / 2;
    const cy = box.dy + box.dh * 0.55;
    const rx = box.dw * 0.75;
    const ry = box.dh * 0.68;
    ctx.globalAlpha = 0.22 + 0.08 * Math.sin(now / 90);
    ctx.fillStyle = '#7fd0ff';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = '#d8f2ff';
    ctx.lineWidth = Math.max(1, Math.round(box.dw * 0.03));
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

function screenAt(z, x, baseIndex, n) {
  const i = Math.floor(z / G.SEG) - baseIndex;
  if (i < 1 || i >= n) return null;
  const pr = game.proj[i];
  if (pr.p1.camZ <= CAMERA_DEPTH) return null;
  const t = (z - pr.seg.index * G.SEG) / G.SEG;
  const scale = G.lerp(pr.p1.scale, pr.p2.scale, t);
  const y = G.lerp(pr.p1.y, pr.p2.y, t);
  if (y > pr.clip) return null;
  return { x: G.lerp(pr.p1.x, pr.p2.x, t) + scale * x * G.ROAD_W * (W / 2), y, scale };
}

function updateTrails() {
  const seen = new Set();
  for (const r of game.remote) {
    if (r.cop) continue;
    seen.add(r.id);
    let trail = game.trails.get(r.id);
    const tail = trail?.[trail.length - 1];
    if (!trail || r.state !== 'riding' || (tail && r.z < tail.z - G.SEG)) {
      trail = [];
      game.trails.set(r.id, trail);
    }
    if (r.state !== 'riding') continue;
    if (!trail.length || r.z - trail[trail.length - 1].z >= G.WIND.sampleEvery) trail.push({ z: r.z, x: r.x });
    while (trail.length && trail[0].z < r.z - G.WIND.len - G.SEG * 4) trail.shift();
  }
  for (const id of game.trails.keys()) if (!seen.has(id)) game.trails.delete(id);
}

function windLeaders() {
  return game.remote.filter((r) => !r.cop).map((r) => ({ rider: r, trail: game.trails.get(r.id) || [] }));
}

function drawWindTraces(baseIndex, n, nowMs) {
  const spacing = G.SEG * 4;
  const phase = ((nowMs / 1000) * G.SEG * 25) % spacing;
  for (const r of game.remote) {
    if (r.cop || r.state !== 'riding' || r.speed < G.WIND.minSpeed) continue;
    const trail = game.trails.get(r.id) || [];
    const mine = game.draftLeader === r.id;
    for (let d = G.WIND.minGap + phase; d < G.WIND.len; d += spacing) {
      const z1 = r.z - d;
      const z2 = z1 - G.SEG * 1.4;
      const x1 = G.trailX(trail, r.z, r.x, z1);
      const x2 = G.trailX(trail, r.z, r.x, z2);
      if (x1 === null || x2 === null) break;
      const fade = 0.35 + 0.65 * (1 - d / G.WIND.len);
      ctx.strokeStyle = mine ? `rgba(127,224,255,${0.95 * fade})` : `rgba(255,255,255,${0.45 * fade})`;
      for (const off of [-0.05, 0.05]) {
        const a = screenAt(z1, x1 + off, baseIndex, n);
        const b = screenAt(z2, x2 + off, baseIndex, n);
        if (!a || !b) continue;
        ctx.lineWidth = Math.max(1, a.scale * (W / 2) * 25);
        ctx.beginPath();
        ctx.moveTo(Math.round(a.x), Math.round(a.y));
        ctx.lineTo(Math.round(b.x), Math.round(b.y));
        ctx.stroke();
      }
    }
  }
}

function drawRevengeMark(box) {
  const pulse = 0.6 + 0.4 * Math.sin(performance.now() / 120);
  const s = Math.max(3, Math.round(box.dw * 0.22 * pulse + 2));
  const cx = Math.round(box.dx + box.dw / 2);
  const cy = Math.round(box.dy - s - 2);
  ctx.fillStyle = '#ff2a20';
  ctx.fillRect(cx - s, cy, s * 2 + 1, 1);
  ctx.fillRect(cx, cy - s, 1, s * 2 + 1);
  ctx.strokeStyle = '#ff2a20';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx + 0.5, cy + 0.5, s * 0.7, 0, Math.PI * 2);
  ctx.stroke();
}

function drawCopLights(box) {
  const on = Math.floor(performance.now() / 160) % 2;
  const w = Math.max(1, Math.round(box.dw * 0.12));
  const h = Math.max(1, Math.round(w * 0.6));
  const cx = Math.round(box.dx + box.dw * 0.5);
  const y = Math.round(box.dy - h);
  ctx.fillStyle = on ? '#ff2020' : '#501010';
  ctx.fillRect(cx - w, y, w, h);
  ctx.fillStyle = on ? '#102050' : '#2060ff';
  ctx.fillRect(cx, y, w, h);
}

function mixHex(a, b, t) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (s) => Math.round(G.lerp((pa >> s) & 255, (pb >> s) & 255, t));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

function drawBackground(playerY) {
  const { theme } = game;
  const horizon = Math.round(H / 2 + 14);
  const bands = 12;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle = mixHex(theme.sky[0], theme.sky[1], i / (bands - 1));
    const y0 = Math.floor((i * horizon) / bands);
    ctx.fillRect(0, y0, W, Math.ceil(horizon / bands) + 1);
  }
  ctx.fillStyle = theme.sky[1];
  ctx.fillRect(0, horizon, W, H - horizon);
  ctx.fillStyle = theme.night ? '#f4f1d0' : '#fff8d8';
  ctx.beginPath();
  ctx.arc(254, 28, theme.night ? 9 : 11, 0, Math.PI * 2);
  ctx.fill();
  if (theme.night) {
    ctx.fillStyle = theme.sky[0];
    ctx.beginPath();
    ctx.arc(258, 25, 8, 0, Math.PI * 2);
    ctx.fill();
  }
  const img = game.hills;
  const dw = 533;
  const dh = (img.height * dw) / img.width;
  const y = H / 2 + 10 - dh + G.clamp(playerY * 0.0007, -14, 14);
  let ox = -(((game.hillOffset % 1) + 1) % 1) * dw;
  ctx.imageSmoothingEnabled = true;
  for (; ox < W; ox += dw) ctx.drawImage(img, Math.round(ox), Math.round(y), dw, dh);
}

function trackWrecks(r) {
  if (r.state !== 'crashed') {
    game.wrecks.delete(r.id);
    return;
  }
  if (!game.wrecks.has(r.id) && crashProgress(r) >= 0.14) game.wrecks.set(r.id, { z: r.z, x: r.x, color: r.color, bot: r.bot });
}

function updateLeans(dt) {
  for (const r of [...game.remote, game.me]) {
    const prev = game.leans.get(r.id) || 0;
    const target = r.state === 'riding' ? r.lean || 0 : 0;
    game.leans.set(r.id, prev + (target - prev) * Math.min(1, dt * 6));
    trackWrecks(r);
  }
}

function render() {
  const { me, track, theme, proj } = game;
  const segs = track.segments;
  const nowMs = performance.now();
  updateLeans(Math.min(0.1, (nowMs - (game.lastRender || nowMs)) / 1000));
  game.lastRender = nowMs;
  game.tags = [];
  game.boxes = new Map();
  ctx.save();
  if (game.shake > 0) ctx.translate(Math.round((Math.random() - 0.5) * 5 * game.shake), Math.round((Math.random() - 0.5) * 5 * game.shake));

  const camZ = Math.max(0, me.z - PLAYER_Z);
  const baseIndex = Math.floor(camZ / G.SEG);
  const base = segs[baseIndex];
  const basePercent = (camZ % G.SEG) / G.SEG;
  const pSeg = G.findSegment(track, me.z);
  const pPercent = (me.z % G.SEG) / G.SEG;
  const playerY = G.lerp(pSeg.y1, pSeg.y2, pPercent);
  const camY = playerY + CAMERA_HEIGHT + (me.alt || 0) * 0.5;
  const camX = me.x * G.ROAD_W;

  drawBackground(playerY);

  let maxy = H;
  let x = 0;
  let dx = -(base.curve * basePercent);
  const n = Math.min(DRAW_DISTANCE, segs.length - baseIndex);
  for (let i = 0; i < n; i++) {
    const seg = segs[baseIndex + i];
    const pr = proj[i];
    pr.seg = seg;
    pr.fog = 1 / Math.pow(Math.E, (i / DRAW_DISTANCE) ** 2 * FOG_DENSITY);
    pr.clip = maxy;
    project(pr.p1, seg.y1, seg.index * G.SEG, camX - x, camY, camZ);
    project(pr.p2, seg.y2, (seg.index + 1) * G.SEG, camX - x - dx, camY, camZ);
    x += dx;
    dx += seg.curve;
    if (pr.p1.camZ <= CAMERA_DEPTH || pr.p2.y >= pr.p1.y || pr.p2.y >= maxy) continue;
    drawSegment(pr, seg, theme);
    maxy = pr.p1.y;
  }

  drawWindTraces(baseIndex, n, nowMs);

  const buckets = new Map();
  const add = (z, item) => {
    const i = Math.floor(z / G.SEG) - baseIndex;
    if (i < 1 || i >= n) return;
    item.z = z;
    let b = buckets.get(i);
    if (!b) buckets.set(i, (b = []));
    b.push(item);
  };
  for (const c of game.traffic.cars) if (!c.dead) add(c.z, { car: c });
  for (const r of game.remote) add(r.z, { rider: r });
  for (const w of game.wrecks.values()) add(w.z, { wreck: w });
  for (const p of track.peds) {
    const fly = game.pedFly.get(p.id);
    if (fly) {
      const age = (nowMs - fly.born) / 1000;
      if (age > 0.9) {
        game.pedFly.delete(p.id);
        continue;
      }
      add(fly.z + fly.vz * age, { ped: p, fly, dx: fly.x + fly.vx * age });
    } else if ((game.pedUntil.get(p.id) || 0) <= serverNow()) {
      add(p.z, { ped: p });
    }
  }
  const sNow = serverNow();
  for (const p of track.pickups) if ((game.pickupUntil.get(p.id) || 0) <= sNow) add(p.z, { pickup: p });
  for (const sl of game.slicks) add(sl.z, { slick: sl });
  for (const m of game.missiles) add(m.z, { missile: m });
  for (const a of game.armors) {
    a.box = null;
    add(a.z, { armor: a });
  }
  for (const b of game.bullets) add(b.z, { bullet: b });
  game.booms = game.booms.filter((b) => nowMs - b.born < 700);
  for (const b of game.booms) add(b.z, { boom: b });
  add(me.z, { me: true });

  for (let i = n - 1; i > 0; i--) {
    const pr = proj[i];
    const seg = pr.seg;
    if (pr.p1.camZ <= CAMERA_DEPTH) continue;
    for (const sp of seg.sprites) {
      const img = S.scenerySprite(sp, theme.night);
      const sx = pr.p1.x + pr.p1.scale * sp.offset * G.ROAD_W * (W / 2);
      drawSprite(img, S.sceneryWorldW(sp.type), pr.p1.scale, sx, pr.p1.y, -0.5, -1, pr.clip);
    }
    if (seg.banner) drawBanner(pr, seg.banner);
    const items = buckets.get(i);
    if (!items) continue;
    items.sort((a, b) => b.z - a.z);
    for (const it of items) {
      const t = (it.z - seg.index * G.SEG) / G.SEG;
      const scale = G.lerp(pr.p1.scale, pr.p2.scale, t);
      const cx = G.lerp(pr.p1.x, pr.p2.x, t);
      const cy = G.lerp(pr.p1.y, pr.p2.y, t);
      if (it.me) {
        drawMe();
      } else if (it.car) {
        const c = it.car;
        const img = S.carSprite(c.type, c.color, c.oncoming, theme.night);
        drawSprite(img, S.carWorldW(c.type), scale, cx + scale * c.x * G.ROAD_W * (W / 2), cy, -0.5, -1, pr.clip);
      } else if (it.slick) {
        const img = S.oilSlickSprite();
        drawSprite(img, G.OIL.half * 2 * G.ROAD_W * 1.15, scale, cx + scale * it.slick.x * G.ROAD_W * (W / 2), cy, -0.5, -0.6, pr.clip);
      } else if (it.armor) {
        drawArmor(it.armor, cx + scale * it.armor.x * G.ROAD_W * (W / 2), cy, scale, pr.clip, nowMs);
      } else if (it.bullet) {
        drawBullet(cx + scale * it.bullet.x * G.ROAD_W * (W / 2), cy, scale, pr.clip);
      } else if (it.missile) {
        drawMissile(it.missile, cx + scale * it.missile.x * G.ROAD_W * (W / 2), cy, scale, pr.clip, nowMs);
      } else if (it.boom) {
        drawBoom(it.boom, cx + scale * it.boom.x * G.ROAD_W * (W / 2), cy, scale, pr.clip, nowMs);
      } else if (it.ped) {
        drawPedestrian(it, cx, cy, scale, pr.clip, nowMs);
      } else if (it.pickup) {
        drawPickup(it.pickup, cx + scale * it.pickup.x * G.ROAD_W * (W / 2), cy, scale, pr.clip, nowMs);
      } else if (it.wreck) {
        const w = it.wreck;
        drawBiker('wreck', false, w, scale, cx + scale * w.x * G.ROAD_W * (W / 2), cy, pr.clip);
      } else {
        const r = it.rider;
        drawRiderAt(r, cx + scale * r.x * G.ROAD_W * (W / 2), cy, scale, pr.clip, false);
      }
    }
  }

  drawHitFx(nowMs);

  if (theme.night) {
    const g = ctx.createRadialGradient(W / 2, H * 0.78, 20, W / 2, H * 0.6, W * 0.7);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,20,0.55)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
  hud.imageSmoothingEnabled = false;
  hud.drawImage(low, 0, 0, HW, HH);
  if (game.flash > 0) {
    hud.fillStyle = `rgba(200,0,0,${game.flash * 1.4})`;
    hud.fillRect(0, 0, HW, HH);
  }
  drawHud();
}

function drawArmor(a, px, py, scale, clip, nowMs) {
  const vx = a.prevX == null ? 0 : (a.x - a.prevX) / Math.max(0.001, (nowMs - a.prevT) / 1000);
  a.prevX = a.x;
  a.prevT = nowMs;
  a.lean = G.lerp(a.lean || 0, G.clamp(vx / 0.25, -1, 1), 0.15);
  const img = S.policeCarFrame(4 + Math.round(a.lean * 2));
  if (!img) return;
  const box = drawSprite(img, S.carWorldW('armored') * 1.05, scale, px, py, -0.5, -1, clip);
  if (!box) return;
  const k = box.dw / img.width;
  const at = (x, y, w, h, col) => {
    const yy = box.dy + y * k;
    if (clip && yy > clip) return;
    ctx.fillStyle = col;
    ctx.fillRect(Math.round(box.dx + x * k), Math.round(yy), Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
  };
  if (Math.floor(nowMs / 140) % 2) at(12, 1, 7, 3, '#a8d8ff');
  else at(21, 1, 7, 3, '#ffb0b0');
  const braking = a.ph === 'brake';
  const warnBlink = a.ph === 'warn' && a.tm < 0.6 && Math.floor(nowMs / 80) % 2;
  if (braking || warnBlink) {
    const col = braking ? '#ff4030' : '#ff9070';
    at(5, 15, 7, 3, col);
    at(29, 15, 7, 3, col);
    if (braking) {
      ctx.globalAlpha = 0.25;
      at(2, 14, 36, 5, '#ff2010');
      ctx.globalAlpha = 1;
    }
  }
  a.box = box;
  game.boxes.set(a.id, box);
}

function drawBullet(px, py, scale, clip) {
  const unit = scale * (W / 2);
  const y = py - 160 * unit;
  if (clip && y > clip) return;
  const w = Math.max(1, Math.round(30 * unit));
  const h = Math.max(2, Math.round(110 * unit));
  ctx.fillStyle = '#fff6a0';
  ctx.fillRect(Math.round(px - w / 2), Math.round(y - h), w, h);
  ctx.fillStyle = '#ffb020';
  ctx.fillRect(Math.round(px - w / 2), Math.round(y - h / 3), w, Math.max(1, Math.round(h / 3)));
}

function drawArmorIndicators() {
  for (const a of game.armors) drawArmorIndicator(a);
}

function drawArmorIndicator(a) {
  const box = a.box;
  if (!box || box.dw < 8) return;
  const cx = (box.dx + box.dw / 2) * PX;
  const y = Math.max(40, box.dy * PX - 14);
  const w = G.clamp(box.dw * PX * 0.7, 60, 160);
  if (a.hp < G.ARMOR.health) {
    hud.fillStyle = 'rgba(0,0,0,0.7)';
    hud.fillRect(Math.round(cx - w / 2 - 2), y - 14, Math.round(w + 4), 6);
    hud.fillStyle = '#38c838';
    hud.fillRect(Math.round(cx - w / 2), y - 13, Math.round((w * Math.max(0, a.hp)) / G.ARMOR.health), 4);
  }
  if (a.ph === 'warn') {
    const k = G.clamp(a.tm / G.ARMOR.warn, 0, 1);
    hud.fillStyle = 'rgba(0,0,0,0.7)';
    hud.fillRect(Math.round(cx - w / 2 - 3), y - 3, Math.round(w + 6), 12);
    hud.fillStyle = k > 0.5 ? '#f8d820' : k > 0.25 ? '#ff9020' : '#ff3020';
    hud.fillRect(Math.round(cx - w / 2), y, Math.round(w * k), 6);
    if (k < 0.3 && Math.floor(performance.now() / 90) % 2) hudText('!', cx, y - 6, 22, '#ff3020', 'center');
  } else if (a.ph === 'brake') {
    hudText('BRAKE!', cx, y + 6, 18, '#ff3020', 'center');
  }
}

function drawMissile(m, px, py, scale, clip, nowMs) {
  const unit = scale * (W / 2);
  const img = S.missileSprite(Math.floor(nowMs / 60));
  const lift = G.MISSILE.alt * unit;
  if (py < clip) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    const sw = Math.max(1, 90 * unit);
    ctx.fillRect(Math.round(px - sw / 2), Math.round(py - 1), Math.round(sw), Math.max(1, Math.round(sw * 0.12)));
  }
  drawSprite(img, img.width * S.BIKER_PX * 1.6, scale, px, py - lift, -0.5, -0.5, clip);
}

const BOOM_PUFFS = Array.from({ length: 9 }, (_, i) => ({ a: (i / 9) * Math.PI * 2, d: i ? 0.55 + (i % 3) * 0.18 : 0, r: i ? 0.45 + ((i * 7) % 4) * 0.08 : 0.7 }));

function drawBoom(b, px, py, scale, clip, nowMs) {
  const unit = scale * (W / 2);
  const age = (nowMs - b.born) / 700;
  const size = (90 + 260 * Math.sqrt(age)) * unit;
  const cy = py - (150 + 200 * age) * unit;
  if (size < 1 || cy - size > (clip || H)) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, clip || H);
  ctx.clip();
  const layers = age < 0.25 ? ['#ffffff', '#fff070', '#ffb030'] : age < 0.55 ? ['#ffd040', '#ff7020', '#c02010'] : ['#ff7020', '#602018', '#302020'];
  layers.forEach((col, li) => {
    ctx.fillStyle = col;
    ctx.globalAlpha = age < 0.7 ? 1 : 1 - (age - 0.7) / 0.3;
    const k = 1 - li * 0.3;
    for (const p of BOOM_PUFFS) {
      const r = Math.max(1, Math.round(size * p.r * k));
      ctx.beginPath();
      ctx.arc(Math.round(px + Math.cos(p.a) * p.d * size), Math.round(cy + Math.sin(p.a) * p.d * size * 0.7), r, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  ctx.restore();
}

function missileWarning(dt) {
  const me = game.me;
  const m = game.missiles.find((x) => x.tg === me.id);
  game.lockEta = null;
  if (!m || me.state !== 'riding' || me.fin) return;
  const eta = (me.z - m.z) / Math.max(G.SEG, m.s - me.speed);
  if (eta < 0) return;
  game.lockEta = eta;
  game.lockBeep -= dt;
  if (game.lockBeep <= 0) {
    sfx.lock(eta < 0.5);
    game.lockBeep = G.clamp(eta * 0.25, 0.06, 0.4);
  }
}

function drawMissileWarning() {
  const eta = game.lockEta;
  if (eta == null) return;
  const blink = Math.floor(performance.now() / (eta < 0.5 ? 60 : 150)) % 2;
  const cx = HW / 2;
  const y = 290;
  const k = G.clamp(1 - eta / 3, 0, 1);
  hud.fillStyle = 'rgba(0,0,0,0.6)';
  hud.fillRect(cx - 110, y - 8, 220, 16);
  hud.fillStyle = eta < 0.5 ? '#ff3020' : '#ff9020';
  hud.fillRect(cx - 106, y - 4, Math.round(212 * k), 8);
  if (blink) {
    hud.imageSmoothingEnabled = false;
    const icon = S.weaponSprite('missile');
    hud.drawImage(icon, cx - 110 - icon.width * 3 - 8, y - icon.height * 1.5, icon.width * 3, icon.height * 3);
  }
  if (eta < 0.5 && blink) hudText('JUMP!', cx, y - 18, 28, '#ff3020', 'center');
}

function drawPickup(p, px, py, scale, clip, nowMs) {
  const img = S.weaponSprite(p.type);
  const unit = scale * (W / 2);
  const worldW = img.width * S.BIKER_PX * 2.4;
  const sw = worldW * unit;
  if (sw < 1) return;
  if (py < clip) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(Math.round(px - sw * 0.4), Math.round(py - Math.max(1, sw * 0.06)), Math.max(1, Math.round(sw * 0.8)), Math.max(1, Math.round(sw * 0.08)));
  }
  const bob = (Math.sin(nowMs / 170 + p.id) * 0.5 + 0.5) * 120 * unit;
  const cy = py - 140 * unit - bob - sw * 0.2;
  if (cy < clip) {
    const pulse = 0.35 + 0.25 * Math.sin(nowMs / 120 + p.id);
    const glow = ctx.createRadialGradient(px, cy, 0, px, cy, sw * 0.75);
    glow.addColorStop(0, `rgba(255,230,90,${pulse})`);
    glow.addColorStop(1, 'rgba(255,230,90,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(px - sw, cy - sw, sw * 2, sw * 2);
  }
  const box = drawSprite(img, worldW, scale, px, py - 140 * unit - bob, -0.5, -1, clip);
  if (box && Math.floor(nowMs / 140 + p.id) % 4 === 0) {
    ctx.fillStyle = '#fff';
    const sx = Math.round(box.dx + box.dw * (0.2 + ((p.id * 37) % 60) / 100));
    const sy = Math.round(box.dy - 1);
    ctx.fillRect(sx - 1, sy, 3, 1);
    ctx.fillRect(sx, sy - 1, 1, 3);
  }
}

function drawMe() {
  const me = game.me;
  const scale = CAMERA_DEPTH / PLAYER_Z;
  const bounce = me.state === 'riding' && Math.random() < (me.speed / G.MAX_SPEED) * 0.4 ? 1 : 0;
  drawRiderAt(me, W / 2, H - 2 - bounce, scale, 0, true);
}

function drawBanner(pr, text) {
  const { p1 } = pr;
  const unit = p1.scale * (W / 2);
  const poleH = (S.sceneryWorldW('pole') * 420) / 30;
  const top = p1.y - poleH * unit;
  const bh = 320 * unit;
  const left = p1.x - 1.12 * p1.w;
  const right = p1.x + 1.12 * p1.w;
  if (top + bh > pr.clip || right - left < 4) return;
  ctx.fillStyle = '#111';
  ctx.fillRect(left, top, right - left, bh);
  ctx.fillStyle = text === 'FINISH' ? '#e8c020' : '#b02818';
  ctx.fillRect(left + bh * 0.08, top + bh * 0.08, right - left - bh * 0.16, bh * 0.84);
  ctx.fillStyle = text === 'FINISH' ? '#111' : '#fff';
  ctx.font = `bold ${Math.max(4, Math.round(bh * 0.7))}px ${PIXEL_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, (left + right) / 2, top + bh * 0.55);
  ctx.textBaseline = 'alphabetic';
}

function bar(x, y, w, h, frac, color, label) {
  hud.fillStyle = '#000';
  hud.fillRect(x - 3, y - 3, w + 6, h + 6);
  hud.fillStyle = '#3a0d0d';
  hud.fillRect(x, y, w, h);
  hud.fillStyle = color;
  hud.fillRect(x, y, Math.round((w * G.clamp(frac, 0, 1)) / 6) * 6, h);
  if (label) {
    hud.font = `10px ${PIXEL_FONT}`;
    hud.textAlign = 'left';
    hud.fillStyle = '#000';
    hud.fillText(label, x + 2, y - 8);
    hud.fillStyle = '#fff';
    hud.fillText(label, x, y - 10);
  }
}

function staminaBar(x, stamina, flash) {
  const exhausted = !(stamina > 0);
  const blink = Math.floor(performance.now() / 200) % 2;
  const label = exhausted ? (blink ? 'EXHAUSTED x3 DMG' : '') : 'STAMINA';
  bar(x, HH - 26, 228, 8, stamina / G.MAX_STAMINA, flash && blink ? '#e83820' : stamina >= G.JUMP_COST ? '#f8d820' : stamina >= G.HOP_COST ? '#e8a020' : '#a05818', label);
  hud.fillStyle = 'rgba(255,255,255,0.6)';
  for (const mark of [G.HOP_COST, G.JUMP_COST]) hud.fillRect(x + 228 * (mark / G.MAX_STAMINA) - 1, HH - 28, 2, 12);
}

function hudText(text, x, y, size, color, align = 'left') {
  hud.font = `${Math.round(size * 0.6)}px ${PIXEL_FONT}`;
  hud.textAlign = align;
  hud.fillStyle = '#000';
  hud.fillText(text, x + 3, y + 3);
  hud.fillStyle = color;
  hud.fillText(text, x, y);
}

function drawHud() {
  const { me, track } = game;
  const t = raceTime();
  const all = [...game.remote, me];
  const ranked = G.rankRiders(all);
  const pos = ranked.findIndex((r) => r.id === me.id) + 1;

  drawDamageNumbers(performance.now());
  hud.font = `10px ${PIXEL_FONT}`;
  hud.textAlign = 'center';
  for (const tag of game.tags) {
    hud.fillStyle = '#000';
    hud.fillText(tag.name, tag.x * PX + 2, tag.y * PX - 4);
    hud.fillStyle = tag.color;
    hud.fillText(tag.name, tag.x * PX, tag.y * PX - 6);
  }

  hudText(`${ordinal(pos)}`, 20, 56, 44, '#f8d820');
  hudText(`/${ranked.length}`, 20 + hud.measureText(ordinal(pos)).width + 8, 56, 24, '#fff');
  hudText(fmtTime(me.fin || Math.max(0, t)), 20, 88, 22, '#fff');
  hudText(`${Math.round((me.speed / G.MAX_SPEED) * G.TOP_MPH)}`, HW - 80, 56, 44, me.tuck ? TUCK_GLOW : me.boostT > 0 ? '#7fe0ff' : '#fff', 'right');
  hudText('MPH', HW - 20, 56, 20, '#f8d820', 'right');
  if (me.boostT > 0 || me.tuck) {
    hud.fillStyle = 'rgba(200,240,255,0.55)';
    const ph = (performance.now() / 4) % HH;
    for (let i = 0; i < 6; i++) {
      const y = (ph + i * 97) % HH;
      hud.fillRect(0, y, 40 + (i % 3) * 20, 3);
      hud.fillRect(HW - 40 - ((i + 1) % 3) * 20, (y + 48) % HH, 40 + ((i + 1) % 3) * 20, 3);
    }
  }

  const tx = 270;
  const tw = HW - 540;
  const span = track.finishZ - track.startZ;
  hud.fillStyle = '#000';
  hud.fillRect(tx - 6, 14, tw + 12, 18);
  hud.fillStyle = '#666';
  hud.fillRect(tx, 21, tw, 3);
  hud.fillStyle = '#fff';
  hud.fillRect(tx + tw - 3, 16, 6, 14);
  for (const r of all) {
    const f = G.clamp((r.z - track.startZ) / span, 0, 1);
    const isMe = r.id === me.id;
    const s = isMe ? 9 : r.cop ? 7 : r.bot ? 3 : 6;
    hud.fillStyle = isMe ? '#fff' : r.cop ? (Math.floor(performance.now() / 160) % 2 ? '#ff2020' : '#2060ff') : r.bot ? '#999' : r.color;
    hud.fillRect(Math.round(tx + f * tw - s / 2), 23 - s / 2, s, s);
    if (isMe) {
      hud.fillStyle = me.color;
      hud.fillRect(Math.round(tx + f * tw - 3), 20, 6, 6);
    }
  }

  bar(20, HH - 58, 228, 12, me.health / G.MAX_HEALTH, me.health > 35 ? '#38c838' : '#e83820', `YOU ${G.WEAPONS[me.weapon].label.toUpperCase()}`);
  staminaBar(20, me.stamina, game.staminaFlash > 0);
  if (me.state === 'riding' && me.health < G.MAX_HEALTH && me.hurtAge >= G.HEALTH_REGEN_DELAY && Math.floor(performance.now() / 300) % 2) {
    hudText('+', 254, HH - 44, 22, '#38c838');
  }
  if (me.weapon !== 'none') {
    hud.imageSmoothingEnabled = false;
    const icon = S.weaponSprite(me.weapon);
    hud.drawImage(icon, 262, HH - 74, icon.width * 3, icon.height * 3);
  }
  drawArmorIndicators();
  drawMissileWarning();
  if (me.item) {
    hud.imageSmoothingEnabled = false;
    const can = S.weaponSprite(me.item);
    hud.drawImage(can, 262, HH - 40, can.width * 3, can.height * 3);
    if (!IS_TOUCH) {
      hud.font = `8px ${PIXEL_FONT}`;
      hud.textAlign = 'left';
      hud.fillStyle = '#fff';
      hud.fillText('C', 262 + can.width * 3 + 4, HH - 18);
    }
  }
  const btnItem = $('btnOil');
  btnItem.classList.toggle('hidden', !me.item);
  const label = { missile: 'FIRE', minigun: 'SHOOT', shield: 'SHIELD', oil: 'OIL' }[me.item] || 'ITEM';
  if (btnItem.textContent !== label) btnItem.textContent = label;
  const foe = nearestFoe();
  if (foe) {
    bar(HW - 248, HH - 58, 228, 12, foe.health / G.MAX_HEALTH, '#f08020', `${foe.name.toUpperCase()}${foe.weapon !== 'none' ? ' ' + foe.weapon.toUpperCase() : ''}`);
    staminaBar(HW - 248, foe.stamina, false);
  }

  if (t < 0) {
    const n = Math.ceil(-t);
    if (n <= 3) hudText(String(n), HW / 2, HH / 2 - 40, 120, '#f8d820', 'center');
    else hudText('GET READY', HW / 2, HH / 2 - 40, 56, '#fff', 'center');
  }

  const now = performance.now();
  game.msgs = game.msgs.filter((m) => m.until > now);
  game.msgs.forEach((m, i) => {
    const age = (now - m.born) / 1000;
    const size = 50 + Math.max(0, 0.15 - age) * 120;
    hudText(m.text, HW / 2, 180 + i * 50, size, m.color, 'center');
  });

  game.feed = game.feed.filter((f) => now - f.t < 4000).slice(-3);
  hud.font = `9px ${PIXEL_FONT}`;
  hud.textAlign = 'right';
  game.feed.forEach((f, i) => {
    hud.fillStyle = 'rgba(0,0,0,0.6)';
    const w = hud.measureText(f.msg).width;
    hud.fillRect(HW - 28 - w, 76 + i * 22, w + 16, 19);
    hud.fillStyle = '#fff';
    hud.fillText(f.msg, HW - 20, 90 + i * 22);
  });

  if (me.fin) hudText('WAITING FOR THE OTHERS', HW / 2, HH - 70, 22, '#fff', 'center');
  hud.font = `8px ${PIXEL_FONT}`;
  hud.textAlign = 'left';
  hud.fillStyle = 'rgba(255,255,255,0.5)';
}

let last = performance.now();
let acc = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (game && !game.over) {
    game.remote = predictRemote(dt);
    game.missiles = predictMissiles();
    game.armors = predictArmor();
    game.bullets = predictBullets();
    missileWarning(dt);
    updateTrails();
    acc += dt;
    while (acc >= STEP) {
      update(STEP);
      acc -= STEP;
    }
    if (now - game.lastSend > SEND_MS) {
      game.lastSend = now;
      send({ t: 'st', s: G.packRider(game.me), ts: Math.round(serverNow()) });
    }
    const me = game.me;
    const analog = stickInput();
    const throttle = (analog ? analog.up > 0.3 : !!keys.up) && !me.fin && me.state === 'riding';
    if (throttle && !game.wasThrottle) sfx.rev();
    game.wasThrottle = throttle;
    setEngine({
      ratio: me.speed / G.MAX_SPEED,
      riding: me.state === 'riding',
      throttle,
      braking: (analog ? analog.down > 0.3 : !!keys.down) || !!me.fin,
      offroad: Math.abs(me.x) > 1,
      drafting: me.boostT > 0 || me.tuck,
    });
    remoteSounds();
    let near = Infinity;
    for (const a of game.armors) near = Math.min(near, Math.abs(a.z - me.z));
    for (const r of game.remote) if (r.cop && r.state === 'riding') near = Math.min(near, Math.abs(r.z - me.z));
    setSiren(G.clamp(1 - near / (G.SEG * 40), 0, 1));
    render();
  } else if (game?.over) {
    render();
  } else {
    acc = 0;
    drawAttract(now);
    hud.imageSmoothingEnabled = false;
    hud.drawImage(low, 0, 0, HW, HH);
  }
  requestAnimationFrame(frame);
}

const ATTRACT_SKY = ['#120a24', '#2a1240', '#4a1a52', '#7a2a5a', '#b23e4e', '#e0603a', '#f28a3a', '#f6b04a'];

function drawPalm(x, base, h, lean) {
  ctx.fillStyle = '#0d0716';
  for (let i = 0; i < h; i++) ctx.fillRect(Math.round(x + lean * (i / h) ** 2 * 6), base - i, 2, 1);
  const tx = Math.round(x + lean * 6);
  const ty = base - h;
  for (const [dx, dy, len] of [[-1, 0, 9], [1, 0, 9], [-1, 1, 6], [1, 1, 6], [0, -1, 4]]) {
    for (let k = 0; k < len; k++) ctx.fillRect(tx + dx * k, ty + dy * Math.round(k * 0.5) + Math.round((k * k) / 18), 2, 1);
  }
}

function drawAttract(now) {
  const horizon = Math.round(H * 0.58);
  const band = Math.ceil(horizon / ATTRACT_SKY.length);
  ATTRACT_SKY.forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.fillRect(0, i * band, W, band + 1);
  });
  const sunX = W / 2;
  const sunY = horizon - 22;
  for (let y = -26; y <= 26; y++) {
    const half = Math.floor(Math.sqrt(26 * 26 - y * y));
    if (y > 4 && (y - 4) % 6 < 2 + Math.floor((y - 4) / 8)) continue;
    ctx.fillStyle = y < -8 ? '#ffe08a' : y < 8 ? '#ffb850' : '#ff7a4a';
    ctx.fillRect(sunX - half, sunY + y, half * 2, 1);
  }
  ctx.fillStyle = '#1a0c28';
  ctx.beginPath();
  ctx.moveTo(0, horizon);
  for (let x = 0; x <= W; x += 8) ctx.lineTo(x, horizon - 10 - 8 * Math.sin(x / 37) - 5 * Math.sin(x / 13 + 1));
  ctx.lineTo(W, horizon);
  ctx.fill();
  ctx.fillStyle = '#2a1a1e';
  ctx.fillRect(0, horizon, W, H - horizon);
  ctx.fillStyle = '#3a2630';
  for (let y = horizon; y < H; y += 3) ctx.fillRect(0, y, W, 1);
  ctx.fillStyle = '#16121a';
  ctx.beginPath();
  ctx.moveTo(W / 2 - 4, horizon);
  ctx.lineTo(W / 2 + 4, horizon);
  ctx.lineTo(W * 0.95, H);
  ctx.lineTo(W * 0.05, H);
  ctx.fill();
  ctx.fillStyle = '#d8c8a0';
  for (let i = 0; i < 14; i++) {
    const p = ((i / 14 + now / 2200) % 1) ** 2.2;
    const y = horizon + p * (H - horizon);
    ctx.fillRect(Math.round(W / 2 - 0.5 - p * 2.5), Math.round(y), Math.max(1, Math.round(1 + p * 5)), Math.max(1, Math.round(p * 9)));
  }
  for (const [x, h, lean] of [[18, 60, 1], [52, 44, -1], [276, 56, -1], [300, 70, 1], [250, 34, 1], [86, 30, -1]]) drawPalm(x, horizon + 2, h, lean);
  const bike = S.bikerFrame('ride', '#e74c3c', false, false);
  if (bike) {
    ctx.imageSmoothingEnabled = false;
    const bob = Math.floor(now / 90) % 2;
    ctx.drawImage(bike, Math.round(W / 2 - bike.anchor), H - bike.height - 4 - bob);
  }
}

showScreen('menu');
requestAnimationFrame(frame);
