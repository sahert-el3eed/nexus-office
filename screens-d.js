/* ============================================================
   NEXUS OFFICE — الشاشات (د): الموارد البشرية، تقييم الأفكار، ذكاء الشركة
   ============================================================ */

/* ============================ الموارد البشرية ============================ */
NX.register('hr', {
  title: 'الموارد البشرية والتطوير',
  render: function () {
    const evals = NX.state.evaluations.slice().sort(function (a, b) { return (b.ts || '').localeCompare(a.ts || ''); });
    const plans = NX.state.devPlans.slice().sort(function (a, b) { return (b.ts || '').localeCompare(a.ts || ''); });
    const w = NX.state.settings.hrWeights;

    let html = '<div class="page-head"><div><h1>الموارد البشرية والتطوير</h1>' +
      '<div class="sub">تقييم شهري من 100 نقطة بأوزان ثابتة، وخطط تطوير وسجل كامل</div></div>' +
      '<div class="spacer"></div><button class="btn primary" data-act="newEvaluation">+ تقييم شهري</button>' +
      '<button class="btn" data-act="newDevPlan">+ خطة تطوير</button></div>';

    html += '<div class="card mb"><div class="card-h"><h3>أوزان التقييم (100 نقطة)</h3></div>' +
      '<div class="grid g3">' + w.map(function (x) {
        return '<div class="stat-line"><span>' + NX.esc(x.label) + '</span><strong>' + x.max + ' نقطة</strong></div>';
      }).join('') + '</div>' +
      '<div class="note small mt-s">كل تقييم يجب أن يستند إلى دليل: مهام مكتملة، مراجعات، التزام بالمواعيد، ومساهمات في ذكاء الشركة. التقييم بلا دليل غير مسموح.</div></div>';

    html += '<div class="grid g2">' +
      '<div class="card"><div class="card-h"><h3>التقييمات الشهرية</h3></div>' +
      (evals.length ? '<table class="tbl"><thead><tr><th>الموظف</th><th>الشهر</th><th>الدرجة</th><th></th></tr></thead><tbody>' +
        evals.slice(0, 20).map(function (v) {
          const e = NX.personById(v.employeeId);
          return '<tr><td class="small">' + NX.esc(e ? e.name : '—') + '</td><td class="small">' + NX.esc(NX.monthLabel(v.month)) + '</td>' +
            '<td><strong>' + v.total + '</strong> / 100</td>' +
            '<td><button class="btn sm" data-act="openEval" data-id="' + NX.attr(v.id) + '">تفاصيل</button></td></tr>';
        }).join('') + '</tbody></table>' : NX.empty('لا تقييمات بعد')) + '</div>' +
      '<div class="card"><div class="card-h"><h3>خطط التطوير</h3></div>' +
      (plans.length ? plans.slice(0, 12).map(function (p) {
        const e = NX.personById(p.employeeId);
        return '<div class="kb-item" style="margin-bottom:8px"><div class="row"><strong class="small">' + NX.esc(p.title) + '</strong>' +
          '<span class="right badge-i ' + (p.status === 'مكتملة' ? 'b-completed' : 'b-in_progress') + '">' + NX.esc(p.status) + '</span></div>' +
          '<div class="xs muted">' + NX.esc(e ? e.name : '—') + ' · ' + NX.fmtDate(p.ts) + '</div>' +
          '<div class="small mt-s">' + NX.nl2br(p.details || '') + '</div></div>';
      }).join('') : NX.empty('لا خطط تطوير بعد')) + '</div></div>';

    /* مرشحون للترقية: من الخبرة الموثّقة فقط، والقرار عند المالك في شاشة الموافقات */
    const noms = (NX.state.approvals || []).filter(function (a) { return a.type === 'nomination'; });
    const cands = NX.state.employees.map(function (e) {
      const xp = NX.empXp(e.id);
      const l = NX.levelInfo(xp);
      const pending = noms.filter(function (a) { return a.employeeId === e.id && a.status === 'pending'; })[0];
      const rejected = (NX.state.director || {}).rejectedNominations || {};
      const near = l.next ? Math.round(((xp - l.minXp) / Math.max(1, (l.next.minXp - l.minXp))) * 100) : 100;
      return { e: e, xp: xp, l: l, pending: pending, rejected: rejected[e.id], near: near };
    }).filter(function (c) { return c.pending || c.xp > 0; })
      .sort(function (a, b) { return (b.pending ? 1 : 0) - (a.pending ? 1 : 0) || b.xp - a.xp; });

    html += '<div class="card mt"><div class="card-h"><h3>مرشحون للترقية</h3><div class="spacer"></div>' +
      '<span class="xs muted">من الخبرة الموثّقة — لا ترقية بلا موافقتك</span></div>' +
      (cands.length ? '<table class="tbl tbl-cards"><thead><tr><th>الموظف</th><th>الخبرة</th><th>المستوى</th><th>تقدّم للمستوى التالي</th><th>الترشيح</th><th></th></tr></thead><tbody>' +
        cands.map(function (c) {
          const st = c.pending ? '<span class="badge-i b-under_review">بانتظار قرارك</span>'
            : (c.rejected ? '<span class="badge-i b-critical">رُفض في ' + NX.esc(c.rejected) + '</span>' : '<span class="badge-i b-normal">لم يُرشَّح بعد</span>');
          return '<tr>' +
            '<td class="t-title">' + NX.personCell(c.e) + '</td>' +
            '<td class="num" data-l="الخبرة">' + c.xp + ' XP</td>' +
            '<td data-l="المستوى">L' + c.l.level + ' · ' + NX.esc(c.l.name) + '</td>' +
            '<td data-l="التقدّم">' + (c.l.next ? (c.near + '% · باقٍ ' + c.l.xpToNext + ' XP') : 'أعلى مستوى') + '</td>' +
            '<td data-l="الترشيح">' + st + '</td>' +
            '<td data-l="">' + (c.pending ? '<button class="btn sm" data-act="go" data-screen="approvals">القرار</button>' : '<button class="btn sm" data-act="openEmp" data-id="' + NX.attr(c.e.id) + '">الملف</button>') + '</td></tr>';
        }).join('') + '</tbody></table>'
        : NX.empty('لا أحد لديه خبرة موثّقة بعد — لا يُرشَّح أحد على صفر')) +
      '<div class="note small mt-s">الترشيح يأتي من المدير الإداري في التشغيل اليومي، ويظهر هنا وفي شاشة الموافقات. موافقتك تُسجَّل باسمك، ويمكنها تغيير المسمّى الوظيفي. المستوى نفسه محسوب من الخبرة ولا يُمنح بقرار.</div></div>';

    /* حضور افتراضي: أيام فيها نشاط مسجَّل فقط — وليس حضورًا بشريًا */
    const dayKeys = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 864e5);
      dayKeys.push(NX.store && NX.store.cairoDay ? NX.store.cairoDay(d) : d.toISOString().slice(0, 10));
    }
    const activityDays = {};
    NX.state.employees.forEach(function (e) { activityDays[e.id] = {}; });
    (NX.state.xpTx || []).forEach(function (t) {
      const k = String(t.ts || '').slice(0, 10);
      if (activityDays[t.employeeId]) activityDays[t.employeeId][k] = true;
    });
    (NX.state.tasks || []).forEach(function (t) {
      if (!t.assigneeId || !activityDays[t.assigneeId]) return;
      const k = String(t.createdAt || '').slice(0, 10);
      if (k) activityDays[t.assigneeId][k] = true;
    });

    html += '<div class="card mt"><div class="card-h"><h3>حضور افتراضي — آخر ٧ أيام</h3><div class="spacer"></div>' +
      '<span class="xs muted">أيام فيها نشاط مسجَّل</span></div>' +
      '<div class="note small mb">هذا ليس حضورًا بشريًا ولا تسجيل دخول. النقطة تعني أن لهذا الموظف سجلًا في ذلك اليوم: خبرة ممنوحة أو مهمة مسندة أو مخرج مسجَّل. الأيام الفارغة تعني أنه لا سجل، ولا تُخترع لها نقطة.</div>' +
      '<table class="tbl tbl-cards"><thead><tr><th>الموظف</th><th>الأيام السبعة</th><th>عدد الأيام</th></tr></thead><tbody>' +
      NX.state.employees.map(function (e) {
        const days = activityDays[e.id] || {};
        const n = dayKeys.filter(function (k) { return days[k]; }).length;
        return '<tr><td class="t-title">' + NX.personCell(e) + '</td>' +
          '<td data-l="الأيام">' + dayKeys.map(function (k) {
            return '<span class="att-dot' + (days[k] ? ' on' : '') + '" title="' + NX.attr(k + (days[k] ? ' — فيه نشاط' : ' — لا سجل')) + '"></span>';
          }).join('') + '</td>' +
          '<td class="num" data-l="عدد الأيام">' + n + ' / 7</td></tr>';
      }).join('') + '</tbody></table></div>';

    html += '<div class="card mt"><div class="card-h"><h3>لوحة تطوير الفريق</h3></div>' +
      '<table class="tbl"><thead><tr><th>الموظف</th><th>المستوى</th><th>XP</th><th>آخر تقييم</th><th>خطط التطوير</th><th>ملاحظات</th></tr></thead><tbody>' +
      NX.state.employees.map(function (e) {
        const xp = NX.empXp(e.id); const l = NX.levelInfo(xp);
        const last = NX.state.evaluations.filter(function (v) { return v.employeeId === e.id; }).sort(function (a, b) { return (b.ts || '').localeCompare(a.ts || ''); })[0];
        const pc = NX.state.devPlans.filter(function (p) { return p.employeeId === e.id; }).length;
        return '<tr><td>' + NX.personCell(e) + '</td><td><span class="level-chip">L' + l.level + '</span></td>' +
          '<td class="num">' + xp + '</td><td>' + (last ? '<strong>' + last.total + '</strong>' : '—') + '</td>' +
          '<td class="num">' + pc + '</td><td class="small muted">' + ((e.notes || []).length) + '</td></tr>';
      }).join('') + '</tbody></table></div>';

    return html;
  }
});

