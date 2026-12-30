/* ============================================================
   NEXUS OFFICE — خدمة البيانات السحابية (المصدر الحقيقي) — 1.7.0
   Firestore هي المصدر. كل عنصر مستند مستقل في مجموعته.
   قواعد هذه الطبقة:
   - لقطة غير قابلة للتغيير قبل حساب الفرق، والكتابة منها هي.
   - كتابة واحدة في المرة (single-flight) مع علم تعديل يجدول التالية.
   - التغييرات غير المرفوعة محفوظة محليًا وتُعاد المحاولة بتباعد متزايد.
   - لا تُستبدل بيانات محلية معلّقة ببيانات السحابة عند الدخول قبل المزاوجة.
   - أحداث السحابة أثناء الرفع لا تُهمل: تُصفّ وتُطبّق بعد الرفع.
   - تعارض نفس المستند بين جهازين لا يُكتب فوقه بصمت: يُحفظ الطرفان ويُعلَن.
   ============================================================ */

NX.store = {
  uid: null,
  ready: false,
  status: 'idle',            /* idle | local | uploading | synced | failed | offline */
  online: false,
  lastSync: null,
  lastError: null,
  conflicts: [],
  _synced: { meta: {}, cols: {} },
  _writing: false,
  _dirty: false,
  _retry: 0,
  _retryTimer: null,
  _remoteQueue: [],
  _unsubs: [],
  _applyingRemote: false,
  _pendingKey: 'nexus.pending.v1'
};

NX.store.COLLECTIONS = [
  'employees', 'tasks', 'projects', 'meetings', 'messages', 'reports',
  'xpTx', 'approvals', 'knowledge', 'activity', 'notifications', 'problems',
  'ideas', 'ideaEvals', 'devPlans', 'promotions', 'evaluations', 'channels'
];

NX.store.META_FIELDS = ['owner', 'settings', 'director', 'schema'];

/* توافق مع الكود القديم الذي يقرأ/يكتب _snap */
Object.defineProperty(NX.store, '_snap', {
  get: function () { return NX.store._synced; },
  set: function (v) { NX.store._synced = v || { meta: {}, cols: {} }; }
});

NX.store.ref = function (uid) {
  return NX.cloud.db.collection('companies').doc(uid || NX.store.uid);
};

NX.store.clean = function (x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); };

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

