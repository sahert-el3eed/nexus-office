/* ============================================================
   NEXUS OFFICE — خدمة البيانات السحابية (المصدر الحقيقي) — 1.15.15
   Firestore هي المصدر. كل عنصر مستند مستقل في مجموعته.

   ضمانات هذه الطبقة (1.10.0 — سلامة البيانات):
   - كل كتابة تمرّ في معاملة Firestore: قراءة النسخة الحالية ثم كتابة
     مشروطة. لا توجد قراءة ثم set() منفصلة. المراجعة (_rev) هي الشرط.
   - معرّف عملية ثابت (_opId) لكل تغيير: إعادة المحاولة بعد مهلة لا تُطبّق
     التغيير مرتين ولا تدهس كتابة أحدث.
   - عند التعارض: نسخة السيرفر تصبح هي العنصر الحيّ، ونسختك المحلية تُنقل
     إلى سجل تعارض دائم في مجموعة مستقلة. لا يُعاد إرسال نسختك تلقائيًا.
   - الحذف محمي بالمراجعة أيضًا: حذف قديم على مستند عُدّل = تعارض لا حذف.
   - حدث قادم من جهاز آخر لعنصر لديك عليه تعديل غير مرفوع = تعارض، لا دهس.
   - مهلة الكتابة ليست دليل توقف: النتيجة غير المؤكدة تُطابق مع السيرفر
     قبل أي إعادة محاولة.
   - حالة المزامنة صادقة دائمًا: لا «متزامن» مع تعارضات غير محلولة.
   ============================================================ */

NX.store = {
  uid: null,
  ready: false,
  status: 'idle',            /* idle | local | uploading | synced | uncertain | failed | offline */
  online: false,
  lastSync: null,
  lastError: null,
  conflicts: [],             /* سجل التعارضات الدائم (من السحابة) */
  _synced: { meta: {}, cols: {} },
  _writing: false,
  _dirty: false,
  _retry: 0,
  _retryTimer: null,
  _remoteQueue: [],
  _unsubs: [],
  _applyingRemote: false,
  _pendingKey: 'nexus.pending.v2',
  _outboxKey: 'nexus.conflicts.outbox.v1',
  _outboxTimer: null,
  _opsKey: 'nexus.ops.v1',
  _deviceKey: 'nexus.device.v1'
};

NX.store.COLLECTIONS = [
  'employees', 'tasks', 'projects', 'meetings', 'messages', 'reports',
  'xpTx', 'approvals', 'knowledge', 'activity', 'notifications', 'problems',
  'ideas', 'ideaEvals', 'devPlans', 'promotions', 'evaluations', 'channels', 'ceoChat', 'announcements'
];

NX.store.META_FIELDS = ['owner', 'settings', 'director', 'schema'];
NX.store.CONFLICT_COL = 'conflicts';
NX.store.COMMIT_TIMEOUT = 25000;

/* توافق مع الكود القديم الذي يقرأ/يكتب _snap */
Object.defineProperty(NX.store, '_snap', {
  get: function () { return NX.store._synced; },
  set: function (v) {
    const incoming = v || { meta: {}, cols: {} };
    /* لا تُصفَّر لقطة فيها بيانات فعلية لنفس الحساب: تصفيرها يجعل كل مستند
       يبدو غير مرفوع فتُرفض كتابته لاحقًا كتعارض وهمي (خطأ التهيئة المزدوجة). */
    const empty = Object.keys(incoming.meta || {}).length === 0 &&
      Object.keys(incoming.cols || {}).every(function (k) { return (incoming.cols[k] || []).length === 0; });
    const have = NX.store._synced && (
      Object.keys(NX.store._synced.meta || {}).length > 0 ||
      Object.keys(NX.store._synced.cols || {}).some(function (k) { return (NX.store._synced.cols[k] || []).length > 0; }));
    if (empty && have && NX.store._syncedUid === NX.store.uid) return;
    NX.store._synced = incoming;
  }
});

NX.store.ref = function (uid) {
  return NX.cloud.db.collection('companies').doc(uid || NX.store.uid);
};

NX.store.clean = function (x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); };

/* مقارنة مستقلة عن ترتيب الحقول: Firestore يُعيد الحقول أبجديًا،
   فالمقارنة النصية المباشرة تُنتج فرقًا وهميًا وتُعيد الكتابة بلا نهاية. */
NX.store.stable = function (x) {
  const walk = function (v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return '[' + v.map(walk).join(',') + ']';
    const keys = Object.keys(v).sort();
    return '{' + keys.map(function (k) { return JSON.stringify(k) + ':' + walk(v[k]); }).join(',') + '}';
  };
  return walk(x);
};

NX.store.same = function (a, b) { return NX.store.stable(a) === NX.store.stable(b); };

/* لقطة عميقة مجمّدة: لا يمكن لأي تعديل لاحق أن يغيّرها */
NX.store.freeze = function (x) {
  const c = NX.store.clean(x);
  const deep = function (o) {
    if (o && typeof o === 'object') {
      Object.keys(o).forEach(function (k) { deep(o[k]); });
      Object.freeze(o);
    }
    return o;
  };
  return deep(c);
};

/* ---------- تتبّع تشخيصي (مُعطَّل افتراضيًا) ---------- */
NX.store.TRACE = [];
NX.store.trace = function (type, data) {
  if (typeof window === 'undefined' || !window.__NX_TRACE) return;
  if (NX.store.TRACE.length > 3000) NX.store.TRACE.shift();
  NX.store.TRACE.push(Object.assign({ t: Date.now(), type: type }, data || {}));
};
NX.store.traceDump = function (filter) {
  const rows = filter ? NX.store.TRACE.filter(function (e) { return filter.indexOf(e.type) >= 0; }) : NX.store.TRACE;
  return rows;
};

NX.store.itemId = function (item, i) {
  return (item && item.id) ? String(item.id) : ('idx-' + i);
};

NX.store.mapById = function (list) {
  const m = {};
  (list || []).forEach(function (it, i) { m[NX.store.itemId(it, i)] = it; });
  return m;
};

NX.store.metaOf = function (state) {
  const m = {};
  const keys = (NX.store.metaKeys && NX.store.metaKeys.length) ? NX.store.metaKeys : NX.store.META_FIELDS;
  keys.forEach(function (k) { if (state[k] !== undefined) m[k] = state[k]; });
  /* lastLogin يخصّ هذا الجهاز: لا يُزامَن ولا يُنتج تعارضًا وهميًا */
  if (m.owner && typeof m.owner === 'object') {
    m.owner = Object.assign({}, m.owner);
    delete m.owner.lastLogin;
  }
  return m;
};

NX.store.snapshot = function (state) {
  const s = { meta: NX.store.clean(NX.store.metaOf(state)), cols: {} };
  NX.store.COLLECTIONS.forEach(function (c) { s.cols[c] = NX.store.clean(state[c] || []); });
  return s;
};

/* ---------- هوية الجهاز ومعرّفات العمليات ---------- */
NX.store.device = function () {
  let d = null;
  try { d = localStorage.getItem(NX.store._deviceKey); } catch (e) {}
  if (!d) {
    d = 'dev-' + Math.random().toString(36).slice(2, 8);
    try { localStorage.setItem(NX.store._deviceKey, d); } catch (e) {}
  }
  return d;
};

NX.store.opMap = function () {
  try { return JSON.parse(localStorage.getItem(NX.store._opsKey) || '{}') || {}; } catch (e) { return {}; }
};

NX.store.saveOpMap = function (m) {
  try { localStorage.setItem(NX.store._opsKey, JSON.stringify(m)); } catch (e) {}
};

/* معرّف عملية ثابت للمفتاح: نفس التغيير يحمل نفس المعرّف عبر المحاولات وإعادة التحميل */
NX.store.opFor = function (key) {
  const m = NX.store.opMap();
  if (!m[key]) { m[key] = NX.uid('op'); NX.store.saveOpMap(m); }
  return m[key];
};

NX.store.clearOps = function (keys) {
  const m = NX.store.opMap();
  (keys || []).forEach(function (k) { delete m[k]; });
  NX.store.saveOpMap(m);
};

/* علامة تغييرات معلّقة (دائمة عبر إعادة التحميل) */
NX.store.markPending = function () {
  try {
    localStorage.setItem(NX.store._pendingKey, JSON.stringify({ uid: NX.store.uid, at: NX.now(), ops: Object.keys(NX.store.opMap()) }));
  } catch (e) {}
};

NX.store.clearPending = function () {
  try { localStorage.removeItem(NX.store._pendingKey); } catch (e) {}
};

NX.store.hasPending = function (uid) {
  try {
    const raw = localStorage.getItem(NX.store._pendingKey);
    if (!raw) return false;
    const j = JSON.parse(raw);
    return !uid || j.uid === uid;
  } catch (e) { return false; }
};

/* ---------- القراءة ---------- */
/* تحميل واحد لكل حساب: تسجيل الدخول يُطلق المسار مرتين (الزر + مستمع الحالة)
   والمسار الثاني كان يقرأ قبل انتهاء الأول فيظن الشركة جديدة. */
NX.store.load = function (uid) {
  if (NX.store._loadPromise && NX.store._loadingUid === uid) return NX.store._loadPromise;
  NX.store._loadingUid = uid;
  const p = NX.store._load(uid);
  NX.store._loadPromise = p.then(function (r) { NX.store._loadPromise = null; return r; },
    function (e) { NX.store._loadPromise = null; throw e; });
  return NX.store._loadPromise;
};

NX.store._load = function (uid) {
  NX.store.uid = uid;
  NX.store._syncedUid = uid;
  const ref = NX.store.ref(uid);
  let legacyState = null;
  return ref.get().then(function (doc) {
    legacyState = (doc.exists && doc.data() && doc.data().state) || null;
    return ref.collection('data').doc('meta').get();
  }).then(function (metaSnap) {
    const meta = metaSnap.exists ? metaSnap.data() : null;
    const reads = NX.store.COLLECTIONS.map(function (c) { return ref.collection(c).get(); });
    return Promise.all(reads).then(function (snaps) {
      const cols = {};
      NX.store.COLLECTIONS.forEach(function (c, i) {
        cols[c] = snaps[i].docs.map(function (d) { return d.data(); });
      });

      /* الترحيل يُقرَّر من وجود المستند القديم نفسه، لا من وجود الإعدادات:
         مستند قديم موجود = هناك ما يجب ترحيله، حتى لو كُتبت الإعدادات سابقًا. */
      if (legacyState) {
        return NX.store.migrate(ref, legacyState).then(function (res) {
          if (res.status === 'done' || res.status === 'verified') {
            const m = {};
            NX.store.META_FIELDS.forEach(function (k) { m[k] = legacyState[k]; });
            NX.store.COLLECTIONS.forEach(function (c) { cols[c] = legacyState[c] || []; });
            return { meta: meta || m, cols: cols, migrated: true, migration: res };
          }
          /* فشل أو لم يكتمل: نفتح بما هو موجود في السحابة ونُعلن الحالة،
             والمستند القديم يبقى كما هو ليُستأنف في التحميل القادم. */
          return { meta: meta, cols: cols, migrated: false, migration: res };
        });
      }
      if (!meta) return { meta: null, cols: cols, migrated: false, migration: null };
      return { meta: meta, cols: cols, migrated: false, migration: null };
    });
  }).then(function (res) {
    const assembled = {};
    /* لا قائمة بيضاء: نأخذ كل حقل موجود في مستند الإعدادات ونحذف الأختام فقط،
       حتى لا يُسقَط أي حقل بيانات لا نعرفه عند التحميل ثم يُمحى عند الكتابة. */
    Object.keys(res.meta || {}).forEach(function (k) {
      if (NX.store.STAMPS.indexOf(k) === -1) assembled[k] = res.meta[k];
    });
    NX.store.metaKeys = Object.keys(assembled).length ? Object.keys(assembled) : NX.store.META_FIELDS.slice();
    NX.store.COLLECTIONS.forEach(function (c) { assembled[c] = res.cols[c] || []; });
    NX.store.ready = true;
    NX.store.online = true;
    NX.store.lastSync = NX.now();
    NX.store._synced = NX.store.snapshot(assembled);
    NX.store.status = 'synced';
    NX.store.migration = res.migration || null;
    if (res.migration && res.migration.status === 'failed') {
      NX.store.status = 'failed';
      NX.store.lastError = 'migration-incomplete';
      if (NX.toast) NX.toast('الترحيل لم يكتمل — بياناتك القديمة محفوظة كما هي وسيُستأنف', 'warn');
    }
    return NX.store.loadConflicts().then(function () {
      NX.store.outbox().forEach(function (c) { NX.store.addConflictLocal(c); });
      NX.store.flushOutbox();
      return assembled;
    });
  });
};

