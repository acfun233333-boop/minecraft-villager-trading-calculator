// Minecraft 1.21+ Villager Librarian Price, 1-Cure Cap & Bookshelf Calculator
(function () {
  const IS_ZH = (document.documentElement.lang || '').toLowerCase().startsWith('zh');
  const BOOKS = [{"id": "mending", "name": "Mending", "zh": "经验修补", "lvl": 1, "treasure": true, "biome": "Swamp (Rebalance)"}, {"id": "unbreaking3", "name": "Unbreaking III", "zh": "耐久 III", "lvl": 3, "treasure": false, "biome": "Any"}, {"id": "fortune3", "name": "Fortune III", "zh": "时运 III", "lvl": 3, "treasure": false, "biome": "Any"}, {"id": "silktouch", "name": "Silk Touch", "zh": "精准采集", "lvl": 1, "treasure": false, "biome": "Any"}, {"id": "efficiency5", "name": "Efficiency V", "zh": "效率 V", "lvl": 5, "treasure": false, "biome": "Any"}, {"id": "sharpness5", "name": "Sharpness V", "zh": "锋利 V", "lvl": 5, "treasure": false, "biome": "Any"}, {"id": "looting3", "name": "Looting III", "zh": "抢夺 III", "lvl": 3, "treasure": false, "biome": "Any"}, {"id": "protection4", "name": "Protection IV", "zh": "保护 IV", "lvl": 4, "treasure": false, "biome": "Any"}, {"id": "feather4", "name": "Feather Falling IV", "zh": "摔落缓冲 IV", "lvl": 4, "treasure": false, "biome": "Any"}, {"id": "power5", "name": "Power V", "zh": "力量 V", "lvl": 5, "treasure": false, "biome": "Any"}, {"id": "infinity", "name": "Infinity", "zh": "无限", "lvl": 1, "treasure": false, "biome": "Any"}, {"id": "frost2", "name": "Frost Walker II", "zh": "冰霜行者 II", "lvl": 2, "treasure": true, "biome": "Snowy"}, {"id": "depth3", "name": "Depth Strider III", "zh": "深海探索者 III", "lvl": 3, "treasure": false, "biome": "Any"}, {"id": "thorns3", "name": "Thorns III", "zh": "荆棘 III", "lvl": 3, "treasure": false, "biome": "Any"}, {"id": "sweeping3", "name": "Sweeping Edge III", "zh": "横扫之刃 III", "lvl": 3, "treasure": false, "biome": "Any"}, {"id": "fireaspect2", "name": "Fire Aspect II", "zh": "火焰附加 II", "lvl": 2, "treasure": false, "biome": "Any"}, {"id": "density5", "name": "Density V (1.21 Mace)", "zh": "致密 V（1.21 重锤）", "lvl": 5, "treasure": false, "biome": "Any"}, {"id": "breach4", "name": "Breach IV (1.21 Mace)", "zh": "破甲 IV（1.21 重锤）", "lvl": 4, "treasure": false, "biome": "Any"}];

  const sel = document.getElementById('bookSelect');
  const inRoll = document.getElementById('rollPrice');
  const btnCure = document.getElementById('togCure');
  const btnHero = document.getElementById('togHero');
  const inShelves = document.getElementById('shelfRange');
  if (!sel) return;

  let cured = true;
  let hero = false;

  BOOKS.forEach(b => {
    const o = document.createElement('option');
    o.value = b.id;
    o.textContent = IS_ZH ? `${b.zh} (${b.name})` : b.name;
    sel.appendChild(o);
  });
  sel.value = 'mending';

  function bookBounds(b) {
    let mn = 2 + 3 * b.lvl;
    let mx = 6 + 13 * b.lvl;
    if (b.treasure) { mn *= 2; mx *= 2; }
    return { mn: Math.min(64, mn), mx: Math.min(64, mx) };
  }

  function calcDiscount(basePrice) {
    // Post-1.20.2 / 1.21 exact rule: 1 zombie cure gives -20 emeralds on major_positive (book multiplier 0.2 * 100 = 20)
    // Hero of the Village I gives ~30% off
    let p = basePrice;
    if (cured) p = Math.max(1, p - 20);
    if (hero) p = Math.max(1, Math.floor(p * 0.7));
    return p;
  }

  function render() {
    const b = BOOKS.find(x => x.id === sel.value) || BOOKS[0];
    const { mn, mx } = bookBounds(b);
    const rolled = Math.max(1, Math.min(64, parseInt(inRoll.value || String(mn), 10)));

    btnCure.classList.toggle('active', cured);
    btnHero.classList.toggle('active', hero);

    const bestFinal = calcDiscount(mn);
    const yourFinal = calcDiscount(rolled);

    document.getElementById('resMin').textContent = `${mn} E → ${bestFinal} E`;
    document.getElementById('resSub').textContent = IS_ZH
      ? `你的报价 ${rolled} 绿宝石 → 折扣后 ${yourFinal} 绿宝石（区间 ${mn}–${mx} 绿宝石）`
      : `Your roll ${rolled}E → ${yourFinal}E after discounts (possible range: ${mn}–${mx}E)`;

    document.getElementById('stMin').textContent = mn + ' E';
    document.getElementById('stMax').textContent = mx + ' E';
    document.getElementById('stCured').textContent = Math.max(1, rolled - 20) + ' E';

    const elV = document.getElementById('verdictPill');
    const ratio = (rolled - mn) / Math.max(1, mx - mn);
    if (rolled <= mn + 2) {
      elV.className = 'verdict-pill v-god';
      elV.textContent = IS_ZH ? '🏆 极品神价！立刻锁定交易别拆讲台！' : '🏆 GOD ROLL! Lock this Librarian immediately!';
    } else if (ratio <= 0.35 || (cured && yourFinal === 1)) {
      elV.className = 'verdict-pill v-ok';
      elV.textContent = IS_ZH ? '✅ 优质好价（净化一次后性价比极高）' : '✅ Great Price — worth locking in!';
    } else {
      elV.className = 'verdict-pill v-bad';
      elV.textContent = IS_ZH ? `🔄 偏贵！建议拆讲台重刷（最低可刷到 ${mn} 绿宝石）` : `🔄 Overpriced! Break lectern & reroll (min is ${mn}E)`;
    }
  }

  function renderShelves() {
    if (!inShelves) return;
    const n = parseInt(inShelves.value, 10);
    // Exact Minecraft max slot-3 level for n bookshelves (0..15)
    const maxLvl = Math.min(30, n === 0 ? 8 : Math.floor(n * 2));
    document.getElementById('shelfVal').textContent = n;
    document.getElementById('shelfLvl').textContent = IS_ZH ? `最高附魔等级：Lv ${Math.max(8, maxLvl)}` : `Max Slot 3 Level: Lv ${Math.max(8, maxLvl)}`;
  }

  sel.addEventListener('change', () => {
    const b = BOOKS.find(x => x.id === sel.value) || BOOKS[0];
    inRoll.value = bookBounds(b).mn;
    render();
  });
  inRoll.addEventListener('input', render);
  btnCure.addEventListener('click', () => { cured = !cured; render(); });
  btnHero.addEventListener('click', () => { hero = !hero; render(); });
  if (inShelves) inShelves.addEventListener('input', renderShelves);

  render();
  renderShelves();
})();