/* علامة تغييرات معلّقة (دائمة عبر إعادة التحميل) */
NX.store.markPending = function () {
  try {
    localStorage.setItem(NX.store._pendingKey, JSON.stringify({ uid: NX.store.uid, at: NX.now() }));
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
      NX.store.COLLECTIONS.forEach(function (c, i) {
        cols[c] = snaps[i].docs.map(function (d) { return d.data(); });
      });
      const empty = NX.store.COLLECTIONS.every(function (c) { return (cols[c] || []).length === 0; });

      if (!meta && legacyState) {
        const m = {};
        NX.store.META_FIELDS.forEach(function (k) { m[k] = legacyState[k]; });
        m.schema = legacyState.schema || 1;
        m.migratedAt = NX.now();
        m.migratedFrom = 'single-document';
        NX.store.COLLECTIONS.forEach(function (c) { cols[c] = legacyState[c] || []; });
        return NX.store.writeAll(ref, m, cols).then(function () {
          /* لا نحذف المستند القديم إلا بعد نجاح الكتابة كاملة */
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
    NX.store.META_FIELDS.forEach(function (k) {
      if (res.meta && res.meta[k] !== undefined) assembled[k] = res.meta[k];
    });
    NX.store.COLLECTIONS.forEach(function (c) { assembled[c] = res.cols[c] || []; });
    NX.store.ready = true;
    NX.store.online = true;
    NX.store.lastSync = NX.now();
    NX.store._synced = NX.store.snapshot(assembled);
    NX.store.status = 'synced';
    return assembled;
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
  batch.set(ref.collection('data').doc('meta'), NX.store.clean(meta));
  ops++;
  NX.store.COLLECTIONS.forEach(function (c) {
    (cols[c] || []).forEach(function (item, i) {
      batch.set(ref.collection(c).doc(NX.store.itemId(item, i)), NX.store.clean(item));
      ops++; flushIfFull();
    });
  });
  return chain.then(function () { return batch.commit(); });
};

/* ---------- حساب الفرق من لقطة ---------- */
NX.store.diffOps = function (synced, snap) {
  const ops = [];
  const metaNow = NX.store.clean(snap.meta);
  if (JSON.stringify(metaNow) !== JSON.stringify(synced.meta || {})) {
    ops.push({ type: 'meta', data: metaNow });
  }
  NX.store.COLLECTIONS.forEach(function (c) {
    const before = NX.store.mapById((synced.cols || {})[c] || []);
    const after = NX.store.mapById(snap.cols[c] || []);
    Object.keys(after).forEach(function (id) {
      if (JSON.stringify(after[id]) !== JSON.stringify(before[id])) {
        ops.push({ type: 'set', col: c, id: id, data: after[id], prev: before[id] || null });
      }
    });
    Object.keys(before).forEach(function (id) {
      if (!after[id]) ops.push({ type: 'delete', col: c, id: id, prev: before[id] });
    });
  });
  return ops;
};

/* ---------- الكتابة ---------- */
NX.store.queue = function (state) {
  if (!NX.store.ready || !NX.store.uid) return;
  NX.store.markPending();
  if (NX.store.status !== 'uploading') { NX.store.status = 'local'; NX.store.updateUi(); }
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

  const step = function () {
    /* لقطة ثابتة قبل حساب الفرق — والكتابة منها هي */
    const snap = NX.store.freeze(NX.store.snapshot(NX.state));
    const ops = NX.store.diffOps(NX.store._synced, snap);
    if (!ops.length) return Promise.resolve(true);

    return NX.store.commit(ops, snap).then(function (result) {
      /* نُقدّم اللقطة المتزامنة إلى ما كُتب فعلًا فقط */
      NX.store.advanceSynced(snap, result.skipped, result.written);
      NX.store.lastSync = NX.now();
      NX.store.lastError = null;
      NX.store._retry = 0;
      if (result.conflicts && result.conflicts.length) {
        NX.store.conflicts = NX.store.conflicts.concat(result.conflicts);
        NX.store.notifyConflict(result.conflicts);
      }
      /* هل تغيّرت الحالة أثناء الكتابة؟ */
      const nowSnap = JSON.stringify(NX.store.snapshot(NX.state));
      const committed = JSON.stringify(NX.store.snapshotFromFreeze(snap));
      if (nowSnap !== committed) { NX.store._dirty = true; }
      if (NX.store._dirty) { NX.store._dirty = false; return step(); }
      return true;
    });
  };

  return step().then(function (ok) {
    NX.store._writing = false;
    if (ok) {
      NX.store.status = 'synced';
      NX.store.online = true;
      NX.store.clearPending();
      NX.store.drainRemote();
    }
    NX.store.updateUi();
    return ok;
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

/* اللقطة المجمّدة تُقرأ كما هي */
NX.store.snapshotFromFreeze = function (snap) { return snap; };

/* تنفيذ العمليات على Firestore مع كشف تعارض نفس المستند */
NX.store.commit = function (ops, snap) {
  const ref = NX.store.ref();
  const db = NX.cloud.db;
  const conflicts = [];
  const skipped = {};
  const written = {};
  const metaOps = ops.filter(function (o) { return o.type === 'meta'; });
  const docOps = ops.filter(function (o) { return o.type !== 'meta'; });

  const checkConflict = function (op) {
    if (op.type !== 'set' || !op.prev) return Promise.resolve(false);
    return ref.collection(op.col).doc(op.id).get().then(function (s) {
      if (!s.exists) return false;
      const server = s.data() || {};
      const known = op.prev || {};
      const serverStamp = server._updAt || '';
      const knownStamp = known._updAt || '';
      if (serverStamp && knownStamp && serverStamp !== knownStamp) return server;
      return false;
    }).catch(function () { return false; });
  };

  let chain = Promise.resolve();
  docOps.forEach(function (op) {
    chain = chain.then(function () {
      return checkConflict(op).then(function (serverDoc) {
        if (serverDoc) {
          conflicts.push({ col: op.col, id: op.id, local: op.data, remote: serverDoc });
          skipped[op.col + '/' + op.id] = true;
          NX.store.keepConflictCopy(op, serverDoc);
          return null;
        }
        const data = NX.store.clean(op.data);
        if (op.type === 'set') {
          data._updAt = NX.now();
          data._by = (NX.state && NX.state.owner && NX.state.owner.uid) || '';
          written[op.col + '/' + op.id] = data;
          return ref.collection(op.col).doc(op.id).set(data);
        }
        return ref.collection(op.col).doc(op.id).delete();
      });
    });
  });

  chain = chain.then(function () {
    if (!metaOps.length) return null;
    const meta = NX.store.clean(metaOps[0].data);
    meta._updAt = NX.now();
    return ref.collection('data').doc('meta').set(meta);
  });

  const guard = new Promise(function (_, reject) {
    setTimeout(function () { reject(Object.assign(new Error('commit timeout'), { code: 'deadline-exceeded' })); }, 25000);
  });
  return Promise.race([chain, guard]).then(function () {
    return { conflicts: conflicts, skipped: skipped, written: written };
  });
};

/* نسخة محلية من تعديل متعارض — لا تُفقد أبدًا */
NX.store.keepConflictCopy = function (op, serverDoc) {
  const s = NX.state;
  if (!s || !s.conflicts) s.conflicts = [];
  s.conflicts.unshift({
    id: NX.uid('cnf'),
    ts: NX.now(),
    col: op.col,
    itemId: op.id,
    local: NX.store.clean(op.data),
    remote: NX.store.clean(serverDoc)
  });
  if (s.conflicts.length > 50) s.conflicts.length = 50;
};

NX.store.notifyConflict = function (list) {
  const first = list[0];
  const label = first && first.local && (first.local.title || first.local.name || first.itemId || first.id) || '';
  NX.store.status = 'synced';
  if (NX.notify) {
    NX.notify('conflict', 'تعديل متعارض على نفس العنصر',
      'جهاز آخر عدّل «' + (label || first.col + '/' + first.id) + '» أثناء عملك. تم الاحتفاظ بنسختك في قائمة التعارضات ولم يُكتب فوق تعديله.', null);
  }
  if (NX.toast) NX.toast('تعارض: حُفظت نسختك في «التعارضات»', 'warn');
  NX.store.updateUi();
};

/* تقديم اللقطة المتزامنة إلى ما كُتب فعلًا */
NX.store.advanceSynced = function (snap, skipped, written) {
  written = written || {};
  const next = { meta: NX.store.clean(snap.meta), cols: {} };
  NX.store.COLLECTIONS.forEach(function (c) {
    next.cols[c] = (snap.cols[c] || []).filter(function (it, i) {
      return !(skipped && skipped[c + '/' + NX.store.itemId(it, i)]);
    }).map(function (it, i) {
      const id = NX.store.itemId(it, i);
      return written[c + '/' + id] || it;
    });
  });
  NX.store._synced = next;
  /* نضع ختم الكتابة على العناصر الحيّة أيضًا حتى يُقارَن التعارض لاحقًا */
  Object.keys(written).forEach(function (key) {
    const parts = key.split('/');
    const col = parts[0], id = parts[1];
    const list = (NX.state && NX.state[col]) || [];
    const idx = list.findIndex(function (it, i) { return NX.store.itemId(it, i) === id; });
    if (idx >= 0) {
      list[idx]._updAt = written[key]._updAt;
      list[idx]._by = written[key]._by;
    }
  });
};

/* مزاوجة تعديلات محلية معلّقة مع حالة السحابة قبل استبدال أي شيء */
NX.store.reconcile = function (local, cloud) {
  const out = NX.store.clean(cloud || {});
  if (!local) return out;
  const stamp = function (x) { return (x && x._updAt) || ''; };
  NX.store.COLLECTIONS.forEach(function (c) {
    const cloudItems = NX.store.mapById(out[c] || []);
    (local[c] || []).forEach(function (it, i) {
      const id = NX.store.itemId(it, i);
      const remote = cloudItems[id];
      if (!remote) { cloudItems[id] = NX.store.clean(it); return; }
      if (JSON.stringify(remote) === JSON.stringify(it)) return;
      if (stamp(it) > stamp(remote)) {
        cloudItems[id] = NX.store.clean(it);
      } else if (stamp(it) && stamp(it) < stamp(remote)) {
        out.conflicts = out.conflicts || [];
        out.conflicts.unshift({ id: NX.uid('cnf'), ts: NX.now(), col: c, itemId: id, local: NX.store.clean(it), remote: NX.store.clean(remote) });
      } else {
        /* بلا ختم على أي منهما: نُبقي المحلي لأنه تعديل لم يُرفع قط */
        cloudItems[id] = NX.store.clean(it);
      }
    });
    out[c] = Object.keys(cloudItems).map(function (k) { return cloudItems[k]; });
  });
  /* الحقول الوصفية: الأحدث زمنيًا يفوز */
  const localMeta = local.owner || {}, cloudMeta = out.owner || {};
  if (stamp(local.owner) > stamp(out.owner)) out.owner = NX.store.clean(local.owner);
  return out;
};

/* ---------- أحداث السحابة ---------- */
NX.store.drainRemote = function () {
  if (!NX.store._remoteQueue.length) return;
  const queue = NX.store._remoteQueue;
  NX.store._remoteQueue = [];
  queue.forEach(function (fn) { try { fn(); } catch (e) {} });
};

NX.store.applyRemote = function (col, id, data) {
  if (!NX.state) return;
  NX.store._applyingRemote = true;
  const list = NX.state[col] || (NX.state[col] = []);
  const idx = list.findIndex(function (it, i) { return NX.store.itemId(it, i) === id; });
  if (data === null) {
    if (idx >= 0) list.splice(idx, 1);
  } else if (idx >= 0) {
    if (JSON.stringify(list[idx]) !== JSON.stringify(data)) list[idx] = data;
  } else {
    list.push(data);
  }
  /* المستند القادم من السيرفر هو الحالة المتزامنة المعروفة له */
  if (!NX.store._synced.cols[col]) NX.store._synced.cols[col] = [];
  const synced = NX.store._synced.cols[col];
  const si = synced.findIndex(function (it, i) { return NX.store.itemId(it, i) === id; });
  if (data === null) { if (si >= 0) synced.splice(si, 1); }
  else if (si >= 0) synced[si] = NX.store.clean(data);
  else synced.push(NX.store.clean(data));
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
        /* لا نُهمل الحدث أثناء الرفع: نُصفّه ونطبّقه بعد انتهاء الكتابة */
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
    const apply = function () {
      NX.store._applyingRemote = true;
      NX.store.META_FIELDS.forEach(function (k) { if (d[k] !== undefined) NX.state[k] = d[k]; });
      NX.store._synced.meta = NX.store.clean(NX.store.metaOf(NX.state));
      NX.store._applyingRemote = false;
      NX.store.lastSync = NX.now();
      if (onChange) onChange('meta');
    };
    if (NX.store._writing) NX.store._remoteQueue.push(apply);
    else apply();
  }, function () {}));
};

NX.store.stopWatch = function () {
  NX.store._unsubs.forEach(function (u) { try { u(); } catch (e) {} });
  NX.store._unsubs = [];
};

/* ---------- حالة مرئية ---------- */
NX.store.statusText = function () {
  if (!NX.store.ready) return 'وضع محلي: لا توجد جلسة سحابية';
  switch (NX.store.status) {
    case 'uploading': return 'جارٍ الرفع إلى السحابة…';
    case 'local': return 'محفوظ محليًا — بانتظار الرفع';
    case 'synced': return 'متزامن · آخر مزامنة ' + (NX.store.lastSync ? NX.fmtTime(NX.store.lastSync) : '—');
    case 'failed': return 'فشل الرفع — إعادة المحاولة تلقائيًا';
    case 'offline': return 'غير متصل — التغييرات محفوظة محليًا';
    default: return 'جاهز';
  }
};

NX.store.updateUi = function () {
  if (NX.updateStorageLine) NX.updateStorageLine();
  if (NX.cloud && NX.cloud.updateBadge) NX.cloud.updateBadge();
};