/* ============================================================
   تهيئة الشركة مرة واحدة فقط (بروتوكول صريح)
   جهاز واحد يستأجر التهيئة داخل معاملة، يكتب الحالة initializing،
   يزرع البيانات الافتراضية، يتحقق منها، ثم يعلنها ready.
   أي جهاز آخر يرى initializing ينتظر ولا يزرع ولا يكتب حالة فارغة.
   مستأجر متوقف (انقطاع) يُستأنف بعد مهلة — لا يبقى معلّقًا للأبد.
   ============================================================ */
NX.store.INIT_LEASE_MS = 60000;

NX.store.initRef = function (ref) { return ref.collection('data').doc('init'); };

NX.store.claimInit = function (uid) {
  const ref = NX.store.ref(uid);
  const db = NX.cloud.db;
  const iref = NX.store.initRef(ref);
  const me = NX.store.device();
  const nowMs = Date.now();
  if (!db || !db.runTransaction) {
    return Promise.reject(Object.assign(new Error('transactions-required'), { code: 'failed-precondition' }));
  }
  return db.runTransaction(function (tx) {
    return tx.get(iref).then(function (s) {
      const cur = s.exists ? s.data() : null;
      if (cur && cur.status === 'ready') return { state: 'ready', info: cur };
      if (cur && cur.status === 'initializing') {
        const beat = Date.parse(cur.heartbeatAt || cur.startedAt || 0) || 0;
        const age = nowMs - beat;
        if (cur.device !== me && age < NX.store.INIT_LEASE_MS) return { state: 'busy', info: cur };
      }
      const claim = {
        status: 'initializing',
        device: me,
        startedAt: (cur && cur.startedAt) || NX.now(),
        heartbeatAt: NX.now(),
        attempts: ((cur && cur.attempts) || 0) + 1,
        schema: 1
      };
      tx.set(iref, claim);
      return { state: 'claimed', info: claim };
    });
  });
};

NX.store.heartbeatInit = function (uid) {
  const iref = NX.store.initRef(NX.store.ref(uid));
  return iref.set({ heartbeatAt: NX.now() }, { merge: true }).catch(function () {});
};

NX.store.markInitReady = function (uid, seeded, claim) {
  const iref = NX.store.initRef(NX.store.ref(uid));
  const rec = {
    status: 'ready',
    device: NX.store.device(),
    startedAt: (claim && claim.startedAt) || NX.now(),
    attempts: (claim && claim.attempts) || 1,
    readyAt: NX.now(),
    heartbeatAt: NX.now(),
    seeded: seeded || 0,
    schema: 1
  };
  return iref.set(rec, { merge: true }).then(function () { return rec; });
};

NX.store.initStatus = function (uid) {
  return NX.store.initRef(NX.store.ref(uid)).get()
    .then(function (s) { return s.exists ? s.data() : null; })
    .catch(function () { return null; });
};

/* التهيئة الكاملة: استئجار ثم زرع ثم تحقق ثم ready */
NX.store.initCompany = function (uid, state) {
  const ref = NX.store.ref(uid);
  return NX.store.claimInit(uid).then(function (r) {
    if (r.state === 'ready') return { state: 'ready' };
    if (r.state === 'busy') return { state: 'busy', holder: r.info && r.info.device };
    const snap = NX.store.snapshot(state);
    const plan = [{ col: '__meta__', items: [{ id: 'meta', data: snap.meta }] }];
    NX.store.COLLECTIONS.forEach(function (c) {
      plan.push({ col: c, items: (snap.cols[c] || []).map(function (it, i) { return { id: NX.store.itemId(it, i), data: it }; }) });
    });
    let seeded = 0;
    plan.forEach(function (p) { seeded += p.items.length; });
    return NX.store.writeAll(ref, snap.meta, snap.cols)
      .then(function () { return NX.store.heartbeatInit(uid); })
      .then(function () { return NX.store.migrationVerify(ref, plan); })
      .then(function (check) {
        if (!check.ok) {
          const err = new Error('seed-verify-failed');
          err.mismatch = check.mismatch;
          throw err;
        }
        return NX.store.markInitReady(uid, seeded, r.info);
      })
      .then(function () { return { state: 'ready', seeded: seeded }; });
  });
};

/* انتظار جهاز آخر يُنشئ الشركة: قراءة فقط، بلا أي كتابة */
NX.store.waitForInit = function (uid, timeoutMs) {
  const until = Date.now() + (timeoutMs || 30000);
  const poll = function () {
    return NX.store.initStatus(uid).then(function (st) {
      if (st && st.status === 'ready') return { state: 'ready' };
      if (Date.now() > until) return { state: 'timeout', info: st };
      return new Promise(function (res) { setTimeout(res, 1500); }).then(poll);
    });
  };
  return poll();
};

/* تهيئة واحدة مشتركة: مسار الدخول ومسار تغيّر حالة الحساب قد يطلبان التهيئة
   في اللحظة نفسها. وعد واحد لكل حساب يمنع زرعًا مزدوجًا من الجهاز نفسه. */
NX.store._ensuring = {};
NX.store.ensureCompany = function (uid, state) {
  if (NX.store._ensuring[uid]) return NX.store._ensuring[uid];
  const p = NX.store.initCompany(uid, state).then(function (r) {
    if (r.state === 'ready') return NX.store.load(uid);
    return NX.store.waitForInit(uid, 30000).then(function (w) {
      if (w.state !== 'ready') {
        throw Object.assign(new Error('جهاز آخر يُنشئ الشركة الآن — أعد المحاولة بعد لحظات'), { code: 'init-busy' });
      }
      return NX.store.load(uid);
    });
  });
  NX.store._ensuring[uid] = p.then(function (v) {
    delete NX.store._ensuring[uid];
    return v;
  }, function (e) {
    delete NX.store._ensuring[uid];
    throw e;
  });
  return NX.store._ensuring[uid];
};

/* ============================================================
   الترحيل الآمن: حالة صريحة + استئناف من المؤشر + تحقق قبل المسح
   حالة في companies/{uid}/data/migration:
   { status: not_started | in_progress | verified | done | failed, cursor, written, ... }
   لا يُمسح المستند القديم إلا بعد قراءة كل ما كُتب ومقارنته بالمصدر.
   ============================================================ */
NX.store.MIGRATION_BATCH = 200;

NX.store.migrationRef = function (ref) { return ref.collection('data').doc('migration'); };

NX.store.stripStamps = function (x) {
  const o = NX.store.clean(x || {});
  ['_rev', '_updAt', '_by', '_lastOp'].forEach(function (k) { delete o[k]; });
  return o;
};

/* خطة الترحيل: الإعدادات أولًا ثم كل مجموعة بالترتيب */
NX.store.migrationPlan = function (legacy, migratedAt) {
  const dev = NX.store.device();
  const stamp = function (d) {
    const o = NX.store.clean(d);
    if (!o._rev) o._rev = 1;
    if (!o._updAt) o._updAt = NX.now();
    if (!o._by) o._by = dev;
    return o;
  };
  const plan = [];
  const meta = {};
  NX.store.META_FIELDS.forEach(function (k) { meta[k] = legacy[k]; });
  meta.schema = legacy.schema || 1;
  meta.migratedAt = migratedAt || NX.now();
  meta.migratedFrom = 'single-document';
  plan.push({ col: '__meta__', items: [{ id: 'meta', data: stamp(meta) }] });
  NX.store.COLLECTIONS.forEach(function (c) {
    const items = (legacy[c] || []).map(function (it, i) {
      return { id: NX.store.itemId(it, i), data: stamp(it) };
    });
    plan.push({ col: c, items: items });
  });
  return plan;
};

NX.store.migrate = function (ref, legacy) {
  return NX.store.migrationRef(ref).get().then(function (s) {
    let st = s.exists ? s.data() : null;
    /* خطة ثابتة عبر الاستئنافات: نفس startedAt ونفس migratedAt */
    const startedAt = (st && st.startedAt) || NX.now();
    const plan = NX.store.migrationPlan(legacy, startedAt);
    const total = plan.reduce(function (a, p) { return a + p.items.length; }, 0);
    /* مكتمل سابقًا ومُتحقَّق منه: لا شيء نفعله (حتى لو بقي المستند القديم، نُكمل مسحه) */
    if (st && st.status === 'done') {
      if (!legacy) return { status: 'done', state: st };
      return { status: 'done', state: st };
    }
    if (!st || st.status === 'not_started' || !st.cursor || st.total !== total) {
      st = { status: 'in_progress', cursor: { col: 0, index: 0 }, written: 0, total: total, startedAt: startedAt };
    } else {
      st = Object.assign({}, st, { status: 'in_progress' });
    }
    return NX.store.migrationSave(ref, st).then(function () {
      return NX.store.migrationWrite(ref, plan, st);
    }).then(function (afterWrite) {
      return NX.store.migrationVerify(ref, plan).then(function (check) {
        if (!check.ok) {
          return NX.store.migrationSave(ref, Object.assign({}, afterWrite, {
            status: 'failed', mismatch: check.mismatch.slice(0, 5), failedAt: NX.now()
          })).then(function (s2) { return { status: 'failed', state: s2, mismatch: check.mismatch }; });
        }
        return NX.store.migrationSave(ref, Object.assign({}, afterWrite, { status: 'verified', verifiedAt: NX.now() }))
          .then(function () {
            /* المسح بعد التحقق فقط */
            return ref.set({ state: null, migratedAt: NX.now() }, { merge: true });
          })
          .then(function () {
            return NX.store.migrationSave(ref, Object.assign({}, afterWrite, { status: 'done', completedAt: NX.now() }));
          })
          .then(function (s3) { return { status: 'done', state: s3 }; });
      });
    });
  }).catch(function (e) {
    return { status: 'failed', error: (e && (e.code || e.message)) || 'migration-error' };
  });
};

NX.store.migrationSave = function (ref, st) {
  const rec = NX.store.clean(Object.assign({}, st, { _updAt: NX.now() }));
  /* لا يُبتلع الخطأ: إن لم تُحفظ الحالة/المؤشر فلا يجوز أن يظن المستدعي أنها حُفظت */
  return NX.store.migrationRef(ref).set(rec).then(function () { return rec; })
    .catch(function (e) {
      const err = new Error('migration-state-save-failed');
      err.code = (e && e.code) || 'unavailable';
      err.state = rec;
      throw err;
    });
};

NX.store.migrationWrite = function (ref, plan, st) {
  const db = NX.cloud.db;
  let cursor = st.cursor || { col: 0, index: 0 };
  let written = st.written || 0;

  const step = function () {
    const entry = plan[cursor.col];
    if (!entry) return Promise.resolve(Object.assign({}, st, { cursor: cursor, written: written }));
    if (cursor.index >= entry.items.length) {
      cursor = { col: cursor.col + 1, index: 0 };
      return step();
    }
    const slice = entry.items.slice(cursor.index, cursor.index + NX.store.MIGRATION_BATCH);
    const batch = db.batch();
    slice.forEach(function (it) {
      const target = entry.col === '__meta__' ? ref.collection('data').doc('meta') : ref.collection(entry.col).doc(it.id);
      batch.set(target, it.data);
    });
    return batch.commit().then(function () {
      cursor = { col: cursor.col, index: cursor.index + slice.length };
      written += slice.length;
      /* المؤشر يُحفظ بعد كل دفعة: الانقطاع يعني استئنافًا من هنا */
      return NX.store.migrationSave(ref, Object.assign({}, st, { status: 'in_progress', cursor: cursor, written: written }))
        .then(function (saved) { st = saved; return step(); });
    });
  };
  return step();
};

