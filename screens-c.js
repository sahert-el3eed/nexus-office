/* ============================================================
   NEXUS OFFICE — الشاشات (ج): المشاريع، مكتب المدير، الاجتماعات، XP والترقيات
   ============================================================ */

NX.projectProgress = function (p) {
  const tasks = NX.state.tasks.filter(function (t) { return t.projectId === p.id; });
  const ms = p.milestones || [];
  if (!tasks.length && !ms.length) return 0;
  const taskPart = tasks.length ? tasks.reduce(function (a, t) { return a + (t.status === 'completed' ? 100 : Number(t.progress || 0)); }, 0) / tasks.length : 0;
  const msPart = ms.length ? (ms.filter(function (m) { return m.done; }).length / ms.length) * 100 : 0;
  const w = (tasks.length && ms.length) ? 0.6 : (tasks.length ? 1 : 0);
  return Math.round(taskPart * w + msPart * (1 - w));
};
NX.recalcProject = function (id) {
  const p = NX.projectById(id);
  if (!p) return;
  p.progress = NX.projectProgress(p);
  p.updatedAt = NX.now();
  NX.save();
};

/* ============================ المشاريع ============================ */
NX.register('projects', {
  title: 'المشاريع',
  render: function () {
    let html = '<div class="page-head"><div><h1>إدارة المشاريع</h1>' +
      '<div class="sub">فريق، مراحل، مواعيد، ميزانية، مخاطر، وتقدّم محسوب من المهام الفعلية</div></div>' +
      '<div class="spacer"></div><button class="btn primary" data-act="newProject">+ مشروع جديد</button></div>';

    if (!NX.state.projects.length) {
      html += '<div class="card">' + NX.empty('لا توجد مشاريع بعد. المشروع يجمع مهامًا حقيقية وفريقًا ومراحل.', '▦') + '</div>';
      return html;
    }
    html += '<div class="grid g2">';
    NX.state.projects.forEach(function (p) {
      const pct = NX.projectProgress(p);
      const tasks = NX.state.tasks.filter(function (t) { return t.projectId === p.id; });
      const doneTasks = tasks.filter(function (t) { return t.status === 'completed'; }).length;
      const team = (p.team || []).map(function (id) { return NX.personById(id); }).filter(Boolean);
      html += '<div class="card"><div class="row"><h3 style="font-size:15px;color:var(--navy)">' + NX.esc(p.title) + '</h3>' +
        '<span class="right badge-i ' + (p.status === 'completed' ? 'b-completed' : 'b-in_progress') + '">' +
        (p.status === 'completed' ? 'مكتمل' : p.status === 'archived' ? 'مؤرشف' : 'نشط') + '</span></div>' +
        '<div class="small muted" style="margin:4px 0 8px">' + NX.esc(p.objective || '') + '</div>' +
        '<div class="row xs muted"><span>' + doneTasks + '/' + tasks.length + ' مهمة</span><span>·</span>' +
        '<span>' + NX.fmtDate(p.deadline) + '</span>' + (p.budget ? '<span>·</span><span>ميزانية ' + NX.esc(p.budget) + '</span>' : '') + '</div>' +
        '<div class="mt-s">' + NX.progressBar(pct, pct === 100 ? 'green' : '') + '<div class="xs muted mt-s">' + pct + '% تقدّم</div></div>' +
        '<div class="row mt-s">' + team.slice(0, 6).map(function (m) { return NX.avatar(m, 'sm'); }).join('') +
        '<span class="right"><button class="btn sm" data-act="openProject" data-id="' + NX.attr(p.id) + '">تفاصيل</button></span></div></div>';
    });
    html += '</div>';
    return html;
  }
});

