// Minecraft 1.21+ Villager Librarian Price, 1-Cure Cap & Bookshelf Calculator
(function () {
  const clampInt = (v, lo, hi, fb) => {
    let n = typeof v === 'number' ? v : NaN;
    if (typeof v === 'string' && v.length) {
      const a = v.charCodeAt(0) - 48, b = v.length === 2 ? v.charCodeAt(1) - 48 : -1;
      n = v.length === 1 && a >= 0 && a <= 9 ? a : (a >= 0 && a <= 9 && b >= 0 && b <= 9 ? a * 10 + b : (v.trim() ? Number(v) : NaN));
    }
    return !Number.isFinite(n) ? fb : n <= lo ? lo : n >= hi ? hi : Math.trunc(n) || 0;
  };

  // Exact MC 1.21 O(1) rules: 1 cure = -20E; Hero I = -max(1, floor(0.3*base)) additive; slot-3 max = 8+n+(n>>1)
  const bookBounds = (b, tr) => {
    const o = b != null && typeof b === 'object', l = clampInt(o ? b.lvl : b, 1, 64, 1), m = (o ? b.treasure : tr) ? 2 : 1;
    return { mn: Math.min(64, (2 + 3 * l) * m), mx: Math.min(64, (6 + 13 * l) * m) };
  };
  const calcDiscount = (p, cured, hero) => {
    const n = clampInt(p, 1, 64, 1), d = n - (cured ? 20 : 0) - (hero ? (((n * 3) / 10) | 0) || 1 : 0);
    return d < 1 ? 1 : d;
  };
  const maxBookshelfLevel = (s) => { const n = clampInt(s, 0, 15, 0); return 8 + n + (n >> 1); };

  const BOOK_MAP = new Map();
  const BOOKS = (
    'mending|Mending|经验修补|1|1;unbreaking3|Unbreaking III|耐久 III|3;fortune3|Fortune III|时运 III|3;silktouch|Silk Touch|精准采集|1;efficiency5|Efficiency V|效率 V|5;sharpness5|Sharpness V|锋利 V|5;' +
    'looting3|Looting III|抢夺 III|3;protection4|Protection IV|保护 IV|4;feather4|Feather Falling IV|摔落缓冲 IV|4;power5|Power V|力量 V|5;infinity|Infinity|无限|1;frost2|Frost Walker II|冰霜行者 II|2|1;' +
    'depth3|Depth Strider III|深海探索者 III|3;thorns3|Thorns III|荆棘 III|3;sweeping3|Sweeping Edge III|横扫之刃 III|3;fireaspect2|Fire Aspect II|火焰附加 II|2;density5|Density V (1.21 Mace)|致密 V（1.21 重锤）|5;breach4|Breach IV (1.21 Mace)|破甲 IV（1.21 重锤）|4'
  ).split(';').map((row, idx) => {
    const [id, name, zh, l, tr] = row.split('|'), lvl = +l, treasure = !!tr, { mn, mx } = bookBounds(lvl, treasure);
    const rec = Object.freeze({ idx, id, name, zh, lvl, treasure, mn, mx, godCap: mn + 2, okCap: mn + ((7 * Math.max(1, mx - mn)) / 20 | 0), curedMin: Math.max(1, mn - 20) });
    BOOK_MAP.set(id, rec);
    return rec;
  });

  const ROLL_CACHE = new Array(BOOKS.length * 256);
  const getBook = (id) => (typeof id === 'string' ? BOOK_MAP.get(id) : id && BOOK_MAP.get(id.id)) || BOOKS[0];
  const evaluateRoll = (bookId, rawRoll, cured = true, hero = false) => {
    const b = getBook(bookId), rolled = clampInt(rawRoll, 1, 64, b.mn);
    const slot = (b.idx << 8) | ((rolled - 1) << 2) | (cured ? 2 : 0) | (hero ? 1 : 0);
    let res = ROLL_CACHE[slot];
    if (!res) {
      const bestFinal = calcDiscount(b.mn, cured, hero), yourFinal = calcDiscount(rolled, cured, hero);
      const verdict = rolled <= b.godCap ? 'god' : (rolled <= b.okCap || (cured && yourFinal === 1)) ? 'ok' : 'bad';
      res = ROLL_CACHE[slot] = Object.freeze({ book: b, mn: b.mn, mx: b.mx, rolled, bestFinal, yourFinal, curedPrice: Math.max(1, rolled - 20), verdict });
    }
    return res;
  };

  const VERDICT_UI = {
    god: ['v-god', '🏆 GOD ROLL! Lock this Librarian immediately!', '🏆 极品神价！立刻锁定交易别拆讲台！'],
    ok:  ['v-ok',  '✅ Great Price — worth locking in!', '✅ 优质好价（净化一次后性价比极高）'],
    bad: ['v-bad', '🔄 Overpriced! Break lectern & reroll (min is {m}E)', '🔄 偏贵！建议拆讲台重刷（最低可刷到 {m} 绿宝石）']
  };

  function initDOM(doc) {
    const [sel, roll, bCure, bHero, rMin, rSub, sMin, sMax, sCure, pill, sRng, sVal, sLvl] =
      'bookSelect,rollPrice,togCure,togHero,resMin,resSub,stMin,stMax,stCured,verdictPill,shelfRange,shelfVal,shelfLvl'.split(',').map((id) => doc.getElementById(id));
    if (!sel) return null;
    const zh = ((doc.documentElement && doc.documentElement.lang) || '').toLowerCase().startsWith('zh');
    const frag = doc.createDocumentFragment();
    for (const b of BOOKS) { const o = doc.createElement('option'); o.value = b.id; o.textContent = zh ? `${b.zh} (${b.name})` : b.name; frag.appendChild(o); }
    sel.appendChild(frag); sel.value = 'mending';
    let cured = true, hero = false, lastId = '', lastRaw = null, lastF = -1, lastR = null, lastSRaw = null, lastS = -1;
    const syncBtns = () => { bCure.classList.toggle('active', cured); bHero.classList.toggle('active', hero); };
    const render = () => {
      const id = sel.value, raw = roll.value, f = (cured ? 2 : 0) | (hero ? 1 : 0);
      if (id === lastId && raw === lastRaw && f === lastF) return lastR;
      lastId = id; lastRaw = raw; lastF = f;
      const r = evaluateRoll(id, raw, cured, hero);
      if (r === lastR) return r;
      lastR = r;
      rMin.textContent = `${r.mn} E → ${r.bestFinal} E`;
      rSub.textContent = zh ? `你的报价 ${r.rolled} 绿宝石 → 折扣后 ${r.yourFinal} 绿宝石（区间 ${r.mn}–${r.mx} 绿宝石）` : `Your roll ${r.rolled}E → ${r.yourFinal}E after discounts (possible range: ${r.mn}–${r.mx}E)`;
      sMin.textContent = `${r.mn} E`; sMax.textContent = `${r.mx} E`; sCure.textContent = `${r.curedPrice} E`;
      const [cls, en, cn] = VERDICT_UI[r.verdict];
      pill.className = `verdict-pill ${cls}`; pill.textContent = (zh ? cn : en).replace('{m}', r.mn);
      return r;
    };
    const renderShelves = () => {
      if (!sRng || sRng.value === lastSRaw) return lastS < 0 ? 0 : maxBookshelfLevel(lastS);
      const n = clampInt(lastSRaw = sRng.value, 0, 15, 0), lvl = maxBookshelfLevel(n);
      if (n !== lastS) { lastS = n; sVal.textContent = String(n); sLvl.textContent = `${zh ? '最高附魔等级：' : 'Max Slot 3 Level: '}Lv ${lvl}`; }
      return lvl;
    };
    sel.addEventListener('change', () => { roll.value = String(getBook(sel.value).mn); render(); });
    roll.addEventListener('input', render);
    bCure.addEventListener('click', () => { cured = !cured; syncBtns(); render(); });
    bHero.addEventListener('click', () => { hero = !hero; syncBtns(); render(); });
    if (sRng) sRng.addEventListener('input', renderShelves);
    syncBtns(); render(); renderShelves();
    return { render, renderShelves };
  }

  if (typeof document !== 'undefined') initDOM(document);
  if (typeof module !== 'undefined' && module.exports) module.exports = { BOOKS, BOOK_MAP, clampInt, bookBounds, calcDiscount, maxBookshelfLevel, getBook, evaluateRoll, initDOM };
})();