/* تحقق: قراءة كل ما كُتب ومقارنة محتواه بالمصدر، لا العدّ فقط */
NX.store.migrationVerify = function (ref, plan) {
  const reads = plan.map(function (entry) {
    if (entry.col === '__meta__') {
      return ref.collection('data').doc('meta').get().then(function (s) {
        return { entry: entry, docs: s.exists ? [s.data()] : [] };
      });
    }
    return ref.collection(entry.col).get().then(function (s) {
      return { entry: entry, docs: s.docs.map(function (d) { return d.data(); }) };
    });
  });
  return Promise.all(reads).then(function (rows) {
    const mismatch = [];
    rows.forEach(function (row) {
      const got = {};
      if (row.entry.col === '__meta__') {
        if (row.docs[0]) got.meta = row.docs[0];
      } else {
        row.docs.forEach(function (d, i) { got[NX.store.itemId(d, i)] = d; });
      }
      const expected = {};
      row.entry.items.forEach(function (it) {
        expected[it.id] = true;
        const found = got[it.id];
        if (!found) { mismatch.push(row.entry.col + '/' + it.id + ':missing'); return; }
        if (!NX.store.same(NX.store.stripStamps(found), NX.store.stripStamps(it.data))) {
          mismatch.push(row.entry.col + '/' + it.id + ':differs');
        }
      });
      /* مقارنة في الاتجاهين: أي مستند زائد في السحابة يُفشل التحقق أيضًا */
      Object.keys(got).forEach(function (id) {
        if (!expected[id]) mismatch.push(row.entry.col + '/' + id + ':unexpected');
      });
    });
    return { ok: mismatch.length === 0, mismatch: mismatch };
  });
};

/* كتابة كاملة — تُستخدم في الترحيل فقط */
NX.store.writeAll = function (ref, meta, cols) {
  const db = NX.cloud.db;
  let batch = db.batch(), ops = 0, chain = Promise.resolve();
  const flushIfFull = function () {
    if (ops >= 400) {
      const b = batch;
      chain = chain.then(function () { return b.commit(); });
      batch = db.batch(); ops = 0;
    }
  };
  const m = NX.store.clean(meta);
  m._rev = 1; m._updAt = NX.now(); m._by = NX.store.device();
  batch.set(ref.collection('data').doc('meta'), m);
  ops++;
  NX.store.COLLECTIONS.forEach(function (c) {
    (cols[c] || []).forEach(function (item, i) {
      const d = NX.store.clean(item);
      if (!d._rev) { d._rev = 1; d._updAt = NX.now(); d._by = NX.store.device(); }
      batch.set(ref.collection(c).doc(NX.store.itemId(item, i)), d);
      ops++; flushIfFull();
    });
  });
  return chain.then(function () { return batch.commit(); });
};

/* ---------- حساب الفرق من لقطة ---------- */
NX.store.diffOps = function (synced, snap) {
  const ops = [];
  const metaNow = NX.store.clean(snap.meta);
  const metaBase = NX.store.clean(synced.meta || {});
  const stripStamps = function (m) {
    const o = NX.store.clean(m || {});
    ['_rev', '_updAt', '_by', '_lastOp'].forEach(function (k) { delete o[k]; });
    return o;
  };
  if (!NX.store.same(metaNow, stripStamps(metaBase))) {
    ops.push({ type: 'meta', col: 'meta', id: 'meta', data: metaNow, base: metaBase, opId: NX.store.opFor('meta/meta') });
  }
  NX.store.COLLECTIONS.forEach(function (c) {
    const before = NX.store.mapById((synced.cols || {})[c] || []);
    const after = NX.store.mapById(snap.cols[c] || []);
    Object.keys(after).forEach(function (id) {
      if (!NX.store.same(after[id], before[id])) {
        ops.push({
          type: 'set', col: c, id: id, data: after[id],
          base: before[id] ? NX.store.clean(before[id]) : null,
          opId: NX.store.opFor(c + '/' + id)
        });
      }
    });
    Object.keys(before).forEach(function (id) {
      if (!after[id]) {
        ops.push({
          type: 'delete', col: c, id: id, data: null,
          base: NX.store.clean(before[id]),
          opId: NX.store.opFor(c + '/' + id)
        });
      }
    });
  });
  return ops;
};

/* ---------- الكتابة ---------- */
NX.store.queue = function (state) {
  if (!NX.store.ready || !NX.store.uid) return;
  NX.store.markPending();
  if (NX.store.status !== 'uploading' && NX.store.status !== 'uncertain') {
    NX.store.status = 'local';
    NX.store.updateUi();
  }
  clearTimeout(NX.store._timer);
  NX.store._timer = setTimeout(function () { NX.store.flush(); }, 600);
};

NX.store.scheduleRetry = function () {
  if (NX.store._retryTimer) return;
  NX.store._retry = Math.min((NX.store._retry || 0) + 1, 6);
  const wait = Math.min(30000, 1000 * Math.pow(2, NX.store._retry - 1));
  NX.store._retryTimer = setTimeout(function () {
    NX.store._retryTimer = null;
    NX.store.flush();
  }, wait);
};

NX.store.flush = function () {
  if (!NX.store.ready || !NX.store.uid) return Promise.resolve(false);
  if (NX.store._writing) { NX.store._dirty = true; return Promise.resolve(false); }
  NX.store._writing = true;
  NX.store.status = 'uploading';
  NX.store.updateUi();

  let rounds = 0;
  const step = function () {
    /* حاجز ضد أي حلقة لا تنتهي: 50 جولة كحد أقصى في الرفعة الواحدة */
    if (++rounds > 50) {
      return Promise.reject(Object.assign(new Error('flush-loop'), { code: 'internal' }));
    }
    /* لقطة ثابتة قبل حساب الفرق — والكتابة منها هي */
    const snap = NX.store.freeze(NX.store.snapshot(NX.state));
    const ops = NX.store.diffOps(NX.store._synced, snap);
    if (!ops.length) return Promise.resolve({ ok: true });

    return NX.store.commit(ops).then(function (res) {
      NX.store.applyResults(res);
      if (res.uncertain) return { ok: false, uncertain: true };
      NX.store.lastSync = NX.now();
      NX.store.lastError = null;
      NX.store._retry = 0;
      if (res.conflicts && res.conflicts.length) NX.store.notifyConflict(res.conflicts);
      /* هل تغيّرت الحالة أثناء الكتابة؟ */
      if (!NX.store.same(NX.store.snapshot(NX.state), NX.store._synced)) NX.store._dirty = true;
      if (NX.store._dirty) { NX.store._dirty = false; return step(); }
      return { ok: true };
    });
  };

  return step().then(function (r) {
    NX.store._writing = false;
    if (r.ok) {
      NX.store.status = 'synced';
      NX.store.online = true;
      NX.store.clearPending();
      NX.store.drainRemote();
    } else {
      NX.store.status = 'uncertain';
      NX.store.markPending();
      NX.store.scheduleRetry();
    }
    NX.store.updateUi();
    return r.ok;
  }).catch(function (err) {
    NX.store._writing = false;
    NX.store.online = false;
    NX.store.status = 'failed';
    NX.store.lastError = (err && (err.code || err.message)) || 'write-failed';
    NX.store.markPending();
    NX.store.updateUi();
    NX.store.scheduleRetry();
    return false;
  });
};

/* ---------- قرار الكتابة: نسخة السيرفر هي الحكم ---------- */
NX.store.decide = function (op, server, now, by) {
  const key = op.col + '/' + op.id;
  const base = op.base || null;
  const knownRev = (base && base._rev) || 0;
  const serverRev = (server && server._rev) || 0;

  /* هذه العملية نفسها طبّقت سابقًا (إعادة محاولة بعد مهلة) */
  if (server && server._lastOp && server._lastOp === op.opId) {
    return { action: 'already', key: key, server: NX.store.clean(server) };
  }

  /* كتابة سبقتها كتابة من نفس الجهاز ليست تعارضًا: لا يمكن أن تُفقد بيانات جهاز آخر.
     (يحدث في أول تشغيل حين يُكتب المستند مرتين في نفس الثانية.) */
  if (server && server._by && server._by === by) {
    if (op.type === 'delete') return { action: 'delete', key: key };
    const data = NX.store.clean(op.data);
    data._rev = serverRev + 1;
    data._updAt = now;
    data._by = by;
    data._lastOp = op.opId;
    return { action: 'write', key: key, data: data };
  }

  /* مستند الإعدادات فقط: فروق حقول حساب المالك (uid/lastLogin/createdAt) تُدمج
     ولا تُعلن تعارضًا — لا تُفقد أي بيانات ولا تُدهس. لا يمتد هذا لأي مستند آخر. */
  if (op.type === 'meta' && server && serverRev !== knownRev) {
    const merged = NX.store.mergeMetaBookkeeping(op.data, server);
    if (merged) {
      merged._rev = serverRev + 1;
      merged._updAt = now;
      merged._by = by;
      merged._lastOp = op.opId;
      return { action: 'write', key: key, data: merged };
    }
  }

  /* كتابة محتواها مطابق لما في السيرفر ليست تعارضًا ولا تُكتب مرة أخرى */
  if (server && op.type !== 'delete') {
    if (NX.store.same(NX.store.substantive(op.data), NX.store.substantive(server))) {
      return { action: 'already', key: key, server: NX.store.clean(server) };
    }
  }

  if (op.type !== 'delete') {
    if (server && serverRev !== knownRev) {
      return { action: 'conflict', key: key, conflict: NX.store.makeConflict(op, server, 'stale-write', now, by) };
    }
    const data = NX.store.clean(op.data);
    data._rev = serverRev + 1;
    data._updAt = now;
    data._by = by;
    data._lastOp = op.opId;
    return { action: 'write', key: key, data: data };
  }

  /* حذف */
  if (!server) return { action: 'none', key: key };
  if (serverRev !== knownRev) {
    return { action: 'conflict', key: key, conflict: NX.store.makeConflict(op, server, 'stale-delete', now, by) };
  }
  return { action: 'delete', key: key };
};

/* دمج حقول حساب المالك فقط: يُرجع نسخة مدموجة إذا كانت كل الفروق الأخرى معدومة */
NX.store.META_BOOKKEEPING = ['uid', 'lastLogin', 'createdAt'];

NX.store.mergeMetaBookkeeping = function (localMeta, serverMeta) {
  const cleanOwner = function (m) {
    const o = NX.store.clean(m || {});
    ['_rev', '_updAt', '_by', '_lastOp'].forEach(function (k) { delete o[k]; });
    if (o.owner && typeof o.owner === 'object') {
      const owner = Object.assign({}, o.owner);
      NX.store.META_BOOKKEEPING.forEach(function (k) { delete owner[k]; });
      o.owner = owner;
    }
    return o;
  };
  if (!NX.store.same(cleanOwner(localMeta), cleanOwner(serverMeta))) return null;
  const out = NX.store.clean(localMeta || {});
  const so = (serverMeta && serverMeta.owner) || {};
  out.owner = Object.assign({}, out.owner || {});
  NX.store.META_BOOKKEEPING.forEach(function (k) { if (so[k] !== undefined) out.owner[k] = NX.store.clean(so[k]); });
  return out;
};

NX.store.makeConflict = function (op, server, kind, now, by) {
  return {
    id: 'cnf-' + String(op.opId || NX.uid('op')).replace(/^op-/, ''),
    col: op.col,
    itemId: op.id,
    kind: kind,
    status: 'unresolved',
    baseRev: (op.base && op.base._rev) || 0,
    serverRev: (server && server._rev) || 0,
    local: op.type === 'delete' ? null : NX.store.clean(op.data),
    localKind: op.type,
    remote: NX.store.clean(server),
    localTs: (op.data && op.data._updAt) || now,
    remoteTs: (server && server._updAt) || null,
    localDevice: (op.data && op.data._by) || by,
    remoteDevice: (server && server._by) || null,
    detectedAt: now,
    detectedBy: by,
    resolution: null,
    resolvedAt: null,
    _rev: 1,
    schema: 1
  };
};

