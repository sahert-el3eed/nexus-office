/* ============================================================
   NEXUS OFFICE — شاشة التعارضات (1.8.0)
   كل تعارض يُعرض بنسختين: نسختك ونسخة السحابة، بوقت كل منهما وجهازه.
   الاستعادة كتابة مشروطة بالمراجعة — لا دهس أعمى لتعديل أحدث.
   ============================================================ */

NX.COL_LABELS = {
  employees: 'الموظفون', tasks: 'المهام', projects: 'المشاريع', meetings: 'الاجتماعات',
  messages: 'الدردشة', reports: 'التقارير', xpTx: 'الخبرة', approvals: 'الموافقات',
  knowledge: 'ذكاء الشركة', activity: 'سجل النشاط', notifications: 'التنبيهات',
  problems: 'المشكلات', ideas: 'الأفكار', ideaEvals: 'تقييم الأفكار', devPlans: 'خطط التطوير',
  promotions: 'الترقيات', evaluations: 'التقييمات', channels: 'القنوات', meta: 'إعدادات الشركة'
};

NX.KIND_LABELS = {
  'stale-write': 'كتابة على نسخة قديمة',
  'stale-delete': 'حذف على نسخة قديمة',
  'remote-during-local-edit': 'جهاز آخر عدّل أثناء تعديلك',
  'remote-delete-during-local-edit': 'جهاز آخر حذف أثناء تعديلك',
  'login-reconcile': 'تعديلات محلية معلّقة عند الدخول'
};

NX.confTime = function (iso) {
  if (!iso) return '—';
  try { return NX.fmtDateTime(iso); } catch (e) { return String(iso); }
};

NX.confDevice = function (d) { return d ? String(d) : 'جهاز غير معروف'; };

NX.confTitle = function (c) {
  const t = (c.local && (c.local.title || c.local.name)) || (c.remote && (c.remote.title || c.remote.name)) || '';
  const col = NX.COL_LABELS[c.col] || c.col;
  return (t ? '«' + t + '»' : (c.itemId || '')) + ' · ' + col;
};

NX.confFields = function (a, b) {
  const keys = {};
  [a || {}, b || {}].forEach(function (o) { Object.keys(o).forEach(function (k) { keys[k] = 1; }); });
  const out = [];
  Object.keys(keys).forEach(function (k) {
    if (k.charAt(0) === '_') return;
    if (k === 'id') return;
    const av = a ? a[k] : undefined, bv = b ? b[k] : undefined;
    if (JSON.stringify(av) === JSON.stringify(bv)) return;
    const fmt = function (v) {
      if (v === undefined) return '—';
      if (v === null) return '—';
      let s = (typeof v === 'object') ? JSON.stringify(v) : String(v);
      if (s.length > 90) s = s.slice(0, 90) + '…';
      return s;
    };
    out.push({ key: k, mine: fmt(av), cloud: fmt(bv) });
  });
  return out.slice(0, 12);
};

