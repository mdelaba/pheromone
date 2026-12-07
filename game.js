(function () {
"use strict";
const { Sim, W, H, DIRS, SENS, ACTS, CASTES, UPS, PERKS } = window.PH;
const CELL = 26, CW = W * CELL, CH = H * CELL;
const INK = "#2b2118", CASTE_COL = { forager: "#b5532b", digger: "#6b7a2f", guard: "#2f4a7a" };
const $ = s => document.querySelector(s);
const cv = $("#cv"), ctx = cv.getContext("2d");
cv.width = CW; cv.height = CH;
const SAVE = "pheromone-save-v1";

const sim = new Sim();
try { const s = localStorage.getItem(SAVE); if (s) sim.load(s); } catch (e) {}

// ---------- helpers ----------
function hsh(x, y, k) { let h = Math.imul(x * 374761393 + y * 668265263 + k * 2147483647, 1274126177); h ^= h >>> 13; h = Math.imul(h, 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  if (props) for (const k in props) { if (k === "class") e.className = props[k]; else if (k.startsWith("on")) e[k] = props[k]; else if (k === "html") e.innerHTML = props[k]; else e.setAttribute(k, props[k]); }
  for (const c of kids) if (c != null) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}
function fmt(n) { n = Math.floor(n); return n >= 10000 ? (n / 1000).toFixed(1) + "k" : String(n); }
let toastT = 0;
function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 2200); }

// ---------- sound ----------
let ac = null, soundOn = true, lastSnd = 0;
function beep(f, d, type, v) {
  if (!soundOn) return;
  const now = performance.now(); if (now - lastSnd < 40) return; lastSnd = now;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type || "sine"; o.frequency.value = f; g.gain.value = Math.min(0.4, (v || 0.04) * 4);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + d);
    o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + d);
  } catch (e) {}
}


// ---------- music (generated, soft plucks over a slow pad) ----------
let musicOn = true, mus = null;
const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
const SCALE = [0, 3, 5, 7, 10, 12, 15, 17];
function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
function startMusic() {
  if (mus) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const out = ac.createGain(); out.gain.value = musicOn ? 1 : 0;
    const dly = ac.createDelay(); dly.delayTime.value = 0.42;
    const fb = ac.createGain(); fb.gain.value = 0.38;
    const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1800;
    dly.connect(fb); fb.connect(lp); lp.connect(dly);
    out.connect(ac.destination); dly.connect(out);
    mus = { out, dly, chord: 0, nextChord: 0, nextNote: 0, last: 3 };
    mus.timer = setInterval(tickMusic, 200);
  } catch (e) {}
}
function tone(f, t, dur, type, vol, send) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.value = f;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + (type === "sine" && dur > 3 ? 1.5 : 0.02));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(mus.out); if (send) g.connect(mus.dly);
  o.start(t); o.stop(t + dur + 0.05);
}
function tickMusic() {
  if (!mus || !musicOn || ac.state !== "running") return;
  const now = ac.currentTime;
  if (now + 0.5 >= mus.nextChord) {
    const t = Math.max(now, mus.nextChord);
    mus.chord = (mus.chord + 1) % CHORDS.length;
    for (const m of CHORDS[mus.chord]) { tone(mtof(m - 12), t, 9, "sine", 0.035, false); tone(mtof(m), t, 9, "sine", 0.015, false); }
    mus.nextChord = t + 8;
  }
  while (mus.nextNote < now + 0.6) {
    const t = Math.max(now, mus.nextNote);
    if (Math.random() < 0.7) {
      mus.last = Math.max(0, Math.min(SCALE.length - 1, mus.last + ((Math.random() * 5) | 0) - 2));
      tone(mtof(57 + SCALE[mus.last]), t, 1.6, "triangle", 0.05, true);
    }
    mus.nextNote = t + 0.45 + Math.random() * 0.5;
  }
}
const startOnGesture = () => { startMusic(); if (ac && ac.state === "suspended") ac.resume(); };
window.addEventListener("mousedown", startOnGesture);
window.addEventListener("keydown", startOnGesture);

