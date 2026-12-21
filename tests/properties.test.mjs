// Zero-dependency deterministic property-based test suite with Mulberry32 PRNG + shrinker
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const app = require('../app.js');
const { buildPayload } = require('../scripts/indexnow.js');
const { BOOKS, BOOK_MAP, clampInt, bookBounds, calcDiscount, maxBookshelfLevel, getBook, evaluateRoll, initDOM } = app;

// --- Deterministic Mulberry32 PRNG ---
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const randInt = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];

// --- Minimal Counterexample Shrinker ---
function shrinkInt(val, fails) {
  let cur = val;
  if (cur !== 0 && fails(0)) return 0;
  let step = Math.trunc(cur / 2);
  while (step !== 0) {
    const cand = cur - step;
    if (fails(cand)) cur = cand;
    else step = Math.trunc(step / 2);
  }
  const dir = cur > 0 ? -1 : 1;
  while (cur !== 0 && fails(cur + dir)) cur += dir;
  return cur;
}

function forAll(seed, trials, gen, prop, shrinkFn) {
  const rng = mulberry32(seed);
  for (let i = 0; i < trials; i++) {
    const sample = gen(rng);
    let err = null;
    try { prop(sample); } catch (e) { err = e; }
    if (err) {
      let minimal = sample;
      if (shrinkFn) {
        minimal = shrinkFn(sample, (cand) => {
          try { prop(cand); return false; } catch { return true; }
        });
      }
      assert.fail(`Property failed on trial ${i} (seed=${seed}). Minimal counterexample: ${JSON.stringify(minimal)}. Error: ${err.message}`);
    }
  }
}

// --- Helper: Mock DOM with strict XSS guard (forbids innerHTML) ---
function createMockDOM(lang = 'en', includeSelect = true) {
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
      set innerHTML(_) { throw new Error('XSS violation: innerHTML must never be written'); },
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
      trigger(ev) { if (listeners[ev]) listeners[ev](); }
    };
  };
  const nodes = Object.create(null);
  const ids = ['bookSelect','rollPrice','togCure','togHero','resMin','resSub','stMin','stMax','stCured','verdictPill','shelfRange','shelfVal','shelfLvl'];
  for (const id of ids) {
    if (id === 'bookSelect' && !includeSelect) continue;
    nodes[id] = makeNode(id, id === 'rollPrice' ? '10' : id === 'shelfRange' ? '15' : '');
  }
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

test('PRNG determinism & shrinker minimality self-test', () => {
  const r1 = mulberry32(42), r2 = mulberry32(42);
  for (let i = 0; i < 100; i++) assert.equal(r1(), r2());
  const shrunk = shrinkInt(98765, (x) => x >= 23);
  assert.equal(shrunk, 23);
  const shrunkNeg = shrinkInt(-4321, (x) => x <= -7);
  assert.equal(shrunkNeg, -7);
});

test('Bug Class #1: Exact Minecraft 1.21 bookshelf slot-3 max level, strict monotonicity & clamping', () => {
  // Exhaustive verification against EnchantmentHelper.getEnchantmentCost(random, slot=2, n)
  for (let n = 0; n <= 15; n++) {
    let exactMax = 0;
    for (let r1 = 0; r1 < 8; r1++) {
      for (let r2 = 0; r2 <= n; r2++) {
        const base = r1 + 1 + (n >> 1) + r2;
        const slot3 = Math.max(base, 2 * n);
        if (slot3 > exactMax) exactMax = slot3;
      }
    }
    assert.equal(maxBookshelfLevel(n), exactMax, `Mismatch at n=${n}`);
  }
  // Specific regression checks for previously broken values (n=1..14)
  assert.equal(maxBookshelfLevel(0), 8);
  assert.equal(maxBookshelfLevel(1), 9);   // old bug returned 8
  assert.equal(maxBookshelfLevel(4), 14);  // old bug returned 8
  assert.equal(maxBookshelfLevel(14), 29); // old bug returned 28
  assert.equal(maxBookshelfLevel(15), 30);

  // Strict monotonicity on [0, 15]
  forAll(101, 500, (rng) => {
    const a = randInt(rng, 0, 14), b = randInt(rng, a + 1, 15);
    return [a, b];
  }, ([a, b]) => {
    assert.ok(maxBookshelfLevel(a) < maxBookshelfLevel(b));
  });

  // Out-of-bounds clamping & string parsing
  forAll(102, 500, (rng) => randInt(rng, -100000, 100000), (n) => {
    const lvl = maxBookshelfLevel(n);
    assert.ok(Number.isInteger(lvl) && lvl >= 8 && lvl <= 30);
    if (n <= 0) assert.equal(lvl, 8);
    if (n >= 15) assert.equal(lvl, 30);
    assert.equal(maxBookshelfLevel(String(n)), lvl);
  }, shrinkInt);
});

