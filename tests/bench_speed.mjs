// Reproducible hot-path benchmark: Original baseline app.js vs Optimized app.js
import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { BOOKS, getBook, evaluateRoll, initDOM } = require('../app.js');

// --- Exact verbatim baseline logic extracted from pre-upgrade app.js ---
const BASELINE_BOOKS = [
  {"id": "mending", "name": "Mending", "zh": "经验修补", "lvl": 1, "treasure": true, "biome": "Swamp (Rebalance)"},
  {"id": "unbreaking3", "name": "Unbreaking III", "zh": "耐久 III", "lvl": 3, "treasure": false, "biome": "Any"},
  {"id": "fortune3", "name": "Fortune III", "zh": "时运 III", "lvl": 3, "treasure": false, "biome": "Any"},
  {"id": "silktouch", "name": "Silk Touch", "zh": "精准采集", "lvl": 1, "treasure": false, "biome": "Any"},
  {"id": "efficiency5", "name": "Efficiency V", "zh": "效率 V", "lvl": 5, "treasure": false, "biome": "Any"},
  {"id": "sharpness5", "name": "Sharpness V", "zh": "锋利 V", "lvl": 5, "treasure": false, "biome": "Any"},
  {"id": "looting3", "name": "Looting III", "zh": "抢夺 III", "lvl": 3, "treasure": false, "biome": "Any"},
  {"id": "protection4", "name": "Protection IV", "zh": "保护 IV", "lvl": 4, "treasure": false, "biome": "Any"},
  {"id": "feather4", "name": "Feather Falling IV", "zh": "摔落缓冲 IV", "lvl": 4, "treasure": false, "biome": "Any"},
  {"id": "power5", "name": "Power V", "zh": "力量 V", "lvl": 5, "treasure": false, "biome": "Any"},
  {"id": "infinity", "name": "Infinity", "zh": "无限", "lvl": 1, "treasure": false, "biome": "Any"},
  {"id": "frost2", "name": "Frost Walker II", "zh": "冰霜行者 II", "lvl": 2, "treasure": true, "biome": "Snowy"},
  {"id": "depth3", "name": "Depth Strider III", "zh": "深海探索者 III", "lvl": 3, "treasure": false, "biome": "Any"},
  {"id": "thorns3", "name": "Thorns III", "zh": "荆棘 III", "lvl": 3, "treasure": false, "biome": "Any"},
  {"id": "sweeping3", "name": "Sweeping Edge III", "zh": "横扫之刃 III", "lvl": 3, "treasure": false, "biome": "Any"},
  {"id": "fireaspect2", "name": "Fire Aspect II", "zh": "火焰附加 II", "lvl": 2, "treasure": false, "biome": "Any"},
  {"id": "density5", "name": "Density V (1.21 Mace)", "zh": "致密 V（1.21 重锤）", "lvl": 5, "treasure": false, "biome": "Any"},
  {"id": "breach4", "name": "Breach IV (1.21 Mace)", "zh": "破甲 IV（1.21 重锤）", "lvl": 4, "treasure": false, "biome": "Any"}
];

function baselineBookBounds(b) {
  let mn = 2 + 3 * b.lvl;
  let mx = 6 + 13 * b.lvl;
  if (b.treasure) { mn *= 2; mx *= 2; }
  return { mn: Math.min(64, mn), mx: Math.min(64, mx) };
}

function baselineCalcDiscount(basePrice, cured, hero) {
  let p = basePrice;
  if (cured) p = Math.max(1, p - 20);
  if (hero) p = Math.max(1, Math.floor(p * 0.7));
  return p;
}

function baselineEvaluate(bookId, rawRoll, cured, hero) {
  const b = BASELINE_BOOKS.find(x => x.id === bookId) || BASELINE_BOOKS[0];
  const { mn, mx } = baselineBookBounds(b);
  const rolled = Math.max(1, Math.min(64, parseInt(rawRoll || String(mn), 10)));
  const bestFinal = baselineCalcDiscount(mn, cured, hero);
  const yourFinal = baselineCalcDiscount(rolled, cured, hero);
  const curedPrice = Math.max(1, rolled - 20);
  const ratio = (rolled - mn) / Math.max(1, mx - mn);
  const verdict = rolled <= mn + 2 ? 'god' : (ratio <= 0.35 || (cured && yourFinal === 1)) ? 'ok' : 'bad';
  return { mn, mx, rolled, bestFinal, yourFinal, curedPrice, verdict };
}

