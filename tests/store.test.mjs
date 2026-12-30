/* ============================================================
   اختبارات طبقة البيانات — NEXUS OFFICE 1.7.0
   تُشغَّل بـ: node tests/store.test.mjs
   تغطي السيناريوهات السبعة المطلوبة على قاعدة Firestore وهمية.
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORE_SRC = fs.readFileSync(path.join(__dirname, '..', 'store.js'), 'utf8');

const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- Firestore وهمي ---------- */
function makeDb(opts = {}) {
  const data = new Map();          // "path" -> object
  const listeners = [];            // {prefix, cb}
  const seg = (k) => k.split('/');

  const db = {
    __failNextWrites: 0,
    __delay: opts.delay || 0,
    __reads: 0,
    __writes: 0,
    __uid: null,
    data,
    failNext(n = 1) { db.__failNextWrites += n; },
    _maybeFail() {
      if (db.__failNextWrites > 0) { db.__failNextWrites--; return Promise.reject(Object.assign(new Error('network lost'), { code: 'unavailable' })); }
      return null;
    },
    _key(col, id) { return 'companies/' + db.__uid + '/' + col + '/' + id; },
    seed(col, id, obj) { data.set(db._key(col, id), clone(obj)); },
    get(col, id) { return data.get(db._key(col, id)); },
    all(col) {
      const p = 'companies/' + db.__uid + '/' + col + '/';
      return [...data.entries()].filter(([k]) => k.startsWith(p) && seg(k).length === seg(p).length).map(([, v]) => clone(v));
    },
    pushRemote(col, id, obj) {
      const key = db._key(col, id);
      if (obj === null) data.delete(key); else data.set(key, clone(obj));
      listeners.filter((l) => key.startsWith(l.prefix + '/')).forEach((l) => l.cb(id, obj === null ? null : clone(obj)));
    }
  };

  function docAt(key) {
    return {
      __key: key,
      get() {
        return Promise.resolve().then(() => {
          db.__reads++;
          const v = data.get(key);
          return { exists: v !== undefined, data: () => clone(v) };
        });
      },
      set(obj) {
        return Promise.resolve().then(() => {
          const f = db._maybeFail(); if (f) return f;
          return sleep(db.__delay).then(() => { db.__writes++; data.set(key, clone(obj)); return true; });
        });
      },
      delete() {
        return Promise.resolve().then(() => {
          const f = db._maybeFail(); if (f) return f;
          db.__writes++; data.delete(key); return true;
        });
      },
      collection(sub) { return collectionAt(key + '/' + sub); }
    };
  }

  function collectionAt(prefix) {
    return {
      doc(id) { return docAt(prefix + '/' + id); },
      get() {
        const docs = [...data.entries()]
          .filter(([k]) => k.startsWith(prefix + '/') && seg(k).length === seg(prefix).length + 1)
          .map(([k, v]) => ({ id: seg(k).pop(), data: () => clone(v) }));
        return Promise.resolve({ docs });
      },
      onSnapshot(cb) {
        const entry = { prefix, cb: (id, obj) => cb({
          docChanges: () => [{ type: obj === null ? 'removed' : 'modified', doc: { id, data: () => clone(obj) } }]
        }) };
        listeners.push(entry);
        return () => { const i = listeners.indexOf(entry); if (i >= 0) listeners.splice(i, 1); };
      }
    };
  }

  db.collection = (name) => collectionAt(name);
  db.batch = () => {
    const ops = [];
    return {
      set(ref, obj) { ops.push({ ref, obj }); },
      delete(ref) { ops.push({ ref, del: true }); },
      commit() {
        return Promise.resolve().then(() => {
          const f = db._maybeFail(); if (f) return f;
          ops.forEach((o) => { if (o.del) data.delete(o.ref.__key); else data.set(o.ref.__key, clone(o.obj)); });
          return true;
        });
      }
    };
  };
  return db;
}

