/* ============================================================
   NEXUS OFFICE — إجراءات (ب): الخبرة، الترقيات، الاجتماعات، المعرفة،
   الأفكار، الموارد البشرية، المشكلات، البيانات
   ============================================================ */

NX.act.go = function (d) { NX.go(d.screen, d.id ? { id: d.id } : {}); };

/* ---------- منح خبرة ---------- */
NX.act.awardXp = function (d) {
  const pre = d && d.id ? d.id : '';
  NX.modal({
    title: 'منح خبرة XP',
    body: '<div class="note small">الخبرة مرتبطة بدليل: مهمة معتمدة أو سجل موجود. لا تُمنح على نشاط بلا نتيجة.</div>' +
      '<div class="form mt-s">' +
      '<div class="field"><label>الموظف</label><select id="axEmp">' + NX.empOptions(pre) + '</select></div>' +
      '<div class="field"><label>المعيار</label><select id="axCrit">' + NX.state.settings.xpCriteria.map(function (c) {
        return '<option value="' + NX.attr(c.key) + '">' + NX.esc(c.label) + ' — ' + c.points + ' نقطة</option>';
      }).join('') + '</select></div>' +
      '<div class="field"><label>النقاط</label><input type="number" id="axPts" min="1" max="200" value="20"></div>' +
      '<div class="field"><label>السبب *</label><input id="axReason" placeholder="مثال: اعتماد تقرير أدوات بجودة عالية"></div>' +
      '<div class="field"><label>الدليل (معرف سجل أو مهمة)</label><input id="axEv" placeholder="TSK-0001 أو KB-0003"></div>' +
      '</div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="axSave" type="button">منح</button>',
    onMount: function (w) {
      w.querySelector('#axSave').addEventListener('click', function () {
        const empId = w.querySelector('#axEmp').value;
        const pts = Number(w.querySelector('#axPts').value);
        const reason = w.querySelector('#axReason').value.trim();
        const ev = w.querySelector('#axEv').value.trim();
        if (!empId) { NX.toast('اختر موظفًا', 'err'); return; }
        if (!reason) { NX.toast('السبب مطلوب', 'err'); return; }
        if (!pts || pts <= 0) { NX.toast('النقاط يجب أن تكون أكبر من صفر', 'err'); return; }
        if (NX.state.settings.requireEvidenceForXp && !ev) { NX.toast('الدليل مطلوب لمنح الخبرة', 'err'); return; }
        NX.addXp(empId, pts, reason, w.querySelector('#axCrit').value, ev);
        NX.closeModal(); NX.go('xp');
        NX.toast('تم منح ' + pts + ' XP', 'ok');
      });
    }
  });
};

/* ---------- توصية بترقية ---------- */
NX.act.recommendPromo = function (d) {
  const pre = d && d.id ? d.id : '';
  NX.modal({
    title: 'توصية بترقية',
    body: '<div class="note small">التوصية لا تُرقّي أحدًا. المالك يوافق أو يرفض في «الموافقات».</div>' +
      '<div class="form mt-s"><div class="field"><label>الموظف</label><select id="pmEmp">' + NX.empOptions(pre) + '</select></div>' +
      '<div class="field"><label>المستوى المقترح</label><select id="pmTo">' +
      NX.state.settings.levels.map(function (l) { return '<option value="' + l.level + '">L' + l.level + ' — ' + NX.esc(l.name) + ' (' + l.minXp + ' XP)</option>'; }).join('') +
      '</select></div>' +
      '<div class="field"><label>أسباب الترقية *</label><textarea id="pmWhy" placeholder="ماذا أنجز فعلًا؟"></textarea></div>' +
      '<div class="field"><label>الإنجازات الموثّقة</label><textarea id="pmAch" placeholder="معرفات المهام أو سجلات المعرفة"></textarea></div></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="pmSave" type="button">إرسال للمالك</button>',
    onMount: function (w) {
      w.querySelector('#pmSave').addEventListener('click', function () {
        const empId = w.querySelector('#pmEmp').value;
        const why = w.querySelector('#pmWhy').value.trim();
        if (!empId) { NX.toast('اختر موظفًا', 'err'); return; }
        if (!why) { NX.toast('الأسباب مطلوبة', 'err'); return; }
        const emp = NX.personById(empId);
        const to = Number(w.querySelector('#pmTo').value);
        const p = {
          id: NX.uid('prm'), employeeId: empId, fromLevel: NX.levelInfo(NX.empXp(empId)).level, toLevel: to,
          xp: NX.empXp(empId), reasons: why, achievements: w.querySelector('#pmAch').value.trim(),
          recommendedBy: NX.actorName(), ts: NX.now(), status: 'pending'
        };
        NX.state.promotions.unshift(p);
        NX.log('أوصى بترقية', 'promotion', p.id, (emp ? emp.name : '') + ' L' + p.fromLevel + ' → L' + to);
        NX.notify('promotion', 'توصية ترقية بانتظار قرارك', (emp ? emp.name : '') + ' — L' + p.fromLevel + ' → L' + to, { screen: 'approvals' });
        NX.save(); NX.closeModal(); NX.go('xp'); NX.toast('أُرسلت التوصية للمالك', 'ok');
      });
    }
  });
};

