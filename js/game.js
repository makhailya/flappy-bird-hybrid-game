'use strict';
// ===================== КОНСТАНТЫ И УТИЛИТЫ =====================
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const btnSound = document.getElementById('btnSound');
const btnPause = document.getElementById('btnPause');

const TAU = Math.PI * 2;
const FONT = '"Arial Rounded MT Bold","Segoe UI","Helvetica Neue",Arial,sans-serif';
const INK = '#2b1d12';
const BS = 48;            // размер блока
const G = 1700;           // гравитация (логич. px/с²)
const FLAP = -500;        // импульс взмаха
const COMBO_TIME = 3.0;   // окно комбо, сек
const BASE_SPEED = 230;   // начальная скорость прокрутки

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const hash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
function circleRect(cx, cy, r, b) {
  const px = clamp(cx, b.x, b.x + b.w), py = clamp(cy, b.y, b.y + b.h);
  const dx = cx - px, dy = cy - py; return dx * dx + dy * dy < r * r;
}
function rr(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath(); ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function store(key, val) { try { if (val === undefined) return localStorage.getItem(key); localStorage.setItem(key, val); } catch (e) { return null; } }
function text(str, x, y, size, fill, align, strokeW, stroke) {
  ctx.font = 'bold ' + size + 'px ' + FONT; ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  if (strokeW > 0) { ctx.lineWidth = strokeW; ctx.strokeStyle = stroke || INK; ctx.strokeText(str, x, y); }
  ctx.fillStyle = fill; ctx.fillText(str, x, y);
}

const MAT = {
  wood:  { pts: 50,  chunk: ['#c8863a', '#a86b2a', '#e0b070'], label: '#ffb347', sound: 'wood' },
  ice:   { pts: 50,  chunk: ['#cfefff', '#8fd0f5', '#ffffff'], label: '#bfefff', sound: 'ice' },
  stone: { pts: 150, chunk: ['#a9a9a9', '#7f7f7f', '#cfcfcf'], label: '#d6d6d6', sound: 'stone' }
};
const MAT_STYLE = {
  wood:  { fill1: '#d9a25b', fill2: '#b4762d', outline: '#4e2e0c' },
  ice:   { fill1: 'rgba(210,240,255,0.96)', fill2: 'rgba(130,200,240,0.96)', outline: '#3d8fcb' },
  stone: { fill1: '#bdbdbd', fill2: '#8c8c8c', outline: '#454545' }
};

// ===================== СОСТОЯНИЕ =====================
let state = 'menu', time = 0, scrollX = 0, speed = BASE_SPEED, level = 1, meters = 0, lastMeter = 0, meterOffset = 0;
let score = 0, best = parseInt(store('bird-best') || '0', 10) || 0, newBest = false, lives = 3;
let combo = 0, comboT = 0, maxCombo = 0, comboPulse = 0;
let shake = 0, flash = 0, hintT = 0, bannerT = 0, dyingT = 0, overT = 0, nextSpawnX = 0, firstStruct = true, firstRun = true;
const stats = { pigs: 0, blocks: 0 };
let obstacles = [], particles = [], texts = [], rings = [];
const bird = { x: 150, y: 200, homeX: 150, vy: 0, r: 16, offX: 0, kvx: 0, rot: 0, wing: 0, wingT: 0, invuln: 0 };
let buttons = [], hoverAction = null, uiT = { ox: 0, oy: 0, k: 1 };

// ===================== ЭКРАН =====================
let W = 0, H = 0, dpr = 1, scale = 1, vw = 0, vh = 0, groundY = 0, skyGrad = null;
function resize() {
  W = window.innerWidth; H = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  scale = H / 600; if (W / scale < 640) scale = W / 640;
  vw = W / scale; vh = H / scale;
  const ng = vh - 72;
  if (groundY > 0 && Math.abs(ng - groundY) > 0.5) {
    const dy = ng - groundY;
    for (const o of obstacles) {
      if (o.type === 'struct' && !o.floating) { for (const b of o.blocks) b.y += dy; for (const p of o.pigs) p.y += dy; }
      // проём трубы держим внутри экрана, иначе после поворота он уедет под землю
      else if (o.type === 'pipe') { const lo = o.gapH / 2 + 40, hi = ng - o.gapH / 2 - 40; o.gapY = hi < lo ? (lo + hi) / 2 : clamp(o.gapY + dy, lo, hi); }
    }
    bird.y += dy;
  }
  groundY = ng;
  bird.homeX = clamp(vw * 0.24, 90, 300);
  skyGrad = null;
}
window.addEventListener('resize', resize);
resize();
bird.y = vh * 0.42;

// ===================== АУДИО (Web Audio API) =====================
const MELODY = [0, 4, 7, null, 9, 7, 4, null, 0, 4, 7, 9, 12, null, 9, null, -3, 0, 4, null, 7, 4, 0, null, -3, 0, 4, 7, 9, null, 7, null];
const BASS_ROOT = [-24, -27, -29, -19];
const Sfx = {
  ctx: null, master: null, musicGain: null, noiseBuf: null, muted: false, nextNote: 0, step: 0,
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : 1; this.master.connect(this.ctx.destination);
    this.musicGain = this.ctx.createGain(); this.musicGain.gain.value = 1; this.musicGain.connect(this.master);
    const len = this.ctx.sampleRate; this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  },
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); },
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 1; },
  now() { return this.ctx ? this.ctx.currentTime : 0; },
  tone(type, f0, f1, t, dur, vol, dest) {
    if (!this.ctx) return; const c = this.ctx, o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || this.master); o.start(t); o.stop(t + dur + 0.05);
  },
  noise(t, dur, vol, type, f0, f1, q) {
    if (!this.ctx) return; const c = this.ctx, s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, t); if (f1) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); f.Q.value = q || 1;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t); s.stop(t + dur + 0.05);
  },
  flap() { const t = this.now(); this.noise(t, 0.13, 0.3, 'bandpass', 900, 250, 0.8); this.tone('sine', 480, 820, t, 0.09, 0.1); },
  wood() { const t = this.now(); this.noise(t, 0.2, 0.5, 'lowpass', 1500, 500, 1); this.tone('triangle', 190, 55, t, 0.2, 0.35); this.tone('square', 95, 40, t, 0.12, 0.12); },
  ice() { const t = this.now(); for (let i = 0; i < 4; i++) { const f = 1500 + i * 420 + rand(-80, 80); this.tone('sine', f, f * 0.8, t + i * 0.025, 0.2, 0.14); } this.noise(t, 0.14, 0.28, 'highpass', 3200, 3200, 1); },
  stone() { const t = this.now(); this.tone('sine', 110, 38, t, 0.32, 0.55); this.noise(t, 0.26, 0.4, 'lowpass', 900, 300, 1); this.noise(t, 0.08, 0.3, 'bandpass', 2600, 2600, 5); },
  clank() { const t = this.now(); this.tone('square', 230, 160, t, 0.11, 0.14); this.tone('triangle', 620, 500, t, 0.08, 0.1); this.noise(t, 0.06, 0.3, 'bandpass', 2800, 2800, 6); },
  knock() { const t = this.now(); this.noise(t, 0.08, 0.35, 'lowpass', 1200, 600, 1); this.tone('triangle', 240, 120, t, 0.1, 0.25); },
  pop() { const t = this.now(); this.tone('sine', 380, 1400, t, 0.13, 0.4); this.tone('sine', 700, 2200, t + 0.03, 0.12, 0.25); this.noise(t + 0.01, 0.1, 0.25, 'highpass', 2200, 2200, 1); },
  hit() { const t = this.now(); this.tone('sawtooth', 330, 90, t, 0.28, 0.22); this.tone('sine', 120, 45, t, 0.3, 0.5); this.noise(t, 0.2, 0.35, 'lowpass', 800, 300, 1); },
  gameOver() { const t = this.now(); [392, 311, 262, 196].forEach((f, i) => this.tone('triangle', f, f * 0.98, t + i * 0.22, 0.42, 0.25)); },
  levelUp() { const t = this.now(); [523, 659, 784, 1047].forEach((f, i) => this.tone('triangle', f, null, t + i * 0.09, 0.25, 0.2)); },
  music() {
    if (!this.ctx || this.muted) return; const c = this.ctx;
    if (this.nextNote < c.currentTime) this.nextNote = c.currentTime + 0.05;
    const stepDur = 0.23;
    while (this.nextNote < c.currentTime + 0.35) {
      const s = this.step % 32, bar = Math.floor(s / 8), m = MELODY[s];
      if (m !== null) this.tone('triangle', 523.25 * Math.pow(2, m / 12), null, this.nextNote, 0.2, 0.05, this.musicGain);
      if (s % 8 === 0) this.tone('sine', 523.25 * Math.pow(2, BASS_ROOT[bar] / 12), null, this.nextNote, 0.38, 0.09, this.musicGain);
      if (s % 8 === 4) this.tone('sine', 523.25 * Math.pow(2, (BASS_ROOT[bar] + 7) / 12), null, this.nextNote, 0.26, 0.06, this.musicGain);
      this.nextNote += stepDur; this.step++;
    }
  }
};