/* ---------- تنفيذ العمليات في معاملة Firestore ---------- */
NX.store.commit = function (ops) {
  const ref = NX.store.ref();
  const db = NX.cloud.db;
  const now = NX.now();
  const by = NX.store.device();

  const docRef = function (op) {
    return op.type === 'meta' ? ref.collection('data').doc('meta') : ref.collection(op.col).doc(op.id);
  };

  const txWork = function (tx) {
    /* كل القراءات أولًا — شرط معاملات Firestore */
    const reads = ops.map(function (op) {
      return tx.get(docRef(op)).then(function (s) {
        return { op: op, exists: s.exists, data: s.exists ? s.data() : null };
      });
    });
    return Promise.all(reads).then(function (rows) {
      const out = { written: {}, deleted: {}, conflicts: [], keys: [] };
      rows.forEach(function (row) {
        const d = NX.store.decide(row.op, row.exists ? row.data : null, now, by);
        NX.store.trace('decide', {
          key: d.key, action: d.action, by: by, opId: row.op.opId,
          serverBy: row.data && row.data._by, serverRev: (row.data && row.data._rev) || 0,
          knownRev: (row.op.base && row.op.base._rev) || 0
        });
        if (d.action === 'write') {
          tx.set(docRef(row.op), d.data);
          out.written[d.key] = d.data;
        } else if (d.action === 'delete') {
          tx.delete(docRef(row.op));
          out.deleted[d.key] = true;
        } else if (d.action === 'already') {
          out.written[d.key] = d.server;
        } else if (d.action === 'none') {
          if (row.op.type === 'delete') out.deleted[d.key] = true;
        } else if (d.action === 'conflict') {
          tx.set(ref.collection(NX.store.CONFLICT_COL).doc(d.conflict.id), d.conflict);
          out.conflicts.push(d.conflict);
        }
      });
      return out;
    });
  };

  const run = function () {
    /* فشل مغلق: بلا معاملات لا تُكتب بيانات الشركة بقراءة ثم كتابة منفصلتين */
    if (!db.runTransaction) {
      return Promise.reject(Object.assign(new Error('transactions-required'), { code: 'failed-precondition' }));
    }
    return db.runTransaction(txWork);
  };

  let timedOut = false;
  const guard = new Promise(function (_, reject) {
    setTimeout(function () {
      timedOut = true;
      reject(Object.assign(new Error('commit timeout'), { code: 'deadline-exceeded' }));
    }, NX.store.COMMIT_TIMEOUT);
  });

  return Promise.race([run(), guard]).then(function (out) {
    return out;
  }, function (err) {
    if (timedOut || (err && err.code === 'deadline-exceeded')) {
      /* المهلة ليست دليل توقف: نُطابق مع السيرفر قبل أي إعادة محاولة */
      return NX.store.reconcileUncertain(ops);
    }
    throw err;
  });
};

/* نتيجة غير مؤكدة: نقرأ السيرفر ونرى هل وصلت الكتابة فعلًا */
NX.store.reconcileUncertain = function (ops) {
  const ref = NX.store.ref();
  const reads = ops.map(function (op) {
    const dr = op.type === 'meta' ? ref.collection('data').doc('meta') : ref.collection(op.col).doc(op.id);
    return dr.get().then(function (s) { return { op: op, exists: s.exists, data: s.exists ? s.data() : null }; })
      .catch(function () { return { op: op, exists: null, data: null }; });
  });
  return Promise.all(reads).then(function (rows) {
    const out = { written: {}, deleted: {}, conflicts: [], keys: [], uncertain: false };
    rows.forEach(function (row) {
      const op = row.op, key = op.col + '/' + op.id;
      if (row.exists === null) { out.uncertain = true; return; }   /* لم نتمكن من التحقق */
      if (row.data && row.data._lastOp && row.data._lastOp === op.opId) { out.written[key] = NX.store.clean(row.data); return; }
      if (op.type === 'delete' && !row.exists) { out.deleted[key] = true; return; }
      out.uncertain = true;   /* لم تصل — تبقى معلّقة وتُعاد بنفس معرّف العملية */
    });
    return out;
  });
};

/* ---------- تطبيق نتائج الكتابة ---------- */
NX.store.applyResults = function (res) {
  const written = res.written || {};
  const deleted = res.deleted || {};
  const conflicts = res.conflicts || [];

  const next = { meta: NX.store.clean(NX.store._synced.meta || {}), cols: {} };
  NX.store.COLLECTIONS.forEach(function (c) {
    next.cols[c] = (NX.store._synced.cols[c] || []).map(function (it) { return NX.store.clean(it); });
  });

  Object.keys(written).forEach(function (key) {
    const parts = key.split('/'), col = parts[0], id = parts[1];
    if (col === 'meta') { next.meta = NX.store.clean(written[key]); NX.store.stampLive(col, id, written[key]); return; }
    const list = next.cols[col] || (next.cols[col] = []);
    const i = list.findIndex(function (it, n) { return NX.store.itemId(it, n) === id; });
    if (i >= 0) list[i] = NX.store.clean(written[key]); else list.push(NX.store.clean(written[key]));
    NX.store.stampLive(col, id, written[key]);
    NX.store.trace('written', { key: key, by: written[key] && written[key]._by, rev: written[key] && written[key]._rev });
  });

  Object.keys(deleted).forEach(function (key) {
    const parts = key.split('/'), col = parts[0], id = parts[1];
    if (col === 'meta') return;
    next.cols[col] = (next.cols[col] || []).filter(function (it, n) { return NX.store.itemId(it, n) !== id; });
  });

  conflicts.forEach(function (cnf) {
    if (cnf.col === 'meta') {
      NX.store.META_FIELDS.forEach(function (k) { if (cnf.remote && cnf.remote[k] !== undefined) NX.state[k] = NX.store.clean(cnf.remote[k]); });
      next.meta = NX.store.clean(cnf.remote);
    } else {
      NX.store.setLiveItem(cnf.col, cnf.itemId, cnf.remote);
      const list = next.cols[cnf.col] || (next.cols[cnf.col] = []);
      const i = list.findIndex(function (it, n) { return NX.store.itemId(it, n) === cnf.itemId; });
      if (i >= 0) list[i] = NX.store.clean(cnf.remote); else list.push(NX.store.clean(cnf.remote));
    }
    NX.store.addConflictLocal(cnf);
    NX.store.trace('conflict-created', { key: cnf.col + '/' + cnf.itemId, kind: cnf.kind, localBy: cnf.localDevice, remoteBy: cnf.remoteDevice, source: 'commit' });
  });

  NX.store._synced = next;
  /* معرّف العملية يبقى حتى تُحسم فعلًا — بهذا لا يتكرر التطبيق بعد مهلة */
  NX.store.clearOps(Object.keys(written).concat(Object.keys(deleted))
    .concat(conflicts.map(function (c) { return c.col + '/' + c.itemId; })));
};

/* ختم الكتابة على العنصر الحيّ */
NX.store.stampLive = function (col, id, data) {
  if (col === 'meta') {
    NX.store.META_FIELDS.forEach(function (k) { if (data && data[k] !== undefined && !NX.store._applyingRemote) NX.state[k] = NX.store.clean(data[k]); });
    if (NX.state) { NX.state.__metaRev = data && data._rev; }
    return;
  }
  const list = (NX.state && NX.state[col]) || [];
  const idx = list.findIndex(function (it, n) { return NX.store.itemId(it, n) === id; });
  if (idx < 0) return;
  ['_rev', '_updAt', '_by', '_lastOp'].forEach(function (f) { if (data && data[f] !== undefined) list[idx][f] = data[f]; });
};

NX.store.setLiveItem = function (col, id, data) {
  const list = (NX.state && NX.state[col]) || [];
  const idx = list.findIndex(function (it, n) { return NX.store.itemId(it, n) === id; });
  if (data === null || data === undefined) { if (idx >= 0) list.splice(idx, 1); return; }
  if (idx >= 0) list[idx] = NX.store.clean(data);
  else list.push(NX.store.clean(data));
};

/* ---------- سجل التعارضات (دائم في السحابة) ---------- */
NX.store.addConflictLocal = function (cnf) {
  const i = NX.store.conflicts.findIndex(function (c) { return c.id === cnf.id; });
  if (i >= 0) NX.store.conflicts[i] = cnf;
  else NX.store.conflicts.unshift(cnf);
  NX.store.conflicts.sort(function (a, b) { return String(b.detectedAt || '').localeCompare(String(a.detectedAt || '')); });
};

NX.store.loadConflicts = function () {
  if (!NX.cloud.db || !NX.store.uid) return Promise.resolve([]);
  return NX.store.ref().collection(NX.store.CONFLICT_COL).get().then(function (s) {
    NX.store.conflicts = s.docs.map(function (d) { return d.data(); })
      .sort(function (a, b) { return String(b.detectedAt || '').localeCompare(String(a.detectedAt || '')); });
    return NX.store.conflicts;
  }).catch(function () { return NX.store.conflicts; });
};

NX.store.outbox = function () {
  try { return JSON.parse(localStorage.getItem(NX.store._outboxKey) || '[]') || []; } catch (e) { return []; }
};

NX.store.saveOutbox = function (list) {
  try { localStorage.setItem(NX.store._outboxKey, JSON.stringify(list)); } catch (e) {}
};

NX.store.outboxPut = function (cnf) {
  const list = NX.store.outbox().filter(function (c) { return c.id !== cnf.id; });
  list.push(NX.store.clean(cnf));
  NX.store.saveOutbox(list);
};

NX.store.outboxDrop = function (id) {
  NX.store.saveOutbox(NX.store.outbox().filter(function (c) { return c.id !== id; }));
};

/* تعارضات لم تُثبَّت في السحابة بعد — تُعرض وتُحفظ محليًا حتى تُثبَّت */
NX.store.unsavedConflicts = function () { return NX.store.outbox().length; };

NX.store.pushConflict = function (cnf) {
  if (!NX.cloud.db || !NX.store.uid) return Promise.resolve(false);
  return NX.store.ref().collection(NX.store.CONFLICT_COL).doc(cnf.id).set(NX.store.clean(cnf))
    .then(function () { return true; })
    .catch(function () { NX.store.lastError = 'conflict-save-failed'; return false; });
};

NX.store.scheduleOutboxRetry = function () {
  if (NX.store._outboxTimer) return;
  NX.store._outboxTimer = setTimeout(function () {
    NX.store._outboxTimer = null;
    NX.store.flushOutbox();
  }, 4000);
};

NX.store.flushOutbox = function () {
  const list = NX.store.outbox();
  if (!list.length) return Promise.resolve(true);
  let chain = Promise.resolve(), failed = 0;
  list.forEach(function (c) {
    chain = chain.then(function () {
      return NX.store.pushConflict(c).then(function (ok) {
        if (ok) NX.store.outboxDrop(c.id); else failed++;
      });
    });
  });
  return chain.then(function () {
    NX.store.updateUi();
    if (failed) NX.store.scheduleOutboxRetry();
    return failed === 0;
  });
};

/* حفظ التعارض: محلي دائم أولًا (صندوق صادر) ثم السحابة.
   لا يُزال من الصندوق إلا بعد تأكيد Firestore. */
NX.store.saveConflict = function (cnf) {
  const rec = NX.store.clean(cnf);
  if (rec._rev === undefined) rec._rev = 1;
  NX.store.addConflictLocal(rec);
  NX.store.outboxPut(rec);
  NX.store.updateUi();
  return NX.store.pushConflict(rec).then(function (ok) {
    if (ok) {
      NX.store.outboxDrop(rec.id);
      const i = NX.store.conflicts.findIndex(function (c) { return c.id === rec.id; });
      if (i >= 0) NX.store.conflicts[i] = Object.assign({}, NX.store.conflicts[i], { _rev: rec._rev });
    } else {
      NX.store.scheduleOutboxRetry();
    }
    NX.store.updateUi();
    return rec;
  });
};

NX.store.unresolved = function () {
  return NX.store.conflicts.filter(function (c) { return c.status === 'unresolved'; });
};

NX.store.notifyConflict = function (list) {
  const first = list[0];
  const label = (first && first.remote && (first.remote.title || first.remote.name)) ||
    (first && first.local && (first.local.title || first.local.name)) || (first && first.itemId) || '';
  if (NX.notify) {
    NX.notify('conflict', 'تعديل متعارض على نفس العنصر',
      'جهاز آخر عدّل «' + (label || (first && first.col) || '') + '» أثناء عملك. نسخة السيرفر هي الظاهرة الآن، ونسختك محفوظة كاملة في «التعارضات» ولم تُفقد.', { screen: 'conflicts' });
  }
  if (NX.toast) NX.toast('تعارض: نسختك محفوظة في «التعارضات»', 'warn');
  NX.store.updateUi();
};