NX.act.openEval = function (d) {
  const v = NX.state.evaluations.filter(function (x) { return x.id === d.id; })[0];
  if (!v) return;
  const e = NX.personById(v.employeeId);
  const w = NX.state.settings.hrWeights;
  let body = '<div class="row">' + NX.chartRing(v.total, 100, 72, '#2f6fed') +
    '<div><strong>' + NX.esc(e ? e.name : '—') + '</strong><div class="small muted">' + NX.esc(NX.monthLabel(v.month)) + ' · بواسطة ' + NX.esc(v.evaluator) + '</div></div></div>' +
    '<div class="divider"></div><table class="tbl"><thead><tr><th>المعيار</th><th>الدرجة</th><th>الحد الأقصى</th></tr></thead><tbody>' +
    w.map(function (x) {
      return '<tr><td>' + NX.esc(x.label) + '</td><td class="num">' + (v.scores[x.key] || 0) + '</td><td class="num muted">' + x.max + '</td></tr>';
    }).join('') + '</tbody></table>' +
    '<div class="divider"></div><div class="small"><strong>الدليل:</strong></div><div class="small muted">' + NX.nl2br(v.evidence || 'لم يُسجّل دليل') + '</div>' +
    (v.recommendation ? '<div class="mt-s small"><strong>توصية التطوير:</strong> ' + NX.esc(v.recommendation) + '</div>' : '');
  NX.modal({ title: 'تقييم — ' + (e ? e.name : ''), body: body });
};

