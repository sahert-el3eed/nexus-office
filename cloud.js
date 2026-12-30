/* ============================================================
   NEXUS OFFICE — السحابة: Firebase Auth + Firestore
   المصدر الحقيقي للبيانات هو Firestore. المتصفح يحتفظ بنسخة محلية
   للعمل دون اتصال، ثم تُزامَن عند عودة الشبكة.
   ============================================================ */

NX.cloud = {
  ready: false, user: null, auth: null, db: null,
  online: false, lastSync: null, saving: false, applying: false,
  _timer: null, _watching: false, _unsub: null, _lastErr: null
};

/* إعداد مشروع Firebase — هذه القيم عامة بحكم التصميم (تعريف تطبيق الويب) */
NX.cloud.CONFIG = {
  apiKey: 'AIzaSyCGJlI_oLLRlGKTL2HtGzfk6vEL9C83U9U',
  authDomain: 'nexus-office-20d98.firebaseapp.com',
  projectId: 'nexus-office-20d98',
  storageBucket: 'nexus-office-20d98.firebasestorage.app',
  messagingSenderId: '812997534484',
  appId: '1:812997534484:web:d7f4457c9a3490d58c5801'
};

NX.cloud.available = function () {
  return !!(window.firebase && typeof window.firebase.initializeApp === 'function');
};

NX.cloud.init = function () {
  if (NX.cloud.ready) return true;
  if (!NX.cloud.available()) return false;
  try {
    firebase.initializeApp(NX.cloud.CONFIG);
    NX.cloud.auth = firebase.auth();
    NX.cloud.db = firebase.firestore();
    try {
      NX.cloud.db.enablePersistence({ synchronizeTabs: true }).catch(function () {});
    } catch (e) {}
    NX.cloud.ready = true;
    return true;
  } catch (e) {
    console.error('cloud init failed', e);
    return false;
  }
};

NX.cloud.onAuth = function (cb) {
  if (!NX.cloud.init()) return null;
  return NX.cloud.auth.onAuthStateChanged(cb);
};

NX.cloud.signIn = function (email, pass) {
  if (!NX.cloud.init()) return Promise.reject(new Error('no-cloud'));
  return NX.cloud.auth.signInWithEmailAndPassword(String(email).trim(), pass);
};

NX.cloud.signUp = function (email, pass) {
  if (!NX.cloud.init()) return Promise.reject(new Error('no-cloud'));
  return NX.cloud.auth.createUserWithEmailAndPassword(String(email).trim(), pass);
};

NX.cloud.signOut = function () {
  if (!NX.cloud.auth) return Promise.resolve();
  return NX.cloud.auth.signOut();
};

NX.cloud.docRef = function (uid) {
  return NX.cloud.db.collection('companies').doc(uid || (NX.cloud.user && NX.cloud.user.uid));
};

/* نسخة نظيفة قابلة للحفظ في Firestore (بلا undefined) */
NX.cloud.clean = function (state) {
  return JSON.parse(JSON.stringify(state));
};

NX.cloud.pull = function (uid) {
  if (!NX.cloud.db) return Promise.resolve(null);
  return NX.cloud.docRef(uid).get().then(function (snap) {
    if (!snap.exists) return null;
    const d = snap.data() || {};
    return d.state || null;
  });
};

/* دفع الحالة إلى السحابة (مؤجّل قليلاً لتجميع التعديلات) */
NX.cloud.queue = function (state) {
  if (!NX.cloud.ready || !NX.cloud.auth || !NX.cloud.auth.currentUser) return;
  NX.cloud._pending = state;
  clearTimeout(NX.cloud._timer);
  NX.cloud._timer = setTimeout(NX.cloud.flush, 900);
};

NX.cloud.flush = function () {
  const state = NX.cloud._pending;
  if (!state || !NX.cloud.ready) return Promise.resolve(false);
  const user = NX.cloud.auth && NX.cloud.auth.currentUser;
  if (!user) return Promise.resolve(false);
  NX.cloud._pending = null;
  let payload;
  try { payload = NX.cloud.clean(state); } catch (e) { return Promise.resolve(false); }
  let json = '';
  try { json = JSON.stringify(payload); } catch (e) { json = ''; }
  /* حدّ حجم مستند Firestore = 1 ميغابايت */
  if (json.length > 850000) {
    payload.activity = (payload.activity || []).slice(0, 200);
    payload.notifications = (payload.notifications || []).slice(0, 100);
    payload.messages = (payload.messages || []).slice(-300);
  }
  NX.cloud.saving = true;
  NX.cloud.updateBadge();
  return NX.cloud.docRef(user.uid).set({
    schema: payload.schema || 1,
    email: (payload.owner && payload.owner.email) || user.email || '',
    ownerName: (payload.owner && payload.owner.name) || '',
    updatedAt: payload.updatedAt || NX.now(),
    savedBy: user.uid,
    state: payload
  }).then(function () {
    NX.cloud.saving = false;
    NX.cloud.online = true;
    NX.cloud.lastSync = NX.now();
    NX.cloud._lastErr = null;
    NX.cloud.updateBadge();
    return true;
  }).catch(function (err) {
    NX.cloud.saving = false;
    NX.cloud.online = false;
    NX.cloud._lastErr = err && err.code ? err.code : String(err && err.message || err);
    NX.cloud.updateBadge();
    return false;
  });
};

