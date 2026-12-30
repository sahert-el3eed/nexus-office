/* ============================================================
   تشغيل الاختبارات وتوليد tests/RESULTS.md من المخرجات الفعلية.
   الاستخدام: node scripts/test-report.mjs
   لا أرقام مكتوبة باليد: كل عدّاد يُقرأ من مخرجات التشغيل نفسه.
   ============================================================ */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const suite = path.join(root, 'tests', 'store.test.mjs');

function run(env) {
  const out = execFileSync(process.execPath, [suite], {
    cwd: root, encoding: 'utf8', env: Object.assign({}, process.env, env), maxBuffer: 32 * 1024 * 1024
  });
  const lines = out.split('\n');
  const pass = lines.filter((l) => l.startsWith('PASS')).length;
  const fail = lines.filter((l) => l.startsWith('FAIL')).length;
  const failed = lines.filter((l) => l.startsWith('FAIL')).map((l) => l.replace(/^FAIL — /, ''));
  return { pass, fail, total: pass + fail, failed, raw: out };
}

const sim = run({});
let real = { pass: 0, fail: 0, total: 0, failed: [], skipped: 'لم يُشغَّل' };
try { real = run({ NX_REAL: '1' }); } catch (e) { real.skipped = 'فشل التشغيل: ' + (e.message || '').slice(0, 120); }

const now = new Date().toISOString();
const buildMatch = fs.readFileSync(path.join(root, 'data.js'), 'utf8').match(/NX\.BUILD = '([^']+)'/);
const build = buildMatch ? buildMatch[1] : '?';
const md = [
  '# نتائج الاختبارات — NEXUS OFFICE ' + build,
  '',
  '> هذا الملف مُولَّد آليًا بواسطة `node scripts/test-report.mjs` — لا تُحرّره باليد.',
  '',
  '| التشغيل | ناجح | فاشل | الإجمالي |',
  '| --- | --- | --- | --- |',
  '| محاكاة دلالات معاملات Firestore | ' + sim.pass + ' | ' + sim.fail + ' | ' + sim.total + ' |',
  '| Firestore الحقيقي (حساب اختبار مؤقت) | ' + (real.skipped ? real.skipped : real.pass + ' | ' + real.fail + ' | ' + real.total) + ' |',
  '',
  'آخر تشغيل: ' + now,
  ''
].join('\n');
fs.writeFileSync(path.join(root, 'tests', 'RESULTS.md'), md);
console.log('simulated: ' + sim.pass + '/' + sim.total + (sim.fail ? ' FAIL: ' + sim.failed.join(' | ') : ''));
console.log('real: ' + (real.skipped ? real.skipped : real.pass + '/' + real.total + (real.fail ? ' FAIL: ' + real.failed.join(' | ') : '')));
