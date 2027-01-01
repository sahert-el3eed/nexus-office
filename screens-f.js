/* ============================================================
   NEXUS OFFICE — الشاشات (و): الموافقات، سجل النشاط، الإعدادات، مراحل قادمة
   ============================================================ */

/* ============================ الموافقات ============================ */
NX.register('approvals', {
  title: 'الموافقات',
  render: function () {
    const promos = NX.state.promotions.filter(function (p) { return p.status === 'pending'; });
    const apps = NX.state.approvals.filter(function (a) { return a.status === 'pending'; });
    const decisions = NX.state.approvals.filter(function (a) { return a.status !== 'pending'; });

    let html = '<div class="page-head"><div><h1>مركز الموافقات</h1>' +
      '<div class="sub">كل ما يحتاج قرارك: ترقيات، رفض مهام، وقرارات إدارية</div></div></div>';

    html += '<div class="grid g4 mb">' +
      NX.kpi('ترقيات معلّقة', promos.length, 'تحتاج موافقتك', promos.length ? 'warn' : '') +
      NX.kpi('سجلات معلّقة', apps.length, 'رفض مهام وقرارات', apps.length ? 'warn' : '') +
      NX.kpi('قرارات سابقة', decisions.length, 'محفوظة') +
      NX.kpi('مهام تحت المراجعة', NX.state.tasks.filter(function (t) { return t.status === 'under_review'; }).length, 'لدى المدير') + '</div>';

    html += '<div class="card mb"><div class="card-h"><h3>توصيات الترقية</h3></div>' +
      (promos.length ? promos.map(function (p) {
        const e = NX.personById(p.employeeId);
        return '<div class="kb-item" style="margin-bottom:8px"><div class="row"><strong>' + NX.esc(e ? e.name : '—') + '</strong>' +
          '<span class="badge-i b-violet">L' + p.fromLevel + ' → L' + p.toLevel + '</span>' +
          '<span class="right small muted">' + p.xp + ' XP</span></div>' +
          '<div class="small mt-s"><strong>الأسباب:</strong> ' + NX.esc(p.reasons || '—') + '</div>' +
          (p.achievements ? '<div class="small"><strong>الإنجازات الموثّقة:</strong> ' + NX.esc(p.achievements) + '</div>' : '') +
          '<div class="row mt-s"><button class="btn ok sm" data-act="decidePromo" data-id="' + NX.attr(p.id) + '">مراجعة واتخاذ قرار</button></div></div>';
      }).join('') : '<div class="small muted">لا توصيات ترقية معلّقة.</div>') + '</div>';

    html += '<div class="card"><div class="card-h"><h3>سجلات تحتاج انتباهك</h3></div>' +
      (apps.length ? apps.map(function (a) {
        return '<div class="kb-item" style="margin-bottom:8px"><div class="row"><strong class="small">' + NX.esc(a.title) + '</strong>' +
          '<span class="badge-i ' + (a.type === 'rejection' ? 'b-critical' : 'b-under_review') + '">' + (a.type === 'rejection' ? 'رفض مهمة' : 'قرار') + '</span>' +
          '<span class="right xs muted">' + NX.fmtDateTime(a.ts) + '</span></div>' +
          (a.employeeName ? '<div class="xs muted">الموظف: ' + NX.esc(a.employeeName) + '</div>' : '') +
          (a.reason ? '<div class="small mt-s"><strong>السبب:</strong> ' + NX.esc(a.reason) + '</div>' : '') +
          (a.corrections ? '<div class="small"><strong>التصحيحات:</strong> ' + NX.esc(a.corrections) + '</div>' : '') +
          (a.newDeadline ? '<div class="small"><strong>موعد جديد:</strong> ' + NX.fmtDate(a.newDeadline) + '</div>' : '') +
          '<div class="row mt-s"><button class="btn sm" data-act="ackApproval" data-id="' + NX.attr(a.id) + '">تم الاطلاع</button>' +
          (a.taskId ? '<button class="btn sm" data-act="openTask" data-id="' + NX.attr(a.taskId) + '">فتح المهمة</button>' : '') + '</div>' +
          '<div class="xs muted mt-s">إشعار البريد: غير متصل — هذا السجل هو الإشعار.</div></div>';
      }).join('') : '<div class="small muted">لا سجلات معلّقة.</div>') + '</div>';

    if (decisions.length) {
      html += '<div class="card mt"><div class="card-h"><h3>قرارات سابقة</h3></div><table class="tbl"><thead><tr><th>السجل</th><th>النوع</th><th>القرار</th><th>التاريخ</th></tr></thead><tbody>' +
        decisions.map(function (a) {
          return '<tr><td class="small">' + NX.esc(a.title) + '</td><td class="small">' + NX.esc(a.type) + '</td>' +
            '<td class="small">' + NX.esc(a.decisionNote || a.status) + '</td><td class="small">' + NX.fmtDate(a.decidedAt || a.ts) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    return html;
  }
});

/* قرار على ترشيح المدير: فعل صريح من المالك، ولا يغيّر خبرة ولا دورًا */
/* الموافقة على ترشيح: تُطبَّق فقط إن قرّر المالك. المستوى محسوب من XP ولا يُمنح بقرار،
   وأي تغيير في المسمّى يكتبه المالك هنا ويُسجَّل في سجل النشاط باسمه. */
NX.act.decideNomination = function (d) {
  const a = NX.state.approvals.filter(function (x) { return x.id === d.id; })[0];
  if (!a) return;
  if (d.d === 'approved') {
    const e = NX.personById(a.employeeId);
    NX.modal({
      title: 'موافقتك على الترشيح — ' + (e ? e.name : ''),
      body: '<div class="kv"><dt>الموظف</dt><dd>' + NX.esc(e ? e.name : '—') + '</dd>' +
        '<dt>الخبرة الموثّقة</dt><dd>' + (a.xpAt || NX.empXp(a.employeeId)) + ' XP</dd>' +
        '<dt>المستوى الآن</dt><dd>L' + NX.levelInfo(NX.empXp(a.employeeId)).level + ' — ' + NX.esc(NX.levelInfo(NX.empXp(a.employeeId)).name) + '</dd>' +
        '<dt>سبب الترشيح</dt><dd>' + NX.esc(a.reason || '—') + '</dd></div>' +
        '<div class="note small mt-s">المستوى يُحسب من الخبرة الموثّقة ولا يُمنح بقرار. موافقتك تسجّل القرار، ويمكنها تغيير المسمّى الوظيفي إن كتبته.</div>' +
        '<div class="field mt-s"><label>المسمّى الوظيفي الجديد (اختياري)</label><input id="nomTitle" placeholder="' + NX.attr(e ? e.position : '') + '"></div>',
      footer: '<button class="btn" data-close="1" type="button">إلغاء</button>' +
        '<button class="btn ok" id="nomOk" type="button">أوافق وأسجّل</button>'
    });
    const ok = document.getElementById('nomOk');
    if (ok) ok.onclick = function () {
      const t = document.getElementById('nomTitle');
      const title = t ? String(t.value || '').trim() : '';
      NX.closeModal && NX.closeModal();
      NX.applyNomination(a, 'approved', title);
    };
    return;
  }
  NX.applyNomination(a, 'rejected', '');
};

NX.applyNomination = function (a, decision, newTitle) {
  if (!a) return;
  const e = NX.personById(a.employeeId);
  a.status = decision;
  a.decision = decision;
  a.decidedAt = NX.now();
  a.decisionNote = decision === 'approved' ? 'وافق المالك على الترشيح' : 'رفض المالك الترشيح';
  a.decidedBy = NX.actorName();
  NX.state.director = NX.state.director || {};
  if (decision === 'approved' && newTitle && e) {
    a.titleBefore = e.position || '';
    a.titleAfter = newTitle;
    e.position = newTitle;
    e.updatedAt = NX.now();
    NX.log('غيّر المسمّى الوظيفي بعد موافقة', 'employee', e.id, a.titleBefore + ' ← ' + newTitle);
    a.history = (a.history || []).concat([{ ts: NX.now(), by: NX.actorName(), action: 'المسمّى: ' + newTitle }]);
  }
  if (decision === 'rejected') {
    NX.state.director.rejectedNominations = NX.state.director.rejectedNominations || {};
    NX.state.director.rejectedNominations[a.employeeId] = NX.store.cairoDay ? NX.store.cairoDay() : NX.now().slice(0, 10);
  }
  a.history = (a.history || []).concat([{ ts: NX.now(), by: NX.actorName(), action: a.decisionNote }]);
  NX.log(decision === 'approved' ? 'وافق على ترشيح' : 'رفض ترشيح', 'approval', a.id, a.title);
  NX.save();
  NX.toast(decision === 'approved'
    ? (newTitle ? 'سُجّل قرارك وتغيّر المسمّى إلى: ' + newTitle : 'سُجّل قرارك — المستوى يبقى محسوبًا من الخبرة')
    : 'سُجّل الرفض ولن يُعاد الترشيح نفسه', 'ok');
  NX.go(NX.ui.screen);
};

NX.act.ackApproval = function (d) {
  const a = NX.state.approvals.filter(function (x) { return x.id === d.id; })[0];
  if (!a) return;
  a.status = 'acknowledged'; a.decidedAt = NX.now(); a.decisionNote = 'اطّلع المالك';
  NX.log('اطّلع على سجل', 'approval', a.id, a.title);
  NX.save(); NX.go('approvals'); NX.toast('تم', 'ok');
};

NX.act.decidePromo = function (d) {
  const p = NX.state.promotions.filter(function (x) { return x.id === d.id; })[0];
  if (!p) return;
  const e = NX.personById(p.employeeId);
  NX.modal({
    title: 'قرار الترقية — ' + (e ? e.name : ''),
    body: '<div class="kv"><dt>من</dt><dd>L' + p.fromLevel + '</dd><dt>إلى</dt><dd>L' + p.toLevel + '</dd>' +
      '<dt>XP</dt><dd>' + p.xp + '</dd><dt>التوصية</dt><dd>' + NX.esc(p.reasons || '—') + '</dd></div>' +
      '<div class="note small mt-s">الترقية لا تُطبَّق تلقائيًا. المستوى محسوب من XP؛ هذه الموافقة تسجّل قرارك على التوصية.</div>' +
      '<div class="field mt-s"><label>ملاحظة القرار</label><input id="pdNote" placeholder="اختياري"></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button>' +
      '<button class="btn danger" id="pdRej" type="button">رفض</button>' +
      '<button class="btn ok right" id="pdOk" type="button">موافقة</button>',
    onMount: function (w) {
      const finish = function (status) {
        const note = w.querySelector('#pdNote').value.trim();
        p.status = status; p.decidedAt = NX.now(); p.decisionNote = note;
        NX.log(status === 'approved' ? 'وافق على ترقية' : 'رفض ترقية', 'promotion', p.id, (e ? e.name : '') + ' L' + p.fromLevel + '→L' + p.toLevel);
        NX.notify('promotion', status === 'approved' ? 'ترقية معتمدة' : 'ترقية مرفوضة', (e ? e.name : '') + ' — L' + p.toLevel, { screen: 'xp' });
        NX.save(); NX.closeModal(); NX.go('approvals');
        NX.toast(status === 'approved' ? 'تم اعتماد الترقية' : 'تم رفض التوصية', 'ok');
      };
      w.querySelector('#pdOk').addEventListener('click', function () { finish('approved'); });
      w.querySelector('#pdRej').addEventListener('click', function () { finish('rejected'); });
    }
  });
};

/* ============================ سجل النشاط ============================ */
NX.register('activity', {
  title: 'سجل النشاط',
  render: function () {
    const list = NX.state.activity;
    let html = '<div class="page-head"><div><h1>سجل النشاط</h1>' +
      '<div class="sub">كل إجراء مهم يُسجَّل بمن قام به ووقته</div></div>' +
      '<div class="spacer"></div><span class="small muted">' + list.length + ' سجل</span></div>';
    if (!list.length) return html + '<div class="card">' + NX.empty('لا نشاط بعد.', '≡') + '</div>';
    html += '<div class="card pad0"><table class="tbl"><thead><tr><th>الوقت</th><th>المنفّذ</th><th>الإجراء</th><th>التفاصيل</th><th>الكيان</th></tr></thead><tbody>' +
      list.slice(0, 200).map(function (a) {
        return '<tr><td class="small">' + NX.fmtDateTime(a.ts) + '</td>' +
          '<td class="small"><span class="badge-i ' + (a.role === 'director' ? 'b-violet' : 'b-assigned') + '">' + NX.esc(a.actorName) + '</span></td>' +
          '<td class="small">' + NX.esc(a.action) + '</td><td class="small muted">' + NX.esc(a.detail || '') + '</td>' +
          '<td class="small mono">' + NX.esc(a.entityId || '') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    return html;
  }
});

/* ============================ الإعدادات ============================ */
NX.register('settings', {
  title: 'الإعدادات',
  render: function () {
    const s = NX.state.settings;
    let html = '<div class="page-head"><div><h1>الإعدادات</h1><div class="sub">عتبات الخبرة، حالة التكاملات، البيانات، والرمز</div></div></div>';

    html += '<div class="grid g2"><div class="card"><div class="card-h"><h3>عتبات المستويات (XP)</h3></div>' +
      '<div class="lvl-wrap"><table class="tbl"><thead><tr><th>المستوى</th><th>الاسم</th><th>الحد الأدنى XP</th></tr></thead><tbody>' +
      s.levels.map(function (l, i) {
        return '<tr><td>L' + l.level + '</td><td class="small">' + NX.esc(l.name) + '</td>' +
          '<td><input type="number" min="0" data-lvl="' + i + '" value="' + l.minXp + '" style="width:110px;padding:5px 8px;border:1px solid var(--line);border-radius:8px"></td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<button class="btn primary mt-s" data-act="saveLevels">حفظ العتبات</button>' +
      '<div class="hint mt-s">تغيير العتبات يعيد حساب مستويات الجميع من نفس معاملات XP المحفوظة.</div></div>';

    html += '<div class="card"><div class="card-h"><h3>حالة التكاملات</h3></div>' +
      Object.keys(s.integrations).map(function (k) {
        const it = s.integrations[k];
        const ok = it.status === 'connected';
        return '<div class="stat-line"><span>' + NX.esc(it.label) + '</span>' +
          '<span class="badge-i ' + (ok ? 'b-completed' : (it.status === 'local' || it.status === 'cloud') ? 'b-normal' : 'b-off') + '">' +
          (ok ? 'متصّل' : it.status === 'cloud' ? 'سحابي' : it.status === 'local' ? 'محلي' : 'غير متصل') + '</span></div>' +
          '<div class="xs muted" style="margin-bottom:8px">' + NX.esc(it.note) + '</div>';
      }).join('') + '</div></div>';

    html += '<div class="grid g2 mt"><div class="card"><div class="card-h"><h3>البيانات</h3></div>' +
      '<div class="row"><button class="btn primary" data-act="exportJson">تصدير JSON</button>' +
      '<button class="btn" data-act="importJson">استيراد JSON</button>' +
      '<button class="btn danger" data-act="resetData">مسح كل البيانات</button></div>' +
      '<div class="note small mt-s">بيانات الشركة في السحابة (Firestore) وتظهر على كل جهاز تدخل منه بحساب الشركة. النسخة المحلية في هذا المتصفح للعمل دون اتصال فقط. التصدير يحفظ نسخة كاملة، والاستيراد يستبدل الحالة الحالية بعد تأكيد.</div></div>' +
      '<div class="card"><div class="card-h"><h3>حساب الشركة</h3></div>' +
      '<div class="kv"><dt>المالك</dt><dd>' + NX.esc(NX.state.owner.name) + '</dd>' +
      '<dt>البريد</dt><dd dir="ltr">' + NX.esc(NX.state.owner.email || '—') + '</dd>' +
      '<dt>آخر دخول</dt><dd>' + NX.fmtDateTime(NX.state.owner.lastLogin) + '</dd></div>' +
      '<button class="btn mt-s" data-act="changePass">تغيير كلمة السر</button>' +
      '<div class="hint mt-s">حساب الشركة واحد ويُستخدم على كل الأجهزة. من يملك كلمة السر يرى بيانات الشركة.</div>' +
      '<div class="kv mt-s"><dt>إصدار التطبيق</dt><dd>' + NX.esc(NX.BUILD) + ' · ' + NX.esc(NX.BUILD_DATE) + '</dd>' +
      '<dt>المستودع</dt><dd dir="ltr"><a href="' + NX.attr(NX.REPO) + '" target="_blank" rel="noopener">sahert-el3eed/nexus-office</a></dd></div>' +
      '<div class="hint mt-s">التحقق الحقيقي للصلاحيات في قواعد Firestore على السيرفر: كل شركة تقرأ وتكتب مستنداتها فقط. تبديل المالك/المدير داخل الواجهة ليس صلاحية أمنية، بل تسجيل لمن يقوم بالإجراء.</div></div></div>';

    html += '<div class="card mt"><div class="card-h"><h3>التقارير والجدولة</h3></div>' +
      '<div class="kv"><dt>موعد التقرير</dt><dd>' + NX.esc(s.reportHour) + ' · ' + NX.esc(s.reportTimezone) + '</dd>' +
      '<dt>يُرسل إلى</dt><dd dir="ltr">' + NX.esc((s.report && s.report.email) || NX.state.owner.email || '—') + '</dd>' +
      '<dt>آخر تقرير أُرسل</dt><dd id="lastReportLine">' + (NX.cloud && NX.cloud.lastReport ? NX.fmtDateTime(NX.cloud.lastReport) : 'لم يُسجَّل إرسال بعد') + '</dd>' +
      '<dt>الترقية التلقائية</dt><dd>' + (s.allowAutoPromotion ? 'مفعّلة' : 'ممنوعة — كل ترقية تحتاج قرار المالك') + '</dd>' +
      '<dt>XP بدون دليل</dt><dd>' + (s.requireEvidenceForXp ? 'ممنوعة' : 'مسموحة') + '</dd></div>' +
      '<div class="small muted mt-s">التقرير يُبنى من العمل المسجّل فعليًا في الشركة، ويُجهّزه تشغيل مجدول يوميًا الساعة 12:00 بتوقيت القاهرة (تشغيل الموظفين منفصل ويعمل 09:00). التسليم بالبريد مفعّل ويُرسل إلى بريد الشركة من حساب الإرسال؛ ولا يظهر وقت إرسال حتى يُسجَّل إرسال فعلي. تصل نسخة أيضًا في محادثتك مع Instinct.</div></div>';

    return html;
  }
});

NX.act.saveLevels = function () {
  const inputs = document.querySelectorAll('[data-lvl]');
  const levels = NX.state.settings.levels.slice();
  let bad = false;
  inputs.forEach(function (inp) {
    const i = Number(inp.dataset.lvl);
    const v = Number(inp.value);
    if (isNaN(v) || v < 0) bad = true;
    levels[i].minXp = v;
  });
  if (bad) { NX.toast('قيم غير صالحة', 'err'); return; }
  levels.sort(function (a, b) { return a.minXp - b.minXp; });
  levels.forEach(function (l, i) { l.level = i + 1; });
  NX.state.settings.levels = levels;
  NX.recalcAll();
  NX.log('عدّل عتبات المستويات', 'settings', '', levels.map(function (l) { return l.minXp; }).join('/'));
  NX.save(); NX.go('settings'); NX.toast('تم حفظ العتبات وإعادة حساب المستويات', 'ok');
};

/* ============================ مراحل قادمة (شفافية) ============================ */
NX.phaseScreen = function (key, title, body) {
  NX.register(key, {
    title: title,
    render: function () {
      return '<div class="page-head"><div><h1>' + NX.esc(title) + '</h1></div></div>' +
        '<div class="card"><div class="phase-card"><div class="ph-t">خارج نطاق هذه المرحلة</div>' +
        '<p class="small" style="max-width:640px;margin:8px auto">' + NX.esc(body) + '</p></div></div>';
    }
  });
};

NX.phaseScreen('email', 'مركز البريد',
  'لا يوجد اتصال Gmail، لذلك لا صياغة بريد ولا إرسال ولا تسليم تقارير بالبريد من هذا التطبيق. الإشعارات الحقيقية المتاحة الآن هي إشعارات داخل التطبيق فقط.');
NX.phaseScreen('finance', 'الإدارة المالية',
  'الميزانيات مسجّلة داخل المشاريع كنص (ميزانية مقدّرة). لا يوجد نظام مالي ولا حركات ولا مصروفات، ولم يُبنَ في هذه المرحلة.');