function makeMockDoc(lang = 'en') {
  let writes = 0, queries = 0, appends = 0;
  const makeNode = (id, initVal = '') => {
    let _text = '', _cls = '';
    const classes = new Set(), listeners = {};
    return {
      id, value: initVal, children: [],
      get textContent() { return _text; },
      set textContent(v) { writes++; _text = String(v); },
      get className() { return _cls; },
      set className(v) { writes++; _cls = String(v); },
      classList: {
        toggle(c, force) { writes++; if (force) classes.add(c); else classes.delete(c); },
        contains(c) { return classes.has(c); }
      },
      appendChild(child) {
        appends++;
        if (child && child._isFrag) this.children.push(...child.children);
        else this.children.push(child);
      },
      addEventListener(ev, fn) { listeners[ev] = fn; },
      emit(ev) { if (listeners[ev]) listeners[ev](); }
    };
  };
  const nodes = Object.create(null);
  const ids = ['bookSelect','rollPrice','togCure','togHero','resMin','resSub','stMin','stMax','stCured','verdictPill','shelfRange','shelfVal','shelfLvl'];
  for (const id of ids) nodes[id] = makeNode(id, id === 'rollPrice' ? '10' : id === 'shelfRange' ? '15' : '');
  return {
    documentElement: { lang },
    getElementById(id) { queries++; return nodes[id] || null; },
    createElement(tag) { return { tag, value: '', textContent: '' }; },
    createDocumentFragment() { return { _isFrag: true, children: [], appendChild(c) { this.children.push(c); } }; },
    nodes,
    stats() { return { writes, queries, appends }; },
    resetStats() { writes = 0; queries = 0; appends = 0; }
  };
}

function initBaselineDOM(doc) {
  const sel = doc.getElementById('bookSelect');
  const inRoll = doc.getElementById('rollPrice');
  const btnCure = doc.getElementById('togCure');
  const btnHero = doc.getElementById('togHero');
  const inShelves = doc.getElementById('shelfRange');
  let cured = true, hero = false;
  BASELINE_BOOKS.forEach(b => {
    const o = doc.createElement('option');
    o.value = b.id; o.textContent = b.name;
    sel.appendChild(o);
  });
  sel.value = 'mending';
  function render() {
    const b = BASELINE_BOOKS.find(x => x.id === sel.value) || BASELINE_BOOKS[0];
    const { mn, mx } = baselineBookBounds(b);
    const rolled = Math.max(1, Math.min(64, parseInt(inRoll.value || String(mn), 10)));
    btnCure.classList.toggle('active', cured);
    btnHero.classList.toggle('active', hero);
    const bestFinal = baselineCalcDiscount(mn, cured, hero);
    const yourFinal = baselineCalcDiscount(rolled, cured, hero);
    doc.getElementById('resMin').textContent = `${mn} E → ${bestFinal} E`;
    doc.getElementById('resSub').textContent = `Your roll ${rolled}E → ${yourFinal}E after discounts (possible range: ${mn}–${mx}E)`;
    doc.getElementById('stMin').textContent = mn + ' E';
    doc.getElementById('stMax').textContent = mx + ' E';
    doc.getElementById('stCured').textContent = Math.max(1, rolled - 20) + ' E';
    const elV = doc.getElementById('verdictPill');
    const ratio = (rolled - mn) / Math.max(1, mx - mn);
    if (rolled <= mn + 2) { elV.className = 'verdict-pill v-god'; elV.textContent = '🏆 GOD ROLL! Lock this Librarian immediately!'; }
    else if (ratio <= 0.35 || (cured && yourFinal === 1)) { elV.className = 'verdict-pill v-ok'; elV.textContent = '✅ Great Price — worth locking in!'; }
    else { elV.className = 'verdict-pill v-bad'; elV.textContent = `🔄 Overpriced! Break lectern & reroll (min is ${mn}E)`; }
  }
  function renderShelves() {
    const n = parseInt(inShelves.value, 10);
    const maxLvl = Math.min(30, n === 0 ? 8 : Math.floor(n * 2));
    doc.getElementById('shelfVal').textContent = n;
    doc.getElementById('shelfLvl').textContent = `Max Slot 3 Level: Lv ${Math.max(8, maxLvl)}`;
  }
  render(); renderShelves();
  return { render, renderShelves };
}