test('Bug Class #2 & #3: Exact Minecraft 1.21 Villager.updateSpecialPrices (Hero rounding + Cure/Hero additivity & commutativity)', () => {
  // Exact oracle over entire finite domain [1..64] x {0,1}^2
  for (let p = 1; p <= 64; p++) {
    for (const cured of [false, true]) {
      for (const hero of [false, true]) {
        const cureOff = cured ? 20 : 0;
        const heroOff = hero ? Math.max(1, Math.floor((p * 3) / 10)) : 0;
        const expectedA = Math.max(1, p - cureOff - heroOff); // Cure then Hero
        const expectedB = Math.max(1, p - heroOff - cureOff); // Hero then Cure (commutativity)
        assert.equal(expectedA, expectedB);
        assert.equal(calcDiscount(p, cured, hero), expectedA, `p=${p}, cured=${cured}, hero=${hero}`);
      }
    }
  }
  // Minimal counterexamples from pre-upgrade bug class #2 (Hero-only rounding)
  assert.equal(calcDiscount(4, false, true), 3);   // old bug gave 2
  assert.equal(calcDiscount(5, false, true), 4);   // Silk Touch min: old bug gave 3
  assert.equal(calcDiscount(11, false, true), 8);  // Unbreaking III min: old bug gave 7
  // Minimal counterexamples from pre-upgrade bug class #3 (Cure + Hero stacking)
  assert.equal(calcDiscount(23, true, true), 1);   // old bug gave 2
  assert.equal(calcDiscount(30, true, true), 1);   // old bug gave 7 (off by 6E!)
  assert.equal(calcDiscount(31, true, true), 2);
  assert.equal(calcDiscount(64, true, true), 25);  // old bug gave 30

  // Exact 1-emerald thresholds
  for (let p = 1; p <= 64; p++) {
    assert.equal(calcDiscount(p, true, false) === 1, p <= 21);
    assert.equal(calcDiscount(p, true, true) === 1, p <= 30);
  }
});

test('Discount algebraic invariants: bounds, identity, monotonicity, Lipschitz-1, discount dominance', () => {
  forAll(201, 1000, (rng) => ({
    p1: randInt(rng, 1, 64),
    p2: randInt(rng, 1, 64),
    cured: rng() < 0.5,
    hero: rng() < 0.5
  }), ({ p1, p2, cured, hero }) => {
    const lo = Math.min(p1, p2), hi = Math.max(p1, p2);
    const dLo = calcDiscount(lo, cured, hero), dHi = calcDiscount(hi, cured, hero);
    assert.ok(Number.isInteger(dLo) && dLo >= 1 && dLo <= lo);
    assert.equal(calcDiscount(lo, false, false), lo);
    assert.ok(dLo <= dHi, 'Monotonicity in basePrice');
    if (lo < 64) {
      const step = calcDiscount(lo + 1, cured, hero) - dLo;
      assert.ok(step === 0 || step === 1, `Lipschitz-1 violated at ${lo}: step=${step}`);
    }
    assert.ok(calcDiscount(lo, true, hero) <= calcDiscount(lo, false, hero), 'Curing never increases price');
    assert.ok(calcDiscount(lo, cured, true) <= calcDiscount(lo, cured, false), 'Hero never increases price');
    assert.ok(calcDiscount(lo, true, true) <= Math.min(calcDiscount(lo, true, false), calcDiscount(lo, false, true)));
  });
});