/* ---------- اجتماعات ---------- */
NX.act.newMeeting = function () {
  NX.modal({
    title: 'جدولة اجتماع',
    wide: true,
    body: '<div class="form"><div class="field"><label>عنوان الاجتماع *</label><input id="mtT"></div>' +
      '<div class="field"><label>التاريخ</label><input type="date" id="mtD" value="' + NX.today() + '"></div>' +
      '<div class="field"><label>المشاركون</label><select id="mtP" multiple size="6" style="padding:6px">' +
      NX.state.employees.map(function (e) { return '<option value="' + NX.attr(e.id) + '">' + NX.esc(e.name) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>الأجندة</label><textarea id="mtA"></textarea></div>' +
      '<div class="field"><label>ملاحظات النقاش</label><textarea id="mtN"></textarea></div>' +
      '<div class="field"><label>القرارات</label><textarea id="mtDec"></textarea></div>' +
      '<div class="field"><label>مهام المتابعة</label><textarea id="mtF"></textarea></div></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="mtS" type="button">حفظ</button>',
    onMount: function (w) {
      w.querySelector('#mtS').addEventListener('click', function () {
        const t = w.querySelector('#mtT').value.trim();
        if (!t) { NX.toast('العنوان مطلوب', 'err'); return; }
        const m = {
          id: NX.uid('mtg'), title: t, date: w.querySelector('#mtD').value,
          participants: Array.prototype.slice.call(w.querySelector('#mtP').selectedOptions).map(function (o) { return o.value; }),
          agenda: w.querySelector('#mtA').value.trim(), notes: w.querySelector('#mtN').value.trim(),
          decisions: w.querySelector('#mtDec').value.trim(), followUps: w.querySelector('#mtF').value.trim(),
          createdBy: NX.actorName(), ts: NX.now()
        };
        NX.state.meetings.unshift(m);
        NX.log('جدول اجتماعًا', 'meeting', m.id, t);
        NX.save(); NX.closeModal(); NX.go('director'); NX.toast('تم حفظ الاجتماع', 'ok');
      });
    }
  });
};

NX.act.editMeeting = function (d) {
  const m = NX.state.meetings.filter(function (x) { return x.id === d.id; })[0];
  if (!m) return;
  NX.modal({
    title: 'تحديث اجتماع — ' + m.title,
    body: '<div class="form"><div class="field"><label>ملاحظات النقاش</label><textarea id="enN">' + NX.esc(m.notes || '') + '</textarea></div>' +
      '<div class="field"><label>القرارات</label><textarea id="enD">' + NX.esc(m.decisions || '') + '</textarea></div>' +
      '<div class="field"><label>مهام المتابعة</label><textarea id="enF">' + NX.esc(m.followUps || '') + '</textarea></div></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="enS" type="button">حفظ</button>',
    onMount: function (w) {
      w.querySelector('#enS').addEventListener('click', function () {
        m.notes = w.querySelector('#enN').value.trim();
        m.decisions = w.querySelector('#enD').value.trim();
        m.followUps = w.querySelector('#enF').value.trim();
        m.updatedAt = NX.now();
        NX.log('حدّث اجتماعًا', 'meeting', m.id, m.title);
        NX.save(); NX.closeModal(); NX.go('director'); NX.toast('تم التحديث', 'ok');
      });
    }
  });
};

/* ---------- مشكلة ---------- */
NX.act.logProblem = function () {
  NX.modal({
    title: 'تسجيل مشكلة',
    wide: true,
    body: '<div class="form"><div class="field"><label>العنوان *</label><input id="pbT"></div>' +
      '<div class="field"><label>الوصف</label><textarea id="pbD"></textarea></div>' +
      '<div class="f2"><div class="field"><label>الموظف المعني</label><select id="pbE">' + NX.empOptions('') + '</select></div>' +
      '<div class="field"><label>الخطورة</label><select id="pbS">' + NX.optionList(NX.SEVERITIES, 'medium') + '</select></div></div>' +
      '<div class="f2"><div class="field"><label>السبب</label><input id="pbC"></div><div class="field"><label>الإجراءات المتخذة</label><input id="pbA"></div></div>' +
      '<div class="field"><label>الحل المقترح</label><input id="pbSol"></div></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="pbSave" type="button">تسجيل</button>',
    onMount: function (w) {
      w.querySelector('#pbSave').addEventListener('click', function () {
        const t = w.querySelector('#pbT').value.trim();
        if (!t) { NX.toast('العنوان مطلوب', 'err'); return; }
        const p = {
          id: NX.nextId('PRB', NX.state.problems, 3), title: t, description: w.querySelector('#pbD').value.trim(),
          employeeId: w.querySelector('#pbE').value, severity: w.querySelector('#pbS').value,
          cause: w.querySelector('#pbC').value.trim(), actions: w.querySelector('#pbA').value.trim(),
          solution: w.querySelector('#pbSol').value.trim(), status: 'open', ts: NX.now(), by: NX.actorName()
        };
        NX.state.problems.unshift(p);
        NX.log('سجّل مشكلة', 'problem', p.id, t);
        NX.notify('problem', 'مشكلة جديدة', t, { screen: 'problems' });
        NX.save(); NX.closeModal(); NX.go('problems'); NX.toast('تم تسجيل المشكلة', 'ok');
      });
    }
  });
};

/* ---------- ذكاء الشركة ---------- */
NX.act.newKnowledge = function () {
  NX.modal({
    title: 'إضافة إلى ذكاء الشركة',
    wide: true,
    body: '<div class="form"><div class="field"><label>العنوان *</label><input id="kbT"></div>' +
      '<div class="f2"><div class="field"><label>التصنيف</label><select id="kbC">' +
      NX.KB_CATEGORIES.map(function (c) { return '<option>' + NX.esc(c) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>الموظف</label><select id="kbE">' + NX.empOptions('') + '</select></div></div>' +
      '<div class="field"><label>الملخص</label><input id="kbS"></div>' +
      '<div class="field"><label>المحتوى</label><textarea id="kbB" style="min-height:120px"></textarea></div>' +
      '<div class="f2"><div class="field"><label>المصدر</label><input id="kbSrc" placeholder="اسم الموقع/الجهة"></div>' +
      '<div class="field"><label>رابط المصدر</label><input id="kbUrl" placeholder="https://…"></div></div>' +
      '<div class="field"><label>الوسوم (بفاصلة)</label><input id="kbTags" placeholder="مونتاج, مجاني, 2026"></div>' +
      '<div class="note small">لا تُضاف معرفة بلا مصدر وتاريخ. هذا ما يجعل القاعدة قابلة للاعتماد.</div></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="kbSave" type="button">حفظ</button>',
    onMount: function (w) {
      w.querySelector('#kbSave').addEventListener('click', function () {
        const t = w.querySelector('#kbT').value.trim();
        if (!t) { NX.toast('العنوان مطلوب', 'err'); return; }
        const k = {
          id: NX.nextId('KB', NX.state.knowledge, 4), title: t, category: w.querySelector('#kbC').value,
          employeeId: w.querySelector('#kbE').value, summary: w.querySelector('#kbS').value.trim(),
          body: w.querySelector('#kbB').value.trim(), source: w.querySelector('#kbSrc').value.trim(),
          sourceUrl: w.querySelector('#kbUrl').value.trim(),
          tags: w.querySelector('#kbTags').value.split(',').map(function (x) { return x.trim(); }).filter(Boolean),
          date: NX.today(), ts: NX.now(), addedBy: NX.actorName()
        };
        NX.state.knowledge.unshift(k);
        NX.log('أضاف إلى ذكاء الشركة', 'knowledge', k.id, t);
        NX.save(); NX.closeModal(); NX.go('knowledge'); NX.toast('تمت الإضافة', 'ok');
      });
    }
  });
};

/* ---------- فكرة ---------- */
NX.act.newIdea = function () {
  NX.modal({
    title: 'تسجيل فكرة',
    body: '<div class="form"><div class="field"><label>عنوان الفكرة *</label><input id="idT"></div>' +
      '<div class="field"><label>الوصف</label><textarea id="idD"></textarea></div>' +
      '<div class="f2"><div class="field"><label>مقدّم الفكرة</label><select id="idE">' + NX.empOptions('') + '</select></div>' +
      '<div class="field"><label>التصنيف</label><input id="idC" placeholder="إعلان، محتوى، منتج"></div></div></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="idSave" type="button">حفظ ومتابعة التقييم</button>',
    onMount: function (w) {
      w.querySelector('#idSave').addEventListener('click', function () {
        const t = w.querySelector('#idT').value.trim();
        if (!t) { NX.toast('العنوان مطلوب', 'err'); return; }
        const idea = {
          id: NX.nextId('IDEA', NX.state.ideas, 3), title: t, description: w.querySelector('#idD').value.trim(),
          employeeId: w.querySelector('#idE').value, category: w.querySelector('#idC').value.trim() || 'عام',
          ts: NX.now(), createdBy: NX.actorName()
        };
        NX.state.ideas.unshift(idea);
        NX.log('سجّل فكرة', 'idea', idea.id, t);
        NX.save(); NX.closeModal(); NX.ideaEvalForm(idea.id);
      });
    }
  });
};

/* ---------- تقييم شهري ---------- */
NX.act.newEvaluation = function () {
  const w = NX.state.settings.hrWeights;
  const rows = w.map(function (x) {
    const half = Math.round(x.max * 0.5);
    return '<div class="eval-row"><span>' + NX.esc(x.label) + ' <span class="weight-note">(من ' + x.max + ')</span></span>' +
      '<input type="range" min="0" max="' + x.max + '" step="1" value="' + half + '" data-hr="' + x.key + '" oninput="this.parentNode.querySelector(\'b\').textContent=this.value">' +
      '<b>' + half + '</b></div>';
  }).join('');
  NX.modal({
    title: 'تقييم شهري (100 نقطة)',
    wide: true,
    body: '<div class="form"><div class="f2"><div class="field"><label>الموظف</label><select id="evEmp">' + NX.empOptions('') + '</select></div>' +
      '<div class="field"><label>الشهر</label><input type="month" id="evMonth" value="' + NX.monthKey() + '"></div></div>' +
      '<div class="card" style="box-shadow:none"><div class="eval-grid">' + rows + '</div>' +
      '<div class="row mt-s"><span class="right small">الإجمالي: <strong id="evTotal">—</strong> / 100</span></div></div>' +
      '<div class="field"><label>الدليل *</label><textarea id="evEv" placeholder="أرقام مهام مكتملة، مراجعات، التزام بالمواعيد، مساهمات معرفة"></textarea></div>' +
      '<div class="field"><label>توصية التطوير</label><input id="evRec"></div></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="evSave" type="button">حفظ التقييم</button>',
    onMount: function (wrap) {
      const total = function () {
        let s = 0;
        wrap.querySelectorAll('[data-hr]').forEach(function (r) { s += Number(r.value); });
        return s;
      };
      const upd = function () { wrap.querySelector('#evTotal').textContent = total(); };
      wrap.querySelectorAll('[data-hr]').forEach(function (r) { r.addEventListener('input', upd); });
      upd();
      wrap.querySelector('#evSave').addEventListener('click', function () {
        const empId = wrap.querySelector('#evEmp').value;
        const evidence = wrap.querySelector('#evEv').value.trim();
        if (!empId) { NX.toast('اختر موظفًا', 'err'); return; }
        if (!evidence) { NX.toast('التقييم يحتاج دليلًا', 'err'); return; }
        const scores = {};
        wrap.querySelectorAll('[data-hr]').forEach(function (r) { scores[r.dataset.hr] = Number(r.value); });
        const v = {
          id: NX.uid('hev'), employeeId: empId, month: wrap.querySelector('#evMonth').value || NX.monthKey(),
          scores: scores, total: total(), evidence: evidence,
          recommendation: wrap.querySelector('#evRec').value.trim(),
          evaluator: NX.actorName(), ts: NX.now()
        };
        NX.state.evaluations.unshift(v);
        NX.log('سجّل تقييمًا شهريًا (' + v.total + '/100)', 'evaluation', v.id, (NX.personById(empId) || {}).name);
        NX.save(); NX.closeModal(); NX.go('hr'); NX.toast('تم حفظ التقييم', 'ok');
      });
    }
  });
};

NX.act.newDevPlan = function () {
  NX.modal({
    title: 'خطة تطوير',
    body: '<div class="form"><div class="field"><label>الموظف</label><select id="dpEmp">' + NX.empOptions('') + '</select></div>' +
      '<div class="field"><label>عنوان الخطة</label><input id="dpT" placeholder="مثال: إتقان برومبتات الأنماط السينمائية"></div>' +
      '<div class="field"><label>التفاصيل</label><textarea id="dpD"></textarea></div>' +
      '<div class="field"><label>الحالة</label><select id="dpS"><option>قيد التنفيذ</option><option>مكتملة</option></select></div></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="dpSave" type="button">حفظ</button>',
    onMount: function (w) {
      w.querySelector('#dpSave').addEventListener('click', function () {
        const empId = w.querySelector('#dpEmp').value;
        const t = w.querySelector('#dpT').value.trim();
        if (!empId || !t) { NX.toast('الموظف والعنوان مطلوبان', 'err'); return; }
        const p = { id: NX.uid('dvp'), employeeId: empId, title: t, details: w.querySelector('#dpD').value.trim(), status: w.querySelector('#dpS').value, ts: NX.now(), by: NX.actorName() };
        NX.state.devPlans.unshift(p);
        NX.log('أنشأ خطة تطوير', 'devplan', p.id, t);
        NX.save(); NX.closeModal(); NX.go('hr'); NX.toast('تم الحفظ', 'ok');
      });
    }
  });
};

/* ---------- البيانات ---------- */
NX.act.exportJson = function () {
  const data = JSON.stringify(NX.state, null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'nexus-office-' + NX.today() + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
  NX.log('صدّر نسخة JSON', 'data', '', '');
  NX.save();
  NX.toast('تم تصدير نسخة كاملة', 'ok');
};

NX.act.importJson = function () {
  NX.modal({
    title: 'استيراد نسخة JSON',
    body: '<div class="note warn small">الاستيراد يستبدل كل البيانات الحالية. صدّر نسخة أولًا إذا كنت غير متأكد.</div>' +
      '<div class="field mt-s"><label>اختر ملف النسخة</label><input type="file" id="impFile" accept="application/json,.json"></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="impGo" type="button">استيراد</button>',
    onMount: function (w) {
      w.querySelector('#impGo').addEventListener('click', function () {
        const f = w.querySelector('#impFile').files[0];
        if (!f) { NX.toast('اختر ملفًا', 'err'); return; }
        const rd = new FileReader();
        rd.onload = function () {
          try {
            const obj = JSON.parse(rd.result);
            if (!obj || !obj.employees) throw new Error('ملف غير متوافق');
            NX.state = NX.migrate(obj);
            NX.recalcAll();
            NX.log('استورد نسخة JSON', 'data', '', f.name);
            NX.save(); NX.closeModal(); NX.go('dashboard');
            NX.toast('تم الاستيراد بنجاح', 'ok');
          } catch (err) {
            NX.toast('ملف غير صالح: ' + err.message, 'err');
          }
        };
        rd.readAsText(f);
      });
    }
  });
};

NX.act.resetData = function () {
  NX.confirm('مسح كل البيانات', 'سيُحذف كل شيء: المهام والمشاريع والخبرة والتقارير. لا يمكن التراجع إلا من نسخة مصدّرة.', function () {
    const hash = NX.state.owner.passcodeHash;
    const salt = NX.state.owner.passcodeSalt;
    NX.state = NX.blankState();
    NX.state.owner.passcodeHash = hash;
    NX.state.owner.passcodeSalt = salt;
    NX.save(); NX.go('dashboard');
    NX.toast('تم مسح البيانات', 'warn');
  }, 'مسح نهائي', true);
};
