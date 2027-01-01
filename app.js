/* ============================================================
   NEXUS OFFICE — التشغيل: الدخول، التنقل، ربط الأحداث
   ============================================================ */

NX.NAV = [
  { group: 'OVERVIEW', items: [
    ['dashboard', 'لوحة القيادة', 'grid'],
    ['office', 'خريطة المقر', 'building']
  ]},
  { group: 'MANAGEMENT', items: [
    ['employees', 'الموظفون', 'users'],
    ['tasks', 'المهام', 'list'],
    ['projects', 'المشاريع', 'layers'],
    ['hr', 'الأداء والترقيات', 'trend'],
    ['leaderboard', 'المتصدرون', 'star'],
    ['ideas', 'تقييم الأفكار', 'bulb']
  ]},
  { group: 'COMMUNICATION', items: [
    ['inbox', 'صندوق الرئيس', 'mail'],
    ['hazem', 'محادثة حازم', 'star'],
    ['director', 'مكتب المدير', 'person'],
    ['reports', 'التقارير', 'report'],
    ['meetings', 'الاجتماعات', 'clock']
  ]},
  { group: 'WORKSPACE', items: [
    ['hq', 'المقر ثلاثي الأبعاد', 'building'],
    ['knowledge', 'ذكاء الشركة', 'spark'],
    ['news', 'إعلانات الشركة', 'mail'],
    ['chat', 'الدردشة الداخلية', 'mail']
  ]},
  { group: 'SYSTEM', items: [
    ['approvals', 'الموافقات', 'check'],
    ['problems', 'المشكلات والمخاطر', 'alert'],
    ['conflicts', 'التعارضات', 'alert'],
    ['activity', 'سجل النشاط', 'clock'],
    ['settings', 'الإعدادات', 'gear']
  ]}
];

/* ---------------- تشفير الرمز ---------------- */
NX.hashPass = function (pass, salt) {
  const txt = salt + '|' + pass;
  if (window.crypto && window.crypto.subtle && window.isSecureContext) {
    return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt)).then(function (buf) {
      return 'sha256:' + Array.prototype.map.call(new Uint8Array(buf), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
    });
  }
  let h = 5381;
  for (let i = 0; i < txt.length; i++) { h = ((h << 5) + h + txt.charCodeAt(i)) | 0; }
  return Promise.resolve('djb2:' + (h >>> 0).toString(16));
};

