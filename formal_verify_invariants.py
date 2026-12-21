#!/usr/bin/env python3
"""
Formal Verification of Implicit Invariants for minecraft-villager-trading-calculator.

Combines:
  1. SymPy symbolic algebraic & inequality proofs
  2. Exact finite-domain & RNG-distribution exhaustion
  3. Live Node.js execution against real production modules (app.js, scripts/indexnow.js)
  4. Static cross-verification of all 11 SEO/i18n HTML pages, sitemap.xml, and key file
"""
from __future__ import annotations

import json
import math
import os
import re
import subprocess
import sys
from pathlib import Path

import sympy as sp

ROOT = Path(__file__).resolve().parent
APP_JS = ROOT / "app.js"
INDEXNOW_JS = ROOT / "scripts" / "indexnow.js"


def run_node_json(js_code: str) -> dict:
    proc = subprocess.run(
        ["node", "-e", js_code],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
    )
    return json.loads(proc.stdout)


def prove_i1_book_bounds(oracle: dict) -> str:
    """I1: SymPy proof + exhaustive oracle check of Librarian book price bounds & ordering."""
    l = sp.Symbol("l", integer=True, positive=True)
    raw_mn = 2 + 3 * l
    raw_mx = 6 + 13 * l
    # Symbolic proof: for all integer l >= 1, raw_mn >= 5 > 0 and raw_mx - raw_mn = 4 + 10*l >= 14 > 0
    diff = sp.simplify(raw_mx - raw_mn)
    assert sp.ask(sp.Q.positive(raw_mn)) is True
    assert sp.ask(sp.Q.positive(diff)) is True
    # Since min(64, .) and (*2) are order-preserving on R_+, 1 <= mn(l,t) <= mx(l,t) <= 64 and monotonic in l, t
    assert sp.ask(sp.Q.positive(sp.diff(raw_mn, l))) is True
    assert sp.ask(sp.Q.positive(sp.diff(raw_mx, l))) is True

    bounds = oracle["bounds"]
    for t in (0, 1):
        mult = 2 if t else 1
        prev_mn = prev_mx = 0
        for lvl in range(1, 65):
            got = bounds[f"{lvl}:{t}"]
            exp_mn = min(64, (2 + 3 * lvl) * mult)
            exp_mx = min(64, (6 + 13 * lvl) * mult)
            assert got["mn"] == exp_mn and got["mx"] == exp_mx, f"I1 mismatch at lvl={lvl}, t={t}: {got}"
            assert 1 <= got["mn"] <= got["mx"] <= 64
            assert got["mn"] >= prev_mn and got["mx"] >= prev_mx
            prev_mn, prev_mx = got["mn"], got["mx"]
            if t == 1:
                reg = bounds[f"{lvl}:0"]
                assert got["mn"] >= reg["mn"] and got["mx"] >= reg["mx"]
                if reg["mn"] <= 32:
                    assert got["mn"] == 2 * reg["mn"]
                if reg["mx"] <= 32:
                    assert got["mx"] == 2 * reg["mx"]

    # Verify all 18 production books match closed form
    for b in oracle["books"]:
        mult = 2 if b["treasure"] else 1
        assert b["mn"] == min(64, (2 + 3 * b["lvl"]) * mult)
        assert b["mx"] == min(64, (6 + 13 * b["lvl"]) * mult)
    return "SymPy symbolic positivity/monotonicity + 128/128 (lvl,treasure) + 18/18 BOOKS exact match"


