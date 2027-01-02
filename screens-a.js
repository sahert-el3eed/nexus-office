/* ============================================================
   NEXUS OFFICE — الشاشات (أ): لوحة التحكم، الموظفون، المهام
   ============================================================ */

/* ============================ لوحة التحكم ============================ */
NX.register('dashboard', {
  title: 'لوحة التحكم التنفيذية',
  render: function () {
    const c = NX.counts();
    const t = NX.state.tasks;
    const openConflicts = (NX.store && NX.store.unresolved) ? NX.store.unresolved().length : 0;
    const lastReport = NX.state.reports[0];
    const levels = NX.state.settings.levels;

    const statusItems = NX.TASK_STATUSES.map(function (s) {
      const n = t.filter(function (x) { return x.status === s.key; }).length;
      const colors = { pending: '#94a3b8', assigned: '#3b82f6', in_progress: '#2f6fed', under_review: '#e0a53c', blocked: '#e06055', completed: '#18a077', rejected: '#c03cc9' };
      return { label: s.label, value: n, color: colors[s.key] };
    });

    const perf = NX.state.employees.map(function (e) {
      const done = t.filter(function (x) { return x.assigneeId === e.id && x.status === 'completed'; }).length;
      return { label: e.name.split(' ')[0], value: done, color: '#2f6fed' };
    }).sort(function (a, b) { return b.value - a.value; }).slice(0, 8);

    const xpItems = NX.state.employees.map(function (e) {
      return { label: e.name.split(' ')[0], value: NX.empXp(e.id), color: '#5b3fbf' };
    }).sort(function (a, b) { return b.value - a.value; }).slice(0, 8);

    const months = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = NX.monthKey(d);
      const n = t.filter(function (x) { return x.completedAt && NX.monthKey(x.completedAt) === key; }).length;
      months.push({ label: new Intl.DateTimeFormat(NX.LOC, { month: 'short' }).format(d), value: n });
    }

    const levelDist = levels.map(function (l) {
      const n = NX.state.employees.filter(function (e) { return NX.levelInfo(NX.empXp(e.id)).level === l.level; }).length;
      return { label: 'L' + l.level + ' ' + l.name, value: n, color: '#2f6fed' };
    });

    let html = '<div class="page-head"><div><h1>لوحة التحكم التنفيذية</h1>' +
      '<div class="sub">صورة لحظية من السجلات الفعلية — ' + NX.esc(NX.fmtDateTime(NX.now())) + ' · ' + NX.esc(NX.state.settings.companyName) + '</div></div>' +
      '<div class="spacer"></div>' +
      '<button class="btn" data-act="go" data-screen="reports">التقارير</button>' +
      '<button class="btn primary" data-act="newTask">+ مهمة جديدة</button></div>';

    /* لوحة المدير الآلي: ملخصه وترشيحاته — وليست اعتمادًا */
    const dirSum = NX.state.director && NX.state.director.lastSummary;
    const noms = (NX.state.approvals || []).filter(function (a) { return a.type === 'nomination' && a.status === 'pending'; });
    if (dirSum || noms.length) {
      html += '<div class="dir-panel"><div class="dir-head"><b>السيد حازم — المدير الآلي</b>' +
        (dirSum && dirSum.atText ? '<span class="xs muted">' + NX.esc(dirSum.atText) + '</span>' : '') + '</div>';
      if (dirSum) {
        if (dirSum.text) html += '<p class="dir-text">' + NX.esc(dirSum.text) + '</p>';
        html += '<div class="dir-nums">' +
          '<span><i>أُنجز</i><b>' + (dirSum.done || 0) + '</b></span>' +
          '<span><i>مفتوح</i><b>' + (dirSum.open || 0) + '</b></span>' +
          '<span><i>متأخر</i><b>' + (dirSum.overdue || 0) + '</b></span></div>';
        html += '<div class="dir-note">ملخص من نموذج، وليس اعتمادًا. القرار لك.</div>';
      }
      noms.forEach(function (n) {
        html += '<div class="nom-card"><div class="nom-t"><strong>ترشيح: ' + NX.esc(n.employeeName || '') + '</strong>' +
          '<span class="rep-chip">بانتظار قرارك</span></div>' +
          '<div class="small">' + NX.esc(n.reason || '') + '</div>' +
          (n.evidence ? '<div class="xs muted">إنجاز ' + (n.evidence.done || 0) + ' · مخرجات ' + (n.evidence.deliverables || 0) + '</div>' : '') +
          '<div class="row mt-s"><button class="btn ok sm" data-act="decideNomination" data-id="' + NX.attr(n.id) + '" data-d="approved">أوافق على الترشيح</button>' +
          '<button class="btn sm" data-act="decideNomination" data-id="' + NX.attr(n.id) + '" data-d="rejected">أرفض</button></div>' +
          '<div class="xs muted mt-s">لا يغيّر شيئًا تلقائيًا: لا خبرة ولا مستوى ولا دور.</div></div>';
      });
      html += '</div>';
    }
    /* ===== عمل اليوم: يُقرأ كما هو من مستند العمل الذي يكتبه تشغيل الموظفين ===== */
    const w = NX.store && NX.store.aiToday;
    const KIND_AR = { comment: 'تعليق المدير', summary: 'ملخص المدير', problem: 'مشكلة رصدها المدير', nomination: 'ترشيح' };
    const ROLE_AR = { ideas: 'أفكار', review: 'مراجعة' };
    if (w && w.date) {
      html += '<div class="card mt"><div class="card-h"><h3>عمل اليوم</h3><div class="spacer"></div>' +
        '<span class="xs muted">' + NX.esc(NX.fmtDate(w.date)) + (w.runId ? ' · تشغيل ' + NX.esc(w.runId) : '') + '</span></div>';
      const dir = w.director;
      if (dir && dir.kind) {
        const body = (dir.comment && dir.comment.text) ? dir.comment.text
          : (dir.summary && dir.summary.text) ? dir.summary.text
          : dir.problem ? String(dir.problem.title || '') + (dir.problem.reason ? ' — ' + dir.problem.reason : '')
          : dir.nomination ? String(dir.nomination.employeeName || '') + (dir.nomination.reason ? ' — ' + dir.nomination.reason : '')
          : '';
        html += '<div class="dir-panel"><div class="dir-head"><b>السيد حازم — ' + NX.esc(KIND_AR[dir.kind] || dir.kind) + '</b>' +
          (dir.atText ? '<span class="xs muted">' + NX.esc(dir.atText) + '</span>' : '') + '</div>' +
          (body ? '<p class="dir-text">' + NX.nl2br(NX.esc(body)) + '</p>' : '') +
          '<div class="xs muted">نموذج ' + NX.esc(dir.model || '—') + ' · ليس اعتمادًا، القرار لك' +
          (dir.comment && dir.comment.taskId ? ' · على المهمة ' + NX.esc(dir.comment.taskId) : '') + '</div></div>';
      }
      (w.entries || []).forEach(function (en) {
        const text = String(en.text || '');
        html += '<details class="dlv"><summary><span class="badge-i b-completed">' + NX.esc(ROLE_AR[en.role] || en.role || 'مخرج') + '</span> ' +
          '<strong>' + NX.esc(en.employeeName || '') + '</strong>' +
          '<span class="xs muted"> · ' + NX.esc(en.topic || '') + ' · ' + NX.esc(en.model || '—') + ' · ' + text.length + ' حرفًا</span></summary>' +
          '<div class="dlv-body">' + NX.nl2br(NX.esc(text)) + '</div>' +
          '<div class="xs muted">' + NX.esc(en.atText || '') + (en.employeeId ? ' · ' + NX.esc(en.employeeId) : '') + '</div></details>';
      });
      (w.inactiveEmployees || []).forEach(function (ie) {
        html += '<div class="list-row"><div class="lr-main"><div class="lr-title">' + NX.esc(ie.name || ie.id) + '</div>' +
          '<div class="lr-sub">' + NX.esc(ie.reason || '') + '</div></div>' +
          '<span class="badge-i b-critical">لا مخرج آلي</span></div>';
      });
      const asg = w.assignment;
      if (asg && asg.skip) {
        html += '<div class="note small mt-s">الإسناد: ' + NX.esc(asg.skip) + (asg.atText ? ' (' + NX.esc(asg.atText) + ')' : '') + '</div>';
      } else if (asg && asg.taskId) {
        html += '<div class="note small mt-s">الإسناد: المهمة ' + NX.esc(asg.taskId) + ' إلى ' + NX.esc(asg.employeeId || '') +
          (asg.atText ? ' · ' + NX.esc(asg.atText) : '') + '</div>';
      }
      if (w.privacy && w.privacy.note) html += '<div class="xs muted mt-s">' + NX.esc(w.privacy.note) + '</div>';
      html += '</div>';
    } else {
      html += '<div class="card mt"><div class="card-h"><h3>عمل اليوم</h3></div>' +
        NX.empty('لا مستند عمل لهذا اليوم بعد — يكتبه تشغيل الموظفين 09:00 القاهرة، ويظهر هنا كما هو.', '◇') + '</div>';
    }

    /* حالة التقرير: ثلاثة أوقات منفصلة، والجدولة ليست وقت الإرسال */
    const rep = NX.store.dailyReport || { status: 'idle' };
    if (rep.status && rep.status !== 'idle') {
      const chip = rep.status === 'failed'
        ? '<span class="rep-chip bad">تعذّرت القراءة</span>'
        : rep.status === 'missing'
          ? '<span class="rep-chip warn">لم يُنشأ بعد</span>'
          : rep.delayed
            ? '<span class="rep-chip warn">متأخر ' + rep.delayMin + ' دقيقة</span>'
            : (rep.status === 'delivered' ? '<span class="rep-chip ok">أُرسل</span>' : '<span class="rep-chip">قيد التنفيذ</span>');
      html += '<div class="rep-card"><div class="rep-head"><strong>التقرير اليومي</strong>' + chip + '</div>' +
        '<div class="rep-times">' +
        '<span><i>مجدول</i><b>' + NX.esc(rep.scheduled || '12:00') + '</b></span>' +
        '<span><i>بدأ التنفيذ</i><b>' + NX.esc(rep.started || '—') + '</b></span>' +
        '<span><i>أُرسل</i><b>' + NX.esc(rep.delivered || '—') + '</b></span>' +
        '</div>' +
        '<div class="rep-note">الجدولة ليست وعدًا بالوقت: GitHub يتأخر عادة 30–40 دقيقة. لا يُعرض وقت الإرسال إلا بعد وصوله فعلًا.</div>' +
        '</div>';
    }
    html += '<div class="grid g4">' +
      NX.kpi('الموظفون', c.employees, 'من دليل الشركة الرسمي') +
      NX.kpi('مهام نشطة', c.activeTasks, 'مُسندة · قيد التنفيذ · مراجعة · متعطلة', 'accent') +
      NX.kpi('مهام مكتملة', c.completedTasks, 'بعد اعتماد المدير', 'good') +
      NX.kpi('مهام بالانتظار', c.pendingTasks, 'لم تبدأ بعد') +
      NX.kpi('مهام متأخرة', c.overdueTasks, 'تجاوزت الموعد النهائي', c.overdueTasks ? 'bad' : '') +
      NX.kpi('مشاريع نشطة', c.activeProjects, 'غير مكتملة أو مؤرشفة') +
      NX.kpi('مشكلات مفتوحة', c.openProblems, 'لم تُحل بعد', c.openProblems ? 'warn' : '') +
      NX.kpi('موافقات معلّقة', c.pendingApprovals, 'بانتظار قرار المالك', c.pendingApprovals ? 'warn' : '') +
      NX.kpi('تعارضات غير محلولة', openConflicts, 'تعديلات متزامنة من أكثر من جهاز', openConflicts ? 'bad' : '') +
      '</div>';

    /* مركز إجراءات الرئيس: كل بند هنا من سجل فعلي، وكل زر ينقل إلى مصدره */
    const acts = [];
    (NX.state.approvals || []).filter(function (a) { return a.status === 'pending'; }).forEach(function (a) {
      acts.push({ k: 'اعتماد', t: (a.title || a.employeeName || a.id), s: 'approvals', c: 'warn', at: a.ts });
    });
    (NX.state.problems || []).filter(function (x) { return x.status !== 'closed'; }).forEach(function (x) {
      acts.push({ k: 'مشكلة', t: x.title, s: 'problems', c: (x.severity === 'high' || x.severity === 'critical') ? 'bad' : 'warn', at: x.ts });
    });
    if (openConflicts) acts.push({ k: 'تعارض', t: openConflicts + ' تعارضًا غير محلول', s: 'conflicts', c: 'bad', at: '' });
    const unreadMsgs = NX.unreadCount();
    if (unreadMsgs) acts.push({ k: 'رسائل', t: unreadMsgs + ' رسالة غير مقروءة', s: 'inbox', c: '', at: '' });
    acts.sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
    const recentAct = (NX.state.activity || []).slice(0, 6);

    html += '<div class="grid g-1-2 mt">' +
      '<div class="card"><div class="card-h"><h3>مركز إجراءات الرئيس</h3><div class="spacer"></div>' +
      '<span class="xs muted">' + acts.length + ' بندًا</span></div>' +
      (acts.length ? acts.slice(0, 8).map(function (a) {
        return '<button class="act-row" data-act="go" data-screen="' + NX.attr(a.s) + '" type="button">' +
          '<span class="badge-i ' + (a.c === 'bad' ? 'b-critical' : a.c === 'warn' ? 'b-under_review' : 'b-normal') + '">' + NX.esc(a.k) + '</span>' +
          '<span class="act-t">' + NX.esc(a.t) + '</span>' +
          '<span class="act-go">فتح</span></button>';
      }).join('') : NX.empty('لا شيء بانتظارك الآن — لا اعتمادات ولا مشكلات ولا تعارضات')) +
      '<div class="xs muted mt-s">كل بند هنا مأخوذ من سجل حقيقي، والقرار لا يُتخذ من هذه الشاشة.</div></div>' +
      '<div class="card"><div class="card-h"><h3>آخر النشاط</h3><div class="spacer"></div>' +
      '<button class="btn sm" data-act="go" data-screen="activity">السجل الكامل</button></div>' +
      (recentAct.length ? '<div class="tl">' + recentAct.map(function (a) {
        return '<div class="tl-item"><div class="tl-t">' + NX.esc(a.action) + (a.detail ? ' — ' + NX.esc(String(a.detail).slice(0, 80)) : '') + '</div>' +
          '<div class="tl-m">' + NX.esc(a.actorName || '') + ' · ' + NX.fmtDateTime(a.ts) + '</div></div>';
      }).join('') + '</div>' : NX.empty('لا نشاط مسجّل بعد')) + '</div></div>';

    if (openConflicts) {
      html += '<div class="note warn mt">' + NX.esc('لديك ' + openConflicts + ' تعارضًا غير محلول — نسختك محفوظة كاملة ولم يُكتب فوق أي تعديل.') +
        ' <button class="btn sm" data-act="go" data-screen="conflicts">فتح التعارضات</button></div>';
    }

    html += '<div class="grid g-2-1 mt">' +
      '<div class="card"><div class="card-h"><h3>توزيع المهام على الحالات</h3><div class="spacer"></div>' +
      '<span class="xs muted">' + t.length + ' مهمة مسجّلة</span></div>' +
      (t.length ? NX.chartBars(statusItems, { width: 560, height: 200 }) : NX.empty('لا توجد مهام مسجّلة بعد. الشركة تبدأ فارغة وتُملأ بالعمل الحقيقي فقط.', '◌')) +
      '</div>' +
      '<div class="card"><div class="card-h"><h3>آخر تقرير تنفيذي</h3></div>' +
      (lastReport
        ? '<div class="tl-t">' + NX.esc(lastReport.title) + '</div><div class="tl-m">' + NX.fmtDateTime(lastReport.ts) + '</div>' +
          '<div class="divider"></div><p class="small muted">' + NX.esc(lastReport.summary || '') + '</p>' +
          '<button class="btn sm" data-act="openReport" data-id="' + NX.attr(lastReport.id) + '">فتح التقرير</button>'
        : '<div class="note">لم يُنشأ أي تقرير بعد. التقرير يُبنى من سجلات حقيقية، ولن يعرض نشاطًا غير موجود.</div>' +
          '<button class="btn sm mt-s" data-act="genReport">إنشاء تقرير الآن</button>') +
      '</div></div>';

    html += '<div class="grid g2 mt">' +
      '<div class="card"><div class="card-h"><h3>أداء الموظفين — مهام مكتملة</h3></div>' +
        (t.filter(function (x) { return x.status === 'completed'; }).length ? NX.chartBars(perf, { width: 520, height: 190 }) : NX.empty('لا يوجد عمل مكتمل بعد')) + '</div>' +
      '<div class="card"><div class="card-h"><h3>تقدّم الخبرة XP</h3></div>' +
        (NX.state.xpTx.length ? NX.chartBars(xpItems, { width: 520, height: 190 }) : NX.empty('لم تُمنح أي خبرة بعد — الخبرة تُمنح فقط على إنجاز موثّق')) + '</div>' +
      '</div>';

    html += '<div class="grid g-1-2 mt">' +
      '<div class="card"><div class="card-h"><h3>توزيع المستويات</h3></div>' + NX.chartBars(levelDist, { width: 420, height: 190 }) + '</div>' +
      '<div class="card"><div class="card-h"><h3>تقدّم المشاريع</h3><div class="spacer"></div>' +
        '<button class="btn sm" data-act="go" data-screen="projects">كل المشاريع</button></div>' +
        (NX.state.projects.length ? NX.state.projects.slice(0, 6).map(function (p) {
          const pct = NX.projectProgress(p);
          return '<div style="margin-bottom:10px"><div class="row"><strong class="small">' + NX.esc(p.title) + '</strong>' +
            '<span class="right xs muted">' + pct + '%</span></div>' + NX.progressBar(pct) + '</div>';
        }).join('') : NX.empty('لا توجد مشاريع بعد')) + '</div>' +
      '</div>';

    html += '<div class="grid g2 mt">' +
      '<div class="card"><div class="card-h"><h3>الإنتاجية الشهرية — مهام مكتملة</h3></div>' + NX.chartLine(months, { width: 520, height: 180 }) + '</div>' +
      '<div class="card"><div class="card-h"><h3>نظرة على تطوير الموظفين</h3><div class="spacer"></div>' +
        '<button class="btn sm" data-act="go" data-screen="hr">الموارد البشرية</button></div>' +
        NX.state.employees.map(function (e) {
          const l = NX.levelInfo(NX.empXp(e.id));
          return '<div class="mini-emp">' + NX.avatar(e, 'sm') +
            '<div style="flex:1"><div class="row"><strong class="small">' + NX.esc(e.name) + '</strong>' +
            '<span class="right xs muted">L' + l.level + ' · ' + NX.empXp(e.id) + ' XP</span></div>' +
            '<div class="xp-bar" style="margin-top:3px"><i style="width:' + l.pct + '%"></i></div></div></div>';
        }).join('') + '</div>' +
      '</div>';

    return html;
  }
});