/* ---------- localStorage وهمي دائم ---------- */
function makeStorage(seed = {}) {
  const m = new Map(Object.entries(seed));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    clear: () => m.clear(),
    dump: () => Object.fromEntries(m)
  };
}

/* ---------- تحميل store.js في بيئة معزولة ---------- */
function makeSandbox(db, storage, opts = {}) {
  const NX = {
    APP: { storageKey: 'nexus.state' },
    BUILD: 'test',
    now: () => new Date().toISOString(),
    fmtTime: () => '00:00',
    uid: (p) => (p || 'id') + '-' + Math.random().toString(36).slice(2, 9),
    toast: () => {},
    notify: () => {},
    updateStorageLine: () => {},
    cloud: { db, updateBadge: () => {} },
    state: null
  };
  const sandbox = { NX, localStorage: storage, window: {}, document: {}, console };
  const fn = new Function('NX', 'localStorage', 'window', 'document', 'console', STORE_SRC + '\n; return NX;');
  fn(sandbox.NX, sandbox.localStorage, sandbox.window, sandbox.document, console);
  sandbox.NX.__flushAll = async () => {
    for (let i = 0; i < 12; i++) {
      await sandbox.NX.store.flush();
      if (sandbox.NX.store.status === 'synced' && !sandbox.NX.store._writing && !sandbox.NX.store._dirty) return true;
      await sleep(5);
    }
    return sandbox.NX.store.status === 'synced';
  };
  return sandbox.NX;
}

function stateWith(ownerUid, extra = {}) {
  return Object.assign({
    schema: 1,
    owner: { name: 'إياد', uid: ownerUid, email: 'x@y.z' },
    settings: { reportHour: '12:00' },
    director: { name: 'حازم' },
    employees: [], tasks: [], projects: [], meetings: [], messages: [], reports: [],
    xpTx: [], approvals: [], knowledge: [], activity: [], notifications: [], problems: [],
    ideas: [], ideaEvals: [], devPlans: [], promotions: [], evaluations: [], channels: []
  }, extra);
}

/* ---------- عدّاد النتائج ---------- */
const results = [];
function check(name, cond, detail) {
  results.push({ name, pass: !!cond, detail: detail || '' });
  console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name + (detail ? ' (' + detail + ')' : ''));
}

/* ============================================================
   الاختبار 1: جهازان يعدّلان مهمتين مختلفتين
   ============================================================ */
async function test1() {
  const db = makeDb();
  const UID = 'uid-1'; db.__uid = UID;
  const A = makeSandbox(db, makeStorage());
  const B = makeSandbox(db, makeStorage());
  A.state = stateWith(UID, { tasks: [{ id: 'TSK-0001', title: 'من الجهاز أ' }] });
  B.state = stateWith(UID, { tasks: [{ id: 'TSK-0002', title: 'من الجهاز ب' }] });
  A.store.uid = UID; A.store.ready = true; A.store._synced = { meta: {}, cols: {} };
  B.store.uid = UID; B.store.ready = true; B.store._synced = { meta: {}, cols: {} };
  A.store.queue(A.state); B.store.queue(B.state);
  await A.__flushAll(); await B.__flushAll();
  const tasks = db.all('tasks').map((t) => t.id).sort();
  check('1. جهازان يعدّلان مهمتين مختلفتين: كلتاهما محفوظة', tasks.join(',') === 'TSK-0001,TSK-0002', tasks.join(','));
}

/* ============================================================
   الاختبار 2: جهازان يعدّلان نفس المهمة
   ============================================================ */