test('Book bounds algebraic invariants: ordering, clamping, level monotonicity, treasure dominance, dual signature', () => {
  forAll(301, 1000, (rng) => ({
    l1: randInt(rng, 1, 30),
    l2: randInt(rng, 1, 30),
    tr: rng() < 0.5
  }), ({ l1, l2, tr }) => {
    const lo = Math.min(l1, l2), hi = Math.max(l1, l2);
    const bLo = bookBounds(lo, tr), bHi = bookBounds(hi, tr);
    const bObj = bookBounds({ lvl: lo, treasure: tr });
    assert.deepEqual(bLo, bObj);
    assert.ok(Number.isInteger(bLo.mn) && Number.isInteger(bLo.mx));
    assert.ok(1 <= bLo.mn && bLo.mn <= bLo.mx && bLo.mx <= 64);
    assert.ok(bLo.mn <= bHi.mn && bLo.mx <= bHi.mx, 'Level monotonicity');
    const reg = bookBounds(lo, false), tre = bookBounds(lo, true);
    assert.ok(tre.mn >= reg.mn && tre.mx >= reg.mx, 'Treasure dominance');
    if (reg.mn <= 32) assert.equal(tre.mn, reg.mn * 2);
    if (reg.mx <= 32) assert.equal(tre.mx, reg.mx * 2);
  });
});

test('Bug Class #4: Input sanitization (NaN, Infinity, -0, huge, empty, Unicode, XSS, prototype keys)', () => {
  const adversarial = [
    '', ' ', '   ', '-', '+', '.', 'e', 'abc', '12px', 'NaN', 'Infinity', '-Infinity',
    NaN, Infinity, -Infinity, -0, 0, -1, -999999, 65, 999999, 1e20, -1e20, 12.9, -0.5, 0.5,
    '0', '1', '64', ' 10 ', '010', '1e2', '-5', ' 5', '5 ',
    null, undefined, true, false, {}, [], '<script>alert(1)</script>', '经验修补', '😀', '10;DROP TABLE'
  ];
  const protoKeys = ['__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty', '', null, undefined, 123, {}, { id: 'toString' }, { id: 'mending', mn: NaN }];

  for (const k of protoKeys) {
    const b = getBook(k);
    assert.equal(b.id, 'mending', `Prototype/invalid key ${String(k)} must fall back to mending`);
    assert.equal(b.mn, 10);
  }

  for (const v of adversarial) {
    const c = clampInt(v, 1, 64, 10);
    assert.ok(Number.isInteger(c) && c >= 1 && c <= 64 && !Object.is(c, -0));
    const c0 = clampInt(v, 0, 15, 0);
    assert.ok(Number.isInteger(c0) && c0 >= 0 && c0 <= 15 && !Object.is(c0, -0));
    const d = calcDiscount(v, true, true);
    assert.ok(Number.isInteger(d) && d >= 1 && d <= 64);
    const s = maxBookshelfLevel(v);
    assert.ok(Number.isInteger(s) && s >= 8 && s <= 30);
    const r = evaluateRoll('mending', v, true, false);
    assert.ok(Number.isInteger(r.rolled) && r.rolled >= 1 && r.rolled <= 64);
    assert.ok(Number.isInteger(r.yourFinal) && r.yourFinal >= 1 && r.yourFinal <= r.rolled);
    assert.ok(Number.isInteger(r.curedPrice) && r.curedPrice >= 1 && r.curedPrice <= r.rolled);
    assert.ok(['god', 'ok', 'bad'].includes(r.verdict));
  }
  // Whitespace / invalid roll string falls back to book.mn (never NaN or 1)
  assert.equal(evaluateRoll('mending', '   ', true, false).rolled, 10);
  assert.equal(evaluateRoll('mending', '', true, false).rolled, 10);
  assert.equal(evaluateRoll('mending', '-', true, false).rolled, 10);
  assert.equal(evaluateRoll('mending', 'abc', true, false).rolled, 10);
  assert.equal(evaluateRoll('mending', '-5', true, false).rolled, 1);
  assert.equal(evaluateRoll('mending', ' 5', true, false).rolled, 5);
  assert.equal(evaluateRoll('mending', '5 ', true, false).rolled, 5);
  assert.equal(evaluateRoll('mending', '100', true, false).rolled, 64);
});

