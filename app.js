/* ============================================================
   NEXUS OFFICE — التشغيل: الدخول، التنقل، ربط الأحداث
   ============================================================ */

NX.NAV = [
  { group: 'القيادة', items: [
    ['dashboard', 'لوحة التحكم', 'grid'],
    ['director', 'مكتب المدير', 'star'],
    ['hq', 'المقر الافتراضي', 'building']
  ]},
  { group: 'العمل', items: [
    ['employees', 'الموظفون', 'users'],
    ['tasks', 'المهام', 'list'],
    ['projects', 'المشاريع', 'layers'],
    ['chat', 'الدردشة الداخلية', 'mail'],
    ['meetings_none', '', '']
  ]},
  { group: 'الأداء والتطوير', items: [
    ['xp', 'الخبرة والترقيات', 'trend'],
    ['hr', 'الموارد البشرية', 'person'],
    ['ideas', 'تقييم الأفكار', 'bulb'],
    ['knowledge', 'ذكاء الشركة', 'spark']
  ]},
  { group: 'المتابعة', items: [
    ['reports', 'التقارير', 'report'],
    ['approvals', 'الموافقات', 'check'],
    ['problems', 'المشكلات والمخاطر', 'alert'],
    ['activity', 'سجل النشاط', 'clock']
  ]},
  { group: 'النظام', items: [
    ['email', 'مركز البريد', 'mail', true],
    ['finance', 'الإدارة المالية', 'wallet', true],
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
  const hasPass = NX.state && NX.state.owner.passcodeHash;

  if (mode === 'login') {
    body.innerHTML = '<div class="auth-title">الدخول إلى NEXUS OFFICE</div>' +
      '<div class="auth-desc">أدخل رمز المالك للمتابعة.</div>' +
      (err ? '<div class="auth-err">' + NX.esc(err) + '</div>' : '') +
      '<div class="form"><div class="field"><label>رمز الدخول</label>' +
      '<input id="passInput" type="password" inputmode="numeric" autocomplete="current-password" placeholder="••••"></div>' +
      '<button class="btn primary" id="passGo" type="button">دخول</button></div>' +
      '<div class="auth-foot"><a href="#" id="forgotLink">نسيت الرمز؟</a></div>';
    const go = function () {
      const v = document.getElementById('passInput').value;
      NX.hashPass(v, NX.state.owner.passcodeSalt || '').then(function (h) {
        if (h === NX.state.owner.passcodeHash) {
          NX.state.owner.lastLogin = NX.now();
          NX.save();
          NX.startApp();
        } else {
          NX.showAuth('login', 'رمز غير صحيح');
        }
      });
    };
    document.getElementById('passGo').addEventListener('click', go);
    document.getElementById('passInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
    document.getElementById('forgotLink').addEventListener('click', function (e) {
      e.preventDefault();
      NX.confirm('نسيت الرمز', 'لا يوجد استرجاع للرمز لأن كل شيء محلي. المسار الوحيد هو مسح بيانات المتصفح لهذا الموقع ثم إعداد رمز جديد — وهذا يمسح كل السجلات.', function () {
        NX.confirm('تأكيد المسح', 'هل تريد مسح كل البيانات وإعادة إعداد الرمز؟', function () {
          try { localStorage.removeItem(NX.APP.storageKey); } catch (e) {}
          NX.state = NX.blankState();
          NX.save();
          NX.showAuth('setup');
        }, 'نعم، امسح', true);
      }, 'متابعة', true);
    });
    setTimeout(function () { const el = document.getElementById('passInput'); if (el) el.focus(); }, 60);
    return;
  }

  body.innerHTML = '<div class="auth-title">إعداد أول مرة</div>' +
    '<div class="auth-desc">هذا التطبيق محلي بالكامل. أنشئ رمز دخول للمالك (4 أرقام أو أكثر). ' +
    'الشركة تبدأ فارغة: السيد حازم و11 موظفًا فقط، بلا مهام ولا نتائج.</div>' +
    (err ? '<div class="auth-err">' + NX.esc(err) + '</div>' : '') +
    '<div class="form"><div class="field"><label>اسم المالك</label>' +
    '<input id="ownerName" value="' + NX.attr(NX.state.owner.name) + '"></div>' +
    '<div class="field"><label>رمز الدخول</label><input id="passNew" type="password" inputmode="numeric" placeholder="4 أرقام على الأقل"></div>' +
    '<div class="field"><label>تأكيد الرمز</label><input id="passNew2" type="password" inputmode="numeric"></div>' +
    '<button class="btn primary" id="passSet" type="button">إنشاء الشركة والدخول</button></div>';
  document.getElementById('passSet').addEventListener('click', function () {
    const p1 = document.getElementById('passNew').value.trim();
    const p2 = document.getElementById('passNew2').value.trim();
    const name = document.getElementById('ownerName').value.trim() || 'المالك';
    if (p1.length < 4) { NX.showAuth('setup', 'الرمز قصير — 4 خانات على الأقل'); return; }
    if (p1 !== p2) { NX.showAuth('setup', 'الرمزان غير متطابقين'); return; }
    const salt = NX.makeSalt();
    NX.hashPass(p1, salt).then(function (h) {
      NX.state.owner.name = name;
      NX.state.owner.passcodeSalt = salt;
      NX.state.owner.passcodeHash = h;
      NX.state.owner.createdAt = NX.now();
      NX.state.owner.lastLogin = NX.now();
      NX.log('أنشأ حساب المالك', 'owner', 'OWNER', name);
      NX.save();
      NX.startApp();
      NX.toast('تم إنشاء الشركة', 'ok');
    });
  });
};

NX.act.changePass = function () {
  NX.modal({
    title: 'تغيير رمز الدخول',
    body: '<div class="form"><div class="field"><label>الرمز الحالي</label><input id="cpOld" type="password" inputmode="numeric"></div>' +
      '<div class="field"><label>الرمز الجديد</label><input id="cpNew" type="password" inputmode="numeric"></div>' +
      '<div class="field"><label>تأكيد الرمز الجديد</label><input id="cpNew2" type="password" inputmode="numeric"></div></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="cpGo" type="button">حفظ</button>',
    onMount: function (w) {
      w.querySelector('#cpGo').addEventListener('click', function () {
        const oldP = w.querySelector('#cpOld').value.trim();
        const n1 = w.querySelector('#cpNew').value.trim();
        const n2 = w.querySelector('#cpNew2').value.trim();
        if (n1.length < 4) { NX.toast('الرمز الجديد قصير', 'err'); return; }
        if (n1 !== n2) { NX.toast('الرمزان غير متطابقين', 'err'); return; }
        NX.hashPass(oldP, NX.state.owner.passcodeSalt || '').then(function (h) {
          if (h !== NX.state.owner.passcodeHash) { NX.toast('الرمز الحالي غير صحيح', 'err'); return; }
          const salt = NX.makeSalt();
          NX.hashPass(n1, salt).then(function (nh) {
            NX.state.owner.passcodeSalt = salt;
            NX.state.owner.passcodeHash = nh;
            NX.log('غيّر رمز الدخول', 'owner', 'OWNER', '');
            NX.save(); NX.closeModal(); NX.toast('تم تغيير الرمز', 'ok');
          });
        });
      });
    }
  });
};

/* ---------------- تشغيل التطبيق ---------------- */
NX.startApp = function () {
  document.getElementById('authGate').hidden = true;
  document.getElementById('app').hidden = false;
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
        (['approvals', 'problems', 'tasks'].indexOf(key) >= 0 ? '<span class="pill" hidden></span>' : '') +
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
  box.innerHTML = res.length ? res.slice(0, 12).map(function (r) {
    return '<button class="sr-item" data-act="' + r.act + '" data-id="' + NX.attr(r.id) + '" type="button">' +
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
});

document.addEventListener('DOMContentLoaded', function () {
  const loaded = NX.load();
  NX.state = loaded || NX.blankState();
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
    NX.save();
    document.getElementById('app').hidden = true;
    document.getElementById('authGate').hidden = false;
    NX.showAuth('login');
  });
  document.getElementById('btnExportQuick').addEventListener('click', function () { NX.act.exportJson(); });

  window.addEventListener('hashchange', function () {
    const h = (location.hash || '').replace('#', '');
    if (NX.SCREENS[h] && h !== NX.ui.screen) NX.go(h);
  });

  if (NX.state.owner.passcodeHash) NX.showAuth('login');
  else NX.showAuth('setup');
});