/* ---------- مزاوجة تعديلات محلية معلّقة مع السحابة قبل استبدال أي شيء ---------- */
NX.store.reconcile = function (local, cloud) {
  const out = NX.store.clean(cloud || {});
  if (!local) return out;
  const made = [];
  const conflictFor = function (col, id, localItem, remoteItem, kind) {
    return {
      id: 'cnf-' + NX.uid('r').replace(/^r-/, ''),
      col: col, itemId: id, kind: kind, status: 'unresolved',
      baseRev: (localItem && localItem._rev) || 0,
      serverRev: (remoteItem && remoteItem._rev) || 0,
      local: localItem ? NX.store.clean(localItem) : null,
      localKind: localItem ? 'set' : 'delete',
      remote: NX.store.clean(remoteItem),
      localTs: (localItem && localItem._updAt) || NX.now(),
      remoteTs: (remoteItem && remoteItem._updAt) || null,
      localDevice: (localItem && localItem._by) || NX.store.device(),
      remoteDevice: (remoteItem && remoteItem._by) || null,
      detectedAt: NX.now(),
      detectedBy: NX.store.device(),
      resolution: null, resolvedAt: null, schema: 1
    };
  };

  NX.store.COLLECTIONS.forEach(function (c) {
    const cloudItems = NX.store.mapById(out[c] || []);
    (local[c] || []).forEach(function (it, i) {
      const id = NX.store.itemId(it, i);
      const remote = cloudItems[id];
      if (!remote) { cloudItems[id] = NX.store.clean(it); return; }
      if (NX.store.same(remote, it)) return;
      const localRev = (it && it._rev) || 0;
      const remoteRev = (remote && remote._rev) || 0;
      if (localRev === remoteRev) { cloudItems[id] = NX.store.clean(it); return; }
      made.push(conflictFor(c, id, it, remote, 'login-reconcile'));
      cloudItems[id] = NX.store.clean(remote);
    });
    out[c] = Object.keys(cloudItems).map(function (k) { return cloudItems[k]; });
  });

  const localOwner = local.owner || {}, cloudOwner = out.owner || {};
  if (!NX.store.same(localOwner, cloudOwner)) {
    const lr = localOwner._rev || 0, cr = cloudOwner._rev || 0;
    if (lr === cr) out.owner = NX.store.clean(localOwner);
    else if (localOwner.uid) { made.push(conflictFor('meta', 'meta', localOwner, cloudOwner, 'login-reconcile')); }
  }

  made.forEach(function (cnf) { NX.store.saveConflict(cnf); });
  return out;
};

/* ============================================================
   عمل الموظفين الآلي: مستند العمل يكتبه البوت تحت
   reports/{uid}/employeeWork/{date} (المسار الوحيد الذي تسمح به القواعد)،
   والتطبيق هنا يحوّله إلى مهمة حقيقية باسم الموظف، بصلاحيات المالك،
   وبمعرّف ومحتوى ثابتين: فتح التطبيق مرتين أو جهازين لا يُنشئ نسختين.
   ============================================================ */
NX.store.aiWorkTaskId = function (date, empId) { return 'TSK-AI-' + date + '-' + empId; };

NX.store.AI_PAGE = 10;
NX.store.AI_MAX_PAGES = 40;
NX.store._aiWatermarkKey = 'nexus.aiwork.watermark.v1';

NX.store.aiWatermark = function (uid) {
  try {
    const all = JSON.parse(localStorage.getItem(NX.store._aiWatermarkKey) || '{}');
    return all[uid] || '';
  } catch (e) { return ''; }
};
NX.store.setAiWatermark = function (uid, date) {
  if (!uid || !date) return;
  try {
    const all = JSON.parse(localStorage.getItem(NX.store._aiWatermarkKey) || '{}');
    if (!all[uid] || String(date) < String(all[uid])) all[uid] = date;
    localStorage.setItem(NX.store._aiWatermarkKey, JSON.stringify(all));
  } catch (e) { /* التخزين المحلي ليس حرجًا */ }
};

/* حالة القراءة معروضة في الواجهة: لا نُخفي فشلًا أبدًا */
NX.store.aiWork = { status: 'idle', added: 0, updated: 0, scanned: 0, error: null, at: null };
NX.store.aiPrivacy = null;

/* تحويل مستند عمل واحد. يعيد {added, updated, held}:
   - added: مهمة جديدة
   - updated: نسخة أحدث لنفس اليوم حلت محل السابقة (نفس المعرّف، لا نسخة ثانية)
   - held: مهمة معتمدة لم تُستبدل، وسُجّل ذلك في سجلها
*/
/* خبرة حقيقية فقط: تُمنح على مخرج وُجد فعلًا، بمرّة واحدة لكل (مهمة، تشغيل)،
   ومصدرها مسجَّل على القيد نفسه حتى يمكن تتبّعه. لا خبرة للوجود ولا لقول نموذج. */
NX.store.WORK_XP = { memo: 10, review: 6 };
NX.store.MIN_DELIVERABLE_CHARS = 120;

NX.store.awardWorkXp = function (state, o) {
  if (!state || !o || !o.employeeId || !o.taskId) return 0;
  const amount = Number(o.amount) || 0;
  if (amount <= 0) return 0;
  state.xpTx = state.xpTx || [];
  const key = 'xp-ai-' + o.runId + '-' + o.taskId;
  const exists = state.xpTx.some(function (t) {
    return t.id === key || (t.source === 'ai_work' && t.evidenceRef === o.taskId && t.aiRunId === o.runId);
  });
  if (exists) return 0;
  state.xpTx.push({
    id: key,
    employeeId: o.employeeId,
    amount: amount,
    reason: o.reason || '',
    criterion: o.criterion || '',
    evidenceType: 'record',
    evidenceRef: o.taskId,
    source: 'ai_work',
    aiRunId: o.runId,
    awardedBy: 'النظام — عمل موثّق',
    awardedById: 'system',
    ts: o.at || ''
  });
  const emp = (state.employees || []).filter(function (e) { return e.id === o.employeeId; })[0];
  if (emp) {
    emp.xp = state.xpTx.filter(function (t) { return t.employeeId === o.employeeId; })
      .reduce(function (a, t) { return a + Number(t.amount || 0); }, 0);
  }
  return 1;
};

NX.store.realXp = function (state, empId) {
  return (state.xpTx || []).filter(function (t) { return t.employeeId === empId; })
    .reduce(function (a, t) { return a + Number(t.amount || 0); }, 0);
};

/* تنبيه داخل صندوق الرئيس التنفيذي — معرّفه ثابت فلا يتكرر، ويُحدَّث نصّه إن تغيّر.
   التنبيه لا يعتمد شيئًا: يفتح الشاشة المرتبطة فقط. */
NX.store.INBOX_CATS = [
  { key: 'director', label: 'المدير الإداري' },
  { key: 'problem', label: 'مشكلات' },
  { key: 'approval', label: 'ترشيحات واعتمادات' },
  { key: 'report', label: 'تقارير' },
  { key: 'system', label: 'النظام' }
];

NX.store.inboxAdd = function (state, o) {
  if (!state || !o || !o.id) return 0;
  state.notifications = state.notifications || [];
  const ex = state.notifications.filter(function (n) { return n.id === o.id; })[0];
  if (ex) {
    if (String(ex.title) !== String(o.title) || String(ex.body) !== String(o.body)) {
      ex.title = o.title; ex.body = o.body; ex.ts = o.ts || ex.ts; ex.link = o.link || ex.link;
      return 1;
    }
    return 0;
  }
  state.notifications.unshift({
    id: o.id, ts: o.ts || '', type: o.cat || 'system', cat: o.cat || 'system',
    title: o.title || '', body: o.body || '', link: o.link || null, read: false, from: o.from || ''
  });
  if (state.notifications.length > 300) state.notifications.length = 300;
  return 1;
};