const ICON_ON = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4z" class="fill"/><path d="M16 8.5a5 5 0 0 1 0 7"/><path d="M18.5 6a8.5 8.5 0 0 1 0 12"/></svg>';
const ICON_OFF = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4z" class="fill"/><path d="M17 9l5 6M22 9l-5 6"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24"><rect x="6" y="5" width="4" height="14" rx="1.5" class="fill"/><rect x="14" y="5" width="4" height="14" rx="1.5" class="fill"/></svg>';
const ICON_PLAY = '<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7V5z" class="fill"/></svg>';
Sfx.muted = store('bird-muted') === '1';
btnSound.innerHTML = Sfx.muted ? ICON_OFF : ICON_ON;
btnPause.innerHTML = ICON_PAUSE;
btnPause.disabled = true;

function toggleSound() { Sfx.init(); Sfx.setMuted(!Sfx.muted); store('bird-muted', Sfx.muted ? '1' : '0'); btnSound.innerHTML = Sfx.muted ? ICON_OFF : ICON_ON; }
btnSound.addEventListener('click', e => { toggleSound(); e.currentTarget.blur(); });
btnPause.addEventListener('click', e => { togglePause(); e.currentTarget.blur(); });

// ===================== СПРАЙТЫ БЛОКОВ (процедурные текстуры) =====================
const spriteCache = new Map();
function drawBlockTexture(g, mat, w, h, cracked, seed) {
  const m = MAT_STYLE[mat];
  const grad = g.createLinearGradient(0, 0, 0, h); grad.addColorStop(0, m.fill1); grad.addColorStop(1, m.fill2);
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
  if (mat === 'wood') {
    g.strokeStyle = 'rgba(90,50,10,0.4)'; g.lineWidth = 2;
    for (let y = 16; y < h - 2; y += 16) { g.beginPath(); g.moveTo(2, y); g.lineTo(w - 2, y); g.stroke(); }
    g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 2;
    for (let i = 0; i < 3; i++) { const gx = 6 + hash(seed * 3 + i) * (w - 30), gy = 5 + hash(seed * 5 + i) * (h - 10); g.beginPath(); g.moveTo(gx, gy); g.quadraticCurveTo(gx + 9, gy - 3, gx + 18, gy); g.stroke(); }
    g.fillStyle = 'rgba(60,30,5,0.55)';
    for (const n of [[6, 6], [w - 6, h - 6]]) { g.beginPath(); g.arc(n[0], n[1], 1.7, 0, TAU); g.fill(); }
  } else if (mat === 'ice') {
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.beginPath(); g.moveTo(w * 0.18, 0); g.lineTo(w * 0.42, 0); g.lineTo(w * 0.12, h); g.lineTo(0, h); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(w * 0.62, 0); g.lineTo(w * 0.74, 0); g.lineTo(w * 0.34, h); g.lineTo(w * 0.22, h); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 1.5; const sx = w * 0.78, sy = h * 0.3;
    g.beginPath(); g.moveTo(sx - 5, sy); g.lineTo(sx + 5, sy); g.moveTo(sx, sy - 5); g.lineTo(sx, sy + 5); g.stroke();
  } else {
    g.fillStyle = 'rgba(255,255,255,0.2)'; g.fillRect(2, 2, w - 4, 5);
    g.fillStyle = 'rgba(70,70,70,0.35)';
    for (let i = 0; i < 8; i++) { const px = 5 + hash(seed * 7 + i) * (w - 10), py = 5 + hash(seed * 11 + i) * (h - 10); g.beginPath(); g.arc(px, py, 1.2 + hash(seed + i) * 1.6, 0, TAU); g.fill(); }
    g.strokeStyle = 'rgba(90,90,90,0.45)'; g.lineWidth = 1.5; g.beginPath();
    g.moveTo(0, h * 0.5); g.lineTo(w * 0.45, h * 0.5); g.lineTo(w * 0.45, h); g.moveTo(w * 0.55, 0); g.lineTo(w * 0.55, h * 0.5); g.lineTo(w, h * 0.5); g.stroke();
  }
  if (cracked) {
    g.strokeStyle = mat === 'ice' ? 'rgba(255,255,255,0.95)' : mat === 'stone' ? '#2e2e2e' : '#3a1f05'; g.lineWidth = 2; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(w * 0.5, 0); g.lineTo(w * 0.42, h * 0.3); g.lineTo(w * 0.6, h * 0.5); g.lineTo(w * 0.45, h * 0.75); g.lineTo(w * 0.55, h);
    g.moveTo(w * 0.42, h * 0.3); g.lineTo(w * 0.2, h * 0.42); g.moveTo(w * 0.6, h * 0.5); g.lineTo(w * 0.8, h * 0.6); g.stroke();
  }
  g.strokeStyle = m.outline; g.lineWidth = 3; g.strokeRect(1.5, 1.5, w - 3, h - 3);
  g.strokeStyle = 'rgba(0,0,0,0.15)'; g.lineWidth = 2; g.beginPath(); g.moveTo(3, h - 3); g.lineTo(w - 3, h - 3); g.lineTo(w - 3, 3); g.stroke();
}
function getSprite(b) {
  const key = b.mat + '_' + b.w + '_' + b.h + '_' + (b.cracked ? 1 : 0) + '_' + (b.seed % 7);
  let s = spriteCache.get(key);
  if (!s) {
    const pad = 3, c = document.createElement('canvas'); c.width = (b.w + pad * 2) * 2; c.height = (b.h + pad * 2) * 2;
    const g = c.getContext('2d'); g.scale(2, 2); g.translate(pad, pad); drawBlockTexture(g, b.mat, b.w, b.h, b.cracked, b.seed % 7);
    s = { c, pad }; spriteCache.set(key, s);
  }
  return s;
}
function drawBlock(b) {
  const x = b.x - scrollX; if (x + b.w < -20 || x > vw + 20) return;
  const s = getSprite(b);
  ctx.drawImage(s.c, x - s.pad, b.y - s.pad, b.w + s.pad * 2, b.h + s.pad * 2);
}

