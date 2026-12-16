// ================================================================
//  PARKING JAM — PewPlay (originale PewPlay, revisionato 14/12/2026)
//  Mantenuti: 53 livelli 6x6 in levels.js invariato (par 8-25,
//  riverificato esatto con solver BFS esaustivo 53/53: par = mosse
//  minime, una mossa = uno scorrimento di qualsiasi lunghezza),
//  regole originali (trascina lungo l'asse, auto rossa fuori
//  dall'uscita a destra, stelle par / par+5), sblocco progressivo,
//  vecchie chiavi parking-jam:cur/stars/max/played/muted con stessi
//  formati.
//  Nuovi: guscio pp-start/pp-panel + ui/ comune, tema chiaro/scuro,
//  chip DOM (livello/mosse-par/stelle), fasce Warm-up/Tricky/Expert,
//  selettore livelli con stelle/par e lucchetti, Continue con
//  autosave esatto, Hint da solver BFS (prossima mossa ottimale,
//  ripetuto sulla stessa posizione gratis), simbolo su ogni veicolo
//  (toggle L), selezione tastiera Tab+frecce (Shift = tutto il
//  percorso), mosse invalide spiegate, pausa vera e automatica,
//  pointer capture e pointercancel, aria-live.
//  Niente piu' kit.js/art.js: disegno e suoni WebAudio qui dentro.
//  15/12/2026 (giro infinito): Endless ∞ dal menu, jam generati
//  proceduralmente e verificati col solver BFS (par vero in fascia
//  crescente, veicoli 11->14), punteggio cumulativo, best e autosave
//  separati (endlessBest/endlessSave); campagna e vecchie chiavi
//  intatte.
// ================================================================
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('game'), ctx = canvas.getContext('2d');
  var startEl = $('start'), overlayEl = $('overlay'), pickerEl = $('picker'),
      hudEl = $('hud-mode'), scoreEl = $('scoreboard'), cornerEl = $('corner'), actionsEl = $('actions'),
      keysHint = $('keys-hint'), msgEl = $('msg'), srEl = $('sr-status');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var LEVELS = window.PARK_LEVELS, N = 6;
  var PAINT = ['#2f7fe0', '#f2c43a', '#3cbf63', '#a65ee0', '#f08a2e', '#3fd0d8',
               '#ff7ab8', '#e9e4d8', '#3a3f4a', '#7a5230', '#9aa4b0', '#1d6b8b'];
  var SYMS = ['●', '■', '▲', '◆', '★', '✚', '☾', '♥', '♠', '♣', '⬟', '✦', '⬢'];
  var BANDS = [
    { name: 'Warm-up', mark: '●', from: 0, to: 15 },
    { name: 'Tricky', mark: '■', from: 16, to: 42 },
    { name: 'Expert', mark: '▲', from: 43, to: 52 }
  ];

  var store = {
    get: function (k, fb) {
      try { var v = localStorage.getItem('parking-jam:' + k); return v === null ? fb : JSON.parse(v); }
      catch (e) { return fb; }
    },
    set: function (k, v) { try { localStorage.setItem('parking-jam:' + k, JSON.stringify(v)); } catch (e) { /* pieno */ } },
    del: function (k) { try { localStorage.removeItem('parking-jam:' + k); } catch (e) { /* ok */ } }
  };
  var muted = !!store.get('muted', false);
  var labels = store.get('labels', true) !== false;

  // ── suoni da codice ──
  var AC = null;
  function audio() {
    if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; } }
    if (AC && AC.state === 'suspended') AC.resume();
    return AC;
  }
  function tone(freq, dur, type, vol, delay, slideTo) {
    if (muted) return;
    var ac = audio(); if (!ac) return;
    var t = ac.currentTime + (delay || 0);
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol || 0.06, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol, freq) {
    if (muted) return;
    var ac = audio(); if (!ac) return;
    var len = Math.floor(ac.sampleRate * dur);
    var buf = ac.createBuffer(1, len, ac.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var src = ac.createBufferSource(); src.buffer = buf;
    var g = ac.createGain(); g.gain.value = vol || 0.04;
    var f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq || 700;
    src.connect(f); f.connect(g); g.connect(ac.destination); src.start();
  }
  var sfx = {
    grab: function () { tone(300, 0.03, 'triangle', 0.04); },
    slide: function () { noise(0.09, 0.035, 500); tone(210, 0.06, 'triangle', 0.045); },
    bump: function () { tone(120, 0.09, 'sine', 0.07); noise(0.04, 0.05, 400); },
    click: function () { tone(620, 0.05, 'triangle', 0.05); },
    bad: function () { tone(160, 0.12, 'sawtooth', 0.035); },
    hint: function () { tone(880, 0.1, 'sine', 0.05); tone(1175, 0.12, 'sine', 0.04, 0.08); },
    engine: function () { tone(140, 0.5, 'sawtooth', 0.035, 0, 420); },
    win: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.22, 'triangle', 0.08, i * 0.09); }); }
  };

  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function isLight() { return document.documentElement.getAttribute('data-theme') === 'light'; }
  function bandOf(i) { return i <= 15 ? 0 : i <= 42 ? 1 : 2; }
  function totalStars() {
    var st = store.get('stars', {}), s = 0;
    for (var k in st) s += st[k] || 0;
    return s;
  }

  // ── stato ──
  var state = 'menu'; // menu | playing | paused | won | shot
  var idx = clamp(store.get('cur', 0) | 0, 0, LEVELS.length - 1);
  var pickerBand = bandOf(idx);
  var cars = [], moves = 0, hints = 0, history = [], drag = null;
  var selected = 0, hintInfo = null, done = false, exitT = 0, shown = false;
  // Endless ∞: jam generati, punteggio run, salvataggi separati
  var endless = false, jamNo = 1, jamSeed = 0, jamPar = 0, jamCars = null;
  var score = 0, lastPoints = 0;
  function curPar() { return endless ? jamPar : LEVELS[idx].par; }
  var geo = { x: 0, y: 0, size: 300, c: 50 };
  var W = 0, H = 0, msgTimer = 0, shakeT = 0, shakeI = -1;

  function loadCars(defs, colorSeed) {
    var r = rng(colorSeed);
    cars = defs.map(function (c, k) {
      return { x: c[0], y: c[1], len: c[2], h: !!c[3], dx: c[0], dy: c[1],
               color: k === 0 ? '#e23b3b' : PAINT[Math.floor(r() * PAINT.length)],
               sym: k === 0 ? '▶' : SYMS[(k - 1) % SYMS.length] };
    });
    moves = 0; hints = 0; history = []; drag = null;
    selected = 0; hintInfo = null; done = false; exitT = 0; shown = false;
  }
  function load(i) {
    idx = clamp(i, 0, LEVELS.length - 1);
    loadCars(LEVELS[idx].cars, idx * 97 + 3);
  }

  // ── Endless ∞: generatore jam + par vero da solver BFS ──
  // Posizionamento casuale con bloccanti verticali sulla corsia di
  // uscita; candidato accettato solo se il solver BFS esaustivo trova
  // un par nella fascia obiettivo (crescente col numero del jam).
  // Se in 300 tentativi nessuno entra in fascia si tiene il par piu'
  // alto trovato: mai un jam irrisolvibile o senza par vero.
  function solvePar(defs, cap, maxDepth) {
    var n = defs.length, start = defs.map(function (c) { return c[3] ? c[0] : c[1]; });
    function key(p) { var k = 0; for (var i = n - 1; i >= 0; i--) k = k * 6 + p[i]; return k; }
    var seen = new Set([key(start)]), q = [start], depth = 0;
    var grid = new Int8Array(36);
    while (q.length && depth < maxDepth) {
      depth++;
      var nq = [];
      for (var qi = 0; qi < q.length; qi++) {
        var st = q[qi], j, k;
        grid.fill(-1);
        for (j = 0; j < n; j++) {
          var c = defs[j], x = c[3] ? st[j] : c[0], y = c[3] ? c[1] : st[j];
          for (k = 0; k < c[2]; k++) grid[(y + (c[3] ? 0 : k)) * 6 + (x + (c[3] ? k : 0))] = j;
        }
        for (var i = 0; i < n; i++) {
          var car = defs[i], lo = st[i], hi = st[i], g;
          if (car[3]) {
            while (lo > 0) { g = grid[car[1] * 6 + lo - 1]; if (g >= 0 && g !== i) break; lo--; }
            while (hi + car[2] < 6) { g = grid[car[1] * 6 + hi + car[2]]; if (g >= 0 && g !== i) break; hi++; }
          } else {
            while (lo > 0) { g = grid[(lo - 1) * 6 + car[0]]; if (g >= 0 && g !== i) break; lo--; }
            while (hi + car[2] < 6) { g = grid[(hi + car[2]) * 6 + car[0]]; if (g >= 0 && g !== i) break; hi++; }
          }
          for (var v = lo; v <= hi; v++) {
            if (v === st[i]) continue;
            if (i === 0 && v >= 4) return depth;
            var ns = st.slice(); ns[i] = v;
            var kk = key(ns);
            if (seen.has(kk)) continue;
            seen.add(kk); nq.push(ns);
            if (seen.size > cap) return -2;
          }
        }
      }
      q = nq;
    }
    return q.length ? -3 : -1;
  }
  function genJam(seed, jam) {
    var r = rng(seed);
    var t = Math.min(1, (jam - 1) / 12);
    var nVeh = Math.round(11 + 3 * t);
    var parLo = Math.round(6 + 7 * t), parHi = parLo + 6;
    var best = null;
    for (var attempt = 0; attempt < 300; attempt++) {
      var grid = new Int8Array(36).fill(-1);
      var defs = [[r() < 0.7 ? 0 : 1, 2, 2, true]];
      grid[2 * 6 + defs[0][0]] = 0; grid[2 * 6 + defs[0][0] + 1] = 0;
      function fits(x, y, len, h) {
        for (var k = 0; k < len; k++)
          if (grid[(y + (h ? 0 : k)) * 6 + (x + (h ? k : 0))] >= 0) return false;
        return true;
      }
      function put(x, y, len, h) {
        var id = defs.length;
        for (var k = 0; k < len; k++) grid[(y + (h ? 0 : k)) * 6 + (x + (h ? k : 0))] = id;
        defs.push([x, y, len, h]);
      }
      var cols = [2, 3, 4, 5].sort(function () { return r() - 0.5; });
      var nBlock = 2 + (r() < 0.6 ? 1 : 0);
      for (var b = 0; b < nBlock; b++) {
        var lenB = r() < 0.35 ? 3 : 2;
        var ys = lenB === 3 ? [0, 1, 2] : [1, 2];
        var yB = ys[Math.floor(r() * ys.length)];
        if (fits(cols[b], yB, lenB, false)) put(cols[b], yB, lenB, false);
      }
      var tries = 0;
      while (defs.length < nVeh && tries < 300) {
        tries++;
        var len = r() < 0.3 ? 3 : 2, h = r() < 0.5;
        var x = Math.floor(r() * (h ? 7 - len : 6));
        var y = Math.floor(r() * (h ? 6 : 7 - len));
        if (h && y === 2) continue;
        if (!fits(x, y, len, h)) continue;
        put(x, y, len, h);
      }
      if (defs.length < nVeh) continue;
      var par = solvePar(defs, 150000, parHi);
      if (par >= parLo && par <= parHi) return { cars: defs, par: par };
      if (par > 0 && (!best || par > best.par)) best = { cars: defs, par: par };
    }
    return best;
  }
  function endlessBest() {
    var b = store.get('endlessBest', null);
    return b && b.score > 0 ? b : null;
  }
  function readEndlessSave() {
    var s = store.get('endlessSave', null);
    if (!s || !(s.jam >= 1) || !Array.isArray(s.pos) || !(s.moves > 0)) return null;
    return s;
  }
  function positions() { return cars.map(function (c) { return c.h ? c.x : c.y; }); }
  function setPositions(pos) {
    cars.forEach(function (c, i) {
      if (c.h) c.x = c.dx = pos[i]; else c.y = c.dy = pos[i];
    });
  }
  function autosave() {
    if (state === 'menu' || state === 'shot') return;
    if (endless) {
      if (done) { store.del('endlessSave'); return; }
      if (moves === 0) return;
      store.set('endlessSave', { jam: jamNo, seed: jamSeed, score: score,
        pos: positions(), moves: moves, hints: hints, hist: history.slice(-60) });
      return;
    }
    if (done || moves === 0) { if (done) store.del('save'); return; }
    store.set('save', { idx: idx, pos: positions(), moves: moves, hints: hints,
                        hist: history.slice(-60) });
  }
  function readSave() {
    var s = store.get('save', null);
    if (!s || !LEVELS[s.idx] || !Array.isArray(s.pos) ||
        s.pos.length !== LEVELS[s.idx].cars.length || !(s.moves > 0)) return null;
    return s;
  }

  // ── regole (originali) ──
  function occupied(except, pos) {
    var g = new Int8Array(36).fill(-1);
    cars.forEach(function (c, i) {
      if (i === except) return;
      var x = c.h ? pos[i] : c.x, y = c.h ? c.y : pos[i];
      for (var k = 0; k < c.len; k++) g[(y + (c.h ? 0 : k)) * 6 + (x + (c.h ? k : 0))] = i;
    });
    return g;
  }
  function rangeOf(i, pos) {
    var c = cars[i], g = occupied(i, pos), lo = pos[i], hi = pos[i];
    if (c.h) {
      while (lo > 0 && g[c.y * 6 + lo - 1] < 0) lo--;
      while (hi + c.len < N && g[c.y * 6 + hi + c.len] < 0) hi++;
      if (i === 0 && hi + c.len === N) hi += 2; // puo' uscire
    } else {
      while (lo > 0 && g[(lo - 1) * 6 + c.x] < 0) lo--;
      while (hi + c.len < N && g[(hi + c.len) * 6 + c.x] < 0) hi++;
    }
    return [lo, hi];
  }
  function applyMove(i, to) {
    history.push(positions());
    var c = cars[i];
    if (c.h) c.x = to; else c.y = to;
    moves++;
    hintInfo = null;
    if (i === 0 && c.x >= N - 1) { // fuori dall'uscita
      c.x = N - c.len; done = true; exitT = 0.0001;
      sfx.engine();
      win();
    } else sfx.slide();
    updateHud(); autosave();
  }
  function win() {
    if (endless) {
      lastPoints = Math.max(100, 500 + jamPar * 25 -
        Math.max(0, moves - jamPar) * 20 - hints * 30);
      score += lastPoints;
      var b = endlessBest();
      if (!b || score > b.score || jamNo > b.jams)
        store.set('endlessBest', { score: Math.max(score, b ? b.score : 0),
                                   jams: Math.max(jamNo, b ? b.jams : 0) });
      store.del('endlessSave');
      announce('Jam ' + jamNo + ' cleared in ' + moves + ' moves. Score ' + score + '.');
      return;
    }
    var par = LEVELS[idx].par;
    var stars = moves <= par ? 3 : moves <= par + 5 ? 2 : 1;
    var st = store.get('stars', {});
    st[idx] = Math.max(st[idx] || 0, stars);
    store.set('stars', st);
    store.set('cur', Math.min(LEVELS.length - 1, idx + 1));
    store.set('max', Math.max(store.get('max', 0), idx + 1));
    store.del('save');
    announce('Level ' + (idx + 1) + ' cleared in ' + moves + ' moves, ' + stars + ' stars.');
  }
  function undo() {
    if (state !== 'playing' || done || !history.length) return;
    setPositions(history.pop());
    moves = Math.max(0, moves - 1);
    hintInfo = null; sfx.click();
    updateHud(); autosave();
  }
  function restart() {
    if (state !== 'playing' && state !== 'paused') return;
    if (endless) {
      loadCars(jamCars, jamSeed);
      store.del('endlessSave');
    } else {
      load(idx);
      store.del('save');
    }
    state = 'playing';
    overlayEl.classList.add('hidden');
    noise(0.06, 0.04, 600);
    updateHud();
    announce(endless ? 'Jam ' + jamNo + ' restarted. Par ' + jamPar + '.'
                     : 'Level ' + (idx + 1) + ' restarted. Par ' + LEVELS[idx].par + '.');
  }

  // ── solver BFS: prossima mossa ottimale ──
  function solveFrom(pos, cap) {
    var startKey = pos.join(',');
    var parent = new Map();
    parent.set(startKey, null);
    var queue = [pos.slice()], head = 0;
    while (head < queue.length) {
      var s = queue[head++];
      for (var i = 0; i < cars.length; i++) {
        var r = rangeOf(i, s);
        var hi = Math.min(r[1], N - cars[i].len);
        for (var v = r[0]; v <= hi; v++) {
          if (v === s[i]) continue;
          var ns = s.slice(); ns[i] = v;
          var k = ns.join(',');
          if (parent.has(k)) continue;
          parent.set(k, { p: s.join(','), i: i, v: v });
          if (ns[0] >= N - cars[0].len) {
            var path = [], cur = k;
            while (parent.get(cur)) { path.unshift(parent.get(cur)); cur = path[0].p; }
            return { first: path[0], depth: path.length, path: path };
          }
          queue.push(ns);
          if (parent.size > cap) return null;
        }
      }
    }
    return null;
  }
  function vehicleName(i) {
    if (i === 0) return 'the red car ▶';
    var c = cars[i];
    return 'the ' + c.sym + ' ' + (c.len === 3 ? 'truck' : 'car');
  }
  function hint() {
    if (state !== 'playing' || done) return;
    var pos = positions(), key = pos.join(',');
    if (hintInfo && hintInfo.key === key) { // ripetuto: gratis, rimostra
      showMsg(hintInfo.text, 'good'); sfx.hint(); return;
    }
    var text, info;
    if (pos[0] >= N - cars[0].len) {
      info = { i: 0, to: N - 1, key: key };
      text = '★ Hint: slide the red car ▶ out!';
    } else {
      var sol = solveFrom(pos, 700000);
      if (!sol) {
        showMsg('No hint from here — try Undo', 'bad'); sfx.bad(); return;
      }
      info = { i: sol.first.i, to: sol.first.v, key: key };
      // la rossa che arriva in fondo esce nello stesso scorrimento
      if (info.i === 0 && info.to >= N - cars[0].len) info.to = N - 1;
      var c = cars[info.i], d = info.to - pos[info.i];
      var dir = c.h ? (d > 0 ? 'right →' : '← left') : (d > 0 ? 'down ↓' : '↑ up');
      text = '★ Hint: slide ' + vehicleName(info.i) + ' ' + dir +
             ' (' + sol.depth + ' moves to go)';
    }
    hints++;
    info.text = text;
    hintInfo = info;
    selected = info.i;
    sfx.hint();
    showMsg(text, 'good');
    announce(text.replace('★ ', ''));
    updateHud(); autosave();
  }

  // ── messaggi / HUD ──
  function announce(s) { srEl.textContent = s; }
  function showMsg(s, kind) {
    msgEl.textContent = s;
    msgEl.className = kind || '';
    msgTimer = 2.2;
  }
  function updateHud() {
    if (endless) {
      $('hud-level').textContent = '∞ Endless · jam ' + jamNo;
      $('hud-stars').textContent = 'Score ' + score;
    } else {
      var b = BANDS[bandOf(idx)];
      $('hud-level').textContent = b.mark + ' ' + b.name + ' · level ' + (idx + 1) + '/' + LEVELS.length;
      $('hud-stars').textContent = '★ ' + totalStars() + '/' + (LEVELS.length * 3) + ' stars';
    }
    $('sb-moves').textContent = String(moves);
    $('sb-par').textContent = 'par ' + curPar() +
      (hints ? ' · ' + hints + ' hint' + (hints === 1 ? '' : 's') : '');
    $('sb-rule').textContent = moves <= curPar() ? '3★ at par' : moves <= curPar() + 5 ? '2★ within par+5' : '1★ — keep going';
    $('btn-undo').disabled = !history.length || done;
    $('btn-hint').disabled = done;
    $('btn-reset').disabled = !moves || done;
  }
  function bandTarget(bi) {
    var b = BANDS[bi], max = store.get('max', 0), st = store.get('stars', {});
    for (var i = b.from; i <= b.to; i++) if (i <= max && !st[i]) return i;
    for (var j = b.from; j <= b.to; j++) if (j <= max) return j;
    return -1;
  }
  function refreshStart() {
    var st = store.get('stars', {});
    BANDS.forEach(function (b, bi) {
      var got = 0, cleared = 0;
      for (var i = b.from; i <= b.to; i++) if (st[i]) { got += st[i]; cleared++; }
      $('badge-' + bi).textContent = 'Cleared ' + cleared + '/' + (b.to - b.from + 1) +
        ' · ★ ' + got + '.';
      var btn = $('btn-band-' + bi), t = bandTarget(bi);
      btn.disabled = t < 0;
      btn.textContent = t < 0 ? 'Locked — clear earlier levels'
        : 'Play ' + b.name + ' · level ' + (t + 1);
    });
    var s = readSave(), btnC = $('btn-continue');
    if (s) {
      btnC.textContent = 'Continue level ' + (s.idx + 1) + ' · ' + s.moves +
        ' moves · par ' + LEVELS[s.idx].par;
      btnC.classList.remove('hidden');
    } else btnC.classList.add('hidden');
    var eb = endlessBest(), es = readEndlessSave();
    $('badge-endless').textContent = eb
      ? 'Best run: ' + eb.score + ' points · jam ' + eb.jams + '.'
      : 'Fresh jams forever, par checked by search.';
    $('btn-endless').textContent = es
      ? 'Continue Endless · jam ' + es.jam + ' · score ' + (es.score || 0)
      : 'Play Endless ∞';
    $('btn-endless-new').classList.toggle('hidden', !es);
    var tot = totalStars();
    $('record').textContent = (tot
      ? '★ ' + tot + ' of ' + (LEVELS.length * 3) + ' stars'
      : 'Drag a vehicle along its length') +
      (eb ? ' · ∞ best ' + eb.score : '') +
      ' · a long slide still counts as one move';
  }
  function showGameUi(on) {
    [hudEl, scoreEl, actionsEl, keysHint].forEach(function (el) {
      el.classList.toggle('hidden', !on);
    });
    $('btn-pause').classList.toggle('hidden', !on);
    $('btn-sound').classList.toggle('hidden', !on);
  }
  function begin(i, restored) {
    endless = false;
    load(i);
    if (restored) {
      setPositions(restored.pos);
      moves = restored.moves || 0;
      hints = restored.hints || 0;
      history = Array.isArray(restored.hist) ? restored.hist : [];
    } else {
      store.set('played', store.get('played', 0) + 1);
    }
    store.set('cur', idx);
    state = 'playing';
    startEl.classList.add('hidden');
    pickerEl.classList.add('hidden');
    overlayEl.classList.add('hidden');
    showGameUi(true);
    updateHud(); autosave();
    announce('Level ' + (idx + 1) + ' of ' + LEVELS.length + '. Par ' +
             LEVELS[idx].par + ' moves. Clear the middle row.');
  }
  function beginEndless(jam, seed, restored) {
    endless = true;
    jamNo = jam; jamSeed = seed;
    var g = genJam(seed, jam);
    jamCars = g.cars; jamPar = g.par;
    loadCars(jamCars, seed);
    if (restored && restored.pos.length === jamCars.length) {
      setPositions(restored.pos);
      moves = restored.moves || 0;
      hints = restored.hints || 0;
      history = Array.isArray(restored.hist) ? restored.hist : [];
      score = restored.score || 0;
    }
    state = 'playing';
    startEl.classList.add('hidden');
    pickerEl.classList.add('hidden');
    overlayEl.classList.add('hidden');
    showGameUi(true);
    updateHud(); autosave();
    announce('Endless jam ' + jamNo + '. Par ' + jamPar +
             ' moves. Clear the middle row.');
  }
  function toMenu() {
    autosave();
    state = 'menu';
    overlayEl.classList.add('hidden');
    pickerEl.classList.add('hidden');
    showGameUi(false);
    refreshStart();
    startEl.classList.remove('hidden');
  }
  function pause() {
    if (state !== 'playing' || done) return;
    state = 'paused'; drag = null; autosave();
    $('ov-title').textContent = 'Paused';
    $('ov-name').textContent = endless ? '∞ Jam ' + jamNo
      : BANDS[bandOf(idx)].mark + ' Level ' + (idx + 1);
    $('ov-text').textContent = moves + ' moves · par ' + curPar() +
      ' · ' + hints + ' hint' + (hints === 1 ? '' : 's') +
      (endless ? ' · score ' + score : '') + '. The jam is waiting.';
    $('ov-primary').textContent = 'Resume';
    $('ov-secondary').textContent = endless ? 'Restart jam' : 'Restart level';
    overlayEl.classList.remove('hidden');
    $('ov-primary').focus();
  }
  function resume() {
    if (state !== 'paused') return;
    state = 'playing';
    overlayEl.classList.add('hidden');
  }
  function finish() {
    shown = true; state = 'won'; sfx.win();
    if (endless) {
      var eb = endlessBest();
      $('ov-title').textContent = '∞ Endless · score ' + score +
        (eb ? ' · best ' + eb.score : '');
      $('ov-name').textContent = 'Jam ' + jamNo + ' cleared!';
      $('ov-text').textContent = moves + ' moves · par ' + jamPar +
        (moves <= jamPar ? ' — par beaten or matched!' : '') +
        ' · ' + hints + ' hint' + (hints === 1 ? '' : 's') +
        ' · +' + lastPoints + ' points. The next jam is already waiting.';
      $('ov-primary').textContent = 'Next jam ∞';
      $('ov-secondary').textContent = 'End run';
      overlayEl.classList.remove('hidden');
      $('ov-primary').focus();
      refreshStart();
      return;
    }
    var par = LEVELS[idx].par;
    var stars = moves <= par ? 3 : moves <= par + 5 ? 2 : 1;
    var last = idx >= LEVELS.length - 1;
    $('ov-title').textContent = '★ ' + totalStars() + '/' + (LEVELS.length * 3) + ' stars';
    $('ov-name').textContent = 'Level ' + (idx + 1) + ' cleared! ' +
      '★'.repeat(stars) + '☆'.repeat(3 - stars);
    $('ov-text').textContent = moves + ' moves · par ' + par +
      (moves <= par ? ' — par beaten or matched!' : '') +
      ' · ' + hints + ' hint' + (hints === 1 ? '' : 's') + '.' +
      (last ? ' That was the last level — the whole lot is yours!' : '');
    $('ov-primary').textContent = last ? 'Play again' : 'Next level';
    $('ov-secondary').textContent = 'Replay level';
    overlayEl.classList.remove('hidden');
    $('ov-primary').focus();
    refreshStart();
  }

  // ── selettore livelli ──
  function renderPicker() {
    var tabs = $('picker-tabs');
    tabs.innerHTML = '';
    BANDS.forEach(function (b, bi) {
      var btn = document.createElement('button');
      btn.type = 'button'; btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', bi === pickerBand ? 'true' : 'false');
      btn.textContent = b.mark + ' ' + b.name;
      btn.addEventListener('click', function () { pickerBand = bi; renderPicker(); });
      tabs.appendChild(btn);
    });
    var grid = $('picker-grid');
    grid.innerHTML = '';
    var b = BANDS[pickerBand], max = store.get('max', 0), st = store.get('stars', {});
    for (var i = b.from; i <= b.to; i++) {
      (function (i) {
        var btn = document.createElement('button');
        btn.type = 'button';
        var locked = i > max, stars = st[i] || 0;
        btn.className = (stars ? 'solved' : '') + (locked ? ' locked' : '') +
                        (i === idx ? ' current' : '');
        btn.disabled = locked;
        btn.innerHTML = (locked ? '🔒 ' : '') + (i + 1) + '<small>' +
          (locked ? 'locked' : (stars ? '★'.repeat(stars) + '☆'.repeat(3 - stars) + ' · ' : '') +
           'par ' + LEVELS[i].par) + '</small>';
        btn.setAttribute('aria-label', 'Level ' + (i + 1) + ', par ' + LEVELS[i].par +
          (locked ? ', locked' : stars ? ', ' + stars + ' stars' : ''));
        btn.addEventListener('click', function () { begin(i, null); });
        grid.appendChild(btn);
      })(i);
    }
  }

  // ── disegno ──
  function layout() {
    var top = W <= 640 ? 172 : (H <= 520 ? 92 : 122);
    var bot = H <= 520 ? 72 : 118, exitW = 58;
    var size = Math.floor(Math.min(W - exitW - 36, H - top - bot, 600));
    size = Math.max(180, size);
    geo = { size: size, c: size / N,
            x: Math.round((W - size - exitW) / 2),
            y: Math.round(top + Math.max(0, (H - top - bot - size) / 2)) };
  }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    if (f >= 0) { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; }
    else { r *= 1 + f; g *= 1 + f; b *= 1 + f; }
    return 'rgb(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ')';
  }
  function vehicle(x, y, w, h, car, i, ghost) {
    var m = Math.min(w, h) * 0.07;
    ctx.save();
    if (ghost) ctx.globalAlpha = 0.35;
    ctx.translate(x + w / 2, y + h / 2);
    if (!car.h) ctx.rotate(Math.PI / 2);
    var L = (car.h ? w : h) - m * 2, T = (car.h ? h : w) - m * 2;
    // ombra
    ctx.fillStyle = 'rgba(0,0,0,.4)';
    rr(-L / 2 + 3, -T * 0.42 + 5, L, T * 0.84, T * 0.28); ctx.fill();
    // ruote
    ctx.fillStyle = '#121418';
    [-0.3, 0.3].forEach(function (sx) {
      [-1, 1].forEach(function (sy) {
        rr(sx * L - L * 0.09, sy * T * 0.47 - T * 0.08, L * 0.18, T * 0.16, 3); ctx.fill();
      });
    });
    // carrozzeria
    var g = ctx.createLinearGradient(0, -T / 2, 0, T / 2);
    g.addColorStop(0, shade(car.color, 0.28));
    g.addColorStop(0.5, car.color);
    g.addColorStop(1, shade(car.color, -0.3));
    ctx.fillStyle = g;
    rr(-L / 2, -T * 0.42, L, T * 0.84, T * 0.28); ctx.fill();
    ctx.strokeStyle = shade(car.color, -0.45); ctx.lineWidth = 1.5; ctx.stroke();
    if (car.len === 3) {
      // cassone + cabina
      ctx.fillStyle = shade(car.color, -0.12);
      rr(-L / 2 + L * 0.04, -T * 0.36, L * 0.62, T * 0.72, 6); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.2)'; ctx.lineWidth = 1.2;
      for (var k = 1; k < 5; k++) {
        ctx.beginPath();
        ctx.moveTo(-L / 2 + L * 0.04 + k * L * 0.124, -T * 0.34);
        ctx.lineTo(-L / 2 + L * 0.04 + k * L * 0.124, T * 0.34);
        ctx.stroke();
      }
      ctx.fillStyle = '#1e2a3a';
      rr(L * 0.26, -T * 0.3, L * 0.1, T * 0.6, 4); ctx.fill();
    } else {
      ctx.fillStyle = '#1e2a3a';
      rr(L * 0.08, -T * 0.32, L * 0.16, T * 0.64, 5); ctx.fill();
      rr(-L * 0.36, -T * 0.3, L * 0.12, T * 0.6, 5); ctx.fill();
      ctx.fillStyle = shade(car.color, 0.14);
      rr(-L * 0.22, -T * 0.3, L * 0.28, T * 0.6, 6); ctx.fill();
    }
    // fari
    ctx.fillStyle = '#fff6c8';
    [-1, 1].forEach(function (sy) {
      ctx.beginPath();
      ctx.ellipse(L / 2 - 3, sy * T * 0.26, 2.5, T * 0.07, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff5a5a';
      ctx.fillRect(-L / 2 + 1, sy * T * 0.26 - T * 0.06, 2.5, T * 0.12);
      ctx.fillStyle = '#fff6c8';
    });
    // riflesso
    ctx.fillStyle = 'rgba(255,255,255,.2)';
    rr(-L * 0.45, -T * 0.38, L * 0.9, T * 0.12, 6); ctx.fill();
    // simbolo (mai solo colore)
    if (labels && !ghost) {
      ctx.fillStyle = i === 0 ? '#fff' : 'rgba(255,255,255,.92)';
      ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 3;
      ctx.font = '900 ' + Math.round(T * 0.34) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      var sx2 = car.len === 3 ? -L * 0.18 : -L * 0.08;
      ctx.strokeText(car.sym, sx2, 1);
      ctx.fillText(car.sym, sx2, 1);
    }
    ctx.restore();
  }
  function backdrop() {
    var light = isLight();
    // sunny city lot: warm pavement, grass verges, planters and trees
    // around the asphalt; dusk version keeps the same shapes darker.
    ctx.fillStyle = light ? '#e8dcc0' : '#2c2f36';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = light ? '#dccdaa' : '#26292f';
    var r = rng(777);
    for (var i = 0; i < 260; i++) ctx.fillRect(r() * W, r() * H, 3, 2);
    // pavement joints
    ctx.strokeStyle = light ? 'rgba(120,100,60,.18)' : 'rgba(255,255,255,.05)';
    ctx.lineWidth = 2;
    for (var gx2 = 90; gx2 < W; gx2 += 180) { ctx.beginPath(); ctx.moveTo(gx2, 0); ctx.lineTo(gx2, H); ctx.stroke(); }
    for (var gy2 = 90; gy2 < H; gy2 += 180) { ctx.beginPath(); ctx.moveTo(0, gy2); ctx.lineTo(W, gy2); ctx.stroke(); }
    // grass verges top/bottom edges
    ctx.fillStyle = light ? '#7fae56' : '#33502e';
    ctx.fillRect(0, 0, W, 10); ctx.fillRect(0, H - 10, W, 10);
    // trees in planters, kept clear of the board
    var spots = [[56, 158], [56, H - 158], [W - 56, 158], [W - 56, H - 158]];
    spots.forEach(function (sp, k) {
      if (sp[0] > geo.x - 70 && sp[0] < geo.x + geo.size + 130 &&
          sp[1] > geo.y - 70 && sp[1] < geo.y + geo.size + 70) return;
      ctx.fillStyle = light ? '#b8a67e' : '#4a4234';
      rr(sp[0] - 34, sp[1] - 34, 68, 68, 9); ctx.fill();
      ctx.fillStyle = light ? '#8a6b42' : '#5a4630';
      ctx.fillRect(sp[0] - 4, sp[1] + 8, 8, 20);
      ctx.fillStyle = light ? '#5d8a3c' : '#2e4d28';
      [[0, -14, 21], [-15, 2, 16], [15, 2, 16], [0, 8, 17]].forEach(function (c) {
        ctx.beginPath(); ctx.arc(sp[0] + c[0], sp[1] + c[1], c[2], 0, Math.PI * 2); ctx.fill();
      });
      ctx.fillStyle = light ? 'rgba(255,255,255,.18)' : 'rgba(255,255,255,.06)';
      ctx.beginPath(); ctx.arc(sp[0] - 7, sp[1] - 20, 10, 0, Math.PI * 2); ctx.fill();
    });
  }
  function draw() {
    layout();
    backdrop();
    var light = isLight();
    var x0 = geo.x, y0 = geo.y, size = geo.size, c = geo.c;
    // marciapiede
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 8;
    ctx.fillStyle = light ? '#cbbd9c' : '#6f675a';
    rr(x0 - 14, y0 - 14, size + 28, size + 28, 16); ctx.fill();
    ctx.restore();
    var r = rng(52);
    ctx.fillStyle = 'rgba(60,55,45,.18)';
    for (var i = 0; i < 160; i++) {
      ctx.fillRect(x0 - 12 + r() * (size + 24), y0 - 12 + r() * (size + 24), 2, 2);
    }
    // asfalto
    ctx.fillStyle = light ? '#596069' : '#3e434c';
    ctx.fillRect(x0, y0, size, size);
    r = rng(53);
    ctx.fillStyle = 'rgba(255,255,255,.06)';
    for (i = 0; i < 420; i++) ctx.fillRect(x0 + r() * size, y0 + r() * size, 2, 2);
    ctx.fillStyle = 'rgba(0,0,0,.16)';
    for (i = 0; i < 200; i++) ctx.fillRect(x0 + r() * size, y0 + r() * size, 2, 2);
    // corsia dell'auto rossa + uscita
    var ey = y0 + 2 * c;
    ctx.fillStyle = 'rgba(255,77,77,.16)';
    ctx.fillRect(x0, ey, size, c);
    ctx.fillStyle = light ? '#596069' : '#3e434c';
    ctx.fillRect(x0 + size, ey, 52, c);
    ctx.fillStyle = 'rgba(255,77,77,.16)';
    ctx.fillRect(x0 + size, ey, 52, c);
    for (var k = 0; k < 6; k++) {
      ctx.fillStyle = k % 2 ? '#f2c43a' : '#1d1f24';
      ctx.fillRect(x0 + size + 2, ey + k * c / 6, 6, c / 6);
    }
    ctx.strokeStyle = '#f2c43a'; ctx.lineWidth = Math.max(3, c * 0.09);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    [0, 1].forEach(function (j) {
      var ax = x0 + size + 18 + j * 16;
      ctx.beginPath();
      ctx.moveTo(ax, ey + c * 0.3);
      ctx.lineTo(ax + c * 0.22, ey + c * 0.5);
      ctx.lineTo(ax, ey + c * 0.7);
      ctx.stroke();
    });
    ctx.fillStyle = '#f2c43a';
    ctx.font = '900 ' + Math.max(10, Math.round(c * 0.24)) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('EXIT', x0 + size + 28, ey - c * 0.28);
    // strisce posti
    ctx.strokeStyle = 'rgba(240,235,220,.4)'; ctx.lineWidth = 2;
    ctx.setLineDash([c * 0.3, c * 0.2]);
    for (k = 1; k < N; k++) {
      ctx.beginPath(); ctx.moveTo(x0 + k * c, y0 + 6); ctx.lineTo(x0 + k * c, y0 + size - 6); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x0 + 6, y0 + k * c); ctx.lineTo(x0 + size - 6, y0 + k * c); ctx.stroke();
    }
    ctx.setLineDash([]);
    // fantasma hint
    if (hintInfo && !done && state !== 'menu') {
      var hc = cars[hintInfo.i];
      var hx = hc.h ? hintInfo.to : hc.x, hy = hc.h ? hc.y : hintInfo.to;
      vehicle(x0 + hx * c, y0 + hy * c, hc.h ? hc.len * c : c, hc.h ? c : hc.len * c,
              hc, hintInfo.i, true);
      ctx.strokeStyle = '#f2c43a'; ctx.lineWidth = 2.5; ctx.setLineDash([6, 5]);
      rr(x0 + hx * c + 3, y0 + hy * c + 3,
         (hc.h ? hc.len * c : c) - 6, (hc.h ? c : hc.len * c) - 6, 10);
      ctx.stroke(); ctx.setLineDash([]);
    }
    // veicoli
    cars.forEach(function (car, i) {
      var ex = i === 0 && done ? exitT * c * 4.5 : 0;
      var shx = shakeT > 0 && shakeI === i && !reduced
        ? Math.sin(shakeT * 60) * 3 * shakeT : 0;
      vehicle(x0 + car.dx * c + ex + shx, y0 + car.dy * c,
              car.h ? car.len * c : c, car.h ? c : car.len * c, car, i, false);
    });
    // selezione / hint: contorno
    var mark = hintInfo && !done ? hintInfo.i
      : (state === 'playing' && !done ? selected : -1);
    if (mark >= 0 && cars[mark]) {
      var mc = cars[mark];
      ctx.strokeStyle = hintInfo && mark === hintInfo.i ? '#f2c43a' : 'rgba(255,255,255,.85)';
      ctx.lineWidth = 2.5; ctx.setLineDash([7, 5]);
      rr(x0 + mc.dx * c + 2, y0 + mc.dy * c + 2,
         (mc.h ? mc.len * c : c) - 4, (mc.h ? c : mc.len * c) - 4, 12);
      ctx.stroke(); ctx.setLineDash([]);
    }
  }

  // ── input ──
  function pos(e) {
    var r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function carAt(p) {
    var gx = (p.x - geo.x) / geo.c, gy = (p.y - geo.y) / geo.c;
    for (var i = cars.length - 1; i >= 0; i--) {
      var c = cars[i];
      if (gx >= c.x && gx < c.x + (c.h ? c.len : 1) &&
          gy >= c.y && gy < c.y + (c.h ? 1 : c.len)) return i;
    }
    return -1;
  }
  canvas.addEventListener('pointerdown', function (e) {
    if (state !== 'playing' || done || drag) return;
    audio();
    var p = pos(e), i = carAt(p);
    if (i < 0) return;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ok */ }
    selected = i;
    var c = cars[i];
    drag = { i: i, id: e.pointerId,
             start: c.h ? (p.x - geo.x) / geo.c : (p.y - geo.y) / geo.c,
             startP: p, orig: c.h ? c.x : c.y,
             range: rangeOf(i, positions()), moved: false, warned: false };
    sfx.grab();
  });
  canvas.addEventListener('pointermove', function (e) {
    if (state !== 'playing' || !drag || e.pointerId !== drag.id) return;
    var p = pos(e), c = cars[drag.i];
    var v = c.h ? (p.x - geo.x) / geo.c : (p.y - geo.y) / geo.c;
    var target = clamp(drag.orig + v - drag.start, drag.range[0], drag.range[1]);
    if (c.h) c.dx = target; else c.dy = target;
    if (Math.abs(target - drag.orig) > 0.05) drag.moved = true;
    // trascina di traverso: spiega una volta
    var along = c.h ? Math.abs(p.x - drag.startP.x) : Math.abs(p.y - drag.startP.y);
    var across = c.h ? Math.abs(p.y - drag.startP.y) : Math.abs(p.x - drag.startP.x);
    if (!drag.warned && across > 34 && across > along * 1.6) {
      drag.warned = true;
      showMsg(c.h ? 'Vehicles only slide ← → along their length'
                  : 'Vehicles only slide ↑ ↓ along their length', 'bad');
      sfx.bad();
    }
    if (!drag.warned && drag.range[0] === drag.range[1] && along > 30) {
      drag.warned = true;
      shakeT = 0.35; shakeI = drag.i;
      showMsg('Blocked — no room to slide ' + vehicleName(drag.i), 'bad');
      sfx.bump();
    }
  });
  function endDrag(e, cancelled) {
    if (!drag || e.pointerId !== drag.id) return;
    var c = cars[drag.i];
    var to = Math.round(c.h ? c.dx : c.dy);
    var orig = drag.orig, i = drag.i;
    drag = null;
    if (cancelled || to === orig) {
      if (c.h) c.dx = c.x; else c.dy = c.y;
      return;
    }
    applyMove(i, to);
  }
  canvas.addEventListener('pointerup', function (e) { endDrag(e, false); });
  canvas.addEventListener('pointercancel', function (e) { endDrag(e, true); });

  function slideSelected(dir, all) {
    var i = selected, c = cars[i];
    if (!c) return;
    var axis = c.h ? (dir === 'left' || dir === 'right')
                   : (dir === 'up' || dir === 'down');
    if (!axis) {
      showMsg(c.h ? vehicleName(i) + ' only slides ← →'
                  : vehicleName(i) + ' only slides ↑ ↓', 'bad');
      sfx.bad(); return;
    }
    var posNow = positions(), r = rangeOf(i, posNow);
    var step = (dir === 'right' || dir === 'down') ? 1 : -1;
    var to = all ? (step > 0 ? r[1] : r[0]) : posNow[i] + step;
    to = clamp(to, r[0], r[1]);
    if (to === posNow[i]) {
      shakeT = 0.35; shakeI = i;
      showMsg('Blocked — no room to slide ' + vehicleName(i), 'bad');
      sfx.bump(); return;
    }
    applyMove(i, to);
  }

  document.addEventListener('keydown', function (e) {
    var code = e.code;
    if (code === 'KeyM') { toggleSound(); return; }
    if (state === 'paused') {
      if (code === 'Escape' && fsElement()) return; // Esc leaves fullscreen, no resume/pause toggle
      if (code === 'Escape' || code === 'KeyP') { e.preventDefault(); resume(); }
      return;
    }
    if (state !== 'playing') return;
    if (code === 'Escape' && fsElement()) return;
    if (code === 'Escape' || code === 'KeyP') { e.preventDefault(); pause(); return; }
    if (done) return;
    if (code === 'Tab') {
      e.preventDefault(); audio();
      selected = (selected + (e.shiftKey ? cars.length - 1 : 1)) % cars.length;
      sfx.click();
      announce('Selected ' + vehicleName(selected) + '.');
    } else if (code.indexOf('Arrow') === 0) {
      e.preventDefault(); audio();
      slideSelected(code.slice(5).toLowerCase(), e.shiftKey);
    } else if (code === 'KeyH') hint();
    else if (code === 'KeyZ' || code === 'Backspace') { e.preventDefault(); undo(); }
    else if (code === 'KeyR') restart();
    else if (code === 'KeyL') {
      labels = !labels; store.set('labels', labels); sfx.click();
      showMsg(labels ? 'Vehicle symbols on' : 'Vehicle symbols off', '');
    } else if (!endless && (code === 'BracketLeft' || code === 'BracketRight')) {
      var ni = idx + (code === 'BracketRight' ? 1 : -1);
      if (ni >= 0 && ni < LEVELS.length && ni <= store.get('max', 0)) begin(ni, null);
      else showMsg(ni > store.get('max', 0) ? '🔒 Level locked — clear this one first'
                                            : 'No level that way', 'bad');
    }
  });

  function toggleSound() {
    muted = !muted;
    store.set('muted', muted);
    var b = $('btn-sound');
    b.setAttribute('aria-pressed', muted ? 'false' : 'true');
    b.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
    if (!muted) sfx.click();
  }

  // ── pulsanti ──
  [0, 1, 2].forEach(function (bi) {
    $('btn-band-' + bi).addEventListener('click', function () {
      var t = bandTarget(bi);
      if (t >= 0) { audio(); begin(t, null); }
    });
  });
  $('btn-endless').addEventListener('click', function () {
    audio();
    var es = readEndlessSave();
    if (es) beginEndless(es.jam, es.seed, es);
    else { score = 0; beginEndless(1, (Date.now() % 2147483647) | 0, null); }
  });
  $('btn-endless-new').addEventListener('click', function () {
    audio();
    store.del('endlessSave');
    score = 0;
    beginEndless(1, (Date.now() % 2147483647) | 0, null);
  });
  $('btn-continue').addEventListener('click', function () {
    var s = readSave();
    if (s) { audio(); begin(s.idx, s); }
  });
  $('btn-levels').addEventListener('click', function () {
    pickerBand = bandOf(idx); renderPicker();
    pickerEl.classList.remove('hidden');
    $('picker-close').focus();
  });
  $('picker-close').addEventListener('click', function () {
    pickerEl.classList.add('hidden');
    $('btn-levels').focus();
  });
  $('btn-pause').addEventListener('click', pause);
  $('btn-sound').addEventListener('click', toggleSound);
  $('btn-undo').addEventListener('click', undo);
  $('btn-hint').addEventListener('click', hint);
  $('btn-reset').addEventListener('click', restart);
  $('ov-primary').addEventListener('click', function () {
    if (state === 'paused') resume();
    else if (state === 'won' && endless)
      beginEndless(jamNo + 1, (jamSeed * 1103515245 + 12345) | 0, null);
    else if (state === 'won') begin(idx >= LEVELS.length - 1 ? idx : idx + 1, null);
  });
  $('ov-secondary').addEventListener('click', function () {
    if (endless && state === 'won') toMenu();
    else if (endless) restart();
    else begin(idx, null);
  });
  $('ov-menu').addEventListener('click', toMenu);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && state === 'playing' && !done) pause();
    else if (document.hidden) autosave();
  });
  window.addEventListener('pagehide', autosave);

  var btnFs = $('btn-fullscreen');
  /* Fullscreen: red button in-game, also in the menu. Hidden when the
     browser has no element fullscreen (iPhone Safari) or refuses. */
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function (e) {
    e.currentTarget.blur();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });
  btnFs.addEventListener('pointerdown', function (e) { e.stopPropagation(); });

  // ── loop / resize ──
  function resize() {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  var lastT = performance.now();
  function frame(now) {
    var dt = Math.min(0.1, (now - lastT) / 1000);
    lastT = now;
    if (msgTimer > 0) {
      msgTimer -= dt;
      if (msgTimer <= 0) msgEl.classList.add('hidden');
      else msgEl.classList.remove('hidden');
    }
    shakeT = Math.max(0, shakeT - dt);
    // scivolamento morbido verso la casella (non per l'auto trascinata)
    cars.forEach(function (c, i) {
      if (drag && drag.i === i) return;
      var k = reduced ? 1 : Math.min(1, dt * 16);
      c.dx += (c.x - c.dx) * k;
      c.dy += (c.y - c.dy) * k;
      if (Math.abs(c.x - c.dx) < 0.001) c.dx = c.x;
      if (Math.abs(c.y - c.dy) < 0.001) c.dy = c.y;
    });
    if (done && state === 'playing') {
      exitT += dt * (reduced ? 3 : 1.4);
      if (exitT > 0.75 && !shown) finish();
    }
    draw();
    requestAnimationFrame(frame);
  }

  // anteprima dietro la schermata iniziale + hook per scatti/prove
  load(idx);
  refreshStart();
  if (muted) {
    $('btn-sound').setAttribute('aria-pressed', 'false');
    $('btn-sound').setAttribute('aria-label', 'Sound off');
  }
  requestAnimationFrame(frame);

  window.__pjam = {
    state: function () {
      return { state: state, idx: idx, moves: moves, hints: hints, done: done,
               pos: positions(), selected: selected,
               hint: hintInfo ? { i: hintInfo.i, to: hintInfo.to } : null,
               par: curPar(), cars: cars.length,
               endless: endless, jam: jamNo, score: score };
    },
    geo: function () { return { x: geo.x, y: geo.y, size: geo.size, c: geo.c }; },
    genJam: function (jam, seed) {
      var g = genJam(seed, jam);
      return { par: g.par, cars: g.cars.length };
    },
    path: function () {
      var sol = solveFrom(positions(), 700000);
      return sol ? sol.path : null;
    },
    car: function (i) {
      var c = cars[i];
      return { x: c.x, y: c.y, len: c.len, h: c.h };
    },
    arrange: function (n) {
      var lv = [5, 29, 49][n - 1];
      load(lv);
      // applica un prefisso della soluzione ottimale (stato vero)
      var sol = solveFrom(positions(), 700000);
      var steps = sol ? sol.path : [];
      var take = n === 3 ? Math.max(0, steps.length - 1)
        : Math.floor(steps.length * (n === 1 ? 0.45 : 0.65));
      var pos2 = positions();
      for (var k = 0; k < take; k++) pos2[steps[k].i] = steps[k].v;
      setPositions(pos2);
      moves = take;
      state = 'playing';
      if (n === 3) hint();
      state = 'shot';
      startEl.classList.add('hidden');
      pickerEl.classList.add('hidden');
      overlayEl.classList.add('hidden');
      showGameUi(true);
      updateHud();
      msgEl.classList.add('hidden'); msgTimer = 0;
    }
  };
})();
