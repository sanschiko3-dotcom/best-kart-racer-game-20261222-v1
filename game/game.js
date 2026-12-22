'use strict';
/* COPPER COMET CUP — an original top-down kart racer.
   3 cups (Copper Coast, Lantern Hollow, Comet Summit), 8 karts on the grid,
   3 laps, item boxes (pepper boost / oil slick / bubble shield / coin magnet),
   drift boost, coins economy, goal checklist, two-option pit decision between
   cups, dense HUD with minimap + standings, graded podium finish.
   Keyboard + mouse, WebAudio blips, zero network, zero assets: all canvas. */
const cv = document.getElementById('cv'), ctx = cv.getContext('2d');
const W = 1280, H = 800;
const SHOT = new URLSearchParams(location.search).get('shot');

/* ---------- deterministic rng ---------- */
let seed = 20261222;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

/* ---------- cups / tracks ---------- */
const CUPS = [
  { name: 'CUP 1 · COPPER COAST', sky: '#79c7e3', grass: '#3f8f52', grass2: '#357a45',
    road: '#5b4a3f', edge: '#e8dcc3', accent: '#b87333', deco: 'palm',
    pts: [[0,-520],[420,-460],[640,-180],[520,120],[700,420],[380,620],[0,520],[-380,640],[-660,380],[-520,60],[-700,-260],[-420,-500]] },
  { name: 'CUP 2 · LANTERN HOLLOW', sky: '#2b2350', grass: '#274d3d', grass2: '#1f4033',
    road: '#4a3f55', edge: '#ffd98a', accent: '#ffb45e', deco: 'lantern',
    pts: [[0,-560],[300,-620],[620,-380],[420,-80],[680,220],[420,520],[80,380],[-160,640],[-560,520],[-420,180],[-680,-120],[-380,-460]] },
  { name: 'CUP 3 · COMET SUMMIT', sky: '#f2a65a', grass: '#7a6a4f', grass2: '#6a5c43',
    road: '#54423a', edge: '#fff3d6', accent: '#e4572e', deco: 'pine',
    pts: [[0,-600],[520,-520],[720,-140],[380,60],[640,380],[300,660],[-80,460],[-420,660],[-720,320],[-460,-40],[-720,-380],[-360,-620]] },
];
const RACERS = [
  ['YOU · COMET', '#e4572e'], ['BRASSO', '#b87333'], ['MINTY', '#2ec4b6'], ['PLUM', '#9b5de5'],
  ['SUNNY', '#f1c40f'], ['ROOK', '#4361ee'], ['PEPPER', '#ef476f'], ['MOSS', '#6a994e'],
];
const ITEMS = [
  { id: 'pepper', icon: '🌶', name: 'PEPPER BOOST' },
  { id: 'oil', icon: '🛢', name: 'OIL SLICK' },
  { id: 'bubble', icon: '🫧', name: 'BUBBLE SHIELD' },
  { id: 'magnet', icon: '🧲', name: 'COIN MAGNET' },
];

/* ---------- track spline ---------- */
function buildTrack(cup) {
  const pts = cup.pts, N = 480, samples = [];
  for (let i = 0; i < N; i++) {
    const t = i / N * pts.length, j = Math.floor(t), f = t - j;
    const p0 = pts[(j - 1 + pts.length) % pts.length], p1 = pts[j % pts.length];
    const p2 = pts[(j + 1) % pts.length], p3 = pts[(j + 2) % pts.length];
    const cr = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (-a + 3 * b - 3 * c + d) * f * f * f);
    samples.push({ x: cr(p0[0], p1[0], p2[0], p3[0]), y: cr(p0[1], p1[1], p2[1], p3[1]) });
  }
  for (let i = 0; i < N; i++) {
    const a = samples[(i - 1 + N) % N], b = samples[(i + 1) % N];
    const dx = b.x - a.x, dy = b.y - a.y, m = Math.hypot(dx, dy) || 1;
    samples[i].tx = dx / m; samples[i].ty = dy / m;
    samples[i].nx = -dy / m; samples[i].ny = dx / m;
    samples[i].ang = Math.atan2(dy, dx);
  }
  return samples;
}
const ROAD_HALF = 92;

/* ---------- state ---------- */
const S = {
  mode: 'grid', cup: 0, time: 0, count: 3.999, coins: 0, bank: 0,
  karts: [], boxes: [], slicks: [], coinPiles: [], particles: [],
  goals: [], log: [], pitChoice: null, finished: [], shake: 0, paused: false,
  bestLap: null, lapStart: 0, message: '', msgT: 0,
};
let track = buildTrack(CUPS[0]);

function logLine(s) { S.log.unshift(s); S.log = S.log.slice(0, 5); }
function say(s) { S.message = s; S.msgT = 2.6; }