NX.openProjectModal = function (id) {
  const p = NX.projectById(id);
  if (!p) return;
  const tasks = NX.state.tasks.filter(function (t) { return t.projectId === p.id; });
  const pct = NX.projectProgress(p);
  const team = (p.team || []).map(function (x) { return NX.personById(x); }).filter(Boolean);

  let body = '<div class="grid g-2-1"><div>' +
    '<p class="small">' + NX.nl2br(p.description || 'بدون وصف') + '</p>' +
    '<div class="kv mt-s"><dt>الهدف</dt><dd>' + NX.esc(p.objective || '—') + '</dd>' +
    '<dt>الموعد النهائي</dt><dd>' + NX.fmtDate(p.deadline) + '</dd>' +
    '<dt>الميزانية</dt><dd>' + NX.esc(p.budget || '—') + '</dd>' +
    '<dt>الموارد</dt><dd>' + NX.esc(p.resources || '—') + '</dd>' +
    '<dt>التقدّم</dt><dd>' + pct + '%</dd></div>' +
    '<div class="mt-s">' + NX.progressBar(pct) + '</div></div>' +
    '<div><div class="small muted">الفريق</div>' + (team.length ? team.map(function (m) {
      return '<div class="mini-emp">' + NX.avatar(m, 'sm') + '<div><div class="small" style="font-weight:700">' + NX.esc(m.name) + '</div>' +
        '<div class="xs muted">' + NX.esc(m.position) + '</div></div></div>';
    }).join('') : '<div class="small muted">لا فريق بعد</div>') + '</div></div>';

  body += '<div class="divider"></div><div class="card-h"><h3>المراحل</h3><div class="spacer"></div>' +
    '<button class="btn sm" data-act="addMilestone" data-id="' + NX.attr(id) + '">+ مرحلة</button></div>';
  body += ((p.milestones || []).length ? '<table class="tbl ms-tbl"><thead><tr><th></th><th>المرحلة</th><th>الاستحقاق</th></tr></thead><tbody>' +
    p.milestones.map(function (m, i) {
      return '<tr><td><input type="checkbox" data-act="toggleMilestone" data-id="' + NX.attr(id) + '" data-i="' + i + '"' + (m.done ? ' checked' : '') + '></td>' +
        '<td>' + NX.esc(m.title) + '</td><td class="small">' + NX.fmtDate(m.due) + '</td></tr>';
    }).join('') + '</tbody></table>' : '<div class="small muted">لا مراحل مسجّلة.</div>');

  /* الاعتماديات: مشروع لا يبدأ قبل انتهاء غيره. تُعرض من السجلات، ولا تُخفى */
  const deps = (p.dependsOn || []).map(function (idp) { return NX.projectById(idp); }).filter(Boolean);
  const blockedBy = deps.filter(function (d) { return d.status !== 'completed'; });
  body += '<div class="divider"></div><div class="card-h"><h3>الاعتماديات</h3><div class="spacer"></div>' +
    '<button class="btn sm" data-act="addDep" data-id="' + NX.attr(id) + '">+ اعتمادية</button></div>';
  body += (deps.length ? '<table class="tbl"><thead><tr><th>المشروع</th><th>الحالة</th><th></th></tr></thead><tbody>' +
    deps.map(function (d) {
      return '<tr><td class="small">' + NX.esc(d.title) + '</td>' +
        '<td><span class="badge-i ' + (d.status === 'completed' ? 'b-completed' : 'b-under_review') + '">' +
        (d.status === 'completed' ? 'مكتمل' : 'غير مكتمل') + '</span></td>' +
        '<td><button class="btn sm" data-act="delDep" data-id="' + NX.attr(id) + '" data-p="' + NX.attr(d.id) + '">إزالة</button></td></tr>';
    }).join('') + '</tbody></table>' : '<div class="small muted">لا اعتماديات مسجّلة.</div>');
  if (blockedBy.length) {
    body += '<div class="note warn mt-s">هذا المشروع يعتمد على ' + blockedBy.length + ' مشروع غير مكتمل: ' +
      NX.esc(blockedBy.map(function (d) { return d.title; }).join('، ')) + '. التقدّم المعروض من مهام هذا المشروع وحدها، ولا يُحسب عمل غيره.</div>';
  }

  body += '<div class="divider"></div><div class="card-h"><h3>المخاطر</h3><div class="spacer"></div>' +
    '<button class="btn sm" data-act="addRisk" data-id="' + NX.attr(id) + '">+ خطر</button></div>';
  body += ((p.risks || []).length ? p.risks.map(function (r) {
    return '<div class="stat-line"><span>' + NX.esc(r.text) + ' ' + NX.severityBadge(r.severity) + '</span>' +
      '<span class="xs muted">' + NX.esc(r.mitigation || '') + '</span></div>';
  }).join('') : '<div class="small muted">لا مخاطر مسجّلة.</div>');

  body += '<div class="divider"></div><div class="card-h"><h3>مهام المشروع (' + tasks.length + ')</h3><div class="spacer"></div>' +
    '<button class="btn sm" data-act="newTask" data-project="' + NX.attr(id) + '">+ مهمة</button></div>';
  body += (tasks.length ? '<table class="tbl"><thead><tr><th>المعرف</th><th>المهمة</th><th>الموظف</th><th>الحالة</th></tr></thead><tbody>' +
    tasks.map(function (t) {
      const e = NX.personById(t.assigneeId);
      return '<tr class="clickable" data-act="openTask" data-id="' + NX.attr(t.id) + '"><td class="mono">' + NX.esc(t.id) + '</td>' +
        '<td>' + NX.esc(t.title) + '</td><td class="small">' + NX.esc(e ? e.name : '—') + '</td><td>' + NX.statusBadge(t.status) + '</td></tr>';
    }).join('') + '</tbody></table>' : '<div class="small muted">لا مهام مرتبطة.</div>');

  body += '<div class="divider"></div><div class="row"><button class="btn" data-act="editProject" data-id="' + NX.attr(id) + '">تعديل المشروع</button>' +
    (p.status !== 'completed' ? '<button class="btn ok" data-act="completeProject" data-id="' + NX.attr(id) + '">إغلاق المشروع كمكتمل</button>' : '') +
    '<button class="btn" data-act="goProjectChat" data-id="' + NX.attr(id) + '">قناة المشروع</button></div>';

  NX.modal({ title: 'مشروع ' + p.id + ' — ' + p.title, body: body, wide: true, replace: true });
};

