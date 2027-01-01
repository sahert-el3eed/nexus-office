/* ============================================================
   NEXUS OFFICE — الشاشات (هـ): التقارير، الدردشة، المشكلات
   ============================================================ */

/* ============================ التقارير التنفيذية ============================ */
NX.register('reports', {
  title: 'التقارير التنفيذية',
  render: function () {
    const reps = NX.state.reports.slice().sort(function (a, b) { return (b.ts || '').localeCompare(a.ts || ''); });
    let html = '<div class="page-head"><div><h1>التقارير التنفيذية</h1>' +
      '<div class="sub">تقرير كل 24 ساعة من السجلات الفعلية — لا نشاط غير موثّق</div></div>' +
      '<div class="spacer"></div><button class="btn primary" data-act="genReport">إنشاء تقرير الآن</button></div>';

    const rep = NX.store.dailyReport || { status: 'idle' };
    html += '<div class="note mb"><strong>التسليم بالبريد مفعّل.</strong> ' +
      'التقرير اليومي يُبنى من السجلات في تشغيل GitHub Actions الساعة 12:00 بتوقيت القاهرة، ويُرسل إلى بريد الشركة من حساب الإرسال، ويُسجَّل وقت الإرسال الفعلي بعد وصوله. ' +
      'هذا تشغيل منفصل عن تشغيل الموظفين الذي يجري 09:00 ويكتب مخرجاتهم ويجيب على أسئلة المحادثة. ' +
      'الجدولة ليست وعدًا بالدقيقة: GitHub يتأخر عادة 30–40 دقيقة، ولا يُعرض وقت إرسال لم يحدث. ' +
      (rep && rep.status === 'delivered' ? ('آخر إرسال مسجَّل: ' + NX.esc(rep.delivered || '') + '.') : 'لا يوجد إرسال مسجَّل بعد في هذا الجهاز.') + '</div>';

    if (!reps.length) {
      html += '<div class="card">' + NX.empty('لا تقارير بعد. اضغط «إنشاء تقرير الآن» ليُبنى تقرير من السجلات الحالية.', '▣') + '</div>';
      return html;
    }
    html += '<div class="rep-list">' + reps.map(function (r) {
      return '<button class="rep-row" data-act="openReport" data-id="' + NX.attr(r.id) + '" type="button">' +
        '<div class="rr-top"><span class="mono rr-id">' + NX.esc(r.id) + '</span>' +
        '<span class="rr-title">' + NX.esc(r.title) + '</span>' +
        '<span class="rr-when">' + NX.fmtDateTime(r.ts) + '</span></div>' +
        '<div class="rr-period">' + NX.fmtDate(r.periodStart) + ' — ' + NX.fmtDate(r.periodEnd) + '</div>' +
        (r.summary ? '<div class="rr-sum">' + NX.esc(String(r.summary).slice(0, 140)) + '</div>' : '') +
        '</button>';
    }).join('') + '</div>';
    return html;
  }
});