// ---------- terrain layer (hand-inked paper) ----------
const terr = document.createElement("canvas"); terr.width = CW; terr.height = CH;
const tctx = terr.getContext("2d");
let terrDirty = true;
function blob(c, cx, cy, r, seed, n) {
  c.beginPath();
  for (let k = 0; k <= n; k++) {
    const a = (k % n) / n * Math.PI * 2, rr = r * (0.82 + 0.3 * hsh(seed, k % n, 7));
    const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
    k ? c.lineTo(x, y) : c.moveTo(x, y);
  }
  c.closePath();
}
function drawTerrain() {
  const c = tctx;
  c.fillStyle = "#eadfbf"; c.fillRect(0, 0, CW, CH);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = hsh(x, y, 1);
    c.fillStyle = `rgba(120,95,55,${0.03 + v * 0.07})`;
    c.fillRect(x * CELL, y * CELL, CELL, CELL);
    for (let k = 0; k < 3; k++) {
      c.fillStyle = `rgba(80,60,30,${0.15 + hsh(x, y, 10 + k) * 0.2})`;
      c.fillRect(x * CELL + hsh(x, y, 20 + k) * CELL, y * CELL + hsh(x, y, 30 + k) * CELL, 1.5, 1.5);
    }
  }
  // rocks
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!sim.tiles[i]) continue;
    const prog = sim.rockhp[i] / 6, cx = x * CELL + CELL / 2, cy = y * CELL + CELL / 2, r = CELL * (0.52 + 0.12 * prog);
    blob(c, cx, cy, r, i, 9);
    c.fillStyle = prog < 1 ? "#d9cdb0" : "#cbbfa2"; c.fill();
    c.lineWidth = 1.8; c.strokeStyle = INK; c.stroke();
    c.lineWidth = 1; c.strokeStyle = "rgba(43,33,24,.45)";
    for (let k = 0; k < 3; k++) {
      const ox = (hsh(x, y, 40 + k) - 0.5) * CELL * 0.5, oy = (hsh(x, y, 50 + k) - 0.5) * CELL * 0.5;
      c.beginPath(); c.moveTo(cx + ox - 5, cy + oy + 4); c.lineTo(cx + ox + 4, cy + oy - 5); c.stroke();
    }
    if (prog < 0.99) { c.strokeStyle = INK; c.lineWidth = 1.4; c.beginPath(); c.moveTo(cx - 6, cy - 3); c.lineTo(cx, cy + 1); c.lineTo(cx + 3, cy - 6); c.moveTo(cx, cy + 1); c.lineTo(cx + 5, cy + 7); c.stroke(); }
  }
  // frame
  c.lineWidth = 6; c.strokeStyle = "rgba(90,60,30,.35)"; c.strokeRect(0, 0, CW, CH);
  terrDirty = false;
}

// ---------- entity drawing ----------
const fx = []; // floating text / specks
function addFx(x, y, txt, col) { fx.push({ x: x * CELL + CELL / 2, y: y * CELL + CELL / 2, txt, col: col || INK, t: 0 }); }
const specks = [];
function addSpecks(x, y, n, col) { for (let k = 0; k < n; k++) specks.push({ x: x * CELL + CELL / 2, y: y * CELL + CELL / 2, vx: (Math.random() - 0.5) * 3, vy: (Math.random() - 0.5) * 3, t: 0, col }); }

