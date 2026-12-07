(function (root) {
"use strict";
const W = 48, H = 26, N = W * H, ROCKHP = 6;
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

function mulberry(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// cost = amber to learn. 0 = known from the start.
const SENS = {
  always: { n: "always", cost: 0, d: "Always true. Use it for a fallback rule." },
  carry:  { n: "I carry food", cost: 0, d: "True while the ant holds food." },
  onfood: { n: "I stand on food", cost: 0, d: "True on a berry pile." },
  atnest: { n: "I am at the nest", cost: 0, d: "True within one step of the nest." },
  sees:   { n: "I see food", cost: 0, d: "Food within sight range (upgrade Eyes to see farther)." },
  rock:   { n: "rock is ahead", cost: 0, d: "The tile the ant faces is rock." },
  chance: { n: "a 1-in-4 chance", cost: 3, d: "A coin flip. Keeps ants from all doing the same thing." },
  hurt:   { n: "I am hurt", cost: 3, d: "Under half health." },
  trail:  { n: "I smell a trail", cost: 4, d: "Scent on this tile or beside it." },
  enemy:  { n: "a beetle is near", cost: 4, d: "A beetle within 4 steps." },
  far:    { n: "I am far from the nest", cost: 4, d: "More than 14 steps from the nest." },
  crowd:  { n: "it is crowded here", cost: 4, d: "3 or more ants right next to me." },
};
const ACTS = {
  wander:  { n: "wander", lane: "move", cost: 0, d: "Random walk. This is what ants do when no move rule works." },
  home:    { n: "walk to the nest", lane: "move", cost: 0, d: "Step along the shortest path home." },
  food:    { n: "walk to food I see", lane: "move", cost: 0, d: "Step toward the nearest visible food." },
  stay:    { n: "stand still", lane: "move", cost: 0, d: "Do not move this beat." },
  take:    { n: "pick up food", lane: "do", cost: 0, d: "Needs an empty ant on a berry pile." },
  drop:    { n: "drop food at nest", lane: "do", cost: 0, d: "Needs a loaded ant at the nest." },
  dig:     { n: "dig the rock ahead", lane: "do", cost: 0, d: "Chips the rock in front. Rock can hide amber and food." },
  flee:    { n: "run from beetles", lane: "move", cost: 3, d: "Step away from the nearest beetle." },
  charge:  { n: "charge a beetle", lane: "move", cost: 3, d: "Step toward a beetle within 6 steps." },
  attack:  { n: "bite a beetle beside me", lane: "do", cost: 3, d: "Needs a beetle one step away." },
  trail:   { n: "follow the trail", lane: "move", cost: 5, d: "Step onto the strongest nearby scent, never backwards." },
  lay:     { n: "lay a trail", lane: "do", cost: 5, d: "Leave scent here. Scent fades over time." },
  scatter: { n: "spread out", lane: "move", cost: 5, d: "Step away from nearby ants." },
};
const CASTES = {
  forager: { n: "Forager", hp: 3, dig: 1, atk: 1, hatch: 8, unlock: 0, d: "Cheap. Does everything, nothing well." },
  digger:  { n: "Digger", hp: 4, dig: 3, atk: 1, hatch: 25, unlock: 8, d: "Digs rock three times faster." },
  guard:   { n: "Guard", hp: 8, dig: 1, atk: 3, hatch: 30, unlock: 10, d: "Tough, and bites for 3." },
};
const UPS = {
  chamber: { n: "Chambers", cur: "food", base: 40, g: 1.8, max: 12, d: "+4 colony size." },
  basket:  { n: "Big Jaws", cur: "food", base: 60, g: 2.0, max: 5, d: "+1 food carried per trip." },
  tempo:   { n: "Quick Legs", cur: "food", base: 80, g: 2.2, max: 5, d: "Ants act faster." },
  eyes:    { n: "Keen Eyes", cur: "amber", base: 3, g: 2.0, max: 4, d: "+1 sight range." },
  scent:   { n: "Lasting Scent", cur: "amber", base: 2, g: 2.0, max: 4, d: "Trails fade slower." },
};
const PERKS = {
  scouts:   { n: "Scouts", cost: 2, g: 1.6, max: 5, d: "Start each map with +2 foragers." },
  stash:    { n: "Amber Stash", cost: 2, g: 1.7, max: 5, d: "Start each map with +3 amber." },
  eyes:     { n: "Far Sight", cost: 3, g: 2.2, max: 2, d: "+1 sight range, permanently." },
  scent:    { n: "Old Scent", cost: 3, g: 1.9, max: 3, d: "Trails fade slower, permanently." },
  hardy:    { n: "Hardy Brood", cost: 3, g: 1.9, max: 3, d: "+50% ant health." },
  appetite: { n: "Queen's Appetite", cost: 4, g: 1.9, max: 5, d: "+15% food from every delivery." },
};

class Sim {
  constructor() {
    this.memory = 0; this.perks = {}; this.mapNo = 1;
    this.unl = { s: {}, a: {}, c: { forager: true } };
    for (const k in SENS) if (!SENS[k].cost) this.unl.s[k] = 1;
    for (const k in ACTS) if (!ACTS[k].cost) this.unl.a[k] = 1;
    this.slots = { forager: 3, digger: 2, guard: 2 };
    this.rules = {
      forager: [
        { c: "onfood", g: 0, a: "take" },
        { c: "carry", g: 0, a: "home" },
        { c: "atnest", g: 0, a: "drop" },
      ],
      digger: [], guard: [],
    };
    this.nid = 1;
    this.newMap();
  }

  // ---------- derived ----------
  cap() { return 8 + 4 * this.up.chamber; }
  carryMax() { return 1 + this.up.basket; }
  vision() { return 4 + this.up.eyes + (this.perks.eyes || 0); }
  decay() { return Math.min(0.9985, 0.985 + 0.002 * (this.up.scent + 2 * (this.perks.scent || 0))); }
  beatLen() { return 0.5 - 0.07 * this.up.tempo; }
  foodMult() { return 1 + 0.15 * (this.perks.appetite || 0); }
  antHp(c) { return Math.round(CASTES[c].hp * (1 + 0.5 * (this.perks.hardy || 0))); }
  goal() { return Math.round(500 * Math.pow(1.5, this.mapNo - 1)); }
  memGain() { return Math.floor(Math.sqrt(this.tFood / 60) * (1 + 0.1 * (this.mapNo - 1))); }
  waveMult() { return 1 + 0.25 * (this.mapNo - 1); }

  // ---------- map ----------
  newMap() {
    const r = mulberry(1234 + this.mapNo * 977);
    this.tiles = new Uint8Array(N); this.rockhp = new Float32Array(N);
    this.food = new Int32Array(N); this.hid = new Int32Array(N); this.pher = new Float32Array(N);
    this.nx = W >> 1; this.ny = H >> 1;
    const blobs = Math.round((10 + this.mapNo * 3) * W / 40);
    for (let k = 0; k < blobs; k++) {
      const cx = r() * W, cy = r() * H, rad = 1.5 + r() * 3;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d < rad * (0.7 + 0.6 * r())) this.tiles[y * W + x] = 1;
      }
    }
    for (let i = 0; i < N; i++) if (r() < 0.04) this.tiles[i] = 1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
      if (Math.hypot(x - this.nx, y - this.ny) <= 3.2) this.tiles[y * W + x] = 0;
    for (let k = 0; k < 5; k++) {
      let x = this.nx, y = this.ny, d = (r() * 4) | 0;
      for (let s = 0; s < 14; s++) {
        if (r() < 0.3) d = (r() * 4) | 0;
        x = Math.max(0, Math.min(W - 1, x + DIRS[d][0])); y = Math.max(0, Math.min(H - 1, y + DIRS[d][1]));
        this.tiles[y * W + x] = 0;
      }
    }
    for (let i = 0; i < N; i++) this.rockhp[i] = this.tiles[i] ? ROCKHP : 0;
    this.calcDist();
    const pm = 1 + 0.2 * (this.mapNo - 1);
    const cand = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!this.tiles[i] && this.dist[i] >= 5 && this.dist[i] <= 13) cand.push(i);
    }
    this.shuffle(cand, r);
    const placed = [];
    for (const i of cand) {
      if (placed.length >= 10) break;
      const x = i % W, y = (i / W) | 0;
      if (placed.every(p => Math.abs(p % W - x) + Math.abs(((p / W) | 0) - y) >= 5)) {
        placed.push(i); this.food[i] = Math.round((30 + r() * 15) * pm);
      }
    }
    const rc = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, md = Math.abs(x - this.nx) + Math.abs(y - this.ny);
      if (this.tiles[i] && md >= 5 && md <= 15) rc.push(i);
    }
    this.shuffle(rc, r);
    for (let k = 0; k < 5 && k < rc.length; k++) this.hid[rc[k]] = Math.round(60 * pm);

    this.up = { chamber: 0, basket: 0, eyes: 0, scent: 0, tempo: 0 };
    this.food_ = 0;
    this.stock = 20; this.amber = 6 + 3 * (this.perks.stash || 0);
    this.tFood = 0; this.t = 0; this.acc = 0; this.beatN = 0; this.frac = 0;
    this.waves = 0; this.nextWave = 240; this.nextPile = 25; this.kills = 0; this.lost = 0; this.stolen = 0;
    this.ants = []; this.enemies = []; this.ev = [];
    for (const k in this.rules) for (const ru of this.rules[k]) ru.hits = 0;
    for (let i = 0; i < 3 + 2 * (this.perks.scouts || 0); i++) this.spawn("forager");
  }
  shuffle(a, r) { for (let i = a.length - 1; i > 0; i--) { const j = (r() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } }

  calcDist() {
    const d = this.dist = new Int16Array(N).fill(9999);
    const q = [this.ny * W + this.nx]; d[q[0]] = 0;
    for (let h = 0; h < q.length; h++) {
      const i = q[h], x = i % W, y = (i / W) | 0;
      for (const [dx, dy] of DIRS) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const j = yy * W + xx;
        if (this.tiles[j] || d[j] !== 9999) continue;
        d[j] = d[i] + 1; q.push(j);
      }
    }
  }

  pass(x, y) { return x >= 0 && y >= 0 && x < W && y < H && this.tiles[y * W + x] === 0; }
  spawn(c) {
    const a = { id: this.nid++, c, x: this.nx, y: this.ny, px: this.nx, py: this.ny, d: (Math.random() * 4) | 0, carry: 0, hp: this.antHp(c), mhp: this.antHp(c), lm: -1, ld: -1 };
    this.ants.push(a); return a;
  }

  // ---------- economy ----------
  hatchCost(c) { return Math.ceil(CASTES[c].hatch * Math.pow(1.1, this.ants.length)); }
  canHatch(c) { return this.unl.c[c] && this.ants.length < this.cap() && this.stock >= this.hatchCost(c); }
  hatch(c) { if (!this.canHatch(c)) return false; this.stock -= this.hatchCost(c); this.spawn(c); return true; }
  upCost(k) { const u = UPS[k]; return Math.ceil(u.base * Math.pow(u.g, this.up[k])); }
  canUp(k) { return this.up[k] < UPS[k].max && (UPS[k].cur === "food" ? this.stock : this.amber) >= this.upCost(k); }
  buyUp(k) {
    if (!this.canUp(k)) return false;
    if (UPS[k].cur === "food") this.stock -= this.upCost(k); else this.amber -= this.upCost(k);
    this.up[k]++; return true;
  }
  learn(kind, id) {
    const t = kind === "s" ? SENS : kind === "a" ? ACTS : null;
    const cost = kind === "c" ? CASTES[id].unlock : t[id].cost;
    if (this.unl[kind][id] || this.amber < cost) return false;
    this.amber -= cost; this.unl[kind][id] = 1; return true;
  }
  slotCost(c) { return Math.ceil(2 * Math.pow(1.55, this.slots[c] - 2)); }
  canSlot(c) { return this.unl.c[c] && this.slots[c] < 8 && this.amber >= this.slotCost(c); }
  buySlot(c) { if (!this.canSlot(c)) return false; this.amber -= this.slotCost(c); this.slots[c]++; return true; }
  perkCost(k) { return Math.ceil(PERKS[k].cost * Math.pow(PERKS[k].g, this.perks[k] || 0)); }
  canPerk(k) { return (this.perks[k] || 0) < PERKS[k].max && this.memory >= this.perkCost(k); }
  buyPerk(k) { if (!this.canPerk(k)) return false; this.memory -= this.perkCost(k); this.perks[k] = (this.perks[k] || 0) + 1; return true; }
  canMigrate() { return this.tFood >= 100; }
  migrate() { if (!this.canMigrate()) return false; this.memory += this.memGain(); this.mapNo++; this.newMap(); return true; }

  // rules
  addRule(c, lane) {
    if (this.rules[c].length >= this.slots[c]) return false;
    lane = lane || "move";
    const a = Object.keys(ACTS).find(k => ACTS[k].lane === lane && this.unl.a[k]) || "wander";
    this.rules[c].push({ c: "always", g: 0, a, hits: 0 }); return true;
  }
  delRule(c, i) { this.rules[c].splice(i, 1); }
  moveRule(c, i, d) {
    // swap with the next rule in the same lane (the other lane is independent)
    const l = this.rules[c], lane = ACTS[l[i].a].lane; let j = i + d;
    while (j >= 0 && j < l.length && ACTS[l[j].a].lane !== lane) j += d;
    if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]];
  }
  ruleOk(r) { return !!(this.unl.s[r.c] && this.unl.a[r.a]); }

  // ---------- time ----------
  update(dt) {
    this.t += dt; this.acc += dt;
    const bl = this.beatLen();
    let guard = 0;
    while (this.acc >= bl && guard++ < 50) { this.acc -= bl; this.beat(); }
    this.frac = Math.min(1, this.acc / bl);
    if (this.t >= this.nextWave) {
      this.spawnWave();
      this.nextWave = this.t + Math.max(50, 110 - 6 * this.waves);
    }
    if (this.t >= this.nextPile) {
      this.nextPile = this.t + 25;
      let n = 0; for (let i = 0; i < N; i++) if (this.food[i] > 0) n++;
      if (n < 13) this.newPile();
    }
  }
  newPile() {
    for (let k = 0; k < 60; k++) {
      const x = (Math.random() * W) | 0, y = (Math.random() * H) | 0, i = y * W + x;
      if (!this.tiles[i] && this.dist[i] >= 8 && this.dist[i] < 9999 && !this.food[i]) {
        this.food[i] = Math.round((25 + Math.random() * 20) * (1 + 0.2 * (this.mapNo - 1)));
        this.ev.push({ t: "pile", x, y }); return;
      }
    }
  }
  spawnWave() {
    this.waves++;
    const n = 1 + Math.floor(this.waves / 2), mult = this.waveMult();
    let carved = false;
    for (let k = 0; k < n; k++) {
      const side = (Math.random() * 4) | 0;
      const x = side === 1 ? W - 1 : side === 3 ? 0 : (Math.random() * W) | 0;
      const y = side === 0 ? 0 : side === 2 ? H - 1 : (Math.random() * H) | 0;
      const i = y * W + x;
      if (this.tiles[i]) { this.tiles[i] = 0; this.rockhp[i] = 0; carved = true; }
      const hp = Math.round((6 + 2.2 * this.waves) * mult);
      this.enemies.push({ id: this.nid++, x, y, hp, mhp: hp, hit: 0 });
    }
    if (carved) this.calcDist();
    this.ev.push({ t: "wave", n });
  }

  beat() {
    this.beatN++;
    for (const a of this.ants) this.runAnt(a);
    let w = 0;
    for (const a of this.ants) if (a.hp > 0) this.ants[w++] = a;
    this.ants.length = w;
    if (this.beatN % 2 === 0) this.moveEnemies();
    const d = this.decay();
    for (let i = 0; i < N; i++) { const p = this.pher[i]; if (p > 0) this.pher[i] = p * d < 0.01 ? 0 : p * d; }
  }

  moveEnemies() {
    const dmg = 1 + Math.floor((this.waves * this.waveMult()) / 6);
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      let target = null;
      for (const a of this.ants) if (a.hp > 0 && Math.abs(a.x - e.x) + Math.abs(a.y - e.y) <= 1) { target = a; break; }
      if (target) {
        target.hp -= dmg; e.hit = 1;
        this.ev.push({ t: "bite", x: target.x, y: target.y });
        if (target.hp <= 0) { this.lost++; this.ev.push({ t: "die", x: target.x, y: target.y }); }
        continue;
      }
      const dx = this.nx - e.x, dy = this.ny - e.y;
      if (Math.abs(dx) + Math.abs(dy) <= 1) {
        const s = Math.min(this.stock, 5 + this.stock * 0.05);
        this.stock -= s; this.stolen += s; e.hp = 0;
        this.ev.push({ t: "steal", x: e.x, y: e.y, v: s });
        continue;
      }
      if (Math.abs(dx) >= Math.abs(dy)) e.x += Math.sign(dx); else e.y += Math.sign(dy);
    }
    this.enemies = this.enemies.filter(e => e.hp > 0);
  }

  // ---------- ant brain ----------
  nearestFood(a) {
    if (a._fb === this.beatN) return a._ff;
    const v = this.vision(); let best = null, bd = 1e9;
    for (let dy = -v; dy <= v; dy++) for (let dx = -v; dx <= v; dx++) {
      const md = Math.abs(dx) + Math.abs(dy);
      if (md > v || md >= bd) continue;
      const x = a.x + dx, y = a.y + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      if (this.food[y * W + x] > 0) { bd = md; best = { x, y, d: md }; }
    }
    a._fb = this.beatN; a._ff = best; return best;
  }
  nearestEnemy(a, r) {
    let best = null, bd = r + 1;
    for (const e of this.enemies) {
      const md = Math.abs(e.x - a.x) + Math.abs(e.y - a.y);
      if (md < bd) { bd = md; best = e; }
    }
    return best;
  }
  facing(a) { return [a.x + DIRS[a.d][0], a.y + DIRS[a.d][1]]; }

  sens(a, id) {
    const i = a.y * W + a.x;
    switch (id) {
      case "always": return true;
      case "carry": return a.carry > 0;
      case "onfood": return this.food[i] > 0;
      case "atnest": return this.dist[i] <= 1;
      case "sees": return !!this.nearestFood(a);
      case "rock": { const [x, y] = this.facing(a); return x >= 0 && y >= 0 && x < W && y < H && this.tiles[y * W + x] === 1; }
      case "chance": return Math.random() < 0.25;
      case "hurt": return a.hp < a.mhp * 0.5;
      case "trail": {
        if (this.pher[i] > 0.05) return true;
        for (const [dx, dy] of DIRS) { const x = a.x + dx, y = a.y + dy; if (x >= 0 && y >= 0 && x < W && y < H && this.pher[y * W + x] > 0.05) return true; }
        return false;
      }
      case "enemy": return !!this.nearestEnemy(a, 4);
      case "far": return this.dist[i] > 14 && this.dist[i] < 9999;
      case "crowd": {
        let n = 0;
        for (const b of this.ants) if (b !== a && Math.abs(b.x - a.x) <= 1 && Math.abs(b.y - a.y) <= 1) n++;
        return n >= 3;
      }
    }
    return false;
  }

  mv(a, d) { (a.hist || (a.hist = [])).push(a.y * W + a.x); if (a.hist.length > 4) a.hist.shift(); a.px = a.x; a.py = a.y; a.x += DIRS[d][0]; a.y += DIRS[d][1]; a.d = d; }
  stepToward(a, tx, ty) {
    // BFS around rocks, bounded so very long detours fail
    const start = a.y * W + a.x, goal = ty * W + tx;
    if (start === goal) return false;
    const seen = this._seen || (this._seen = new Int32Array(N)), first = this._first || (this._first = new Int8Array(N));
    this._stamp = (this._stamp || 0) + 1; const st = this._stamp;
    const q = [start]; seen[start] = st; let found = -1;
    for (let h = 0; h < q.length && h < 400; h++) {
      const i = q[h], x = i % W, y = (i / W) | 0;
      const o = (Math.random() * 4) | 0;
      for (let k = 0; k < 4; k++) {
        const d = (k + o) & 3, xx = x + DIRS[d][0], yy = y + DIRS[d][1];
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const j = yy * W + xx;
        if (seen[j] === st) continue;
        if (this.tiles[j] && j !== goal) continue;
        seen[j] = st; first[j] = i === start ? d : first[i]; q.push(j);
        if (j === goal) { found = j; break; }
      }
      if (found >= 0) break;
    }
    if (found < 0) return false;
    const d = first[found], x = a.x + DIRS[d][0], y = a.y + DIRS[d][1];
    if (!this.pass(x, y)) return false;
    this.mv(a, d); return true;
  }
  stepAway(a, tx, ty) {
    const cur = Math.abs(tx - a.x) + Math.abs(ty - a.y);
    let best = [], bm = cur;
    for (let d = 0; d < 4; d++) {
      const x = a.x + DIRS[d][0], y = a.y + DIRS[d][1];
      if (!this.pass(x, y)) continue;
      const m = Math.abs(tx - x) + Math.abs(ty - y);
      if (m > bm) { bm = m; best = [d]; } else if (m === bm && best.length) best.push(d);
    }
    if (!best.length) return false;
    this.mv(a, best[(Math.random() * best.length) | 0]); return true;
  }

  act(a, id) {
    const i = a.y * W + a.x;
    switch (id) {
      case "wander": {
        const open = k => this.pass(a.x + DIRS[k][0], a.y + DIRS[k][1]);
        const back = a.d ^ 2;
        let d = a.d;
        if (Math.random() < 0.18) { const t = [(a.d + 1) & 3, (a.d + 3) & 3]; d = t[(Math.random() * 2) | 0]; }
        if (!open(d)) {
          // blocked: turn sideways, only reverse in a dead end
          const side = [(a.d + 1) & 3, (a.d + 3) & 3].filter(open);
          if (side.length) d = side[(Math.random() * side.length) | 0];
          else if (open(back)) d = back;
          else return true;
        }
        this.mv(a, d); return true;
      }
      case "stay": return true;
      case "home": {
        const c = this.dist[i]; if (c <= 1 || c >= 9999) return false;
        let best = [], bm = c;
        for (let d = 0; d < 4; d++) {
          const x = a.x + DIRS[d][0], y = a.y + DIRS[d][1];
          if (!this.pass(x, y)) continue;
          const m = this.dist[y * W + x];
          if (m < bm) { bm = m; best = [d]; } else if (m === bm && best.length) best.push(d);
        }
        if (!best.length) return false;
        this.mv(a, best[(Math.random() * best.length) | 0]); return true;
      }
      case "food": {
        const f = this.nearestFood(a);
        if (!f || f.d === 0) return false;
        return this.stepToward(a, f.x, f.y);
      }
      case "trail": {
        let best = -1, bp = 0.05;
        for (let d = 0; d < 4; d++) {
          const x = a.x + DIRS[d][0], y = a.y + DIRS[d][1];
          if (!this.pass(x, y) || (x === a.px && y === a.py) || (a.hist && a.hist.includes(y * W + x))) continue;
          const p = this.pher[y * W + x] + (d === a.d ? 0.02 : 0);
          if (p > bp) { bp = p; best = d; }
        }
        if (best < 0) return false;
        this.mv(a, best); return true;
      }
      case "flee": {
        const e = this.nearestEnemy(a, 4); if (!e) return false;
        return this.stepAway(a, e.x, e.y);
      }
      case "charge": {
        const e = this.nearestEnemy(a, 6);
        if (!e || Math.abs(e.x - a.x) + Math.abs(e.y - a.y) <= 1) return false;
        return this.stepToward(a, e.x, e.y);
      }
      case "scatter": {
        let sx = 0, sy = 0, n = 0;
        for (const b of this.ants) if (b !== a && Math.abs(b.x - a.x) <= 2 && Math.abs(b.y - a.y) <= 2) { sx += b.x; sy += b.y; n++; }
        if (!n) return false;
        return this.stepAway(a, a.x + (sx / n - a.x) * 4, a.y + (sy / n - a.y) * 4);
      }
      case "take": {
        if (a.carry > 0 || this.food[i] <= 0) return false;
        const amt = Math.min(this.carryMax(), this.food[i]);
        this.food[i] -= amt; a.carry = amt; this.ev.push({ t: "take", x: a.x, y: a.y }); return true;
      }
      case "drop": {
        if (a.carry <= 0 || this.dist[i] > 1) return false;
        const g = a.carry * this.foodMult();
        this.stock += g; this.tFood += g; a.carry = 0;
        this.ev.push({ t: "drop", x: a.x, y: a.y, v: g }); return true;
      }
      case "lay": this.pher[i] = Math.min(1, this.pher[i] + 0.6); return true;
      case "dig": {
        const [x, y] = this.facing(a);
        if (x < 0 || y < 0 || x >= W || y >= H) return false;
        const j = y * W + x; if (this.tiles[j] !== 1) return false;
        this.rockhp[j] -= CASTES[a.c].dig;
        this.ev.push({ t: "dig", x, y });
        if (this.rockhp[j] <= 0) this.openRock(j);
        return true;
      }
      case "attack": {
        let t = null;
        for (const e of this.enemies) if (e.hp > 0 && Math.abs(e.x - a.x) + Math.abs(e.y - a.y) <= 1 && (!t || e.hp < t.hp)) t = e;
        if (!t) return false;
        t.hp -= CASTES[a.c].atk; t.hit = 1; this.ev.push({ t: "hit", x: t.x, y: t.y });
        if (t.hp <= 0) { this.kills++; this.amber += 1; this.ev.push({ t: "kill", x: t.x, y: t.y }); }
        return true;
      }
    }
    return false;
  }
  openRock(j) {
    this.tiles[j] = 0; this.rockhp[j] = 0;
    const x = j % W, y = (j / W) | 0;
    if (this.hid[j] > 0) { this.food[j] = this.hid[j]; this.hid[j] = 0; this.ev.push({ t: "reveal", x, y }); }
    else if (Math.random() < 0.2) { this.amber += 1; this.ev.push({ t: "amber", x, y }); }
    this.ev.push({ t: "open", x, y });
    this.calcDist();
  }

  runAnt(a) {
    if (this.dist[a.y * W + a.x] <= 1 && a.hp < a.mhp) a.hp = Math.min(a.mhp, a.hp + 1);
    const rl = this.rules[a.c], lim = Math.min(rl.length, this.slots[a.c]);
    const m = [];
    for (let i = 0; i < lim; i++) m[i] = this.ruleOk(rl[i]) && (this.sens(a, rl[i].c) !== !!rl[i].g);
    a.lm = -1; a.ld = -1;
    for (let i = 0; i < lim; i++) {
      if (!m[i] || ACTS[rl[i].a].lane !== "do" || a.ld >= 0) continue;
      if (this.act(a, rl[i].a)) { a.ld = i; rl[i].hits = (rl[i].hits || 0) + 1; }
    }
    for (let i = 0; i < lim; i++) {
      if (!m[i] || ACTS[rl[i].a].lane !== "move" || a.lm >= 0) continue;
      if (this.act(a, rl[i].a)) { a.lm = i; rl[i].hits = (rl[i].hits || 0) + 1; }
    }
    if (a.lm < 0) this.act(a, "wander");
  }

  // ---------- save ----------
  save() {
    const o = {};
    for (const k of ["memory", "perks", "mapNo", "unl", "slots", "rules", "nid", "up", "stock", "amber", "tFood", "t", "beatN", "waves", "nextWave", "nextPile", "kills", "lost", "stolen", "ants", "enemies", "nx", "ny"]) o[k] = this[k];
    for (const k of ["tiles", "rockhp", "food", "hid", "pher"]) o[k] = Array.from(this[k]);
    return JSON.stringify(o);
  }
  load(s) {
    const o = JSON.parse(s);
    if (!o.tiles || o.tiles.length !== N) {
      // map size changed: keep rules, words, slots, memory, perks; start a fresh map
      for (const k of ["memory", "perks", "mapNo", "unl", "slots", "rules", "nid"]) if (o[k] !== undefined) this[k] = o[k];
      this.newMap(); return;
    }
    for (const k in o) {
      if (["tiles", "rockhp", "food", "hid", "pher"].includes(k)) continue;
      this[k] = o[k];
    }
    this.tiles = Uint8Array.from(o.tiles); this.rockhp = Float32Array.from(o.rockhp);
    this.food = Int32Array.from(o.food); this.hid = Int32Array.from(o.hid); this.pher = Float32Array.from(o.pher);
    this.acc = 0; this.frac = 0; this.ev = [];
    for (const a of this.ants) { a.px = a.x; a.py = a.y; a.lm = a.ld = -1; delete a._fb; delete a._ff; }
    this.calcDist();
  }
}

const api = { Sim, W, H, N, ROCKHP, DIRS, SENS, ACTS, CASTES, UPS, PERKS };
if (typeof module !== "undefined") module.exports = api; else root.PH = api;
})(typeof window !== "undefined" ? window : globalThis);