const IDS = BOOKS.map(b => b.id);
const ROLL_STRS = Array.from({ length: 64 }, (_, i) => String(i + 1));
const SHELF_STRS = Array.from({ length: 16 }, (_, i) => String(i));
const consume = (r) => r.mn + r.mx + r.rolled + r.bestFinal + r.yourFinal + r.curedPrice + r.verdict.charCodeAt(0);

// Warmup JIT
let sink = 0;
for (let i = 0; i < 30000; i++) {
  const id = IDS[i % 18], r = (i % 64) + 1, c = (i & 1) === 1, h = (i & 2) === 2;
  sink += (BASELINE_BOOKS.find(x => x.id === id) || BASELINE_BOOKS[0]).lvl + getBook(id).lvl;
  sink += consume(baselineEvaluate(id, ROLL_STRS[r - 1], c, h));
  sink += consume(evaluateRoll(id, ROLL_STRS[r - 1], c, h));
  sink += consume(evaluateRoll(id, r, c, h));
}

// 1. Book lookup + bounds (O(N) Array.find + recompute vs O(1) Map + precomputed bounds)
const N_LOOKUP = 500000;
let t = performance.now();
for (let i = 0; i < N_LOOKUP; i++) {
  const b = BASELINE_BOOKS.find(x => x.id === IDS[i % 18]) || BASELINE_BOOKS[0];
  const { mn, mx } = baselineBookBounds(b);
  sink += mn + mx;
}
const baseLookupMs = performance.now() - t;

t = performance.now();
for (let i = 0; i < N_LOOKUP; i++) {
  const b = getBook(IDS[i % 18]);
  sink += b.mn + b.mx;
}
const optLookupMs = performance.now() - t;

// 2. Pure evaluateRoll (500k ops, string & numeric inputs)
const N_PURE = 500000;
t = performance.now();
for (let i = 0; i < N_PURE; i++) sink += consume(baselineEvaluate(IDS[i % 18], ROLL_STRS[i & 63], (i & 1) === 1, (i & 2) === 2));
const baseEvalMs = performance.now() - t;

t = performance.now();
for (let i = 0; i < N_PURE; i++) sink += consume(evaluateRoll(IDS[i % 18], ROLL_STRS[i & 63], (i & 1) === 1, (i & 2) === 2));
const optEvalStrMs = performance.now() - t;

t = performance.now();
for (let i = 0; i < N_PURE; i++) sink += consume(evaluateRoll(IDS[i % 18], (i & 63) + 1, (i & 1) === 1, (i & 2) === 2));
const optEvalNumMs = performance.now() - t;

// 3. DOM Render + Slider loop (100k events, 10% state changes + redundant events)
const docBase = makeMockDoc('en'), baseUI = initBaselineDOM(docBase), initBaseStats = docBase.stats();
const docOpt = makeMockDoc('en'), optUI = initDOM(docOpt), initOptStats = docOpt.stats();

for (let i = 0; i < 5000; i++) {
  docBase.nodes.bookSelect.value = IDS[i % 18]; docBase.nodes.rollPrice.value = ROLL_STRS[(i % 50) + 5]; docBase.nodes.shelfRange.value = SHELF_STRS[i & 15];
  baseUI.render(); baseUI.renderShelves();
  docOpt.nodes.bookSelect.value = IDS[i % 18]; docOpt.nodes.rollPrice.value = ROLL_STRS[(i % 50) + 5]; docOpt.nodes.shelfRange.value = SHELF_STRS[i & 15];
  optUI.render(); optUI.renderShelves();
}
docBase.resetStats(); docOpt.resetStats();

