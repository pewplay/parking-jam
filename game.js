// ================================================================
//  PARKING JAM — PewPlay
//  @bg #23272e
//  @accent #ff4d4d
//  @files art.js levels.js
//  Parcheggio 6×6: trascina auto e camion avanti e indietro per far
//  uscire l'auto rossa dall'uscita a destra. Ogni livello è risolvibile.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp } = PP;
  const A = PP.art;

  const GAME_ID = 'parking-jam';
  const N = 6, LEVELS = window.PARK_LEVELS;
  const PAINT = ['#2f7fe0', '#f2c43a', '#3cbf63', '#a65ee0', '#f08a2e', '#3fd0d8', '#ff7ab8', '#e9e4d8', '#3a3f4a', '#7a5230', '#9aa4b0', '#1d6b8b'];

  let idx, cars, moves, drag, done, exitT, history, time;
  let geo = {}, btns = {};

  function load(i) {
    idx = clamp(i, 0, LEVELS.length - 1);
    const r = A.rng(idx * 97 + 3);
    cars = LEVELS[idx].cars.map(([x, y, len, h], k) => ({ x, y, len, h, dx: x, dy: y, color: k === 0 ? '#e23b3b' : PAINT[Math.floor(r() * PAINT.length)], k }));
    moves = 0; drag = null; done = false; exitT = 0; history = []; time = 0;
  }
  function start() { load(store.get('cur', 0)); store.set('played', store.get('played', 0) + 1); }

  function occupied(except) {
    const g = Array.from({ length: N }, () => new Array(N).fill(-1));
    cars.forEach((c, i) => { if (i === except) return; for (let k = 0; k < c.len; k++) g[c.y + (c.h ? 0 : k)][c.x + (c.h ? k : 0)] = i; });
    return g;
  }
  // limiti di scorrimento di un'auto
  function range(i) {
    const c = cars[i], g = occupied(i);
    let lo = c.h ? c.x : c.y, hi = lo;
    if (c.h) { while (lo > 0 && g[c.y][lo - 1] < 0) lo--; while (hi + c.len < N && g[c.y][hi + c.len] < 0) hi++; if (i === 0 && hi + c.len === N) hi += 2; }
    else { while (lo > 0 && g[lo - 1][c.x] < 0) lo--; while (hi + c.len < N && g[hi + c.len][c.x] < 0) hi++; }
    return [lo, hi];
  }
  function win() {
    done = true;
    const stars = moves <= LEVELS[idx].par ? 3 : moves <= LEVELS[idx].par + 5 ? 2 : 1;
    const st = store.get('stars', {}); st[idx] = Math.max(st[idx] || 0, stars); store.set('stars', st);
    store.set('cur', Math.min(LEVELS.length - 1, idx + 1));
    store.set('max', Math.max(store.get('max', 0), idx + 1));
    sfx.win();
    PP.game.overDelay = 1100;
    PP.result({ title: `Level ${idx + 1} cleared`, score: '★'.repeat(stars) + '☆'.repeat(3 - stars), label: `${moves} moves · par ${LEVELS[idx].par}`, record: false,
      stats: [{ label: 'Stars', value: Object.values(st).reduce((a, b) => a + b, 0) }],
      buttons: idx < LEVELS.length - 1 ? [{ label: 'Next level', onClick: () => { PP.hideMenu(); PP.state = 'playing'; load(idx + 1); } }] : [] });
  }

  // ── GEOMETRIA E DISEGNO ─────────────────────────
  function layout() {
    const W = PP.W, H = PP.H, top = 60;
    const size = Math.min(W - 70, H - top - 84, 620);
    geo = { W, H, size, c: size / N, x0: (W - size) / 2 - 10, y0: top + (H - top - 84 - size) / 2 };
  }
  function vehicle(ctx, x, y, w, h, col, horiz, isRed) {
    const m = Math.min(w, h) * 0.08;
    ctx.save(); ctx.translate(x + w / 2, y + h / 2); if (!horiz) ctx.rotate(Math.PI / 2);
    const L = (horiz ? w : h) - m * 2, T = (horiz ? h : w) - m * 2;
    A.shadow(ctx, 4, 6, L * 0.52, T * 0.5, 0.45);
    // ruote
    ctx.fillStyle = '#121418';
    for (const sx of [-0.3, 0.3]) for (const sy of [-1, 1]) { ctx.beginPath(); ctx.roundRect(sx * L - L * 0.09, sy * T * 0.47 - T * 0.08, L * 0.18, T * 0.16, 3); ctx.fill(); }
    // carrozzeria
    const g = ctx.createLinearGradient(0, -T / 2, 0, T / 2);
    g.addColorStop(0, A.shade(col, 0.25)); g.addColorStop(0.5, col); g.addColorStop(1, A.shade(col, -0.3));
    ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(-L / 2, -T * 0.42, L, T * 0.84, T * 0.28); ctx.fill();
    ctx.strokeStyle = A.shade(col, -0.45); ctx.lineWidth = 1.5; ctx.stroke();
    const truck = L > T * 2.4;
    if (truck) {
      // cabina + cassone
      ctx.fillStyle = A.shade(col, -0.12); ctx.beginPath(); ctx.roundRect(-L / 2 + L * 0.04, -T * 0.36, L * 0.62, T * 0.72, 6); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.2)'; for (let k = 1; k < 5; k++) { ctx.beginPath(); ctx.moveTo(-L / 2 + L * 0.04 + k * L * 0.124, -T * 0.34); ctx.lineTo(-L / 2 + L * 0.04 + k * L * 0.124, T * 0.34); ctx.stroke(); }
      ctx.fillStyle = '#1e2a3a'; ctx.beginPath(); ctx.roundRect(L * 0.26, -T * 0.3, L * 0.1, T * 0.6, 4); ctx.fill();
    } else {
      // tetto e vetri
      ctx.fillStyle = '#1e2a3a'; ctx.beginPath(); ctx.roundRect(L * 0.08, -T * 0.32, L * 0.16, T * 0.64, 5); ctx.fill();
      ctx.beginPath(); ctx.roundRect(-L * 0.36, -T * 0.3, L * 0.12, T * 0.6, 5); ctx.fill();
      ctx.fillStyle = A.shade(col, 0.12); ctx.beginPath(); ctx.roundRect(-L * 0.22, -T * 0.3, L * 0.28, T * 0.6, 6); ctx.fill();
    }
    // fari
    ctx.fillStyle = '#fff6c8'; for (const sy of [-1, 1]) { ctx.beginPath(); ctx.ellipse(L / 2 - 3, sy * T * 0.26, 2.5, T * 0.07, 0, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#ff5a5a'; for (const sy of [-1, 1]) { ctx.fillRect(-L / 2 + 1, sy * T * 0.26 - T * 0.06, 2.5, T * 0.12); }
    // riflesso
    ctx.fillStyle = 'rgba(255,255,255,.22)'; ctx.beginPath(); ctx.roundRect(-L * 0.45, -T * 0.38, L * 0.9, T * 0.12, 6); ctx.fill();
    if (isRed) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(L * 0.02, -T * 0.12); ctx.lineTo(L * 0.14, 0); ctx.lineTo(L * 0.02, T * 0.12); ctx.closePath(); ctx.globalAlpha = 0.85; ctx.fill(); }
    ctx.restore();
  }

  function draw(ctx, W, H) {
    if (idx === undefined) load(store.get('cur', 0));
    layout();
    A.fillTex(ctx, 'stone', { color: '#4b4f57', seed: 51 }, 0, 0, W, H);
    A.vignette(ctx, W, H, 0.6);
    const { x0, y0, size, c } = geo;
    // marciapiede e asfalto
    A.drop(ctx, 24, 10, 0.55, () => { ctx.fillStyle = '#b9b3a6'; ctx.beginPath(); ctx.roundRect(x0 - 14, y0 - 14, size + 28, size + 28, 16); ctx.fill(); });
    A.fillTex(ctx, 'stone', { color: '#c9c2b4', seed: 52 }, x0 - 14, y0 - 14, size + 28, size + 28);
    A.fillTex(ctx, 'stone', { color: '#3c3f45', seed: 53 }, x0, y0, size, size);
    // uscita
    const ey = y0 + 2 * c;
    A.fillTex(ctx, 'stone', { color: '#3c3f45', seed: 53 }, x0 + size, ey, 40, c);
    for (let k = 0; k < 6; k++) { ctx.fillStyle = k % 2 ? '#f2c43a' : '#1d1f24'; ctx.fillRect(x0 + size + 4, ey + k * c / 6, 6, c / 6); }
    PP.text('EXIT', x0 + size + 28, ey + c / 2, 11, '#f2c43a', 'center', 900);
    // strisce dei posti auto
    ctx.strokeStyle = 'rgba(240,235,220,.45)'; ctx.lineWidth = 2; ctx.setLineDash([c * 0.3, c * 0.2]);
    for (let k = 1; k < N; k++) { ctx.beginPath(); ctx.moveTo(x0 + k * c, y0 + 6); ctx.lineTo(x0 + k * c, y0 + size - 6); ctx.stroke(); }
    ctx.setLineDash([]);
    // freccia sulla corsia dell'auto rossa
    ctx.save(); ctx.globalAlpha = 0.18; ctx.fillStyle = '#ff4d4d'; ctx.fillRect(x0, ey, size, c); ctx.restore();
    if (!cars) return;
    cars.forEach((car, i) => {
      const ex = i === 0 && done ? exitT * c * 4 : 0;
      vehicle(ctx, x0 + car.dx * c + ex, y0 + car.dy * c, car.h ? car.len * c : c, car.h ? c : car.len * c, car.color, car.h, i === 0);
    });
    PP.drawFx();
    PP.text(`Level ${idx + 1} of ${LEVELS.length}`, 14, 24, 17, '#fff', 'left', 850);
    PP.text(`${moves} moves · par ${LEVELS[idx].par}`, 14, 44, 11.5, 'rgba(255,255,255,.72)', 'left', 650);
    const by = H - 60;
    btns.prev = A.button(ctx, W / 2 - 176, by, 64, 42, '◀', { disabled: idx === 0, size: 16 });
    btns.undo = A.button(ctx, W / 2 - 104, by, 100, 42, 'Undo', { disabled: !history.length || done });
    btns.reset = A.button(ctx, W / 2 + 4, by, 100, 42, 'Restart', { disabled: !moves || done });
    btns.next = A.button(ctx, W / 2 + 112, by, 64, 42, '▶', { disabled: idx >= store.get('max', 0) || idx >= LEVELS.length - 1, size: 16 });
    A.grain(ctx, W, H, 0.04);
  }

  // ── INPUT ───────────────────────────────────────
  function pointerDown(p) {
    if (!cars || done) return;
    if (A.hit(p, btns.undo)) { const h = history.pop(); if (h) { h.forEach((v, i) => { cars[i].x = cars[i].dx = v[0]; cars[i].y = cars[i].dy = v[1]; }); moves = Math.max(0, moves - 1); } return; }
    if (A.hit(p, btns.reset)) return load(idx);
    if (A.hit(p, btns.prev)) return load(idx - 1);
    if (A.hit(p, btns.next)) return load(idx + 1);
    const gx = (p.x - geo.x0) / geo.c, gy = (p.y - geo.y0) / geo.c;
    const i = cars.findIndex(c => gx >= c.x && gx < c.x + (c.h ? c.len : 1) && gy >= c.y && gy < c.y + (c.h ? 1 : c.len));
    if (i < 0) return;
    drag = { i, start: cars[i].h ? gx : gy, orig: cars[i].h ? cars[i].x : cars[i].y, range: range(i) };
    sfx.tone(300, 0.03, 'triangle', 0.05);
  }
  function pointerMove(p) {
    if (!drag) return;
    const c = cars[drag.i], v = c.h ? (p.x - geo.x0) / geo.c : (p.y - geo.y0) / geo.c;
    const pos = clamp(drag.orig + v - drag.start, drag.range[0], drag.range[1]);
    if (c.h) c.dx = pos; else c.dy = pos;
  }
  function pointerUp() {
    if (!drag) return;
    const c = cars[drag.i], pos = Math.round(c.h ? c.dx : c.dy);
    if (pos !== drag.orig) {
      history.push(cars.map(k => [k.x, k.y]));
      moves++;
      sfx.tone(240, 0.05, 'triangle', 0.06);
    }
    if (c.h) c.x = pos; else c.y = pos;
    if (drag.i === 0 && c.x + c.len >= N + 1) { c.x = N - c.len; done = true; exitT = 0.001; sfx.tone(520, 0.3, 'sawtooth', 0.05, 900); setTimeout(() => {}, 0); }
    drag = null;
  }
  function update(dt) {
    if (!cars) return;
    if (!done) time += dt;
    // le auto scivolano nella posizione esatta
    for (const c of cars) { if (drag && cars[drag.i] === c) continue; c.dx += (c.x - c.dx) * Math.min(1, dt * 18); c.dy += (c.y - c.dy) * Math.min(1, dt * 18); }
    if (exitT) { exitT += dt * 1.2; if (exitT > 0.6 && !winShown) { winShown = true; win(); } }
  }
  let winShown = false;
  const _load = load;
  load = function (i) { winShown = false; _load(i); }; // eslint-disable-line no-func-assign

  function demo(n) {
    load([0, 6, 30, 2][n]);
    if (n) { const r = A.rng(n); for (let k = 0; k < 6; k++) { const i = 1 + Math.floor(r() * (cars.length - 1)), [lo, hi] = range(i), v = lo + Math.floor(r() * (hi - lo + 1)); if (cars[i].h) cars[i].x = cars[i].dx = v; else cars[i].y = cars[i].dy = v; } moves = [0, 5, 11, 2][n]; }
  }

  function icon(c, S) {
    A.fillTex(c, 'stone', { color: '#3c3f45', seed: 53 }, 0, 0, S, S);
    const u = S / 4;
    vehicle(c, u * 0.4, u * 1.5, u * 2, u, '#e23b3b', true, true);
    vehicle(c, u * 2.6, u * 0.4, u, u * 3, '#f2c43a', false, false);
    vehicle(c, u * 0.4, u * 2.7, u * 2, u, '#2f7fe0', true, false);
    vehicle(c, u * 0.4, u * 0.3, u * 2, u, '#3cbf63', true, false);
  }

  PP.run({
    id: GAME_ID,
    title: 'Parking Jam',
    intro: 'Slide cars and trucks back and forth to clear a path.\nGet the red car out through the exit on the right.',
    stats: () => [{ label: 'Level', value: `${store.get('cur', 0) + 1}/${LEVELS.length}`, hi: true }, { label: 'Stars', value: Object.values(store.get('stars', {})).reduce((a, b) => a + b, 0) }],
    pauseText: () => `Level ${idx + 1} · ${moves} moves`,
    start, update, draw, pointerDown, pointerMove, pointerUp, demo, icon,
  });
})();
