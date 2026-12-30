/* ============================================================
   NEXUS OFFICE — الشاشات (ب): تفاصيل المهمة ومحرّك سير العمل
   ============================================================ */

NX.taskModalTab = 'details';

NX.act = NX.act || {};

NX.openTaskModal = function (id, tab) {
  const t = NX.taskById(id);
  if (!t) return;
  NX.taskModalTab = tab || 'details';
  NX.renderTaskModal(id);
};

/* حالة المخرج الآلي: أربع حالات لا تُخلط، وأهمها أن مراجعة النموذج ليست اعتمادًا بشريًا */
NX.aiState = function (t) {
  const ico = {
    spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6.3 6.3l2.8 2.8M14.9 14.9l2.8 2.8M17.7 6.3l-2.8 2.8M9.1 14.9l-2.8 2.8"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>'
  };
  const approved = (t.reviews || []).filter(function (r) { return r.decision === 'approved'; })[0];
  const by = approved && approved.byId === 'director' ? 'المدير' : 'المالك';
  const base = (t.createdByName || 'موظف') + (t.aiModel ? ' · نموذج ' + t.aiModel : '') +
    (t.createdAt ? ' · ' + NX.fmtDate(t.createdAt) : '') + (t.aiRunId ? ' · تشغيل ' + t.aiRunId : '');
  if (approved || t.status === 'completed') {
    return { cls: 's-approved', icon: ico.check,
      title: 'اعتمده ' + by + ' — اعتماد بشري',
      sub: base + (approved && approved.byName ? ' · اعتماد: ' + approved.byName : '') };
  }
  if (t.aiRole === 'review') {
    return { cls: 's-reviewed', icon: ico.eye,
      title: 'راجعه نموذج آخر — وليس اعتمادًا',
      sub: base + ' · مراجعة نموذجية لا تُعدّ موافقة بشرية ولا اعتمادًا' };
  }
  return { cls: 's-produced', icon: ico.spark,
    title: 'أنتج نموذج — بانتظار قرارك',
    sub: base + ' · لم يُحرَّر بشريًا' };
};