/* ============================ تقييم الأفكار ============================ */
NX.register('ideas', {
  title: 'تقييم الأفكار',
  render: function () {
    const ideas = NX.state.ideas.slice().sort(function (a, b) { return (b.ts || '').localeCompare(a.ts || ''); });
    const w = NX.state.settings.ideaWeights;

    let html = '<div class="page-head"><div><h1>تقييم الأفكار</h1>' +
      '<div class="sub">كل فكرة تُقيَّم من 100 بأوزان ثابتة، مع نقاط القوة والضعف والتحسينات وصعوبة التنفيذ والموارد</div></div>' +
      '<div class="spacer"></div><button class="btn primary" data-act="newIdea">+ فكرة جديدة</button></div>';

    html += '<div class="card mb"><div class="row" style="gap:16px;flex-wrap:wrap">' + w.map(function (x) {
      return '<div class="small"><strong>' + NX.esc(x.label) + '</strong> <span class="muted">' + x.max + '</span></div>';
    }).join('') + '</div></div>';

    if (!ideas.length) {
      html += '<div class="card">' + NX.empty('لا أفكار مسجّلة بعد. الفكرة تُسجَّل بعد أن يقدّمها موظف فعليًا.', '◈') + '</div>';
      return html;
    }
    html += '<div class="grid g2">';
    ideas.forEach(function (idea) {
      const ev = NX.state.ideaEvals.filter(function (x) { return x.ideaId === idea.id; }).sort(function (a, b) { return (b.ts || '').localeCompare(a.ts || ''); })[0];
      const e = NX.personById(idea.employeeId);
      html += '<div class="card"><div class="row"><strong>' + NX.esc(idea.title) + '</strong>' +
        '<span class="right">' + (ev ? '<span class="badge-i b-violet">' + ev.total + '/100</span>' : '<span class="badge-i b-off">بلا تقييم</span>') + '</span></div>' +
        '<div class="xs muted" style="margin:3px 0 6px">' + NX.esc(e ? e.name : '—') + ' · ' + NX.fmtDate(idea.ts) + ' · ' + NX.esc(idea.category || 'عام') + '</div>' +
        '<p class="small">' + NX.esc(idea.description || '') + '</p>' +
        '<div class="row"><button class="btn sm" data-act="openIdea" data-id="' + NX.attr(idea.id) + '">التفاصيل</button>' +
        (ev ? '' : '<button class="btn sm primary" data-act="evaluateIdea" data-id="' + NX.attr(idea.id) + '">تقييم</button>') + '</div></div>';
    });
    html += '</div>';
    return html;
  }
});

NX.act.openIdea = function (d) {
  const idea = NX.state.ideas.filter(function (x) { return x.id === d.id; })[0];
  if (!idea) return;
  const ev = NX.state.ideaEvals.filter(function (x) { return x.ideaId === idea.id; }).sort(function (a, b) { return (b.ts || '').localeCompare(a.ts || ''); })[0];
  const e = NX.personById(idea.employeeId);
  const w = NX.state.settings.ideaWeights;
  let body = '<div class="small muted">' + NX.esc(e ? e.name : '—') + ' · ' + NX.fmtDate(idea.ts) + '</div>' +
    '<p class="small mt-s">' + NX.nl2br(idea.description || '') + '</p>';
  if (ev) {
    body += '<div class="divider"></div><div class="row">' + NX.chartRing(ev.total, 100, 72, '#5b3fbf') +
      '<div><strong>النتيجة ' + ev.total + ' / 100</strong><div class="small muted">قيّمها ' + NX.esc(ev.evaluator) + ' · ' + NX.fmtDate(ev.ts) + '</div></div></div>' +
      '<table class="tbl mt-s"><thead><tr><th>المعيار</th><th>الدرجة</th><th>الأقصى</th></tr></thead><tbody>' +
      w.map(function (x) { return '<tr><td>' + NX.esc(x.label) + '</td><td class="num">' + (ev.scores[x.key] || 0) + '</td><td class="num muted">' + x.max + '</td></tr>'; }).join('') +
      '</tbody></table>' +
      '<div class="grid g2 mt">' +
      '<div><strong class="small">نقاط القوة</strong><div class="small muted">' + NX.nl2br(ev.strengths || '—') + '</div></div>' +
      '<div><strong class="small">نقاط الضعف</strong><div class="small muted">' + NX.nl2br(ev.weaknesses || '—') + '</div></div>' +
      '<div><strong class="small">تحسينات مقترحة</strong><div class="small muted">' + NX.nl2br(ev.improvements || '—') + '</div></div>' +
      '<div><strong class="small">صعوبة التنفيذ</strong><div class="small muted">' + NX.esc(ev.difficulty || '—') + '</div>' +
      '<strong class="small">الموارد التقديرية</strong><div class="small muted">' + NX.esc(ev.resources || '—') + '</div></div></div>';
  } else {
    body += '<div class="note mt-s">لم تُقيَّم هذه الفكرة بعد.</div><button class="btn primary mt-s" data-act="evaluateIdea" data-id="' + NX.attr(idea.id) + '">تقييم الآن</button>';
  }
  NX.modal({ title: idea.title, body: body, wide: true });
};

