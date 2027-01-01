/* ============================================================
   اختبارات طبقة البيانات — NEXUS OFFICE 1.9.0
   تُشغَّل بـ: node tests/store.test.mjs
   العدد الفعلي للسيناريوهات يُولَّد في tests/RESULTS.md عبر scripts/test-report.mjs
   (لا يُكتب باليد هنا حتى لا يتعارض مع الواقع).
   قاعدة الاختبار تحاكي دلالات Firestore: معاملات (runTransaction)
   تُقرأ فيها النسخ أولًا ثم تُكتب، وتُرفض وتُعاد إذا تغيّرت النسخة
   بين القراءة والكتابة. السيناريوهات التي تحتاج سيرفرًا حقيقيًا
   مُعلَّمة بوضوح في المخرجات (انظر tests/firestore-real.test.mjs).
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { RealFirestore, createTestUser, deleteTestUser } from './firestore-real.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REAL = process.env.NX_REAL === '1';   /* NX_REAL=1 → نفس السيناريوهات على Firestore الحقيقي */
let REAL_DB = null, REAL_UID = null;
const STORE_SRC = fs.readFileSync(path.join(__dirname, '..', 'store.js'), 'utf8');

const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- Firestore وهمي بدلالات معاملات ---------- */
function makeDb(opts = {}) {
  if (REAL) return REAL_DB;
  const data = new Map();          // "path" -> object
  const ver = new Map();           // "path" -> version counter (شبيهة بـ updateTime)
  const seg = (k) => k.split('/');

  const db = {
    __failNextWrites: 0,
    __failConflictWrites: 0,
    __batchCommits: 0,
    __failBatchAfter: undefined,
    __txDelay: opts.txDelay || 0,
    __reads: 0,
    __writes: 0,
    __txCommits: 0,
    __txRetries: 0,
    __uid: null,
    data, ver,
    failNext(n = 1) { db.__failNextWrites += n; },
    _maybeFail() {
      if (db.__failNextWrites > 0) { db.__failNextWrites--; return Promise.reject(Object.assign(new Error('network lost'), { code: 'unavailable' })); }
      return null;
    },
    _key(col, id) { return 'companies/' + db.__uid + '/' + col + '/' + id; },
    seed(col, id, obj) {
      const k = (col === 'meta' ? 'companies/' + db.__uid + '/data/meta' : db._key(col, id));
      data.set(k, clone(obj)); ver.set(k, (ver.get(k) || 0) + 1);
    },
    get(col, id) {
      const k = (col === 'meta' ? 'companies/' + db.__uid + '/data/meta' : db._key(col, id));
      return data.get(k);
    },
    all(col) {
      const p = (col === 'meta' ? 'companies/' + db.__uid + '/data/' : 'companies/' + db.__uid + '/' + col + '/');
      return [...data.entries()].filter(([k]) => k.startsWith(p) && seg(k).length === seg(p).length).map(([, v]) => clone(v));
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
          if (db.__failConflictWrites > 0 && key.indexOf('/conflicts/') >= 0) {
            db.__failConflictWrites--;
            return Promise.reject(Object.assign(new Error('conflict write failed'), { code: 'unavailable' }));
          }
          db.__writes++; data.set(key, clone(obj)); ver.set(key, (ver.get(key) || 0) + 1); return true;
        });
      },
      delete() {
        return Promise.resolve().then(() => {
          const f = db._maybeFail(); if (f) return f;
          db.__writes++; data.delete(key); ver.set(key, (ver.get(key) || 0) + 1); return true;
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
      onSnapshot() { return () => {}; }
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
          if (db.__failBatchAfter !== undefined && ++db.__batchCommits > db.__failBatchAfter) {
            return Promise.reject(Object.assign(new Error('batch failed'), { code: 'unavailable' }));
          }
          ops.forEach((o) => {
            if (o.del) data.delete(o.ref.__key);
            else { data.set(o.ref.__key, clone(o.obj)); ver.set(o.ref.__key, (ver.get(o.ref.__key) || 0) + 1); }
          });
          return true;
        });
      }
    };
  };

  /* معاملة: قراءة كل المستندات ثم كتابة، والرفض وإعادة المحاولة إذا تغيّرت نسخة */
  db.runTransaction = async function runTx(fn, attempt = 0) {
    const reads = new Map();
    const writes = [];
    const tx = {
      get(ref) {
        return Promise.resolve().then(async () => {
          db.__reads++;
          const v = data.get(ref.__key);
          reads.set(ref.__key, ver.get(ref.__key) || 0);
          if (db.__txDelay) await sleep(db.__txDelay);
          return { exists: v !== undefined, data: () => clone(v) };
        });
      },
      set(ref, obj) { writes.push({ key: ref.__key, obj }); },
      delete(ref) { writes.push({ key: ref.__key, del: true }); }
    };
    const out = await fn(tx);
    for (const [k, v] of reads.entries()) {
      if ((ver.get(k) || 0) !== v) {
        db.__txRetries++;
        if (attempt >= 6) throw Object.assign(new Error('contention'), { code: 'aborted' });
        return db.runTransaction(fn, attempt + 1);
      }
    }
    const f = db._maybeFail(); if (f) return f;
    writes.forEach((w) => {
      if (w.del) data.delete(w.key);
      else data.set(w.key, clone(w.obj));
      ver.set(w.key, (ver.get(w.key) || 0) + 1);
    });
    db.__txCommits++;
    return out;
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
function makeSandbox(db, storage, doc) {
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
  const sandbox = { NX, localStorage: storage, window: {}, document: doc || {}, console };
  const fn = new Function('NX', 'localStorage', 'window', 'document', 'console', STORE_SRC + '\n; return NX;');
  fn(sandbox.NX, sandbox.localStorage, sandbox.window, sandbox.document, console);
  NX.__flushAll = async () => {
    for (let i = 0; i < 12; i++) {
      await NX.store.flush();
      if (NX.store.status === 'synced' && !NX.store._writing && !NX.store._dirty) return true;
      await sleep(5);
    }
    return NX.store.status === 'synced';
  };
  return NX;
}

/* ---------- حالة اختبار ---------- */
async function seedMeta(db, UID, settings) {
  const now = '2026-01-01T00:00:00.000Z';
  const meta = {
    owner: { name: 'إياد', uid: UID, email: 'x@y.z', _rev: 1, _updAt: now, _by: 'dev-seed' },
    settings: Object.assign({ reportHour: '12:00' }, settings || {}, { _rev: 1, _updAt: now, _by: 'dev-seed' }),
    director: { name: 'حازم', _rev: 1, _updAt: now, _by: 'dev-seed' },
    schema: 1,
    _rev: 1, _updAt: now, _by: 'dev-seed'
  };
  if (REAL) await db.seed('meta', 'meta', meta);
  else {
    db.data.set('companies/' + UID + '/data/meta', clone(meta));
    db.ver.set('companies/' + UID + '/data/meta', 1);
  }
  return meta;
}

function stateWith(meta, extra = {}) {
  return Object.assign({
    schema: meta.schema,
    owner: clone(meta.owner),
    settings: clone(meta.settings),
    director: clone(meta.director),
    employees: [], tasks: [], projects: [], meetings: [], messages: [], reports: [],
    xpTx: [], approvals: [], knowledge: [], activity: [], notifications: [], problems: [],
    ideas: [], ideaEvals: [], devPlans: [], promotions: [], evaluations: [], channels: []
  }, extra);
}

function boot(db, UID, meta, storage, extra) {
  const NX = makeSandbox(db, storage || makeStorage());
  NX.state = stateWith(meta, extra || {});
  NX.store.uid = UID;
  NX.store.ready = true;
  NX.store.online = true;
  NX.store._synced = { meta: clone(meta), cols: {} };
  return NX;
}

/* في الوضع الحقيقي: نفس حساب الاختبار لكل السيناريوهات مع تفريغ قبل كل واحد */
async function useUid(db, tag) {
  if (!REAL) { db.__uid = tag; return tag; }
  await db.clearCompany();
  return REAL_UID;
}

/* ---------- عدّاد النتائج ---------- */
const results = [];
function check(name, cond, detail) {
  results.push({ name, pass: !!cond, detail: detail || '' });
  console.log((cond ? 'PASS' : 'FAIL') + ' — ' + name + (detail ? ' (' + detail + ')' : ''));
}

/* ============================================================
   1) جهازان يعدّلان مهمتين مختلفتين
   ============================================================ */
async function test1() {
  const db = makeDb(); const UID = await useUid(db, 'uid-1');
  const meta = await seedMeta(db, UID);
  const A = boot(db, UID, meta, makeStorage(), { tasks: [{ id: 'TSK-0001', title: 'من الجهاز أ' }] });
  const B = boot(db, UID, meta, makeStorage(), { tasks: [{ id: 'TSK-0002', title: 'من الجهاز ب' }] });
  await Promise.all([A.__flushAll(), B.__flushAll()]);
  const tasks = db.all('tasks').map((t) => t.id).sort().join(',');
  check('1. جهازان يعدّلان مهمتين مختلفتين: كلتاهما محفوظة', tasks === 'TSK-0001,TSK-0002', tasks);
}

/* ============================================================
   2) جهازان يعدّلان نفس المهمة
   ============================================================ */
async function test2() {
  const db = makeDb(); const UID = await useUid(db, 'uid-2');
  const meta = await seedMeta(db, UID);
  const base = { id: 'TSK-0001', title: 'الأصل', _rev: 1, _updAt: '2026-01-01T00:00:00.000Z', _by: 'dev-seed' };
  await db.seed('tasks', 'TSK-0001', base);
  const A = boot(db, UID, meta, makeStorage(), { tasks: [clone(base)] });
  const B = boot(db, UID, meta, makeStorage(), { tasks: [clone(base)] });
  A.store._synced.cols.tasks = [clone(base)];
  B.store._synced.cols.tasks = [clone(base)];
  A.state.tasks[0].title = 'تعديل أ';
  B.state.tasks[0].title = 'تعديل ب';
  await A.__flushAll();
  await B.__flushAll();
  const server = db.get('tasks', 'TSK-0001');
  const cnf = B.store.conflicts[0];
  const durable = db.all('conflicts')[0];
  check('2. تعديل نفس المهمة: لا كتابة فوقية صامتة ويُحفظ الطرفان',
    !!cnf && server.title === 'تعديل أ' && cnf.local.title === 'تعديل ب' && cnf.remote.title === 'تعديل أ' && !!durable,
    'server=' + server.title + ' conflicts=' + B.store.conflicts.length + ' durable=' + !!durable);
  check('2ب. نسخة السيرفر تصبح هي العنصر الحيّ على الجهاز الثاني', B.state.tasks[0].title === 'تعديل أ', B.state.tasks[0].title);
}

/* ============================================================
   3) تعديل أثناء رفع جارٍ
   ============================================================ */
async function test3() {
  const db = makeDb({ txDelay: 30 }); const UID = await useUid(db, 'uid-3');
  const meta = await seedMeta(db, UID);
  const A = boot(db, UID, meta, makeStorage(), { tasks: [{ id: 'TSK-0001', title: 'أول' }] });
  A.store.queue(A.state);
  const p = A.store.flush();
  await sleep(8);
  A.state.tasks.push({ id: 'TSK-0002', title: 'أثناء الرفع' });
  A.store.queue(A.state);
  await p;
  await A.__flushAll();
  const ids = db.all('tasks').map((t) => t.id).sort().join(',');
  check('3. تعديل أثناء الرفع لا يُفقد ويُرفع في الجولة التالية', ids === 'TSK-0001,TSK-0002', ids);
}

/* ============================================================
   4) الشبكة تنقطع في منتصف الدفعة
   ============================================================ */
async function test4() {
  const db = makeDb(); const UID = await useUid(db, 'uid-4');
  const meta = await seedMeta(db, UID);
  const A = boot(db, UID, meta, makeStorage(), { tasks: [{ id: 'TSK-0001', title: 'مهمة' }] });
  db.failNext(1);
  A.store.queue(A.state);
  await A.store.flush();
  const failedState = A.store.status;
  const pendingMarked = A.store.hasPending(UID);
  await A.__flushAll();
  const saved = db.get('tasks', 'TSK-0001');
  check('4. انقطاع الشبكة: فشل معلن، علامة تعليق، ثم نجاح',
    failedState === 'failed' && pendingMarked && saved && saved.title === 'مهمة',
    'status=' + failedState + ' pending=' + pendingMarked + ' saved=' + !!saved);
}

/* ============================================================
   5) إغلاق الصفحة بعد فشل الرفع
   ============================================================ */
async function test5() {
  const db = makeDb(); const UID = await useUid(db, 'uid-5');
  const meta = await seedMeta(db, UID);
  const storage = makeStorage();
  const A = boot(db, UID, meta, storage, { tasks: [{ id: 'TSK-0001', title: 'لم تُرفع' }] });
  db.failNext(1);
  A.store.queue(A.state);
  await A.store.flush();
  storage.setItem('nexus.state', JSON.stringify(A.state));
  const B = makeSandbox(db, storage);
  const cloud = { owner: clone(meta.owner), settings: clone(meta.settings), director: clone(meta.director), schema: 1, tasks: [] };
  B.state = B.store.reconcile(JSON.parse(storage.getItem('nexus.state')), cloud);
  B.store.uid = UID; B.store.ready = true;
  B.store._synced = { meta: clone(meta), cols: {} };
  B.store.queue(B.state);
  await B.__flushAll();
  const saved = db.get('tasks', 'TSK-0001');
  check('5. إغلاق الصفحة بعد فشل الرفع: التغيير يبقى ويُرفع لاحقًا', !!saved && saved.title === 'لم تُرفع', saved && saved.title);
}

/* ============================================================
   6) دخول جهاز ثانٍ بينما الأول لم يرفع
   ============================================================ */
async function test6() {
  const db = makeDb(); const UID = await useUid(db, 'uid-6');
  const meta = await seedMeta(db, UID);
  const remote = { id: 'TSK-0009', title: 'من السحابة', _rev: 1, _updAt: '2026-01-02T00:00:00.000Z', _by: 'dev-a' };
  await db.seed('tasks', 'TSK-0009', remote);
  const storage = makeStorage();
  storage.setItem('nexus.pending.v2', JSON.stringify({ uid: UID, at: '2026-01-03T00:00:00.000Z', ops: [] }));
  const B = makeSandbox(db, storage);
  const local = stateWith(meta, { tasks: [{ id: 'TSK-0001', title: 'محلي غير مرفوع' }] });
  const cloud = { owner: clone(meta.owner), settings: clone(meta.settings), director: clone(meta.director), schema: 1, tasks: [clone(remote)] };
  B.state = B.store.reconcile(local, cloud);
  B.store.uid = UID; B.store.ready = true;
  B.store._synced = { meta: clone(meta), cols: { tasks: [clone(remote)] } };
  B.store.queue(B.state);
  await B.__flushAll();
  const ids = db.all('tasks').map((t) => t.id).sort().join(',');
  check('6. دخول جهاز ثانٍ مع تعديلات غير مرفوعة: لا شيء يُفقد',
    ids === 'TSK-0001,TSK-0009' && (B.state.tasks || []).length === 2, ids);
}

/* ============================================================
   7) ترحيل يفشل في المنتصف ثم يُعاد
   ============================================================ */
async function test7() {
  const db = makeDb(); const UID = await useUid(db, 'uid-7');
  const meta = await seedMeta(db, UID);
  const legacy = stateWith(meta, { tasks: [{ id: 'TSK-0001', title: 'قديم' }] });
  db.data.set('companies/' + UID, clone({ state: legacy, email: 'x@y.z' }));
  db.data.delete('companies/' + UID + '/data/meta');
  const storage = makeStorage();
  const A = makeSandbox(db, storage);
  A.store.MIGRATION_BATCH = 1;
  db.__batchCommits = 0; db.__failBatchAfter = 1;   /* تفشل الدفعة الثانية */
  await A.store.load(UID);
  db.__failBatchAfter = undefined;
  const firstStatus = (A.store.migration && A.store.migration.status) || 'none';
  const legacyStillThere = !!(db.data.get('companies/' + UID) || {}).state;
  const B = makeSandbox(db, storage);
  const assembled = await B.store.load(UID);
  const migratedTasks = db.all('tasks').map((t) => t.id);
  const legacyCleared = (db.data.get('companies/' + UID) || {}).state === null;
  const secondStatus = (B.store.migration && B.store.migration.status) || 'none';
  check('7. ترحيل يفشل ثم يُستأنف بنجاح دون فقدان',
    firstStatus === 'failed' && legacyStillThere && migratedTasks.includes('TSK-0001') && legacyCleared &&
    (assembled.tasks || []).length === 1 && secondStatus === 'done',
    'first=' + firstStatus + ' legacyKept=' + legacyStillThere + ' migrated=' + migratedTasks.join(',') + ' second=' + secondStatus);
}

/* ============================================================
   8) تعارض ثم تعديل مرة أخرى: نسخة السيرفر لا تُدهس
   ============================================================ */
async function test8() {
  const db = makeDb(); const UID = await useUid(db, 'uid-8');
  const meta = await seedMeta(db, UID);
  const base = { id: 'TSK-0001', title: 'الأصل', _rev: 1, _updAt: '2026-01-01T00:00:00.000Z', _by: 'dev-seed' };
  await db.seed('tasks', 'TSK-0001', base);
  const A = boot(db, UID, meta, makeStorage(), { tasks: [clone(base)] });
  const B = boot(db, UID, meta, makeStorage(), { tasks: [clone(base)] });
  A.store._synced.cols.tasks = [clone(base)];
  B.store._synced.cols.tasks = [clone(base)];
  A.state.tasks[0].title = 'تعديل أ';
  B.state.tasks[0].title = 'تعديل ب';
  await A.__flushAll();
  await B.__flushAll();
  const afterConflict = db.get('tasks', 'TSK-0001').title;
  /* محاولة رفع أخرى بدون أي تعديل جديد: يجب ألا يُرسل شيء */
  await B.__flushAll();
  const afterSecondFlush = db.get('tasks', 'TSK-0001').title;
  /* تعديل جديد متعمّد على النسخة الحيّة: كتابة مشروطة عادية */
  B.state.tasks[0].title = 'تعديل ب2';
  await B.__flushAll();
  const afterEdit = db.get('tasks', 'TSK-0001');
  check('8. تعارض ثم إعادة رفع لا تدهس نسخة السيرفر',
    afterConflict === 'تعديل أ' && afterSecondFlush === 'تعديل أ',
    'بعد التعارض=' + afterConflict + ' بعد الرفع الثاني=' + afterSecondFlush);
  check('8ب. التعديل المتعمّد بعد التعارض يُكتب بمراجعة جديدة لا دهسًا',
    afterEdit.title === 'تعديل ب2' && afterEdit._rev === 3 && B.store.conflicts.length === 1,
    'title=' + afterEdit.title + ' rev=' + afterEdit._rev + ' conflicts=' + B.store.conflicts.length);
}

/* ============================================================
   9) جهازان يقرآن نفس المراجعة ويكتبان معًا
   ============================================================ */
async function test9() {
  const db = makeDb({ txDelay: 15 }); const UID = await useUid(db, 'uid-9');
  const meta = await seedMeta(db, UID);
  const base = { id: 'TSK-0001', title: 'الأصل', _rev: 1, _updAt: '2026-01-01T00:00:00.000Z', _by: 'dev-seed' };
  await db.seed('tasks', 'TSK-0001', base);
  const A = boot(db, UID, meta, makeStorage(), { tasks: [clone(base)] });
  const B = boot(db, UID, meta, makeStorage(), { tasks: [clone(base)] });
  A.store._synced.cols.tasks = [clone(base)];
  B.store._synced.cols.tasks = [clone(base)];
  A.state.tasks[0].title = 'من أ';
  B.state.tasks[0].title = 'من ب';
  await Promise.all([A.__flushAll(), B.__flushAll()]);
  const server = db.get('tasks', 'TSK-0001');
  const totalConflicts = A.store.conflicts.length + B.store.conflicts.length;
  const winner = server.title;
  const loser = winner === 'من أ' ? B : A;
  const keptBoth = loser.store.conflicts.some((c) => c.local && c.remote && c.local.title !== c.remote.title);
  check('9. كتابة متزامنة من نفس المراجعة: فائز واحد وتعارض محفوظ للآخر',
    (winner === 'من أ' || winner === 'من ب') && server._rev === 2 && totalConflicts === 1 && keptBoth,
    'server=' + winner + ' rev=' + server._rev + ' conflicts=' + totalConflicts + ' keptBoth=' + keptBoth);
}

/* ============================================================
   10) حذف بينما جهاز آخر يعدّل
   ============================================================ */
async function test10() {
  const db = makeDb(); const UID = await useUid(db, 'uid-10');
  const meta = await seedMeta(db, UID);
  const base = { id: 'TSK-0001', title: 'الأصل', _rev: 1, _updAt: '2026-01-01T00:00:00.000Z', _by: 'dev-seed' };
  await db.seed('tasks', 'TSK-0001', base);
  const A = boot(db, UID, meta, makeStorage(), { tasks: [clone(base)] });
  const B = boot(db, UID, meta, makeStorage(), { tasks: [clone(base)] });
  A.store._synced.cols.tasks = [clone(base)];
  B.store._synced.cols.tasks = [clone(base)];
  A.state.tasks[0].title = 'عُدّلت للتو';
  await A.__flushAll();
  B.state.tasks = [];
  await B.__flushAll();
  const server = db.get('tasks', 'TSK-0001');
  const cnf = B.store.conflicts[0];
  check('10. حذف قديم على مستند عُدّل = تعارض لا حذف',
    !!server && server.title === 'عُدّلت للتو' && !!cnf && cnf.kind === 'stale-delete' && cnf.local === null,
    'server=' + (server && server.title) + ' kind=' + (cnf && cnf.kind) + ' local=' + (cnf && String(cnf.local)));
  check('10ب. المستند يعود ظاهرًا على جهاز الحذف بدل أن يختفي', (B.state.tasks || []).length === 1, 'tasks=' + (B.state.tasks || []).length);
}

/* ============================================================
   11) تحديث من جهاز آخر أثناء مهلة الحفظ (debounce)
   ============================================================ */
async function test11() {
  const db = makeDb(); const UID = await useUid(db, 'uid-11');
  const meta = await seedMeta(db, UID);
  const base = { id: 'TSK-0001', title: 'الأصل', _rev: 1, _updAt: '2026-01-01T00:00:00.000Z', _by: 'dev-seed' };
  await db.seed('tasks', 'TSK-0001', base);
  const A = boot(db, UID, meta, makeStorage(), { tasks: [clone(base)] });
  A.store._synced.cols.tasks = [clone(base)];
  A.state.tasks[0].title = 'تعديل محلي لم يُرفع بعد';
  A.store.queue(A.state);                       /* داخل مهلة الـ600ms */
  const remote = { id: 'TSK-0001', title: 'تعديل الجهاز الآخر', _rev: 2, _updAt: '2026-01-01T01:00:00.000Z', _by: 'dev-other' };
  A.store.applyRemote('tasks', 'TSK-0001', remote);
  const cnf = A.store.conflicts[0];
  const serverBefore = db.get('tasks', 'TSK-0001');
  await A.__flushAll();
  const serverAfter = db.get('tasks', 'TSK-0001');
  check('11. تحديث بعيد أثناء مهلة الحفظ = تعارض لا دهس',
    !!cnf && cnf.local.title === 'تعديل محلي لم يُرفع بعد' && A.state.tasks[0].title === 'تعديل الجهاز الآخر',
    'kind=' + (cnf && cnf.kind) + ' live=' + A.state.tasks[0].title);
  check('11ب. لا كتابة محلية تُرسل بعد هذا التعارض',
    serverBefore.title === 'الأصل' && serverAfter.title === 'الأصل' && serverAfter._rev === 1,
    'before=' + serverBefore.title + ' after=' + serverAfter.title + ' rev=' + serverAfter._rev);
}

/* ============================================================
   12) تعارض على مستند الإعدادات (metadata)
   ============================================================ */
async function test12() {
  const db = makeDb(); const UID = await useUid(db, 'uid-12');
  const meta = await seedMeta(db, UID);
  const A = boot(db, UID, meta, makeStorage());
  const B = boot(db, UID, meta, makeStorage());
  A.state.settings.theme = 'dark';
  B.state.settings.theme = 'light';
  await A.__flushAll();
  await B.__flushAll();
  const server = db.get('meta');
  const cnf = B.store.conflicts[0];
  check('12. تعارض الإعدادات: السحابة هي الحيّة ونسختك محفوظة',
    server.settings.theme === 'dark' && B.state.settings.theme === 'dark' && !!cnf && cnf.col === 'meta' && cnf.local.settings.theme === 'light',
    'server=' + server.settings.theme + ' live=' + B.state.settings.theme + ' conflict=' + !!cnf);
}

/* ============================================================
   13) كتابة تنتهي مهلتها ثم تنجح فعلًا: لا تطبيق مزدوج
   ============================================================ */
async function test13() {
  const db = makeDb({ txDelay: 60 }); const UID = await useUid(db, 'uid-13');
  const meta = await seedMeta(db, UID);
  const A = boot(db, UID, meta, makeStorage(), { tasks: [{ id: 'TSK-0001', title: 'بطيئة' }] });
  if (REAL) { db.__dropOnce = true; A.store.COMMIT_TIMEOUT = 10000; }
  else A.store.COMMIT_TIMEOUT = 30;
  A.store.queue(A.state);
  await A.store.flush();
  const midStatus = A.store.status;
  for (let i = 0; i < 20 && A.store.status !== 'synced'; i++) { await sleep(40); await A.store.flush(); }
  const server = db.get('tasks', 'TSK-0001');
  check('13. مهلة الكتابة ليست دليل توقف: تحقّق ثم تطبيق واحد فقط',
    !!server && server.title === 'بطيئة' && server._rev === 1 && A.store.conflicts.length === 0 && A.store.status === 'synced',
    'mid=' + midStatus + ' rev=' + (server && server._rev) + ' conflicts=' + A.store.conflicts.length + ' final=' + A.store.status);
}

/* ============================================================
   14) تعارض محسوم على جهاز يظهر محسومًا على الآخر
   ============================================================ */
async function test14() {
  const db = makeDb(); const UID = await useUid(db, 'uid-14');
  const meta = await seedMeta(db, UID);
  const base = { id: 'TSK-0001', title: 'الأصل', _rev: 1, _updAt: '2026-01-01T00:00:00.000Z', _by: 'dev-seed' };
  await db.seed('tasks', 'TSK-0001', base);
  const A = boot(db, UID, meta, makeStorage(), { tasks: [clone(base)] });
  const B = boot(db, UID, meta, makeStorage(), { tasks: [clone(base)] });
  A.store._synced.cols.tasks = [clone(base)];
  B.store._synced.cols.tasks = [clone(base)];
  A.state.tasks[0].title = 'تعديل أ';
  B.state.tasks[0].title = 'تعديل ب';
  await A.__flushAll();
  await B.__flushAll();
  await A.store.loadConflicts();
  const open = A.store.unresolved()[0];
  await A.store.resolveKeepCloud(open);
  await B.store.loadConflicts();
  const onB = B.store.conflicts.filter((c) => c.id === open.id)[0];
  if (REAL && !onB) console.log('[dbg] A.conflicts=', A.store.conflicts.map((c) => c.id + ':' + c.status + ':' + c.col).join(' | '), ' B.conflicts=', B.store.conflicts.map((c) => c.id + ':' + c.status + ':' + c.col).join(' | '));
  check('14. حلّ التعارض على جهاز يظهر على الجهاز الآخر',
    !!onB && onB.status === 'resolved' && onB.resolution === 'keep-cloud' && B.store.unresolved().length === 0,
    'status=' + (onB && onB.status) + ' open=' + B.store.unresolved().length);
}

/* ============================================================
   15) مسح تخزين المتصفح بعد تعارض: يُستعاد من السحابة
   ============================================================ */
async function test15() {
  const db = makeDb(); const UID = await useUid(db, 'uid-15');
  const meta = await seedMeta(db, UID);
  const base = { id: 'TSK-0001', title: 'الأصل', _rev: 1, _updAt: '2026-01-01T00:00:00.000Z', _by: 'dev-seed' };
  await db.seed('tasks', 'TSK-0001', base);
  const A = boot(db, UID, meta, makeStorage(), { tasks: [clone(base)] });
  const B = boot(db, UID, meta, makeStorage(), { tasks: [clone(base)] });
  A.store._synced.cols.tasks = [clone(base)];
  B.store._synced.cols.tasks = [clone(base)];
  A.state.tasks[0].title = 'تعديل أ';
  B.state.tasks[0].title = 'تعديل ب';
  await A.__flushAll();
  await B.__flushAll();
  /* تخزين المتصفح يُمحى بالكامل ثم يُفتح التطبيق من جديد */
  const C = makeSandbox(db, makeStorage());
  C.store.uid = UID; C.store.ready = true;
  await C.store.loadConflicts();
  const cnf = C.store.conflicts[0];
  check('15. تعارض بعد مسح التخزين يُستعاد من السحابة بنسختيه',
    !!cnf && cnf.local.title === 'تعديل ب' && cnf.remote.title === 'تعديل أ' && C.store.unresolved().length === 1,
    'conflicts=' + C.store.conflicts.length + ' local=' + (cnf && cnf.local && cnf.local.title));
}

/* ============================================================
   16) إعادة كتابة محتواها مطابق للسيرفر: ليست تعارضًا ولا كتابة زائدة
   ============================================================ */
async function test16() {
  const db = makeDb(); const UID = await useUid(db, 'uid-16');
  const meta = await seedMeta(db, UID);
  const same = { id: 'TSK-0001', title: 'نفس المحتوى', _rev: 1, _updAt: '2026-01-01T00:00:00.000Z', _by: 'dev-seed', _lastOp: 'op-seed' };
  await db.seed('tasks', 'TSK-0001', same);
  const A = boot(db, UID, meta, makeStorage(), { tasks: [clone(same)] });
  A.store._synced = { meta: clone(meta), cols: {} };   /* لا نسخة معروفة محليًا */
  await A.__flushAll();
  const server = db.get('tasks', 'TSK-0001');
  check('16. كتابة مطابقة لمحتوى السيرفر لا تُنتج تعارضًا ولا كتابة زائدة',
    A.store.conflicts.length === 0 && server._rev === 1 && server._lastOp === 'op-seed',
    'conflicts=' + A.store.conflicts.length + ' rev=' + server._rev + ' lastOp=' + server._lastOp);
}

/* ============================================================
   17) تهيئة مزدوجة عند أول تشغيل: لا تعارضات وهمية
   ============================================================ */
async function test17() {
  const db = makeDb(); const UID = await useUid(db, 'uid-17');
  const meta = { owner: { name: 'إياد', uid: UID, email: 'x@y.z' }, settings: { reportHour: '12:00' }, director: { name: 'حازم' }, schema: 1 };
  const A = makeSandbox(db, makeStorage());
  A.store.uid = UID; A.store.ready = true;
  A.store._synced = { meta: {}, cols: {} };
  A.store._syncedUid = UID;
  A.state = stateWith(meta, { tasks: [{ id: 'TSK-0001', title: 'أول مهمة' }] });
  await A.__flushAll();
  const firstRev = db.get('tasks', 'TSK-0001')._rev;
  /* التهيئة الثانية كما يفعل مسار تسجيل الدخول الثاني في app.js:
     تصفير اللقطة + تعديل حقيقي في الحالة (سطر نشاط) */
  A.store._snap = { meta: {}, cols: {} };
  A.state.activity.unshift({ id: 'act-1', ts: '2026-01-01T00:00:00.000Z', action: 'أنشأ الشركة' });
  A.state.tasks[0].title = 'تعديل بعد التهيئة';
  A.store.queue(A.state);
  await A.__flushAll();
  const second = db.get('tasks', 'TSK-0001');
  check('17. التهيئة المزدوجة عند أول تشغيل لا تُنتج تعارضات وهمية',
    A.store.conflicts.length === 0 && firstRev === 1 && second._rev === 2 && second.title === 'تعديل بعد التهيئة',
    'conflicts=' + A.store.conflicts.length + ' rev=' + second._rev);
}

/* ============================================================
   18) فروق حقول حساب المالك في الإعدادات تُدمج ولا تُعلن تعارضًا
   ============================================================ */
async function test18() {
  const db = makeDb(); const UID = await useUid(db, 'uid-18');
  const meta = await seedMeta(db, UID);
  /* السحابة فيها owner.uid؛ النسخة المحلية كُتبت قبل ختم الحساب */
  const cloudMeta = clone(meta);
  cloudMeta._rev = 2;
  cloudMeta.owner = Object.assign({}, cloudMeta.owner, { uid: UID, createdAt: '2026-01-01T00:00:00.000Z' });
  await db.seed('meta', 'meta', cloudMeta);
  const A = boot(db, UID, meta, makeStorage());
  A.store._synced.meta = clone(meta);            /* نسخة قديمة بلا uid */
  delete A.state.owner.uid;
  await A.__flushAll();
  const server = db.get('meta');
  check('18. فروق حساب المالك في الإعدادات تُدمج: لا تعارض ويُحفظ uid',
    A.store.conflicts.length === 0 && server.owner.uid === UID && server._rev === 3,
    'conflicts=' + A.store.conflicts.length + ' uid=' + (server.owner && server.owner.uid) + ' rev=' + server._rev);
}

/* ============================================================
   19) فرق حقيقي في الإعدادات يبقى تعارضًا (لم يتوسّع الدمج)
   ============================================================ */
async function test19() {
  const db = makeDb(); const UID = await useUid(db, 'uid-19');
  const meta = await seedMeta(db, UID);
  const cloudMeta = clone(meta);
  cloudMeta._rev = 2;
  cloudMeta.settings = Object.assign({}, cloudMeta.settings, { reportHour: '09:00' });
  await db.seed('meta', 'meta', cloudMeta);
  const A = boot(db, UID, meta, makeStorage());
  A.store._synced.meta = clone(meta);
  A.state.settings = Object.assign({}, A.state.settings, { reportHour: '18:00' });
  await A.__flushAll();
  const server = db.get('meta');
  check('19. فرق حقيقي في الإعدادات يبقى تعارضًا ولم يُدهس',
    A.store.conflicts.length === 1 && A.store.conflicts[0].col === 'meta' && server.settings.reportHour === '09:00',
    'conflicts=' + A.store.conflicts.length + ' server=' + server.settings.reportHour);
}

/* ============================================================
   20) تعارض لم يُثبَّت في السحابة: يبقى في صندوق صادر دائم ويُستعاد بعد إغلاق المتصفح
   ============================================================ */
async function test20() {
  const db = makeDb(); const UID = await useUid(db, 'uid-20');
  const meta = await seedMeta(db, UID);
  const storage = makeStorage();
  const A = boot(db, UID, meta, storage, { tasks: [{ id: 'TSK-0001', title: 'محلي' }] });
  A.store._synced.cols.tasks = [{ id: 'TSK-0001', title: 'الأصل', _rev: 1, _updAt: '2026-01-01T00:00:00.000Z', _by: 'x' }];
  A.state.tasks[0].title = 'تعديل محلي';
  db.__failConflictWrites = 5;   /* كتابة سجل التعارض نفسها تفشل */
  A.store.applyRemote('tasks', 'TSK-0001', { id: 'TSK-0001', title: 'من الجهاز الآخر', _rev: 2, _updAt: '2026-01-02T00:00:00.000Z', _by: 'other' });
  await sleep(60);
  const unsaved = A.store.unsavedConflicts();
  const statusWhileUnsaved = A.store.statusText();
  /* المتصفح يُغلق ويُفتح بنفس التخزين */
  const B = makeSandbox(db, storage);
  B.store.uid = UID; B.store.ready = true;
  B.store._synced = { meta: clone(meta), cols: {} };
  B.store.outbox().forEach(function (c) { B.store.addConflictLocal(c); });
  const recovered = B.store.conflicts[0];
  db.__failConflictWrites = 0;
  await B.store.flushOutbox();
  const persisted = db.all('conflicts')[0];
  check('20. تعارض غير محفوظ يبقى بعد إغلاق المتصفح ويُثبَّت لاحقًا',
    unsaved === 1 && !!recovered && recovered.local.title === 'تعديل محلي' && recovered.remote.title === 'من الجهاز الآخر' && !!persisted && B.store.unsavedConflicts() === 0,
    'unsaved=' + unsaved + ' recovered=' + !!recovered + ' persisted=' + !!persisted);
  check('20ب. الحالة لا تُظهر «متزامن» صافيًا مع تعارض غير محفوظ',
    statusWhileUnsaved.indexOf('غير محفوظ') >= 0, statusWhileUnsaved);
}

/* ============================================================
   21) فشل مغلق: بلا معاملات لا تُكتب بيانات الشركة
   ============================================================ */
async function test21() {
  const db = makeDb(); const UID = await useUid(db, 'uid-21');
  const meta = await seedMeta(db, UID);
  const A = boot(db, UID, meta, makeStorage(), { tasks: [{ id: 'TSK-0001', title: 'بلا معاملات' }] });
  const origRun = db.runTransaction;
  db.runTransaction = undefined;
  A.store.queue(A.state);
  await A.store.flush();
  const written = db.get('tasks', 'TSK-0001');
  db.runTransaction = origRun;
  check('21. بلا معاملات: لا كتابة إطلاقًا وحالة فشل معلنة',
    !written && A.store.status === 'failed' && A.store.hasPending(UID),
    'written=' + !!written + ' status=' + A.store.status);
}

/* ============================================================
   22) استعادة نسختي: آمنة التكرار وسجل التعارض محمي بالمراجعة
   ============================================================ */
async function test22() {
  const db = makeDb(); const UID = await useUid(db, 'uid-22');
  const meta = await seedMeta(db, UID);
  const base = { id: 'TSK-0001', title: 'الأصل', _rev: 1, _updAt: '2026-01-01T00:00:00.000Z', _by: 'dev-seed' };
  await db.seed('tasks', 'TSK-0001', base);
  const A = boot(db, UID, meta, makeStorage(), { tasks: [clone(base)] });
  A.store._synced.cols.tasks = [clone(base)];
  const cnf = { id: 'cnf-test-22', col: 'tasks', itemId: 'TSK-0001', status: 'unresolved', _rev: 1,
    local: { id: 'TSK-0001', title: 'نسختي', _rev: 1 }, remote: clone(base), kind: 'stale-write', detectedAt: '2026-01-02T00:00:00.000Z' };
  await A.store.saveConflict(cnf);
  const first = await A.store.resolveRestoreMine(cnf);
  const afterFirst = db.get('tasks', 'TSK-0001');
  /* إعادة المحاولة بنفس سجل التعارض القديم (نتيجة غير مؤكدة) */
  const second = await A.store.resolveRestoreMine(cnf);
  const afterSecond = db.get('tasks', 'TSK-0001');
  check('22. استعادة نسختي آمنة التكرار: كتابة واحدة فقط',
    first && first.ok === true && afterFirst.title === 'نسختي' && afterFirst._rev === 2 &&
    afterSecond._rev === 2 && afterSecond.title === 'نسختي' && second && second.ok === true,
    'rev1=' + afterFirst._rev + ' rev2=' + afterSecond._rev + ' title=' + afterSecond.title);
  /* سجل التعارض تغيّر على جهاز آخر: الحسم يُرفض ولا يدهسه */
  const moved = Object.assign({}, A.store.conflicts.filter(function (c) { return c.id === cnf.id; })[0]);
  const serverRec = db.get('conflicts', cnf.id);
  await db.seed('conflicts', cnf.id, Object.assign({}, serverRec, { status: 'deferred', _rev: (serverRec._rev || 1) + 1 }));
  const third = await A.store.markConflictResolved(moved, { status: 'resolved', resolution: 'keep-cloud', resolvedAt: '2026-01-03T00:00:00.000Z' });
  const after = db.get('conflicts', cnf.id);
  check('22ب. حسم سجل التعارض محمي بالمراجعة: لا يدهس حسمًا آخر',
    third && third.ok === false && after.status === 'deferred',
    'ok=' + (third && third.ok) + ' status=' + after.status);
}

/* ============================================================
   23) كتابة سبقتها كتابة من نفس الجهاز ليست تعارضًا
   ============================================================ */
async function test23() {
  const db = makeDb(); const UID = await useUid(db, 'uid-23');
  const meta = await seedMeta(db, UID);
  const A = boot(db, UID, meta, makeStorage(), { tasks: [{ id: 'TSK-0001', title: 'أول' }] });
  const dev = A.store.device();
  /* السيرفر يحمل نسخة كتبها نفس الجهاز بعد نسختنا المعروفة */
  await db.seed('tasks', 'TSK-0001', { id: 'TSK-0001', title: 'أول', _rev: 2, _updAt: '2026-01-02T00:00:00.000Z', _by: dev, _lastOp: 'op-same-dev' });
  A.store._synced = { meta: clone(meta), cols: {} };
  A.state.tasks[0].title = 'ثاني';
  await A.__flushAll();
  const server = db.get('tasks', 'TSK-0001');
  check('23. نفس الجهاز: لا تعارض وتُكتب النسخة الأحدث',
    A.store.conflicts.length === 0 && server.title === 'ثاني' && server._rev === 3,
    'conflicts=' + A.store.conflicts.length + ' title=' + server.title + ' rev=' + server._rev);
}

/* ============================================================
   24) حدث من كتابة نفس الجهاز أثناء تعديل محلي: لا تعارض
   ============================================================ */
async function test24() {
  const db = makeDb(); const UID = await useUid(db, 'uid-24');
  const meta = await seedMeta(db, UID);
  const A = boot(db, UID, meta, makeStorage(), { tasks: [{ id: 'TSK-0001', title: 'الأصل' }] });
  A.store._synced.cols.tasks = [{ id: 'TSK-0001', title: 'الأصل', _rev: 1, _updAt: '2026-01-01T00:00:00.000Z', _by: 'dev-seed' }];
  A.state.tasks[0].title = 'تعديل محلي';
  const dev = A.store.device();
  const serverDoc = { id: 'TSK-0001', title: 'الأصل', _rev: 2, _updAt: '2026-01-02T00:00:00.000Z', _by: dev };
  await db.seed('tasks', 'TSK-0001', serverDoc);
  A.store.applyRemote('tasks', 'TSK-0001', serverDoc);
  const keptLocal = A.state.tasks[0].title === 'تعديل محلي';
  await A.__flushAll();
  const server = db.get('tasks', 'TSK-0001');
  check('24. حدث من نفس الجهاز لا يُنتج تعارضًا ويُرفع تعديلنا فوقه',
    A.store.conflicts.length === 0 && keptLocal && server.title === 'تعديل محلي' && server._rev === 3,
    'conflicts=' + A.store.conflicts.length + ' title=' + server.title + ' rev=' + server._rev);
}

/* ============================================================
   25) ترحيل ينقطع بين دفعتين على شكل شركة حقيقية: يُستأنف بلا فقدان ولا تكرار
   ============================================================ */
function fixtureA() {
  const mk = (i, name) => ({ id: 'EMP-' + i, name: name, department: 'الاستوديو الإبداعي', level: 1, xp: 0, status: 'available' });
  const names = ['أم خالد', 'أم جاسر', 'إسلام فوزي', 'خالد المصري', 'مروان ريحان', 'حليم', 'ملك دهشان', 'مروان مسلماني', 'إياد الموجي', 'بولتكس', 'سارة'];
  return {
    employees: names.map((n, i) => mk(String(i + 1).padStart(2, '0'), n)),
    tasks: [{ id: 'TSK-0001', title: 'تقرير ميتا', status: 'under_review' }],
    activity: [1, 2, 3, 4].map((i) => ({ id: 'act-' + i, action: 'إجراء ' + i, actorName: 'إياد ياسر' })),
    notifications: [{ id: 'ntf-1', title: 'مهمة جديدة مُسندة' }]
  };
}

function fixtureB() {
  const f = fixtureA();
  f.tasks = [{ id: 'TSK-0009', title: 'فكره إعلانيه لمنتج عصير', status: 'assigned' }];
  f.activity = [1, 2, 3, 4, 5, 6].map((i) => ({ id: 'actB-' + i, action: 'إجراء ' + i }));
  f.notifications = [{ id: 'ntfB-1', title: 'أ' }, { id: 'ntfB-2', title: 'ب' }];
  f.channels = [{ id: 'ch-1', name: 'المالك ↔ المدير الإداري' }, { id: 'ch-2', name: 'المجموعة العامة — كل الفريق' }];
  f.reports = [{ id: 'rep-1', title: 'التقرير التنفيذي — 29 ديسمبر، 2026' }];
  return f;
}

async function interruptedMigration(label, tag, fixture) {
  const db = makeDb(); const UID = await useUid(db, tag);
  const meta = await seedMeta(db, UID);
  const legacy = stateWith(meta, fixture);
  db.data.set('companies/' + UID, clone({ state: legacy, email: 'x@y.z' }));
  db.data.delete('companies/' + UID + '/data/meta');
  const storage = makeStorage();
  const A = makeSandbox(db, storage);
  A.store.MIGRATION_BATCH = 2;          /* دفعات صغيرة لضمان انقطاع بينها */
  db.__batchCommits = 0; db.__failBatchAfter = 2;
  await A.store.load(UID);
  const first = (A.store.migration && A.store.migration.status) || 'none';
  const legacyAfterFirst = !!(db.data.get('companies/' + UID) || {}).state;
  const writtenAfterFirst = db.all('employees').length;
  /* التحميل التالي يستأنف من المؤشر */
  const B = makeSandbox(db, storage);
  B.store.MIGRATION_BATCH = 2;
  db.__failBatchAfter = undefined;
  const assembled = await B.store.load(UID);
  const second = (B.store.migration && B.store.migration.status) || 'none';
  const legacyCleared = (db.data.get('companies/' + UID) || {}).state === null;
  const counts = {};
  Object.keys(fixture).forEach((k) => { counts[k] = db.all(k).length; });
  const expected = {};
  Object.keys(fixture).forEach((k) => { expected[k] = fixture[k].length; });
  const noDup = Object.keys(expected).every((k) => counts[k] === expected[k]);
  const sample = db.all('employees').map((e) => e.name).sort();
  const srcNames = fixture.employees.map((e) => e.name).sort();
  const sameContent = JSON.stringify(sample) === JSON.stringify(srcNames);
  const state = db.get('meta');
  if (B.store.migration && B.store.migration.status !== 'done') console.log('[dbg25]', JSON.stringify(db.data.get('companies/' + UID + '/data/migration')));
  check('25. ' + label + ': انقطاع بين دفعتين ثم استئناف بلا فقدان ولا تكرار',
    first === 'failed' && legacyAfterFirst && writtenAfterFirst > 0 && second === 'done' && legacyCleared && noDup && sameContent && !!state,
    'first=' + first + ' partial=' + writtenAfterFirst + ' second=' + second + ' counts=' + JSON.stringify(counts) + ' legacy=' + legacyCleared);
}

async function test25() { await interruptedMigration('شكل شركة أ', 'uid-25', fixtureA()); }
async function test26() { await interruptedMigration('شكل شركة ب', 'uid-26', fixtureB()); }

/* ============================================================
   27) جهازان يهيّئان الشركة في اللحظة نفسها: واحد يزرع والآخر ينتظر
   ============================================================ */
async function test27() {
  const db = makeDb(); const UID = await useUid(db, 'uid-27');
  const meta = await seedMeta(db, UID);
  db.data.delete('companies/' + UID + '/data/meta');
  const A = makeSandbox(db, makeStorage());
  const B = makeSandbox(db, makeStorage());
  A.store.uid = UID; A.store.ready = true; A.store._synced = { meta: {}, cols: {} };
  B.store.uid = UID; B.store.ready = true; B.store._synced = { meta: {}, cols: {} };
  const stA = stateWith(meta, { tasks: [{ id: 'TSK-A', title: 'من أ' }] });
  const stB = stateWith(meta, { tasks: [{ id: 'TSK-B', title: 'من ب' }] });
  const [ra, rb] = await Promise.all([A.store.initCompany(UID, stA), B.store.initCompany(UID, stB)]);
  const states = [ra.state, rb.state].sort().join(',');
  const init = db.data.get('companies/' + UID + '/data/init');
  const tasks = db.all('tasks').map((t) => t.id).sort().join(',');
  check('27. تهيئة متزامنة: واحد فقط يزرع والآخر لا يكتب شيئًا',
    states === 'busy,ready' && init.status === 'ready' && (tasks === 'TSK-A' || tasks === 'TSK-B'),
    'states=' + states + ' tasks=' + tasks + ' init=' + (init && init.status));
}

/* ============================================================
   28) انهيار المهيّئ في المنتصف: مهلة المستأجر تسمح بالاستئناف
   ============================================================ */
async function test28() {
  const db = makeDb(); const UID = await useUid(db, 'uid-28');
  const meta = await seedMeta(db, UID);
  db.data.delete('companies/' + UID + '/data/meta');
  /* مهيّئ توقّف قبل دقيقة ونصف */
  db.data.set('companies/' + UID + '/data/init', {
    status: 'initializing', device: 'dev-crashed',
    startedAt: new Date(Date.now() - 90000).toISOString(),
    heartbeatAt: new Date(Date.now() - 90000).toISOString(),
    attempts: 1, schema: 1
  });
  const A = makeSandbox(db, makeStorage());
  A.store.uid = UID; A.store.ready = true; A.store._synced = { meta: {}, cols: {} };
  const st = stateWith(meta, { tasks: [{ id: 'TSK-1', title: 'بعد الاستئناف' }] });
  const r = await A.store.initCompany(UID, st);
  const init = db.data.get('companies/' + UID + '/data/init');
  const tasks = db.all('tasks').map((t) => t.id);
  check('28. انهيار المهيّئ: جهاز آخر يستأنف ويكمل بلا تكرار',
    r.state === 'ready' && init.status === 'ready' && init.attempts >= 2 && tasks.length === 1,
    'state=' + r.state + ' attempts=' + (init && init.attempts) + ' tasks=' + tasks.join(','));
}

/* ============================================================
   29) جهاز آخر يرى initializing حديثة: ينتظر ولا يكتب
   ============================================================ */
async function test29() {
  const db = makeDb(); const UID = await useUid(db, 'uid-29');
  const meta = await seedMeta(db, UID);
  db.data.set('companies/' + UID + '/data/init', {
    status: 'initializing', device: 'dev-busy',
    startedAt: new Date().toISOString(), heartbeatAt: new Date().toISOString(), attempts: 1, schema: 1
  });
  const A = makeSandbox(db, makeStorage());
  A.store.uid = UID; A.store.ready = true; A.store._synced = { meta: {}, cols: {} };
  const st = stateWith(meta, { tasks: [{ id: 'TSK-X', title: 'يجب ألا تُكتب' }] });
  const r = await A.store.initCompany(UID, st);
  const tasks = db.all('tasks').length;
  const init = db.data.get('companies/' + UID + '/data/init');
  check('29. مستأجر نشط: الجهاز الآخر لا يزرع ولا يكتب أي مستند',
    r.state === 'busy' && tasks === 0 && init.device === 'dev-busy',
    'state=' + r.state + ' tasks=' + tasks + ' holder=' + init.device);
}

/* ============================================================
   30) اكتمال الحقول في مقارنة التعارض: كل حقل بيانات يُنتج تعارضًا،
   والأختام وحدها لا تُنتجه. لا قائمة بيضاء.
   ============================================================ */
async function test30() {
  const NX = makeSandbox(makeDb(), makeStorage());
  const base = {
    id: 'EMP-01', name: 'نورا', title: 'محاسبة', role: 'employee', status: 'active',
    level: 2, xp: 40, salary: 9000, email: 'n@b.c', phone: '', department: 'المالية',
    managerId: 'EMP-02', permissions: ['tasks.read'], assignment: { projectId: 'PRJ-1', taskIds: ['TSK-1'] },
    order: 3, deleted: false, archivedAt: null, notes: '', tags: ['مالية'],
    createdAt: '2026-01-01T00:00:00.000Z', joinedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    _rev: 2, _updAt: '2026-01-02T00:00:00.000Z', _by: 'dev-a', _lastOp: 'op-1'
  };
  const mutate = (k) => {
    const o = clone(base);
    const v = o[k];
    if (typeof v === 'number') o[k] = v + 1;
    else if (typeof v === 'boolean') o[k] = !v;
    else if (Array.isArray(v)) o[k] = v.concat(['probe']);
    else if (v && typeof v === 'object') o[k] = Object.assign({}, v, { probe: 1 });
    else o[k] = String(v) + '-probe';
    return o;
  };
  const business = Object.keys(base).filter((k) => NX.store.VOLATILE.indexOf(k) === -1);
  const missed = business.filter((k) => NX.store.same(NX.store.substantive(base), NX.store.substantive(mutate(k))));
  check('30. كل حقل بيانات يُنتج اختلافًا في مقارنة التعارض', business.length >= 20 && missed.length === 0,
    'حقول=' + business.length + ' فاتت=' + (missed.join(',') || 'لا شيء'));

  const stampOnly = Object.assign(clone(base), {
    _rev: 9, _updAt: '2027-01-01T00:00:00.000Z', _by: 'dev-z', _lastOp: 'op-9',
    updatedAt: '2027-01-01T00:00:00.000Z'
  });
  check('30ب. الأختام وحدها (مراجعة/جهاز/عملية/updatedAt) لا تُنتج اختلافًا',
    NX.store.same(NX.store.substantive(base), NX.store.substantive(stampOnly)), NX.store.VOLATILE.join(','));

  const expected = ['_rev', '_updAt', '_by', '_lastOp', 'updatedAt'].sort().join(',');
  check('30ج. قائمة التجاهل هي الأختام المعروفة فقط', NX.store.VOLATILE.slice().sort().join(',') === expected,
    NX.store.VOLATILE.join(','));

  /* نهاية إلى نهاية: حقل عمل من جهاز آخر فوق تعديل محلي = تعارض */
  const db = makeDb(); const UID = await useUid(db, 'uid-30');
  const meta = await seedMeta(db, UID);
  await db.seed('employees', 'EMP-01', clone(base));
  const A = boot(db, UID, meta, makeStorage(), { employees: [clone(base)] });
  A.store._synced.cols.employees = [clone(base)];
  A.state.employees[0].notes = 'تعديل محلي';
  A.store.applyRemote('employees', 'EMP-01', mutate('status'));
  check('30د. تعديل حقل عمل (status) من جهاز آخر فوق تعديل محلي = تعارض',
    A.store.conflicts.length === 1 && A.store.conflicts[0].kind === 'remote-during-local-edit',
    'conflicts=' + A.store.conflicts.length + ' kind=' + (A.store.conflicts[0] || {}).kind);

  /* نهاية إلى نهاية: نفس المحتوى بختم جديد من جهاز آخر = لا تعارض */
  const db2 = makeDb(); const UID2 = await useUid(db2, 'uid-30b');
  const meta2 = await seedMeta(db2, UID2);
  await db2.seed('employees', 'EMP-01', clone(base));
  const B = boot(db2, UID2, meta2, makeStorage(), { employees: [clone(base)] });
  B.store._synced.cols.employees = [clone(base)];
  B.state.employees[0].notes = 'تعديل محلي';
  B.store.applyRemote('employees', 'EMP-01', stampOnly);
  check('30هـ. نفس المحتوى بختم جديد من جهاز آخر = لا تعارض',
    B.store.conflicts.length === 0 && B.state.employees[0]._rev === 9,
    'conflicts=' + B.store.conflicts.length + ' rev=' + B.state.employees[0]._rev);

  /* الإعدادات: تغيير حقل حقيقي لا يخفيه دمج حقول حساب المالك */
  const localMeta = clone(meta);
  const serverMeta = clone(meta);
  serverMeta.owner = Object.assign({}, serverMeta.owner, { lastLogin: '2026-02-02T00:00:00.000Z' });
  check('30و. فروق حساب المالك وحدها تُدمج بلا تعارض',
    !!NX.store.mergeMetaBookkeeping(localMeta, serverMeta), 'merge=null');
  const realChange = clone(serverMeta);
  realChange.settings = Object.assign({}, realChange.settings, { reportHour: '15:00' });
  check('30ز. تغيير حقيقي في الإعدادات لا يمرّ عبر دمج حقول الحساب',
    NX.store.mergeMetaBookkeeping(localMeta, realChange) === null, 'merge≠null');
}

/* ============================================================
   31) عمل الموظفين الآلي: مستند العمل يصبح مهمة حقيقية، مرة واحدة فقط،
   على الجهاز الواحد وعلى جهازين، والفشل يُقال صراحةً.
   ============================================================ */
async function test31() {
  const NX = makeSandbox(makeDb(), makeStorage());
  const at = '2026-12-31T07:00:00.000Z';
  const work = {
    date: '2026-12-31', at: at, source: 'ai_employee', ok: true, model: 'gemini-x',
    entries: [
      { employeeId: 'EMP-01', employeeName: 'أم خالد', role: 'ideas', topic: 'مسح أفكار', model: 'gemini-x', text: 'نص المخرج الكامل', at: at, atText: '31 ديسمبر 2026' },
      { employeeId: 'EMP-11', employeeName: 'بولتكس', role: 'review', topic: 'مراجعة: مسح أفكار', model: 'gemini-y', text: 'نص المراجعة', at: at, atText: '31 ديسمبر 2026' }
    ]
  };
  const s1 = { tasks: [], problems: [] };
  const n1 = NX.store.materializeAiWork(s1, work).added;
  const n2 = NX.store.materializeAiWork(s1, work).added;
  const t0 = s1.tasks[0];
  check('31. مستند العمل يُحوَّل إلى مهمتين حقيقيتين مرة واحدة فقط',
    n1 === 2 && n2 === 0 && s1.tasks.length === 2 &&
    t0.source === 'ai_employee' && t0.aiModel === 'gemini-x' && t0.assigneeId === 'EMP-01' &&
    t0.comments[0].text === 'نص المخرج الكامل' && /نموذج gemini-x/.test(t0.description) &&
    s1.tasks[1].aiModel === 'gemini-y' &&
    t0.aiRole === 'ideas' && t0.reviewOf === '' &&
    s1.tasks[1].aiRole === 'review' && s1.tasks[1].reviewOf === 'TSK-AI-2026-12-31-EMP-01',
    'n1=' + n1 + ' n2=' + n2 + ' tasks=' + s1.tasks.length + ' model=' + t0.aiModel);

  const s2 = { tasks: [], problems: [] };
  const fail = { date: '2026-12-31', at: at, ok: false, quota: true, stage: 'ideas', error: 'تجاوز حد الطلبات', employeeId: 'EMP-01' };
  const f1 = NX.store.materializeAiWork(s2, fail).added;
  const f2 = NX.store.materializeAiWork(s2, fail).added;
  check('31ب. نفاد الحد يُسجَّل مشكلة صريحة مرة واحدة ولا يُنشئ أي مهمة',
    f1 === 1 && f2 === 0 && s2.problems.length === 1 && s2.tasks.length === 0 &&
    /الحد المجاني/.test(s2.problems[0].title) && /تجاوز حد الطلبات/.test(s2.problems[0].cause),
    'f1=' + f1 + ' f2=' + f2 + ' problems=' + s2.problems.length);

  const db = makeDb(); const UID = await useUid(db, 'uid-31');
  const meta = await seedMeta(db, UID);
  const A = boot(db, UID, meta); const B = boot(db, UID, meta);
  A.store.materializeAiWork(A.state, work);
  B.store.materializeAiWork(B.state, work);
  await Promise.all([A.__flushAll(), B.__flushAll()]);
  await A.__flushAll(); await B.__flushAll();
  const serverTasks = db.all('tasks').map((t) => t.id).sort().join(',');
  check('31ج. جهازان يُحوّلان نفس المستند: مهمة واحدة لكل مخرج وبلا تعارض',
    db.all('tasks').length === 2 && A.store.conflicts.length === 0 && B.store.conflicts.length === 0 &&
    serverTasks === 'TSK-AI-2026-12-31-EMP-01,TSK-AI-2026-12-31-EMP-11',
    'docs=' + db.all('tasks').length + ' A=' + A.store.conflicts.length + ' B=' + B.store.conflicts.length + ' ids=' + serverTasks);

  const C = boot(db, UID, meta, makeStorage(), { tasks: db.all('tasks').map(clone) });
  C.store._synced.cols.tasks = db.all('tasks').map(clone);
  const n3 = C.store.materializeAiWork(C.state, work).added;
  check('31د. فتح التطبيق مرة أخرى لا يُنشئ نسخة ثانية', n3 === 0 && C.state.tasks.length === 2, 'added=' + n3 + ' tasks=' + C.state.tasks.length);
}

/* ============================================================
   32) استيعاب عمل الموظفين الآلي: لا يُسقط قديمًا، ولا يكرر،
   ولا يُخفي فشل القراءة، ويحترم العمل المعتمد.
   ============================================================ */
function aiFakeDb(docs, opts) {
  const o = opts || {};
  return {
    collection: function () {
      return { doc: function () { return { collection: function () {
        let after = null, lim = 10;
        const q = {
          orderBy: function () { return q; },
          limit: function (n) { lim = n; return q; },
          startAfter: function (d) { after = d && d.__date; return q; },
          get: function () {
            if (o.fail) return Promise.reject(Object.assign(new Error('permission-denied'), { code: 'permission-denied' }));
            let list = docs.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
            if (after) { const i = list.findIndex(function (d) { return d.date === after; }); list = list.slice(i + 1); }
            o.calls = (o.calls || 0) + 1;
            return Promise.resolve({ docs: list.slice(0, lim).map(function (d) { return { data: function () { return clone(d); }, __date: d.date }; }) });
          }
        };
        return q;
      } }; } };
    }
  };
}

function aiWorkDoc(date, empId, text, runId) {
  return {
    date: date, runId: runId || ('ai-' + date), at: date + 'T07:00:00.000Z', source: 'ai_employee', ok: true, model: 'gemini-x',
    entries: [{ employeeId: empId, employeeName: empId === 'EMP-01' ? 'أم خالد' : 'بولتكس', role: 'ideas',
      topic: 'مخرج ' + date, model: 'gemini-x', text: text || ('نص ' + date), at: date + 'T07:00:00.000Z', atText: date }]
  };
}

async function test32() {
  const mem = {};
  const prevLS = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
  try {
    const NX = makeSandbox(makeDb(), makeStorage());
    const UID = 'uid-32';

    /* (أ) فجوة أربعة أيام: خمسة مستندات، الصفحة 10، لا شيء يُسقط */
    const docs = [aiWorkDoc('2027-01-01', 'EMP-01'), aiWorkDoc('2026-12-31', 'EMP-01'),
      aiWorkDoc('2026-12-30', 'EMP-01'), aiWorkDoc('2026-12-29', 'EMP-01'), aiWorkDoc('2026-12-28', 'EMP-01')];
    NX.state = { tasks: [], problems: [] };
    NX.store.uid = UID;
    NX.cloud.db = aiFakeDb(docs);
    let r = await NX.store.syncAiWork(UID);
    check('32أ. فجوة أيام: كل المستندات القديمة تُستوعب لا آخر ثلاثة فقط',
      r.status === 'ok' && r.added === 5 && NX.state.tasks.length === 5,
      'status=' + r.status + ' added=' + r.added + ' tasks=' + NX.state.tasks.length);

    /* (ب) العلامة المائية تمنع إعادة المسح الكامل */
    const callsBefore = NX.store.aiWork.pages;
    const docs2 = docs.concat([aiWorkDoc('2027-01-02', 'EMP-01')]);
    NX.cloud.db = aiFakeDb(docs2);
    r = await NX.store.syncAiWork(UID);
    check('32ب. إعادة القراءة تُكمل الجديد فقط وتقف عند العلامة المائية',
      r.status === 'ok' && r.added === 1 && r.pages <= 2,
      'added=' + r.added + ' pages=' + r.pages);

    /* (ج) فشل القراءة لا يُبتلع */
    NX.cloud.db = aiFakeDb(docs2, { fail: true });
    r = await NX.store.syncAiWork(UID);
    check('32ج. فشل قراءة Firestore يظهر كحالة فاشلة لا كصفر صامت',
      r.status === 'failed' && /permission-denied/.test(String(r.error)) && r.tries >= 1,
      'status=' + r.status + ' error=' + r.error + ' tries=' + r.tries);

    /* (د) إعادة تشغيل نفس اليوم: تُحدَّث المهمة نفسها لا نسخة ثانية */
    const NX2 = makeSandbox(makeDb(), makeStorage());
    NX2.state = { tasks: [], problems: [] };
    NX2.store.uid = 'uid-32b';
    NX2.cloud.db = aiFakeDb([aiWorkDoc('2027-01-01', 'EMP-01', 'نسخة أولى', 'ai-run-1')]);
    await NX2.store.syncAiWork('uid-32b');
    const first = NX2.state.tasks[0];
    NX2.cloud.db = aiFakeDb([aiWorkDoc('2027-01-01', 'EMP-01', 'نسخة ثانية', 'ai-run-2')]);
    r = await NX2.store.syncAiWork('uid-32b');
    check('32د. إعادة التشغيل تُحدّث نفس المهمة (لا نسختان ولا تقرير مختلف عن المهمة)',
      NX2.state.tasks.length === 1 && first.comments[0].text === 'نسخة ثانية' &&
      first.aiRunId === 'ai-run-2' && r.updated === 1 && /استُبدل/.test(first.history.map((h) => h.action).join('|')),
      'tasks=' + NX2.state.tasks.length + ' run=' + first.aiRunId + ' updated=' + r.updated);

    /* (هـ) عمل معتمد لا يُستبدل */
    first.status = 'completed';
    first.reviews = [{ decision: 'approved', byId: 'owner', byName: 'إياد' }];
    NX2.cloud.db = aiFakeDb([aiWorkDoc('2027-01-01', 'EMP-01', 'نسخة ثالثة', 'ai-run-3')]);
    r = await NX2.store.syncAiWork('uid-32b');
    check('32هـ. المهمة المعتمدة محمية: لا يُستبدل نصّها ويُسجَّل ذلك',
      first.comments[0].text === 'نسخة ثانية' && r.held === 1 &&
      first.history.some((h) => /معتمدة/.test(h.action)),
      'text=' + String(first.comments[0].text).slice(0, 20) + ' held=' + r.held);
  } finally {
    if (prevLS === undefined) delete globalThis.localStorage; else globalThis.localStorage = prevLS;
  }
}

/* ============================================================
   33) جلسة مفتوحة: مراقب دوري يستوعب العمل الجديد بلا إعادة تحميل
   ============================================================ */
async function test33() {
  const listeners = {};
  const doc = { hidden: false, addEventListener: (k, fn) => { listeners[k] = fn; } };
  {
    const NX = makeSandbox(makeDb(), makeStorage(), doc);
    NX.state = { tasks: [], problems: [] };
    NX.store.uid = 'uid-33';
    NX.cloud.db = aiFakeDb([aiWorkDoc('2027-01-01', 'EMP-01', 'أول', 'ai-run-1')]);
    await NX.store.syncAiWork('uid-33');
    NX.store.startAiWorkWatch('uid-33');
    const watchOn = !!NX.store._aiInterval && typeof listeners.visibilitychange === 'function';

    /* عمل جديد يصل أثناء الجلسة: نفس ما يفعله المراقب عند العودة إلى التبويب */
    NX.cloud.db = aiFakeDb([aiWorkDoc('2027-01-01', 'EMP-01', 'أول', 'ai-run-1'),
      aiWorkDoc('2027-01-02', 'EMP-01', 'ثانٍ', 'ai-run-2')]);
    let saved = 0;
    NX.save = function () { saved++; };
    listeners.visibilitychange();
    await new Promise((r) => setTimeout(r, 50));
    clearInterval(NX.store._aiInterval);
    check('33. الجلسة المفتوحة تلتقط العمل الجديد (مراقب دوري + عودة التبويب) وتكتبه',
      watchOn && NX.state.tasks.length === 2 && saved >= 1,
      'watch=' + watchOn + ' tasks=' + NX.state.tasks.length + ' saves=' + saved);
  }
}

/* ============================================================
   34) إسناد حازم: مهمة قائمة تُسند مرة واحدة، والمهمة المعتمدة لا تُمسّ
   ============================================================ */
async function test34() {
  const NX = makeSandbox(makeDb(), makeStorage());
  const task = { id: 'TSK-0001', title: 'مهمة قائمة', status: 'pending', assigneeId: '', history: [] };
  const st = { tasks: [clone(task)], problems: [] };
  const work = {
    date: '2027-01-02', runId: 'ai-2027-01-02', at: '2027-01-02T07:00:00.000Z', ok: true, entries: [],
    assignment: { taskId: 'TSK-0001', employeeId: 'EMP-01', employeeName: 'أم خالد', reason: 'أفكار محتوى تناسب دورها', at: '2027-01-02T07:00:00.000Z' }
  };
  const a1 = NX.store.materializeAiWork(st, work).assigned;
  const a2 = NX.store.materializeAiWork(st, work).assigned;
  const h = st.tasks[0].history.filter((x) => /أسند المهمة/.test(x.action));
  check('34. حازم يُسند مهمة قائمة مرة واحدة ويُسجّل السبب باسمه',
    a1 === 1 && a2 === 0 && st.tasks[0].assigneeId === 'EMP-01' && h.length === 1 &&
    /حازم/.test(h[0].by) && /أفكار محتوى/.test(h[0].note),
    'a1=' + a1 + ' a2=' + a2 + ' assignee=' + st.tasks[0].assigneeId + ' notes=' + h.length);

  st.tasks[0].status = 'completed';
  const work2 = Object.assign({}, work, { runId: 'ai-2027-01-03', assignment: Object.assign({}, work.assignment, { employeeId: 'EMP-11', employeeName: 'بولتكس' }) });
  const a3 = NX.store.materializeAiWork(st, work2).assigned;
  check('34ب. المهمة المعتمدة لا يُغيّر مُسندها إسناد آلي', a3 === 0 && st.tasks[0].assigneeId === 'EMP-01', 'a3=' + a3 + ' assignee=' + st.tasks[0].assigneeId);

  const st2 = { tasks: [], problems: [] };
  const a4 = NX.store.materializeAiWork(st2, Object.assign({}, work, { assignment: { taskId: 'TSK-9999', employeeId: 'EMP-01' } })).assigned;
  check('34ج. إسناد لمهمة غير موجودة لا يُنشئ شيئًا', a4 === 0 && st2.tasks.length === 0, 'a4=' + a4 + ' tasks=' + st2.tasks.length);
}

/* ============================================================
   35) عمل المدير الآلي: تعليق، مشكلة، ملخص، ترشيح، وموظف غير مُنتج
   — ولا شيء منها اعتماد.
   ============================================================ */
async function test35() {
  const NX = makeSandbox(makeDb(), makeStorage());
  const base = {
    date: '2027-01-03', runId: 'ai-2027-01-03', at: '2027-01-03T07:00:00.000Z', ok: true, entries: [],
    director: { kind: 'comment', model: 'gemini-x', at: '2027-01-03T07:00:00.000Z', atText: '3 يناير 2027',
      comment: { taskId: 'TSK-0001', text: 'المخرج جيد لكن الفكرة الثانية تحتاج تحققًا.' } },
    inactiveEmployees: [{ id: 'EMP-11', name: 'بولتكس', reason: 'بانتظار إسناد من المدير' }]
  };
  const st = {
    tasks: [{ id: 'TSK-0001', title: 'مهمة', status: 'under_review', comments: [], history: [] }],
    problems: [], approvals: [], employees: [{ id: 'EMP-11', name: 'بولتكس' }], director: {}
  };
  const r1 = NX.store.materializeAiWork(st, base);
  const r2 = NX.store.materializeAiWork(st, base);
  const cm = st.tasks[0].comments;
  check('35. تعليق المدير يصل على المهمة مرة واحدة باسمه',
    r1.added >= 1 && r2.added === 0 && cm.length === 1 && /حازم/.test(cm[0].byName) && /تحتاج تحققًا/.test(cm[0].text),
    'added=' + r1.added + '/' + r2.added + ' comments=' + cm.length + ' by=' + (cm[0] || {}).byName);

  check('35ب. الموظف غير المُنتج يُقال صراحةً بسبب',
    st.employees[0].aiActive === false && /بانتظار إسناد/.test(st.employees[0].aiInactiveReason),
    JSON.stringify(st.employees[0]));

  const prob = Object.assign({}, base, { runId: 'ai-2027-01-04', date: '2027-01-04',
    director: { kind: 'problem', model: 'gemini-x', at: '2027-01-04T07:00:00.000Z',
      problem: { taskId: 'TSK-0001', employeeId: 'EMP-01', title: 'تأخر في التسليم', severity: 'high',
        cause: 'لم يُسلّم في الموعد', actions: 'طلب تصحيح', solution: 'موعد جديد', reason: 'تجاوز الموعد بيومين' } } });
  NX.store.materializeAiWork(st, prob);
  const p = st.problems[0];
  check('35ج. مشكلة المدير تُفتح ببياناتها ونسبتها إليه',
    st.problems.length === 1 && p.source === 'ai_director' && p.severity === 'high' &&
    /تأخر/.test(p.title) && /الموعد/.test(p.cause) && /حازم/.test(p.by),
    JSON.stringify({ n: st.problems.length, sev: p && p.severity, by: p && p.by }));

  const sum = Object.assign({}, base, { runId: 'ai-2027-01-05', date: '2027-01-05',
    director: { kind: 'summary', model: 'gemini-x', at: '2027-01-05T07:00:00.000Z', atText: '5 يناير 2027',
      summary: { text: 'أُنجزت مهمة وبقيت أخرى.', done: 1, open: 1, overdue: 0 } } });
  NX.store.materializeAiWork(st, sum);
  check('35د. ملخص المدير يُحفظ في مكانه ويُعرض بثلاثة أرقام',
    st.director.lastSummary && st.director.lastSummary.done === 1 && st.director.lastSummary.open === 1 &&
    /أُنجزت/.test(st.director.lastSummary.text),
    JSON.stringify(st.director.lastSummary && { done: st.director.lastSummary.done, open: st.director.lastSummary.open }));

  const nom = Object.assign({}, base, { runId: 'ai-2027-01-06', date: '2027-01-06',
    director: { kind: 'nomination', model: 'gemini-x', at: '2027-01-06T07:00:00.000Z',
      nomination: { employeeId: 'EMP-01', employeeName: 'أم خالد', reason: 'مخرجات متكررة بجودة عالية', evidence: { done: 4, deliverables: 4 } } } });
  st.xpTx = [{ id: 'xp-seed', employeeId: 'EMP-01', amount: 40, source: 'ai_work', evidenceRef: 'TSK-0001', reason: 'مخرج' }];
  NX.store.materializeAiWork(st, nom);
  const nomRec = st.approvals.filter(function (a) { return a.type === 'nomination'; })[0];
  check('35هـ. الترشيح يصل كتوصية معلّقة لا كقرار، ويحمل رصيد الخبرة الحقيقي',
    !!nomRec && nomRec.status === 'pending' && /أم خالد/.test(nomRec.employeeName) && /جودة/.test(nomRec.reason) && nomRec.xpAt === 40,
    JSON.stringify(nomRec && { status: nomRec.status, emp: nomRec.employeeName }));

  /* الرفض يُسجَّل فلا يُعاد الترشيح */
  st.director.rejectedNominations = { 'EMP-01': '2027-01-06' };
  const nom2 = Object.assign({}, nom, { runId: 'ai-2027-01-07', date: '2027-01-07',
    director: Object.assign({}, nom.director, { at: '2027-01-07T07:00:00.000Z' }) });
  const before = st.approvals.length;
  NX.store.materializeAiWork(st, nom2);
  check('35و. الترشيح المرفوض لا يُعاد رفعه في تشغيل تالٍ',
    st.approvals.length === before, 'before=' + before + ' after=' + st.approvals.length);

  check('35ز. لا اعتماد آلي: لا مهمة مكتملة ولا خبرة تغيّرت من عمل المدير',
    st.tasks[0].status === 'under_review' && !(st.tasks[0].reviews || []).length,
    'status=' + st.tasks[0].status + ' reviews=' + (st.tasks[0].reviews || []).length);
}

async function test36() {
  const NX = makeSandbox(makeDb(), makeStorage());
  const long = 'مخرج حقيقي طويل يشرح فكرة كاملة بخطواتها وأرقامها وتوقيتها وطريقة قياسها ثم يذكر المخاطر '.repeat(2);
  const st = { tasks: [], problems: [], approvals: [], employees: [{ id: 'EMP-01', name: 'أم خالد' }, { id: 'EMP-11', name: 'بولتكس' }], director: {} };
  const doc = { date: '2027-01-03', runId: 'ai-2027-01-03', at: '2027-01-03T07:00:00.000Z', ok: true, model: 'gemini-x',
    entries: [{ employeeId: 'EMP-01', employeeName: 'أم خالد', role: 'ideas', topic: 'مخرج', model: 'gemini-x',
      text: long, at: '2027-01-03T07:00:00.000Z', atText: '3 يناير' }] };
  const r1 = NX.store.materializeAiWork(st, doc);
  const r2 = NX.store.materializeAiWork(st, doc);
  check('36أ. خبرة على مخرج وُجد فعلًا، مرة واحدة لكل تشغيل',
    r1.xp === 1 && r2.xp === 0 && st.xpTx.length === 1 && st.xpTx[0].amount === 10,
    'xp=' + r1.xp + '/' + r2.xp + ' tx=' + st.xpTx.length);
  check('36ب. مصدر الخبرة مسجَّل على القيد نفسه (مهمة وتشغيل ونوع)',
    st.xpTx[0].source === 'ai_work' && st.xpTx[0].evidenceRef === st.tasks[0].id && st.xpTx[0].aiRunId === 'ai-2027-01-03' && /مخرج/.test(st.xpTx[0].reason),
    JSON.stringify(st.xpTx[0]));
  const st2 = { tasks: [], problems: [], approvals: [], employees: [{ id: 'EMP-01', name: 'أم خالد' }], director: {} };
  const short = Object.assign({}, doc, { runId: 'ai-2027-01-04', date: '2027-01-04',
    entries: [Object.assign({}, doc.entries[0], { text: 'تم.', topic: 'مخرج قصير' })] });
  const r3 = NX.store.materializeAiWork(st2, short);
  check('36ج. لا خبرة على نص تافه أو فارغ', r3.xp === 0 && (st2.xpTx || []).length === 0, 'xp=' + r3.xp);

  const nom = { date: '2027-01-05', runId: 'ai-2027-01-05', at: '2027-01-05T07:00:00.000Z', ok: true, model: 'gemini-x', entries: [],
    director: { kind: 'nomination', model: 'gemini-x', at: '2027-01-05T07:00:00.000Z',
      nomination: { employeeId: 'EMP-11', employeeName: 'بولتكس', reason: 'أنتج كثيرًا', evidence: { done: 9, deliverables: 9 } } } };
  NX.store.materializeAiWork(st2, nom);
  check('36د. ترشيح بلا خبرة حقيقية لا يُعرض كتوصية',
    st2.approvals.length === 0 && /لا خبرة/.test((st2.director.lastNominationSkipped || {}).reason || ''),
    JSON.stringify(st2.director.lastNominationSkipped));
  const nom2 = Object.assign({}, nom, { runId: 'ai-2027-01-06', date: '2027-01-06',
    director: Object.assign({}, nom.director, { at: '2027-01-06T07:00:00.000Z',
      nomination: Object.assign({}, nom.director.nomination, { employeeId: 'EMP-01', employeeName: 'أم خالد' }) }) });
  st2.xpTx = [{ id: 'xp-seed2', employeeId: 'EMP-01', amount: 30, source: 'ai_work', evidenceRef: 'TSK-X', reason: 'مخرج' }];
  NX.store.materializeAiWork(st2, nom2);
  const ap = st2.approvals[0] || {};
  check('36هـ. ترشيح مدعوم بخبرة حقيقية يحمل رصيدها على البطاقة',
    st2.approvals.length === 1 && ap.xpAt === NX.store.realXp(st2, 'EMP-01') && ap.xpAt > 0,
    JSON.stringify({ n: st2.approvals.length, xpAt: ap.xpAt }));
}

async function test37() {
  const NX = makeSandbox(makeDb(), makeStorage());
  const st = { tasks: [{ id: 'TSK-0001', title: 'مهمة', status: 'under_review', comments: [], history: [] }],
    problems: [], approvals: [], employees: [{ id: 'EMP-01', name: 'أم خالد' }], director: {}, notifications: [] };
  const base = { date: '2027-01-03', runId: 'ai-2027-01-03', at: '2027-01-03T07:00:00.000Z', ok: true, entries: [],
    director: { kind: 'comment', model: 'gemini-x', at: '2027-01-03T07:00:00.000Z', atText: '3 يناير',
      comment: { taskId: 'TSK-0001', text: 'المخرج يحتاج تحققًا.' } } };
  const r1 = NX.store.materializeAiWork(st, base);
  const r2 = NX.store.materializeAiWork(st, base);
  const n = st.notifications[0] || {};
  check('37أ. تنبيه واحد للتعليق، لا يتكرر في التشغيل نفسه',
    r1.inbox === 1 && r2.inbox === 0 && st.notifications.length === 1 && n.cat === 'director' && !n.read,
    'inbox=' + r1.inbox + '/' + r2.inbox + ' n=' + st.notifications.length + ' cat=' + n.cat);
  check('37ب. التنبيه يفتح مصدره (المهمة) ولا يعتمد شيئًا',
    n.link && n.link.screen === 'tasks' && n.link.id === 'TSK-0001' && st.tasks[0].status === 'under_review',
    JSON.stringify(n.link) + ' status=' + st.tasks[0].status);

  const fail = { date: '2027-01-04', runId: 'ai-2027-01-04', at: '2027-01-04T07:00:00.000Z', ok: false, quota: true, error: 'quota', entries: [] };
  NX.store.materializeAiWork(st, fail);
  const f = st.notifications.filter(function (x) { return x.cat === 'system'; })[0] || {};
  check('37ج. نفاد الحصة يصل كتنبيه نظام صريح', /نفد الحد/.test(f.title || '') && f.link && f.link.screen === 'problems',
    JSON.stringify({ t: f.title, l: f.link }));
}

async function test38() {
  const { drainCeoChat } = await import('../scripts/ceo-chat.mjs');
  const prevFetch = globalThis.fetch;
  const pending = [
    { name: 'projects/x/databases/(default)/documents/companies/UID/ceoChat/chat-a', fields: { q: { stringValue: 'ما أهم ما يحتاج قراري؟' }, at: { stringValue: '2027-01-05T06:00:00Z' }, status: { stringValue: 'queued' } } },
    { name: 'projects/x/databases/(default)/documents/companies/UID/ceoChat/chat-b', fields: { q: { stringValue: 'هل تعتمد ترقية أم خالد؟' }, at: { stringValue: '2027-01-05T06:05:00Z' }, status: { stringValue: 'queued' } } }
  ];
  globalThis.fetch = async function () { return { ok: true, json: async () => ({ documents: pending }) }; };
  const writes = [];
  const writeDoc = async (token, path, obj) => { writes.push([path, obj]); return true; };
  const gen = async () => ({ text: 'أهم ما يحتاج قرارك: مهمتان مفتوحتان، ولا ترقية معتمدة.', model: 'gemini-x' });
  try {
    const r = await drainCeoChat({ token: 't', generate: gen, writeDoc, company: 'UID', state: { tasks: [], employees: [], problems: [], xpTx: [] }, date: '2027-01-05' });
    check('38أ. الطلبات المعلّقة تُفرَّغ والرد يُكتب تحت reports فقط',
      r.answered === 2 && writes.length === 2 && writes.every(w => /^reports\/UID\/ceoChat\/chat-/.test(w[0])) &&
      writes.every(w => w[1].status === 'answered' && w[1].source === 'ai_director_chat' && /قرارك/.test(w[1].a)),
      JSON.stringify({ answered: r.answered, paths: writes.map(w => w[0]) }));

    writes.length = 0;
    const q = await drainCeoChat({ token: 't', generate: async () => { throw Object.assign(new Error('quota'), { name: 'QuotaError' }); }, writeDoc, company: 'UID', quotaExhausted: true, state: {}, date: '2027-01-05' });
    check('38ب. نفاد الحصة يُقال صراحةً ولا يُنادَى النموذج',
      q.quota === 2 && writes.length === 2 && writes.every(w => w[1].status === 'quota' && /خلصت حصة النهاردة/.test(w[1].a)),
      JSON.stringify({ quota: q.quota, statuses: writes.map(w => w[1].status) }));
  } finally { globalThis.fetch = prevFetch; }

  const NX = makeSandbox(makeDb(), makeStorage());
  NX.state = { ceoChat: [{ id: 'chat-a', q: 'سؤال', at: '2027-01-05T06:00:00Z', status: 'queued', a: '' }], employees: [], tasks: [] };
  NX.cloud.db = {
    collection: () => ({ doc: () => ({ collection: () => ({
      orderBy: () => ({ limit: () => ({ get: async () => ({ docs: [
        { data: () => ({ id: 'chat-a', q: 'سؤال', a: 'جواب حقيقي', status: 'answered', model: 'gemini-x', at: '2027-01-05T09:00:00Z' }) },
        { data: () => ({ id: 'chat-z', q: 'سؤال آخر', a: 'جواب آخر', status: 'answered', model: 'gemini-x', at: '2027-01-05T09:10:00Z' }) }
      ] }) }) })
    }) }) })
  };
  NX.save = function () { return true; };
  await NX.store.syncCeoChat('UID');
  const a = NX.state.ceoChat.filter(x => x.id === 'chat-a')[0];
  const z = NX.state.ceoChat.filter(x => x.id === 'chat-z')[0];
  check('38ج. الرد يصل على الطلب نفسه، وطلب كُتب من جهاز آخر يظهر بجوابه',
    a.status === 'answered' && a.a === 'جواب حقيقي' && !!z && z.a === 'جواب آخر' && NX.store.ceoChatStatus.status === 'ok',
    JSON.stringify({ a: a.status, z: !!z, st: NX.store.ceoChatStatus.status }));
}

/* ---------- التشغيل ---------- */
const tests = [test1, test2, test3, test4, test5, test6, test7, test8, test9, test10, test11, test12, test13, test14, test15, test16, test17, test18, test19, test20, test21, test22, test23, test24, test25, test26, test27, test28, test29, test30, test31, test32, test33, test34, test35, test36, test37, test38];
let only = process.env.ONLY ? process.env.ONLY.split(',').map(Number) : null;
if (REAL) {
  const user = await createTestUser();
  REAL_UID = user.uid;
  REAL_DB = new RealFirestore(user.idToken, user.uid);
  REAL_DB.__uid = user.uid;
  console.log('Firestore حقيقي — حساب اختبار مؤقت: ' + user.email + ' (' + user.uid + ')');
  if (!only) only = [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24];  /* 25-29 محاكاة فقط: تحتاج مستندات خام لا تتيحها قواعد الإنتاج */  /* 25/26 تستخدمان مستند شركة خام لا تُتيحه قواعد الإنتاج: محاكاة فقط */  /* 7 ترحيل قديم: بيانات خام لا تُحذف بقواعد الإنتاج */
  globalThis.__REAL_USER = user;
}
const chosen = only ? tests.filter((t, i) => only.includes(i + 1)) : tests;
let failures = 0;
for (const t of chosen) {
  try { await t(); } catch (e) { failures++; check(t.name + ' — انهار', false, e && e.message); }
}
const failed = results.filter((r) => !r.pass);
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' اختبار ناجح');
if (failed.length) {
  console.log('فشل:');
  failed.forEach((f) => console.log(' - ' + f.name + (f.detail ? ' :: ' + f.detail : '')));
}
if (REAL && globalThis.__REAL_USER) {
  const cleaned = await REAL_DB.clearCompany().catch(() => false);
  const gone = await deleteTestUser(globalThis.__REAL_USER).catch(() => false);
  console.log('تنظيف: بيانات الشركة=' + (cleaned ? 'محذوفة' : 'تعذّر') + ' · حساب الاختبار=' + (gone ? 'محذوف' : 'تعذّر'));
}
process.exit(failed.length ? 1 : 0);