// ===================== ЭФФЕКТЫ =====================
function addParticle(p) { if (particles.length > 420) particles.splice(0, 20); particles.push(p); }
function dust(wx, wy, n) {
  for (let i = 0; i < n; i++) addParticle({ kind: 'circle', wx, wy, vx: rand(-70, 70), vy: rand(-130, -20), g: -60, size: rand(6, 14), color: 'rgba(255,255,255,0.75)', t: 0, life: rand(0.4, 0.8), bounce: false });
}
function spawnChunks(wx, wy, mat, n) {
  const m = MAT[mat];
  for (let i = 0; i < n; i++) addParticle({ kind: 'rect', wx: wx + rand(-10, 10), wy: wy + rand(-10, 10), vx: rand(-120, 320), vy: rand(-480, -60), g: 1500, rot: rand(0, TAU), vr: rand(-10, 10), size: rand(5, 11), color: pick(m.chunk), t: 0, life: rand(0.7, 1.2), bounce: true });
  dust(wx, wy, 5);
}
function spawnPigBits(wx, wy) {
  for (let i = 0; i < 14; i++) addParticle({ kind: 'circle', wx, wy, vx: rand(-260, 260), vy: rand(-420, -60), g: 1400, size: rand(3, 8), color: pick(['#8fe04a', '#5cb52c', '#c6f59a']), t: 0, life: rand(0.6, 1.1), bounce: true });
  for (let i = 0; i < 6; i++) addParticle({ kind: 'star', wx, wy, vx: rand(-220, 220), vy: rand(-320, -60), g: 600, size: rand(6, 10), color: '#ffe14d', t: 0, life: rand(0.5, 0.9), rot: rand(0, TAU), vr: rand(-6, 6), bounce: false });
}
function spawnStars(x, y) {
  for (let i = 0; i < 8; i++) addParticle({ kind: 'star', wx: x + scrollX, wy: y, vx: rand(-260, 260), vy: rand(-320, -40), g: 700, size: rand(6, 11), color: '#ffe14d', t: 0, life: rand(0.5, 0.9), rot: rand(0, TAU), vr: rand(-6, 6), bounce: false });
}
function addText(sx, sy, str, color, size, sub) { texts.push({ sx, sy, text: str, sub: sub || '', color, size: size || 28, t: 0, life: 1.1 }); }
function updateFx(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]; p.t += dt; if (p.t >= p.life) { particles.splice(i, 1); continue; }
    p.vy += (p.g || 0) * dt; p.wx += p.vx * dt; p.wy += p.vy * dt;
    if (p.bounce && p.wy > groundY - 2) { p.wy = groundY - 2; p.vy *= -0.4; p.vx *= 0.7; }
    if (p.vr) p.rot += p.vr * dt;
  }
  for (let i = texts.length - 1; i >= 0; i--) { const t = texts[i]; t.t += dt; t.sy -= 45 * dt; if (t.t >= t.life) texts.splice(i, 1); }
  for (let i = rings.length - 1; i >= 0; i--) { const r = rings[i]; r.t += dt; r.r += r.vr * dt; if (r.t >= r.life) rings.splice(i, 1); }
}

// ===================== ГЕНЕРАЦИЯ ПРЕПЯТСТВИЙ =====================
function spawnStruct(x) {
  const lvl = level;
  const s = { type: 'struct', x, w: BS, blocks: [], pigs: [], floating: false };
  const templates = ['tower', 'tower', 'pyramid', 'pyramid'];
  if (lvl >= 2) templates.push('hut', 'float');
  if (lvl >= 3) templates.push('fortress', 'hut');
  const t = firstStruct ? 'tower' : pick(templates); firstStruct = false;
  const stoneP = 0.1 + 0.05 * Math.min(lvl, 6);
  const mat = preferStone => { const r = Math.random(); if (preferStone) return r < 0.65 ? 'stone' : 'wood'; return r < stoneP ? 'stone' : r < stoneP + 0.3 ? 'ice' : 'wood'; };
  const addB = (lx, bottom, m, w, h) => { w = w || BS; h = h || BS; s.blocks.push({ x: x + lx, y: groundY - bottom - h, w, h, mat: m, cracked: false, vy: 0, falling: false, dead: false, anchored: false, seed: randi(1, 9999) }); };
  const addBAbs = (lx, y, m, w, h, anchored) => { w = w || BS; h = h || BS; s.blocks.push({ x: x + lx, y, w, h, mat: m, cracked: false, vy: 0, falling: false, dead: false, anchored: !!anchored, seed: randi(1, 9999) }); };
  const addP = (lx, bottom) => { s.pigs.push({ x: x + lx, y: groundY - bottom - 17, r: 17, vy: 0, fall: 0, dead: false, seed: rand(0, 10) }); };
  const addPAbs = (lx, y) => { s.pigs.push({ x: x + lx, y, r: 17, vy: 0, fall: 0, dead: false, seed: rand(0, 10) }); };

  if (t === 'tower') {
    const n = randi(2, lvl >= 3 ? 4 : 3);
    for (let i = 0; i < n; i++) addB(0, i * BS, mat(i === 0));
    addP(BS / 2, n * BS);
    if (lvl >= 2 && Math.random() < 0.5) {
      for (let i = 0; i < n; i++) addB(BS * 2, i * BS, mat(i === 0));
      addB(-BS * 0.25, n * BS, pick(['wood', 'ice']), BS * 2.5, 24);
      addP(BS, 0); addP(BS, n * BS + 24); s.w = BS * 3;
    }
  } else if (t === 'pyramid') {
    const rows = lvl >= 4 ? [4, 3, 2, 1] : [3, 2, 1];
    rows.forEach((k, i) => { const off = (rows[0] - k) * BS / 2; for (let j = 0; j < k; j++) addB(off + j * BS, i * BS, mat(i === 0)); });
    addP(rows[0] * BS / 2, rows.length * BS); s.w = rows[0] * BS;
  } else if (t === 'hut') {
    const h = lvl >= 3 ? 3 : 2;
    for (let i = 0; i < h; i++) { addB(0, i * BS, mat(true)); addB(BS * 2, i * BS, mat(true)); }
    addB(-BS * 0.25, h * BS, pick(['wood', 'ice']), BS * 2.5, 24);
    addP(BS, 0); addP(BS, h * BS + 24); s.w = BS * 3;
  } else if (t === 'fortress') {
    addB(0, 0, 'stone'); addB(BS, 0, 'stone'); addB(BS * 2, 0, 'stone');
    addB(BS * 0.5, BS, 'wood'); addB(BS * 1.5, BS, 'wood');
    addB(BS * 0.25, BS * 2, 'ice', BS * 2.5, 24); addB(BS * 1.0, BS * 2 + 24, 'wood');
    addP(BS * 0.6, BS * 2 + 24); addP(BS * 1.5, BS * 3 + 24); s.w = BS * 3;
  } else if (t === 'float') {
    s.floating = true;
    const fy = rand(groundY * 0.3, groundY * 0.58);
    addBAbs(0, fy, lvl >= 4 ? 'stone' : 'wood', BS * 3, 24, true);
    addBAbs(0, fy - BS, mat(false)); addBAbs(BS * 2, fy - BS, mat(false));
    addPAbs(BS * 1.5, fy - 17); addPAbs(BS * 2.5, fy - BS - 17);
    if (lvl >= 4) { addBAbs(-BS * 0.25, fy - BS - 24, 'ice', BS * 3.5, 24); addPAbs(BS * 1.5, fy - BS - 24 - 17); }
    s.w = BS * 3.5;
  }
  obstacles.push(s); return s;
}
function spawnNext() {
  const x = nextSpawnX; const r = Math.random();
  const spikesP = level >= 2 ? 0.1 : 0, pipeP = 0.42;
  let type = r < pipeP ? 'pipe' : r < pipeP + spikesP ? 'spikes' : 'struct';
  if (firstStruct) type = 'struct';
  let w = 72, gapAfter;
  if (type === 'pipe') {
    const gapH = Math.max(170, 250 - (level - 1) * 14);
    const gapY = rand(gapH / 2 + 80, groundY - gapH / 2 - 70);
    obstacles.push({ type: 'pipe', x, w, gapY, gapH });
    gapAfter = Math.max(360, rand(480, 640) - level * 12);
  } else if (type === 'spikes') {
    w = randi(2, 3 + Math.min(level, 3)) * 30;
    obstacles.push({ type: 'spikes', x, w });
    gapAfter = rand(320, 420);
  } else {
    const s = spawnStruct(x); w = s.w;
    gapAfter = Math.max(330, rand(400, 540) - level * 8);
  }
  nextSpawnX = x + w + gapAfter;
}