function drawNest(c, time) {
  const cx = sim.nx * CELL + CELL / 2, cy = sim.ny * CELL + CELL / 2;
  c.fillStyle = "rgba(120,80,40,.25)"; blob(c, cx, cy + 2, CELL * 1.5, 77, 11); c.fill();
  for (let k = 0; k < 3; k++) { c.strokeStyle = `rgba(43,33,24,${0.5 - k * 0.12})`; c.lineWidth = 1.5; blob(c, cx, cy, CELL * (1.45 - k * 0.3), 90 + k, 12); c.stroke(); }
  c.fillStyle = "#3a2a1c"; blob(c, cx, cy, CELL * 0.62, 5, 9); c.fill();
  c.strokeStyle = INK; c.lineWidth = 2; c.stroke();
}
function drawPile(c, x, y, amt) {
  const cx = x * CELL + CELL / 2, cy = y * CELL + CELL / 2, n = Math.min(8, 2 + Math.floor(amt / 7));
  for (let k = 0; k < n; k++) {
    const ox = (hsh(x, y, 60 + k) - 0.5) * CELL * 0.8, oy = (hsh(x, y, 70 + k) - 0.5) * CELL * 0.7, r = 4.2 + hsh(x, y, 80 + k) * 1.6;
    c.beginPath(); c.arc(cx + ox, cy + oy, r, 0, 7); c.fillStyle = "#c2453a"; c.fill();
    c.lineWidth = 1.5; c.strokeStyle = INK; c.stroke();
    c.beginPath(); c.arc(cx + ox - r * 0.3, cy + oy - r * 0.3, r * 0.25, 0, 7); c.fillStyle = "rgba(255,240,220,.8)"; c.fill();
  }
  c.strokeStyle = "#4d6a2a"; c.lineWidth = 2; c.beginPath(); c.moveTo(cx - 3, cy - 9); c.quadraticCurveTo(cx + 4, cy - 14, cx + 9, cy - 8); c.stroke();
}
function drawAnt(c, x, y, ang, a, time) {
  const s = a.c === "guard" ? 1.2 : a.c === "digger" ? 1.08 : 1;
  c.save(); c.translate(x, y); c.rotate(ang);
  c.scale(s, s);
  const w = Math.sin(time * 14 + a.id) * 0.5;
  c.strokeStyle = INK; c.lineWidth = 1.3;
  for (let k = -1; k <= 1; k++) {
    const ph = (k + 1) * 2 + a.id;
    const sw = Math.sin(time * 14 + ph) * 2.2;
    c.beginPath(); c.moveTo(k * 3.2, 0); c.lineTo(k * 3.2 + sw, -7); c.moveTo(k * 3.2, 0); c.lineTo(k * 3.2 - sw, 7); c.stroke();
  }
  c.fillStyle = CASTE_COL[a.c]; c.lineWidth = 1.6;
  c.beginPath(); c.ellipse(-6.5, 0, 5.4, 4, 0, 0, 7); c.fill(); c.stroke();
  c.beginPath(); c.ellipse(0, 0, 3.4, 2.8, 0, 0, 7); c.fill(); c.stroke();
  c.beginPath(); c.ellipse(5.6, 0, 3.3, 3, 0, 0, 7); c.fillStyle = "#3a2a1c"; c.fill(); c.stroke();
  c.beginPath(); c.moveTo(7.5, -1.5); c.lineTo(11 + w, -4); c.moveTo(7.5, 1.5); c.lineTo(11 - w, 4); c.stroke();
  if (a.c === "guard") { c.beginPath(); c.moveTo(8.5, -2); c.lineTo(11.5, -1); c.moveTo(8.5, 2); c.lineTo(11.5, 1); c.lineWidth = 2; c.stroke(); }
  if (a.carry > 0) { c.beginPath(); c.arc(10, 0, 4.2, 0, 7); c.fillStyle = "#c2453a"; c.fill(); c.lineWidth = 1.4; c.stroke(); }
  c.restore();
  if (a.hp < a.mhp) {
    c.fillStyle = "rgba(43,33,24,.6)"; c.fillRect(x - 8, y - 14, 16, 3);
    c.fillStyle = "#b5532b"; c.fillRect(x - 8, y - 14, 16 * a.hp / a.mhp, 3);
  }
}
function drawBeetle(c, e, time) {
  const cx = e.x * CELL + CELL / 2, cy = e.y * CELL + CELL / 2;
  c.save(); c.translate(cx, cy);
  c.strokeStyle = INK; c.lineWidth = 1.6;
  for (let k = -1; k <= 1; k++) { const sw = Math.sin(time * 9 + k + e.id) * 2; c.beginPath(); c.moveTo(k * 4, 0); c.lineTo(k * 4 + sw, -11); c.moveTo(k * 4, 0); c.lineTo(k * 4 - sw, 11); c.stroke(); }
  c.fillStyle = e.hit > 0 ? "#d9a199" : "#2d4a36";
  c.beginPath(); c.ellipse(0, 0, 13, 10, 0, 0, 7); c.fill(); c.lineWidth = 2; c.stroke();
  c.beginPath(); c.moveTo(0, -10); c.lineTo(0, 10); c.lineWidth = 1.3; c.stroke();
  c.fillStyle = "rgba(255,255,255,.25)"; c.beginPath(); c.ellipse(-4, -4, 4, 2, -0.5, 0, 7); c.fill();
  c.fillStyle = "#1c1410"; c.beginPath(); c.arc(0, -12, 4.5, 0, 7); c.fill(); c.stroke();
  c.beginPath(); c.moveTo(-3, -15); c.lineTo(-6, -20); c.moveTo(3, -15); c.lineTo(6, -20); c.stroke();
  c.restore();
  c.fillStyle = "rgba(43,33,24,.6)"; c.fillRect(cx - 12, cy + 14, 24, 3);
  c.fillStyle = "#6b7a2f"; c.fillRect(cx - 12, cy + 14, 24 * Math.max(0, e.hp) / e.mhp, 3);
}