NX.store.materializeAiWork = function (state, work) {
  const out = { added: 0, updated: 0, held: 0, assigned: 0, xp: 0, inbox: 0 };
  if (!state || !work) return out;
  const date = String(work.date || '').trim();
  if (!date) return out;
  const runId = String(work.runId || date);
  state.tasks = state.tasks || [];
  state.problems = state.problems || [];

  if (work.ok === false) {
    const pid = 'PRB-AI-' + date;
    if (!state.problems.some(function (x) { return x.id === pid; })) {
      state.problems.push({
        id: pid,
        title: work.quota
          ? 'نفد الحد المجاني للنموذج: لم يُنتج الموظف مخرج اليوم'
          : 'تعذّر تشغيل نموذج الموظف: لم يُنتج مخرج',
        employeeId: work.employeeId || '',
        severity: work.quota ? 'medium' : 'high',
        status: 'open',
        ts: work.at || '',
        cause: String(work.error || 'لم يصل سبب من سجل التشغيل.').slice(0, 600),
        actions: 'لم يُكتب أي مخرج ولم تُنشأ أي مهمة. التطبيق يعرض الفشل كما هو.',
        solution: work.quota
          ? 'الحد المجاني يُصفَّر منتصف الليل بتوقيت المحيط الهادئ؛ التشغيل القادم 09:00 القاهرة.'
          : 'راجع سجل تشغيل GitHub Actions لهذا اليوم لرمز الخطأ الكامل.',
        description: 'تشغيل ' + date + ' توقف عند ' + (work.stage === 'quality' ? 'مراجعة الجودة' : 'مرحلة الأفكار') + '.',
        source: 'ai_employee',
        aiRunId: runId
      });
      out.added++;
    }
    out.inbox += NX.store.inboxAdd(state, {
      id: 'ntf-ai-fail-' + date, cat: 'system', ts: work.at || '', from: 'النظام',
      title: work.quota ? 'نفد الحد المجاني: لا مخرج اليوم' : 'تعذّر تشغيل الموظف اليوم',
      body: 'لم يُكتب أي مخرج ولم تُنشأ مهمة. السبب مسجَّل في المشكلات.',
      link: { screen: 'problems' }
    });
    return out;
  }

  /* ===== عمل المدير الآلي (حازم): تعليق / مشكلة / ملخص / ترشيح =====
     لا شيء منها اعتماد. الاعتماد يبقى زرًّا بيد المالك وحده. */
  const DIR_NAME = 'السيد حازم — مدير آلي';
  const dir = work.director;
  if (dir && dir.kind) {
    const at = dir.at || work.at || '';
    const atText = dir.atText || '';

    if (dir.kind === 'comment' && dir.comment && dir.comment.taskId) {
      const t = state.tasks.filter(function (x) { return x.id === dir.comment.taskId; })[0];
      if (t) {
        const cid = 'cmt-dir-' + date;
        const text = String(dir.comment.text || '');
        t.comments = t.comments || [];
        const ex = t.comments.filter(function (c) { return c.id === cid; })[0];
        if (ex) {
          if (String(ex.text) !== text) { ex.text = text; ex.ts = at; out.updated++; }
        } else {
          t.comments.push({ id: cid, byName: DIR_NAME, text: text, ts: at, aiDirector: true, model: dir.model || '' });
          out.added++;
        }
      }
    }

    if (dir.kind === 'problem' && dir.problem) {
      const pr = dir.problem;
      const pid = 'PRB-DIR-' + date;
      const rec = {
        id: pid, title: pr.title || 'ملاحظة من المدير', employeeId: pr.employeeId || '',
        severity: pr.severity || 'medium', ts: at,
        cause: pr.cause || '', actions: pr.actions || '', solution: pr.solution || '',
        description: pr.reason || '', taskId: pr.taskId || '',
        source: 'ai_director', aiRunId: runId, by: DIR_NAME
      };
      const ex = state.problems.filter(function (x) { return x.id === pid; })[0];
      if (ex) {
        const status = ex.status;
        Object.assign(ex, rec);
        ex.status = status;
        out.updated++;
      } else {
        rec.status = 'open';
        state.problems.push(rec);
        out.added++;
      }
    }

    if (dir.kind === 'summary' && dir.summary) {
      state.director = state.director || {};
      state.director.lastSummary = {
        text: String(dir.summary.text || ''),
        done: Number(dir.summary.done) || 0,
        open: Number(dir.summary.open) || 0,
        overdue: Number(dir.summary.overdue) || 0,
        at: at, atText: atText, model: dir.model || '', runId: runId
      };
      out.updated++;
    }

    if (dir.kind === 'nomination' && dir.nomination) {
      const n = dir.nomination;
      const nid = 'APR-DIR-' + date;
      const rejectedMap = (state.director && state.director.rejectedNominations) || {};
      const exists = state.approvals.filter(function (a) { return a.id === nid; })[0];
      const xpReal = NX.store.realXp(state, n.employeeId);
      if (!exists && !rejectedMap[n.employeeId] && xpReal <= 0) {
        /* ترشيح بلا خبرة حقيقية لا يُعرض كتوصية */
        state.director = state.director || {};
        state.director.lastNominationSkipped = {
          employeeId: n.employeeId, employeeName: n.employeeName || '',
          reason: 'لا خبرة موثّقة لهذا الموظف بعد — الترشيح لم يُعرض', at: at
        };
        out.held++;
      } else if (!exists && !rejectedMap[n.employeeId]) {
        state.approvals.push({
          id: nid, type: 'nomination',
          title: 'ترشيح من المدير: ' + (n.employeeName || ''),
          employeeId: n.employeeId || '', employeeName: n.employeeName || '',
          reason: n.reason || '', evidence: n.evidence || {},
          xpAt: xpReal,
          status: 'pending', ts: at, atText: atText,
          source: 'ai_director', aiRunId: runId, by: DIR_NAME
        });
        out.added++;
      }
    }
  }

  /* موظفون متوقفون عن الإنتاج: يُقال صراحةً بدل فراغ يُقرأ كأنه يعمل */
  (work.inactiveEmployees || []).forEach(function (e) {
    const emp = (state.employees || []).filter(function (x) { return x.id === e.id; })[0];
    if (!emp) return;
    if (emp.aiActive !== false || String(emp.aiInactiveReason || '') !== String(e.reason || '')) {
      emp.aiActive = false;
      emp.aiInactiveReason = String(e.reason || '');
      out.updated++;
    }
  });

  /* إسناد حازم: يغيّر مُسند مهمة قائمة، مرة واحدة لكل تشغيل، ولا يمسّ مهمة معتمدة */
  if (work.assignment && work.assignment.taskId && work.assignment.employeeId) {
    const at = work.assignment.at || work.at || '';
    const target = state.tasks.filter(function (t) { return t.id === work.assignment.taskId; })[0];
    if (target && target.status !== 'completed' && target.aiAssignedRun !== runId) {
      target.assigneeId = work.assignment.employeeId;
      target.aiAssignedRun = runId;
      target.history = (target.history || []).concat([{
        ts: at,
        by: 'السيد حازم — مدير آلي',
        action: 'أسند المهمة إلى ' + (work.assignment.employeeName || work.assignment.employeeId),
        note: String(work.assignment.reason || '')
      }]);
      out.assigned++;
    }
  }

  (work.entries || []).forEach(function (e) {
    const empId = String(e.employeeId || '').trim();
    if (!empId) return;
    const id = NX.store.aiWorkTaskId(date, empId);
    const at = e.at || work.at || '';
    const model = e.model || work.model || '';
    const name = e.employeeName || '';
    const isReview = e.role === 'review';
    const text = String(e.text || '');
    const title = e.topic || ((isReview ? 'مراجعة جودة' : 'مخرج') + ' — ' + name);
    const desc = 'مخرج آلي: كتبه ' + name + ' بنموذج ' + model + (e.atText ? ' في ' + e.atText : '') + '. '
      + 'النص الكامل في تبويب التعليقات داخل المهمة. لم يُحرَّر بشريًا.';

    const existing = state.tasks.filter(function (t) { return t.id === id; })[0];
    if (existing) {
      const sameRun = String(existing.aiRunId || '') === runId;
      const sameText = String(((existing.comments || [])[0] || {}).text || '') === text;
      if (sameRun && sameText) return;                       /* لا تغيير */
      if (existing.status === 'completed') {                 /* عمل معتمد لا يُستبدل */
        const noted = (existing.history || []).some(function (h) { return h && h.action === 'تشغيل أحدث لم يُطبَّق (المهمة معتمدة)'; });
        if (!noted) {
          existing.history = existing.history || [];
          existing.history.push({ ts: at, by: 'النظام', action: 'تشغيل أحدث لم يُطبَّق (المهمة معتمدة)',
            note: 'تشغيل ' + runId + ' لم يستبدل مخرجًا اعتمده المالك. النسخة الجديدة محفوظة في مستند العمل.' });
          out.held++;
        }
        return;
      }
      /* استبدال في المكان: مهمة واحدة لكل يوم وموظف، وأحدث تشغيل هو المعروض */
      existing.title = title;
      existing.description = desc;
      existing.aiModel = model;
      existing.aiRunId = runId;
      existing.createdAt = existing.createdAt || at;
      existing.deliverables = [{
        id: 'dlv-ai-' + date + '-' + empId,
        name: (isReview ? 'مراجعة — نموذج ' : 'مخرج — نموذج ') + model,
        url: '',
        note: 'النص الكامل في التعليق داخل المهمة. الطول: ' + text.length + ' حرفًا.',
        ts: at, byName: name
      }];
      existing.comments = [{ id: 'cmt-ai-' + date + '-' + empId, byName: name, text: text, ts: at }];
      existing.evidence = [{
        id: 'ev-ai-' + date + '-' + empId,
        text: 'نصّ من نموذج ' + model + ' عبر Gemini API (طلب واحد). لم يمرّ على مصدر خارجي ولم يُحرَّر بشريًا.',
        link: '', ts: at, byName: name
      }];
      existing.history = (existing.history || []).concat([{ ts: at, by: name, action: 'استُبدل المخرج بتشغيل أحدث', note: 'تشغيل ' + runId }]);
      out.updated++;
      if (text.length >= NX.store.MIN_DELIVERABLE_CHARS) {
        out.xp += NX.store.awardWorkXp(state, {
          employeeId: empId, taskId: id, runId: runId, at: at,
          amount: isReview ? NX.store.WORK_XP.review : NX.store.WORK_XP.memo,
          criterion: isReview ? 'quality' : 'creativity',
          reason: (isReview ? 'مراجعة مكتوبة — ' : 'مخرج مُسلَّم — ') + title
        });
      }
      return;
    }

    state.tasks.push({
      id: id,
      title: title,
      description: desc,
      assigneeId: empId,
      createdBy: 'ai-employee',
      createdByName: name,
      priority: 'normal',
      createdAt: at,
      startDate: date,
      deadline: '',
      status: 'under_review',
      progress: 100,
      resources: '',
      expectedDeliverables: isReview ? 'حكم مكتوب على مخرج زميله قبل وصوله للمالك.' : 'مخرج نصّي جاهز لقرار المالك.',
      projectId: '',
      deliverables: [{
        id: 'dlv-ai-' + date + '-' + empId,
        name: (isReview ? 'مراجعة — نموذج ' : 'مخرج — نموذج ') + model,
        url: '',
        note: 'النص الكامل في التعليق داخل المهمة. الطول: ' + text.length + ' حرفًا.',
        ts: at, byName: name
      }],
      comments: [{ id: 'cmt-ai-' + date + '-' + empId, byName: name, text: text, ts: at }],
      evidence: [{
        id: 'ev-ai-' + date + '-' + empId,
        text: 'نصّ من نموذج ' + model + ' عبر Gemini API (طلب واحد). لم يمرّ على مصدر خارجي ولم يُحرَّر بشريًا.',
        link: '', ts: at, byName: name
      }],
      reviews: [],
      history: [{ ts: at, by: name, action: 'سلّمت المخرج', note: 'نموذج ' + model }],
      source: 'ai_employee',
      aiModel: model,
      aiRunId: runId,
      aiDate: date,
      aiRole: e.role || 'ideas',
      reviewOf: isReview ? NX.store.aiWorkTaskId(date, String(work.entries[0] && work.entries[0].employeeId || '')) : ''
    });
    out.added++;
    if (text.length >= NX.store.MIN_DELIVERABLE_CHARS) {
      out.xp += NX.store.awardWorkXp(state, {
        employeeId: empId, taskId: id, runId: runId, at: at,
        amount: isReview ? NX.store.WORK_XP.review : NX.store.WORK_XP.memo,
        criterion: isReview ? 'quality' : 'creativity',
        reason: (isReview ? 'مراجعة مكتوبة — ' : 'مخرج مُسلَّم — ') + title
      });
    }
  });

  /* ===== صندوق الرئيس التنفيذي: تنبيه واحد لكل حدث من عمل اليوم ===== */
  const nat = (dir && dir.at) || work.at || '';
  if (dir && dir.kind === 'comment' && dir.comment) {
    out.inbox += NX.store.inboxAdd(state, {
      id: 'ntf-dir-cmt-' + date, cat: 'director', ts: nat, from: 'السيد حازم — مدير آلي',
      title: 'تعليق من حازم على مهمة',
      body: String(dir.comment.text || '').slice(0, 300),
      link: { screen: 'tasks', id: dir.comment.taskId }
    });
  }
  if (dir && dir.kind === 'problem' && dir.problem) {
    out.inbox += NX.store.inboxAdd(state, {
      id: 'ntf-dir-prb-' + date, cat: 'problem', ts: nat, from: 'السيد حازم — مدير آلي',
      title: 'حازم فتح مشكلة: ' + String(dir.problem.title || ''),
      body: String(dir.problem.cause || '').slice(0, 300),
      link: { screen: 'problems', id: 'PRB-DIR-' + date }
    });
  }
  if (dir && dir.kind === 'summary' && dir.summary) {
    out.inbox += NX.store.inboxAdd(state, {
      id: 'ntf-dir-sum-' + date, cat: 'report', ts: nat, from: 'السيد حازم — مدير آلي',
      title: 'ملخص المدير: ' + (dir.summary.done || 0) + ' منجز · ' + (dir.summary.open || 0) + ' مفتوح · ' + (dir.summary.overdue || 0) + ' متأخر',
      body: String(dir.summary.text || '').slice(0, 300),
      link: { screen: 'dashboard' }
    });
  }
  if (dir && dir.kind === 'nomination' && dir.nomination) {
    const nomXp = NX.store.realXp(state, dir.nomination.employeeId);
    out.inbox += NX.store.inboxAdd(state, {
      id: 'ntf-dir-nom-' + date, cat: 'approval', ts: nat, from: 'السيد حازم — مدير آلي',
      title: nomXp > 0
        ? 'ترشيح ترقية: ' + String(dir.nomination.employeeName || '')
        : 'ترشيح لم يُعرض: ' + String(dir.nomination.employeeName || '') + ' (لا خبرة موثّقة)',
      body: String(dir.nomination.reason || '').slice(0, 300) + (nomXp > 0 ? ' · خبرة موثّقة: ' + nomXp + ' XP' : ''),
      link: { screen: 'approvals' }
    });
  }

  return out;
};

/* ===== محادثة الرئيس التنفيذي مع السيد حازم =====
   الطلب يُكتب في companies/{uid}/ceoChat (المالك وحده يكتب هناك).
   الجواب يصل من reports/{uid}/ceoChat حيث تكتب الأتمتة وحدها.
   لا يوجد رد فوري: الحالة «بانتظار التشغيل القادم» تبقى حتى يصل الرد فعلًا. */
NX.store.askHazem = function (text) {
  const q = String(text || '').trim();
  if (!q) return null;
  if (!NX.state) return null;
  const id = 'chat-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  NX.state.ceoChat = NX.state.ceoChat || [];
  const rec = {
    id: id, q: q.slice(0, 1200), at: NX.now(), status: 'queued',
    a: '', model: '', source: 'ceo'
  };
  NX.state.ceoChat.push(rec);
  NX.save();
  return rec;
};

NX.store.ceoChatStatus = { status: 'idle', answers: 0, error: null, at: null };

NX.store.syncCeoChat = function (uid) {
  const db = NX.cloud && NX.cloud.db;
  if (!db || !NX.state || !uid) {
    NX.store.ceoChatStatus = { status: 'skipped', answers: 0, error: null, at: NX.now() };
    return Promise.resolve(NX.store.ceoChatStatus);
  }
  const col = db.collection('reports').doc(uid).collection('ceoChat');
  let q = col;
  if (q.orderBy) q = q.orderBy('at', 'desc');
  if (q.limit) q = q.limit(30);
  if (!q.get) return Promise.resolve({ status: 'unsupported', answers: 0, error: null, at: NX.now() });
  return q.get().then(function (snap) {
    const docs = (snap && snap.docs) || [];
    let changed = 0;
    NX.state.ceoChat = NX.state.ceoChat || [];
    docs.forEach(function (d) {
      let data = null;
      try { data = typeof d.data === 'function' ? d.data() : d; } catch (e) { data = null; }
      if (!data || !data.id) return;
      let rec = NX.state.ceoChat.filter(function (x) { return x.id === data.id; })[0];
      if (!rec) {
        rec = { id: data.id, q: String(data.q || ''), at: data.at || '', status: 'queued', a: '', model: '' };
        NX.state.ceoChat.push(rec);
        changed++;
      }
      const st = String(data.status || (data.ok ? 'answered' : 'failed'));
      if (rec.a !== String(data.a || '') || rec.status !== st || rec.model !== String(data.model || '')) {
        rec.a = String(data.a || '');
        rec.status = st;
        rec.model = String(data.model || '');
        rec.answeredAt = data.at || rec.answeredAt || '';
        if (data.error) rec.error = String(data.error);
        changed++;
      }
    });
    NX.store.ceoChatStatus = { status: 'ok', answers: docs.length, error: null, at: NX.now() };
    if (changed) NX.save();
    return NX.store.ceoChatStatus;
  }).catch(function (e) {
    NX.store.ceoChatStatus = { status: 'failed', answers: 0, error: String((e && e.message) || e).slice(0, 200), at: NX.now() };
    return NX.store.ceoChatStatus;
  });
};