// ===================== ФИЗИКА КОНСТРУКЦИЙ (падение блоков и свинок) =====================
function isSupportedBlock(b, s) {
  if (b.anchored) return true;
  if (!s.floating && b.y + b.h >= groundY - 1) return true;
  for (const c of s.blocks) { if (c === b || c.dead || c.falling) continue; if (c.x < b.x + b.w - 6 && c.x + c.w > b.x + 6 && Math.abs(c.y - (b.y + b.h)) < 3) return true; }
  return false;
}
function isSupportedPig(p, s) {
  if (!s.floating && p.y + p.r >= groundY - 1) return true;
  for (const c of s.blocks) { if (c.dead || c.falling) continue; if (c.x < p.x + p.r * 0.5 && c.x + c.w > p.x - p.r * 0.5 && Math.abs(c.y - (p.y + p.r)) < 3) return true; }
  return false;
}
function updateStruct(s, dt) {
  const bl = s.blocks;
  for (const b of bl) if (!b.dead && !b.anchored) b.falling = !isSupportedBlock(b, s);
  for (const b of bl) {
    if (b.dead || !b.falling) continue;
    const bottomBefore = b.y + b.h;
    let surface = groundY;
    for (const c of bl) { if (c === b || c.dead || c.falling) continue; if (c.x < b.x + b.w - 6 && c.x + c.w > b.x + 6 && c.y >= bottomBefore - 2 && c.y < surface) surface = c.y; }
    b.vy += G * 0.9 * dt; b.y += b.vy * dt;
    if (b.y + b.h >= surface) {
      b.y = surface - b.h;
      if (b.vy > 260) dust(b.x + b.w / 2, b.y + b.h, 4);
      b.vy = 0; b.falling = false;
    }
    for (const p of s.pigs) if (!p.dead && circleRect(p.x, p.y, p.r, b)) popPig(s, p, 'crush');
  }
  for (const p of s.pigs) {
    if (p.dead) continue;
    if (!isSupportedPig(p, s)) {
      p.vy += G * dt; p.y += p.vy * dt; p.fall += p.vy * dt;
      let surface = groundY;
      for (const c of bl) { if (c.dead || c.falling) continue; if (c.x < p.x + p.r && c.x + c.w > p.x - p.r && c.y >= p.y + p.r - 2 && c.y < surface) surface = c.y; }
      if (p.y + p.r >= surface) { p.y = surface - p.r; p.vy = 0; if (p.fall > 110) popPig(s, p, 'fall'); else p.fall = 0; }
    } else { p.vy = 0; p.fall = 0; }
  }
}

// ===================== ОЧКИ, КОМБО, РАЗРУШЕНИЕ =====================
function comboStep() { combo++; comboT = COMBO_TIME; if (combo > maxCombo) maxCombo = combo; comboPulse = 1; return Math.min(combo, 5); }
function destroyBlock(s, b) {
  b.dead = true; stats.blocks++;
  const mult = comboStep(), m = MAT[b.mat], pts = m.pts * mult; score += pts;
  spawnChunks(b.x + b.w / 2, b.y + b.h / 2, b.mat, 12);
  addText(b.x + b.w / 2 - scrollX, b.y, '+' + pts, m.label, 26, mult > 1 ? 'x' + mult : '');
  Sfx[m.sound](); shake = Math.max(shake, b.mat === 'stone' ? 8 : 5);
}
function popPig(s, p, reason) {
  if (p.dead) return;
  p.dead = true; stats.pigs++;
  const mult = comboStep(), pts = 300 * mult; score += pts;
  const sx = p.x - scrollX, sy = p.y;
  addText(sx, sy - 10, '+' + pts, '#b6ff5e', 32, mult > 1 ? 'x' + mult : '');
  rings.push({ sx, sy, r: 10, vr: 260, t: 0, life: 0.4, color: '#ffffff', lw: 5 });
  spawnPigBits(p.x, p.y); Sfx.pop(); shake = Math.max(shake, 6);
  if (reason === 'fall') addText(sx, sy - 50, 'УПАЛА!', '#fff', 18);
  if (reason === 'crush') addText(sx, sy - 50, 'РАЗДАВЛЕНА!', '#fff', 18);
}

// ===================== СТОЛКНОВЕНИЯ ПТИЦЫ =====================
function resolveBlockHit(s, b) {
  const bx = bird.x + scrollX, by = bird.y, r = bird.r;
  const px = clamp(bx, b.x, b.x + b.w), py = clamp(by, b.y, b.y + b.h);
  const dx = bx - px, dy = by - py, dist = Math.hypot(dx, dy) || 0.001, nx = dx / dist, ny = dy / dist;
  const spd = Math.hypot(speed, bird.vy);
  const breakable = b.mat === 'ice' ? spd >= 200 : b.mat === 'wood' ? (spd >= 330 || b.cracked) : (spd >= 650 || combo >= 3);
  if (breakable) { destroyBlock(s, b); bird.vy *= 0.8; if (bird.vy > 0 && bird.vy < 150) bird.vy = 150; return 'break'; }
  if (Math.abs(nx) > Math.abs(ny)) {
    if (nx > 0) return 'ignore';
    // отталкиваем вбок: ставить птицу на верх блока нельзя — по стопке она «вскарабкается» на крышу
    bird.offX = Math.min(bird.offX, (b.x - r) - scrollX - bird.homeX);
    bird.kvx = -220; bird.vy = Math.min(bird.vy, -300); shake = Math.max(shake, 4);
    if (b.mat === 'stone') { Sfx.clank(); spawnStars(bird.x + 10, bird.y + 10); }
    else { b.cracked = true; Sfx.knock(); dust(b.x, b.y, 3); }
    return 'bounce';
  }
  if (ny < 0) { bird.y = b.y - r; if (bird.vy > 0) bird.vy = 0; return 'perch'; }
  bird.y = b.y + b.h + r; bird.vy = Math.max(bird.vy, 120); bird.kvx = -120; Sfx.clank(); return 'bounce';
}
function collideStruct(s) {
  const bx = bird.x + scrollX, r = bird.r;
  for (const p of s.pigs) { if (p.dead) continue; if (Math.hypot(p.x - bx, p.y - bird.y) < p.r + r) popPig(s, p, 'hit'); }
  for (let iter = 0; iter < 10; iter++) {
    let hit = null;
    for (const b of s.blocks) { if (!b.dead && circleRect(bx, bird.y, r, b)) { hit = b; break; } }
    if (!hit) break;
    resolveBlockHit(s, hit);
  }
}
function collidePipe(o) {
  const bx = bird.x + scrollX, r = bird.r * 0.85, topH = o.gapY - o.gapH / 2, by = o.gapY + o.gapH / 2;
  if (circleRect(bx, bird.y, r, { x: o.x, y: -50, w: o.w, h: topH + 50 }) || circleRect(bx, bird.y, r, { x: o.x, y: by, w: o.w, h: groundY - by + 50 })) damage('pipe');
}
function damage(kind) {
  if (bird.invuln > 0 || state !== 'playing') return;
  lives--; combo = 0; comboT = 0; shake = Math.max(shake, 12); flash = 1;
  bird.invuln = 2.0; bird.vy = -430; bird.kvx = -200;
  Sfx.hit(); spawnStars(bird.x, bird.y);
  addText(bird.x, bird.y - 40, kind === 'ground' ? 'ОЙ!' : kind === 'spikes' ? 'АЙ!' : 'БАМ!', '#ff5a4e', 28);
  if (lives <= 0) die();
}
function die() {
  state = 'dying'; dyingT = 0; newBest = score > best; best = Math.max(best, score); store('bird-best', String(best));
  Sfx.gameOver(); btnPause.disabled = true;
}

// ===================== УПРАВЛЕНИЕ ИГРОЙ =====================
function startGame() {
  state = 'playing'; score = 0; lives = 3; combo = 0; comboT = 0; maxCombo = 0; level = 1; speed = BASE_SPEED;
  meterOffset = Math.floor(scrollX / 40); lastMeter = 0; meters = 0; newBest = false; stats.pigs = 0; stats.blocks = 0;
  obstacles = []; particles = []; texts = []; rings = []; shake = 0; flash = 0; bannerT = 0; dyingT = 0; overT = 0; firstStruct = true;
  bird.y = vh * 0.42; bird.vy = 0; bird.rot = 0; bird.offX = 0; bird.kvx = 0; bird.invuln = 0; bird.wingT = 0;
  nextSpawnX = scrollX + vw + 260; hintT = firstRun ? 7 : 3; firstRun = false;
  btnPause.disabled = false; btnPause.innerHTML = ICON_PAUSE;
}
function flap() { if (state !== 'playing') return; bird.vy = FLAP; bird.wingT = 0.3; Sfx.flap(); }
function togglePause() {
  if (state === 'playing') { state = 'paused'; btnPause.innerHTML = ICON_PLAY; }
  else if (state === 'paused') { state = 'playing'; btnPause.innerHTML = ICON_PAUSE; }
}
function toMenu() {
  state = 'menu'; obstacles = []; particles = []; texts = []; rings = []; speed = BASE_SPEED; shake = 0; flash = 0;
  btnPause.disabled = true; btnPause.innerHTML = ICON_PAUSE;
}
function doAction(a) { if (a === 'start' || a === 'restart') startGame(); else if (a === 'resume') togglePause(); else if (a === 'menu') toMenu(); }