let selId = 0;
function draw(time) {
  if (terrDirty) drawTerrain();
  const c = ctx;
  c.drawImage(terr, 0, 0);
  // pheromone washes
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = sim.pher[y * W + x];
    if (p < 0.03) continue;
    const cx = x * CELL + CELL / 2, cy = y * CELL + CELL / 2;
    c.fillStyle = `rgba(47,143,134,${Math.min(0.5, p * 0.5)})`;
    blob(c, cx, cy, CELL * (0.28 + p * 0.28), y * W + x + 3, 8); c.fill();
  }
  for (let i = 0; i < sim.food.length; i++) if (sim.food[i] > 0) drawPile(c, i % W, (i / W) | 0, sim.food[i]);
  drawNest(c, time);
  const f = sim.frac;
  const sel = sim.ants.find(a => a.id === selId);
  for (const a of sim.ants) {
    const sx = (a.px + (a.x - a.px) * f), sy = (a.py + (a.y - a.py) * f);
    const x = sx * CELL + CELL / 2, y = sy * CELL + CELL / 2;
    drawAnt(c, x, y, (a.d - 1) * Math.PI / 2, a, time);
    if (a === sel) {
      c.save(); c.setLineDash([4, 3]); c.lineWidth = 1.8; c.strokeStyle = INK; c.beginPath(); c.arc(x, y, 15, 0, 7); c.stroke(); c.restore();
    }
  }
  for (const e of sim.enemies) { drawBeetle(c, e, time); if (e.hit > 0) e.hit -= 0.08; }
  // fx
  for (let k = fx.length - 1; k >= 0; k--) {
    const p = fx[k]; p.t += 0.016;
    c.globalAlpha = Math.max(0, 1 - p.t / 1.1); c.fillStyle = p.col; c.font = "italic 15px Georgia"; c.textAlign = "center";
    c.fillText(p.txt, p.x, p.y - 10 - p.t * 28); c.globalAlpha = 1;
    if (p.t > 1.1) fx.splice(k, 1);
  }
  for (let k = specks.length - 1; k >= 0; k--) {
    const p = specks[k]; p.t += 0.016; p.x += p.vx; p.y += p.vy; p.vx *= 0.92; p.vy *= 0.92;
    c.globalAlpha = Math.max(0, 1 - p.t / 0.6); c.fillStyle = p.col; c.beginPath(); c.arc(p.x, p.y, 2, 0, 7); c.fill(); c.globalAlpha = 1;
    if (p.t > 0.6) specks.splice(k, 1);
  }
  // raid warning
  const left = sim.nextWave - sim.t;
  if (left < 10 && left > 0) {
    c.fillStyle = "rgba(181,83,43,.9)"; c.font = "italic 16px Georgia"; c.textAlign = "center";
    c.fillText("beetles arrive in " + Math.ceil(left) + "s", CW / 2, 22);
  }
}