NX.act.openProject = function (d) { NX.openProjectModal(d.id); };

NX.act.toggleMilestone = function (d, el) {
  const p = NX.projectById(d.id); if (!p) return;
  const i = Number(d.i);
  p.milestones[i].done = el.checked;
  NX.log(el.checked ? 'أنجز مرحلة' : 'أعاد فتح مرحلة', 'project', p.id, p.milestones[i].title);
  NX.recalcProject(p.id); NX.closeModal(); NX.openProjectModal(p.id);
};

NX.act.addMilestone = function (d) {
  const p = NX.projectById(d.id); if (!p) return;
  NX.modal({
    title: 'إضافة مرحلة',
    body: '<div class="field"><label>اسم المرحلة</label><input id="msT"></div><div class="field"><label>تاريخ الاستحقاق</label><input type="date" id="msD"></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="msS" type="button">إضافة</button>',
    onMount: function (w) {
      w.querySelector('#msS').addEventListener('click', function () {
        const t = w.querySelector('#msT').value.trim();
        if (!t) { NX.toast('اسم المرحلة مطلوب', 'err'); return; }
        p.milestones = p.milestones || [];
        p.milestones.push({ title: t, due: w.querySelector('#msD').value, done: false });
        NX.log('أضاف مرحلة', 'project', p.id, t);
        NX.recalcProject(p.id); NX.closeModal(); NX.openProjectModal(p.id);
      });
    }
  });
};

NX.act.addRisk = function (d) {
  const p = NX.projectById(d.id); if (!p) return;
  NX.modal({
    title: 'إضافة خطر',
    body: '<div class="field"><label>وصف الخطر</label><input id="rkT"></div>' +
      '<div class="field"><label>الخطورة</label><select id="rkS">' + NX.optionList(NX.SEVERITIES, 'medium') + '</select></div>' +
      '<div class="field"><label>إجراء التخفيف</label><input id="rkM"></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="rkS2" type="button">إضافة</button>',
    onMount: function (w) {
      w.querySelector('#rkS2').addEventListener('click', function () {
        const t = w.querySelector('#rkT').value.trim();
        if (!t) { NX.toast('وصف الخطر مطلوب', 'err'); return; }
        p.risks = p.risks || [];
        p.risks.push({ text: t, severity: w.querySelector('#rkS').value, mitigation: w.querySelector('#rkM').value.trim() });
        NX.log('أضاف خطرًا لمشروع', 'project', p.id, t);
        NX.save(); NX.closeModal(); NX.openProjectModal(p.id);
      });
    }
  });
};

NX.act.completeProject = function (d) {
  const p = NX.projectById(d.id); if (!p) return;
  NX.confirm('إغلاق المشروع', 'سيُسجَّل المشروع كمكتمل. المهام غير المكتملة تبقى كما هي.', function () {
    p.status = 'completed'; p.progress = 100; p.completedAt = NX.now();
    NX.log('أغلق مشروعًا', 'project', p.id, p.title);
    NX.notify('project', 'مشروع مكتمل', p.title, { screen: 'projects' });
    NX.save(); NX.closeModal(); NX.go('projects');
  }, 'إغلاق المشروع', false);
};