// ===================== ОБНОВЛЕНИЕ =====================
function update(dt) {
  time += dt;
  if (shake > 0) shake = Math.max(0, shake - dt * 28);
  if (flash > 0) flash = Math.max(0, flash - dt * 2.5);
  if (bannerT > 0) bannerT -= dt;
  if (comboPulse > 0) comboPulse = Math.max(0, comboPulse - dt * 4);
  updateFx(dt);
  if (state === 'menu') {
    scrollX += 60 * dt; bird.x = bird.homeX; bird.y = vh * 0.42 + Math.sin(time * 2) * 12; bird.rot = Math.sin(time * 2) * 0.08; bird.wing = 0.35 + 0.3 * Math.sin(time * 7);
    return;
  }
  if (state === 'paused') return;
  if (state === 'over') { overT += dt; return; }
  if (state === 'dying') {
    dyingT += dt; speed = Math.max(0, speed - 300 * dt); scrollX += speed * dt;
    bird.vy += G * dt; bird.y += bird.vy * dt; bird.rot += 5 * dt;
    if (bird.y + bird.r > groundY) { bird.y = groundY - bird.r; bird.vy = Math.abs(bird.vy) > 150 ? -bird.vy * 0.3 : 0; }
    if (dyingT > 1.3) { state = 'over'; overT = 0; }
    return;
  }
  // ---- игра ----
  Sfx.music();
  scrollX += speed * dt;
  const m = Math.floor(scrollX / 40) - meterOffset;
  if (m > lastMeter) { score += m - lastMeter; lastMeter = m; meters = m; }
  const nl = 1 + Math.floor(meters / 250);
  if (nl > level) { level = nl; speed = Math.min(BASE_SPEED + (level - 1) * 22, 430); bannerT = 2.4; Sfx.levelUp(); }
  // птица
  bird.vy = Math.min(bird.vy + G * dt, 950); bird.y += bird.vy * dt;
  bird.kvx += (-bird.offX * 45 - bird.kvx * 7) * dt; bird.offX += bird.kvx * dt; bird.x = bird.homeX + bird.offX;
  if (bird.y - bird.r < 0) { bird.y = bird.r; if (bird.vy < 0) bird.vy = 0; }
  const targetRot = clamp(bird.vy / 650, -0.5, 1.15); bird.rot += (targetRot - bird.rot) * Math.min(1, dt * 12);
  if (bird.wingT > 0) bird.wingT -= dt;
  bird.wing = bird.wingT > 0 ? 0.2 + 1.3 * Math.sin((1 - bird.wingT / 0.3) * Math.PI) : 0.35 + 0.25 * Math.sin(time * 9);
  if (bird.invuln > 0) bird.invuln -= dt;
  if (hintT > 0) hintT -= dt;
  if (comboT > 0) { comboT -= dt; if (comboT <= 0) combo = 0; }
  // спавн и очистка
  while (nextSpawnX < scrollX + vw + 300) spawnNext();
  obstacles = obstacles.filter(o => o.x + o.w + 150 > scrollX - 100);
  // столкновения и физика конструкций
  const bx = bird.x + scrollX;
  for (const o of obstacles) {
    if (o.type === 'pipe') { collidePipe(o); }
    else if (o.type === 'spikes') { if (circleRect(bx, bird.y, bird.r * 0.9, { x: o.x, y: groundY - 20, w: o.w, h: 20 })) damage('spikes'); }
    else { updateStruct(o, dt); if (o.x <= bx + 300) collideStruct(o); }
  }
  // земля
  if (bird.y + bird.r > groundY) { bird.y = groundY - bird.r; if (bird.invuln <= 0) damage('ground'); else bird.vy = 0; }
}