def prove_i2_discount_bounds(oracle: dict) -> str:
    """I2: Discount clamping, non-expansion (1 <= d <= p <= 64), and identity."""
    p = sp.Symbol("p", integer=True, positive=True)
    # Symbolic identity: when cured=0, hero=0, offset=0 -> max(1, p) = p for p >= 1
    assert sp.simplify(p - 0 - 0) == p

    # Document pre-upgrade baseline counterexample (unclamped basePrice when !cured && !hero)
    assert oracle["baseline_ce_clamp"] == {"p0": 0, "p100": 100}

    disc = oracle["discounts"]
    for price in range(1, 65):
        assert disc[f"{price}:0:0"] == price, f"Identity violated at p={price}"
        for c in (0, 1):
            for h in (0, 1):
                val = disc[f"{price}:{c}:{h}"]
                assert isinstance(val, int) and 1 <= val <= price <= 64
    return "256/256 states satisfy 1 <= calcDiscount(p,c,h) <= p <= 64 & identity (fixed baseline unclamped 0/100)"


def prove_i3_mc121_special_prices(oracle: dict) -> str:
    """I3: Exact MC 1.21 Villager.updateSpecialPrices, float/int equivalence & Cure+Hero commutativity."""
    # Symbolic commutativity of additive specialPriceDiff: (p - dc) - dh == (p - dh) - dc
    p, dc, dh = sp.symbols("p dc dh", integer=True)
    assert sp.simplify((p - dc) - dh - ((p - dh) - dc)) == 0

    # Document pre-upgrade baseline counterexamples
    assert oracle["baseline_ce_hero"] == {"p4_old": 2, "p4_mc": 3, "p5_old": 3, "p5_mc": 4, "p11_old": 7, "p11_mc": 8}
    assert oracle["baseline_ce_stack"] == {"p23_old": 2, "p23_mc": 1, "p30_old": 7, "p30_mc": 1, "p64_old": 30, "p64_mc": 25}

    disc = oracle["discounts"]
    for price in range(1, 65):
        # Exact IEEE-754 floor(0.3*p) == floor(3*p/10) across [1..64]
        assert math.floor(price * 0.3) == (price * 3) // 10
        hero_off = max(1, (price * 3) // 10)
        for c in (0, 1):
            for h in (0, 1):
                cure_off = 20 if c else 0
                h_off = hero_off if h else 0
                expected_ch = max(1, price - cure_off - h_off)
                expected_hc = max(1, price - h_off - cure_off)
                assert expected_ch == expected_hc
                assert disc[f"{price}:{c}:{h}"] == expected_ch, f"MC 1.21 mismatch at p={price},c={c},h={h}"
    return "SymPy commutativity + 256/256 exact MC 1.21 match (fixed Hero rounding 55/64 & Cure+Hero stacking)"


def prove_i4_discount_monotonicity(oracle: dict) -> str:
    """I4: Price monotonicity, Lipschitz-1 continuity, discount dominance, and exact 1E thresholds."""
    # Symbolic proof of Lipschitz-1: for any integer p >= 1, floor(3*(p+1)/10) - floor(3*p/10) in {0, 1}
    # Write p = 10q + r, r in 0..9; check all 10 residue classes symbolically via SymPy
    q = sp.Symbol("q", integer=True, nonnegative=True)
    for r in range(10):
        f_p = sp.floor(sp.Rational(3, 10) * (10 * q + r))
        f_p1 = sp.floor(sp.Rational(3, 10) * (10 * q + r + 1))
        step = sp.simplify(f_p1 - f_p)
        assert step in (0, 1), f"Residue {r} gave step={step}"

    disc = oracle["discounts"]
    for c in (0, 1):
        for h in (0, 1):
            for price in range(1, 64):
                d0 = disc[f"{price}:{c}:{h}"]
                d1 = disc[f"{price + 1}:{c}:{h}"]
                assert d1 - d0 in (0, 1), f"Lipschitz-1 violated at p={price},c={c},h={h}: {d0}->{d1}"
    for price in range(1, 65):
        assert disc[f"{price}:1:0"] <= disc[f"{price}:0:0"]
        assert disc[f"{price}:0:1"] <= disc[f"{price}:0:0"]
        assert disc[f"{price}:1:1"] <= min(disc[f"{price}:1:0"], disc[f"{price}:0:1"])
        # Exact 1-emerald threshold laws
        assert (disc[f"{price}:1:0"] == 1) == (price <= 21)
        assert (disc[f"{price}:1:1"] == 1) == (price <= 30)
    # All 18 production books hit 1E after 1 cure at mn
    for b in oracle["books"]:
        assert b["mn"] <= 21 and disc[f"{b['mn']}:1:0"] == 1
    return "SymPy 10-residue Lipschitz-1 proof + 256/256 monotonicity/dominance + exact 1E thresholds (<=21, <=30)"


def prove_i5_bookshelf_formula(oracle: dict) -> str:
    """I5: Exact MC 1.21 EnchantmentHelper slot-3 max level over full RNG space + strict monotonicity."""
    # Symbolic proof: for n = 2k (even) and n = 2k+1 (odd) with 0 <= n <= 15:
    # maxBase(n) = 8 + n + floor(n/2) >= 2*n  <=>  8 + floor(n/2) >= n  <=>  n - floor(n/2) <= 8  <=>  ceil(n/2) <= 8
    # True for all n <= 16 (and exact equality at n=15: 8 + 15 + 7 = 30 = 2*15)!
    k = sp.Symbol("k", integer=True, nonnegative=True)
    even_step = sp.simplify((8 + (2 * k + 1) + k) - (8 + 2 * k + k))
    odd_step = sp.simplify((8 + (2 * k + 2) + (k + 1)) - (8 + (2 * k + 1) + k))
    assert even_step == 1 and odd_step == 2  # Strictly increasing!

    # Document pre-upgrade baseline counterexamples
    assert oracle["baseline_ce_shelf"] == {"n1_old": 8, "n1_mc": 9, "n4_old": 8, "n4_mc": 14, "n14_old": 28, "n14_mc": 29}

    shelves = oracle["shelves"]
    prev = 0
    for n in range(16):
        # Exhaust exact Minecraft RNG space: r1 in 0..7, r2 in 0..n
        rng_max = max(max(r1 + 1 + (n >> 1) + r2, 2 * n) for r1 in range(8) for r2 in range(n + 1))
        closed = 8 + n + (n >> 1)
        assert rng_max == closed, f"Formula mismatch at n={n}"
        got = shelves[str(n)]
        assert got == closed, f"Production app.js mismatch at n={n}: got={got}, expected={closed}"
        assert got > prev, f"Strict monotonicity failed at n={n}"
        prev = got
    assert shelves["0"] == 8 and shelves["15"] == 30
    assert shelves["-5"] == 8 and shelves["20"] == 30
    return "SymPy parity step proof (+1/+2) + 16/16 RNG-space exhaustion (fixed baseline errors on n=1..14)"


def prove_i6_input_sanitization(oracle: dict) -> str:
    """I6: Zero NaN/Infinity/-0/out-of-range/prototype-pollution leakage on adversarial inputs."""
    assert oracle["baseline_ce_nan"] == {"spaces_roll": None, "empty_shelf": None}
    for case in oracle["adversarial_results"]:
        assert isinstance(case["clamped"], int) and 1 <= case["clamped"] <= 64 and not case["neg_zero"]
        assert isinstance(case["disc"], int) and 1 <= case["disc"] <= 64
        assert isinstance(case["shelf"], int) and 8 <= case["shelf"] <= 30
        assert isinstance(case["rolled"], int) and 1 <= case["rolled"] <= 64
        assert isinstance(case["yourFinal"], int) and 1 <= case["yourFinal"] <= case["rolled"]
        assert case["verdict"] in ("god", "ok", "bad")
    for p in oracle["proto_results"]:
        assert p == "mending"
    return f"{len(oracle['adversarial_results'])} adversarial inputs + {len(oracle['proto_results'])} prototype keys sanitized with 0 NaN/leaks"


def prove_i7_verdict_invariants(oracle: dict) -> str:
    """I7: Exhaustive 4,608-state verdict monotonicity, optimality, zero-overpay & exact integer threshold."""
    rank = {"god": 2, "ok": 1, "bad": 0}
    books = oracle["books"]
    evals = oracle["all_evals"]
    assert len(evals) == 18 * 64 * 4

    # Verify exact integer threshold equivalence for all spans 1..64
    for span in range(1, 65):
        cap = (7 * span) // 20
        for d in range(span + 1):
            assert (d <= cap) == (20 * d <= 7 * span) == ((d / span) <= 0.35)

    for b in books:
        bid, mn, mx = b["id"], b["mn"], b["mx"]
        span = max(1, mx - mn)
        for c in (0, 1):
            for h in (0, 1):
                assert evals[f"{bid}:{mn}:{c}:{h}"]["verdict"] == "god"
                prev_rk = 2
                for rolled in range(1, 65):
                    e = evals[f"{bid}:{rolled}:{c}:{h}"]
                    rk = rank[e["verdict"]]
                    assert rk <= prev_rk, f"Non-monotonic verdict at {bid}:{rolled}:{c}:{h}"
                    prev_rk = rk
                    if c == 1 and e["yourFinal"] == 1:
                        assert rk >= 1, f"Zero-overpay violated at {bid}:{rolled}:{c}:{h}"
                    if c == 0:
                        assert rank[evals[f"{bid}:{rolled}:1:{h}"]["verdict"]] >= rk
                    if h == 0:
                        assert rank[evals[f"{bid}:{rolled}:{c}:1"]["verdict"]] >= rk
                    # Exact integer ratio match
                    exp_v = "god" if rolled <= mn + 2 else ("ok" if (20 * (rolled - mn) <= 7 * span or (c == 1 and e["yourFinal"] == 1)) else "bad")
                    assert e["verdict"] == exp_v
    return "4,608/4,608 states proved monotonic, optimal at mn, zero-overpay & exact integer-ratio equivalent"


def prove_i8_memo_idempotence(oracle: dict) -> str:
    """I8: ROLL_CACHE lazy memoization soundness, frozen immutability & representation idempotence."""
    assert oracle["memo_check"]["frozen_all"] is True
    assert oracle["memo_check"]["idempotent_all"] is True
    assert oracle["memo_check"]["total_checked"] == 4608
    return "4,608/4,608 cached results frozen, pointer-stable & invariant across int/string/padded inputs"


def prove_i9_html_seo_consistency(oracle: dict) -> str:
    """I9: All 11 HTML pages, table math, ad slots, relative paths, sitemap.xml & indexnow.js bijection."""
    book_by_name = {b["name"]: b for b in oracle["books"]}
    html_pages = [
        "index.html", "zh/index.html", "ja/index.html", "es/index.html", "pt/index.html",
        "mending-villager-lowest-price.html", "villager-curing-discount-1-21.html",
        "librarian-enchanted-book-price-chart.html", "unbreaking-3-fortune-3-lowest-price.html",
        "enchanting-table-bookshelves-level-30.html", "fletcher-stick-emerald-trade-calculator.html",
    ]
    row_re = re.compile(
        r"<tr><td><strong>([^<]+)</strong>[^<]*(?:<span[^>]*>[^<]*</span>)?</td><td>Lv (\d+)</td><td><strong>(\d+) E</strong></td><td>(\d+) E</td><td><span class=\"pill\">(\d+) E</span></td></tr>"
    )
    rows_verified = 0
    for rel in html_pages:
        txt = (ROOT / rel).read_text(encoding="utf-8")
        is_sub = "/" in rel
        h1 = re.search(r"<h1[^>]*>([\s\S]*?)</h1>", txt, re.I)
        assert h1 and len(h1.group(1).strip()) > 10 and "loading" not in h1.group(1).lower(), f"Bad H1 in {rel}"
        assert "container-1bdbbdad6a2acc6546c24332c0c0223d" in txt, f"Ad slot missing in {rel}"
        assert ("../style.css" if is_sub else "style.css") in txt, f"CSS path broken in {rel}"
        if rel.endswith("index.html"):
            assert ("../app.js" if is_sub else "app.js") in txt, f"JS path broken in {rel}"
        for name, lvl_s, mn_s, mx_s, cured_s in row_re.findall(txt):
            b = book_by_name[name]
            assert int(lvl_s) == b["lvl"] and int(mn_s) == b["mn"] and int(mx_s) == b["mx"] and int(cured_s) == b["curedMin"], (
                f"HTML table math mismatch in {rel} for {name}"
            )
            rows_verified += 1

    # Sitemap <-> indexnow.js bijection & key match
    key_txt = (ROOT / "f4c8a9e2b7d14036958e2a1c6f3b0d94.txt").read_text(encoding="utf-8").strip()
    sitemap_urls = [m.strip() for m in re.findall(r"<loc>([^<]+)</loc>", (ROOT / "sitemap.xml").read_text(encoding="utf-8"))]
    payload = oracle["indexnow_payload"]
    assert payload["key"] == key_txt
    assert payload["urlList"] == sitemap_urls and len(sitemap_urls) == 11
    return f"11/11 HTML pages, {rows_verified} static table rows, ad slots, paths & sitemap/IndexNow bijection verified"


def prove_i10_dom_xss_dirty_flag(oracle: dict) -> str:
    """I10: Zero innerHTML/eval usage, XSS resistance, single-batch DocumentFragment & dirty-flag zero-write idempotence."""
    src = APP_JS.read_text(encoding="utf-8")
    for forbidden in ("innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval(", "new Function"):
        assert forbidden not in src, f"Forbidden sink {forbidden} found in app.js"
    dom = oracle["dom_check"]
    assert dom["init_appends"] == 1
    assert dom["repeat_queries"] == 0 and dom["repeat_writes"] == 0
    assert dom["padded_writes"] == 0
    assert dom["xss_safe"] is True
    assert dom["zh_ok"] is True
    return "0 unsafe HTML sinks, 1 DocumentFragment append, 0 queries & 0 writes on repeat/normalized renders"


def collect_node_oracle() -> dict:
    js = r"""
const app = require('./app.js');
const { buildPayload } = require('./scripts/indexnow.js');

// Bounds over lvl 1..64 x treasure 0..1
const bounds = {};
for (let lvl = 1; lvl <= 64; lvl++) {
  for (const t of [0, 1]) bounds[`${lvl}:${t}`] = app.bookBounds(lvl, !!t);
}

// Discounts over p 1..64 x cured 0..1 x hero 0..1
const discounts = {};
for (let p = 1; p <= 64; p++) {
  for (const c of [0, 1]) {
    for (const h of [0, 1]) discounts[`${p}:${c}:${h}`] = app.calcDiscount(p, !!c, !!h);
  }
}

// Shelves over -5, 0..15, 20
const shelves = {};
for (const n of [-5, ...Array.from({length: 16}, (_, i) => i), 20]) {
  shelves[String(n)] = app.maxBookshelfLevel(n);
}

// All 4,608 evaluateRoll states + memoization checks
const all_evals = {};
let frozen_all = true, idempotent_all = true, total_checked = 0;
for (const b of app.BOOKS) {
  for (let rolled = 1; rolled <= 64; rolled++) {
    for (const c of [0, 1]) {
      for (const h of [0, 1]) {
        const r = app.evaluateRoll(b.id, rolled, !!c, !!h);
        if (!Object.isFrozen(r)) frozen_all = false;
        if (app.evaluateRoll(b.id, String(rolled), !!c, !!h) !== r) idempotent_all = false;
        if (app.evaluateRoll(b.id, ` ${rolled} `, !!c, !!h) !== r) idempotent_all = false;
        all_evals[`${b.id}:${rolled}:${c}:${h}`] = { yourFinal: r.yourFinal, bestFinal: r.bestFinal, curedPrice: r.curedPrice, verdict: r.verdict };
        total_checked++;
      }
    }
  }
}

// Adversarial & prototype pollution checks
const advInputs = ['', ' ', '   ', '-', 'abc', 'NaN', 'Infinity', NaN, Infinity, -Infinity, -0, 0, -1, 65, 1e15, -1e15, 12.9, '-5', ' 5', '5 ', null, undefined, true, false, {}, [], '<script>alert(1)</script>', '经验修补'];
const adversarial_results = advInputs.map((v) => {
  const clamped = app.clampInt(v, 1, 64, 10);
  const disc = app.calcDiscount(v, true, true);
  const shelf = app.maxBookshelfLevel(v);
  const ev = app.evaluateRoll('mending', v, true, false);
  return { clamped, neg_zero: Object.is(clamped, -0), disc, shelf, rolled: ev.rolled, yourFinal: ev.yourFinal, verdict: ev.verdict };
});
const proto_results = ['__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty', '', null, undefined, 123, { id: 'toString' }].map((k) => app.getBook(k).id);

// DOM XSS & dirty-flag test
function mockDoc(lang) {
  let writes = 0, queries = 0, appends = 0;
  const nodes = Object.create(null);
  const mk = (id, val = '') => {
    let _t = '', _c = '';
    const ls = {};
    return {
      id, value: val, children: [],
      get textContent() { return _t; }, set textContent(v) { writes++; _t = String(v); },
      get className() { return _c; }, set className(v) { writes++; _c = String(v); },
      set innerHTML(_) { throw new Error('innerHTML forbidden'); },
      classList: { toggle() { writes++; } },
      appendChild(ch) { appends++; if (ch && ch._f) this.children.push(...ch.children); else this.children.push(ch); },
      addEventListener(e, fn) { ls[e] = fn; }
    };
  };
  for (const id of ['bookSelect','rollPrice','togCure','togHero','resMin','resSub','stMin','stMax','stCured','verdictPill','shelfRange','shelfVal','shelfLvl']) {
    nodes[id] = mk(id, id === 'rollPrice' ? '10' : id === 'shelfRange' ? '15' : '');
  }
  return {
    documentElement: { lang },
    getElementById(id) { queries++; return nodes[id] || null; },
    createElement() { return { value: '', textContent: '' }; },
    createDocumentFragment() { return { _f: true, children: [], appendChild(c) { this.children.push(c); } }; },
    nodes, stats: () => ({ writes, queries, appends }), reset: () => { writes = 0; queries = 0; appends = 0; }
  };
}
const doc = mockDoc('en');
const ui = app.initDOM(doc);
const init_appends = doc.stats().appends;
doc.reset();
ui.render(); ui.renderShelves();
const rep = doc.stats();
doc.nodes.rollPrice.value = ' 10 ';
ui.render();
const padded_writes = doc.stats().writes;
doc.nodes.bookSelect.value = '<script>alert(1)</script>';
doc.nodes.rollPrice.value = '<img src=x onerror=alert(1)>';
doc.nodes.shelfRange.value = '   ';
ui.render(); ui.renderShelves();
const xss_safe = !doc.nodes.resSub.textContent.includes('<') && !doc.nodes.resSub.textContent.includes('NaN') && !doc.nodes.shelfLvl.textContent.includes('NaN');
const zhDoc = mockDoc('zh-CN');
app.initDOM(zhDoc);
const zh_ok = zhDoc.nodes.resSub.textContent.includes('绿宝石') && zhDoc.nodes.shelfLvl.textContent.includes('Lv 30');

// Re-verify pre-upgrade baseline counterexamples (verbatim old formulas)
const oldDisc = (p, c, h) => { let x = p; if (c) x = Math.max(1, x - 20); if (h) x = Math.max(1, Math.floor(x * 0.7)); return x; };
const oldShelf = (n) => Math.max(8, Math.min(30, n === 0 ? 8 : Math.floor(n * 2)));
const oldRollSpaces = Math.max(1, Math.min(64, parseInt('   ' || '10', 10)));
const oldShelfEmpty = parseInt('', 10);

console.log(JSON.stringify({
  books: app.BOOKS,
  bounds,
  discounts,
  shelves,
  all_evals,
  memo_check: { frozen_all, idempotent_all, total_checked },
  adversarial_results,
  proto_results,
  indexnow_payload: buildPayload(),
  dom_check: { init_appends, repeat_queries: rep.queries, repeat_writes: rep.writes, padded_writes, xss_safe, zh_ok },
  baseline_ce_clamp: { p0: oldDisc(0, false, false), p100: oldDisc(100, false, false) },
  baseline_ce_hero: { p4_old: oldDisc(4, false, true), p4_mc: 3, p5_old: oldDisc(5, false, true), p5_mc: 4, p11_old: oldDisc(11, false, true), p11_mc: 8 },
  baseline_ce_stack: { p23_old: oldDisc(23, true, true), p23_mc: 1, p30_old: oldDisc(30, true, true), p30_mc: 1, p64_old: oldDisc(64, true, true), p64_mc: 25 },
  baseline_ce_shelf: { n1_old: oldShelf(1), n1_mc: 9, n4_old: oldShelf(4), n4_mc: 14, n14_old: oldShelf(14), n14_mc: 29 },
  baseline_ce_nan: { spaces_roll: Number.isNaN(oldRollSpaces) ? null : oldRollSpaces, empty_shelf: Number.isNaN(oldShelfEmpty) ? null : oldShelfEmpty }
}));
"""
    return run_node_json(js)


def main() -> int:
    oracle = collect_node_oracle()
    invariants = [
        ("I1", "Book Bounds Ordering, Level Monotonicity & Treasure Dominance", prove_i1_book_bounds),
        ("I2", "Discount Clamping, Non-Expansion & Identity", prove_i2_discount_bounds),
        ("I3", "Exact MC 1.21 Villager.updateSpecialPrices & Cure+Hero Commutativity", prove_i3_mc121_special_prices),
        ("I4", "Discount Monotonicity, Lipschitz-1 & Exact 1E Thresholds", prove_i4_discount_monotonicity),
        ("I5", "Exact MC 1.21 Enchanting Table Slot-3 Max & Strict Monotonicity", prove_i5_bookshelf_formula),
        ("I6", "Total Input Sanitization & Prototype-Pollution Safety", prove_i6_input_sanitization),
        ("I7", "Exhaustive 4,608-State Verdict Monotonicity, Optimality & Integer Ratio", prove_i7_verdict_invariants),
        ("I8", "ROLL_CACHE Frozen Memoization Soundness & Idempotence", prove_i8_memo_idempotence),
        ("I9", "11-Page SEO/HTML Table Math, Ad Slots & Sitemap/IndexNow Bijection", prove_i9_html_seo_consistency),
        ("I10", "XSS-Free DOM Rendering, DocumentFragment & Dirty-Flag Zero-Write", prove_i10_dom_xss_dirty_flag),
    ]

    passed = 0
    print("=== Formal Verification: minecraft-villager-trading-calculator ===")
    for code, title, fn in invariants:
        try:
            detail = fn(oracle)
            passed += 1
            print(f"[PROVED] {code}: {title}")
            print(f"         -> {detail}")
        except AssertionError as exc:
            print(f"[FAILED] {code}: {title} -> {exc}")

    print(f"\nSummary: {passed}/{len(invariants)} invariants PROVED.")
    return 0 if passed == len(invariants) else 1


if __name__ == "__main__":
    sys.exit(main())
