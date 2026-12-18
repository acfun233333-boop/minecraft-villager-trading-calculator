const urls = [
  "https://acfun233333-boop.github.io/minecraft-villager-trading-calculator/",
  "https://acfun233333-boop.github.io/minecraft-villager-trading-calculator/zh/",
  "https://acfun233333-boop.github.io/minecraft-villager-trading-calculator/ja/",
  "https://acfun233333-boop.github.io/minecraft-villager-trading-calculator/es/",
  "https://acfun233333-boop.github.io/minecraft-villager-trading-calculator/pt/",
  "https://acfun233333-boop.github.io/minecraft-villager-trading-calculator/mending-villager-lowest-price.html",
  "https://acfun233333-boop.github.io/minecraft-villager-trading-calculator/villager-curing-discount-1-21.html",
  "https://acfun233333-boop.github.io/minecraft-villager-trading-calculator/librarian-enchanted-book-price-chart.html",
  "https://acfun233333-boop.github.io/minecraft-villager-trading-calculator/unbreaking-3-fortune-3-lowest-price.html",
  "https://acfun233333-boop.github.io/minecraft-villager-trading-calculator/enchanting-table-bookshelves-level-30.html",
  "https://acfun233333-boop.github.io/minecraft-villager-trading-calculator/fletcher-stick-emerald-trade-calculator.html"
];
fetch("https://api.indexnow.org/indexnow", { method:"POST", headers:{"Content-Type":"application/json; charset=utf-8"}, body: JSON.stringify({host:"acfun233333-boop.github.io",key:"f4c8a9e2b7d14036958e2a1c6f3b0d94",keyLocation:"https://acfun233333-boop.github.io/minecraft-villager-trading-calculator/f4c8a9e2b7d14036958e2a1c6f3b0d94.txt",urlList:urls}) }).then(r=>console.log("IndexNow HTTP",r.status));