/* الاستماع لتغيّرات جهاز آخر */
NX.cloud.watch = function (uid, onRemote) {
  if (!NX.cloud.db) return;
  if (NX.cloud._unsub) { try { NX.cloud._unsub(); } catch (e) {} NX.cloud._unsub = null; }
  NX.cloud._watching = true;
  NX.cloud._unsub = NX.cloud.docRef(uid).onSnapshot(function (snap) {
    NX.cloud.online = true;
    if (!snap.exists) { NX.cloud.updateBadge(); return; }
    if (snap.metadata && snap.metadata.hasPendingWrites) return;
    const d = snap.data() || {};
    if (!d.state) return;
    NX.cloud.lastSync = d.updatedAt || NX.now();
    NX.cloud.updateBadge();
    if (NX.cloud.applying) return;
    const incoming = d.state;
    if (!incoming || !incoming.updatedAt) return;
    if (!NX.state || incoming.updatedAt === NX.state.updatedAt) return;
    if (new Date(incoming.updatedAt) <= new Date(NX.state.updatedAt || 0)) return;
    NX.cloud.applying = true;
    NX.state = NX.migrate(incoming);
    try { localStorage.setItem(NX.APP.storageKey, JSON.stringify(NX.state)); } catch (e) {}
    NX.recalcAll();
    NX.cloud.applying = false;
    if (onRemote) onRemote(NX.state);
  }, function (err) {
    NX.cloud.online = false;
    NX.cloud._lastErr = err && err.code ? err.code : 'listen';
    NX.cloud.updateBadge();
  });
};

/* آخر تقرير يومي أرسلته المهمة المجدولة (يكتبه GitHub Actions) */
NX.cloud.lastReport = null;
NX.cloud.loadReport = function (uid) {
  if (!NX.cloud.db) return;
  NX.cloud.db.collection('reports').doc(uid).collection('daily').orderBy('date', 'desc').limit(1).get()
    .then(function (snap) {
      if (snap.empty) return;
      const d = snap.docs[0].data() || {};
      NX.cloud.lastReport = d.generatedAt || null;
      NX.cloud.lastDelivery = d.delivery || 'stored';
      const el = document.getElementById('lastReportLine');
      if (el && NX.cloud.lastReport) el.textContent = NX.fmtDateTime(NX.cloud.lastReport);
    }).catch(function () {});
};

NX.cloud.stopWatch = function () {
  if (NX.cloud._unsub) { try { NX.cloud._unsub(); } catch (e) {} }
  NX.cloud._unsub = null;
  NX.cloud._watching = false;
};

NX.cloud.statusText = function () {
  if (!NX.cloud.ready) return 'وضع محلي: تعذّر تحميل الاتصال بالسحابة';
  if (!NX.cloud.auth || !NX.cloud.auth.currentUser) return 'غير متصل بحساب الشركة';
  if (NX.cloud.saving) return 'جارٍ الحفظ في السحابة…';
  if (!NX.cloud.online) return 'غير متصل — سيُزامَن عند عودة الشبكة';
  const when = NX.cloud.lastSync ? NX.fmtTime(NX.cloud.lastSync) : '—';
  return 'السحابة متصلة · آخر مزامنة ' + when;
};

NX.cloud.updateBadge = function () {
  const el = document.getElementById('storageLine');
  if (el) el.classList.toggle('off', !(NX.store && NX.store.online));
  if (NX.updateStorageLine) NX.updateStorageLine();
};

NX.cloud.errorText = function (err) {
  const code = (err && (err.code || err.message)) || '';
  const map = {
    'auth/invalid-email': 'البريد غير صالح',
    'auth/user-not-found': 'لا يوجد حساب بهذا البريد',
    'auth/wrong-password': 'كلمة السر غير صحيحة',
    'auth/invalid-credential': 'البريد أو كلمة السر غير صحيحة',
    'auth/invalid-login-credentials': 'البريد أو كلمة السر غير صحيحة',
    'auth/email-already-in-use': 'هذا البريد مستخدم بالفعل — جرّب الدخول بدلاً من الإنشاء',
    'auth/weak-password': 'كلمة السر قصيرة — 6 أحرف على الأقل',
    'auth/too-many-requests': 'محاولات كثيرة — انتظر قليلاً ثم أعد المحاولة',
    'auth/network-request-failed': 'تعذّر الوصول للشبكة',
    'auth/unauthorized-domain': 'هذا النطاق غير مسموح في إعدادات Firebase',
    'auth/operation-not-allowed': 'تسجيل الدخول بالبريد غير مُفعّل في المشروع',
    'permission-denied': 'صلاحيات قاعدة البيانات لا تسمح بهذا الحفظ'
  };
  if (map[code]) return map[code];
  if (String(code).indexOf('no-cloud') === 0) return 'تعذّر تحميل مكتبة السحابة — تحقّق من الاتصال';
  return 'خطأ: ' + code;
};

window.addEventListener('pagehide', function () { NX.cloud.flush(); });
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'hidden') NX.cloud.flush();
});