NX.kpi = function (label, val, sub, cls) {
  return '<div class="kpi ' + (cls || '') + '"><div class="k-label">' + NX.esc(label) + '</div>' +
    '<div class="k-val">' + NX.esc(String(val)) + '</div><div class="k-sub">' + NX.esc(sub || '') + '</div></div>';
};

/* ============================ الموظفون ============================ */
NX.register('employees', {
  title: 'الموظفون',
  render: function () {
    const emps = NX.state.employees;
    const busy = emps.filter(function (e) { return (NX.state.tasks || []).some(function (t) { return t.assigneeId === e.id && t.status !== 'completed' && t.status !== 'canceled'; }); }).length;
    let html = '<div class="page-head"><div><h1>دليل الموظفين</h1>' +
      '<div class="sub">' + emps.length + ' موظفًا · ' + busy + ' مشغول الآن · كل ملف له خبرته وسجل مهامه ومخرجاته</div></div>' +
      '<div class="spacer"></div><button class="btn primary" data-act="newEmployee">+ موظف</button></div>';

    html += '<div class="emp-grid">' + emps.map(function (e) {
      const xp = NX.empXp(e.id);
      const l = NX.levelInfo(xp);
      const open = (NX.state.tasks || []).filter(function (t) { return t.assigneeId === e.id && t.status !== 'completed' && t.status !== 'canceled'; }).length;
      const done = (NX.state.tasks || []).filter(function (t) { return t.assigneeId === e.id && t.status === 'completed'; }).length;
      const inactive = e.aiActive === false;
      return '<button class="emp-card" data-act="openEmp" data-id="' + NX.attr(e.id) + '" type="button">' +
        '<div class="emp-top">' + NX.avatar(e, 'sm') +
        '<div class="emp-id"><div class="emp-name">' + NX.esc(e.name) + '</div>' +
        '<div class="emp-role">' + NX.esc(e.position) + '</div></div>' +
        '<span class="emp-dot' + (inactive ? ' off' : (open ? ' busy' : '')) + '" title="' + (inactive ? 'غير مُنتج' : (open ? 'مشغول' : 'متاح')) + '"></span></div>' +
        '<div class="emp-meta"><span class="level-chip">L' + l.level + ' · ' + NX.esc(l.name) + '</span>' +
        '<span class="emp-xp">' + xp + ' XP</span></div>' +
        '<div class="xp-bar"><i style="width:' + l.pct + '%"></i></div>' +
        '<div class="emp-foot"><span>' + open + ' مفتوحة</span><span>' + done + ' مكتملة</span>' +
        '<span class="emp-dept">' + NX.esc(e.department) + '</span></div>' +
        (inactive ? '<div class="emp-off">غير مُنتج' + (e.aiInactiveReason ? ' — ' + NX.esc(e.aiInactiveReason) : '') + '</div>' : '') +
        '</button>';
    }).join('') + '</div>';

    html += '<div class="note mt"><strong>الموظفون لا يعملون من داخل التطبيق.</strong> هذا التطبيق هو لوحة الإدارة وسجل الشركة. التنفيذ الفعلي يقوم به المدير الإداري (السيد حازم) خارج التطبيق، ثم يُسجَّل هنا بالدليل. لا يوجد محرك ذكاء اصطناعي داخل الصفحة، ولا تُنسب أي نتيجة لموظف بدون سجل.</div>';
    return html;
  }
});