async function test2() {
  const db = makeDb();
  const UID = 'uid-2'; db.__uid = UID;
  db.seed('tasks', 'TSK-0001', { id: 'TSK-0001', title: 'الأصل', _updAt: '2026-01-01T00:00:00.000Z' });
  const A = makeSandbox(db, makeStorage());
  const B = makeSandbox(db, makeStorage());
  A.state = stateWith(UID, { tasks: [{ id: 'TSK-0001', title: 'تعديل أ' }] });
  B.state = stateWith(UID, { tasks: [{ id: 'TSK-0001', title: 'تعديل ب' }] });
  for (const [X] of [[A], [B]]) { X.store.uid = UID; X.store.ready = true; }
  A.store._synced = { meta: {}, cols: { tasks: [{ id: 'TSK-0001', title: 'الأصل', _updAt: '2026-01-01T00:00:00.000Z' }] } };
  B.store._synced = { meta: {}, cols: { tasks: [{ id: 'TSK-0001', title: 'الأصل', _updAt: '2026-01-01T00:00:00.000Z' }] } };
  A.store.queue(A.state); await A.__flushAll();
  B.store.queue(B.state); await B.__flushAll();
  const server = db.get('tasks', 'TSK-0001');
  const conflictKept = (B.state.conflicts || []).length > 0;
  check('2. تعديل نفس المهمة: لا كتابة فوقية صامتة ويُحفظ الطرفان',
    conflictKept && server.title === 'تعديل أ' && B.state.conflicts[0].local.title === 'تعديل ب',
    'server=' + server.title + ' conflicts=' + (B.state.conflicts || []).length);
}

/* ============================================================
   الاختبار 3: تعديل أثناء رفع جارٍ
   ============================================================ */
async function test3() {
  const db = makeDb({ delay: 40 });
  const UID = 'uid-3'; db.__uid = UID;
  const A = makeSandbox(db, makeStorage());
  A.state = stateWith(UID, { tasks: [{ id: 'TSK-0001', title: 'أول' }] });
  A.store.uid = UID; A.store.ready = true; A.store._synced = { meta: {}, cols: {} };
  A.store.queue(A.state);
  const p = A.store.flush();
  await sleep(10);
  A.state.tasks.push({ id: 'TSK-0002', title: 'أثناء الرفع' });
  A.store.queue(A.state);
  await p;
  await A.__flushAll();
  const ids = db.all('tasks').map((t) => t.id).sort().join(',');
  check('3. تعديل أثناء الرفع لا يُفقد ويُرفع في الجولة التالية', ids === 'TSK-0001,TSK-0002', ids);
}

/* ============================================================
   الاختبار 4: الشبكة تنقطع في منتصف الدفعة
   ============================================================ */
async function test4() {
  const db = makeDb();
  const UID = 'uid-4'; db.__uid = UID;
  const storage = makeStorage();
  const A = makeSandbox(db, storage);
  A.state = stateWith(UID, { tasks: [{ id: 'TSK-0001', title: 'مهمة' }] });
  A.store.uid = UID; A.store.ready = true; A.store._synced = { meta: {}, cols: {} };
  db.failNext(1);
  A.store.queue(A.state);
  await A.store.flush();
  const failedState = A.store.status;
  const pendingMarked = A.store.hasPending(UID);
  await A.__flushAll();
  const saved = db.get('tasks', 'TSK-0001');
  check('4. انقطاع الشبكة: فشل معلن، علامة تعليق، ثم نجاح',
    failedState === 'failed' && pendingMarked && saved && saved.title === 'مهمة',
    'status=' + failedState + ' pending=' + pendingMarked + ' saved=' + !!(saved));
}

/* ============================================================
   الاختبار 5: إغلاق الصفحة بعد فشل الرفع
   ============================================================ */
async function test5() {
  const db = makeDb();
  const UID = 'uid-5'; db.__uid = UID;
  const storage = makeStorage();
  const A = makeSandbox(db, storage);
  A.state = stateWith(UID, { tasks: [{ id: 'TSK-0001', title: 'لم تُرفع' }] });
  A.store.uid = UID; A.store.ready = true; A.store._synced = { meta: {}, cols: {} };
  db.failNext(1);
  A.store.queue(A.state);
  await A.store.flush();
  /* الصفحة تُغلق: نحفظ الكاش كما يفعل NX.save ثم نفتح نسخة جديدة بنفس التخزين */
  storage.setItem('nexus.state', JSON.stringify(A.state));
  const B = makeSandbox(db, storage);
  const cloud = { owner: { name: 'إياد', uid: UID, email: 'x@y.z' }, settings: {}, director: {}, tasks: [] };
  B.state = B.store.reconcile(JSON.parse(storage.getItem('nexus.state')), cloud);
  B.store.uid = UID; B.store.ready = true; B.store._synced = { meta: {}, cols: {} };
  B.store.queue(B.state);
  await B.__flushAll();
  const saved = db.get('tasks', 'TSK-0001');
  check('5. إغلاق الصفحة بعد فشل الرفع: التغيير يبقى ويُرفع لاحقًا', !!saved && saved.title === 'لم تُرفع');
}