NX.buildReport = function (opts) {
  opts = opts || {};
  const now = new Date();
  const end = now.toISOString();
  const start = new Date(now.getTime() - 24 * 3600 * 1000).toISOString();
  const inWindow = function (iso) { return iso && iso >= start && iso <= end; };

  const tasksCreated = NX.state.tasks.filter(function (t) { return inWindow(t.createdAt); });
  const tasksCompleted = NX.state.tasks.filter(function (t) { return inWindow(t.completedAt); });
  const reviews = [];
  NX.state.tasks.forEach(function (t) {
    (t.reviews || []).forEach(function (r) { if (inWindow(r.ts)) reviews.push({ task: t, review: r }); });
  });
  const rejections = reviews.filter(function (x) { return x.review.decision === 'rejected'; });
  const xpWindow = NX.state.xpTx.filter(function (t) { return inWindow(t.ts); });
  const kbWindow = NX.state.knowledge.filter(function (k) { return inWindow(k.ts); });
  const ideasWindow = NX.state.ideas.filter(function (i) { return inWindow(i.ts); });
  const problems = NX.state.problems.filter(function (p) { return p.status !== 'resolved'; });
  const promos = NX.state.promotions.filter(function (p) { return p.status === 'pending'; });
  const approvals = NX.state.approvals.filter(function (a) { return a.status === 'pending'; });
  const upcoming = NX.state.tasks.filter(function (t) { return t.status !== 'completed' && t.deadline; })
    .sort(function (a, b) { return a.deadline.localeCompare(b.deadline); }).slice(0, 8);

  const empRows = NX.state.employees.map(function (e) {
    const assigned = NX.state.tasks.filter(function (t) { return t.assigneeId === e.id && inWindow(t.createdAt); }).length;
    const completed = NX.state.tasks.filter(function (t) { return t.assigneeId === e.id && inWindow(t.completedAt); }).length;
    const current = NX.state.tasks.filter(function (t) { return t.assigneeId === e.id && t.status !== 'completed'; }).length;
    const kb = kbWindow.filter(function (k) { return k.employeeId === e.id; }).length;
    const xp = xpWindow.filter(function (x) { return x.employeeId === e.id; }).reduce(function (a, x) { return a + x.amount; }, 0);
    const rejected = rejections.filter(function (x) { return x.task.assigneeId === e.id; }).length;
    return { emp: e, assigned: assigned, completed: completed, current: current, kb: kb, xp: xp, rejected: rejected };
  });

  const nothing = !tasksCreated.length && !tasksCompleted.length && !kbWindow.length && !ideasWindow.length && !xpWindow.length;

  const summary = nothing
    ? 'لم يُسجَّل أي نشاط جديد خلال الـ24 ساعة الماضية. لا مهام أُنشئت أو اكتملت، ولا نتائج بحث أُضيفت، ولا خبرة مُنحت.'
    : (tasksCompleted.length + ' مهمة مكتملة، ' + tasksCreated.length + ' مهمة جديدة، ' +
       kbWindow.length + ' سجل معرفة جديد، ' + xpWindow.reduce(function (a, x) { return a + x.amount; }, 0) + ' XP مُنحت، ' +
       rejections.length + ' رفض بطلب تصحيح.');

  const r = {
    id: NX.nextId('RPT', NX.state.reports, 4),
    title: 'التقرير التنفيذي — ' + NX.fmtDate(end),
    ts: end, periodStart: start, periodEnd: end,
    generatedBy: NX.actorName(),
    emailStatus: 'not_connected',
    summary: summary,
    sections: {
      tasksCreated: tasksCreated.length, tasksCompleted: tasksCompleted.length,
      reviews: reviews.length, rejections: rejections.length,
      xpAwarded: xpWindow.reduce(function (a, x) { return a + x.amount; }, 0),
      knowledgeAdded: kbWindow.length, ideasSubmitted: ideasWindow.length,
      employees: empRows, problems: problems, promos: promos, approvals: approvals, upcoming: upcoming,
      kbItems: kbWindow, ideaItems: ideasWindow
    }
  };
  NX.state.reports.unshift(r);
  if (NX.state.reports.length > 120) NX.state.reports.length = 120;
  NX.log('أنشأ تقريرًا تنفيذيًا', 'report', r.id, r.title);
  NX.notify('report', 'تقرير تنفيذي جديد', r.summary.slice(0, 120), { screen: 'reports', id: r.id });
  NX.save();
  return r;
};

NX.act.genReport = function () {
  const r = NX.buildReport();
  NX.closeModal();
  NX.go('reports');
  setTimeout(function () { NX.openReportModal(r.id); }, 60);
  NX.toast('تم إنشاء التقرير ' + r.id, 'ok');
};