const N_DOM = 100000;
t = performance.now();
for (let i = 0; i < N_DOM; i++) {
  if (i % 10 === 0) {
    const k = i / 10;
    docBase.nodes.bookSelect.value = IDS[k % 18];
    docBase.nodes.rollPrice.value = ROLL_STRS[(k % 50) + 5];
    docBase.nodes.shelfRange.value = SHELF_STRS[k & 15];
  }
  baseUI.render(); baseUI.renderShelves();
}
const baseDomMs = performance.now() - t, domBaseStats = docBase.stats();

t = performance.now();
for (let i = 0; i < N_DOM; i++) {
  if (i % 10 === 0) {
    const k = i / 10;
    docOpt.nodes.bookSelect.value = IDS[k % 18];
    docOpt.nodes.rollPrice.value = ROLL_STRS[(k % 50) + 5];
    docOpt.nodes.shelfRange.value = SHELF_STRS[k & 15];
  }
  optUI.render(); optUI.renderShelves();
}
const optDomMs = performance.now() - t, domOptStats = docOpt.stats();

// 4. Steady-state / redundant DOM event burst (100k events with unchanged inputs -> dirty-flag short-circuit)
docBase.resetStats(); docOpt.resetStats();
t = performance.now();
for (let i = 0; i < N_DOM; i++) { baseUI.render(); baseUI.renderShelves(); }
const baseSteadyMs = performance.now() - t, steadyBaseStats = docBase.stats();

t = performance.now();
for (let i = 0; i < N_DOM; i++) { optUI.render(); optUI.renderShelves(); }
const optSteadyMs = performance.now() - t, steadyOptStats = docOpt.stats();

assert.ok(Number.isFinite(sink));
const fmt = (ms) => ms.toFixed(2).padStart(7);
const ratio = (a, b) => (a / b).toFixed(2) + 'x';

console.log('=== Minecraft Villager Trading Calculator Speedup Benchmark ===');
console.log(`1. Book Lookup + Bounds (${N_LOOKUP} ops):     Baseline ${fmt(baseLookupMs)} ms vs Optimized ${fmt(optLookupMs)} ms -> ${ratio(baseLookupMs, optLookupMs)}`);
console.log(`2a. evaluateRoll string (${N_PURE} ops):       Baseline ${fmt(baseEvalMs)} ms vs Optimized ${fmt(optEvalStrMs)} ms -> ${ratio(baseEvalMs, optEvalStrMs)}`);
console.log(`2b. evaluateRoll numeric (${N_PURE} ops):      Baseline ${fmt(baseEvalMs)} ms vs Optimized ${fmt(optEvalNumMs)} ms -> ${ratio(baseEvalMs, optEvalNumMs)}`);
console.log(`3. Mixed DOM Render+Slider (${N_DOM} events):  Baseline ${fmt(baseDomMs)} ms vs Optimized ${fmt(optDomMs)} ms -> ${ratio(baseDomMs, optDomMs)}`);
console.log(`   DOM Metrics -> queries: ${domBaseStats.queries} -> ${domOptStats.queries} | writes: ${domBaseStats.writes} -> ${domOptStats.writes} (${ratio(domBaseStats.writes, domOptStats.writes)} fewer) | initAppends: ${initBaseStats.appends} -> ${initOptStats.appends}`);
console.log(`4. Steady DOM Event Burst (${N_DOM} events):   Baseline ${fmt(baseSteadyMs)} ms vs Optimized ${fmt(optSteadyMs)} ms -> ${ratio(baseSteadyMs, optSteadyMs)}`);
console.log(`   Steady DOM -> queries: ${steadyBaseStats.queries} -> ${steadyOptStats.queries} | writes: ${steadyBaseStats.writes} -> ${steadyOptStats.writes}`);