function resetRace(cupIdx) {
  S.cup = cupIdx; track = buildTrack(CUPS[cupIdx]);
  S.mode = 'grid'; S.time = 0; S.count = 3.999; S.finished = []; S.slicks = [];
  S.particles = []; S.bestLap = null; S.lapStart = 0; S.pitChoice = null;
  S.goals = [
    { text: 'Finish in the top 3', done: false },
    { text: 'Collect 12 coins', done: false },
    { text: 'Land 2 drift boosts', done: false },
    { text: 'Use 2 items', done: false },
  ];
  S.karts = RACERS.map(([name, color], i) => {
    const row = Math.floor(i / 2), col = i % 2;
    const idx = (480 - 14 - row * 9) % 480, sm = track[idx];
    const off = col === 0 ? -42 : 42;
    return {
      name, color, me: i === 0, x: sm.x + sm.nx * off, y: sm.y + sm.ny * off,
      ang: sm.ang, speed: 0, prog: idx - 480, lap: 1, item: null, shield: 0,
      boost: 0, spin: 0, drift: 0, drifts: 0, itemsUsed: 0, coins: 0,
      skill: i === 0 ? 1 : 0.86 + rnd() * 0.13, lane: (rnd() - 0.5) * 90,
      wobble: rnd() * 6.28, done: false, place: 0, lapTime: 0,
    };
  });
  S.boxes = [];
  for (let k = 0; k < 10; k++) {
    const idx = (k * 48 + 30) % 480, sm = track[idx];
    for (const off of [-46, 0, 46]) S.boxes.push({ x: sm.x + sm.nx * off, y: sm.y + sm.ny * off, t: 0 });
  }
  S.coinPiles = [];
  for (let k = 0; k < 26; k++) {
    const idx = Math.floor(rnd() * 480), sm = track[idx], off = (rnd() - 0.5) * 120;
    S.coinPiles.push({ x: sm.x + sm.nx * off, y: sm.y + sm.ny * off, taken: false });
  }
  logLine(CUPS[cupIdx].name + ' — grid set, 8 karts');
}
const me = () => S.karts[0];

function nearestIdx(x, y, hint) {
  let best = hint, bd = 1e18;
  for (let d = -40; d <= 40; d++) {
    const i = ((hint + d) % 480 + 480) % 480, sm = track[i];
    const dd = (sm.x - x) ** 2 + (sm.y - y) ** 2;
    if (dd < bd) { bd = dd; best = i; }
  }
  return { idx: best, dist: Math.sqrt(bd) };
}

/* ---------- audio ---------- */
let AC = null;
function beep(f, d = 0.09, type = 'square', g = 0.04) {
  if (SHOT) return;
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const o = AC.createOscillator(), gn = AC.createGain();
    o.type = type; o.frequency.value = f; gn.gain.value = g;
    o.connect(gn).connect(AC.destination); o.start();
    gn.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + d); o.stop(AC.currentTime + d);
  } catch (e) { /* silent */ }
}

/* ---------- input ---------- */
const keys = {};
addEventListener('keydown', e => {
  keys[e.key.toLowerCase()] = true;
  if (e.key === ' ') { useItem(me()); e.preventDefault(); }
  if (e.key.toLowerCase() === 'p') S.paused = !S.paused;
  if (e.key.toLowerCase() === 'r') resetRace(S.cup);
  if (S.mode === 'pit' && (e.key === '1' || e.key === '2')) choosePit(+e.key);
  if (S.mode === 'podium' && e.key === 'Enter') nextCup();
});
addEventListener('keyup', e => keys[e.key.toLowerCase()] = false);
cv.addEventListener('click', e => {
  const r = cv.getBoundingClientRect();
  const x = (e.clientX - r.left) * W / r.width, y = (e.clientY - r.top) * H / r.height;
  if (S.mode === 'pit') { if (x < W / 2) choosePit(1); else choosePit(2); }
  else if (S.mode === 'podium') nextCup();
  else useItem(me());
});

function useItem(k) {
  if (!k || !k.item || S.mode !== 'race' || k.done) return;
  const it = k.item; k.item = null; k.itemsUsed++;
  if (it.id === 'pepper') { k.boost = Math.max(k.boost, 1.6); if (k.me) { say('🌶 PEPPER BOOST!'); beep(880, 0.15); } }
  if (it.id === 'bubble') { k.shield = 6; if (k.me) { say('🫧 BUBBLE SHIELD UP'); beep(660, 0.12, 'sine'); } }
  if (it.id === 'oil') {
    S.slicks.push({ x: k.x - Math.cos(k.ang) * 34, y: k.y - Math.sin(k.ang) * 34, owner: k.name, t: 14 });
    if (k.me) { say('🛢 OIL SLICK DROPPED'); beep(220, 0.12); }
  }
  if (it.id === 'magnet') {
    let got = 0;
    for (const c of S.coinPiles) if (!c.taken && Math.hypot(c.x - k.x, c.y - k.y) < 340) { c.taken = true; got++; }
    k.coins += got; if (k.me) { S.coins += got; say('🧲 MAGNET PULLED ' + got + ' COINS'); beep(990, 0.12, 'sine'); }
  }
  if (k.me) logLine('You used ' + it.name);
}

function choosePit(n) {
  if (S.mode !== 'pit') return;
  if (n === 1) { S.bank += 15; logLine('Pit: banked +15 coins, tyres stay worn'); }
  else { me().skill = 1.06; logLine('Pit: fresh tyres (+6% pace), no coins'); }
  S.pitChoice = n; nextCup();
}
function nextCup() {
  const n = S.cup + 1;
  if (n >= CUPS.length) { S.cup = 0; S.bank = 0; resetRace(0); say('NEW SEASON — COPPER COAST'); }
  else resetRace(n);
}