NX.openReportModal = function (id) {
  const r = NX.state.reports.filter(function (x) { return x.id === id; })[0];
  if (!r) return;
  const s = r.sections || {};
  const sec = function (t, body) { return '<h3 style="font-size:13.5px;color:var(--navy);margin:16px 0 6px">' + NX.esc(t) + '</h3>' + body; };

  let body = '<div class="row"><span class="badge-i b-violet">' + NX.esc(r.id) + '</span>' +
    '<span class="small muted">' + NX.fmtDateTime(r.periodStart) + ' — ' + NX.fmtDateTime(r.periodEnd) + '</span>' +
    '<span class="right badge-i b-off">البريد: غير متصل</span></div>' +
    '<p class="small mt-s">' + NX.esc(r.summary) + '</p>';

  body += sec('أ. الملخص التنفيذي',
    '<ul class="list-plain"><li>مهام أُنشئت: ' + (s.tasksCreated || 0) + '</li>' +
    '<li>مهام مكتملة: ' + (s.tasksCompleted || 0) + '</li>' +
    '<li>مراجعات: ' + (s.reviews || 0) + ' — منها ' + (s.rejections || 0) + ' رفض</li>' +
    '<li>خبرة مُنحت: ' + (s.xpAwarded || 0) + ' XP</li>' +
    '<li>سجلات معرفة جديدة: ' + (s.knowledgeAdded || 0) + ' — أفكار جديدة: ' + (s.ideasSubmitted || 0) + '</li></ul>');

  body += sec('ب. أداء الموظفين',
    '<table class="tbl"><thead><tr><th>الموظف</th><th>مُسندة</th><th>مكتملة</th><th>حالية</th><th>معرفة</th><th>رفض</th><th>XP</th></tr></thead><tbody>' +
    (s.employees || []).map(function (x) {
      return '<tr><td class="small">' + NX.esc(x.emp.name) + '</td><td class="num">' + x.assigned + '</td><td class="num">' + x.completed +
        '</td><td class="num">' + x.current + '</td><td class="num">' + x.kb + '</td><td class="num">' + x.rejected + '</td><td class="num">' + x.xp + '</td></tr>';
    }).join('') + '</tbody></table>' +
    '<div class="xs muted mt-s">الموظفون بلا نشاط في هذه الفترة يظهرون بأصفار — هذا سجل حقيقي لا يُجمَّل.</div>');

  body += sec('ج. اكتشافات جديدة',
    ((s.kbItems || []).length ? '<ul class="list-plain">' + s.kbItems.map(function (k) {
      return '<li>' + NX.esc(k.title) + ' <span class="muted">(' + NX.esc(k.category) + ')</span></li>';
    }).join('') + '</ul>' : '<div class="small muted">لا اكتشافات مسجّلة في هذه الفترة.</div>'));

  body += sec('د. المشكلات والعوائق',
    ((s.problems || []).length ? s.problems.map(function (p) {
      return '<div class="stat-line"><span>' + NX.esc(p.title) + ' ' + NX.severityBadge(p.severity) + '</span>' +
        '<span class="xs muted">' + NX.esc(p.status) + '</span></div>';
    }).join('') : '<div class="small muted">لا مشكلات مفتوحة.</div>'));

  body += sec('هـ. مركز إجراءات المالك',
    (((s.approvals || []).length || (s.promos || []).length) ?
      '<ul class="list-plain">' +
      (s.promos || []).map(function (p) { return '<li>توصية ترقية: ' + NX.esc((NX.personById(p.employeeId) || {}).name || '') + ' L' + p.fromLevel + ' → L' + p.toLevel + '</li>'; }).join('') +
      (s.approvals || []).map(function (a) { return '<li>' + NX.esc(a.title) + '</li>'; }).join('') + '</ul>'
      : '<div class="small muted">لا شيء يحتاج قرارك الآن.</div>'));

  body += sec('و. توصيات الترقية',
    ((s.promos || []).length ? '<div class="small">' + s.promos.length + ' توصية بانتظار موافقتك.</div>' : '<div class="small muted">لا توصيات.</div>'));

  body += sec('ز. الـ24 ساعة القادمة',
    ((s.upcoming || []).length ? '<table class="tbl"><thead><tr><th>المهمة</th><th>الموظف</th><th>الموعد</th><th>الحالة</th></tr></thead><tbody>' +
      s.upcoming.map(function (t) {
        const e = NX.personById(t.assigneeId);
        return '<tr><td class="small">' + NX.esc(t.title) + '</td><td class="small">' + NX.esc(e ? e.name : '—') + '</td>' +
          '<td class="small">' + NX.fmtDate(t.deadline) + '</td><td>' + NX.statusBadge(t.status) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<div class="small muted">لا مهام قادمة بمواعيد.</div>'));

  NX.modal({ title: r.title, body: body, wide: true });
};
NX.act.openReport = function (d) { NX.openReportModal(d.id); };

/* ============================ الدردشة الداخلية ============================ */
NX.channelList = function () {
  const chs = NX.state.channels.slice();
  const ensure = function (type, members, name, projectId) {
    let c = chs.filter(function (x) { return x.type === type && (!members || (x.members || []).join(',') === members.join(',')); })[0];
    if (!c) {
      c = { id: NX.uid('chn'), type: type, name: name, members: members, projectId: projectId || null, createdAt: NX.now() };
      NX.state.channels.push(c);
      chs.push(c);
    }
    return c;
  };
  ensure('owner-director', ['OWNER', NX.state.director.id], 'المالك ↔ المدير الإداري');
  ensure('group', ['OWNER', NX.state.director.id].concat(NX.state.employees.map(function (e) { return e.id; })), 'المجموعة العامة — كل الفريق');
  NX.save();
  return NX.state.channels;
};

NX.register('chat', {
  title: 'الدردشة الداخلية',
  render: function (p) {
    const chs = NX.channelList();
    const activeId = p.channel || NX.ui.tab.chatId || (chs[0] && chs[0].id);
    NX.ui.tab.chatId = activeId;
    const active = chs.filter(function (c) { return c.id === activeId; })[0] || chs[0];
    const msgs = active ? NX.state.messages.filter(function (m) { return m.channelId === active.id; }) : [];

    let html = '<div class="page-head"><div><h1>الدردشة الداخلية</h1>' +
      '<div class="sub">محادثات المالك والمدير والموظفين، وقنوات المشاريع — كلها محفوظة</div></div>' +
      '<div class="spacer"></div><button class="btn" data-act="newChannel">+ قناة</button></div>';

    html += '<div class="chat-wrap"><div class="chat-list">';
    chs.forEach(function (c) {
      const last = NX.state.messages.filter(function (m) { return m.channelId === c.id; }).slice(-1)[0];
      html += '<button class="chat-list-item ' + (active && c.id === active.id ? 'active' : '') + '" data-act="pickChannel" data-id="' + NX.attr(c.id) + '" type="button">' +
        '<div class="cl-n">' + NX.esc(c.name) + '</div>' +
        '<div class="cl-p">' + NX.esc(last ? last.text.slice(0, 46) : 'لا رسائل بعد') + '</div></button>';
    });
    html += '</div><div class="chat-main">';
    if (!active) {
      html += NX.empty('لا قنوات');
    } else {
      html += '<div class="chat-head"><strong>' + NX.esc(active.name) + '</strong>' +
        '<span class="right xs muted">' + (active.members || []).length + ' عضو</span></div>' +
        '<div class="chat-body" id="chatBody">' +
        (msgs.length ? msgs.map(function (m) {
          const mine = m.authorId === NX.actorId();
          return '<div class="msg ' + (mine ? 'me' : 'them') + '"><div class="m-meta">' + NX.esc(m.authorName) + ' · ' + NX.fmtTime(m.ts) + '</div>' + NX.nl2br(m.text) + '</div>';
        }).join('') : '<div class="empty">لا رسائل في هذه القناة بعد</div>') + '</div>' +
        '<div class="chat-input"><textarea id="chatInput" placeholder="اكتب رسالة…"></textarea>' +
        '<button class="btn primary" data-act="sendMsg" data-id="' + NX.attr(active.id) + '">إرسال</button></div>';
    }
    html += '</div></div>';
    return html;
  },
  after: function () {
    const b = document.getElementById('chatBody');
    if (b) b.scrollTop = b.scrollHeight;
  }
});

NX.act.pickChannel = function (d) { NX.ui.tab.chatId = d.id; NX.go('chat', { channel: d.id }); };

NX.act.sendMsg = function (d) {
  const el = document.getElementById('chatInput');
  if (!el) return;
  const text = el.value.trim();
  if (!text) return;
  NX.state.messages.push({
    id: NX.uid('msg'), channelId: d.id, authorId: NX.actorId(), authorName: NX.actorName(),
    role: NX.ui.role, ts: NX.now(), text: text
  });
  NX.log('أرسل رسالة', 'channel', d.id, text.slice(0, 100));
  NX.save();
  NX.go('chat', { channel: d.id });
};

/* ============================ المشكلات والمخاطر ============================ */
NX.register('problems', {
  title: 'المشكلات والمخاطر',
  render: function () {
    const list = NX.state.problems.slice().sort(function (a, b) { return (b.ts || '').localeCompare(a.ts || ''); });
    let html = '<div class="page-head"><div><h1>المشكلات والمخاطر</h1>' +
      '<div class="sub">كل مشكلة: الوصف، الموظف، التاريخ، السبب، الخطورة، الإجراءات، الحل المقترح، الحالة</div></div>' +
      '<div class="spacer"></div><button class="btn primary" data-act="logProblem">+ تسجيل مشكلة</button></div>';
    if (!list.length) {
      html += '<div class="card">' + NX.empty('لا مشكلات مسجّلة.', '!') + '</div>';
      return html;
    }
    html += '<div class="card pad0"><table class="tbl tbl-cards"><thead><tr><th>المعرف</th><th>المشكلة</th><th>الموظف</th><th>الخطورة</th><th>الحالة</th><th>التاريخ</th><th></th></tr></thead><tbody>' +
      list.map(function (p) {
        const e = NX.personById(p.employeeId);
        return '<tr><td class="mono t-id">' + NX.esc(p.id) + '</td><td class="t-title"><strong>' + NX.esc(p.title) + '</strong>' +
          (p.by ? '<div class="xs muted">' + NX.esc(p.by) + '</div>' : '') + '</td>' +
          '<td class="small" data-l="الموظف">' + NX.esc(e ? e.name : '—') + '</td><td data-l="الخطورة">' + NX.severityBadge(p.severity) + '</td>' +
          '<td data-l="الحالة"><span class="badge-i ' + (p.status === 'resolved' ? 'b-completed' : p.status === 'in_progress' ? 'b-in_progress' : 'b-critical') + '">' +
          (p.status === 'resolved' ? 'محلولة' : p.status === 'in_progress' ? 'قيد المعالجة' : 'مفتوحة') + '</span></td>' +
          '<td class="small" data-l="التاريخ">' + NX.fmtDate(p.ts) + '</td>' +
          '<td data-l=""><button class="btn sm" data-act="openProblem" data-id="' + NX.attr(p.id) + '">تفاصيل</button></td></tr>';
      }).join('') + '</tbody></table></div>';
    return html;
  }
});

NX.act.openProblem = function (d) {
  const p = NX.state.problems.filter(function (x) { return x.id === d.id; })[0];
  if (!p) return;
  const e = NX.personById(p.employeeId);
  NX.modal({
    title: p.title,
    body: '<div class="kv"><dt>الموظف</dt><dd>' + NX.esc(e ? e.name : '—') + '</dd>' +
      '<dt>التاريخ</dt><dd>' + NX.fmtDate(p.ts) + '</dd>' +
      '<dt>الخطورة</dt><dd>' + NX.severityBadge(p.severity) + '</dd>' +
      '<dt>السبب</dt><dd>' + NX.esc(p.cause || '—') + '</dd>' +
      '<dt>الإجراءات المتخذة</dt><dd>' + NX.esc(p.actions || '—') + '</dd>' +
      '<dt>الحل المقترح</dt><dd>' + NX.esc(p.solution || '—') + '</dd></div>' +
      '<div class="divider"></div><p class="small">' + NX.nl2br(p.description || '') + '</p>' +
      '<div class="row mt-s">' + (p.status !== 'resolved'
        ? '<button class="btn ok" data-act="resolveProblem" data-id="' + NX.attr(p.id) + '">وضع كمحلولة</button>' : '') + '</div>'
  });
};

NX.act.resolveProblem = function (d) {
  const p = NX.state.problems.filter(function (x) { return x.id === d.id; })[0];
  if (!p) return;
  p.status = 'resolved'; p.resolvedAt = NX.now();
  NX.log('أغلق مشكلة', 'problem', p.id, p.title);
  NX.save(); NX.closeModal(); NX.go('problems'); NX.toast('تم إغلاق المشكلة', 'ok');
};