// ---------- events ----------
function handleEvents() {
  for (const e of sim.ev) {
    switch (e.t) {
      case "drop": addFx(e.x, e.y, "+" + (Math.round(e.v * 10) / 10), "#2f6a2f"); beep(520, 0.1, "sine", 0.03); break;
      case "dig": addSpecks(e.x, e.y, 2, "#7a6a50"); break;
      case "open": terrDirty = true; beep(180, 0.12, "triangle", 0.05); break;
      case "amber": addFx(e.x, e.y, "amber!", "#c98a10"); beep(880, 0.2, "sine", 0.05); toast("Found amber in the rock"); break;
      case "reveal": addFx(e.x, e.y, "food cache!", "#b5532b"); beep(660, 0.25, "triangle", 0.05); toast("A hidden food cache"); break;
      case "pile": addFx(e.x, e.y, "new berries", "#b5532b"); break;
      case "hit": addSpecks(e.x, e.y, 4, "#2d4a36"); beep(260, 0.08, "square", 0.025); break;
      case "bite": addSpecks(e.x, e.y, 4, "#b5532b"); break;
      case "die": addFx(e.x, e.y, "x", "#b5532b"); beep(130, 0.25, "sawtooth", 0.04); break;
      case "kill": addFx(e.x, e.y, "+1 amber", "#c98a10"); beep(700, 0.15, "triangle", 0.05); break;
      case "steal": addFx(e.x, e.y, "-" + Math.round(e.v) + " stolen", "#b5532b"); beep(110, 0.35, "sawtooth", 0.05); break;
      case "wave": toast(e.n + " beetle" + (e.n > 1 ? "s" : "") + " crawl in from the edge"); beep(95, 0.5, "sawtooth", 0.05); break;
    }
  }
  sim.ev.length = 0;
}

// ---------- UI ----------
let tab = "rules", caste = "forager", ups = [];
const body = $("#body");

function bind(fn) { ups.push(fn); fn(); }
function btn(label, fn, enabledFn, textFn) {
  const b = el("button", { onclick: () => { fn(); renderTab(); } }, label);
  bind(() => { b.disabled = enabledFn ? !enabledFn() : false; if (textFn) b.innerHTML = textFn(); });
  return b;
}

function optionsFor(kind, current, lane) {
  const tbl = kind === "s" ? SENS : ACTS, unl = sim.unl[kind];
  const out = [];
  for (const k in tbl) if ((unl[k] || k === current) && (!lane || tbl[k].lane === lane)) out.push(el("option", { value: k, title: tbl[k].d }, tbl[k].n + (unl[k] ? "" : " (locked)")));
  return out;
}