// ===================== ОТРИСОВКА: ФОН =====================
function drawCloudPath(x, y, s) {
  ctx.beginPath();
  ctx.arc(x - s, y, s * 0.6, 0, TAU); ctx.arc(x, y - s * 0.3, s * 0.8, 0, TAU); ctx.arc(x + s, y, s * 0.6, 0, TAU);
  ctx.rect(x - s, y, s * 2, s * 0.6); ctx.closePath();
}
function drawClouds(factor, period, yMin, yMax, size) {
  const sc = scrollX * factor, base = Math.floor(sc / period);
  for (let i = base - 1; i <= base + Math.ceil(vw / period) + 1; i++) {
    const x = i * period - sc + hash(i * 3.1) * period * 0.5, y = yMin + hash(i * 7.7) * (yMax - yMin), s = size * (0.7 + hash(i * 1.3) * 0.6);
    ctx.fillStyle = 'rgba(190,225,245,0.9)'; drawCloudPath(x, y + s * 0.14, s); ctx.fill();
    ctx.fillStyle = '#ffffff'; drawCloudPath(x, y, s); ctx.fill();
  }
}
function drawHills(factor, period, color, rMin, rVar) {
  const sc = scrollX * factor, base = Math.floor(sc / period); ctx.fillStyle = color;
  for (let i = base - 1; i <= base + Math.ceil(vw / period) + 1; i++) {
    const x = i * period - sc, r = rMin + hash(i * 5.3) * rVar;
    ctx.beginPath(); ctx.arc(x + period / 2, groundY + r * 0.35, r, Math.PI, 0); ctx.closePath(); ctx.fill();
  }
}
function drawTrees() {
  const factor = 0.6, period = 230, sc = scrollX * factor, base = Math.floor(sc / period);
  for (let i = base - 1; i <= base + Math.ceil(vw / period) + 1; i++) {
    if (hash(i * 2.7) < 0.45) continue;
    const x = i * period - sc + hash(i * 1.9) * 90, s = 0.7 + hash(i * 4.1) * 0.6;
    ctx.save(); ctx.translate(x, groundY - 4); ctx.scale(s, s);
    ctx.fillStyle = '#8a5a2b'; ctx.fillRect(-5, -26, 10, 28);
    for (const [ox, oy, orr, col] of [[-12, -37, 16, '#2f6b2a'], [12, -37, 16, '#2f6b2a'], [0, -51, 18, '#2f6b2a'], [-12, -40, 16, '#4ea64a'], [12, -40, 16, '#4ea64a'], [0, -54, 18, '#5fbd58']]) {
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(ox, oy, orr, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
}
function drawBackground() {
  if (!skyGrad) { skyGrad = ctx.createLinearGradient(0, 0, 0, vh); skyGrad.addColorStop(0, '#2f9ef0'); skyGrad.addColorStop(0.5, '#7fd0ff'); skyGrad.addColorStop(1, '#d8f3ff'); }
  ctx.fillStyle = skyGrad; ctx.fillRect(0, 0, vw, vh);
  const sx = vw - 110, sy = 92;
  const g = ctx.createRadialGradient(sx, sy, 20, sx, sy, 110); g.addColorStop(0, 'rgba(255,240,170,0.9)'); g.addColorStop(1, 'rgba(255,240,170,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, 110, 0, TAU); ctx.fill();
  ctx.fillStyle = '#ffe36b'; ctx.beginPath(); ctx.arc(sx, sy, 44, 0, TAU); ctx.fill(); ctx.strokeStyle = '#f4c542'; ctx.lineWidth = 3; ctx.stroke();
  drawClouds(0.12, 380, 60, 170, 34); drawClouds(0.22, 520, 30, 110, 24);
  drawHills(0.2, 380, '#a9dcb0', 160, 90); drawHills(0.45, 300, '#7cc86a', 120, 80);
  drawTrees();
  // земля
  const dg = ctx.createLinearGradient(0, groundY, 0, vh); dg.addColorStop(0, '#c48b45'); dg.addColorStop(1, '#7a4b1c');
  ctx.fillStyle = dg; ctx.fillRect(0, groundY, vw, vh - groundY);
  const per = 90, sc = scrollX, base = Math.floor(sc / per); ctx.fillStyle = 'rgba(90,55,15,0.35)';
  for (let i = base - 1; i <= base + Math.ceil(vw / per) + 1; i++) {
    const x = i * per - sc + hash(i * 2.2) * per * 0.6, y = groundY + 32 + hash(i * 9.1) * Math.max(10, vh - groundY - 42);
    ctx.beginPath(); ctx.ellipse(x, y, 7, 4, 0, 0, TAU); ctx.fill();
  }
  ctx.fillStyle = '#6ccf3a'; ctx.fillRect(0, groundY, vw, 16); ctx.fillStyle = '#8fe24f'; ctx.fillRect(0, groundY, vw, 3); ctx.fillStyle = '#4aa826'; ctx.fillRect(0, groundY + 12, vw, 4);
  ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, groundY + 1.5); ctx.lineTo(vw, groundY + 1.5); ctx.stroke();
  const tp = 48, tb = Math.floor(sc / tp); ctx.fillStyle = '#8fe24f';
  for (let i = tb - 1; i <= tb + Math.ceil(vw / tp) + 1; i++) {
    const x = i * tp - sc + hash(i * 4.4) * 20, h = 8 + hash(i * 6.1) * 8;
    ctx.beginPath(); ctx.moveTo(x - 6, groundY + 1); ctx.lineTo(x - 3, groundY - h); ctx.lineTo(x, groundY + 1); ctx.lineTo(x + 2, groundY - h - 3); ctx.lineTo(x + 5, groundY + 1); ctx.closePath(); ctx.fill();
  }
}

// ===================== ОТРИСОВКА: ОБЪЕКТЫ =====================
function pipeGrad(x, w) { const g = ctx.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, '#7ee07e'); g.addColorStop(0.45, '#4caf50'); g.addColorStop(1, '#2e7d32'); return g; }
function pipeBody(x, y, w, h) {
  if (h <= 0) return;
  ctx.fillStyle = pipeGrad(x, w); ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(x + 9, y, 9, h);
  ctx.strokeStyle = '#1b5e20'; ctx.lineWidth = 3; ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
}
function pipeCap(x, y, w, h) {
  ctx.fillStyle = pipeGrad(x, w); ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(x + 10, y + 3, 10, h - 6);
  ctx.strokeStyle = '#1b5e20'; ctx.lineWidth = 3; ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
}
function drawPipe(o) {
  const x = o.x - scrollX; if (x > vw + 20 || x + o.w < -20) return;
  const topH = o.gapY - o.gapH / 2, by = o.gapY + o.gapH / 2;
  ctx.fillStyle = 'rgba(30,40,10,0.22)'; ctx.beginPath(); ctx.ellipse(x + o.w / 2 + 8, groundY + 6, o.w * 0.8, 8, 0, 0, TAU); ctx.fill();
  pipeBody(x, -20, o.w, topH + 20); pipeCap(x - 7, topH - 28, o.w + 14, 28);
  pipeBody(x, by, o.w, groundY - by + 10); pipeCap(x - 7, by, o.w + 14, 28);
}
function drawSpikes(o) {
  const x = o.x - scrollX; if (x > vw + 20 || x + o.w < -20) return;
  const n = Math.round(o.w / 30); ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = INK;
  for (let i = 0; i < n; i++) {
    const sx = x + i * 30, g = ctx.createLinearGradient(sx, 0, sx + 30, 0); g.addColorStop(0, '#c9ced6'); g.addColorStop(0.5, '#f1f3f5'); g.addColorStop(1, '#6b7280');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(sx, groundY); ctx.lineTo(sx + 15, groundY - 26); ctx.lineTo(sx + 30, groundY); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  rr(x - 4, groundY - 4, o.w + 8, 10, 4); ctx.fillStyle = '#4b5563'; ctx.fill(); ctx.stroke();
}
function drawPig(x, y, r, seed, t) {
  const bob = Math.sin(t * 3 + seed) * 1.5;
  ctx.save(); ctx.translate(x, y + bob); ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = '#2f6b14';
  ctx.fillStyle = '#7ccf3f';
  for (const ex of [-r * 0.55, r * 0.55]) { ctx.beginPath(); ctx.arc(ex, -r * 0.8, r * 0.3, 0, TAU); ctx.fill(); ctx.stroke(); }
  const g = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.2, 0, 0, r * 1.1); g.addColorStop(0, '#9ae45a'); g.addColorStop(1, '#5cb52c');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); ctx.stroke();
  const blink = ((t + seed) % 3.6) < 0.12;
  for (const ex of [-r * 0.38, r * 0.3]) {
    if (blink) { ctx.beginPath(); ctx.moveTo(ex - r * 0.2, -r * 0.3); ctx.lineTo(ex + r * 0.2, -r * 0.3); ctx.stroke(); }
    else {
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(ex, -r * 0.3, r * 0.24, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(ex - r * 0.08, -r * 0.28, r * 0.11, 0, TAU); ctx.fill();
    }
  }
  ctx.fillStyle = '#a9ea6c'; ctx.beginPath(); ctx.ellipse(-r * 0.05, r * 0.15, r * 0.42, r * 0.3, 0, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#3f8a1f';
  for (const nx of [-r * 0.18, r * 0.1]) { ctx.beginPath(); ctx.ellipse(nx, r * 0.15, r * 0.07, r * 0.1, 0, 0, TAU); ctx.fill(); }
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.beginPath(); ctx.ellipse(-r * 0.45, r * 0.45, r * 0.22, r * 0.14, 0, 0, TAU); ctx.fill();
  ctx.restore();
}
function drawBird(x, y, rot, wing, s, alpha) {
  ctx.save(); ctx.globalAlpha = alpha; ctx.translate(x, y); ctx.rotate(rot); ctx.scale(s, s);
  ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = INK;
  ctx.fillStyle = '#2b1d12'; ctx.beginPath(); ctx.moveTo(-13, -2); ctx.lineTo(-26, -8); ctx.lineTo(-20, 0); ctx.lineTo(-27, 6); ctx.lineTo(-13, 4); ctx.closePath(); ctx.fill(); ctx.stroke();
  const g = ctx.createRadialGradient(-4, -6, 4, 0, 0, 20); g.addColorStop(0, '#ff6f62'); g.addColorStop(1, '#d62d2d');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 16, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.save(); ctx.beginPath(); ctx.arc(0, 0, 15, 0, TAU); ctx.clip(); ctx.fillStyle = '#ffd75e'; ctx.beginPath(); ctx.ellipse(2, 9, 11, 8, 0, 0, TAU); ctx.fill(); ctx.restore();
  ctx.fillStyle = '#d62d2d'; ctx.beginPath(); ctx.moveTo(-3, -14); ctx.lineTo(-6, -23); ctx.lineTo(1, -16); ctx.lineTo(2, -25); ctx.lineTo(6, -15); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.save(); ctx.translate(-4, 1); ctx.rotate(wing); ctx.fillStyle = '#b71c1c'; ctx.beginPath(); ctx.ellipse(-4, 3, 11, 6, 0.3, 0, TAU); ctx.fill(); ctx.stroke(); ctx.restore();
  ctx.fillStyle = '#ffa126'; ctx.beginPath(); ctx.moveTo(11, -3); ctx.lineTo(26, 2); ctx.lineTo(12, 5); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#f08a1a'; ctx.beginPath(); ctx.moveTo(12, 5); ctx.lineTo(22, 5); ctx.lineTo(12, 9); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(7, -6, 5, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(8.5, -6, 2.2, 0, TAU); ctx.fill();
  ctx.lineWidth = 3.5; ctx.beginPath(); ctx.moveTo(1, -13); ctx.lineTo(13, -9); ctx.stroke();
  ctx.restore();
}
function groundShadow(x, y, rx) {
  const k = clamp(1 - (groundY - y) / 700, 0.15, 1);
  ctx.fillStyle = 'rgba(30,40,10,' + (0.22 * k).toFixed(3) + ')'; ctx.beginPath(); ctx.ellipse(x + 6, groundY + 6, rx * k + 8, 6 * k + 2, 0, 0, TAU); ctx.fill();
}
function drawObstacles() {
  for (const o of obstacles) {
    if (o.type === 'pipe') drawPipe(o);
    else if (o.type === 'spikes') drawSpikes(o);
    else {
      for (const p of o.pigs) if (!p.dead) groundShadow(p.x - scrollX, p.y, 16);
      for (const b of o.blocks) if (!b.dead) drawBlock(b);
      for (const p of o.pigs) if (!p.dead) drawPig(p.x - scrollX, p.y, p.r, p.seed, time);
    }
  }
}
function starPath(x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad); }
  ctx.closePath();
}
function drawParticles() {
  for (const p of particles) {
    const x = p.wx - scrollX, y = p.wy; if (x < -30 || x > vw + 30) continue;
    ctx.globalAlpha = clamp(1 - p.t / p.life, 0, 1); ctx.fillStyle = p.color;
    if (p.kind === 'rect') {
      ctx.save(); ctx.translate(x, y); ctx.rotate(p.rot); ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7);
      ctx.strokeStyle = 'rgba(43,29,18,0.5)'; ctx.lineWidth = 1.5; ctx.strokeRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7); ctx.restore();
    } else if (p.kind === 'circle') { ctx.beginPath(); ctx.arc(x, y, p.size * (p.g < 0 ? 1 + p.t : 1), 0, TAU); ctx.fill(); }
    else { starPath(x, y, p.size); ctx.fill(); ctx.strokeStyle = 'rgba(43,29,18,0.5)'; ctx.lineWidth = 1.5; ctx.stroke(); }
  }
  ctx.globalAlpha = 1;
}
function drawRings() {
  for (const r of rings) { ctx.globalAlpha = clamp(1 - r.t / r.life, 0, 1); ctx.strokeStyle = r.color; ctx.lineWidth = r.lw; ctx.beginPath(); ctx.arc(r.sx, r.sy, r.r, 0, TAU); ctx.stroke(); }
  ctx.globalAlpha = 1;
}
function drawTexts() {
  for (const t of texts) {
    const a = clamp(1 - Math.max(0, t.t - t.life * 0.6) / (t.life * 0.4), 0, 1), pop = 1 + 0.35 * Math.max(0, 1 - t.t * 5);
    ctx.save(); ctx.globalAlpha = a; ctx.translate(t.sx, t.sy); ctx.scale(pop, pop);
    text(t.text, 0, 0, t.size, t.color, 'center', 5);
    if (t.sub) text(t.sub, 0, t.size * 0.9, t.size * 0.6, '#fff', 'center', 4);
    ctx.restore();
  }
}
function drawBirdLayer() {
  if (state === 'menu') return;
  groundShadow(bird.x, bird.y, 22);
  if (state === 'playing') {
    const spd = Math.hypot(speed, bird.vy);
    if (spd > 520) {
      const ux = speed / spd, uy = bird.vy / spd, len = 30 + (spd - 520) * 0.1;
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2;
      for (const off of [-10, 0, 10]) {
        const sx = bird.x - ux * 14 - uy * off, sy = bird.y - uy * 14 + ux * off;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - ux * len, sy - uy * len); ctx.stroke();
      }
    }
  }
  const blink = bird.invuln > 0 ? (Math.sin(time * 25) > 0 ? 0.35 : 0.9) : 1;
  drawBird(bird.x, bird.y, bird.rot, bird.wing, 1, state === 'menu' ? 1 : blink);
}