NX.act.goProjectChat = function (d) {
  const p = NX.projectById(d.id); if (!p) return;
  NX.closeModal();
  const ch = NX.ensureProjectChannel(p);
  NX.go('chat', { channel: ch.id });
};

NX.ensureProjectChannel = function (p) {
  let ch = NX.state.channels.filter(function (c) { return c.projectId === p.id; })[0];
  if (!ch) {
    ch = { id: NX.uid('chn'), type: 'project', name: 'مشروع: ' + p.title, members: ['OWNER', NX.state.director.id].concat(p.team || []), projectId: p.id, createdAt: NX.now() };
    NX.state.channels.push(ch);
    NX.save();
  }
  return ch;
};

/* ============================ مكتب المدير ============================ */
NX.register('director', {
  title: 'مكتب المدير',
  render: function () {
    const d = NX.state.director;
    const xp = NX.empXp(d.id);
    const l = NX.levelInfo(xp);
    const reviewQueue = NX.state.tasks.filter(function (t) { return t.status === 'under_review'; });
    const overdue = NX.state.tasks.filter(NX.isOverdue);
    const meetings = NX.state.meetings.slice().sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });
    const pendingPromos = NX.state.promotions.filter(function (p) { return p.status === 'pending'; });

    let html = '<div class="page-head"><div class="row" style="gap:14px">' + NX.avatar(d, 'lg') +
      '<div><h1>' + NX.esc(d.name) + '</h1><div class="sub">' + NX.esc(d.position) + ' · المستوى ' + l.level + ' · ' + xp + ' XP</div></div></div>' +
      '<div class="spacer"></div>' +
      '<button class="btn" data-act="msgPerson" data-id="' + NX.attr(d.id) + '">محادثة المالك مع المدير</button>' +
      '<button class="btn primary" data-act="newTask">+ مهمة</button></div>';

    html += '<div class="grid g4">' +
      NX.kpi('بانتظار مراجعتك', reviewQueue.length, 'مهام تحت المراجعة', reviewQueue.length ? 'warn' : '') +
      NX.kpi('مهام متأخرة', overdue.length, 'تحتاج قرارًا', overdue.length ? 'bad' : '') +
      NX.kpi('ترقيات معلّقة', pendingPromos.length, 'بانتظار موافقة المالك') +
      NX.kpi('اجتماعات مسجّلة', meetings.length, '') + '</div>';

    html += '<div class="grid g-2-1 mt"><div class="card">' +
      '<div class="card-h"><h3>قائمة المراجعة</h3><div class="spacer"></div><span class="xs muted">اعتماد أو رفض بسبب</span></div>' +
      (reviewQueue.length ? '<table class="tbl"><thead><tr><th>المهمة</th><th>الموظف</th><th>الأدلة</th><th></th></tr></thead><tbody>' +
        reviewQueue.map(function (t) {
          const e = NX.personById(t.assigneeId);
          return '<tr><td><strong>' + NX.esc(t.title) + '</strong><div class="xs muted mono">' + NX.esc(t.id) + '</div></td>' +
            '<td class="small">' + NX.esc(e ? e.name : '—') + '</td>' +
            '<td class="small">' + t.evidence.length + ' دليل</td>' +
            '<td><button class="btn sm" data-act="openTask" data-id="' + NX.attr(t.id) + '">مراجعة</button></td></tr>';
        }).join('') + '</tbody></table>' : NX.empty('لا مهام تحت المراجعة')) +
      '</div><div class="card"><div class="card-h"><h3>أدوات المدير</h3></div><div class="grid" style="gap:8px">' +
      '<button class="btn" data-act="newTask">إنشاء مهمة وإسنادها</button>' +
      '<button class="btn" data-act="awardXp">منح خبرة XP بدليل</button>' +
      '<button class="btn" data-act="recommendPromo">توصية بترقية</button>' +
      '<button class="btn" data-act="newMeeting">جدولة اجتماع</button>' +
      '<button class="btn" data-act="logProblem">تسجيل مشكلة</button>' +
      '<button class="btn" data-act="newKnowledge">إضافة إلى ذكاء الشركة</button>' +
      '<button class="btn" data-act="genReport">إصدار تقرير تنفيذي</button>' +
      '<button class="btn" data-act="newIdea">تسجيل فكرة وتقييمها</button>' +
      '</div></div></div>';

    html += '<div class="card mt"><div class="card-h"><h3>الاجتماعات</h3><div class="spacer"></div>' +
      '<button class="btn sm" data-act="newMeeting">+ اجتماع</button></div>' +
      (meetings.length ? meetings.map(function (m) {
        return '<div class="kb-item mb" style="margin-bottom:8px"><div class="row"><strong class="small">' + NX.esc(m.title) + '</strong>' +
          '<span class="right xs muted">' + NX.fmtDate(m.date) + '</span></div>' +
          '<div class="xs muted">المشاركون: ' + NX.esc((m.participants || []).map(function (id) { return (NX.personById(id) || {}).name || id; }).join('، ')) + '</div>' +
          (m.agenda ? '<div class="small mt-s"><strong>الأجندة:</strong> ' + NX.esc(m.agenda) + '</div>' : '') +
          (m.notes ? '<div class="small"><strong>الملاحظات:</strong> ' + NX.esc(m.notes) + '</div>' : '') +
          (m.decisions ? '<div class="small"><strong>القرارات:</strong> ' + NX.esc(m.decisions) + '</div>' : '') +
          (m.followUps ? '<div class="small"><strong>مهام متابعة:</strong> ' + NX.esc(m.followUps) + '</div>' : '') +
          '<div class="row mt-s"><button class="btn sm" data-act="editMeeting" data-id="' + NX.attr(m.id) + '">تحديث الملاحظات</button></div></div>';
      }).join('') : NX.empty('لا اجتماعات مسجّلة')) + '</div>';

    html += '<div class="card mt"><div class="card-h"><h3>توجيهات المدير الإداري</h3></div>' +
      '<div class="note small">' + NX.nl2br(d.instructions) + '</div></div>';

    return html;
  }
});