function renderRules() {
  const b = body;
  b.append(el("p", { class: "note" }, "Each beat an ant does one action and one move, picked separately. Click the \"if\" button to flip it to \"if NOT\". Slots are shared between both lists."));
  const row = el("div", { class: "row" });
  for (const c in CASTES) {
    const bt = el("button", { onclick: () => { caste = c; renderTab(); } }, CASTES[c].n);
    if (c === caste) bt.className = "on";
    bind(() => { bt.disabled = !sim.unl.c[c]; });
    row.append(bt);
  }
  b.append(row);
  const rl = sim.rules[caste];
  const lim = sim.slots[caste];
  b.append(el("div", { class: "sub" }, `${CASTES[caste].n} rules (${Math.min(rl.length, lim)}/${lim} slots)`));
  if (!sim.unl.c[caste]) { b.append(el("p", { class: "note" }, "Learn this caste in the Learn tab first.")); return; }
  const ruleCard = (r, i, n) => {
    const active = i < lim;
    const ok = sim.ruleOk(r);
    const lane = ACTS[r.a].lane;
    const d = el("div", { class: "rule" + (active && ok ? "" : " dead") });
    d.append(el("span", { class: "n" }, n));
    const neg = el("button", { class: "sm" + (r.g ? " on" : ""), title: "Click to flip: if / if NOT", onclick: () => { r.g = r.g ? 0 : 1; renderTab(); } }, r.g ? "if NOT" : "if");
    const ss = el("select", { onchange: e => { r.c = e.target.value; renderTab(); } }, ...optionsFor("s", r.c)); ss.value = r.c;
    const as = el("select", { onchange: e => { r.a = e.target.value; renderTab(); } }, ...optionsFor("a", r.a, lane)); as.value = r.a;
    d.append(el("div", { class: "row", style: "margin:0;grid-column:2/4" }, neg, ss));
    d.append(el("div", { style: "display:flex;gap:2px" },
      el("button", { class: "sm", onclick: () => { sim.moveRule(caste, i, -1); renderTab(); } }, "↑"),
      el("button", { class: "sm", onclick: () => { sim.moveRule(caste, i, 1); renderTab(); } }, "↓"),
      el("button", { class: "sm", onclick: () => { sim.delRule(caste, i); renderTab(); } }, "✕")));
    d.append(el("span", { class: "n" }, ""));
    d.append(el("div", { class: "row", style: "margin:0;grid-column:2/5" }, el("span", null, "then"), as));
    const info = el("div", { class: "l" }); const hits = el("span"); info.append(hits);
    bind(() => { hits.textContent = !active ? "over your slot limit, ignored" : !ok ? "uses something you have not learned" : "fired " + fmt(r.hits || 0) + " times"; });
    d.append(info);
    return d;
  };
  const section = (lane, title, hint) => {
    b.append(el("div", { class: "sub" }, title), el("p", { class: "note" }, hint));
    let n = 0;
    rl.forEach((r, i) => { if (ACTS[r.a].lane === lane) b.append(ruleCard(r, i, ++n)); });
    if (!n) b.append(el("p", { class: "note" }, "None yet."));
    b.append(btn(lane === "do" ? "+ Add action rule" : "+ Add move rule", () => { sim.addRule(caste, lane); }, () => rl.length < lim));
  };
  section("do", "Action rules", "Pick up, drop, dig, bite. The first one that is true and works fires each beat.");
  section("move", "Move rules", "Where the ant steps. The first one that is true and works fires each beat. If none work, it wanders.");
  const add = el("div", { class: "row", style: "margin-top:12px" },
    btn("", () => sim.buySlot(caste), () => sim.canSlot(caste), () => `More brain: +1 slot (<span class="amb">${sim.slotCost(caste)}</span> amber)`));
  bind(() => { if (sim.slots[caste] >= 8) add.lastChild.textContent = "Brain is full (8 slots)"; });
  b.append(add);
}

function pips(n, max) { return "●".repeat(n) + "○".repeat(max - n); }

function renderColony() {
  const b = body;
  b.append(el("div", { class: "sub" }, "Hatch ants"));
  for (const c in CASTES) {
    if (!sim.unl.c[c]) continue;
    const n = sim.ants.filter(a => a.c === c).length;
    const card = el("div", { class: "card" });
    const h = el("h3", null, el("span", null, CASTES[c].n), el("span", { class: "pips" }, ""));
    const cnt = el("span"); h.lastChild.replaceWith(cnt);
    bind(() => { cnt.textContent = sim.ants.filter(a => a.c === c).length + " alive"; });
    card.append(h, el("p", null, CASTES[c].d + `  HP ${sim.antHp(c)}, dig ${CASTES[c].dig}, bite ${CASTES[c].atk}.`));
    card.append(btn("", () => sim.hatch(c), () => sim.canHatch(c), () => sim.ants.length >= sim.cap() ? "Colony is full" : `Hatch one (${sim.hatchCost(c)} food)`));
    b.append(card);
  }
  b.append(el("div", { class: "sub" }, "Colony upgrades"));
  for (const k in UPS) {
    const u = UPS[k];
    const card = el("div", { class: "card" });
    const pp = el("span", { class: "pips" });
    card.append(el("h3", null, el("span", null, u.n), pp), el("p", null, u.d));
    bind(() => { pp.textContent = pips(sim.up[k], u.max); });
    card.append(btn("", () => sim.buyUp(k), () => sim.canUp(k), () => sim.up[k] >= u.max ? "Maxed" : `Buy (${fmt(sim.upCost(k))} <span class="${u.cur === "amber" ? "amb" : ""}">${u.cur}</span>)`));
    b.append(card);
  }
  const st = el("p", { class: "note" });
  bind(() => { st.textContent = `Colony ${sim.ants.length}/${sim.cap()}. Sight ${sim.vision()}. Carry ${sim.carryMax()}. Beetles beaten ${sim.kills}, ants lost ${sim.lost}, food stolen ${Math.floor(sim.stolen)}. Next raid in ${Math.max(0, Math.ceil(sim.nextWave - sim.t))}s.`; });
  b.append(st);
}