NX.makeSalt = function () {
  const a = new Uint8Array(8);
  if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(a);
  else for (let i = 0; i < 8; i++) a[i] = Math.floor(Math.random() * 256);
  return Array.prototype.map.call(a, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
};

/* ---------------- بوابة الدخول ---------------- */
NX.showAuth = function (mode, err) {
  document.getElementById('authGate').hidden = false;
  document.getElementById('app').hidden = true;
  const body = document.getElementById('authBody');
  const cloudOK = NX.cloud && NX.cloud.available && NX.cloud.available();
  const cloudNote = cloudOK ? '' : '<div class="auth-err">تعذّر تحميل مكتبة السحابة الآن. يمكنك المتابعة بنسخة هذا الجهاز.</div>';
  const localNote = '';

  if (mode === 'loading') {
    body.innerHTML = '<div class="auth-title">NEXUS OFFICE</div>' +
      '<div class="auth-desc">جارٍ تحميل بيانات الشركة من السحابة…</div>';
    return;
  }

  if (mode === 'setup') {
    body.innerHTML = '<div class="auth-title">إنشاء شركة</div>' +
      '<div class="auth-desc">حساب شركة واحد يُستخدم على كل أجهزتك، وبيانات الشركة تُحفظ في السحابة فتظهر على أي جهاز تدخل منه.</div>' +
      cloudNote +
      (err ? '<div class="auth-err">' + NX.esc(err) + '</div>' : '') +
      '<div class="form">' +
      '<div class="field"><label>اسم المالك</label><input id="ownerName" value="' + NX.attr((NX.state.owner && NX.state.owner.name) || 'إياد ياسر') + '"></div>' +
      '<div class="field"><label>بريد الشركة</label><input id="ownerEmail" type="email" inputmode="email" autocomplete="email" placeholder="name@example.com" dir="ltr"></div>' +
      '<div class="field"><label>كلمة السر</label><input id="passNew" type="password" autocomplete="new-password" placeholder="6 أحرف على الأقل"></div>' +
      '<div class="field"><label>تأكيد كلمة السر</label><input id="passNew2" type="password" autocomplete="new-password"></div>' +
      '<button class="btn primary" id="passSet" type="button">إنشاء الشركة والدخول</button></div>' +
      '<div class="auth-foot"><a href="#" id="toLogin">لدي حساب بالفعل</a></div>';
    document.getElementById('toLogin').addEventListener('click', function (e) { e.preventDefault(); NX.showAuth('login'); });
    document.getElementById('passSet').addEventListener('click', function () {
      const name = (document.getElementById('ownerName').value || '').trim() || 'المالك';
      const email = (document.getElementById('ownerEmail').value || '').trim();
      const p1 = document.getElementById('passNew').value || '';
      const p2 = document.getElementById('passNew2').value || '';
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { NX.showAuth('setup', 'اكتب بريدًا صحيحًا — عليه يصل التقرير اليومي'); return; }
      if (p1.length < 6) { NX.showAuth('setup', 'كلمة السر قصيرة — 6 أحرف على الأقل'); return; }
      if (p1 !== p2) { NX.showAuth('setup', 'كلمتا السر غير متطابقتين'); return; }
      NX.showAuth('loading');
      NX.cloud.signUp(email, p1).then(function (cred) {
        const uid = cred.user.uid;
        /* نُرحّل بيانات هذا الجهاز فقط إذا كانت لم تُزامَن قط (لا حساب لها).
           بيانات جهاز ينتمي لحساب آخر لا تُنسخ إلى شركة جديدة. */
        const localUid = NX.state && NX.state.owner && NX.state.owner.uid;
        const keep = !localUid && NX.state && NX.state.owner && NX.state.owner.name && (NX.state.owner.passcodeHash || (NX.state.activity && NX.state.activity.length));
        if (!keep) NX.state = NX.blankState();
        NX.state.owner.name = name;
        NX.state.owner.email = email;
        NX.state.owner.uid = uid;
        NX.state.owner.createdAt = NX.state.owner.createdAt || NX.now();
        NX.state.owner.lastLogin = NX.now();
        NX.state.settings.report = Object.assign({ enabled: true }, NX.state.settings.report || {}, { email: email });
        NX.store.uid = uid;
        NX.store.ready = true;
        NX.log('أنشأ حساب الشركة', 'owner', 'OWNER', email);
        /* بروتوكول التهيئة: استئجار داخل معاملة، زرع، تحقق، ثم ready.
           لا كتابة قبل الاستئجار، وجهاز آخر يرى initializing ينتظر ولا يزرع. */
        return NX.store.ensureCompany(uid, NX.state).then(function (assembled) {
          /* بعد التهيئة (سواء زرعناها أو انتظرنا جهازًا آخر) نتبنّى بيانات السحابة كما هي،
             فحالة الذاكرة قبل التهيئة لا تحمل أختام النسخ ولا تصلح أساسًا للمزامنة. */
          NX.state = NX.migrate(assembled || NX.state);
          NX.store._snap = NX.store.snapshot(NX.state);
        });
      }).then(function () {
        NX.recalcAll();
        NX.store.watch(NX.storeRemoteChange);
        NX.startApp();
        NX.toast('تم إنشاء الشركة وحفظها في السحابة', 'ok');
      }).catch(function (e) {
        NX.showAuth('setup', NX.cloud.errorText(e));
      });
    });
    return;
  }

  body.innerHTML = '<div class="auth-title">الدخول إلى NEXUS OFFICE</div>' +
    '<div class="auth-desc">بريد الشركة وكلمة السر. نفس الحساب يعمل على كل أجهزتك، وبيانات الشركة تُقرأ من السحابة.</div>' +
    cloudNote +
    (err ? '<div class="auth-err">' + NX.esc(err) + '</div>' : '') +
    '<div class="form">' +
    '<div class="field"><label>بريد الشركة</label><input id="loginEmail" type="email" inputmode="email" autocomplete="username" placeholder="name@example.com" dir="ltr" value="' + NX.attr((NX.state.owner && NX.state.owner.email) || '') + '"></div>' +
    '<div class="field"><label>كلمة السر</label><input id="loginPass" type="password" autocomplete="current-password"></div>' +
    '<button class="btn primary" id="loginGo" type="button">دخول</button></div>' +
    '<div class="auth-foot"><a href="#" id="toSetup">إنشاء شركة جديدة</a> · <a href="#" id="forgotLink">نسيت كلمة السر؟</a></div>' + localNote;

  const go = function () {
    const email = (document.getElementById('loginEmail').value || '').trim();
    const pass = document.getElementById('loginPass').value || '';
    if (!email || !pass) { NX.showAuth('login', 'اكتب البريد وكلمة السر'); return; }
    NX.showAuth('loading');
    NX.cloud.signIn(email, pass).then(function (cred) {
      const uid = cred.user.uid;
      return NX.store.load(uid).then(function (assembled) {
        if (assembled && assembled.owner) {
          const cached = NX.load();
          if (NX.store.hasPending(uid) && cached) {
            /* تعديلات لم تُرفع بعد: نُزاوجها مع السحابة بدل استبدالها */
            NX.state = NX.migrate(NX.store.reconcile(cached, assembled));
            NX.store.markPending();
          } else {
            NX.state = NX.migrate(assembled);
          }
          NX.store._snap = NX.store.snapshot(assembled);
          NX.state.owner.uid = uid;
          NX.state.owner.lastLogin = NX.now();
          return NX.store.readDailyReport(uid).catch(function () { return null; }).then(function () {
            return NX.store.syncAiWork(uid);
          }).then(function () {
            return NX.store.syncCeoChat(uid).catch(function () { return null; });
          }).then(function () {
            NX.store.startAiWorkWatch(uid);
            NX.save();
            return null;
          });
        }
        /* لا توجد شركة في السحابة لهذا الحساب: تهيئة واحدة فقط عبر البروتوكول */
        const hasLocal = NX.state && NX.state.owner && NX.state.owner.name && !NX.state.owner.uid;
        if (!hasLocal) NX.state = NX.blankState();
        NX.state.owner.email = NX.state.owner.email || email;
        NX.state.owner.uid = uid;
        NX.state.owner.lastLogin = NX.now();
        return NX.store.ensureCompany(uid, NX.state).then(function (assembled) {
          /* بعد التهيئة (سواء زرعناها أو انتظرنا جهازًا آخر) نتبنّى بيانات السحابة كما هي،
             فحالة الذاكرة قبل التهيئة لا تحمل أختام النسخ ولا تصلح أساسًا للمزامنة. */
          NX.state = NX.migrate(assembled || NX.state);
          NX.store._snap = NX.store.snapshot(NX.state);
        });
      });
    }).then(function () {
      NX.recalcAll();
      NX.store.watch(NX.storeRemoteChange);
      NX.startApp();
    }).catch(function (e) {
      NX.showAuth('login', NX.cloud.errorText(e));
    });
  };
  document.getElementById('loginGo').addEventListener('click', go);
  document.getElementById('loginPass').addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
  document.getElementById('loginEmail').addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
  document.getElementById('toSetup').addEventListener('click', function (e) { e.preventDefault(); NX.showAuth('setup'); });
  document.getElementById('forgotLink').addEventListener('click', function (e) {
    e.preventDefault();
    const email = (document.getElementById('loginEmail').value || '').trim();
    if (!email) { NX.showAuth('login', 'اكتب بريد الشركة أولاً ثم اضغط «نسيت كلمة السر»'); return; }
    NX.cloud.auth.sendPasswordResetEmail(email).then(function () {
      NX.showAuth('login', 'أرسلنا رابط إعادة تعيين كلمة السر إلى ' + email);
    }).catch(function (er) {
      NX.showAuth('login', NX.cloud.errorText(er));
    });
  });
};

NX.act.changePass = function () {
  NX.modal({
    title: 'تغيير كلمة السر',
    body: '<div class="form"><div class="field"><label>كلمة السر الحالية</label><input id="cpOld" type="password" autocomplete="current-password"></div>' +
      '<div class="field"><label>كلمة السر الجديدة</label><input id="cpNew" type="password" autocomplete="new-password" placeholder="6 أحرف على الأقل"></div>' +
      '<div class="field"><label>تأكيد كلمة السر الجديدة</label><input id="cpNew2" type="password" autocomplete="new-password"></div>' +
      '<div class="auth-desc" style="margin-top:8px">كلمة السر هذه هي مفتاح حساب الشركة على كل الأجهزة.</div></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="cpGo" type="button">حفظ</button>',
    onMount: function (w) {
      w.querySelector('#cpGo').addEventListener('click', function () {
        const oldP = w.querySelector('#cpOld').value || '';
        const n1 = w.querySelector('#cpNew').value || '';
        const n2 = w.querySelector('#cpNew2').value || '';
        if (n1.length < 6) { NX.toast('كلمة السر الجديدة قصيرة — 6 أحرف على الأقل', 'err'); return; }
        if (n1 !== n2) { NX.toast('كلمتا السر غير متطابقتين', 'err'); return; }
        const user = NX.cloud && NX.cloud.auth && NX.cloud.auth.currentUser;
        if (!user) { NX.toast('غير متصل بحساب الشركة', 'err'); return; }
        const cred = firebase.auth.EmailAuthProvider.credential(user.email, oldP);
        user.reauthenticateWithCredential(cred).then(function () {
          return user.updatePassword(n1);
        }).then(function () {
          NX.log('غيّر كلمة سر الشركة', 'owner', 'OWNER', '');
          NX.save(); NX.closeModal(); NX.toast('تم تغيير كلمة السر', 'ok');
        }).catch(function (e) { NX.toast(NX.cloud.errorText(e), 'err'); });
      });
    }
  });
};

/* ---------------- تشغيل التطبيق ---------------- */
/* تغيّر قادم من جهاز آخر: أعد رسم الشاشة الحالية مرة واحدة */
NX._remoteTimer = null;
NX.storeRemoteChange = function () {
  clearTimeout(NX._remoteTimer);
  NX._remoteTimer = setTimeout(function () {
    if (document.getElementById('app').hidden) return;
    NX.recalcAll();
    NX.go(NX.ui.screen);
    NX.toast('تم تحديث البيانات من جهاز آخر', 'ok');
  }, 700);
};

NX.startApp = function () {
  document.getElementById('authGate').hidden = true;
  document.getElementById('app').hidden = false;
  if (NX.cloud && NX.cloud.updateBadge) NX.cloud.updateBadge();
  if (NX.cloud && NX.cloud.loadReport && NX.state.owner && NX.state.owner.uid) NX.cloud.loadReport(NX.state.owner.uid);
  NX.renderNav();
  NX.refreshBell();
  NX.updateStorageLine();
  const h = (location.hash || '').replace('#', '');
  NX.go(NX.SCREENS[h] ? h : 'dashboard');
};

NX.renderNav = function () {
  const nav = document.getElementById('nav');
  let html = '';
  NX.NAV.forEach(function (g) {
    const items = g.items.filter(function (it) { return it[0] !== 'meetings_none'; });
    if (!items.length) return;
    html += '<div class="nav-group">' + NX.esc(g.group) + '</div>';
    items.forEach(function (it) {
      const key = it[0], label = it[1], ico = it[2], dim = it[3];
      html += '<button class="nav-item ' + (dim ? 'dim' : '') + '" data-act="go" data-screen="' + key + '" type="button">' +
        '<span class="ico">' + NX.icon(ico) + '</span><span>' + NX.esc(label) + '</span>' +
        (['approvals', 'problems', 'tasks', 'conflicts'].indexOf(key) >= 0 ? '<span class="pill" hidden></span>' : '') +
        '</button>';
    });
  });
  nav.innerHTML = html;
  NX.renderNavBadges();
};

/* ---------------- التنبيهات ---------------- */
NX.openDrawer = function () {
  const d = document.getElementById('drawer');
  const body = document.getElementById('drawerBody');
  const list = NX.state.notifications;
  body.innerHTML = list.length ? list.slice(0, 60).map(function (n) {
    return '<div class="notif ' + (n.read ? '' : 'unread') + '" data-act="openNotif" data-id="' + NX.attr(n.id) + '">' +
      '<div class="n-t">' + NX.esc(n.title) + '</div>' +
      '<div class="n-b">' + NX.esc(n.body) + '</div>' +
      '<div class="n-d">' + NX.relTime(n.ts) + '</div></div>';
  }).join('') : '<div class="empty">لا تنبيهات</div>';
  d.hidden = false;
};

NX.act.openNotif = function (d) {
  const n = NX.state.notifications.filter(function (x) { return x.id === d.id; })[0];
  if (!n) return;
  n.read = true;
  NX.save(); NX.refreshBell();
  document.getElementById('drawer').hidden = true;
  if (n.link && n.link.screen) {
    if (n.link.id && NX.SCREENS[n.link.screen]) {
      NX.go(n.link.screen);
      if (n.link.screen === 'tasks') NX.openTaskModal(n.link.id);
      else if (n.link.screen === 'reports') NX.openReportModal(n.link.id);
    } else {
      NX.go(n.link.screen);
    }
  } else {
    NX.openDrawer();
  }
};

/* ---------------- البحث السريع ---------------- */
NX.globalSearch = function (q) {
  const box = document.getElementById('searchResults');
  if (!q || q.length < 2) { box.hidden = true; box.innerHTML = ''; return; }
  const ql = q.toLowerCase();
  const res = [];
  NX.state.employees.forEach(function (e) {
    if ((e.name + ' ' + e.position).toLowerCase().indexOf(ql) >= 0) res.push({ k: 'موظف', t: e.name + ' — ' + e.position, act: 'openEmp', id: e.id });
  });
  NX.state.tasks.forEach(function (t) {
    if ((t.id + ' ' + t.title).toLowerCase().indexOf(ql) >= 0) res.push({ k: 'مهمة', t: t.id + ' — ' + t.title, act: 'openTask', id: t.id });
  });
  NX.state.projects.forEach(function (p) {
    if (p.title.toLowerCase().indexOf(ql) >= 0) res.push({ k: 'مشروع', t: p.title, act: 'openProject', id: p.id });
  });
  NX.state.knowledge.forEach(function (k) {
    if ((k.title + ' ' + (k.summary || '')).toLowerCase().indexOf(ql) >= 0) res.push({ k: 'معرفة', t: k.title, act: 'openKb', id: k.id });
  });
  NX.state.ideas.forEach(function (i) {
    if (i.title.toLowerCase().indexOf(ql) >= 0) res.push({ k: 'فكرة', t: i.title, act: 'openIdea', id: i.id });
  });
  NX.state.reports.forEach(function (r) {
    if ((r.id + ' ' + r.title).toLowerCase().indexOf(ql) >= 0) res.push({ k: 'تقرير', t: r.id + ' — ' + r.title, act: 'openReport', id: r.id });
  });
  (NX.state.problems || []).forEach(function (p) {
    if ((p.id + ' ' + p.title + ' ' + (p.cause || '')).toLowerCase().indexOf(ql) >= 0) res.push({ k: 'مشكلة', t: p.title, act: 'go', screen: 'problems', id: p.id });
  });
  (NX.state.approvals || []).forEach(function (a) {
    if ((a.id + ' ' + (a.title || '') + ' ' + (a.employeeName || '')).toLowerCase().indexOf(ql) >= 0) res.push({ k: 'اعتماد', t: (a.title || a.id), act: 'go', screen: 'approvals', id: a.id });
  });
  (NX.state.notifications || []).forEach(function (n) {
    if ((n.title + ' ' + (n.body || '')).toLowerCase().indexOf(ql) >= 0) res.push({ k: 'رسالة', t: n.title, act: 'openNotif', id: n.id });
  });
  (NX.state.ceoChat || []).forEach(function (c) {
    if ((c.q + ' ' + (c.a || '')).toLowerCase().indexOf(ql) >= 0) res.push({ k: 'محادثة حازم', t: String(c.q).slice(0, 60), act: 'go', screen: 'hazem', id: c.id });
  });
  (NX.state.activity || []).forEach(function (a) {
    if ((a.action + ' ' + (a.detail || '')).toLowerCase().indexOf(ql) >= 0) res.push({ k: 'نشاط', t: a.action + (a.detail ? ' — ' + String(a.detail).slice(0, 50) : ''), act: 'go', screen: 'activity', id: a.id });
  });
  /* الشاشات: تُبحث بالاسم أيضًا حتى يكون البحث لوحة أوامر لا بحث بيانات فقط */
  NX.NAV.forEach(function (g) {
    g.items.forEach(function (it) {
      if (!it[0] || !NX.SCREENS[it[0]]) return;
      const label = it[1];
      if (String(label).toLowerCase().indexOf(ql) >= 0) res.push({ k: 'شاشة', t: label, act: 'go', screen: it[0], id: '' });
    });
  });
  box.innerHTML = res.length ? res.slice(0, 14).map(function (r) {
    return '<button class="sr-item" data-act="' + r.act + '" data-id="' + NX.attr(r.id) + '"' +
      (r.screen ? ' data-screen="' + NX.attr(r.screen) + '"' : '') + ' type="button">' +
      '<div class="sr-k">' + NX.esc(r.k) + '</div><div class="sr-t">' + NX.esc(r.t) + '</div></button>';
  }).join('') : '<div class="sr-item"><div class="sr-t muted">لا نتائج</div></div>';
  box.hidden = false;
};

/* ---------------- ربط الأحداث ---------------- */
document.addEventListener('click', function (ev) {
  const actEl = ev.target.closest('[data-act]');
  if (actEl && NX.act[actEl.dataset.act]) {
    ev.preventDefault();
    try { NX.act[actEl.dataset.act](actEl.dataset, actEl, ev); }
    catch (err) { console.error(err); NX.toast('خطأ: ' + err.message, 'err'); }
    return;
  }
  if (!ev.target.closest('.top-search')) {
    const sr = document.getElementById('searchResults');
    if (sr) sr.hidden = true;
  }
});

document.addEventListener('change', function (ev) {
  const t = ev.target;
  if (t.dataset && t.dataset.filter) {
    const f = NX.ui.tab.tasks || (NX.ui.tab.tasks = { status: 'all', assignee: 'all', q: '' });
    f[t.dataset.filter] = t.value;
    NX.go('tasks');
    return;
  }
  if (t.dataset && t.dataset.kb) {
    const f = NX.ui.tab.kb || (NX.ui.tab.kb = { q: '', cat: 'all', emp: 'all' });
    f[t.dataset.kb] = t.value;
    NX.go('knowledge');
  }
});

document.addEventListener('input', function (ev) {
  const t = ev.target;
  if (t.id === 'globalSearch') { NX.globalSearch(t.value.trim()); return; }
  if (t.dataset && t.dataset.filter === 'q') {
    const f = NX.ui.tab.tasks || (NX.ui.tab.tasks = { status: 'all', assignee: 'all', q: '' });
    f.q = t.value;
    clearTimeout(NX._qT);
    NX._qT = setTimeout(function () {
      const active = document.activeElement;
      const pos = active && active.selectionStart;
      NX.go('tasks');
      const again = document.querySelector('[data-filter="q"]');
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) {} }
    }, 320);
    return;
  }
  if (t.dataset && t.dataset.kb === 'q') {
    const f = NX.ui.tab.kb || (NX.ui.tab.kb = { q: '', cat: 'all', emp: 'all' });
    f.q = t.value;
    clearTimeout(NX._qT2);
    NX._qT2 = setTimeout(function () { NX.go('knowledge'); }, 320);
  }
});