/* ---------- simulation ---------- */
function step(dt) {
  if (S.paused) return;
  S.msgT = Math.max(0, S.msgT - dt);
  if (S.mode === 'grid') {
    S.count -= dt;
    if (S.count <= 0) { S.mode = 'race'; S.lapStart = 0; say('GO! GO! GO!'); beep(1046, 0.25); logLine('Lights out — race on'); }
    return;
  }
  if (S.mode !== 'race') return;
  S.time += dt;
  for (const b of S.boxes) b.t = Math.max(0, b.t - dt);
  for (const s of S.slicks) s.t -= dt;
  S.slicks = S.slicks.filter(s => s.t > 0);

  for (const k of S.karts) {
    if (k.done) { k.speed = Math.max(0, k.speed - 60 * dt); k.x += Math.cos(k.ang) * k.speed * dt; k.y += Math.sin(k.ang) * k.speed * dt; continue; }
    const hint = ((Math.round(k.prog) % 480) + 480) % 480;
    const near = nearestIdx(k.x, k.y, hint);
    let delta = near.idx - hint; if (delta > 240) delta -= 480; if (delta < -240) delta += 480;
    k.prog += delta;
    const offRoad = near.dist > ROAD_HALF;
    k.boost = Math.max(0, k.boost - dt); k.shield = Math.max(0, k.shield - dt);
    k.spin = Math.max(0, k.spin - dt);

    let steer = 0, throttle = 0;
    if (k.me) {
      if (keys['a'] || keys['arrowleft']) steer -= 1;
      if (keys['d'] || keys['arrowright']) steer += 1;
      if (keys['w'] || keys['arrowup']) throttle = 1;
      if (keys['s'] || keys['arrowdown']) throttle = -0.55;
      const drifting = (keys['shift']) && steer !== 0 && k.speed > 150;
      if (drifting) { k.drift += dt; }
      else {
        if (k.drift > 0.55) { k.boost = Math.max(k.boost, 0.9); k.drifts++; say('💨 DRIFT BOOST!'); beep(784, 0.12); logLine('Drift boost landed (' + k.drifts + ')'); }
        k.drift = 0;
      }
      k.steerVis = steer * (drifting ? 0.85 : 0.45);
    } else {
      const ahead = track[(near.idx + 26) % 480];
      const txp = ahead.x + ahead.nx * (k.lane + Math.sin(S.time * 0.7 + k.wobble) * 26);
      const typ = ahead.y + ahead.ny * (k.lane + Math.sin(S.time * 0.7 + k.wobble) * 26);
      let want = Math.atan2(typ - k.y, txp - k.x) - k.ang;
      while (want > Math.PI) want -= 2 * Math.PI;
      while (want < -Math.PI) want += 2 * Math.PI;
      steer = clamp(want * 2.2, -1, 1); throttle = Math.abs(want) > 1.1 ? 0.45 : 1;
      k.steerVis = steer * 0.45;
      if (k.item && rnd() < dt * 0.25) useItem(k);
    }

    const topBase = 305 * k.skill * (k.me ? 1 : 0.97);
    let top = topBase * (k.boost > 0 ? 1.45 : 1) * (offRoad ? 0.52 : 1);
    if (k.spin > 0) { k.ang += 9 * dt; top = 40; }
    const accel = throttle > 0 ? 230 : 320;
    k.speed += clamp(throttle * top - k.speed, -accel * dt, accel * dt);
    if (throttle === 0) k.speed -= k.speed * 0.55 * dt;
    const grip = clamp(Math.abs(k.speed) / 190, 0, 1);
    k.ang += steer * 2.35 * grip * dt * (k.speed < 0 ? -1 : 1);
    k.x += Math.cos(k.ang) * k.speed * dt;
    k.y += Math.sin(k.ang) * k.speed * dt;
    if (k.boost > 0 && rnd() < 0.7) S.particles.push({ x: k.x - Math.cos(k.ang) * 22, y: k.y - Math.sin(k.ang) * 22, vx: -Math.cos(k.ang) * 90 + (rnd() - .5) * 60, vy: -Math.sin(k.ang) * 90 + (rnd() - .5) * 60, t: 0.45, c: '#ffb45e', r: 5 + rnd() * 5 });
    if (offRoad && Math.abs(k.speed) > 90 && rnd() < 0.4) S.particles.push({ x: k.x, y: k.y + 8, vx: (rnd() - .5) * 70, vy: -30 - rnd() * 40, t: 0.5, c: '#c9b18c', r: 4 + rnd() * 4 });

    /* lap / finish: prog crosses multiples of 480 */
    const lapNow = Math.floor(k.prog / 480) + 1;
    if (lapNow > k.lap) {
      k.lap = lapNow;
      if (k.me) {
        const lt = S.time - S.lapStart; S.lapStart = S.time;
        if (lapNow <= 3) { if (!S.bestLap || lt < S.bestLap) S.bestLap = lt; say(lapNow === 3 ? '🏁 FINAL LAP!' : 'LAP ' + lapNow + ' / 3'); beep(587, 0.12); logLine('Lap ' + (lapNow - 1) + ' in ' + lt.toFixed(1) + 's'); }
      }
      if (lapNow > 3 && !k.done) {
        k.done = true; k.place = S.finished.length + 1; S.finished.push(k);
        logLine(k.name + ' finished P' + k.place);
        if (k.me) {
          S.bank += S.coins; checkGoals();
          S.mode = S.cup < CUPS.length - 1 ? 'pit' : 'podium';
          beep(784, 0.2); setTimeout(() => beep(1046, 0.3), 160);
        }
      }
    }

    /* pickups */
    for (const b of S.boxes) {
      if (b.t <= 0 && !k.item && Math.hypot(b.x - k.x, b.y - k.y) < 34) {
        b.t = 6; k.item = ITEMS[Math.floor(rnd() * ITEMS.length)];
        if (k.me) { say('ITEM: ' + k.item.icon + ' ' + k.item.name + '  [Space]'); beep(698, 0.1, 'sine'); }
      }
    }
    for (const c of S.coinPiles) {
      if (!c.taken && Math.hypot(c.x - k.x, c.y - k.y) < 30) {
        c.taken = true; k.coins++; if (k.me) { S.coins++; beep(1318, 0.06, 'sine', 0.025); }
      }
    }
    for (const s of S.slicks) {
      if (s.owner !== k.name && k.spin <= 0 && Math.hypot(s.x - k.x, s.y - k.y) < 30) {
        if (k.shield > 0) { k.shield = 0; s.t = 0; if (k.me) say('🫧 SHIELD ATE THE SLICK'); }
        else { k.spin = 1.15; k.speed *= 0.35; if (k.me) { say('🛢 YOU HIT ' + s.owner + "'S OIL!"); S.shake = 7; beep(160, 0.25, 'sawtooth'); } logLine(k.name + ' spun on oil'); }
      }
    }
  }
  /* kart-kart soft bumps */
  for (let i = 0; i < S.karts.length; i++) for (let j = i + 1; j < S.karts.length; j++) {
    const a = S.karts[i], b = S.karts[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d > 0 && d < 40) { const push = (40 - d) / 2; a.x -= dx / d * push; a.y -= dy / d * push; b.x += dx / d * push; b.y += dy / d * push; }
  }
  for (const p of S.particles) { p.t -= dt; p.x += p.vx * dt; p.y += p.vy * dt; }
  S.particles = S.particles.filter(p => p.t > 0);
  S.shake = Math.max(0, S.shake - dt * 22);
  checkGoals();
}
function standings() { return [...S.karts].sort((a, b) => (b.done - a.done) || (a.done ? a.place - b.place : b.prog - a.prog)); }
function myPlace() { return standings().indexOf(me()) + 1; }
function checkGoals() {
  const m = me(); if (!m) return;
  S.goals[0].done = m.done ? m.place <= 3 : myPlace() <= 3;
  S.goals[1].done = S.coins >= 12;
  S.goals[2].done = m.drifts >= 2;
  S.goals[3].done = m.itemsUsed >= 2;
}