NX.register('employee', {
  title: 'ملف الموظف',
  render: function (p) {
    const e = NX.empById(p.id) || NX.personById(p.id);
    if (!e) return NX.empty('الموظف غير موجود');
    const isDir = e.id === NX.state.director.id;
    const xp = NX.empXp(e.id);
    const l = NX.levelInfo(xp);
    const tasks = NX.state.tasks.filter(function (t) { return t.assigneeId === e.id; });
    const done = tasks.filter(function (t) { return t.status === 'completed'; });
    const open = tasks.filter(function (t) { return t.status !== 'completed'; });
    const tx = NX.state.xpTx.filter(function (t) { return t.employeeId === e.id; }).slice(0, 12);
    const evals = NX.state.evaluations.filter(function (v) { return v.employeeId === e.id; });
    const plans = NX.state.devPlans.filter(function (v) { return v.employeeId === e.id; });
    const promos = NX.state.promotions.filter(function (v) { return v.employeeId === e.id; });
    const kb = NX.state.knowledge.filter(function (k) { return k.employeeId === e.id; });

    let html = '<div class="page-head"><div class="row" style="gap:14px">' + NX.avatar(e, 'lg') +
      '<div><h1>' + NX.esc(e.name) + '</h1><div class="sub">' + NX.esc(e.position) + ' · ' + NX.esc(e.department) + '</div></div></div>' +
      '<div class="spacer"></div>' +
      '<button class="btn" data-act="go" data-screen="employees">رجوع</button>' +
      (isDir ? '' : '<button class="btn" data-act="msgPerson" data-id="' + NX.attr(e.id) + '">مراسلة (المالك)</button>' +
        '<button class="btn" data-act="msgAsDirector" data-id="' + NX.attr(e.id) + '">محادثة المدير ↔ الموظف</button>' +
        '<button class="btn" data-act="editEmployee" data-id="' + NX.attr(e.id) + '">تعديل البيانات</button>') +
      '<button class="btn primary" data-act="assignTo" data-id="' + NX.attr(e.id) + '">إسناد مهمة</button></div>';

    html += '<div class="grid g4">' +
      NX.kpi('المستوى', 'L' + l.level + ' · ' + l.name, 'محسوب من XP الموثّق', 'accent') +
      NX.kpi('إجمالي XP', xp, 'من إنجازات موثّقة') +
      NX.kpi('XP للمستوى التالي', l.next ? l.xpToNext : '—', l.next ? ('إلى L' + l.next.level + ' · ' + l.next.name) : 'أعلى مستوى') +
      NX.kpi('مهام مكتملة', done.length, 'من ' + tasks.length + ' مهمة') +
      '</div>';

    html += '<div class="grid g-2-1 mt"><div class="card"><div class="card-h"><h3>تقدّم المستوى</h3></div>' +
      '<div class="row"><span class="level-chip">L' + l.level + ' ' + NX.esc(l.name) + '</span>' +
      '<span class="right small muted">' + xp + (l.next ? ' من ' + l.next.minXp : '') + ' XP</span></div>' +
      '<div class="xp-bar mt-s"><i style="width:' + l.pct + '%"></i></div>' +
      '<div class="divider"></div>' +
      '<div class="kv"><dt>القسم</dt><dd>' + NX.esc(e.department) + '</dd>' +
      '<dt>محطة العمل</dt><dd>' + NX.esc(e.workstation) + '</dd>' +
      '<dt>تاريخ الانضمام</dt><dd>' + NX.fmtDate(e.joinedAt) + '</dd>' +
      '<dt>الحالة</dt><dd>' + (open.length ? 'مشغول (' + open.length + ' مهمة)' : 'متاح') + '</dd></div>' +
      '</div>' +
      '<div class="card"><div class="card-h"><h3>المسؤوليات</h3></div><ul class="list-plain">' +
      (e.responsibilities || []).map(function (r) { return '<li>' + NX.esc(r) + '</li>'; }).join('') + '</ul></div></div>';

    html += '<div class="grid g2 mt">' +
      '<div class="card"><div class="card-h"><h3>توجيهات الموظف</h3></div>' +
      '<div class="note small">' + NX.nl2br(e.instructions || '') + '</div>' +
      ((e.recurring) ? '<div class="mt-s small"><strong>مسؤولية بحث دورية:</strong> ' + NX.esc(e.recurring) + '</div>' : '') +
      '</div>' +
      '<div class="card"><div class="card-h"><h3>ملاحظات التطوير</h3><div class="spacer"></div>' +
      '<button class="btn sm" data-act="addNote" data-id="' + NX.attr(e.id) + '">+ ملاحظة</button></div>' +
      ((e.notes && e.notes.length) ? '<div class="tl">' + e.notes.slice(0, 8).map(function (n) {
        return '<div class="tl-item"><div class="tl-t">' + NX.esc(n.text) + '</div><div class="tl-m">' + NX.esc(n.by) + ' · ' + NX.fmtDate(n.ts) + '</div></div>';
      }).join('') + '</div>' : NX.empty('لا توجد ملاحظات تطوير بعد')) + '</div>' +
      '</div>';

    html += '<div class="card mt"><div class="card-h"><h3>المهام</h3><div class="spacer"></div>' +
      '<span class="xs muted">' + open.length + ' مفتوحة · ' + done.length + ' مكتملة</span></div>' +
      (tasks.length ? '<div class="task-list">' + tasks.slice().sort(function (a, b) { return (b.createdAt || '').localeCompare(a.createdAt || ''); }).map(function (t) {
        const overdue = NX.isOverdue(t);
        return '<button class="task-row" data-act="openTask" data-id="' + NX.attr(t.id) + '" type="button">' +
          '<div class="tr-top"><span class="mono tr-id">' + NX.esc(t.id) + '</span>' +
          '<span class="tr-title">' + NX.esc(t.title) + '</span>' +
          '<span class="tr-progress-num">' + (Number(t.progress) || 0) + '%</span></div>' +
          '<div class="tr-bar">' + NX.progressBar(t.progress) + '</div>' +
          '<div class="tr-meta">' + NX.statusBadge(t.status) + NX.priorityBadge(t.priority) +
          '<span class="tr-due' + (overdue ? ' late' : '') + '">' + NX.fmtDate(t.deadline) + (overdue ? ' · متأخرة' : '') + '</span></div>' +
          '</button>';
      }).join('') + '</div>' : NX.empty('لا مهام مسجّلة لهذا الموظف بعد')) + '</div>';

    html += '<div class="grid g2 mt">' +
      '<div class="card"><div class="card-h"><h3>سجل الخبرة XP</h3></div>' +
      (tx.length ? '<table class="tbl"><thead><tr><th>التاريخ</th><th>السبب</th><th>المصدر</th><th>الدليل</th><th>النقاط</th></tr></thead><tbody>' +
        tx.map(function (t) {
          const src = t.source === 'ai_work'
            ? 'عمل موثّق آليًا'
            : (t.awardedBy ? ('يدوي — ' + NX.esc(t.awardedBy)) : 'يدوي');
          return '<tr><td class="small">' + NX.fmtDate(t.ts) + '</td><td class="small">' + NX.esc(t.reason) + '</td>' +
            '<td class="small">' + src + '</td>' +
            '<td class="small mono">' + NX.esc(t.evidenceRef || '—') + '</td><td class="num"><strong>+' + t.amount + '</strong></td></tr>';
        }).join('') + '</tbody></table>' : NX.empty('لا خبرة بعد — تُمنح فقط على مخرج مسجَّل فعليًا')) + '</div>' +
      '<div class="card"><div class="card-h"><h3>التقييمات وخطط التطوير</h3></div>' +
      (evals.length ? evals.map(function (v) {
        return '<div class="stat-line"><span>' + NX.esc(NX.monthLabel(v.month)) + '</span><strong>' + v.total + ' / 100</strong></div>';
      }).join('') : '<div class="small muted">لا تقييمات شهرية بعد.</div>') +
      (plans.length ? '<div class="divider"></div>' + plans.map(function (pl) {
        return '<div class="small"><strong>' + NX.esc(pl.title) + '</strong> · <span class="muted">' + NX.esc(pl.status) + '</span></div>';
      }).join('') : '') +
      (promos.length ? '<div class="divider"></div>' + promos.map(function (pr) {
        return '<div class="small">ترقية موصى بها: L' + pr.fromLevel + ' → L' + pr.toLevel + ' · ' +
          '<span class="badge-i ' + (pr.status === 'approved' ? 'b-completed' : pr.status === 'rejected' ? 'b-critical' : 'b-under_review') + '">' +
          (pr.status === 'approved' ? 'معتمدة' : pr.status === 'rejected' ? 'مرفوضة' : 'بانتظار المالك') + '</span></div>';
      }).join('') : '') +
      '<div class="divider"></div><div class="small muted">مساهمات في ذكاء الشركة: ' + kb.length + '</div>' +
      '</div></div>';

    /* ===== كل ما أنتجه هذا الموظف، بنصه الكامل ===== */
    const produced = tasks.filter(function (t) { return t.aiRunId && (t.comments || []).length; })
      .sort(function (a, b) { return String(b.aiRunId).localeCompare(String(a.aiRunId)); });
    html += '<div class="card mt"><div class="card-h"><h3>المخرجات المسلَّمة</h3><div class="spacer"></div>' +
      '<span class="xs muted">' + produced.length + ' مخرجًا مسجَّلًا بنصّه</span></div>' +
      (produced.length ? produced.map(function (t) {
        const c = (t.comments || [])[0] || {};
        const body = String(c.text || '');
        const isRev = /مراجعة/.test(t.title || '');
        return '<details class="dlv"><summary><span class="badge-i ' + (isRev ? 'b-under_review' : 'b-completed') + '">' +
          (isRev ? 'مراجعة' : 'مخرج') + '</span> <strong>' + NX.esc(t.title) + '</strong>' +
          '<span class="xs muted"> · ' + NX.fmtDate(c.ts || t.createdAt) + ' · ' + body.length + ' حرفًا</span></summary>' +
          '<div class="dlv-body">' + NX.nl2br(NX.esc(body)) + '</div>' +
          '<div class="xs muted">مهمة ' + NX.esc(t.id) + ' · نموذج ' + NX.esc(t.aiModel || '—') + ' · تشغيل ' + NX.esc(t.aiRunId || '—') + '</div>' +
          '<button class="btn sm mt-s" data-act="openTask" data-id="' + NX.attr(t.id) + '">فتح المهمة</button>' +
          '</details>';
      }).join('') : NX.empty('لم يُسلّم هذا الموظف أي مخرج بعد — ولا تُنسب إليه مخرجات لم يكتبها')) + '</div>';

    /* ===== تقييمات المدير الإداري عليه: تعليقات ومشكلات وترشيحات ===== */
    const assess = [];
    tasks.forEach(function (t) {
      (t.comments || []).forEach(function (c) {
        if (c.aiDirector) assess.push({ ts: c.ts, kind: 'تعليق المدير', text: c.text, taskId: t.id, cls: 'b-in_progress' });
      });
      (t.reviews || []).forEach(function (r) {
        assess.push({ ts: r.ts, kind: 'مراجعة', text: r.text || r.note || '', taskId: t.id, cls: 'b-under_review' });
      });
    });
    (NX.state.problems || []).forEach(function (pr) {
      if (pr.employeeId === e.id) assess.push({ ts: pr.ts, kind: 'مشكلة مفتوحة', text: pr.title + ' — ' + (pr.cause || ''), taskId: pr.taskId || '', cls: 'b-critical' });
    });
    (NX.state.approvals || []).forEach(function (a) {
      if (a.type === 'nomination' && a.employeeId === e.id) {
        assess.push({ ts: a.ts, kind: 'ترشيح ترقية', text: a.reason || '', taskId: '', cls: 'b-completed',
          extra: 'خبرة وقت الترشيح: ' + (a.xpAt || 0) + ' XP · ' +
            (a.status === 'pending' ? 'بانتظار قرار المالك' : a.status === 'approved' ? 'اعتمده المالك' : 'رفضه المالك') });
      }
    });
    const skipped = (NX.state.director || {}).lastNominationSkipped;
    if (skipped && skipped.employeeId === e.id) {
      assess.push({ ts: skipped.at, kind: 'ترشيح لم يُعرض', text: skipped.reason, taskId: '', cls: 'b-critical' });
    }
    assess.sort(function (a, b) { return String(b.ts || '').localeCompare(String(a.ts || '')); });
    html += '<div class="card mt"><div class="card-h"><h3>تقييمات المدير الإداري</h3><div class="spacer"></div>' +
      '<span class="xs muted">' + assess.length + ' مدخلًا</span></div>' +
      '<div class="note small">هذه كلمات المدير الآلي وملاحظاته، وليست قرارات. القرار النهائي بيد المالك وحده.</div>' +
      (assess.length ? '<div class="tl mt-s">' + assess.slice(0, 20).map(function (a) {
        return '<div class="tl-item"><div class="tl-t"><span class="badge-i ' + a.cls + '">' + NX.esc(a.kind) + '</span> ' +
          NX.nl2br(NX.esc(String(a.text || '').slice(0, 400))) + '</div>' +
          '<div class="tl-m">' + NX.fmtDate(a.ts) + (a.taskId ? ' · مهمة ' + NX.esc(a.taskId) : '') +
          (a.extra ? ' · ' + NX.esc(a.extra) : '') + '</div></div>';
      }).join('') + '</div>' : NX.empty('لا تقييمات من المدير بعد')) + '</div>';

    /* ===== الأوسمة: مشتقة من سجلاته فقط ===== */
    const badges = NX.empBadges(e.id);
    const earned = badges.filter(function (b) { return b.earned; });
    html += '<div class="card mt"><div class="card-h"><h3>الأوسمة</h3><div class="spacer"></div>' +
      '<span class="xs muted">' + earned.length + ' من ' + badges.length + '</span></div>' +
      '<div class="badge-grid">' + badges.map(function (b) {
        return '<div class="bdg' + (b.earned ? ' on' : '') + '" title="' + NX.attr(b.desc) + '">' +
          '<div class="bdg-n">' + NX.esc(b.name) + '</div>' +
          '<div class="bdg-d">' + NX.esc(b.desc) + '</div>' +
          (b.earned ? '<div class="bdg-s">مُحقَّق</div>' : '<div class="bdg-s off">لم يُحقَّق بعد</div>') + '</div>';
      }).join('') + '</div>' +
      '<div class="xs muted mt-s">كل وسم يُشتق من سجل فعلي: مخرج مسجَّل، مهمة اعتمدها المالك، مراجعة مكتوبة، مساهمة معرفية، مشاركة في اجتماع، أو خبرة موثّقة. لا يُمنح وسم بيد ولا بترشيح.</div></div>';

    return html;
  }
});