document.addEventListener('keydown', function (ev) {
  if (ev.target.id === 'chatInput' && ev.key === 'Enter' && !ev.shiftKey) {
    ev.preventDefault();
    const btn = document.querySelector('[data-act="sendMsg"]');
    if (btn) NX.act.sendMsg(btn.dataset, btn, ev);
  }
  if (ev.key === 'Escape') NX.closeModal();
  /* لوحة الأوامر: Ctrl/⌘ + K يفتح البحث الشامل ويضع المؤشر فيه */
  if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'k' || ev.key === 'K')) {
    ev.preventDefault();
    NX.openPalette();
  }
});

NX.openPalette = function () {
  const bar = document.querySelector('.topbar');
  const inp = document.getElementById('globalSearch');
  if (!bar || !inp) return;
  bar.classList.add('search-open');
  inp.focus();
  inp.select();
  NX.globalSearch(inp.value || '');
};

NX.applyTheme = function (mode) {
  const m = mode === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', m);
  if (NX.state && NX.state.settings) NX.state.settings.theme = m;
  return m;
};

NX.act.toggleTheme = function () {
  const cur = (NX.state.settings && NX.state.settings.theme) === 'light' ? 'light' : 'dark';
  const next = cur === 'light' ? 'dark' : 'light';
  NX.applyTheme(next);
  NX.save();
  NX.toast(next === 'light' ? 'الوضع الفاتح' : 'الوضع الداكن', 'ok');
};

