const fs = require('fs'), path = require('path');
const HOST = 'acfun233333-boop.github.io', BASE = `https://${HOST}/minecraft-villager-trading-calculator/`;
function buildPayload(root = path.resolve(__dirname, '..')) {
  const key = fs.readFileSync(path.join(root, 'f4c8a9e2b7d14036958e2a1c6f3b0d94.txt'), 'utf8').trim();
  const urlList = [...fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
  return { host: HOST, key, keyLocation: `${BASE}${key}.txt`, urlList };
}
if (require.main === module) fetch('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(buildPayload()) }).then((r) => console.log('IndexNow HTTP', r.status));
module.exports = { buildPayload };