/* ---------- drawing ---------- */
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function panel(x, y, w, h, title) {
  ctx.fillStyle = 'rgba(24,17,12,0.82)'; rr(x, y, w, h, 10); ctx.fill();
  ctx.strokeStyle = '#b87333'; ctx.lineWidth = 2; ctx.stroke();
  if (title) { ctx.fillStyle = '#ffb45e'; ctx.font = 'bold 15px Georgia'; ctx.textAlign = 'left'; ctx.fillText(title, x + 12, y + 22); }
}
function drawKart(k, sx, sy, scale = 1) {
  ctx.save(); ctx.translate(sx, sy); ctx.rotate(k.ang); ctx.scale(scale, scale);
  ctx.fillStyle = 'rgba(0,0,0,0.30)'; rr(-19, -11 + 4, 40, 24, 8); ctx.fill();
  ctx.fillStyle = '#1c1c22';
  for (const [wx, wy] of [[13, -14], [13, 9], [-15, -14], [-15, 9]]) { rr(wx, wy, 11, 7, 3); ctx.fill(); }
  ctx.fillStyle = k.color; rr(-20, -12, 42, 24, 9); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)'; rr(6, -12, 7, 24, 3); ctx.fill();
  ctx.fillStyle = '#2b2b33'; rr(-9, -8, 15, 16, 5); ctx.fill();
  ctx.fillStyle = '#f2c99a'; ctx.beginPath(); ctx.arc(-1, 0, 6.5, 0, 7); ctx.fill();
  ctx.fillStyle = k.color; ctx.beginPath(); ctx.arc(-2, 0, 6.5, Math.PI * 0.9, Math.PI * 2.1); ctx.fill();
  ctx.fillStyle = '#fff'; rr(19, -3, 5, 6, 2); ctx.fill();
  if (k.shield > 0) { ctx.strokeStyle = 'rgba(140,220,255,0.9)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 30, 0, 7); ctx.stroke(); }
  ctx.restore();
  if (k.me) {
    ctx.fillStyle = '#fff'; ctx.font = 'bold 13px Georgia'; ctx.textAlign = 'center';
    ctx.fillText('▼ YOU', sx, sy - 34 * scale);
  }
}
function draw() {
  const cup = CUPS[S.cup], m = me();
  const camX = m.x, camY = m.y;
  const shX = S.shake ? (rnd() - .5) * S.shake : 0, shY = S.shake ? (rnd() - .5) * S.shake : 0;
  const X = wx => wx - camX + W / 2 + shX, Y = wy => wy - camY + H / 2 + shY;

  ctx.fillStyle = cup.grass; ctx.fillRect(0, 0, W, H);
  /* grass checker mow stripes in world space */
  ctx.fillStyle = cup.grass2;
  const gs = 120, gx0 = Math.floor((camX - W / 2) / gs), gy0 = Math.floor((camY - H / 2) / gs);
  for (let i = gx0; i < gx0 + W / gs + 2; i++) for (let j = gy0; j < gy0 + H / gs + 2; j++)
    if ((i + j) % 2 === 0) ctx.fillRect(X(i * gs), Y(j * gs), gs, gs);

  /* scenery ring (deterministic per cup) */
  seed = 777 + S.cup * 131;
  for (let i = 0; i < 130; i++) {
    const a = rnd() * Math.PI * 2, rad = 980 + rnd() * 700;
    const wx = Math.cos(a) * rad, wy = Math.sin(a) * rad * 0.82;
    const sx = X(wx), sy = Y(wy); if (sx < -60 || sx > W + 60 || sy < -60 || sy > H + 60) continue;
    if (cup.deco === 'lantern') {
      ctx.fillStyle = '#3a2c1c'; ctx.fillRect(sx - 2, sy, 4, 26);
      const gl = ctx.createRadialGradient(sx, sy - 6, 2, sx, sy - 6, 34);
      gl.addColorStop(0, 'rgba(255,196,96,0.95)'); gl.addColorStop(1, 'rgba(255,196,96,0)');
      ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(sx, sy - 6, 34, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffdf9e'; rr(sx - 7, sy - 16, 14, 18, 5); ctx.fill();
    } else {
      ctx.fillStyle = cup.deco === 'palm' ? '#6b4a2a' : '#4a3520'; ctx.fillRect(sx - 3, sy, 6, 24);
      ctx.fillStyle = cup.deco === 'palm' ? '#2e7d46' : '#2f5d3a';
      for (let f = 0; f < 5; f++) { const fa = f / 5 * Math.PI * 2 + i; ctx.beginPath(); ctx.ellipse(sx + Math.cos(fa) * 17, sy - 8 + Math.sin(fa) * 8, 19, 7, fa, 0, 7); ctx.fill(); }
    }
  }
  /* grandstand + banners near start */
  const s0 = track[0];
  ctx.save(); ctx.translate(X(s0.x + s0.nx * -210), Y(s0.y + s0.ny * -210)); ctx.rotate(s0.ang);
  ctx.fillStyle = '#7a4a2b'; rr(-150, -46, 300, 92, 8); ctx.fill();
  for (let r2 = 0; r2 < 4; r2++) for (let c2 = 0; c2 < 24; c2++) {
    ctx.fillStyle = ['#e4572e', '#f1c40f', '#2ec4b6', '#ef476f', '#fff3d6'][(r2 * 7 + c2 * 3) % 5];
    ctx.beginPath(); ctx.arc(-138 + c2 * 12, -32 + r2 * 20, 4.4, 0, 7); ctx.fill();
  }
  ctx.fillStyle = '#fff3d6'; ctx.font = 'bold 19px Georgia'; ctx.textAlign = 'center';
  ctx.fillText('COPPER COMET CUP', 0, 62); ctx.restore();

  /* road: edge, surface, kerbs, centre dashes */
  const path = half => {
    ctx.beginPath();
    for (let i = 0; i <= 480; i++) { const sm = track[i % 480]; const px = X(sm.x), py = Y(sm.y); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.lineWidth = half * 2; ctx.stroke();
  };
  ctx.lineJoin = 'round';
  ctx.strokeStyle = cup.edge; path(ROAD_HALF + 13);
  ctx.strokeStyle = cup.road; path(ROAD_HALF);
  for (let i = 0; i < 480; i += 4) {
    const sm = track[i];
    ctx.fillStyle = (i / 4) % 2 ? '#e4572e' : '#fff3d6';
    for (const sgn of [-1, 1]) { ctx.save(); ctx.translate(X(sm.x + sm.nx * sgn * (ROAD_HALF + 6)), Y(sm.y + sm.ny * sgn * (ROAD_HALF + 6))); ctx.rotate(sm.ang); ctx.fillRect(-9, -5, 18, 10); ctx.restore(); }
  }
  ctx.strokeStyle = 'rgba(255,243,214,0.75)'; ctx.lineWidth = 5; ctx.setLineDash([26, 30]); path(2.5); ctx.setLineDash([]);
  /* start/finish checker */
  ctx.save(); ctx.translate(X(s0.x), Y(s0.y)); ctx.rotate(s0.ang);
  for (let r2 = 0; r2 < 2; r2++) for (let c2 = 0; c2 < 12; c2++) {
    ctx.fillStyle = (r2 + c2) % 2 ? '#16161c' : '#fff';
    ctx.fillRect(-9 + r2 * 9, -ROAD_HALF + c2 * (ROAD_HALF * 2 / 12), 9, ROAD_HALF * 2 / 12);
  }
  ctx.restore();
  /* gantry */
  ctx.save(); ctx.translate(X(s0.x), Y(s0.y)); ctx.rotate(s0.ang);
  ctx.fillStyle = '#8a5a30'; ctx.fillRect(-8, -ROAD_HALF - 34, 16, 30); ctx.fillRect(-8, ROAD_HALF + 4, 16, 30);
  ctx.fillStyle = cup.accent; rr(-14, -ROAD_HALF - 40, 28, ROAD_HALF * 2 + 80, 8); ctx.globalAlpha = 0.0; ctx.fill(); ctx.globalAlpha = 1;
  ctx.restore();

  /* coins, boxes, slicks */
  for (const c of S.coinPiles) if (!c.taken) {
    const sx = X(c.x), sy = Y(c.y); if (sx < -30 || sx > W + 30 || sy < -30 || sy > H + 30) continue;
    ctx.fillStyle = '#f6c453'; ctx.beginPath(); ctx.arc(sx, sy, 9, 0, 7); ctx.fill();
    ctx.strokeStyle = '#b8860b'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = '#8a5a00'; ctx.font = 'bold 11px Georgia'; ctx.textAlign = 'center'; ctx.fillText('¢', sx, sy + 4);
  }
  for (const s of S.slicks) {
    const sx = X(s.x), sy = Y(s.y);
    ctx.fillStyle = 'rgba(18,16,26,0.88)'; ctx.beginPath(); ctx.ellipse(sx, sy, 26, 17, 0.4, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(160,140,255,0.5)'; ctx.beginPath(); ctx.ellipse(sx - 7, sy - 5, 9, 4, 0.4, 0, 7); ctx.fill();
  }
  for (const b of S.boxes) {
    const sx = X(b.x), sy = Y(b.y); if (sx < -40 || sx > W + 40 || sy < -40 || sy > H + 40) continue;
    const bob = Math.sin(S.time * 4 + b.x * 0.05) * 3;
    ctx.globalAlpha = b.t > 0 ? 0.25 : 1;
    ctx.fillStyle = '#ff8fab'; rr(sx - 15, sy - 15 + bob, 30, 30, 6); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 20px Georgia'; ctx.textAlign = 'center'; ctx.fillText('?', sx, sy + 7 + bob);
    ctx.globalAlpha = 1;
  }
  for (const p of S.particles) { ctx.globalAlpha = clamp(p.t * 2, 0, 1); ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), p.r, 0, 7); ctx.fill(); }
  ctx.globalAlpha = 1;
  for (const k of [...S.karts].sort((a, b) => a.y - b.y)) drawKart(k, X(k.x), Y(k.y));

  drawHUD(cup, m);
  if (S.mode === 'grid') drawGrid(cup);
  if (S.mode === 'pit') drawPit();
  if (S.mode === 'podium') drawPodium();
  if (S.paused) { ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#fff'; ctx.font = 'bold 54px Georgia'; ctx.textAlign = 'center'; ctx.fillText('PAUSED — P to resume', W / 2, H / 2); }
}

function fmt(t) { const m2 = Math.floor(t / 60), s2 = t - m2 * 60; return m2 + ':' + s2.toFixed(1).padStart(4, '0'); }
function drawHUD(cup, m) {
  /* top-left: race card */
  panel(16, 14, 330, 118, cup.name);
  ctx.fillStyle = '#f3e9d7'; ctx.font = '17px Georgia'; ctx.textAlign = 'left';
  const place = myPlace();
  ctx.fillText('POSITION  ' + place + ' / 8' + (place === 1 ? '  ★ LEADING' : ''), 28, 62);
  ctx.fillText('LAP  ' + Math.min(3, m.lap) + ' / 3      TIME  ' + fmt(S.time), 28, 88);
  ctx.fillText('BEST LAP  ' + (S.bestLap ? fmt(S.bestLap) : '—') + '    SPEED  ' + Math.round(Math.abs(m.speed) * 0.36) + ' km/h', 28, 114);
  /* top-right: item + coins */
  panel(W - 300, 14, 284, 118, 'ITEM  [Space]');
  ctx.font = '30px Georgia'; ctx.fillText(m.item ? m.item.icon : '·', W - 282, 74);
  ctx.font = 'bold 17px Georgia'; ctx.fillStyle = '#fff';
  ctx.fillText(m.item ? m.item.name : 'grab a ? box', W - 238, 70);
  ctx.font = '17px Georgia'; ctx.fillStyle = '#f6c453';
  ctx.fillText('¢ coins ' + S.coins + '    bank ' + S.bank, W - 282, 108);
  if (m.shield > 0) { ctx.fillStyle = '#9adcff'; ctx.fillText('🫧 shield ' + m.shield.toFixed(0) + 's', W - 150, 108); }
  /* left: goals */
  panel(16, 146, 270, 128, 'CUP GOALS');
  ctx.font = '16px Georgia';
  S.goals.forEach((g, i) => {
    ctx.fillStyle = g.done ? '#8fe388' : '#f3e9d7';
    ctx.fillText((g.done ? '☑ ' : '☐ ') + g.text, 28, 182 + i * 24);
  });
  /* right: standings */
  panel(W - 250, 146, 234, 238, 'STANDINGS');
  ctx.font = '16px Georgia';
  standings().forEach((k, i) => {
    ctx.fillStyle = k.color; ctx.beginPath(); ctx.arc(W - 228, 178 + i * 25, 7, 0, 7); ctx.fill();
    ctx.fillStyle = k.me ? '#ffd98a' : '#f3e9d7';
    ctx.fillText((i + 1) + '. ' + k.name + (k.done ? ' 🏁' : ' · L' + Math.min(3, k.lap)), W - 212, 184 + i * 25);
  });
  /* bottom-left: log */
  panel(16, H - 138, 430, 122, 'RACE RADIO');
  ctx.font = '15px Georgia'; ctx.fillStyle = '#e8dcc3';
  S.log.forEach((l, i) => ctx.fillText('› ' + l, 28, H - 102 + i * 21));
  /* bottom-right: minimap */
  panel(W - 246, H - 246, 230, 230, 'TRACK MAP');
  const mx = W - 246 + 115, my = H - 246 + 128, ms = 0.105;
  ctx.beginPath();
  track.forEach((sm, i) => { const px = mx + sm.x * ms, py = my + sm.y * ms; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
  ctx.closePath(); ctx.strokeStyle = '#e8dcc3'; ctx.lineWidth = 9; ctx.stroke();
  ctx.strokeStyle = '#5b4a3f'; ctx.lineWidth = 6; ctx.stroke();
  for (const k of S.karts) { ctx.fillStyle = k.color; ctx.beginPath(); ctx.arc(mx + k.x * ms, my + k.y * ms, k.me ? 6 : 4.5, 0, 7); ctx.fill(); if (k.me) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); } }
  /* centre message + drift meter */
  if (S.msgT > 0 && S.message) {
    ctx.font = 'bold 40px Georgia'; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; const tw = ctx.measureText(S.message).width;
    rr(W / 2 - tw / 2 - 22, 150, tw + 44, 58, 12); ctx.fill();
    ctx.fillStyle = '#ffd98a'; ctx.fillText(S.message, W / 2, 192);
  }
  if (m.drift > 0.05) {
    panel(W / 2 - 130, H - 66, 260, 44, null);
    ctx.fillStyle = '#3a2c1c'; rr(W / 2 - 112, H - 50, 224, 14, 7); ctx.fill();
    ctx.fillStyle = m.drift > 0.55 ? '#ffb45e' : '#7ec8e3';
    rr(W / 2 - 112, H - 50, 224 * clamp(m.drift / 0.55, 0, 1), 14, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 14px Georgia'; ctx.textAlign = 'center';
    ctx.fillText(m.drift > 0.55 ? 'RELEASE SHIFT — BOOST!' : 'DRIFTING…', W / 2, H - 58 + 14);
  }
}
function drawGrid(cup) {
  ctx.fillStyle = 'rgba(10,8,6,0.45)'; ctx.fillRect(0, 0, W, H);
  panel(W / 2 - 360, 92, 720, 190, null);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffb45e'; ctx.font = 'bold 52px Georgia';
  ctx.fillText('COPPER COMET CUP', W / 2, 158);
  ctx.fillStyle = '#f3e9d7'; ctx.font = '22px Georgia';
  ctx.fillText(cup.name + ' · 8 karts · 3 laps · items live', W / 2, 196);
  ctx.font = '18px Georgia';
  ctx.fillText('W/↑ drive · A D steer · Shift drift (release = boost) · Space item', W / 2, 230);
  ctx.fillText('Goals: top 3 · 12 coins · 2 drift boosts · 2 items', W / 2, 256);
  const n = Math.ceil(S.count);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = S.count <= 3 - i ? '#e4572e' : '#3a2c1c';
    ctx.beginPath(); ctx.arc(W / 2 - 70 + i * 70, 340, 27, 0, 7); ctx.fill();
    ctx.strokeStyle = '#ffb45e'; ctx.lineWidth = 3; ctx.stroke();
  }
  ctx.fillStyle = '#fff'; ctx.font = 'bold 64px Georgia';
  ctx.fillText(n > 0 ? String(n) : 'GO!', W / 2, 462);
}
function drawPit() {
  ctx.fillStyle = 'rgba(10,8,6,0.62)'; ctx.fillRect(0, 0, W, H);
  const m = me();
  panel(W / 2 - 430, 150, 860, 430, null);
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffb45e'; ctx.font = 'bold 44px Georgia';
  ctx.fillText('🏁 P' + m.place + ' — PIT DECISION', W / 2, 222);
  ctx.fillStyle = '#f3e9d7'; ctx.font = '20px Georgia';
  ctx.fillText('Next: ' + CUPS[S.cup + 1].name + ' · coins banked: ' + S.bank + ' · goals ' + S.goals.filter(g => g.done).length + '/4', W / 2, 262);
  for (const [i, title, body, cost] of [
    [0, '1 · BANK THE PURSE', '+15 coins into the bank now', 'cost: worn tyres, pace unchanged'],
    [1, '2 · FRESH TYRES', '+6% top pace next cup', 'cost: no purse bonus'],
  ]) {
    const x = W / 2 - 400 + i * 410;
    ctx.fillStyle = i ? '#274d3d' : '#5d3a1e'; rr(x, 300, 390, 190, 14); ctx.fill();
    ctx.strokeStyle = '#ffb45e'; ctx.lineWidth = 3; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 27px Georgia'; ctx.fillText(title, x + 195, 356);
    ctx.font = '20px Georgia'; ctx.fillText(body, x + 195, 402);
    ctx.fillStyle = '#ffd98a'; ctx.font = '18px Georgia'; ctx.fillText(cost, x + 195, 440);
  }
  ctx.fillStyle = '#f3e9d7'; ctx.font = '19px Georgia';
  ctx.fillText('Press 1 or 2, or click a card', W / 2, 548);
}
function drawPodium() {
  ctx.fillStyle = 'rgba(10,8,6,0.62)'; ctx.fillRect(0, 0, W, H);
  const m = me(), goals = S.goals.filter(g => g.done).length;
  const grade = m.place === 1 && goals >= 3 ? 'S — COMET CHAMPION' : m.place <= 3 ? 'A — PODIUM RACER' : m.place <= 5 ? 'B — POINTS FINISHER' : 'C — FINISHED, KEEP PUSHING';
  panel(W / 2 - 400, 130, 800, 500, null);
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffb45e'; ctx.font = 'bold 48px Georgia';
  ctx.fillText('🏆 SEASON COMPLETE', W / 2, 206);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 34px Georgia';
  ctx.fillText('Final cup: P' + m.place + ' / 8 · ' + grade, W / 2, 262);
  ctx.font = '21px Georgia'; ctx.fillStyle = '#f3e9d7';
  ctx.fillText('Coins banked ' + S.bank + ' · best lap ' + (S.bestLap ? fmt(S.bestLap) : '—') + ' · goals ' + goals + '/4', W / 2, 306);
  standings().forEach((k, i) => {
    ctx.fillStyle = k.color; ctx.beginPath(); ctx.arc(W / 2 - 190, 348 + i * 30, 8, 0, 7); ctx.fill();
    ctx.fillStyle = k.me ? '#ffd98a' : '#f3e9d7'; ctx.textAlign = 'left'; ctx.font = '19px Georgia';
    ctx.fillText((i + 1) + '. ' + k.name + (k.done ? '  🏁' : ''), W / 2 - 168, 355 + i * 30);
  });
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffd98a'; ctx.font = '20px Georgia';
  ctx.fillText('Enter / click — new season', W / 2, 612);
}

/* ---------- shot states (deterministic screenshots) ---------- */
function setupShot(name) {
  resetRace(name === 'finish' ? 2 : name === 'item' ? 1 : 0);
  if (name === 'grid') { S.count = 2.4; return; }
  S.mode = 'race';
  const place = (k, idx, off) => { const sm = track[((idx % 480) + 480) % 480]; k.x = sm.x + sm.nx * off; k.y = sm.y + sm.ny * off; k.ang = sm.ang; k.prog = idx; k.speed = 260; };
  if (name === 'race') {
    S.time = 74.2; S.coins = 9; me().coins = 9; me().item = ITEMS[0]; me().lap = 2; me().drifts = 1; me().itemsUsed = 1; S.bestLap = 38.4;
    place(me(), 512, -18); me().boost = 0.8;
    S.karts.forEach((k, i) => { if (i) place(k, 512 + [26, 12, -14, -30, -48, 44, -66][i - 1], [-40, 38, -44, 30, -20, 12, 46][i - 1]); });
    S.karts.forEach(k => k.lap = 2);
    logLine('BRASSO grabbed a ? box'); logLine('You used PEPPER BOOST'); logLine('Lap 1 in 38.4s');
    say('🌶 PEPPER BOOST!'); S.msgT = 2;
    for (let i = 0; i < 26; i++) S.particles.push({ x: me().x - 30 - rnd() * 70, y: me().y + (rnd() - .5) * 36, vx: 0, vy: 0, t: 0.4, c: '#ffb45e', r: 4 + rnd() * 6 });
  }
  if (name === 'item') {
    S.time = 121.6; S.coins = 14; me().coins = 14; me().item = ITEMS[2]; me().shield = 5; me().lap = 3; me().drifts = 2; me().itemsUsed = 2; S.bestLap = 41.2;
    place(me(), 1010, 10);
    S.karts.forEach((k, i) => { if (i) place(k, 1010 + [-18, -36, 22, -58, -80, 40, -104][i - 1], [42, -38, -14, 26, -46, 8, 44][i - 1]); });
    S.karts.forEach(k => k.lap = 3);
    const sm = track[1010 % 480];
    S.slicks.push({ x: sm.x + sm.tx * 120 + sm.nx * 20, y: sm.y + sm.ty * 120 + sm.ny * 20, owner: 'PLUM', t: 12 });
    logLine('FINAL LAP — shield up'); logLine('PLUM dropped an oil slick'); logLine('Magnet pulled 6 coins');
    say('🏁 FINAL LAP!'); S.msgT = 2;
  }
  if (name === 'finish') {
    S.time = 118.9; S.coins = 16; S.bank = 47; me().coins = 16; me().lap = 4; me().drifts = 3; me().itemsUsed = 3; S.bestLap = 37.8;
    place(me(), 1446, 0);
    S.karts.forEach((k, i) => { if (i) place(k, 1446 - i * 22, (i % 2 ? 40 : -40)); });
    S.karts.forEach(k => { k.done = true; k.lap = 4; });
    S.finished = [...S.karts]; S.karts.forEach((k, i) => k.place = i + 1);
    S.mode = 'podium';
    logLine('YOU · COMET finished P1'); logLine('BRASSO finished P2');
  }
  checkGoals();
}

/* ---------- main loop ---------- */
resetRace(0);
if (SHOT) setupShot(SHOT);
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05); last = now;
  if (!SHOT) step(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