document.addEventListener('DOMContentLoaded', function () {
  const loaded = NX.load();
  NX.state = loaded || NX.blankState();
  NX.applyTheme((NX.state.settings && NX.state.settings.theme) || 'dark');
  NX.recalcAll();

  document.querySelectorAll('.role-btn').forEach(function (b) {
    b.addEventListener('click', function () {
      NX.ui.role = b.dataset.role;
      document.querySelectorAll('.role-btn').forEach(function (x) { x.classList.toggle('active', x === b); });
      NX.toast('الإجراءات القادمة تُسجَّل باسم: ' + NX.actorName());
      NX.go(NX.ui.screen);
    });
  });
  document.getElementById('btnBell').addEventListener('click', NX.openDrawer);
  document.getElementById('btnCloseDrawer').addEventListener('click', function () { document.getElementById('drawer').hidden = true; });
  const backdrop = document.getElementById('navBackdrop');
  const openNav = function (on) {
    document.body.classList.toggle('nav-open', on);
    if (backdrop) backdrop.hidden = !on;
  };
  document.getElementById('btnMenu').addEventListener('click', function () {
    openNav(!document.body.classList.contains('nav-open'));
  });
  if (backdrop) backdrop.addEventListener('click', function () { openNav(false); });
  const btnSearch = document.getElementById('btnSearch');
  if (btnSearch) {
    btnSearch.addEventListener('click', function (ev) {
      ev.stopPropagation();
      const bar = document.querySelector('.topbar');
      bar.classList.toggle('search-open');
      if (bar.classList.contains('search-open')) {
        const inp = document.getElementById('globalSearch');
        if (inp) setTimeout(function () { inp.focus(); }, 30);
      }
    });
  }
  document.getElementById('btnLock').addEventListener('click', function () {
    NX.cloud.flush();
    NX.cloud.stopWatch();
    NX.cloud.signOut().then(function () {
      document.getElementById('app').hidden = true;
      NX.showAuth('login');
    });
  });
  document.getElementById('btnExportQuick').addEventListener('click', function () { NX.act.exportJson(); });

  window.addEventListener('hashchange', function () {
    const h = (location.hash || '').replace('#', '');
    if (NX.SCREENS[h] && h !== NX.ui.screen) NX.go(h);
  });

  NX.cloud.init();
  NX.cloud.onAuth(function (user) {
    if (!user) {
      NX.cloud.user = null;
      NX.cloud.stopWatch();
      NX.showAuth('login');
      return;
    }
    NX.cloud.user = user;
    NX.showAuth('loading');
    NX.store.load(user.uid).then(function (assembled) {
      if (assembled && assembled.owner) {
        const cached = NX.load();
        if (NX.store.hasPending(user.uid) && cached) {
          NX.state = NX.migrate(NX.store.reconcile(cached, assembled));
          NX.store.markPending();
        } else {
          NX.state = NX.migrate(assembled);
        }
        NX.store._snap = NX.store.snapshot(assembled);
        NX.state.owner.uid = user.uid;
        NX.state.owner.lastLogin = NX.now();
        /* عمل الموظفين الآلي: يُقرأ من reports ويُصبح مهمة حقيقية بصلاحيات المالك،
           ثم تُكتب في مسار الالتزام المعتاد. المعرّف ثابت فلا تتكرر المهمة. */
        return NX.store.readDailyReport(user.uid).catch(function () { return null; }).then(function () {
          return NX.store.syncAiWork(user.uid);
        }).then(function (res) {
          NX.store.syncCeoChat(user.uid).catch(function () { return null; });
          NX.store.startAiWorkWatch(user.uid);
          NX.save();
          NX.recalcAll();
          NX.store.watch(NX.storeRemoteChange);
          NX.startApp();
          if (res && (res.added || res.updated) && NX.ui && NX.ui.screen) NX.go(NX.ui.screen);
        });
      } else {
        /* لا شركة في السحابة: نفس بروتوكول التهيئة، بلا أي كتابة قبل الاستئجار.
           كان هذا المسار يكتب الحالة الافتراضية بأساس فارغ فور تغيّر حالة الحساب،
           فيتسابق مع جهاز آخر ويرفع مستندات مكرّرة بمراجعة 0 = تعارض وهمي. */
        if (!NX.state || !NX.state.owner || !NX.state.owner.name) NX.state = NX.blankState();
        NX.state.owner.email = NX.state.owner.email || user.email || '';
        NX.state.owner.uid = user.uid;
        NX.state.owner.lastLogin = NX.now();
        return NX.store.ensureCompany(user.uid, NX.state).then(function (assembled) {
          NX.state = NX.migrate(assembled || NX.state);
          NX.store._snap = NX.store.snapshot(NX.state);
          NX.store.startAiWorkWatch(user.uid);
          NX.recalcAll();
          NX.store.watch(NX.storeRemoteChange);
          NX.startApp();
        }).catch(function (e) {
          NX.showAuth('login', NX.cloud.errorText(e));
        });
      }
      NX.recalcAll();
      NX.store.watch(NX.storeRemoteChange);
      NX.startApp();
    }).catch(function (e) {
      NX.showAuth('login', NX.cloud.errorText(e));
    });
  });
});