/* ============================ المهام ============================ */
NX.register('tasks', {
  title: 'المهام',
  render: function () {
    const f = NX.ui.tab.tasks || (NX.ui.tab.tasks = { status: 'all', assignee: 'all', q: '' });
    let list = NX.state.tasks.slice();
    if (f.status !== 'all') {
      if (f.status === 'overdue') list = list.filter(NX.isOverdue);
      else list = list.filter(function (t) { return t.status === f.status; });
    }
    if (f.assignee !== 'all') list = list.filter(function (t) { return t.assigneeId === f.assignee; });
    if (f.q) {
      const q = f.q.toLowerCase();
      list = list.filter(function (t) { return (t.id + ' ' + t.title + ' ' + (t.description || '')).toLowerCase().indexOf(q) >= 0; });
    }
    list.sort(function (a, b) { return (b.createdAt || '').localeCompare(a.createdAt || ''); });

    let html = '<div class="page-head"><div><h1>إدارة المهام</h1>' +
      '<div class="sub">كل مهمة لها معرف فريد وحالة وتقدّم ومخرجات وأدلة وسجل مراجعات</div></div>' +
      '<div class="spacer"></div><button class="btn primary" data-act="newTask">+ مهمة جديدة</button></div>';

    html += '<div class="card mb"><div class="inline-form">' +
      '<div class="field"><label>الحالة</label><select data-filter="status">' +
      '<option value="all">الكل</option><option value="overdue"' + (f.status === 'overdue' ? ' selected' : '') + '>متأخرة</option>' +
      NX.TASK_STATUSES.map(function (s) {
        return '<option value="' + s.key + '"' + (f.status === s.key ? ' selected' : '') + '>' + NX.esc(s.label) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="field"><label>الموظف</label><select data-filter="assignee"><option value="all">الكل</option>' +
      NX.state.employees.map(function (e) {
        return '<option value="' + NX.attr(e.id) + '"' + (f.assignee === e.id ? ' selected' : '') + '>' + NX.esc(e.name) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="field" style="flex:2"><label>بحث</label><input data-filter="q" value="' + NX.attr(f.q) + '" placeholder="عنوان أو معرف"></div>' +
      '<button class="btn" data-act="clearTaskFilters">مسح الفلاتر</button>' +
      '</div></div>';

    /* حالة قراءة عمل الموظفين الآلي: لا نُخفي فشلًا، ولا نُوهم أن الشركة الثانية لها موظفون آليون */
    const aiState = NX.store.aiWork || { status: 'idle' };
    if (aiState.status === 'failed') {
      html += '<div class="ai-fail"><strong>تعذّر تحميل عمل الموظفين الآلي</strong><span>السبب: ' + NX.esc(String(aiState.error || 'خطأ قراءة')) +
        '</span><span class="ai-fail-note">ستُعاد المحاولة تلقائيًا. لا تُعرض نتائج ناقصة كأنها كاملة.</span></div>';
    }
    if (NX.aiScope && NX.aiScope() === 'none' && aiState.status === 'ok' && !aiState.scanned) {
      html += '<div class="ai-note">الموظفون الآليون لا يعملون على هذه الشركة — لا يوجد عمل آلي مسجّل لها.</div>';
    } else if (NX.aiScope && NX.aiScope() === 'only') {
      html += '<div class="ai-note">الموظفون الآليون (أم خالد وبولتكس) يعملون على شركة المالك فقط، لا على كل الشركات.</div>';
    }
    const priv = NX.store.aiPrivacy;
    html += '<div class="ai-privacy">ما يُرسل إلى النموذج المجاني: عناوين المهام والمشاريع وحالتها فقط — بعد حجب الأسماء والبريد والهاتف والروابط والمفاتيح وكلمات السر. ' +
      'المهام والمشاريع المعلَّمة سرّية أو لعميل تُرسل كملخص بلا تفاصيل.' +
      (priv ? ' آخر تشغيل: حُجب ' + (priv.redactions || 0) + ' عنصرًا، ومُنع ' + (priv.withheld || 0) + ' تفصيلًا سرّيًا.' : '') +
      '</div>';
    const aiFail = (NX.state.problems || []).filter(function (p) { return p.source === 'ai_employee' && p.status === 'open'; })[0];
    if (aiFail) {
      html += '<div class="ai-fail"><strong>' + NX.esc(aiFail.title) + '</strong><span>' + NX.esc(String(aiFail.cause || '').slice(0, 160)) + '</span>' +
        '<span class="ai-fail-note">لم يُنتج الموظف أي مخرج، ولم تُنشأ أي مهمة.</span></div>';
    }
    if (!list.length) {
      html += '<div class="card">' + NX.empty(NX.state.tasks.length ? 'لا مهام تطابق الفلتر' : 'لا توجد مهام مسجّلة. أنشئ مهمة وحدّد الموظف والموعد النهائي.', '▤') + '</div>';
    } else {
      html += '<div class="task-list">' + list.map(function (t) {
        const emp = NX.personById(t.assigneeId);
        const prj = NX.projectById(t.projectId);
        const overdue = NX.isOverdue(t);
        return '<button class="task-row" data-act="openTask" data-id="' + NX.attr(t.id) + '" type="button">' +
          '<div class="tr-top"><span class="mono tr-id">' + NX.esc(t.id) + '</span>' +
          '<span class="tr-title">' + NX.esc(t.title) + '</span>' +
          '<span class="tr-progress-num">' + (Number(t.progress) || 0) + '%</span></div>' +
          '<div class="tr-bar">' + NX.progressBar(t.progress) + '</div>' +
          '<div class="tr-meta">' + NX.statusBadge(t.status) + NX.priorityBadge(t.priority) +
          '<span class="tr-who">' + NX.esc(emp ? emp.name : 'بلا موظف') + '</span>' +
          (prj ? '<span class="tr-prj">' + NX.esc(prj.title) + '</span>' : '') +
          '<span class="tr-due' + (overdue ? ' late' : '') + '">' + NX.fmtDate(t.deadline) + (overdue ? ' · متأخرة' : '') + '</span></div>' +
          '</button>';
      }).join('') + '</div>';
    }
    return html;
  }
});

/* ---------- أدوات مساعدة للمهام ---------- */
NX.newTaskObject = function (data) {
  const id = NX.nextId('TSK', NX.state.tasks, 4);
  return {
    id: id,
    title: data.title,
    description: data.description || '',
    assigneeId: data.assigneeId || '',
    createdBy: NX.actorId(),
    createdByName: NX.actorName(),
    priority: data.priority || 'normal',
    createdAt: NX.now(),
    startDate: data.startDate || NX.today(),
    deadline: data.deadline || '',
    status: data.assigneeId ? 'assigned' : 'pending',
    progress: 0,
    resources: data.resources || '',
    expectedDeliverables: data.expectedDeliverables || '',
    projectId: data.projectId || '',
    deliverables: [],
    comments: [],
    evidence: [],
    reviews: [],
    history: [{ ts: NX.now(), by: NX.actorName(), action: 'إنشاء المهمة', note: '' }]
  };
};

NX.createTask = function (data) {
  const t = NX.newTaskObject(data);
  NX.state.tasks.push(t);
  NX.log('أنشأ مهمة', 'task', t.id, t.title + ' → ' + (NX.personById(t.assigneeId) ? NX.personById(t.assigneeId).name : 'بدون إسناد'));
  if (t.assigneeId) {
    NX.notify('task', 'مهمة جديدة مُسندة', t.title + ' إلى ' + (NX.personById(t.assigneeId) || {}).name, { screen: 'tasks', id: t.id });
  }
  if (t.projectId) NX.recalcProject(t.projectId);
  NX.save();
  return t;
};
