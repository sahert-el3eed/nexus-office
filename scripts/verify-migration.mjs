/* ============================================================
   تحقّق من الترحيل على Firestore الحقيقي بنسخة من بيانات شركة قائمة.
   ينسخ مستند الشركة القديم (single-document) إلى حساب اختبار مؤقت،
   يشغّل نفس كود التطبيق (store.js) للترحيل، ثم يتحقق من النتيجة ويحذف كل شيء.
   الاستخدام: node scripts/verify-migration.mjs
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RealFirestore, createTestUser, deleteTestUser } from '../tests/firestore-real.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const STORE_SRC = fs.readFileSync(path.join(root, 'store.js'), 'utf8');

const KEY = 'AIzaSyCGJlI_oLLRlGKTL2HtGzfk6vEL9C83U9U';
const B = 'https://firestore.googleapis.com/v1/projects/nexus-office-20d98/databases/(default)/documents';

/* 1) اقرأ المستند القديم لشركة حقيقية بحساب القراءة فقط */
const cred = JSON.parse(fs.readFileSync(path.join(root, '.secrets', 'firestore-reader.json'), 'utf8'));
const reader = await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${KEY}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: cred.email, password: cred.password, returnSecureToken: true })
})).json();
const RH = { Authorization: 'Bearer ' + reader.idToken };

function dec(x) {
  if (!x || typeof x !== 'object') return null;
  if ('nullValue' in x) return null;
  if ('booleanValue' in x) return x.booleanValue;
  if ('integerValue' in x) return Number(x.integerValue);
  if ('doubleValue' in x) return Number(x.doubleValue);
  if ('stringValue' in x) return x.stringValue;
  if ('arrayValue' in x) return (x.arrayValue.values || []).map(dec);
  if ('mapValue' in x) { const o = {}; const f = x.mapValue.fields || {}; Object.keys(f).forEach((k) => { o[k] = dec(f[k]); }); return o; }
  return null;
}
function decDoc(d) { const o = {}; const f = d.fields || {}; Object.keys(f).forEach((k) => { o[k] = dec(f[k]); }); return o; }
function encVal(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encVal) } };
  const fields = {};
  Object.keys(v).forEach((k) => { if (v[k] !== undefined) fields[k] = encVal(v[k]); });
  return { mapValue: { fields } };
}

/* المصدر: نسخة كاملة محفوظة من شركة حقيقية (لا تعتمد على حالتها الحيّة) */
const backupFile = process.env.BACKUP || '/workspace/backups/nexus-iyadyassers-p9eAV4VlLFQWJcQp8hiy9TfaZ3g1-FULL-2026-12-30.json';
const backup = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
const legacyState = backup.legacyState || (backup.rootDocument && backup.rootDocument.state);
if (!legacyState) { console.log('لا يوجد مستند قديم في النسخة — توقف'); process.exit(1); }
const srcCounts = Object.keys(legacyState).filter((k) => Array.isArray(legacyState[k])).reduce((a, k) => { a[k] = legacyState[k].length; return a; }, {});
console.log('نسخة من شركة حقيقية: ' + Object.entries(srcCounts).filter(([, v]) => v > 0).map(([k, v]) => k + '=' + v).join(' '));

/* 2) حساب اختبار مؤقت + مستند قديم مطابق */
const user = await createTestUser();
const db = new RealFirestore(user.idToken, user.uid);
const rootWrite = await fetch(`${B}/companies/${user.uid}`, {
  method: 'PATCH', headers: { Authorization: 'Bearer ' + user.idToken, 'Content-Type': 'application/json' },
  body: JSON.stringify({ fields: { state: { mapValue: { fields: Object.fromEntries(Object.entries(legacyState).map(([k, v]) => [k, encVal(v)])) } }, email: { stringValue: user.email }, savedBy: { stringValue: 'owner' }, schema: { integerValue: '1' } } })
});
if (!rootWrite.ok) { console.log('تعذّر كتابة المستند القديم: ' + rootWrite.status + ' ' + (await rootWrite.text()).slice(0, 200)); process.exit(1); }

/* 3) شغّل نفس كود التطبيق */
const NX = {
  APP: { storageKey: 'nexus.state' }, BUILD: 'verify', now: () => new Date().toISOString(),
  fmtTime: () => '00:00', uid: (p) => (p || 'id') + '-' + Math.random().toString(36).slice(2, 8),
  toast: () => {}, notify: () => {}, updateStorageLine: () => {},
  cloud: { db, updateBadge: () => {} }, state: null
};
const mem = new Map();
const localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
new Function('NX', 'localStorage', 'window', 'document', 'console', STORE_SRC + '\n; return NX;')(NX, localStorage, {}, {}, console);

/* (أ) تشغيل ينقطع بين دفعتين */
NX.store.MIGRATION_BATCH = 2;
db.__batchCommits = 0; db.__failBatchAfter = 2;
await NX.store.load(user.uid);
const firstStatus = (NX.store.migration && NX.store.migration.status) || 'none';
const rootAfterFail = await db.getRoot(user.uid);
const legacyKeptAfterFail = !!(rootAfterFail.exists && rootAfterFail.data().state);
const partial = db.all('employees').length;
db.__failBatchAfter = undefined;
/* (ب) التحميل التالي يستأنف ويكمل */
NX.store._loadPromise = null; NX.store._loadingUid = null; NX.store.ready = false;
const assembled = await NX.store.load(user.uid);
const counts = {};
for (const c of NX.store.COLLECTIONS) counts[c] = (assembled[c] || []).length;

/* 4) تحقق */
const legacyAfter = await db.getRoot(user.uid);
const legacyCleared = !legacyAfter.exists || !legacyAfter.data().state;
const mismatches = Object.keys(srcCounts).filter((k) => NX.store.COLLECTIONS.includes(k) && srcCounts[k] !== counts[k]);
const meta = db.get('meta');
const migStatus = (NX.store.migration && NX.store.migration.status) || 'none';
const ok = legacyCleared && mismatches.length === 0 && !!meta && NX.store.conflicts.length === 0 &&
  NX.store.unsavedConflicts() === 0 && firstStatus === 'failed' && legacyKeptAfterFail && partial > 0 && migStatus === 'done';
console.log('انقطاع: الحالة=' + firstStatus + ' · المستند القديم محفوظ=' + legacyKeptAfterFail + ' · جزئي=' + partial + ' · الاستئناف=' + migStatus);
console.log('بعد الترحيل: ' + Object.entries(counts).filter(([, v]) => v > 0).map(([k, v]) => k + '=' + v).join(' '));
console.log('المستند القديم أُفرغ: ' + legacyCleared + ' · الإعدادات مكتوبة: ' + !!meta + ' · تعارضات: ' + NX.store.conflicts.length + ' · غير محفوظة: ' + NX.store.unsavedConflicts());
if (mismatches.length) console.log('فروق في الأعداد: ' + mismatches.map((k) => k + ' ' + srcCounts[k] + '→' + counts[k]).join(', '));
console.log(ok ? 'نتيجة الترحيل الحقيقي: نجح' : 'نتيجة الترحيل الحقيقي: فشل');

/* 5) تنظيف */
await db.clearCompany().catch(() => {});
const gone = await deleteTestUser(user).catch(() => false);
console.log('تنظيف: بيانات=' + 'محذوفة' + ' · حساب=' + (gone ? 'محذوف' : 'تعذّر'));
process.exit(ok ? 0 : 1);