/* ============================ XP والترقيات ============================ */
NX.register('xp', {
  title: 'الخبرة والترقيات',
  render: function () {
    const lv = NX.state.settings.levels;
    const promos = NX.state.promotions.slice().sort(function (a, b) { return (b.ts || '').localeCompare(a.ts || ''); });

    let html = '<div class="page-head"><div><h1>نظام الخبرة والترقيات</h1>' +
      '<div class="sub">الخبرة تُمنح فقط على إنجاز موثّق. الترقية تحتاج توصية المدير وموافقة المالك — لا ترقية تلقائية.</div></div>' +
      '<div class="spacer"></div><button class="btn" data-act="awardXp">منح XP بدليل</button>' +
      '<button class="btn primary" data-act="recommendPromo">توصية بترقية</button></div>';

    html += '<div class="card mb"><div class="card-h"><h3>عتبات المستويات</h3><div class="spacer"></div>' +
      '<button class="btn sm" data-act="go" data-screen="settings">تعديل العتبات</button></div>' +
      '<div class="grid g4">' + lv.map(function (l) {
        const n = NX.state.employees.filter(function (e) { return NX.levelInfo(NX.empXp(e.id)).level === l.level; }).length;
        return '<div class="kpi" style="padding:11px 13px"><div class="k-label">L' + l.level + ' · ' + NX.esc(l.name) + '</div>' +
          '<div class="k-val" style="font-size:18px">' + l.minXp + '<span class="xs muted"> XP</span></div>' +
          '<div class="k-sub">' + n + ' موظف</div></div>';
      }).join('') + '</div></div>';

    html += '<div class="card pad0 mb"><div class="card-h" style="padding:14px 16px 0"><h3>أرصدة الموظفين</h3></div>' +
      '<table class="tbl"><thead><tr><th>الموظف</th><th>المستوى</th><th>XP</th><th>للمستوى التالي</th><th>تقدّم</th><th></th></tr></thead><tbody>' +
      NX.state.employees.map(function (e) {
        const xp = NX.empXp(e.id); const l = NX.levelInfo(xp);
        return '<tr><td>' + NX.personCell(e) + '</td><td><span class="level-chip">L' + l.level + ' ' + NX.esc(l.name) + '</span></td>' +
          '<td class="num"><strong>' + xp + '</strong></td><td class="num">' + (l.next ? l.xpToNext : '—') + '</td>' +
          '<td style="min-width:120px">' + NX.progressBar(l.pct) + '</td>' +
          '<td><button class="btn sm" data-act="awardXp" data-id="' + NX.attr(e.id) + '">منح XP</button></td></tr>';
      }).join('') + '</tbody></table></div>';

    html += '<div class="card"><div class="card-h"><h3>طلبات الترقية</h3></div>' +
      (promos.length ? '<table class="tbl"><thead><tr><th>الموظف</th><th>من → إلى</th><th>XP</th><th>التوصية</th><th>الحالة</th><th></th></tr></thead><tbody>' +
        promos.map(function (p) {
          const e = NX.personById(p.employeeId);
          return '<tr><td>' + NX.esc(e ? e.name : '—') + '</td><td class="small">L' + p.fromLevel + ' → L' + p.toLevel + '</td>' +
            '<td class="num">' + p.xp + '</td><td class="small">' + NX.esc(p.reasons || '') + '</td>' +
            '<td><span class="badge-i ' + (p.status === 'approved' ? 'b-completed' : p.status === 'rejected' ? 'b-critical' : 'b-under_review') + '">' +
            (p.status === 'approved' ? 'معتمدة' : p.status === 'rejected' ? 'مرفوضة' : 'بانتظار المالك') + '</span></td>' +
            '<td>' + (p.status === 'pending' ? '<button class="btn sm" data-act="decidePromo" data-id="' + NX.attr(p.id) + '">قرار</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table>' : NX.empty('لا توصيات ترقية بعد')) + '</div>';

    html += '<div class="card mt"><div class="card-h"><h3>آخر معاملات الخبرة</h3></div>' +
      (NX.state.xpTx.length ? '<table class="tbl"><thead><tr><th>التاريخ</th><th>الموظف</th><th>السبب</th><th>الدليل</th><th>النقاط</th><th>مُنحت بواسطة</th></tr></thead><tbody>' +
        NX.state.xpTx.slice().reverse().slice(0, 25).map(function (t) {
          const e = NX.personById(t.employeeId);
          return '<tr><td class="small">' + NX.fmtDate(t.ts) + '</td><td class="small">' + NX.esc(e ? e.name : '—') + '</td>' +
            '<td class="small">' + NX.esc(t.reason) + '</td><td class="small mono">' + NX.esc(t.evidenceRef || 'بدون دليل') + '</td>' +
            '<td class="num"><strong>+' + t.amount + '</strong></td><td class="small">' + NX.esc(t.awardedBy) + '</td></tr>';
        }).join('') + '</tbody></table>' : NX.empty('لا معاملات خبرة بعد')) + '</div>';

    return html;
  }
});

NX.act.addDep = function (d) {
  const p = NX.projectById(d.id); if (!p) return;
  const others = NX.state.projects.filter(function (x) { return x.id !== p.id && (p.dependsOn || []).indexOf(x.id) < 0; });
  if (!others.length) { NX.toast('لا مشاريع أخرى متاحة كاعتمادية', 'warn'); return; }
  NX.modal({
    title: 'إضافة اعتمادية',
    body: '<div class="field"><label>يعتمد هذا المشروع على</label><select id="depSel">' +
      others.map(function (x) { return '<option value="' + NX.attr(x.id) + '">' + NX.esc(x.title) + '</option>'; }).join('') + '</select></div>' +
      '<div class="note small mt-s">الاعتمادية تظهر كتحذير حتى يكتمل المشروع الآخر. لا تُقفل شيئًا تلقائيًا ولا تغيّر حالة أي مهمة.</div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="depSave" type="button">إضافة</button>',
    onMount: function (w) {
      w.querySelector('#depSave').addEventListener('click', function () {
        const v = w.querySelector('#depSel').value;
        p.dependsOn = p.dependsOn || [];
        if (p.dependsOn.indexOf(v) < 0) p.dependsOn.push(v);
        NX.log('أضاف اعتمادية', 'project', p.id, v);
        NX.save(); NX.closeModal(); NX.openProjectModal(p.id);
      });
    }
  });
};

NX.act.delDep = function (d) {
  const p = NX.projectById(d.id); if (!p) return;
  p.dependsOn = (p.dependsOn || []).filter(function (x) { return x !== d.p; });
  NX.log('أزال اعتمادية', 'project', p.id, d.p);
  NX.save(); NX.closeModal(); NX.openProjectModal(p.id);
};