// ===================== HUD И ЭКРАНЫ =====================
function drawHUD() {
  text(String(score), 18, 36, 42, '#fff', 'left', 7);
  text('РЕКОРД ' + Math.max(best, score), 18, 68, 16, '#ffe9a8', 'left', 4);
  const try_ = 58 / scale + 16;
  text('УРОВЕНЬ ' + level, vw - 18, try_, 16, '#fff', 'right', 4);
  text(meters + ' м', vw - 18, try_ + 20, 16, '#fff', 'right', 4);
  for (let i = 0; i < 3; i++) { const lost = i >= lives; drawBird(vw / 2 - 44 + i * 44, 38, 0, 0.4, 0.6, lost ? 0.25 : 1); }
  if (combo > 1) {
    const pulse = 1 + 0.15 * comboPulse, w = 150, h = 40, x = vw / 2 - w / 2, y = 64;
    ctx.save(); ctx.translate(vw / 2, y + h / 2); ctx.scale(pulse, pulse); ctx.translate(-vw / 2, -(y + h / 2));
    const g = ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, '#ffb347'); g.addColorStop(1, '#f2711c');
    rr(x, y + 3, w, h, 14); ctx.fillStyle = INK; ctx.fill();
    rr(x, y, w, h, 14); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.stroke();
    text('КОМБО x' + Math.min(combo, 5), vw / 2, y + 17, 20, '#fff', 'center', 5);
    rr(x + 8, y + h - 9, Math.max(4, (w - 16) * clamp(comboT / COMBO_TIME, 0, 1)), 5, 2.5); ctx.fillStyle = '#fff'; ctx.fill();
    ctx.restore();
  }
  if (hintT > 0 && state === 'playing') { ctx.globalAlpha = clamp(hintT, 0, 1); text('Пробел · клик · тап — взмах      R — заново      P — пауза', vw / 2, vh - 26, 16, '#fff', 'center', 4); ctx.globalAlpha = 1; }
  if (bannerT > 0) {
    const a = clamp(Math.min(bannerT, 2.4 - bannerT) * 2.5, 0, 1), s = 1 + 0.08 * Math.sin((2.4 - bannerT) * 6);
    ctx.save(); ctx.globalAlpha = a; ctx.translate(vw / 2, vh * 0.3); ctx.scale(s, s);
    text('УРОВЕНЬ ' + level, 0, 0, 56, '#ffd54f', 'center', 9);
    text('Скорость выше · трубы уже · больше камня', 0, 44, 18, '#fff', 'center', 5);
    ctx.restore();
  }
}
function beginOverlay(w, h) {
  const k = Math.min(1, (vw - 24) / w, (vh - 24) / h); uiT = { ox: (vw - w * k) / 2, oy: (vh - h * k) / 2, k };
  ctx.save(); ctx.translate(uiT.ox, uiT.oy); ctx.scale(k, k);
}
function endOverlay() { ctx.restore(); }
function panel(w, h) {
  // координаты локальные: beginOverlay уже отцентровал и отмасштабировал всю панель
  const x = 0, y = 0;
  rr(x + 4, y + 8, w, h, 28); ctx.fillStyle = 'rgba(43,29,18,0.45)'; ctx.fill();
  const g = ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, '#fff9e3'); g.addColorStop(1, '#ffe7b3');
  rr(x, y, w, h, 28); ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 4; ctx.stroke();
  return { x, y };
}
const BTN = {
  green: { top: '#7be05a', bottom: '#3fa62a', label: '#fff', hov: '#8ff06f' },
  orange: { top: '#ffc14d', bottom: '#f28c1b', label: '#fff', hov: '#ffd27a' },
  cream: { top: '#fff7dc', bottom: '#f3dc9a', label: INK, hov: '#ffffff' }
};
function button(x, y, w, h, label, color, action, size) {
  const st = BTN[color]; buttons.push({ x: uiT.ox + x * uiT.k, y: uiT.oy + y * uiT.k, w: w * uiT.k, h: h * uiT.k, action });
  const hov = hoverAction === action;
  rr(x + 3, y + 6, w, h, 18); ctx.fillStyle = INK; ctx.fill();
  const g = ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, st.top); g.addColorStop(1, st.bottom);
  rr(x, y + (hov ? 2 : 0), w, h, 18); ctx.fillStyle = hov ? st.hov : g; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 4; ctx.stroke();
  text(label, x + w / 2, y + h / 2 + 2, size || 26, st.label, 'center', st.label === '#fff' ? 5 : 0);
}
function keycap(x, y, w, h, label) {
  rr(x + 2, y + 4, w, h, 8); ctx.fillStyle = 'rgba(43,29,18,0.35)'; ctx.fill();
  rr(x, y, w, h, 8); ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.stroke();
  text(label, x + w / 2, y + h / 2 + 1, 15, INK, 'center', 0);
}
function drawLegendIcon(kind, x, y) {
  if (kind === 'pig') { drawPig(x, y, 17, 0, time); return; }
  if (kind === 'pipe') { pipeBody(x - 12, y - 22, 24, 44); pipeCap(x - 16, y - 24, 32, 12); return; }
  const sp = getSprite({ mat: kind, w: 40, h: 40, cracked: false, seed: 2 });
  ctx.drawImage(sp.c, x - 23, y - 23, 46, 46);
}
function drawMenu() {
  ctx.fillStyle = 'rgba(10,40,70,0.18)'; ctx.fillRect(0, 0, vw, vh);
  const mk = Math.min(1, (vw - 24) / 760, (vh - 24) / 560), moy = (vh - 560 * mk) / 2;
  if (moy > 60) drawBird(vw / 2, moy - 50 + Math.sin(time * 2) * 10, bird.rot, bird.wing, 1.3, 1);
  beginOverlay(760, 560);
  const P = panel(760, 560), cx = 380;
  text('ПТИЦА-СНАРЯД', cx, P.y + 68, 56, '#ffd54f', 'center', 10);
  text('ПТИЦА-СНАРЯД', cx, P.y + 63, 56, '#ff4b3e', 'center', 10);
  text('Flappy Bird × Angry Birds', cx, P.y + 110, 18, '#6b4a2b', 'center', 0);
  text('Лети вперёд, пролезай в трубы, круши постройки и лопай зелёных свинок!', cx, P.y + 142, 17, INK, 'center', 0);
  const cy = P.y + 182;
  keycap(cx - 310, cy, 84, 32, 'SPACE'); keycap(cx - 218, cy, 120, 32, 'КЛИК / ТАП'); text('— взмах', cx - 90, cy + 16, 16, INK, 'left', 0);
  keycap(cx + 10, cy, 34, 32, 'R'); text('— заново', cx + 52, cy + 16, 16, INK, 'left', 0);
  keycap(cx + 140, cy, 34, 32, 'P'); text('— пауза', cx + 182, cy + 16, 16, INK, 'left', 0);
  const ly = P.y + 236;
  const items = [['wood', 'ДЕРЕВО · +50', 'бей на скорости'], ['ice', 'ЛЁД · +50', 'крошится всегда'], ['stone', 'КАМЕНЬ · +150', 'пикирование или x3'], ['pig', 'СВИНКА · +300', 'лопни её!'], ['pipe', 'ТРУБЫ И ШИПЫ', 'минус жизнь']];
  items.forEach((it, i) => {
    const ix = cx - 350 + i * 140; drawLegendIcon(it[0], ix + 20, ly + 22);
    text(it[1], ix, ly + 64, 14, INK, 'left', 0); text(it[2], ix, ly + 82, 13, '#6b4a2b', 'left', 0);
  });
  text('3 жизни на полёт · комбо растёт за разрушения подряд и сбрасывается при ударе', cx, P.y + 346, 15, '#6b4a2b', 'center', 0);
  text('РЕКОРД: ' + best, cx, P.y + 386, 24, '#e07b00', 'center', 5);
  button(cx - 130, P.y + 420, 260, 66, 'ИГРАТЬ', 'green', 'start', 30);
  endOverlay();
}
function drawOver() {
  const a = clamp(overT / 0.5, 0, 1);
  ctx.fillStyle = 'rgba(10,40,70,' + (0.45 * a).toFixed(3) + ')'; ctx.fillRect(0, 0, vw, vh);
  ctx.save(); ctx.globalAlpha = a;
  beginOverlay(620, 480);
  const P = panel(620, 480), cx = 310;
  text('ПОЛЁТ ОКОНЧЕНА', cx, P.y + 60, 44, '#ff4b3e', 'center', 9);
  text('ОЧКИ', cx, P.y + 108, 16, '#6b4a2b', 'center', 0);
  text(String(score), cx, P.y + 152, 64, '#e07b00', 'center', 8);
  if (newBest) {
    ctx.save(); ctx.translate(cx, P.y + 204); ctx.rotate(-0.04 + Math.sin(time * 4) * 0.03);
    rr(-150, -22, 300, 44, 12); ctx.fillStyle = '#ffd54f'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 4; ctx.stroke();
    text('НОВЫЙ РЕКОРД!', 0, 2, 26, '#ff4b3e', 'center', 6); ctx.restore();
  } else text('РЕКОРД: ' + best, cx, P.y + 204, 18, '#6b4a2b', 'center', 0);
  const items = [['ДИСТАНЦИЯ', meters + ' м'], ['СВИНКИ', String(stats.pigs)], ['БЛОКИ', String(stats.blocks)], ['МАКС. КОМБО', 'x' + maxCombo]];
  items.forEach((it, i) => {
    const gx = cx - 260 + (i % 2) * 260, gy = P.y + 240 + Math.floor(i / 2) * 60;
    rr(gx + 10, gy, 240, 50, 14); ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.fill();
    text(it[0], gx + 130, gy + 17, 13, '#6b4a2b', 'center', 0); text(it[1], gx + 130, gy + 36, 22, INK, 'center', 0);
  });
  button(cx - 200, P.y + 385, 240, 64, 'ИГРАТЬ СНОВА', 'green', 'restart', 26);
  button(cx + 60, P.y + 393, 150, 48, 'В МЕНЮ', 'cream', 'menu', 18);
  endOverlay(); ctx.restore();
}
function drawPaused() {
  ctx.fillStyle = 'rgba(10,40,70,0.45)'; ctx.fillRect(0, 0, vw, vh);
  beginOverlay(480, 400);
  const P = panel(480, 400), cx = 240;
  text('ПАУЗА', cx, P.y + 70, 48, '#ff4b3e', 'center', 9);
  text('Очки: ' + score + '  ·  Уровень ' + level + '  ·  ' + meters + ' м', cx, P.y + 118, 18, '#6b4a2b', 'center', 0);
  button(cx - 140, P.y + 150, 280, 60, 'ПРОДОЛЖИТЬ', 'green', 'resume', 24);
  button(cx - 140, P.y + 226, 280, 60, 'ЗАНОВО', 'orange', 'restart', 24);
  button(cx - 100, P.y + 302, 200, 50, 'В МЕНЮ', 'cream', 'menu', 18);
  endOverlay();
}