NX.register('conflicts', {
  title: 'التعارضات',
  render: function () {
    const all = (NX.store && NX.store.conflicts) ? NX.store.conflicts.slice() : [];
    const open = all.filter(function (c) { return c.status === 'unresolved'; });
    const done = all.filter(function (c) { return c.status !== 'unresolved'; });

    let html = '<div class="page-head"><div><h1>التعارضات</h1>' +
      '<div class="sub">' + (open.length ? open.length + ' تعارض غير محلول — نسختك محفوظة كاملة' : 'لا تعارضات غير محلولة') + '</div></div>' +
      '<div class="spacer"></div>' +
      '<button class="btn" data-act="confRefresh">تحديث من السحابة</button></div>';

    if (!NX.store || !NX.store.ready) {
      html += '<div class="note warn">هذه الشاشة تحتاج اتصالًا بحساب الشركة السحابي. التعارضات تُحفظ في السحابة وتظهر على كل أجهزتك.</div>';
      return html;
    }

    html += '<div class="note">' + (open.length
      ? 'كل تعارض يعني أن جهازًا آخر عدّل نفس العنصر قبل أن يصل تعديلك. لم يُكتب فوق أي تعديل بصمت: نسخة السحابة هي الظاهرة الآن، ونسختك محفوظة هنا كاملة. اختر ما تريد الإبقاء عليه.'
      : 'لا توجد تعارضات غير محلولة الآن. أي تعارض جديد يظهر هنا تلقائيًا على كل أجهزة الشركة.') + '</div>';

    if (!all.length) {
      html += NX.empty('لم يُسجَّل أي تعارض. هذا يعني أن كل كتابة وصلت السحابة على نسخة مطابقة لما قرأه جهازك.', '◌');
      return html;
    }

    open.forEach(function (c) {
      const fields = NX.confFields(c.local, c.remote);
      html += '<div class="card cnf mt">' +
        '<div class="card-h"><h3>' + NX.esc(NX.confTitle(c)) + '</h3><div class="spacer"></div>' +
        '<span class="badge-i b-blocked">' + NX.esc(NX.KIND_LABELS[c.kind] || c.kind || 'تعارض') + '</span></div>' +
        '<div class="cnf-grid">' +
          '<div class="cnf-side mine"><div class="cnf-h">نسختي (لم تُكتب فوقها)</div>' +
            '<div class="cnf-meta">' + NX.esc(NX.confTime(c.localTs)) + ' · ' + NX.esc(NX.confDevice(c.localDevice)) + '</div>' +
            (c.local === null ? '<div class="xs muted">حذف من جهازك</div>' : '') + '</div>' +
          '<div class="cnf-side cloud"><div class="cnf-h">نسخة السحابة (الظاهرة الآن)</div>' +
            '<div class="cnf-meta">' + NX.esc(NX.confTime(c.remoteTs)) + ' · ' + NX.esc(NX.confDevice(c.remoteDevice)) + '</div>' +
            (c.remote === null ? '<div class="xs muted">محذوف في السحابة</div>' : '') + '</div>' +
        '</div>';
      if (fields.length) {
        html += '<table class="tbl cnf-tbl"><thead><tr><th>الحقل</th><th>نسختي</th><th>السحابة</th></tr></thead><tbody>' +
          fields.map(function (f) {
            return '<tr><td class="xs">' + NX.esc(f.key) + '</td><td class="xs">' + NX.esc(f.mine) + '</td><td class="xs">' + NX.esc(f.cloud) + '</td></tr>';
          }).join('') + '</tbody></table>';
      } else {
        html += '<div class="xs muted mt-s">لا فروق ظاهرة في الحقول العليا.</div>';
      }
      html += '<div class="row mt-s" style="gap:8px;flex-wrap:wrap">' +
        '<button class="btn sm primary" data-act="confRestoreMine" data-id="' + NX.attr(c.id) + '">استعادة نسختي</button>' +
        '<button class="btn sm" data-act="confKeepCloud" data-id="' + NX.attr(c.id) + '">الإبقاء على السحابة</button>' +
        '<button class="btn sm" data-act="confDefer" data-id="' + NX.attr(c.id) + '">تأجيل</button>' +
        '<span class="xs muted">' + NX.esc('اكتُشف ' + NX.confTime(c.detectedAt)) + '</span></div>' +
        '</div>';
    });

    if (done.length) {
      html += '<div class="card mt"><div class="card-h"><h3>تعارضات محسومة</h3><div class="spacer"></div>' +
        '<span class="xs muted">' + done.length + '</span></div>' +
        '<table class="tbl"><thead><tr><th>العنصر</th><th>السبب</th><th>القرار</th><th>الوقت</th></tr></thead><tbody>' +
        done.slice(0, 40).map(function (c) {
          const res = c.resolution === 'restore-mine' ? 'استعادة نسختي' : (c.resolution === 'keep-cloud' ? 'الإبقاء على السحابة' : 'مؤجّل');
          return '<tr><td class="small">' + NX.esc(NX.confTitle(c)) + '</td>' +
            '<td class="xs">' + NX.esc(NX.KIND_LABELS[c.kind] || c.kind || '') + '</td>' +
            '<td><span class="badge-i ' + (c.status === 'resolved' ? 'b-completed' : 'b-pending') + '">' + NX.esc(res) + '</span></td>' +
            '<td class="xs">' + NX.esc(NX.confTime(c.resolvedAt)) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }

    return html;
  }
});

NX.confFind = function (id) {
  return (NX.store.conflicts || []).filter(function (c) { return c.id === id; })[0];
};

NX.act.confRefresh = function () {
  NX.store.loadConflicts().then(function () { NX.go('conflicts'); NX.toast('تم تحديث التعارضات', 'ok'); });
};

NX.act.confKeepCloud = function (d) {
  const c = NX.confFind(d.id);
  if (!c) return;
  NX.store.resolveKeepCloud(c).then(function () {
    NX.go('conflicts'); NX.toast('أُبقي على نسخة السحابة', 'ok');
  });
};

NX.act.confDefer = function (d) {
  const c = NX.confFind(d.id);
  if (!c) return;
  NX.store.resolveDefer(c).then(function () {
    NX.go('conflicts'); NX.toast('أُجّل التعارض — نسختك محفوظة', 'ok');
  });
};

NX.act.confRestoreMine = function (d) {
  const c = NX.confFind(d.id);
  if (!c) return;
  NX.store.resolveRestoreMine(c).then(function (r) {
    if (r && r.ok) { NX.go('conflicts'); NX.toast('استُعيدت نسختك بكتابة مشروطة', 'ok'); return; }
    NX.go('conflicts');
    NX.toast('تغيّرت نسخة السحابة مرة أخرى — لم يُدهس شيء، راجع التعارض', 'warn');
  });
};

/* ============================ صندوق الرئيس التنفيذي ============================ */
NX.inboxCat = function (n) {
  const cats = (NX.store && NX.store.INBOX_CATS) || [];
  const k = n.cat || n.type || 'system';
  const c = cats.filter(function (x) { return x.key === k; })[0];
  return c || { key: 'system', label: 'النظام' };
};

NX.register('inbox', {
  title: 'صندوق الرئيس التنفيذي',
  render: function () {
    const f = NX.ui.tab.inbox || (NX.ui.tab.inbox = { cat: 'all', unread: false });
    const all = (NX.state.notifications || []).slice().sort(function (a, b) { return String(b.ts || '').localeCompare(String(a.ts || '')); });
    const cats = NX.store.INBOX_CATS;
    const counts = {};
    cats.forEach(function (c) { counts[c.key] = 0; });
    let unread = 0;
    all.forEach(function (n) {
      const k = NX.inboxCat(n).key;
      if (!(k in counts)) counts[k] = 0;
      counts[k]++;
      if (!n.read) unread++;
    });
    let list = all;
    if (f.cat !== 'all') list = list.filter(function (n) { return NX.inboxCat(n).key === f.cat; });
    if (f.unread) list = list.filter(function (n) { return !n.read; });

    let html = '<div class="page-head"><div><h1>صندوق الرئيس التنفيذي</h1>' +
      '<div class="sub">' + all.length + ' رسالة · ' + unread + ' غير مقروءة · كلها من سجلات الشركة الفعلية</div></div>' +
      '<div class="spacer"></div>' +
      (unread ? '<button class="btn" data-act="inboxReadAll">تحديد الكل كمقروء</button>' : '') + '</div>';

    html += '<div class="row wrap mb">' +
      '<button class="chip' + (f.cat === 'all' ? ' on' : '') + '" data-act="inboxCat" data-id="all">الكل (' + all.length + ')</button>' +
      cats.map(function (c) {
        return '<button class="chip' + (f.cat === c.key ? ' on' : '') + '" data-act="inboxCat" data-id="' + NX.attr(c.key) + '">' +
          NX.esc(c.label) + ' (' + (counts[c.key] || 0) + ')</button>';
      }).join('') +
      '<button class="chip' + (f.unread ? ' on' : '') + '" data-act="inboxUnread">غير المقروءة فقط</button>' +
      '</div>';

    html += '<div class="card pad0">' + (list.length ? list.slice(0, 80).map(function (n) {
      const c = NX.inboxCat(n);
      return '<div class="ibx' + (n.read ? '' : ' unread') + '" data-act="openNotif" data-id="' + NX.attr(n.id) + '">' +
        '<div class="ibx-dot"></div>' +
        '<div class="ibx-main"><div class="ibx-t"><span class="badge-i b-in_progress">' + NX.esc(c.label) + '</span> ' + NX.esc(n.title) + '</div>' +
        (n.body ? '<div class="ibx-b">' + NX.esc(n.body) + '</div>' : '') +
        '<div class="ibx-m">' + NX.esc(n.from || '') + (n.from ? ' · ' : '') + NX.relTime(n.ts) + '</div></div>' +
        (n.link ? '<span class="ibx-go">فتح</span>' : '') + '</div>';
    }).join('') : NX.empty('لا رسائل في هذا التصنيف')) + '</div>';

    html += '<div class="note mt"><strong>ما هذا الصندوق وما ليس هو.</strong> كل رسالة هنا مكتوبة من سجل فعلي: تعليق مدير على مهمة، مشكلة فتحها، ملخص تشغيل، ترشيح، أو فشل تشغيل. لا يوجد تنبيه تجريبي ولا عدّاد مزخرف. فتح الرسالة يعلّمها مقروءة وينقلك إلى مصدرها، ولا يعتمد شيئًا: الاعتماد يبقى زرًّا بيدك في شاشة الموافقات.</div>';
    return html;
  }
});

NX.act.inboxCat = function (d) {
  const f = NX.ui.tab.inbox || (NX.ui.tab.inbox = { cat: 'all', unread: false });
  f.cat = d.id;
  NX.go('inbox');
};

NX.act.inboxUnread = function () {
  const f = NX.ui.tab.inbox || (NX.ui.tab.inbox = { cat: 'all', unread: false });
  f.unread = !f.unread;
  NX.go('inbox');
};

NX.act.inboxReadAll = function () {
  let n = 0;
  (NX.state.notifications || []).forEach(function (x) { if (!x.read) { x.read = true; n++; } });
  if (!n) return;
  NX.save(); NX.refreshBell(); NX.go('inbox');
  NX.toast('عُلّمت ' + n + ' رسالة كمقروءة', 'ok');
};

/* ============================ محادثة حازم ============================ */
NX.CHAT_WAIT_LINE = 'لا يوجد رد فوري. طلبك يُكتب في سجل الشركة، ويقرأه تشغيل الموظفين اليومي (09:00 بتوقيت القاهرة) ويجيب عليه. حصة النموذج المجانية تُستهلك أولًا في عمل الموظفين. تقرير الساعة 12:00 تشغيل آخر منفصل ولا يقرأ هذه الأسئلة.';

NX.register('hazem', {
  title: 'محادثة حازم',
  render: function () {
    const list = (NX.state.ceoChat || []).slice().sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
    const st = NX.store.ceoChatStatus || {};
    const waiting = list.filter(function (x) { return (x.status || 'queued') === 'queued'; }).length;
    let html = '<div class="page-head"><div><h1>محادثة السيد حازم</h1>' +
      '<div class="sub">' + list.length + ' رسالة · ' + waiting + ' بانتظار التشغيل · الجواب مخرج نموذج، وليس اعتمادًا</div></div></div>';

    if (st.status === 'failed') {
      html += '<div class="ai-fail">تعذّرت قراءة الأجوبة من السجل: ' + NX.esc(st.error || '') +
        '. الأسئلة محفوظة، لكن قد لا يظهر الرد هنا حتى تعود القراءة.</div>';
    }

    html += '<div class="card"><div class="card-h"><h3>اسأل حازم</h3></div>' +
      '<div class="field"><label>سؤالك</label><textarea id="hazemQ" rows="3" placeholder="مثال: ما أهم ما يحتاج قراري اليوم؟"></textarea></div>' +
      '<div class="row mt-s"><button class="btn primary" data-act="askHazem">أرسل السؤال</button>' +
      '<span class="xs muted">' + NX.esc(NX.CHAT_WAIT_LINE) + '</span></div></div>';

    html += '<div class="card mt"><div class="card-h"><h3>الرسائل</h3><div class="spacer"></div>' +
      '<span class="xs muted">' + (st.at ? ('آخر قراءة: ' + NX.relTime(st.at)) : 'لم تُقرأ بعد') + '</span></div>' +
      (list.length ? list.map(function (m) {
        const s = m.status || 'queued';
        let badge = 'b-under_review', label = 'بانتظار التشغيل';
        if (s === 'answered') { badge = 'b-completed'; label = 'أُجيب'; }
        else if (s === 'quota') { badge = 'b-critical'; label = 'خلصت الحصة'; }
        else if (s === 'failed') { badge = 'b-critical'; label = 'فشل الرد'; }
        return '<div class="chatx"><div class="chatx-q"><span class="xs muted">' + NX.relTime(m.at) + '</span><div>' + NX.nl2br(NX.esc(m.q)) + '</div></div>' +
          '<div class="chatx-a"><span class="badge-i ' + badge + '">' + label + '</span>' +
          (s === 'answered'
            ? '<div class="mt-s">' + NX.nl2br(NX.esc(m.a)) + '</div>' +
              '<div class="xs muted mt-s">مخرج نموذج' + (m.model ? ' (' + NX.esc(m.model) + ')' : '') + ' — ليس اعتمادًا ولا قرارًا. القرار بيدك في شاشة الموافقات.</div>'
            : (s === 'quota'
              ? '<div class="mt-s">' + NX.nl2br(NX.esc(m.a || 'خلصت حصة النهاردة.')) + '</div>'
              : (s === 'failed'
                ? '<div class="mt-s">' + NX.nl2br(NX.esc(m.a || 'تعذّر الحصول على رد هذه المرة.')) + '</div><div class="xs muted mt-s">الطلب باقٍ وسيُعاد في التشغيل القادم.</div>'
                : '<div class="mt-s small muted">' + NX.esc(NX.CHAT_WAIT_LINE) + '</div>'))) +
          '</div></div>';
      }).join('') : NX.empty('لا رسائل بعد')) + '</div>';

    html += '<div class="note mt"><strong>ما هذه المحادثة وما ليست.</strong> حازم هنا يقرأ سجلات شركتك ويكتب جوابًا كنموذج لغوي، ثم يُحفظ الجواب في السجل ويظهر لك. لا يستطيع اعتماد ترقية، ولا إنشاء مهمة، ولا تغيير أي سجل، ولا إرسال بريد. إن لم يكن الجواب في السجلات قال ذلك ولم يخترع. المفتاح لا يوجد في الصفحة إطلاقًا: النداء يحدث داخل تشغيل GitHub Actions وحده.</div>';
    return html;
  }
});

NX.act.askHazem = function () {
  const el = document.getElementById('hazemQ');
  const q = el ? String(el.value || '').trim() : '';
  if (!q) { NX.toast('اكتب سؤالك أولًا', 'warn'); return; }
  const rec = NX.store.askHazem(q);
  if (!rec) { NX.toast('تعذّر حفظ السؤال', 'bad'); return; }
  NX.go('hazem');
  NX.toast('حُفظ السؤال — سيُجاب في التشغيل القادم', 'ok');
};