function renderLearn() {
  const b = body;
  b.append(el("p", { class: "note" }, "Amber comes from digging rock (sometimes) and from beating beetles. New words let you write smarter rules. These stay learned after you migrate."));
  b.append(el("div", { class: "sub" }, "Castes"));
  for (const c in CASTES) if (c !== "forager") learnCard("c", c, CASTES[c].n, CASTES[c].d, CASTES[c].unlock);
  b.append(el("div", { class: "sub" }, "Things to notice (if ...)"));
  for (const k in SENS) if (SENS[k].cost) learnCard("s", k, SENS[k].n, SENS[k].d, SENS[k].cost);
  b.append(el("div", { class: "sub" }, "Things to do (then ...)"));
  for (const k in ACTS) if (ACTS[k].cost) learnCard("a", k, ACTS[k].n + "  [" + ACTS[k].lane + "]", ACTS[k].d, ACTS[k].cost);
}
function learnCard(kind, id, name, desc, cost) {
  const card = el("div", { class: "card" });
  card.append(el("h3", null, el("span", null, name)), el("p", null, desc));
  card.append(btn("", () => { if (sim.learn(kind, id)) beep(740, 0.15, "triangle", 0.05); }, () => !sim.unl[kind][id] && sim.amber >= cost,
    () => sim.unl[kind][id] ? "Learned" : `Learn (<span class="amb">${cost}</span> amber)`));
  body.append(card);
}

function renderMemory() {
  const b = body;
  const info = el("p", { class: "note" });
  bind(() => { info.innerHTML = `Map ${sim.mapNo}. Food gathered here: <b>${fmt(sim.tFood)}</b> of ${fmt(sim.goal())} goal. Swarm memory: <span class="mem">${sim.memory}</span>.`; });
  const prog = el("div", { class: "prog" }, el("i"));
  bind(() => { prog.firstChild.style.width = Math.min(100, 100 * sim.tFood / sim.goal()) + "%"; });
  b.append(info, prog);
  b.append(el("p", { class: "note" }, "Migrating starts a new, harder map: more rock, bigger beetles, richer berries. You keep your rules, brain slots, learned words and memory. Food, upgrades and ants reset."));
  const mig = btn("", () => { if (confirm("Migrate to a new map? Food, ants and colony upgrades reset.")) { sim.migrate(); terrDirty = true; selId = 0; toast("A new map. Your rules came with you."); } },
    () => sim.canMigrate(), () => sim.canMigrate() ? `Migrate (+<span class="mem">${sim.memGain()}</span> memory)` : "Gather 100 food to migrate");
  b.append(mig);
  b.append(el("div", { class: "sub" }, "Memory perks"));
  for (const k in PERKS) {
    const p = PERKS[k], card = el("div", { class: "card" });
    const pp = el("span", { class: "pips" });
    card.append(el("h3", null, el("span", null, p.n), pp), el("p", null, p.d));
    bind(() => { pp.textContent = pips(sim.perks[k] || 0, p.max); });
    card.append(btn("", () => sim.buyPerk(k), () => sim.canPerk(k), () => (sim.perks[k] || 0) >= p.max ? "Maxed" : `Buy (<span class="mem">${sim.perkCost(k)}</span> memory)`));
    b.append(card);
  }
}

function renderTab() {
  const keep = body.scrollTop;
  ups = []; body.innerHTML = "";
  ({ rules: renderRules, colony: renderColony, learn: renderLearn, memory: renderMemory })[tab]();
  for (const f of ups) f();
  body.scrollTop = keep;
}
document.querySelectorAll("#tabs button").forEach(b => b.onclick = () => {
  tab = b.dataset.t; document.querySelectorAll("#tabs button").forEach(x => x.classList.toggle("on", x === b)); body.scrollTop = 0; renderTab();
});