function render() {
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
  buttons = [];
  drawBackground();
  ctx.save();
  if (shake > 0) ctx.translate(rand(-1, 1) * shake, rand(-1, 1) * shake);
  drawObstacles();
  drawBirdLayer();
  drawParticles();
  drawRings();
  drawTexts();
  ctx.restore();
  if (state === 'playing' || state === 'dying' || state === 'paused') drawHUD();
  if (state === 'menu') drawMenu(); else if (state === 'paused') drawPaused(); else if (state === 'over') drawOver();
  if (flash > 0) { ctx.fillStyle = 'rgba(255,80,60,' + (0.35 * flash).toFixed(3) + ')'; ctx.fillRect(0, 0, vw, vh); }
}

// ===================== ВВОД: мышь, тач, клавиатура =====================
function toLogical(e) { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale }; }
function hitButton(x, y) { for (let i = buttons.length - 1; i >= 0; i--) { const b = buttons[i]; if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b; } return null; }
canvas.addEventListener('pointerdown', e => {
  e.preventDefault(); Sfx.init(); Sfx.resume();
  const p = toLogical(e), b = hitButton(p.x, p.y);
  if (b) { doAction(b.action); return; }
  if (state === 'menu') { startGame(); flap(); }
  else if (state === 'playing') flap();
  else if (state === 'over' && overT > 0.8) { startGame(); flap(); }
});
canvas.addEventListener('pointermove', e => {
  const p = toLogical(e), b = hitButton(p.x, p.y); hoverAction = b ? b.action : null;
  canvas.style.cursor = b ? 'pointer' : (state === 'playing' || state === 'menu' ? 'pointer' : 'default');
});
window.addEventListener('keydown', e => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  Sfx.init(); Sfx.resume();
  switch (e.code) {
    case 'Space': case 'ArrowUp': case 'KeyW': case 'Enter':
      if (state === 'menu') { startGame(); flap(); }
      else if (state === 'playing') flap();
      else if (state === 'paused') togglePause();
      else if (state === 'over' && overT > 0.5) { startGame(); flap(); }
      break;
    case 'KeyR': if (state !== 'menu') startGame(); break;
    case 'KeyP': case 'Escape': if (state === 'playing' || state === 'paused') togglePause(); break;
    case 'KeyM': toggleSound(); break;
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'playing') togglePause(); });

// ===================== ЦИКЛ =====================
let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 1 / 30); last = now;
  update(dt); render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