test('Exhaustive 4,608-state verdict monotonicity, optimality, zero-overpay & memoization idempotence', () => {
  const rank = { god: 2, ok: 1, bad: 0 };
  let count = 0;
  for (const b of BOOKS) {
    assert.equal(BOOK_MAP.get(b.id), b);
    assert.equal(b.curedMin, 1, `All 18 books hit 1E after 1 cure at mn (${b.id})`);
    for (const cured of [false, true]) {
      for (const hero of [false, true]) {
        assert.equal(evaluateRoll(b.id, b.mn, cured, hero).verdict, 'god', `Min roll must be god (${b.id})`);
        let prevRank = 2;
        for (let rolled = 1; rolled <= 64; rolled++) {
          count++;
          const r = evaluateRoll(b.id, rolled, cured, hero);
          const rk = rank[r.verdict];
          assert.ok(rk <= prevRank, `Verdict increased at ${b.id} rolled=${rolled}`);
          prevRank = rk;
          if (cured && r.yourFinal === 1) assert.ok(rk >= 1, `1E cured roll must never be bad (${b.id}, ${rolled})`);
          // Discount monotonicity on verdict
          if (!cured) assert.ok(rank[evaluateRoll(b.id, rolled, true, hero).verdict] >= rk);
          if (!hero) assert.ok(rank[evaluateRoll(b.id, rolled, cured, true).verdict] >= rk);
          // Idempotence & reference stability across equivalent representations
          assert.equal(evaluateRoll(b.id, String(rolled), cured, hero), r);
          assert.equal(evaluateRoll(b.id, ` ${rolled} `, cured, hero), r);
          assert.equal(evaluateRoll(b, rolled + 0.7, cured, hero), r);
        }
      }
    }
  }
  assert.equal(count, 18 * 64 * 4);
});

