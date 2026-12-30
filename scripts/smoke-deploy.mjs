/* ============================================================
   فحص النشر الحقيقي — يفشل إذا اختلف أحد أرقام الإصدار الأربعة:
   سلاسل استعلام الأصول في index.html، والختم الظاهر في الصفحة،
   وNX.BUILD في data.js، وNX.store.VERSION في store.js.
   ويطبع القيم الأربع دائمًا حتى يكون الفشل واضحًا.
   الاستخدام: node scripts/smoke-deploy.mjs [url]
   ============================================================ */
const base = (process.argv[2] || 'https://sahert-el3eed.github.io/nexus-office/').replace(/\/*$/, '/');
const bust = () => 'cb=' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);

async function text(path) {
  const u = new URL(path, base).href;
  const r = await fetch(u + (u.includes('?') ? '&' : '?') + bust(), { cache: 'no-store' });
  if (!r.ok) throw new Error(u + ' → HTTP ' + r.status);
  return { body: await r.text(), url: u };
}

const html = (await text('index.html')).body;

const qs = [...new Set([...html.matchAll(/(?:src|href)="[^"?]+\?v=([^"&]+)/g)].map((m) => m[1]))];
const stamps = [...new Set([...html.matchAll(/الإصدار\s+([0-9]+\.[0-9]+\.[0-9]+)/g)].map((m) => m[1]))];
const assets = [...new Set([...html.matchAll(/(?:src|href)="([^"?]+\.(?:js|css))(?:\?v=[^"]*)?"/g)].map((m) => m[1]))];

const dataBody = (await text('data.js')).body;
const storeBody = (await text('store.js')).body;
const build = (dataBody.match(/NX\.BUILD\s*=\s*'([^']+)'/) || [])[1] || null;
const storeVer = (storeBody.match(/NX\.store\.VERSION\s*=\s*'([^']+)'/) || [])[1] || null;
const hasSubstantive = /NX\.store\.substantive\s*=/.test(storeBody);
/* نصوص إصدار أخرى كانت تتخلّف: تعليق رأس store.js ورأس README */
const storeHeader = (storeBody.match(/—\s*([0-9]+\.[0-9]+\.[0-9]+)\s*\n/) || [])[1] || null;
let readmeVer = null;
try {
  const r = await fetch('https://raw.githubusercontent.com/sahert-el3eed/nexus-office/main/README.md?cb=' + bust(), { cache: 'no-store' });
  readmeVer = r.ok ? (((await r.text()).match(/1\.[0-9]+\.[0-9]+/) || [])[0] || null) : null;
} catch (e) { readmeVer = null; }

const missing = [];
for (const a of assets) {
  const r = await fetch(new URL(a, base).href + '?' + bust(), { cache: 'no-store' });
  if (!r.ok) missing.push(a + ' (' + r.status + ')');
}

const qsSet = [...new Set(qs)];
const rows = [
  ['سلاسل استعلام الأصول', qsSet.join(' , ') || '(لا شيء)'],
  ['الختم الظاهر في الصفحة', stamps.join(' , ') || '(لا شيء)'],
  ['data.js NX.BUILD', build || '(غير موجود)'],
  ['store.js NX.store.VERSION', storeVer || '(غير موجود)'],
  ['رأس store.js', storeHeader || '(غير موجود)'],
  ['رأس README.md', readmeVer || '(غير موجود)']
];
console.log('smoke-deploy — ' + base);
rows.forEach(([k, v]) => console.log('  ' + k.padEnd(26) + ': ' + v));
console.log('  ' + 'كود store.js الحالي'.padEnd(24) + ': ' + (hasSubstantive ? 'نعم (substantive موجود)' : 'لا — نسخة قديمة'));
console.log('  ' + 'أصول مفقودة'.padEnd(26) + ': ' + (missing.length ? missing.join(', ') : 'لا شيء'));

const problems = [];
if (qsSet.length !== 1) problems.push('سلاسل الاستعلام غير متساوية: ' + qsSet.join(' , '));
if (stamps.length !== 1) problems.push('الختم الظاهر غير متساوٍ: ' + stamps.join(' , '));
if (!build) problems.push('NX.BUILD غير موجود في data.js');
if (!storeVer) problems.push('NX.store.VERSION غير موجود في store.js');
const vals = new Set([...qsSet, ...stamps, build, storeVer, storeHeader, readmeVer].filter(Boolean));
if (vals.size !== 1) problems.push('القيم مختلفة: ' + [...vals].join(' , '));
if (!hasSubstantive) problems.push('store.js المنشور لا يحتوي الكود الحالي');
if (missing.length) problems.push('أصول مفقودة: ' + missing.join(', '));

if (problems.length) {
  console.log('FAIL — ' + problems.join(' | '));
  process.exit(1);
}
console.log('PASS — الأربعة متطابقة على ' + [...vals][0] + ' والصفحة تخدم الكود الحالي');