/* قراءة كل مستندات العمل غير المعالجة، على صفحات، مع علامة مائية دائمة.
   لا نُسقط مستندًا قديمًا لأن الشركة لم تُفتح أيامًا، ولا نُخفي فشل القراءة. */
NX.store.syncAiWork = function (uid, opts) {
  const o = opts || {};
  const db = NX.cloud && NX.cloud.db;
  NX.store.aiWork = NX.store.aiWork || {};
  if (!db || !NX.state || !uid) {
    NX.store.aiWork = { status: 'skipped', added: 0, updated: 0, scanned: 0, error: null, at: NX.now() };
    return Promise.resolve(NX.store.aiWork);
  }
  const col = db.collection('reports').doc(uid).collection('employeeWork');
  const watermark = o.full ? '' : NX.store.aiWatermark(uid);
  const total = { added: 0, updated: 0, held: 0, assigned: 0, scanned: 0, pages: 0 };
  let newest = '';

  const page = function (cursor) {
    let q = col;
    if (q.orderBy) {
      q = q.orderBy('date', 'desc').limit(NX.store.AI_PAGE);
      if (cursor && q.startAfter) q = q.startAfter(cursor);
    }
    if (!q.get) return Promise.reject(Object.assign(new Error('ai-work-query-unsupported'), { code: 'unsupported' }));
    return q.get();
  };

  const step = function (cursor) {
    return page(cursor).then(function (snap) {
      const docs = (snap && snap.docs) || [];
      if (!docs.length) return total;
      let oldest = '';
      docs.forEach(function (d) {
        let data = null;
        try { data = typeof d.data === 'function' ? d.data() : d; } catch (e) { data = null; }
        if (!data) return;
        const date = String(data.date || '');
        if (date && (!oldest || date < oldest)) oldest = date;
        if (date && (!newest || date > newest)) newest = date;
        total.scanned++;
        if (data && data.privacy) NX.store.aiPrivacy = data.privacy;
        /* أحدث مستند عمل كما هو — للعرض المباشر في «عمل اليوم»، بلا نسخ إلى حالة الشركة */
        if (data && data.date && (!NX.store.aiToday || String(data.date) >= String(NX.store.aiToday.date || ''))) {
          NX.store.aiToday = data;
        }
        const r = NX.store.materializeAiWork(NX.state, data);
        total.added += r.added; total.updated += r.updated; total.held += r.held;
        total.assigned += (r.assigned || 0);
      });
      total.pages++;
      const done = docs.length < NX.store.AI_PAGE || total.pages >= NX.store.AI_MAX_PAGES;
      if (done) return total;
      if (watermark && oldest && oldest < watermark) return total;  /* وصلنا إلى ما عالجناه سابقًا */
      return step(docs[docs.length - 1]);
    });
  };

  return step(null).then(function (res) {
    if (newest) NX.store.setAiWatermark(uid, newest);
    NX.store.aiWork = { status: 'ok', added: res.added, updated: res.updated, held: res.held, assigned: res.assigned,
      scanned: res.scanned, pages: res.pages, error: null, at: NX.now() };
    if ((res.added || res.updated) && NX.store.trace) NX.store.trace('ai-work', { added: res.added, updated: res.updated });
    return NX.store.aiWork;
  }).catch(function (err) {
    /* لا نُخفي الخطأ: حالة ظاهرة في الواجهة، وإعادة محاولة محدودة */
    const tries = (NX.store.aiWork && NX.store.aiWork.tries) || 0;
    NX.store.aiWork = { status: 'failed', added: total.added, updated: total.updated, scanned: total.scanned,
      error: (err && (err.code || err.message)) || 'read-failed', at: NX.now(), tries: tries + 1 };
    if (NX.toast) NX.toast('تعذّر تحميل عمل الموظفين الآلي — سيُعاد تلقائيًا', 'warn');
    if (tries < 3 && NX.store.scheduleAiWorkRetry) NX.store.scheduleAiWorkRetry(uid);
    return NX.store.aiWork;
  });
};

/* ============================================================
   حالة التقرير اليومي: المجدول والبدء والإرسال ثلاثة أوقات مختلفة.
   الجدولة ليست وعدًا بالوقت — GitHub يتأخر عادة، والواجهة تقول ذلك.
   ============================================================ */
NX.store.REPORT_SCHEDULED_MIN = 12 * 60;   /* 12:00 القاهرة = 10:00 UTC */

NX.store.cairoDay = function (d) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' })
      .format(d || new Date());
  } catch (e) { return (d || new Date()).toISOString().slice(0, 10); }
};

NX.store.cairoHM = function (iso) {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (isNaN(t)) return '';
  try {
    return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false })
      .format(new Date(t));
  } catch (e) { return ''; }
};

NX.store.dailyReport = { status: 'idle', date: null, scheduled: '', started: '', delivered: '', delayMin: null, error: null };

NX.store.readDailyReport = function (uid, day) {
  const db = NX.cloud && NX.cloud.db;
  const date = day || NX.store.cairoDay();
  if (!db || !uid) return Promise.resolve(NX.store.dailyReport);
  const schedMin = NX.store.REPORT_SCHEDULED_MIN;
  return db.collection('reports').doc(uid).collection('daily').doc(date).get().then(function (snap) {
    const exists = snap && (snap.exists === undefined ? true : snap.exists);
    const d = exists ? (typeof snap.data === 'function' ? snap.data() : snap) : null;
    if (!d) {
      NX.store.dailyReport = { status: 'missing', date: date, scheduled: '12:00', started: '', delivered: '',
        delayMin: null, error: null, delivery: null };
      return NX.store.dailyReport;
    }
    const startedIso = d.generatedAt || d.startedAt || d.at || null;
    const deliveredIso = d.deliveredAt || null;
    let delayMin = null;
    if (startedIso) {
      const t = Date.parse(startedIso);
      if (!isNaN(t)) {
        const cairo = new Date(t);
        const hm = NX.store.cairoHM(startedIso).split(':');
        const mins = (Number(hm[0]) || 0) * 60 + (Number(hm[1]) || 0);
        if (hm.length === 2) delayMin = mins - schedMin;
      }
    }
    NX.store.dailyReport = {
      status: deliveredIso ? 'delivered' : (startedIso ? 'started' : 'missing'),
      date: date,
      scheduled: '12:00',
      started: NX.store.cairoHM(startedIso),
      delivered: NX.store.cairoHM(deliveredIso),
      delayMin: delayMin,
      delayed: delayMin !== null && delayMin > 10,
      delivery: d.delivery || null,
      error: null
    };
    return NX.store.dailyReport;
  }).catch(function (err) {
    NX.store.dailyReport = { status: 'failed', date: date, scheduled: '12:00', started: '', delivered: '',
      delayMin: null, error: (err && (err.code || err.message)) || 'read-failed' };
    return NX.store.dailyReport;
  });
};

/* إعادة المحاولة بتراجع، ثم تحديث دوري أثناء الجلسة المفتوحة */
NX.store.scheduleAiWorkRetry = function (uid, delayMs) {
  clearTimeout(NX.store._aiRetryTimer);
  const wait = delayMs || Math.min(60000, 8000 * Math.pow(2, (NX.store.aiWork && NX.store.aiWork.tries) || 1));
  NX.store._aiRetryTimer = setTimeout(function () {
    if (!NX.store.uid) return;
    NX.store.syncAiWork(uid).then(function (r) {
      if (r && r.status === 'ok') NX.store.afterAiWork(r);
    });
  }, wait);
};

NX.store.afterAiWork = function (res) {
  if (!res || (!res.added && !res.updated && !res.assigned)) return;
  if (NX.save) NX.save();
  if (NX.recalcAll) NX.recalcAll();
  if (NX.ui && NX.ui.screen && NX.go) NX.go(NX.ui.screen);
};

/* تحديث أثناء الجلسة المفتوحة: كل 5 دقائق وعند العودة إلى التبويب */
NX.store.startAiWorkWatch = function (uid) {
  if (!uid) return;
  if (NX.store._aiWatchUid === uid) return;
  NX.store._aiWatchUid = uid;
  clearInterval(NX.store._aiInterval);
  NX.store._aiInterval = setInterval(function () {
    if (!NX.store.uid || document.hidden) return;
    NX.store.syncAiWork(NX.store.uid).then(function (r) {
      if (r && r.status === 'ok') NX.store.afterAiWork(r);
    });
  }, 5 * 60 * 1000);
  if (!NX.store._aiVisBound) {
    NX.store._aiVisBound = true;
    document.addEventListener('visibilitychange', function () {
      if (document.hidden || !NX.store.uid) return;
      NX.store.syncAiWork(NX.store.uid).then(function (r) {
        if (r && r.status === 'ok') NX.store.afterAiWork(r);
      });
    });
  }
};

/* ---------- أحداث السحابة ---------- */
NX.store.drainRemote = function () {
  if (!NX.store._remoteQueue.length) return;
  const queue = NX.store._remoteQueue;
  NX.store._remoteQueue = [];
  queue.forEach(function (fn) { try { fn(); } catch (e) {} });
};

/* حدث قادم من جهاز آخر. لا يدهس تعديلًا محليًا غير مرفوع أبدًا. */
/* حقول لا تحمل بيانات المستخدم: ختم تعديل يُجدَّد محليًا في كل إعادة حساب.
   مقارنة الوثيقتين بها تُنتج «تعارضًا» بين نسختين متطابقتين في المحتوى. */
NX.store.VERSION = '1.15.15';
NX.store.STAMPS = ['_rev', '_updAt', '_by', '_lastOp'];
NX.store.VOLATILE = NX.store.STAMPS.concat(['updatedAt']);
NX.store.substantive = function (x) {
  const o = NX.store.clean(x || {});
  NX.store.VOLATILE.forEach(function (k) { delete o[k]; });
  return o;
};

NX.store.applyRemote = function (col, id, data) {
  if (!NX.state) return;
  const key = col + '/' + id;
  const incoming = data === null ? null : NX.store.clean(data);

  if (col === 'meta') { NX.store.applyRemoteMeta(incoming, key); return; }

  const liveList = NX.state[col] || (NX.state[col] = []);
  const li = liveList.findIndex(function (it, n) { return NX.store.itemId(it, n) === id; });
  const local = li >= 0 ? liveList[li] : null;
  const syncedList = NX.store._synced.cols[col] || (NX.store._synced.cols[col] = []);
  const si = syncedList.findIndex(function (it, n) { return NX.store.itemId(it, n) === id; });
  const base = si >= 0 ? syncedList[si] : null;

  /* المقارنة على المحتوى وحده: ختم updatedAt يتغيّر محليًا بلا تعديل حقيقي،
     ومقارنته تجعل كل إعادة حساب تعارضًا وهميًا. */
  const dirty = local && !NX.store.same(NX.store.substantive(local), NX.store.substantive(base));
  const remoteMoved = !NX.store.same(NX.store.substantive(incoming), NX.store.substantive(base));
  const traceDecision = function (decision, extra) {
    NX.store.trace('remote', Object.assign({
      key: key, decision: decision, device: NX.store.device(),
      incomingBy: incoming && incoming._by, localBy: local && local._by,
      baseBy: base && base._by, dirty: !!dirty, remoteMoved: !!remoteMoved,
      incomingRev: incoming && incoming._rev, baseRev: base && base._rev
    }, extra || {}));
  };

  /* حدث من كتابة هذا الجهاز نفسه: نُقدّم الأساس فقط ونُبقي تعديلنا معلّقًا */
  if (dirty && incoming && incoming._by && incoming._by === NX.store.device()) {
    if (si >= 0) syncedList[si] = NX.store.clean(incoming); else syncedList.push(NX.store.clean(incoming));
    NX.store.lastSync = NX.now();
    traceDecision('own-write-advance-base');
    return;
  }

  if (dirty && remoteMoved) {
    /* تعارض: السيرفر يصبح الحيّ، ونسختك تُحفظ كاملة */
    const cnf = {
      id: 'cnf-' + NX.uid('x').replace(/^x-/, ''),
      col: col, itemId: id,
      kind: incoming === null ? 'remote-delete-during-local-edit' : 'remote-during-local-edit',
      status: 'unresolved',
      baseRev: (base && base._rev) || 0,
      serverRev: (incoming && incoming._rev) || 0,
      local: NX.store.clean(local),
      localKind: 'set',
      remote: incoming,
      localTs: (local && local._updAt) || NX.now(),
      remoteTs: (incoming && incoming._updAt) || null,
      localDevice: (local && local._by) || NX.store.device(),
      remoteDevice: (incoming && incoming._by) || null,
      detectedAt: NX.now(),
      detectedBy: NX.store.device(),
      resolution: null, resolvedAt: null, schema: 1
    };
    NX.store.setLiveItem(col, id, incoming);
    if (si >= 0) { if (incoming === null) syncedList.splice(si, 1); else syncedList[si] = NX.store.clean(incoming); }
    else if (incoming !== null) syncedList.push(NX.store.clean(incoming));
    NX.store.clearOps([key]);
    traceDecision('conflict', { kind: cnf.kind });
    NX.store.saveConflict(cnf);
    NX.store.notifyConflict([cnf]);
    NX.store.lastSync = NX.now();
    return;
  }

  NX.store._applyingRemote = true;
  NX.store.setLiveItem(col, id, incoming);
  if (si >= 0) { if (incoming === null) syncedList.splice(si, 1); else syncedList[si] = NX.store.clean(incoming); }
  else if (incoming !== null) syncedList.push(NX.store.clean(incoming));
  NX.store._applyingRemote = false;
  NX.store.lastSync = NX.now();
  traceDecision('applied');
};

