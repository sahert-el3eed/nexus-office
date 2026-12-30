/* ============================================================
   NEXUS OFFICE — خدمة البيانات السحابية (المصدر الحقيقي)
   Firestore هي المصدر. كل عنصر (موظف، مهمة، مشروع…) مستند مستقل
   في مجموعته، فالكتابة تُصيب ما تغيّر فقط، وجهازان يعملان في نفس
   الوقت لا يمحو أحدهما عمل الآخر. المتصفح نسخة مؤقتة للعمل دون اتصال.
   ============================================================ */

NX.store = {
  uid: null, ready: false, writing: false, applying: false,
  _snap: null, _unsubs: [], _queue: null, _timer: null, online: false, lastSync: null, lastError: null
};

/* المجموعات: كل مصفوفة في حالة التطبيق لها مجموعة مستندات */
NX.store.COLLECTIONS = [
  'employees', 'tasks', 'projects', 'meetings', 'messages', 'reports',
  'xpTx', 'approvals', 'knowledge', 'activity', 'notifications', 'problems',
  'ideas', 'ideaEvals', 'devPlans', 'promotions', 'evaluations', 'channels'
];

/* حقول المستند الوصفي */
NX.store.META_FIELDS = ['owner', 'settings', 'director', 'schema'];

NX.store.ref = function (uid) {
  return NX.cloud.db.collection('companies').doc(uid || NX.store.uid);
};

NX.store.clean = function (x) { return JSON.parse(JSON.stringify(x)); };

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
  NX.store.META_FIELDS.forEach(function (k) { m[k] = state[k]; });
  return m;
};

NX.store.snapshot = function (state) {
  const s = { meta: NX.store.clean(NX.store.metaOf(state)), cols: {} };
  NX.store.COLLECTIONS.forEach(function (c) { s.cols[c] = NX.store.clean(state[c] || []); });
  return s;
};

/* ---------- القراءة ---------- */
NX.store.load = function (uid) {
  NX.store.uid = uid;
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
      NX.store.COLLECTIONS.forEach(function (c, i) { cols[c] = snaps[i].docs.map(function (d) { return d.data(); }); });
      const empty = NX.store.COLLECTIONS.every(function (c) { return (cols[c] || []).length === 0; });

      if (!meta && legacyState) {
        /* ترحيل شركة قديمة كانت في مستند واحد */
        const m = {};
        NX.store.META_FIELDS.forEach(function (k) { m[k] = legacyState[k]; });
        m.schema = legacyState.schema || 1;
        m.migratedAt = NX.now();
        m.migratedFrom = 'single-document';
        NX.store.COLLECTIONS.forEach(function (c) { cols[c] = legacyState[c] || []; });
        return NX.store.writeAll(ref, m, cols).then(function () {
          return ref.set({ state: null, migratedAt: m.migratedAt }, { merge: true }).catch(function () {});
        }).then(function () {
          return { meta: m, cols: cols, migrated: true };
        });
      }
      if (!meta && empty) return { meta: null, cols: cols, migrated: false };
      return { meta: meta, cols: cols, migrated: false };
    });
  }).then(function (res) {
    const assembled = {};
    NX.store.META_FIELDS.forEach(function (k) { if (res.meta && res.meta[k] !== undefined) assembled[k] = res.meta[k]; });
    NX.store.COLLECTIONS.forEach(function (c) { assembled[c] = res.cols[c] || []; });
    NX.store.ready = true;
    NX.store.online = true;
    NX.store.lastSync = NX.now();
    return assembled;
  });
};

/* كتابة كاملة (تُستخدم في الترحيل فقط) */
NX.store.writeAll = function (ref, meta, cols) {
  const db = NX.cloud.db;
  let batch = db.batch(), ops = 0, chain = Promise.resolve();
  const commitIfFull = function () {
    if (ops >= 400) { const b = batch; chain = chain.then(function () { return b.commit(); }); batch = db.batch(); ops = 0; }
  };
  batch.set(ref.collection('data').doc('meta'), NX.store.clean(meta));
  ops++;
  NX.store.COLLECTIONS.forEach(function (c) {
    (cols[c] || []).forEach(function (item, i) {
      batch.set(ref.collection(c).doc(NX.store.itemId(item, i)), NX.store.clean(item));
      ops++;
      commitIfFull();
    });
  });
  return chain.then(function () { return batch.commit(); });
};

/* ---------- الكتابة (فرق فقط) ---------- */
NX.store.queue = function (state) {
  if (!NX.store.ready || !NX.store.uid) return;
  NX.store._queue = state;
  clearTimeout(NX.store._timer);
  NX.store._timer = setTimeout(function () { NX.store.flush(); }, 600);
};