test('DOM integration (EN & ZH), DocumentFragment batching, XSS safety & dirty-flag zero-write idempotence', () => {
  // Missing select guard (guide pages)
  const guideDoc = createMockDOM('en', false);
  assert.equal(initDOM(guideDoc), null);

  for (const lang of ['en', 'zh-CN']) {
    const doc = createMockDOM(lang);
    const ui = initDOM(doc);
    assert.equal(doc.nodes.bookSelect.children.length, 18);
    assert.equal(doc.stats().appends, 1, 'Options must be appended in 1 DocumentFragment batch');
    assert.equal(doc.nodes.bookSelect.value, 'mending');
    assert.equal(doc.nodes.stMin.textContent, '10 E');
    assert.equal(doc.nodes.stMax.textContent, '38 E');
    assert.equal(doc.nodes.stCured.textContent, '1 E');
    assert.equal(doc.nodes.shelfVal.textContent, '15');
    assert.ok(doc.nodes.shelfLvl.textContent.includes('Lv 30'));

    // Dirty-flag zero-write idempotence on identical & equivalent raw inputs
    doc.resetStats();
    ui.render();
    ui.renderShelves();
    assert.equal(doc.stats().queries, 0, 'Cached DOM refs => 0 queries');
    assert.equal(doc.stats().writes, 0, 'Unchanged state => 0 writes');

    // Equivalent padded string " 10 " -> still 0 writes!
    doc.nodes.rollPrice.value = ' 10 ';
    ui.render();
    assert.equal(doc.stats().writes, 0, 'Normalized identical roll => 0 writes');

    // Switch book -> resets rollPrice to new book's mn
    doc.nodes.bookSelect.value = 'efficiency5';
    doc.nodes.bookSelect.trigger('change');
    assert.equal(doc.nodes.rollPrice.value, '17');
    assert.equal(doc.nodes.stMin.textContent, '17 E');
    assert.equal(doc.nodes.stMax.textContent, '64 E');

    // Toggle Hero ON + roll 30 -> Cure (-20) + Hero (-9) = 1E!
    doc.nodes.rollPrice.value = '30';
    doc.nodes.togHero.trigger('click');
    assert.equal(doc.nodes.togHero.classList.contains('active'), true);
    assert.ok(doc.nodes.resSub.textContent.includes('1'));
    assert.equal(doc.nodes.verdictPill.className, 'verdict-pill v-ok');

    // Bookshelf slider regression test (n=4 -> Lv 14, not Lv 8!)
    doc.nodes.shelfRange.value = '4';
    doc.nodes.shelfRange.trigger('input');
    assert.equal(doc.nodes.shelfVal.textContent, '4');
    assert.ok(doc.nodes.shelfLvl.textContent.includes('Lv 14'));

    // Adversarial XSS & NaN inputs in DOM inputs
    doc.nodes.bookSelect.value = '<script>alert(1)</script>';
    doc.nodes.rollPrice.value = '<img src=x onerror=alert(1)>';
    doc.nodes.shelfRange.value = 'NaN';
    ui.render();
    ui.renderShelves();
    assert.ok(!doc.nodes.resSub.textContent.includes('NaN'));
    assert.ok(!doc.nodes.resSub.textContent.includes('<'));
    assert.ok(!doc.nodes.shelfLvl.textContent.includes('NaN'));
    assert.equal(doc.nodes.shelfVal.textContent, '0');
    assert.ok(doc.nodes.shelfLvl.textContent.includes('Lv 8'));
  }
});

test('IndexNow payload, sitemap.xml bijection & all 11 SEO/i18n HTML pages preserved intact', () => {
  const payload = buildPayload(ROOT);
  const keyFile = fs.readFileSync(path.join(ROOT, 'f4c8a9e2b7d14036958e2a1c6f3b0d94.txt'), 'utf8').trim();
  const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  const sitemapUrls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].trim());
  assert.equal(payload.key, keyFile);
  assert.equal(payload.urlList.length, 11);
  assert.deepEqual(payload.urlList, sitemapUrls);

  const rootPages = [
    'index.html', 'mending-villager-lowest-price.html', 'villager-curing-discount-1-21.html',
    'librarian-enchanted-book-price-chart.html', 'unbreaking-3-fortune-3-lowest-price.html',
    'enchanting-table-bookshelves-level-30.html', 'fletcher-stick-emerald-trade-calculator.html'
  ];
  const subPages = ['zh/index.html', 'ja/index.html', 'es/index.html', 'pt/index.html'];

  for (const rel of [...rootPages, ...subPages]) {
    const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const isSub = subPages.includes(rel);
    const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    assert.ok(h1 && h1[1].trim().length > 10 && !/loading/i.test(h1[1]), `Valid static <h1> in ${rel}`);
    assert.ok(html.includes('container-1bdbbdad6a2acc6546c24332c0c0223d'), `Ad slot preserved in ${rel}`);
    assert.ok(html.includes(isSub ? '../style.css' : 'style.css'), `CSS relative path in ${rel}`);
    if (rel.endsWith('index.html')) {
      assert.ok(html.includes(isSub ? '../app.js' : 'app.js'), `JS relative path in ${rel}`);
    }
  }
});
