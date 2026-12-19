// Проверки игры в реальном браузере (Playwright).
//
// Запуск:  npm test
// Или против другой копии:  CHECK_URL=https://makhailya.github.io/flappy-bird-hybrid-game/ npm test
//
// Проверки ходят во внутренности игры (state, obstacles, bird, vw...) напрямую.
// Это возможно потому, что js/game.js — обычный скрипт: его top-level
// let/const живут в глобальной области и видны из page.evaluate.

import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL = process.env.CHECK_URL || pathToFileURL(path.join(ROOT, 'index.html')).href;

const results = [];
const ok = (name, pass, info = '') => results.push({ name, pass, info });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto(URL);
await page.waitForTimeout(300);

// 1. Панели меню, паузы и результата стоят по центру экрана и не обрезаны.
//    Проверяем не код, а пиксели: кремовая заливка должна быть у всех четырёх краёв панели.
for (const [name, w, h, mode] of [['menu', 760, 560, 'menu'], ['over', 620, 480, 'over'], ['paused', 480, 400, 'paused']]) {
  await page.evaluate(({ mode }) => {
    state = mode;
    if (mode === 'over') { overT = 1; score = 100; meters = 50; lives = 0; } else { overT = 0; }
  }, { mode });
  await page.waitForTimeout(120);
  const r = await page.evaluate(({ w, h }) => {
    const k = Math.min(1, (vw - 24) / w, (vh - 24) / h);
    const left = ((vw - w * k) / 2) * scale, top = ((vh - h * k) / 2) * scale;
    const right = left + w * k * scale, bottom = top + h * k * scale;
    const g = document.getElementById('game').getContext('2d');
    const px = (x, y) => { const d = g.getImageData(Math.round(x), Math.round(y), 1, 1).data; return [d[0], d[1], d[2]]; };
    const cream = ([r, gg, bb]) => r > 225 && gg > 200 && bb > 140 && bb < 250;
    const cx = Math.round((left + right) / 2), cy = Math.round((top + bottom) / 2);
    return {
      left: cream(px(left + 24, cy)), right: cream(px(right - 24, cy)),
      top: cream(px(cx, top + 24)), bottom: cream(px(cx, bottom - 24)),
      rect: [Math.round(left), Math.round(top), Math.round(right), Math.round(bottom)],
      screen: [window.innerWidth, window.innerHeight]
    };
  }, { w, h });
  const pass = r.left && r.right && r.top && r.bottom;
  ok(`panel ${name} centered`, pass, `rect=${r.rect} screen=${r.screen} L/R/T/B=${+r.left}/${+r.right}/${+r.top}/${+r.bottom}`);
}
await page.evaluate(() => { state = 'menu'; overT = 0; });

// 2. Поворот телефона не ломает трубу: проём остаётся внутри экрана.
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(350);
await page.evaluate(() => { startGame(); obstacles.push({ type: 'pipe', x: scrollX + 600, w: 72, gapY: Math.round(groundY - 300), gapH: 250 }); });
await page.waitForTimeout(150);
const before = await page.evaluate(() => {
  const pipe = obstacles.find(o => o.type === 'pipe');
  return { gapY: Math.round(pipe.gapY), groundY: Math.round(groundY) };
});
await page.setViewportSize({ width: 844, height: 390 });
await page.waitForTimeout(300);
const rotated = await page.evaluate(() => {
  const pipes = obstacles.filter(o => o.type === 'pipe').map(o => ({ top: Math.round(o.gapY - o.gapH / 2), bottom: Math.round(o.gapY + o.gapH / 2) }));
  return { groundY: Math.round(groundY), pipes, bad: pipes.filter(o => o.top < 0 || o.bottom > groundY).length };
});
ok('pipe gap survives rotation', rotated.bad === 0, `before=${JSON.stringify(before)} after=${JSON.stringify(rotated.pipes)} groundY=${rotated.groundY}`);

// 3. Боковой удар о каменный блок отталкивает птицу, а не ставит её на верх блока.
await page.setViewportSize({ width: 1280, height: 800 });
await page.waitForTimeout(200);
const side = await page.evaluate(() => {
  state = 'playing';
  const bx = scrollX + 300, by = groundY - 200;
  const block = { x: bx, y: by, w: 48, h: 48, mat: 'stone', cracked: false, vy: 0, falling: false, dead: false, anchored: false, seed: 3 };
  const struct = { type: 'struct', x: bx, w: 48, blocks: [block], pigs: [], floating: false };
  bird.y = by + 24; bird.vy = 0; bird.offX = (bx - bird.r - scrollX) - bird.homeX; bird.kvx = 0;
  resolveBlockHit(struct, block);
  return {
    birdY: Math.round(bird.y), blockTop: Math.round(block.y), blockBottom: Math.round(block.y + block.h),
    birdRight: Math.round(bird.homeX + bird.offX + bird.r + scrollX), blockLeft: Math.round(block.x)
  };
});
ok('side hit pushes back, no climb',
  side.birdY > side.blockTop && side.birdY < side.blockBottom && side.birdRight <= side.blockLeft + 1,
  JSON.stringify(side));

// 4. Подписи легенды влезают в свою колонку 140 px (строки берём из js/game.js).
const source = await readFile(path.join(ROOT, 'js/game.js'), 'utf8');
const block = source.match(/const items = \[\['wood'[\s\S]*?\]\];/);
const strings = block ? [...block[0].matchAll(/'([^']*)'/g)].map(m => m[1]) : [];
const legend = await page.evaluate((strs) => {
  const measure = (s, size) => { ctx.font = 'bold ' + size + 'px ' + FONT; return Math.round(ctx.measureText(s).width); };
  const out = [];
  for (let i = 0; i + 2 < strs.length; i += 3) out.push({ title: strs[i + 1], sub: strs[i + 2], wTitle: measure(strs[i + 1], 14), wSub: measure(strs[i + 2], 13) });
  return out;
}, strings);
const widest = legend.length ? Math.max(...legend.map(i => Math.max(i.wTitle, i.wSub))) : Infinity;
ok('legend columns fit 140px', legend.length === 5 && widest <= 140,
  `widest=${widest} ` + JSON.stringify(legend.filter(i => Math.max(i.wTitle, i.wSub) > 140)));

// 5. Ширина постройки покрывает её правый край: иначе следующий объект спавнится внахлёст.
const widths = await page.evaluate(() => {
  level = 4; firstStruct = false;
  const bad = [];
  for (let i = 0; i < 300; i++) {
    const n = obstacles.length;
    const s = spawnStruct(scrollX + 2000);
    const right = Math.max(...s.blocks.map(b => b.x + b.w)) - s.x;
    if (right > s.w + 0.5) bad.push({ w: s.w, right });
    obstacles.length = n;
  }
  return bad;
});
ok('struct width covers right edge', widths.length === 0, `mismatches=${widths.length} e.g. ${JSON.stringify(widths.slice(0, 3))}`);

// 6. Ни одной ошибки в консоли за весь прогон.
ok('no page errors', errors.length === 0, errors.join(' | '));

await browser.close();
for (const r of results) console.log((r.pass ? 'PASS  ' : 'FAIL  ') + r.name + (r.info ? '  — ' + r.info : ''));
const failed = results.filter(r => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} passed  (${URL})`);
process.exit(failed ? 1 : 0);