/* ============================================================
   الاختبار 6: دخول جهاز ثانٍ بينما الأول لم يرفع
   ============================================================ */
async function test6() {
  const db = makeDb();
  const UID = 'uid-6'; db.__uid = UID;
  db.seed('tasks', 'TSK-0009', { id: 'TSK-0009', title: 'من السحابة', _updAt: '2026-01-02T00:00:00.000Z' });
  const storage = makeStorage();
  storage.setItem('nexus.pending.v1', JSON.stringify({ uid: UID, at: '2026-01-03T00:00:00.000Z' }));
  const local = stateWith(UID, { tasks: [{ id: 'TSK-0001', title: 'محلي غير مرفوع' }] });
  const B = makeSandbox(db, storage);
  const cloud = { owner: { name: 'إياد', uid: UID }, settings: {}, director: {}, tasks: [db.get('tasks', 'TSK-0009')] };
  const merged = B.store.reconcile(local, cloud);
  B.state = merged; B.store.uid = UID; B.store.ready = true; B.store._synced = { meta: {}, cols: {} };
  B.store.queue(B.state);
  await B.__flushAll();
  const ids = db.all('tasks').map((t) => t.id).sort().join(',');
  check('6. دخول جهاز ثانٍ مع تعديلات غير مرفوعة: لا شيء يُفقد',
    ids === 'TSK-0001,TSK-0009' && (B.state.tasks || []).length === 2, ids);
}

/* ============================================================
   الاختبار 7: ترحيل يفشل في المنتصف ثم يُعاد
   ============================================================ */
async function test7() {
  const db = makeDb();
  const UID = 'uid-7'; db.__uid = UID;
  const legacy = stateWith(UID, { tasks: [{ id: 'TSK-0001', title: 'قديم' }] });
  db.data.set('companies/' + UID, clone({ state: legacy, email: 'x@y.z' }));
  const storage = makeStorage();
  const A = makeSandbox(db, storage);
  db.failNext(1);
  let firstFailed = false;
  try { await A.store.load(UID); } catch (e) { firstFailed = true; }
  const legacyStillThere = !!(db.data.get('companies/' + UID) || {}).state;
  const B = makeSandbox(db, storage);
  const assembled = await B.store.load(UID);
  const migratedTasks = db.all('tasks').map((t) => t.id);
  const legacyCleared = (db.data.get('companies/' + UID) || {}).state === null;
  check('7. ترحيل يفشل ثم يُعاد بنجاح دون فقدان',
    firstFailed && legacyStillThere && migratedTasks.includes('TSK-0001') && legacyCleared && (assembled.tasks || []).length === 1,
    'firstFailed=' + firstFailed + ' legacyKept=' + legacyStillThere + ' migrated=' + migratedTasks.join(','));
}

/* ---------- التشغيل ---------- */
const tests = [test1, test2, test3, test4, test5, test6, test7];
let failures = 0;
for (const t of tests) {
  try {
    await t();
  } catch (e) {
    failures++;
    check(t.name + ' — انهار', false, e && e.message);
  }
}
const failed = results.filter((r) => !r.pass);
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' اختبار ناجح');
if (failed.length) {
  console.log('فشل:');
  failed.forEach((f) => console.log(' - ' + f.name + (f.detail ? ' :: ' + f.detail : '')));
  process.exit(1);
}