NX.store.flush = function () {
  if (!NX.store.ready || !NX.store.uid) return Promise.resolve(false);
  const state = NX.store._queue || NX.state;
  if (!state) return Promise.resolve(false);
  NX.store._queue = null;
  const prev = NX.store._snap || { meta: {}, cols: {} };
  const ref = NX.store.ref();
  const db = NX.cloud.db;
  const ops = [];

  const metaNow = NX.store.clean(NX.store.metaOf(state));
  if (JSON.stringify(metaNow) !== JSON.stringify(prev.meta || {})) {
    ops.push({ type: 'set', ref: ref.collection('data').doc('meta'), data: metaNow });
  }

  NX.store.COLLECTIONS.forEach(function (c) {
    const before = NX.store.mapById((prev.cols || {})[c] || []);
    const after = NX.store.mapById(state[c] || []);
    Object.keys(after).forEach(function (id) {
      const a = NX.store.clean(after[id]);
      if (JSON.stringify(a) !== JSON.stringify(before[id])) {
        ops.push({ type: 'set', ref: ref.collection(c).doc(id), data: a });
      }
    });
    Object.keys(before).forEach(function (id) {
      if (!after[id]) ops.push({ type: 'delete', ref: ref.collection(c).doc(id) });
    });
  });

  if (!ops.length) { NX.store.online = true; NX.store.lastSync = NX.now(); NX.cloud.updateBadge(); return Promise.resolve(true); }

  NX.store.writing = true;
  NX.cloud.updateBadge();

  const chunks = [];
  for (let i = 0; i < ops.length; i += 400) chunks.push(ops.slice(i, i + 400));
  let chain = Promise.resolve();
  chunks.forEach(function (chunk) {
    chain = chain.then(function () {
      const batch = db.batch();
      chunk.forEach(function (o) {
        if (o.type === 'set') batch.set(o.ref, o.data);
        else batch.delete(o.ref);
      });
      return batch.commit();
    });
  });

  return chain.then(function () {
    NX.store._snap = NX.store.snapshot(state);
    NX.store.writing = false;
    NX.store.online = true;
    NX.store.lastError = null;
    NX.store.lastSync = NX.now();
    NX.cloud.updateBadge();
    return true;
  }).catch(function (err) {
    NX.store.writing = false;
    NX.store.online = false;
    NX.store.lastError = (err && (err.code || err.message)) || 'write-failed';
    NX.cloud.updateBadge();
    NX.toast('تعذّر الحفظ في السحابة: ' + NX.store.lastError, 'err');
    return false;
  });
};

/* ---------- المزامنة الحيّة ---------- */
NX.store.watch = function (onChange) {
  if (!NX.cloud.db || !NX.store.uid) return;
  NX.store.stopWatch();
  const ref = NX.store.ref();
  const applyDoc = function (col, id, data) {
    if (NX.store.applying) return;
    NX.store.applying = true;
    const list = NX.state[col] || (NX.state[col] = []);
    const idx = list.findIndex(function (it, i) { return NX.store.itemId(it, i) === id; });
    if (data === null) {
      if (idx >= 0) list.splice(idx, 1);
    } else if (idx >= 0) {
      if (JSON.stringify(list[idx]) !== JSON.stringify(data)) list[idx] = data;
    } else {
      list.push(data);
    }
    NX.store.applying = false;
    NX.store.lastSync = NX.now();
    if (onChange) onChange(col);
  };

  NX.store.COLLECTIONS.forEach(function (c) {
    NX.store._unsubs.push(ref.collection(c).onSnapshot(function (snap) {
      if (NX.store.writing) return;
      snap.docChanges().forEach(function (ch) {
        if (ch.type === 'removed') applyDoc(c, ch.doc.id, null);
        else applyDoc(c, ch.doc.id, ch.doc.data());
      });
      NX.cloud.updateBadge();
    }, function () { NX.store.online = false; NX.cloud.updateBadge(); }));
  });

  NX.store._unsubs.push(ref.collection('data').doc('meta').onSnapshot(function (snap) {
    if (!snap.exists || NX.store.writing) return;
    const d = snap.data() || {};
    NX.store.applying = true;
    NX.store.META_FIELDS.forEach(function (k) { if (d[k] !== undefined) NX.state[k] = d[k]; });
    NX.store.applying = false;
    NX.store.lastSync = NX.now();
    if (onChange) onChange('meta');
  }, function () {}));
};

NX.store.stopWatch = function () {
  NX.store._unsubs.forEach(function (u) { try { u(); } catch (e) {} });
  NX.store._unsubs = [];
};

NX.store.statusText = function () {
  if (!NX.store.ready) return 'وضع محلي: لا توجد جلسة سحابية';
  if (NX.store.writing) return 'جارٍ الحفظ في السحابة…';
  if (!NX.store.online) return 'غير متصل — التغييرات محفوظة محليًا وستُزامَن';
  const when = NX.store.lastSync ? NX.fmtTime(NX.store.lastSync) : '—';
  return 'متصل · آخر مزامنة ' + when;
};