NX.store.applyRemoteMeta = function (incoming, key) {
  if (!incoming) return;
  const localMeta = NX.store.clean(NX.store.metaOf(NX.state));
  const base = NX.store.clean(NX.store._synced.meta || {});
  const dirty = !NX.store.same(localMeta, base);
  if (dirty && incoming && incoming._by && incoming._by === NX.store.device()) {
    NX.store._synced.meta = NX.store.clean(incoming);
    NX.store.lastSync = NX.now();
    return;
  }
  if (dirty && !NX.store.same(incoming, base)) {
    const cnf = {
      id: 'cnf-' + NX.uid('m').replace(/^m-/, ''),
      col: 'meta', itemId: 'meta', kind: 'remote-during-local-edit', status: 'unresolved',
      baseRev: base._rev || 0, serverRev: incoming._rev || 0,
      local: localMeta, localKind: 'set', remote: NX.store.clean(incoming),
      localTs: localMeta._updAt || NX.now(), remoteTs: incoming._updAt || null,
      localDevice: localMeta._by || NX.store.device(), remoteDevice: incoming._by || null,
      detectedAt: NX.now(), detectedBy: NX.store.device(), resolution: null, resolvedAt: null, schema: 1
    };
    Object.keys(incoming).forEach(function (k) {
    if (NX.store.STAMPS.indexOf(k) === -1) NX.state[k] = NX.store.clean(incoming[k]);
  });
  NX.store.metaKeys = Object.keys(incoming).filter(function (k) { return NX.store.STAMPS.indexOf(k) === -1; });
    NX.store._synced.meta = NX.store.clean(incoming);
    NX.store.clearOps(['meta/meta']);
    NX.store.saveConflict(cnf);
    NX.store.notifyConflict([cnf]);
    return;
  }
  NX.store._applyingRemote = true;
  Object.keys(incoming).forEach(function (k) {
    if (NX.store.STAMPS.indexOf(k) === -1) NX.state[k] = NX.store.clean(incoming[k]);
  });
  NX.store.metaKeys = Object.keys(incoming).filter(function (k) { return NX.store.STAMPS.indexOf(k) === -1; });
  NX.store._synced.meta = NX.store.clean(incoming);
  NX.store._applyingRemote = false;
  NX.store.lastSync = NX.now();
};

NX.store.watch = function (onChange) {
  if (!NX.cloud.db || !NX.store.uid) return;
  NX.store.stopWatch();
  const ref = NX.store.ref();

  NX.store.COLLECTIONS.forEach(function (c) {
    NX.store._unsubs.push(ref.collection(c).onSnapshot(function (snap) {
      snap.docChanges().forEach(function (ch) {
        const apply = function () {
          if (ch.type === 'removed') NX.store.applyRemote(c, ch.doc.id, null);
          else NX.store.applyRemote(c, ch.doc.id, ch.doc.data());
        };
        if (NX.store._writing) NX.store._remoteQueue.push(apply);
        else apply();
      });
      if (onChange && !NX.store._writing) onChange(c);
      NX.store.updateUi();
    }, function () {
      NX.store.online = false;
      NX.store.status = 'offline';
      NX.store.updateUi();
    }));
  });

  NX.store._unsubs.push(ref.collection('data').doc('meta').onSnapshot(function (snap) {
    if (!snap.exists) return;
    const d = snap.data() || {};
    const apply = function () { NX.store.applyRemoteMeta(NX.store.clean(d), 'meta/meta'); if (onChange) onChange('meta'); };
    if (NX.store._writing) NX.store._remoteQueue.push(apply);
    else apply();
  }, function () {}));

  /* سجل التعارضات: حلّ على جهاز يظهر على الآخر */
  NX.store._unsubs.push(ref.collection(NX.store.CONFLICT_COL).onSnapshot(function (snap) {
    snap.docChanges().forEach(function (ch) {
      if (ch.type === 'removed') {
        NX.store.conflicts = NX.store.conflicts.filter(function (c) { return c.id !== ch.doc.id; });
      } else {
        NX.store.addConflictLocal(ch.doc.data());
      }
    });
    NX.store.updateUi();
  }, function () {}));
};

NX.store.stopWatch = function () {
  NX.store._unsubs.forEach(function (u) { try { u(); } catch (e) {} });
  NX.store._unsubs = [];
};

/* ---------- حلّ التعارض ---------- */
/* معرّف عملية ثابت لحسم التعارض: النتيجة غير المؤكدة تُطابَق لا تُكرَّر */
NX.store.resolveOpId = function (id) {
  const key = 'nexus.resolve.' + id;
  let v = null;
  try { v = localStorage.getItem(key); } catch (e) {}
  if (!v) {
    v = NX.uid('res');
    try { localStorage.setItem(key, v); } catch (e) {}
  }
  return v;
};

/* حسم سجل التعارض نفسه بشرط المراجعة: لا يدهس حسمًا حدث على جهاز آخر */
NX.store.markConflictResolved = function (cnf, patch) {
  const ref = NX.store.ref().collection(NX.store.CONFLICT_COL).doc(cnf.id);
  const db = NX.cloud.db;
  if (!db || !db.runTransaction) {
    return Promise.reject(Object.assign(new Error('transactions-required'), { code: 'failed-precondition' }));
  }
  return db.runTransaction(function (tx) {
    return tx.get(ref).then(function (s) {
      const server = s.exists ? s.data() : null;
      if (!server) return { ok: false, reason: 'missing' };
      const serverRev = server._rev || 0;
      const knownRev = (cnf._rev || 0);
      if (serverRev !== knownRev) return { ok: false, reason: 'moved', server: server };
      const next = Object.assign({}, server, patch, { _rev: serverRev + 1, _updAt: NX.now() });
      tx.set(ref, next);
      return { ok: true, data: next };
    });
  }).then(function (r) {
    if (!r.ok) {
      if (r.reason === 'moved' && r.server) NX.store.addConflictLocal(r.server);
      return r;
    }
    NX.store.addConflictLocal(r.data);
    NX.store.outboxDrop(cnf.id);
    NX.store.updateUi();
    return r;
  });
};

NX.store.resolveKeepCloud = function (cnf) {
  return NX.store.markConflictResolved(cnf, {
    status: 'resolved', resolution: 'keep-cloud', resolvedAt: NX.now()
  });
};

NX.store.resolveDefer = function (cnf) {
  return NX.store.markConflictResolved(cnf, {
    status: 'deferred', resolution: 'deferred', resolvedAt: NX.now()
  });
};

/* استعادة نسختي = كتابة مشروطة بالمراجعة، بمعرّف عملية ثابت (آمنة التكرار) */
NX.store.resolveRestoreMine = function (cnf) {
  const ref = NX.store.ref();
  const db = NX.cloud.db;
  const isMeta = cnf.col === 'meta';
  const dref = isMeta ? ref.collection('data').doc('meta') : ref.collection(cnf.col).doc(cnf.itemId);
  const expectedRev = (cnf.remote && cnf.remote._rev) || 0;
  const now = NX.now();
  const by = NX.store.device();
  const opId = NX.store.resolveOpId(cnf.id);

  if (!db || !db.runTransaction) {
    return Promise.reject(Object.assign(new Error('transactions-required'), { code: 'failed-precondition' }));
  }

  const txWork = function (tx) {
    return tx.get(dref).then(function (s) {
      const server = s.exists ? s.data() : null;
      /* نُفّذت الاستعادة سابقًا بنفس العملية؟ لا نُكرّرها */
      if (server && server._lastOp === opId) return { ok: true, data: NX.store.clean(server), already: true };
      const serverRev = (server && server._rev) || 0;
      if (serverRev !== expectedRev) return { ok: false, server: server, serverRev: serverRev };
      if (cnf.local === null) { tx.delete(dref); return { ok: true, deleted: true }; }
      const data = NX.store.clean(cnf.local);
      data._rev = serverRev + 1;
      data._updAt = now;
      data._by = by;
      data._lastOp = opId;
      tx.set(dref, data);
      return { ok: true, data: data };
    });
  };

  return db.runTransaction(txWork).then(function (res) {
    if (!res.ok) {
      const next = NX.store.clean(cnf);
      next.remote = NX.store.clean(res.server);
      next.serverRev = res.serverRev;
      next.lastAttemptAt = now;
      return NX.store.saveConflict(next).then(function () { return { ok: false, reason: 'moved' }; });
    }
    if (res.deleted) {
      NX.store.setLiveItem(cnf.col, cnf.itemId, null);
      NX.store._synced.cols[cnf.col] = (NX.store._synced.cols[cnf.col] || []).filter(function (it, n) { return NX.store.itemId(it, n) !== cnf.itemId; });
    } else if (isMeta) {
      NX.store.META_FIELDS.forEach(function (k) { if (res.data[k] !== undefined) NX.state[k] = NX.store.clean(res.data[k]); });
      NX.store._synced.meta = NX.store.clean(res.data);
    } else {
      NX.store.setLiveItem(cnf.col, cnf.itemId, res.data);
      const list = NX.store._synced.cols[cnf.col] || (NX.store._synced.cols[cnf.col] = []);
      const i = list.findIndex(function (it, n) { return NX.store.itemId(it, n) === cnf.itemId; });
      if (i >= 0) list[i] = NX.store.clean(res.data); else list.push(NX.store.clean(res.data));
    }
    NX.store.clearOps([cnf.col + '/' + cnf.itemId]);
    /* السجل يُحسم بشرط المراجعة؛ إن فشل يبقى التعارض ظاهرًا وقابلًا لإعادة المحاولة */
    return NX.store.markConflictResolved(cnf, {
      status: 'resolved', resolution: 'restore-mine', resolvedAt: now,
      restoredRev: res.data ? res.data._rev : null
    }).then(function (r) {
      if (r && r.ok) return { ok: true };
      NX.store.lastError = 'conflict-mark-failed';
      return { ok: true, marked: false };
    });
  });
};

/* ---------- حالة مرئية ---------- */
NX.store.statusText = function () {
  if (!NX.store.ready) return 'وضع محلي: لا توجد جلسة سحابية';
  const open = NX.store.unresolved().length;
  const unsaved = NX.store.unsavedConflicts();
  const tail = (open ? ' · ' + open + ' تعارض غير محلول' : '') +
    (unsaved ? ' · ' + unsaved + ' تعارض غير محفوظ بعد' : '');
  switch (NX.store.status) {
    case 'uploading': return 'جارٍ الرفع إلى السحابة…' + tail;
    case 'local': return 'محفوظ محليًا — بانتظار الرفع' + tail;
    case 'synced': return 'متزامن · آخر مزامنة ' + (NX.store.lastSync ? NX.fmtTime(NX.store.lastSync) : '—') + tail;
    case 'uncertain': return 'نتيجة غير مؤكدة — نتحقق من السحابة قبل الإعادة' + tail;
    case 'failed': return 'فشل الرفع — إعادة المحاولة تلقائيًا' + tail;
    case 'offline': return 'غير متصل — التغييرات محفوظة محليًا' + tail;
    default: return 'جاهز' + tail;
  }
};

NX.store.updateUi = function () {
  if (NX.updateStorageLine) NX.updateStorageLine();
  if (NX.cloud && NX.cloud.updateBadge) NX.cloud.updateBadge();
};