// controls
let speed = 1, paused = false;
$("#bPause").onclick = e => { paused = !paused; e.target.textContent = paused ? "Resume" : "Pause"; e.target.classList.toggle("on", paused); };
document.querySelectorAll("[data-sp]").forEach(b => b.onclick = () => { speed = +b.dataset.sp; document.querySelectorAll("[data-sp]").forEach(x => x.classList.toggle("on", x === b)); });
function setMenu(on) {
  $("#right").classList.toggle("open", on); $("#bMenu").classList.toggle("on", on);
  try { localStorage.setItem("pheromone-menu", on ? "1" : "0"); } catch (e) {}
}
$("#bMenu").onclick = () => setMenu(!$("#right").classList.contains("open"));
window.addEventListener("keydown", e => { if (e.key === "m" && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) $("#bMenu").click(); });
(() => { let v = "1"; try { v = localStorage.getItem("pheromone-menu") || "1"; } catch (e) {} setMenu(v === "1"); })();
$("#bMusic").onclick = e => { musicOn = !musicOn; e.target.textContent = "Music: " + (musicOn ? "on" : "off"); startMusic(); if (mus) mus.out.gain.value = musicOn ? 1 : 0; };
$("#bSound").onclick = e => { soundOn = !soundOn; e.target.textContent = "Sound: " + (soundOn ? "on" : "off"); };

let wiping = false;
$("#bNew").onclick = () => {
  if (!confirm("Start a brand new game? This erases everything, including rules, learned words and memory.")) return;
  wiping = true;
  try { localStorage.removeItem(SAVE); } catch (e) {}
  location.reload();
};

// canvas select
cv.addEventListener("mousedown", e => {
  const r = cv.getBoundingClientRect(), sx = (e.clientX - r.left) / r.width * CW, sy = (e.clientY - r.top) / r.height * CH;
  let best = null, bd = CELL * 0.9;
  for (const a of sim.ants) {
    const x = (a.x + 0.5) * CELL, y = (a.y + 0.5) * CELL, d = Math.hypot(x - sx, y - sy);
    if (d < bd) { bd = d; best = a; }
  }
  selId = best ? best.id : 0;
});
function updSel() {
  const a = sim.ants.find(x => x.id === selId), s = $("#sel");
  if (!a) { s.textContent = "Click an ant to see which of its rules fired."; return; }
  const rl = sim.rules[a.c];
  const nm = i => i < 0 ? "none" : "rule " + (i + 1);
  s.textContent = `${CASTES[a.c].n} #${a.id}: hp ${a.hp}/${a.mhp}${a.carry ? ", carrying " + a.carry : ""}. Move: ${a.lm < 0 ? "wandering" : nm(a.lm)}. Action: ${nm(a.ld)}.`;
}

// stats
function updTop() {
  $("#rFood").textContent = fmt(sim.stock);
  $("#rAmber").textContent = fmt(sim.amber);
  $("#rAnts").textContent = sim.ants.length + "/" + sim.cap();
}

// loop
let last = performance.now(), uiT = 0, saveT = 0;
function frame(now) {
  const dt = Math.min(0.25, (now - last) / 1000); last = now;
  if (!paused) {
    const n = speed;
    for (let k = 0; k < n; k++) sim.update(dt);
    handleEvents();
  } else sim.ev.length = 0;
  draw(now / 1000);
  uiT += dt; saveT += dt;
  if (uiT > 0.25) { uiT = 0; updTop(); updSel(); for (const f of ups) f(); }
  if (saveT > 5 && !wiping) { saveT = 0; try { localStorage.setItem(SAVE, sim.save()); } catch (e) {} }
  requestAnimationFrame(frame);
}
function fit() {
  const st = $("#stage"), r = st.getBoundingClientRect(), ar = CW / CH;
  let w = r.width, h = w / ar; if (h > r.height) { h = r.height; w = h * ar; }
  cv.style.width = w + "px"; cv.style.height = h + "px";
}
window.addEventListener("resize", fit);
window.addEventListener("beforeunload", () => { if (wiping) return; try { localStorage.setItem(SAVE, sim.save()); } catch (e) {} });
window.__sim = sim;
fit(); renderTab();
requestAnimationFrame(frame);
})();