NX.renderTaskModal = function (id) {
  const t = NX.taskById(id);
  if (!t) return;
  const tab = NX.taskModalTab;
  const emp = NX.personById(t.assigneeId);
  const prj = NX.projectById(t.projectId);

  const tabs = [
    ['details', 'التفاصيل'], ['comments', 'التعليقات (' + t.comments.length + ')'],
    ['work', 'المخرجات والأدلة (' + (t.deliverables.length + t.evidence.length) + ')'],
    ['reviews', 'سجل المراجعات (' + t.reviews.length + ')']
  ];

  let body = '<div class="row" style="margin-bottom:10px">' + NX.statusBadge(t.status) + NX.priorityBadge(t.priority) +
    '<span class="mono xs">' + NX.esc(t.id) + '</span>' +
    (NX.isOverdue(t) ? '<span class="badge-i b-critical">متأخرة</span>' : '') + '</div>';
  if (t.source === 'ai_employee') {
    const st = NX.aiState(t);
    body += '<div class="ai-state ' + st.cls + '"><span class="ai-ico">' + st.icon + '</span>' +
      '<span class="ai-txt"><b>' + NX.esc(st.title) + '</b><i>' + NX.esc(st.sub) + '</i></span></div>';
  }
  body += '<div class="tabs">' + tabs.map(function (x) {
    return '<button class="tab ' + (tab === x[0] ? 'active' : '') + '" data-act="taskTab" data-id="' + NX.attr(id) + '" data-tab="' + x[0] + '" type="button">' + NX.esc(x[1]) + '</button>';
  }).join('') + '</div>';

  if (tab === 'details') {
    body += '<div class="grid g-2-1">' +
      '<div><h3 style="font-size:15px;color:var(--navy);margin-bottom:6px">' + NX.esc(t.title) + '</h3>' +
      '<p class="small" style="white-space:pre-wrap">' + NX.esc(t.description || 'بدون وصف') + '</p>' +
      (t.expectedDeliverables ? '<div class="mt-s"><strong class="small">المخرجات المتوقعة:</strong><div class="small muted" style="white-space:pre-wrap">' + NX.esc(t.expectedDeliverables) + '</div></div>' : '') +
      (t.resources ? '<div class="mt-s"><strong class="small">الموارد المطلوبة:</strong><div class="small muted">' + NX.esc(t.resources) + '</div></div>' : '') +
      '</div>' +
      '<div><div class="kv">' +
      '<dt>الموظف</dt><dd>' + NX.esc(emp ? emp.name : 'غير مُسند') + '</dd>' +
      '<dt>المشروع</dt><dd>' + NX.esc(prj ? prj.title : '—') + '</dd>' +
      '<dt>أُنشئت</dt><dd>' + NX.fmtDate(t.createdAt) + '</dd>' +
      '<dt>البداية</dt><dd>' + NX.fmtDate(t.startDate) + '</dd>' +
      '<dt>الموعد النهائي</dt><dd>' + NX.fmtDate(t.deadline) + '</dd>' +
      '<dt>التقدّم</dt><dd>' + t.progress + '%</dd>' +
      '<dt>أنشأها</dt><dd>' + NX.esc(t.createdByName || '—') + '</dd>' +
      '</div><div class="mt-s">' + NX.progressBar(t.progress) + '</div></div></div>';

    body += '<div class="divider"></div><div class="card-h"><h3>إجراءات المدير</h3></div><div class="row">';
    body += '<select id="tStatus" class="btn" style="padding:8px 10px">' + NX.optionList(NX.TASK_STATUSES, t.status) + '</select>' +
      '<button class="btn" data-act="taskSetStatus" data-id="' + NX.attr(id) + '">تحديث الحالة</button>';
    body += '<button class="btn" data-act="taskProgress" data-id="' + NX.attr(id) + '">تحديث التقدّم</button>' +
      '<button class="btn" data-act="taskDeadline" data-id="' + NX.attr(id) + '">موعد نهائي جديد</button>' +
      '<button class="btn" data-act="taskAssign" data-id="' + NX.attr(id) + '">إعادة إسناد</button>';
    if (t.status === 'under_review' || t.status === 'in_progress' || t.status === 'rejected') {
      body += '<button class="btn ok" data-act="taskApprove" data-id="' + NX.attr(id) + '">اعتماد</button>';
    }
    body += '<button class="btn danger" data-act="taskReject" data-id="' + NX.attr(id) + '">رفض وطلب تصحيح</button>';
    body += '</div>';

    body += '<div class="divider"></div><div class="small muted">سجل التغييرات</div><div class="tl mt-s">' +
      t.history.slice().reverse().slice(0, 10).map(function (h) {
        return '<div class="tl-item"><div class="tl-t">' + NX.esc(h.action) + '</div>' +
          '<div class="tl-m">' + NX.esc(h.by) + ' · ' + NX.fmtDateTime(h.ts) + (h.note ? ' · ' + NX.esc(h.note) : '') + '</div></div>';
      }).join('') + '</div>';
  }

  if (tab === 'comments') {
    body += (t.comments.length ? '<div style="display:grid;gap:8px">' + t.comments.map(function (c) {
      return '<div class="msg them" style="max-width:100%;align-self:stretch">' +
        '<div class="m-meta">' + NX.esc(c.byName) + ' · ' + NX.fmtDateTime(c.ts) + '</div>' + NX.nl2br(c.text) + '</div>';
    }).join('') + '</div>' : NX.empty('لا تعليقات بعد')) +
      '<div class="mt"><div class="field"><label>تعليق جديد</label><textarea id="tComment" placeholder="اكتب ملاحظة أو تحديثًا…"></textarea></div>' +
      '<button class="btn primary mt-s" data-act="taskComment" data-id="' + NX.attr(id) + '">إضافة تعليق</button></div>';
  }

  if (tab === 'work') {
    body += '<div class="card-h"><h3>المخرجات المسلّمة</h3></div>';
    body += (t.deliverables.length ? '<table class="tbl"><thead><tr><th>المخرج</th><th>الرابط/المرجع</th><th>ملاحظة</th><th>التاريخ</th></tr></thead><tbody>' +
      t.deliverables.map(function (d) {
        return '<tr><td>' + NX.esc(d.name) + '</td><td class="mono small">' + (d.url ? '<a href="' + NX.attr(d.url) + '" target="_blank" rel="noopener">' + NX.esc(d.url) + '</a>' : '—') + '</td>' +
          '<td class="small">' + NX.esc(d.note || '') + '</td><td class="small">' + NX.fmtDate(d.ts) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<div class="small muted">لم تُسجّل مخرجات بعد.</div>');
    body += '<div class="row mt-s"><button class="btn sm" data-act="taskAddDeliverable" data-id="' + NX.attr(id) + '">+ تسجيل مخرج</button></div>';

    body += '<div class="divider"></div><div class="card-h"><h3>الأدلة</h3></div>';
    body += (t.evidence.length ? '<div class="tl">' + t.evidence.map(function (e) {
      return '<div class="tl-item ok"><div class="tl-t">' + NX.esc(e.text) + '</div>' +
        '<div class="tl-m">' + NX.esc(e.byName) + ' · ' + NX.fmtDateTime(e.ts) +
        (e.link ? ' · <a href="' + NX.attr(e.link) + '" target="_blank" rel="noopener">المصدر</a>' : '') + '</div></div>';
    }).join('') + '</div>' : '<div class="small muted">لا أدلة مسجّلة. الاعتماد بدون دليل غير مسموح.</div>');
    body += '<div class="row mt-s"><button class="btn sm" data-act="taskAddEvidence" data-id="' + NX.attr(id) + '">+ إضافة دليل</button></div>';
  }

  if (tab === 'reviews') {
    body += (t.reviews.length ? '<div class="tl">' + t.reviews.slice().reverse().map(function (r) {
      const ok = r.decision === 'approved';
      return '<div class="tl-item ' + (ok ? 'ok' : 'rej') + '"><div class="tl-t">' + (ok ? 'اعتماد' : 'رفض وطلب تصحيح') +
        ' · ' + NX.esc(r.byName) + '</div><div class="tl-m">' + NX.fmtDateTime(r.ts) + '</div>' +
        (r.reason ? '<div class="small mt-s"><strong>السبب:</strong> ' + NX.esc(r.reason) + '</div>' : '') +
        (r.corrections ? '<div class="small"><strong>التصحيحات المطلوبة:</strong> ' + NX.esc(r.corrections) + '</div>' : '') +
        (r.newDeadline ? '<div class="small"><strong>موعد جديد:</strong> ' + NX.fmtDate(r.newDeadline) + '</div>' : '') +
        (r.recommendation ? '<div class="small"><strong>توصية المدير:</strong> ' + NX.esc(r.recommendation) + '</div>' : '') +
        '</div>';
    }).join('') + '</div>' : NX.empty('لا مراجعات بعد')) +
      '<div class="note small mt-s">كل رفض يُسجَّل هنا ويظهر للمالك في «الموافقات» وسجل النشاط. إشعار البريد للمالك غير متصل في هذه المرحلة، فالإشعار داخل التطبيق هو القناة الفعلية.</div>';
  }

  NX.modal({
    title: 'مهمة ' + t.id, body: body, wide: true, replace: true,
    footer: '<button class="btn" data-close="1" type="button">إغلاق</button>'
  });
};

/* ---------- إجراءات المهمة ---------- */
NX.act.taskTab = function (d) { NX.taskModalTab = d.tab; NX.renderTaskModal(d.id); };

NX.act.openTask = function (d) { NX.openTaskModal(d.id); };

NX.act.taskSetStatus = function (d, el, ev) {
  const t = NX.taskById(d.id);
  const sel = document.getElementById('tStatus');
  const val = sel ? sel.value : null;
  if (!t || !val) return;
  const label = (NX.TASK_STATUSES.filter(function (s) { return s.key === val; })[0] || {}).label;
  t.status = val;
  if (val === 'completed') { t.progress = 100; t.completedAt = t.completedAt || NX.now(); }
  t.history.push({ ts: NX.now(), by: NX.actorName(), action: 'تغيير الحالة إلى ' + label });
  NX.log('حدّث حالة مهمة إلى ' + label, 'task', t.id, t.title);
  NX.save(); NX.renderTaskModal(t.id); NX.toast('تم تحديث الحالة إلى ' + label, 'ok');
};

NX.act.taskProgress = function (d) {
  const t = NX.taskById(d.id); if (!t) return;
  NX.modal({
    title: 'تحديث نسبة التقدّم',
    body: '<div class="field"><label>النسبة الحالية ' + t.progress + '% — النسبة الجديدة</label>' +
      '<input type="range" id="progRange" min="0" max="100" step="5" value="' + t.progress + '" oninput="document.getElementById(\'progVal\').textContent=this.value+\'%\'">' +
      '<div id="progVal" class="small muted">' + t.progress + '%</div></div>' +
      '<div class="field"><label>ملاحظة (اختياري)</label><input id="progNote" placeholder="ما الذي تحقّق؟"></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button>' +
      '<button class="btn primary right" id="progSave" type="button">حفظ</button>',
    onMount: function (w) {
      w.querySelector('#progSave').addEventListener('click', function () {
        const v = Number(w.querySelector('#progRange').value);
        const note = w.querySelector('#progNote').value.trim();
        t.progress = v;
        t.history.push({ ts: NX.now(), by: NX.actorName(), action: 'تحديث التقدّم إلى ' + v + '%', note: note });
        if (v >= 100 && t.status !== 'completed') { t.status = 'under_review'; }
        NX.log('حدّث تقدّم مهمة إلى ' + v + '%', 'task', t.id, note);
        NX.save(); NX.closeModal(); NX.renderTaskModal(t.id); NX.toast('تم تحديث التقدّم', 'ok');
      });
    }
  });
};

NX.act.taskDeadline = function (d) {
  const t = NX.taskById(d.id); if (!t) return;
  NX.modal({
    title: 'تحديد موعد نهائي جديد',
    body: '<div class="field"><label>الموعد الحالي</label><input value="' + NX.attr(NX.fmtDate(t.deadline)) + '" disabled></div>' +
      '<div class="field"><label>الموعد الجديد</label><input type="date" id="ndl" value="' + NX.attr(t.deadline || NX.today()) + '"></div>' +
      '<div class="field"><label>سبب التمديد</label><input id="ndlWhy" placeholder="سبب تغيير الموعد"></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="ndlSave" type="button">حفظ</button>',
    onMount: function (w) {
      w.querySelector('#ndlSave').addEventListener('click', function () {
        const v = w.querySelector('#ndl').value;
        const why = w.querySelector('#ndlWhy').value.trim();
        if (!v) { NX.toast('حدّد تاريخًا', 'err'); return; }
        const old = t.deadline;
        t.deadline = v;
        t.history.push({ ts: NX.now(), by: NX.actorName(), action: 'موعد نهائي جديد ' + NX.fmtDate(v), note: why });
        NX.log('غيّر الموعد النهائي', 'task', t.id, (old || '—') + ' → ' + v + (why ? ' · ' + why : ''));
        NX.notify('deadline', 'تغيّر موعد مهمة', t.title + ' — الموعد الجديد ' + NX.fmtDate(v), { screen: 'tasks', id: t.id });
        NX.save(); NX.closeModal(); NX.renderTaskModal(t.id); NX.toast('تم تحديث الموعد', 'ok');
      });
    }
  });
};

NX.act.taskAssign = function (d) {
  const t = NX.taskById(d.id); if (!t) return;
  NX.modal({
    title: 'إعادة إسناد المهمة',
    body: '<div class="field"><label>الموظف</label><select id="reAssign">' + NX.empOptions(t.assigneeId) + '</select></div>' +
      '<div class="field"><label>سبب التغيير</label><input id="reWhy" placeholder="لماذا تتغير المسؤولية؟"></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="reSave" type="button">حفظ</button>',
    onMount: function (w) {
      w.querySelector('#reSave').addEventListener('click', function () {
        const v = w.querySelector('#reAssign').value;
        const why = w.querySelector('#reWhy').value.trim();
        const from = NX.personById(t.assigneeId);
        const to = NX.personById(v);
        t.assigneeId = v;
        if (t.status === 'pending' && v) t.status = 'assigned';
        t.history.push({ ts: NX.now(), by: NX.actorName(), action: 'إعادة إسناد إلى ' + (to ? to.name : 'بدون'), note: why });
        NX.log('أعاد إسناد مهمة', 'task', t.id, (from ? from.name : '—') + ' → ' + (to ? to.name : '—'));
        NX.notify('task', 'تغيّر المسؤول عن مهمة', t.title + ' → ' + (to ? to.name : 'بدون'), { screen: 'tasks', id: t.id });
        NX.save(); NX.closeModal(); NX.renderTaskModal(t.id);
      });
    }
  });
};

NX.act.taskComment = function (d) {
  const t = NX.taskById(d.id); const el = document.getElementById('tComment');
  if (!t || !el) return;
  const text = el.value.trim();
  if (!text) { NX.toast('اكتب التعليق أولًا', 'err'); return; }
  t.comments.push({ id: NX.uid('cmt'), byId: NX.actorId(), byName: NX.actorName(), role: NX.ui.role, ts: NX.now(), text: text });
  t.history.push({ ts: NX.now(), by: NX.actorName(), action: 'تعليق' });
  NX.log('أضاف تعليقًا على مهمة', 'task', t.id, text.slice(0, 120));
  NX.save(); NX.renderTaskModal(t.id); NX.toast('تمت إضافة التعليق', 'ok');
};

NX.act.taskAddDeliverable = function (d) {
  const t = NX.taskById(d.id); if (!t) return;
  NX.modal({
    title: 'تسجيل مخرج',
    body: '<div class="form">' +
      '<div class="field"><label>اسم المخرج *</label><input id="dlName" placeholder="مثال: تقرير أدوات — 12 أداة"></div>' +
      '<div class="field"><label>الرابط أو المرجع</label><input id="dlUrl" placeholder="https://… أو رقم/مسار الملف"></div>' +
      '<div class="field"><label>ملاحظة</label><textarea id="dlNote" placeholder="وصف قصير لما تم"></textarea></div>' +
      '</div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="dlSave" type="button">حفظ</button>',
    onMount: function (w) {
      w.querySelector('#dlSave').addEventListener('click', function () {
        const name = w.querySelector('#dlName').value.trim();
        if (!name) { NX.toast('اسم المخرج مطلوب', 'err'); return; }
        t.deliverables.push({ id: NX.uid('dlv'), name: name, url: w.querySelector('#dlUrl').value.trim(), note: w.querySelector('#dlNote').value.trim(), ts: NX.now(), byName: NX.actorName() });
        t.history.push({ ts: NX.now(), by: NX.actorName(), action: 'تسجيل مخرج: ' + name });
        NX.log('سجّل مخرجًا', 'task', t.id, name);
        NX.save(); NX.closeModal(); NX.renderTaskModal(t.id); NX.toast('تم تسجيل المخرج', 'ok');
      });
    }
  });
};

NX.act.taskAddEvidence = function (d) {
  const t = NX.taskById(d.id); if (!t) return;
  NX.modal({
    title: 'إضافة دليل',
    body: '<div class="note small">الدليل هو ما يثبت أن العمل تم فعلًا: رابط مصدر، ملف، رقم، أو سجل. الخبرة لا تُمنح إلا على إنجاز له دليل.</div>' +
      '<div class="form mt-s"><div class="field"><label>وصف الدليل *</label><input id="evText" placeholder="مثال: تم اختبار الأداة وتوثيق الخطة المجانية"></div>' +
      '<div class="field"><label>رابط المصدر</label><input id="evLink" placeholder="https://…"></div></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="evSave" type="button">حفظ</button>',
    onMount: function (w) {
      w.querySelector('#evSave').addEventListener('click', function () {
        const text = w.querySelector('#evText').value.trim();
        if (!text) { NX.toast('وصف الدليل مطلوب', 'err'); return; }
        t.evidence.push({ id: NX.uid('ev'), text: text, link: w.querySelector('#evLink').value.trim(), byName: NX.actorName(), ts: NX.now() });
        t.history.push({ ts: NX.now(), by: NX.actorName(), action: 'إضافة دليل' });
        NX.log('أضاف دليلًا', 'task', t.id, text.slice(0, 100));
        NX.save(); NX.closeModal(); NX.renderTaskModal(t.id); NX.toast('تم إضافة الدليل', 'ok');
      });
    }
  });
};

NX.act.taskApprove = function (d) {
  const t = NX.taskById(d.id); if (!t) return;
  const emp = NX.personById(t.assigneeId);
  NX.modal({
    title: 'اعتماد المهمة ' + t.id,
    body: '<div class="note ' + (t.evidence.length ? 'ok' : 'warn') + '">' +
      (t.evidence.length ? 'المهمة تحتوي ' + t.evidence.length + ' دليلًا مسجّلًا.' : 'لا يوجد دليل مسجّل على هذه المهمة. يمكن الاعتماد، لكن منح الخبرة يتطلب دليلًا.') + '</div>' +
      '<div class="form mt-s"><div class="field"><label>ملاحظة الاعتماد</label><textarea id="apNote" placeholder="ما الذي استوفى المعايير؟"></textarea></div>' +
      '<div class="field"><label>منح خبرة XP على هذا الإنجاز</label>' +
      '<div class="row"><select id="apCrit" style="flex:1">' + NX.state.settings.xpCriteria.map(function (c) {
        return '<option value="' + NX.attr(c.key) + '">' + NX.esc(c.label) + ' (' + c.points + ' نقطة)</option>';
      }).join('') + '</select><input id="apPts" type="number" min="0" max="200" value="' + (emp ? 20 : 0) + '" style="width:90px"></div>' +
      '<div class="hint">XP تُسجَّل كمعاملة مرتبطة بهذه المهمة كدليل. اتركها صفرًا إذا لم يكن هناك دليل.</div></div></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button>' +
      '<button class="btn ok right" id="apSave" type="button">اعتماد</button>',
    onMount: function (w) {
      w.querySelector('#apSave').addEventListener('click', function () {
        const note = w.querySelector('#apNote').value.trim();
        const pts = Number(w.querySelector('#apPts').value) || 0;
        const crit = w.querySelector('#apCrit').value;
        t.status = 'completed'; t.progress = 100; t.completedAt = NX.now();
        t.reviews.push({ ts: NX.now(), decision: 'approved', byId: NX.actorId(), byName: NX.actorName(), reason: note });
        t.history.push({ ts: NX.now(), by: NX.actorName(), action: 'اعتماد المهمة', note: note });
        NX.log('اعتمد مهمة', 'task', t.id, t.title);
        if (emp && pts > 0) {
          if (!t.evidence.length && NX.state.settings.requireEvidenceForXp) {
            NX.toast('لم تُمنح الخبرة: لا يوجد دليل مسجّل', 'warn');
          } else {
            NX.addXp(emp.id, pts, 'اعتماد مهمة: ' + t.title, crit, t.id);
          }
        }
        NX.notify('task', 'اعتُمدت مهمة', t.id + ' — ' + t.title, { screen: 'tasks', id: t.id });
        if (t.projectId) NX.recalcProject(t.projectId);
        NX.save(); NX.closeModal(); NX.renderTaskModal(t.id); NX.toast('تم اعتماد المهمة', 'ok');
      });
    }
  });
};

NX.act.taskReject = function (d) {
  const t = NX.taskById(d.id); if (!t) return;
  const emp = NX.personById(t.assigneeId);
  NX.modal({
    title: 'رفض المهمة وطلب تصحيح',
    body: '<div class="note warn small">الرفض يُسجَّل باسم من قام به، ويظهر للمالك في «الموافقات» وسجل النشاط، ويُنشئ إشعارًا. إشعار البريد غير متصل في هذه المرحلة.</div>' +
      '<div class="form mt-s">' +
      '<div class="field"><label>سبب الرفض *</label><textarea id="rjReason" placeholder="لماذا لا يستوفي العمل المعايير؟"></textarea></div>' +
      '<div class="field"><label>الأخطاء المحددة</label><textarea id="rjErrors" placeholder="نقاط محددة"></textarea></div>' +
      '<div class="field"><label>التصحيحات المطلوبة *</label><textarea id="rjFix" placeholder="ما يجب تعديله بالضبط"></textarea></div>' +
      '<div class="field"><label>موعد نهائي جديد</label><input type="date" id="rjDate" value="' + NX.attr(t.deadline || NX.today()) + '"></div>' +
      '<div class="field"><label>توصية المدير</label><input id="rjRec" placeholder="مثال: إعادة البحث بمصادر أحدث"></div>' +
      '</div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn danger right" id="rjSave" type="button">تأكيد الرفض</button>',
    onMount: function (w) {
      w.querySelector('#rjSave').addEventListener('click', function () {
        const reason = w.querySelector('#rjReason').value.trim();
        const fix = w.querySelector('#rjFix').value.trim();
        if (!reason || !fix) { NX.toast('سبب الرفض والتصحيحات المطلوبة إلزاميان', 'err'); return; }
        const errors = w.querySelector('#rjErrors').value.trim();
        const nd = w.querySelector('#rjDate').value;
        const rec = w.querySelector('#rjRec').value.trim();
        t.status = 'rejected';
        t.reviews.push({
          ts: NX.now(), decision: 'rejected', byId: NX.actorId(), byName: NX.actorName(),
          reason: reason, errors: errors, corrections: fix, newDeadline: nd, recommendation: rec
        });
        if (nd) t.deadline = nd;
        t.history.push({ ts: NX.now(), by: NX.actorName(), action: 'رفض وطلب تصحيح', note: reason });
        NX.log('رفض مهمة', 'task', t.id, reason);
        NX.state.approvals.unshift({
          id: NX.uid('apr'), type: 'rejection', ts: NX.now(), status: 'pending',
          title: 'رفض مهمة ' + t.id + ' — ' + t.title,
          employeeName: emp ? emp.name : '—',
          taskId: t.id,
          reason: reason, errors: errors, corrections: fix, newDeadline: nd, recommendation: rec,
          emailStatus: 'not_connected',
          note: 'إشعار البريد للمالك غير متصل؛ هذا السجل هو الإشعار.'
        });
        NX.notify('rejection', 'رفض مهمة: ' + t.title, 'الموظف: ' + (emp ? emp.name : '—') + ' — السبب: ' + reason, { screen: 'approvals' });
        NX.save(); NX.closeModal(); NX.renderTaskModal(t.id); NX.toast('تم تسجيل الرفض وإشعار المالك', 'warn');
      });
    }
  });
};

NX.addXp = function (employeeId, amount, reason, criterion, evidenceRef) {
  if (!employeeId || !amount) return null;
  const tx = {
    id: NX.uid('xp'), employeeId: employeeId, amount: Number(amount), reason: reason,
    criterion: criterion || '', evidenceType: evidenceRef ? 'record' : 'none',
    evidenceRef: evidenceRef || '', awardedBy: NX.actorName(), awardedById: NX.actorId(), ts: NX.now()
  };
  NX.state.xpTx.push(tx);
  NX.recalcLevel(employeeId);
  NX.log('منح خبرة ' + amount + ' XP', 'employee', employeeId, reason);
  NX.save();
  return tx;
};