/* ============================ ذكاء الشركة ============================ */
NX.register('knowledge', {
  title: 'ذكاء الشركة',
  render: function () {
    const f = NX.ui.tab.kb || (NX.ui.tab.kb = { q: '', cat: 'all', emp: 'all' });
    let list = NX.state.knowledge.slice();
    if (f.cat !== 'all') list = list.filter(function (k) { return k.category === f.cat; });
    if (f.emp !== 'all') list = list.filter(function (k) { return k.employeeId === f.emp; });
    if (f.q) {
      const q = f.q.toLowerCase();
      list = list.filter(function (k) {
        return (k.title + ' ' + (k.summary || '') + ' ' + (k.body || '') + ' ' + (k.tags || []).join(' ') + ' ' + (k.source || '')).toLowerCase().indexOf(q) >= 0;
      });
    }
    list.sort(function (a, b) { return (b.date || b.ts || '').localeCompare(a.date || a.ts || ''); });

    let html = '<div class="page-head"><div><h1>NEXUS COMPANY INTELLIGENCE</h1>' +
      '<div class="sub">قاعدة معرفة الشركة: بحث، تصنيفات، وسوم، مصادر، تواريخ، ونسبة لكل موظف</div></div>' +
      '<div class="spacer"></div><button class="btn primary" data-act="newKnowledge">+ إضافة معرفة</button></div>';

    html += '<div class="card mb"><div class="inline-form">' +
      '<div class="field" style="flex:2"><label>بحث</label><input data-kb="q" value="' + NX.attr(f.q) + '" placeholder="كلمة، مصدر، وسم…"></div>' +
      '<div class="field"><label>التصنيف</label><select data-kb="cat"><option value="all">الكل</option>' +
      NX.KB_CATEGORIES.map(function (c) { return '<option' + (f.cat === c ? ' selected' : '') + '>' + NX.esc(c) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>الموظف</label><select data-kb="emp"><option value="all">الكل</option>' +
      NX.state.employees.map(function (e) { return '<option value="' + NX.attr(e.id) + '"' + (f.emp === e.id ? ' selected' : '') + '>' + NX.esc(e.name) + '</option>'; }).join('') + '</select></div>' +
      '</div></div>';

    html += '<div class="xs muted mb">' + list.length + ' من ' + NX.state.knowledge.length + ' سجلًا</div>';
    if (!list.length) {
      html += '<div class="card">' + NX.empty(NX.state.knowledge.length ? 'لا نتائج مطابقة' : 'قاعدة المعرفة فارغة. تُضاف إليها نتائج بحث حقيقية فقط، مع المصدر والتاريخ.', '◇') + '</div>';
      return html;
    }
    html += '<div class="grid g2">';
    list.forEach(function (k) {
      const e = NX.personById(k.employeeId);
      html += '<div class="kb-item"><h4>' + NX.esc(k.title) + '</h4>' +
        '<div class="small muted">' + NX.esc(k.summary || '') + '</div>' +
        '<div class="kb-meta"><span class="badge-i b-violet">' + NX.esc(k.category) + '</span>' +
        '<span>' + NX.esc(e ? e.name : '—') + '</span><span>' + NX.fmtDate(k.date || k.ts) + '</span>' +
        (k.source ? '<span>المصدر: ' + (k.sourceUrl ? '<a href="' + NX.attr(k.sourceUrl) + '" target="_blank" rel="noopener">' + NX.esc(k.source) + '</a>' : NX.esc(k.source)) + '</span>' : '<span class="badge-i b-off">بلا مصدر</span>') +
        '</div>' +
        ((k.tags || []).length ? '<div class="mt-s">' + k.tags.map(function (t) { return '<span class="tag">' + NX.esc(t) + '</span>'; }).join('') + '</div>' : '') +
        '<div class="row mt-s"><button class="btn sm" data-act="openKb" data-id="' + NX.attr(k.id) + '">قراءة</button></div></div>';
    });
    html += '</div>';
    return html;
  }
});

NX.act.openKb = function (d) {
  const k = NX.state.knowledge.filter(function (x) { return x.id === d.id; })[0];
  if (!k) return;
  const e = NX.personById(k.employeeId);
  NX.modal({
    title: k.title,
    body: '<div class="kb-meta mb"><span class="badge-i b-violet">' + NX.esc(k.category) + '</span>' +
      '<span>' + NX.esc(e ? e.name : '—') + '</span><span>' + NX.fmtDate(k.date || k.ts) + '</span>' +
      (k.source ? '<span>' + (k.sourceUrl ? '<a href="' + NX.attr(k.sourceUrl) + '" target="_blank" rel="noopener">' + NX.esc(k.source) + '</a>' : NX.esc(k.source)) + '</span>' : '') + '</div>' +
      '<p class="small">' + NX.nl2br(k.summary || '') + '</p><div class="divider"></div>' +
      '<div class="small" style="white-space:pre-wrap">' + NX.esc(k.body || '') + '</div>'
  });
};

/* ---------- تقييم الفكرة: نموذج ---------- */
NX.ideaEvalForm = function (ideaId) {
  const idea = NX.state.ideas.filter(function (x) { return x.id === ideaId; })[0];
  if (!idea) return;
  const w = NX.state.settings.ideaWeights;
  let rows = w.map(function (x) {
    return '<div class="eval-row"><span>' + NX.esc(x.label) + ' <span class="weight-note">(من ' + x.max + ')</span></span>' +
      '<input type="range" min="0" max="' + x.max + '" step="1" value="' + Math.round(x.max * 0.6) + '" data-ie="' + x.key + '" oninput="this.parentNode.querySelector(\'b\').textContent=this.value">' +
      '<b>' + Math.round(x.max * 0.6) + '</b></div>';
  }).join('');
  NX.modal({
    title: 'تقييم الفكرة: ' + idea.title, wide: true,
    body: '<div class="form"><div class="card" style="box-shadow:none"><div class="eval-grid">' + rows + '</div>' +
      '<div class="row mt-s"><span class="right small">الإجمالي: <strong id="ieTotal">—</strong> / 100</span></div></div>' +
      '<div class="f2"><div class="field"><label>نقاط القوة</label><textarea id="ieS"></textarea></div>' +
      '<div class="field"><label>نقاط الضعف</label><textarea id="ieW"></textarea></div></div>' +
      '<div class="field"><label>تحسينات مقترحة</label><textarea id="ieI"></textarea></div>' +
      '<div class="f2"><div class="field"><label>صعوبة التنفيذ</label><select id="ieD"><option>منخفضة</option><option selected>متوسطة</option><option>عالية</option><option>عالية جدًا</option></select></div>' +
      '<div class="field"><label>الموارد التقديرية</label><input id="ieR" placeholder="وقت، أدوات، ميزانية"></div></div>' +
      '<div class="field"><label>قرار المدير</label><select id="ieDec"><option value="approved">اعتماد</option><option value="revisions">طلب تعديلات</option><option value="rejected">رفض</option></select></div>' +
      '</div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="ieSave" type="button">حفظ التقييم</button>',
    onMount: function (wrap) {
      const total = function () {
        let s = 0;
        wrap.querySelectorAll('[data-ie]').forEach(function (r) { s += Number(r.value); });
        return s;
      };
      const upd = function () { wrap.querySelector('#ieTotal').textContent = total(); };
      wrap.querySelectorAll('[data-ie]').forEach(function (r) { r.addEventListener('input', upd); });
      upd();
      wrap.querySelector('#ieSave').addEventListener('click', function () {
        const scores = {};
        wrap.querySelectorAll('[data-ie]').forEach(function (r) { scores[r.dataset.ie] = Number(r.value); });
        const ev = {
          id: NX.uid('iev'), ideaId: idea.id, scores: scores, total: total(),
          strengths: wrap.querySelector('#ieS').value.trim(),
          weaknesses: wrap.querySelector('#ieW').value.trim(),
          improvements: wrap.querySelector('#ieI').value.trim(),
          difficulty: wrap.querySelector('#ieD').value,
          resources: wrap.querySelector('#ieR').value.trim(),
          decision: wrap.querySelector('#ieDec').value,
          evaluator: NX.actorName(), ts: NX.now()
        };
        NX.state.ideaEvals.push(ev);
        NX.log('قيّم فكرة (' + ev.total + '/100)', 'idea', idea.id, idea.title);
        NX.notify('idea', 'تقييم فكرة: ' + idea.title, 'النتيجة ' + ev.total + '/100 — ' + (ev.decision === 'approved' ? 'معتمدة' : ev.decision === 'rejected' ? 'مرفوضة' : 'تحتاج تعديلات'), { screen: 'ideas' });
        NX.save(); NX.closeModal(); NX.go('ideas'); NX.toast('تم حفظ التقييم', 'ok');
      });
    }
  });
};

NX.act.evaluateIdea = function (d) { NX.closeModal(); NX.ideaEvalForm(d.id); };

/* ============================ الاجتماعات ============================ */
NX.SIM_LABEL = 'محاكاة — ليست محادثة نموذج ولا تفكيرًا حقيقيًا';

NX.register('meetings', {
  title: 'الاجتماعات',
  render: function () {
    const list = (NX.state.meetings || []).slice().sort(function (a, b) { return String(b.ts || '').localeCompare(String(a.ts || '')); });
    let html = '<div class="page-head"><div><h1>قاعة الاجتماعات</h1>' +
      '<div class="sub">' + list.length + ' اجتماعًا مسجّلًا · المحاكاة موسومة دائمًا ولا تُقدَّم كتفكير حقيقي</div></div>' +
      '<div class="spacer"></div><button class="btn primary" data-act="newMeeting">+ اجتماع</button></div>';

    html += '<div class="note mb"><strong>وضع المحاكاة صريح.</strong> زر «محاكاة نقاش» يبني نصًّا من سجلات الشركة الفعلية: مهمة كل مشارك المفتوحة ودوره ومستواه. لا يكتبه نموذج، ولا يُقدَّم كرأي مستقل، وكل سطر يحمل الوسم «' + NX.esc(NX.SIM_LABEL) + '». الاجتماع الحقيقي يكتبه المالك أو المدير بيده.</div>';

    html += (list.length ? list.map(function (m) {
      const parts = (m.participantIds || []).map(function (id) { const e = NX.personById(id); return e ? e.name : id; });
      const isSim = m.mode === 'simulation';
      return '<div class="card mb"><div class="card-h"><h3>' + NX.esc(m.topic) + '</h3><div class="spacer"></div>' +
        '<span class="badge-i ' + (isSim ? 'b-violet' : 'b-normal') + '">' + (isSim ? 'محاكاة' : 'مسجّل يدويًا') + '</span></div>' +
        '<div class="xs muted">' + NX.fmtDateTime(m.ts) + ' · ' + (parts.length ? parts.join('، ') : 'بلا مشاركين') + '</div>' +
        (m.agenda ? '<div class="small mt-s"><strong>جدول الأعمال:</strong> ' + NX.nl2br(NX.esc(m.agenda)) + '</div>' : '') +
        ((m.lines || []).length ? '<div class="mt-s">' + m.lines.map(function (l) {
          return '<div class="mt-line"><strong>' + NX.esc(l.by) + ':</strong> ' + NX.nl2br(NX.esc(l.text)) + '</div>';
        }).join('') + '</div>' : '') +
        (m.notes ? '<div class="note small mt-s"><strong>ملاحظات:</strong> ' + NX.nl2br(NX.esc(m.notes)) + '</div>' : '') +
        '<div class="row mt-s"><button class="btn sm" data-act="meetingSim" data-id="' + NX.attr(m.id) + '">محاكاة نقاش</button>' +
        '<button class="btn sm" data-act="meetingNotes" data-id="' + NX.attr(m.id) + '">ملاحظات</button>' +
        '<button class="btn sm" data-act="meetingFollowUp" data-id="' + NX.attr(m.id) + '">مهمة متابعة</button></div></div>';
    }).join('') : NX.empty('لا اجتماعات مسجّلة بعد — لا يُنشأ اجتماع وهمي لعرض الشاشة')) + '</div>';
    return html;
  }
});

NX.act.newMeeting = function () {
  NX.modal({
    title: 'اجتماع جديد',
    body: '<div class="form"><div class="field"><label>الموضوع</label><input id="mtTopic" placeholder="مثال: مراجعة مخرجات الأسبوع"></div>' +
      '<div class="field"><label>جدول الأعمال</label><textarea id="mtAgenda" rows="3"></textarea></div>' +
      '<div class="field"><label>المشاركون</label><div class="chk-grid">' +
      NX.state.employees.map(function (e) {
        return '<label class="chk"><input type="checkbox" value="' + NX.attr(e.id) + '" data-mtp="1"> ' + NX.esc(e.name) + '</label>';
      }).join('') + '</div></div></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="mtSave" type="button">إنشاء</button>',
    onMount: function (w) {
      w.querySelector('#mtSave').addEventListener('click', function () {
        const topic = w.querySelector('#mtTopic').value.trim();
        if (!topic) { NX.toast('الموضوع مطلوب', 'err'); return; }
        const ids = Array.prototype.map.call(w.querySelectorAll('[data-mtp]:checked'), function (x) { return x.value; });
        const m = { id: NX.uid('mtg'), topic: topic, agenda: w.querySelector('#mtAgenda').value.trim(), participantIds: ids, lines: [], notes: '', mode: 'manual', ts: NX.now(), by: NX.actorName() };
        NX.state.meetings.unshift(m);
        NX.log('أنشأ اجتماعًا', 'meeting', m.id, topic);
        NX.save(); NX.closeModal(); NX.go('meetings'); NX.toast('أُنشئ الاجتماع', 'ok');
      });
    }
  });
};

/* المحاكاة: نص مبني من سجلات حقيقية، موسوم بأنه محاكاة، ولا يُنسب لنموذج */
NX.act.meetingSim = function (d) {
  const m = (NX.state.meetings || []).filter(function (x) { return x.id === d.id; })[0];
  if (!m) return;
  const ids = (m.participantIds && m.participantIds.length) ? m.participantIds : NX.state.employees.map(function (e) { return e.id; });
  m.lines = ids.map(function (id) {
    const e = NX.personById(id);
    if (!e) return null;
    const open = (NX.state.tasks || []).filter(function (t) { return t.assigneeId === id && t.status !== 'completed' && t.status !== 'canceled'; });
    const xp = NX.empXp(id);
    const l = NX.levelInfo(xp);
    const head = (e.name || id) + ' (' + (e.position || '') + ' · L' + l.level + ')';
    const body = open.length
      ? 'لديّ ' + open.length + ' مهمة مفتوحة: ' + open.slice(0, 2).map(function (t) { return t.title; }).join('، ') + '.'
      : 'لا مهمة مفتوحة مسندة إليّ الآن.';
    return { by: head, text: '[' + NX.SIM_LABEL + '] ' + body };
  }).filter(Boolean);
  m.mode = 'simulation';
  m.simAt = NX.now();
  NX.log('شغّل محاكاة نقاش', 'meeting', m.id, m.topic);
  NX.save(); NX.go('meetings');
  NX.toast('محاكاة مبنية من السجلات — موسومة كمحاكاة', 'ok');
};

NX.act.meetingNotes = function (d) {
  const m = (NX.state.meetings || []).filter(function (x) { return x.id === d.id; })[0];
  if (!m) return;
  NX.modal({
    title: 'ملاحظات الاجتماع',
    body: '<div class="field"><label>ما اتُّفق عليه</label><textarea id="mtNotes" rows="5">' + NX.esc(m.notes || '') + '</textarea></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="mtNSave" type="button">حفظ</button>',
    onMount: function (w) {
      w.querySelector('#mtNSave').addEventListener('click', function () {
        m.notes = w.querySelector('#mtNotes').value.trim();
        m.notesAt = NX.now();
        NX.log('كتب ملاحظات اجتماع', 'meeting', m.id, m.topic);
        NX.save(); NX.closeModal(); NX.go('meetings'); NX.toast('حُفظت الملاحظات', 'ok');
      });
    }
  });
};

NX.act.meetingFollowUp = function (d) {
  const m = (NX.state.meetings || []).filter(function (x) { return x.id === d.id; })[0];
  if (!m) return;
  const ids = m.participantIds || [];
  NX.modal({
    title: 'مهمة متابعة من الاجتماع',
    body: '<div class="form"><div class="field"><label>العنوان</label><input id="fuT" value="' + NX.attr('متابعة: ' + m.topic) + '"></div>' +
      '<div class="field"><label>الموظف</label><select id="fuEmp">' + NX.empOptions(ids[0] || '') + '</select></div></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="fuSave" type="button">إنشاء المهمة</button>',
    onMount: function (w) {
      w.querySelector('#fuSave').addEventListener('click', function () {
        const title = w.querySelector('#fuT').value.trim();
        const empId = w.querySelector('#fuEmp').value;
        if (!title || !empId) { NX.toast('العنوان والموظف مطلوبان', 'err'); return; }
        const t = { id: NX.uid('TSK'), title: title, description: 'متابعة من اجتماع: ' + m.topic, assigneeId: empId, status: 'assigned', priority: 'medium', progress: 0, createdAt: NX.now(), comments: [], history: [], sourceMeeting: m.id };
        NX.state.tasks.unshift(t);
        NX.log('أنشأ مهمة متابعة من اجتماع', 'task', t.id, title);
        NX.save(); NX.closeModal(); NX.go('tasks'); NX.toast('أُنشئت المهمة', 'ok');
      });
    }
  });
};

/* ============================ لوحة المتصدرين ============================ */
NX.register('leaderboard', {
  title: 'المتصدرون',
  render: function (p) {
    const f = NX.ui.tab.lb || (NX.ui.tab.lb = { range: 'all' });
    const days = f.range === 'week' ? 7 : f.range === 'month' ? 30 : 0;
    const since = days ? new Date(Date.now() - days * 864e5).toISOString() : '';
    const rows = NX.state.employees.map(function (e) {
      const tx = (NX.state.xpTx || []).filter(function (t) { return t.employeeId === e.id && (!since || String(t.ts || '') >= since); });
      const xpWindow = tx.reduce(function (a, t) { return a + Number(t.amount || 0); }, 0);
      const total = NX.empXp(e.id);
      const done = (NX.state.tasks || []).filter(function (t) { return t.assigneeId === e.id && t.status === 'completed'; }).length;
      return { e: e, xpWindow: xpWindow, total: total, done: done, l: NX.levelInfo(total) };
    }).sort(function (a, b) { return (days ? b.xpWindow - a.xpWindow : b.total - a.total) || b.done - a.done; });

    const anyXp = rows.some(function (r) { return r.xpWindow > 0 || r.total > 0; });
    let html = '<div class="page-head"><div><h1>المتصدرون</h1>' +
      '<div class="sub">الترتيب من الخبرة الموثّقة فقط · ' + (days ? ('آخر ' + days + ' يومًا') : 'كل الوقت') + '</div></div></div>';

    html += '<div class="row wrap mb">' +
      [['all', 'كل الوقت'], ['month', 'آخر 30 يومًا'], ['week', 'آخر 7 أيام']].map(function (o) {
        return '<button class="chip' + (f.range === o[0] ? ' on' : '') + '" data-act="lbRange" data-id="' + o[0] + '">' + o[1] + '</button>';
      }).join('') + '</div>';

    html += '<div class="card pad0">' + (anyXp ? '<table class="tbl tbl-cards"><thead><tr><th>#</th><th>الموظف</th><th>الخبرة في الفترة</th><th>الإجمالي</th><th>المستوى</th><th>مهام مكتملة</th></tr></thead><tbody>' +
      rows.map(function (r, i) {
        return '<tr class="clickable" data-act="openEmp" data-id="' + NX.attr(r.e.id) + '">' +
          '<td class="num" data-l="#">' + (i + 1) + '</td>' +
          '<td class="t-title">' + NX.personCell(r.e) + '</td>' +
          '<td class="num" data-l="خبرة الفترة"><strong>' + r.xpWindow + '</strong></td>' +
          '<td class="num" data-l="الإجمالي">' + r.total + '</td>' +
          '<td data-l="المستوى">L' + r.l.level + ' · ' + NX.esc(r.l.name) + '</td>' +
          '<td class="num" data-l="مكتملة">' + r.done + '</td></tr>';
      }).join('') + '</tbody></table>' : NX.empty('لا خبرة موثّقة بعد — لا يوجد متصدر بلا عمل مسجَّل')) + '</div>';

    html += '<div class="note mt">الترتيب من الخبرة الموثّقة فقط، ولا يُحتسب نشاط متكرر بلا مخرج. من ليس له عمل مسجَّل يظهر بصفر ولا يُرتَّب فوق من عمل.</div>';
    return html;
  }
});

NX.act.lbRange = function (d) {
  NX.ui.tab.lb = { range: d.id };
  NX.go('leaderboard');
};

/* ============================ إعلانات الشركة ============================ */
NX.NEWS_CATS = ['عام', 'تشغيلي', 'إنجاز', 'تنبيه'];

NX.register('news', {
  title: 'إعلانات الشركة',
  render: function () {
    const list = (NX.state.announcements || []).slice().sort(function (a, b) {
      if (!!b.pinned !== !!a.pinned) return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
      return String(b.ts || '').localeCompare(String(a.ts || ''));
    });
    let html = '<div class="page-head"><div><h1>إعلانات الشركة</h1>' +
      '<div class="sub">' + list.length + ' إعلانًا · يكتبها المالك أو المدير، ولا يُنشأ إعلان آليًا</div></div>' +
      '<div class="spacer"></div><button class="btn primary" data-act="newNews">+ إعلان</button></div>';

    html += (list.length ? list.map(function (n) {
      return '<div class="card mb"><div class="card-h"><h3>' + (n.pinned ? '📌 ' : '') + NX.esc(n.title) + '</h3><div class="spacer"></div>' +
        '<span class="badge-i b-normal">' + NX.esc(n.category || 'عام') + '</span></div>' +
        '<div class="xs muted">' + NX.esc(n.by || '') + ' · ' + NX.fmtDateTime(n.ts) + (n.editedAt ? ' · عُدّل ' + NX.fmtDateTime(n.editedAt) : '') + '</div>' +
        '<div class="small mt-s">' + NX.nl2br(NX.esc(n.body || '')) + '</div>' +
        '<div class="row mt-s"><button class="btn sm" data-act="editNews" data-id="' + NX.attr(n.id) + '">تعديل</button>' +
        '<button class="btn sm" data-act="pinNews" data-id="' + NX.attr(n.id) + '">' + (n.pinned ? 'إلغاء التثبيت' : 'تثبيت') + '</button>' +
        '<button class="btn sm danger" data-act="delNews" data-id="' + NX.attr(n.id) + '">حذف</button></div></div>';
    }).join('') : NX.empty('لا إعلانات بعد — لا يُنشأ إعلان وهمي لعرض الشاشة')) + '</div>';
    return html;
  }
});

NX.act.newNews = function () {
  NX.modal({
    title: 'إعلان جديد',
    body: '<div class="form"><div class="field"><label>العنوان</label><input id="nwT"></div>' +
      '<div class="field"><label>النص</label><textarea id="nwB" rows="4"></textarea></div>' +
      '<div class="field"><label>التصنيف</label><select id="nwC">' + NX.NEWS_CATS.map(function (c) { return '<option>' + NX.esc(c) + '</option>'; }).join('') + '</select></div>' +
      '<label class="chk"><input type="checkbox" id="nwP"> تثبيت في الأعلى</label></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="nwSave" type="button">نشر</button>',
    onMount: function (w) {
      w.querySelector('#nwSave').addEventListener('click', function () {
        const t = w.querySelector('#nwT').value.trim();
        if (!t) { NX.toast('العنوان مطلوب', 'err'); return; }
        const n = { id: NX.uid('nws'), title: t, body: w.querySelector('#nwB').value.trim(), category: w.querySelector('#nwC').value, pinned: w.querySelector('#nwP').checked, ts: NX.now(), by: NX.actorName() };
        NX.state.announcements.unshift(n);
        NX.log('نشر إعلانًا', 'news', n.id, t);
        NX.save(); NX.closeModal(); NX.go('news'); NX.toast('نُشر الإعلان', 'ok');
      });
    }
  });
};

NX.act.editNews = function (d) {
  const n = (NX.state.announcements || []).filter(function (x) { return x.id === d.id; })[0];
  if (!n) return;
  NX.modal({
    title: 'تعديل الإعلان',
    body: '<div class="form"><div class="field"><label>العنوان</label><input id="nwT" value="' + NX.attr(n.title) + '"></div>' +
      '<div class="field"><label>النص</label><textarea id="nwB" rows="4">' + NX.esc(n.body || '') + '</textarea></div></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="nwSave" type="button">حفظ</button>',
    onMount: function (w) {
      w.querySelector('#nwSave').addEventListener('click', function () {
        n.title = w.querySelector('#nwT').value.trim() || n.title;
        n.body = w.querySelector('#nwB').value.trim();
        n.editedAt = NX.now();
        NX.log('عدّل إعلانًا', 'news', n.id, n.title);
        NX.save(); NX.closeModal(); NX.go('news'); NX.toast('حُفظ التعديل', 'ok');
      });
    }
  });
};

NX.act.pinNews = function (d) {
  const n = (NX.state.announcements || []).filter(function (x) { return x.id === d.id; })[0];
  if (!n) return;
  n.pinned = !n.pinned;
  NX.save(); NX.go('news');
};

NX.act.delNews = function (d) {
  const n = (NX.state.announcements || []).filter(function (x) { return x.id === d.id; })[0];
  if (!n) return;
  NX.confirm && NX.confirm('حذف الإعلان: ' + n.title + '؟', function () {
    NX.state.announcements = NX.state.announcements.filter(function (x) { return x.id !== d.id; });
    NX.log('حذف إعلانًا', 'news', n.id, n.title);
    NX.save(); NX.go('news'); NX.toast('حُذف الإعلان', 'ok');
  });
};
