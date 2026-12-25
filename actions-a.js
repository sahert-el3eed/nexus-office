/* ============================================================
   NEXUS OFFICE — إجراءات (أ): المهام، المشاريع، الموظفون، الدردشة
   ============================================================ */

/* ---------- مهمة جديدة ---------- */
NX.act.newTask = function (d) {
  d = d || {};
  const defProject = d.project || NX.ui.params.project || '';
  const defEmp = d.id && NX.empById(d.id) ? d.id : '';
  NX.modal({
    title: 'مهمة جديدة',
    wide: true,
    body: '<div class="form">' +
      '<div class="field"><label>عنوان المهمة *</label><input id="ntTitle" placeholder="مثال: تقرير أدوات مونتاج مجانية"></div>' +
      '<div class="field"><label>الوصف التفصيلي</label><textarea id="ntDesc" placeholder="ما المطلوب بالضبط؟"></textarea></div>' +
      '<div class="f2"><div class="field"><label>الموظف</label><select id="ntEmp">' + NX.empOptions(defEmp) + '</select></div>' +
      '<div class="field"><label>الأولوية</label><select id="ntPri">' + NX.optionList(NX.PRIORITIES, 'normal') + '</select></div></div>' +
      '<div class="f3"><div class="field"><label>تاريخ البداية</label><input type="date" id="ntStart" value="' + NX.today() + '"></div>' +
      '<div class="field"><label>الموعد النهائي</label><input type="date" id="ntDue"></div>' +
      '<div class="field"><label>المشروع</label><select id="ntPrj"><option value="">بدون مشروع</option>' +
      NX.state.projects.map(function (p) { return '<option value="' + NX.attr(p.id) + '"' + (p.id === defProject ? ' selected' : '') + '>' + NX.esc(p.title) + '</option>'; }).join('') +
      '</select></div></div>' +
      '<div class="field"><label>المخرجات المتوقعة</label><textarea id="ntDeliv" placeholder="مثال: جدول بـ10 أدوات مع الرابط والخطة المجانية وتاريخ التحقق"></textarea></div>' +
      '<div class="field"><label>الموارد المطلوبة</label><input id="ntRes" placeholder="أدوات، وصول، ملفات"></div>' +
      '</div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="ntSave" type="button">إنشاء المهمة</button>',
    onMount: function (w) {
      w.querySelector('#ntSave').addEventListener('click', function () {
        const title = w.querySelector('#ntTitle').value.trim();
        if (!title) { NX.toast('عنوان المهمة مطلوب', 'err'); return; }
        const t = NX.createTask({
          title: title,
          description: w.querySelector('#ntDesc').value.trim(),
          assigneeId: w.querySelector('#ntEmp').value,
          priority: w.querySelector('#ntPri').value,
          startDate: w.querySelector('#ntStart').value,
          deadline: w.querySelector('#ntDue').value,
          projectId: w.querySelector('#ntPrj').value,
          expectedDeliverables: w.querySelector('#ntDeliv').value.trim(),
          resources: w.querySelector('#ntRes').value.trim()
        });
        NX.closeModal();
        NX.openTaskModal(t.id);
        NX.toast('تم إنشاء المهمة ' + t.id, 'ok');
      });
    }
  });
};

NX.act.assignTo = function (d) { NX.act.newTask({ id: d.id }); };

NX.act.clearTaskFilters = function () {
  NX.ui.tab.tasks = { status: 'all', assignee: 'all', q: '' };
  NX.go('tasks');
};

/* ---------- مشروع جديد ---------- */
NX.projectForm = function (existing) {
  const p = existing || { title: '', objective: '', description: '', team: [], deadline: '', budget: '', resources: '', milestones: [], risks: [] };
  NX.modal({
    title: existing ? 'تعديل المشروع' : 'مشروع جديد',
    wide: true,
    body: '<div class="form">' +
      '<div class="field"><label>عنوان المشروع *</label><input id="npTitle" value="' + NX.attr(p.title) + '"></div>' +
      '<div class="field"><label>الهدف</label><input id="npObj" value="' + NX.attr(p.objective) + '"></div>' +
      '<div class="field"><label>الوصف</label><textarea id="npDesc">' + NX.esc(p.description) + '</textarea></div>' +
      '<div class="field"><label>الفريق (اختيار متعدد)</label><select id="npTeam" multiple size="6" style="padding:6px">' +
      NX.state.employees.map(function (e) {
        return '<option value="' + NX.attr(e.id) + '"' + ((p.team || []).indexOf(e.id) >= 0 ? ' selected' : '') + '>' + NX.esc(e.name) + ' — ' + NX.esc(e.position) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="f2"><div class="field"><label>الموعد النهائي</label><input type="date" id="npDue" value="' + NX.attr(p.deadline) + '"></div>' +
      '<div class="field"><label>الميزانية (نص)</label><input id="npBudget" value="' + NX.attr(p.budget) + '" placeholder="مثال: 0 — لا ميزانية مخصصة"></div></div>' +
      '<div class="field"><label>الموارد</label><input id="npRes" value="' + NX.attr(p.resources) + '"></div>' +
      '</div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="npSave" type="button">حفظ</button>',
    onMount: function (w) {
      w.querySelector('#npSave').addEventListener('click', function () {
        const title = w.querySelector('#npTitle').value.trim();
        if (!title) { NX.toast('عنوان المشروع مطلوب', 'err'); return; }
        const team = Array.prototype.slice.call(w.querySelector('#npTeam').selectedOptions).map(function (o) { return o.value; });
        const data = {
          title: title, objective: w.querySelector('#npObj').value.trim(),
          description: w.querySelector('#npDesc').value.trim(), team: team,
          deadline: w.querySelector('#npDue').value, budget: w.querySelector('#npBudget').value.trim(),
          resources: w.querySelector('#npRes').value.trim()
        };
        if (existing) {
          Object.assign(existing, data, { updatedAt: NX.now() });
          NX.log('عدّل مشروعًا', 'project', existing.id, existing.title);
        } else {
          const np = Object.assign({ id: NX.nextId('PRJ', NX.state.projects, 3), status: 'active', createdAt: NX.now(), createdBy: NX.actorName(), milestones: [], risks: [], progress: 0, deliverables: [] }, data);
          NX.state.projects.push(np);
          NX.log('أنشأ مشروعًا', 'project', np.id, np.title);
          NX.notify('project', 'مشروع جديد', np.title, { screen: 'projects' });
        }
        NX.save(); NX.closeModal(); NX.go('projects');
        if (existing) NX.openProjectModal(existing.id);
      });
    }
  });
};
NX.act.newProject = function () { NX.projectForm(null); };
NX.act.editProject = function (d) {
  const p = NX.projectById(d.id);
  NX.closeModal();
  NX.projectForm(p);
};

/* ---------- الموظفون ---------- */
NX.act.newEmployee = function () {
  NX.modal({
    title: 'إضافة موظف',
    body: '<div class="form"><div class="field"><label>الاسم *</label><input id="neName"></div>' +
      '<div class="field"><label>المسمى الوظيفي *</label><input id="nePos"></div>' +
      '<div class="field"><label>القسم</label><input id="neDept" value="غرفة البحث"></div>' +
      '<div class="field"><label>المسؤوليات (سطر لكل مسؤولية)</label><textarea id="neResp"></textarea></div></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="neSave" type="button">إضافة</button>',
    onMount: function (w) {
      w.querySelector('#neSave').addEventListener('click', function () {
        const name = w.querySelector('#neName').value.trim();
        const pos = w.querySelector('#nePos').value.trim();
        if (!name || !pos) { NX.toast('الاسم والمسمى مطلوبان', 'err'); return; }
        const e = {
          id: NX.nextId('EMP', NX.state.employees, 2), name: name, nameEn: name, position: pos, positionEn: '',
          department: w.querySelector('#neDept').value.trim() || 'عام', workstation: w.querySelector('#neDept').value.trim() || 'عام',
          instructions: '', responsibilities: w.querySelector('#neResp').value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean),
          level: 1, xp: 0, status: 'available', joinedAt: NX.now(), notes: [], skills: [], createdAt: NX.now(), updatedAt: NX.now()
        };
        NX.state.employees.push(e);
        NX.log('أضاف موظفًا', 'employee', e.id, name);
        NX.save(); NX.closeModal(); NX.go('employees'); NX.toast('تمت إضافة الموظف', 'ok');
      });
    }
  });
};

NX.act.editEmployee = function (d) {
  const e = NX.empById(d.id);
  if (!e) return;
  NX.modal({
    title: 'تعديل بيانات ' + e.name,
    wide: true,
    body: '<div class="form"><div class="f2"><div class="field"><label>الاسم</label><input id="eeName" value="' + NX.attr(e.name) + '"></div>' +
      '<div class="field"><label>المسمى الوظيفي</label><input id="eePos" value="' + NX.attr(e.position) + '"></div></div>' +
      '<div class="f2"><div class="field"><label>القسم</label><input id="eeDept" value="' + NX.attr(e.department) + '"></div>' +
      '<div class="field"><label>محطة العمل</label><input id="eeWs" value="' + NX.attr(e.workstation) + '"></div></div>' +
      '<div class="field"><label>المسؤوليات (سطر لكل واحدة)</label><textarea id="eeResp" style="min-height:120px">' + NX.esc((e.responsibilities || []).join('\n')) + '</textarea></div>' +
      '<div class="field"><label>توجيهات الموظف</label><textarea id="eeIns">' + NX.esc(e.instructions || '') + '</textarea></div>' +
      '<div class="field"><label>مسؤولية بحث دورية</label><input id="eeRec" value="' + NX.attr(e.recurring || '') + '"></div></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="eeSave" type="button">حفظ</button>',
    onMount: function (w) {
      w.querySelector('#eeSave').addEventListener('click', function () {
        e.name = w.querySelector('#eeName').value.trim() || e.name;
        e.position = w.querySelector('#eePos').value.trim() || e.position;
        e.department = w.querySelector('#eeDept').value.trim();
        e.workstation = w.querySelector('#eeWs').value.trim();
        e.responsibilities = w.querySelector('#eeResp').value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
        e.instructions = w.querySelector('#eeIns').value.trim();
        e.recurring = w.querySelector('#eeRec').value.trim();
        e.updatedAt = NX.now();
        NX.log('عدّل بيانات موظف', 'employee', e.id, e.name);
        NX.save(); NX.closeModal(); NX.go('employee', { id: e.id }); NX.toast('تم الحفظ', 'ok');
      });
    }
  });
};

NX.act.openEmp = function (d) { NX.go('employee', { id: d.id }); };

NX.act.addNote = function (d) {
  const e = NX.personById(d.id);
  if (!e) return;
  NX.modal({
    title: 'ملاحظة تطوير — ' + e.name,
    body: '<div class="field"><label>الملاحظة</label><textarea id="dnText" placeholder="ملاحظة على الأداء أو خطة تطوير"></textarea></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="dnSave" type="button">حفظ</button>',
    onMount: function (w) {
      w.querySelector('#dnSave').addEventListener('click', function () {
        const text = w.querySelector('#dnText').value.trim();
        if (!text) return;
        e.notes = e.notes || [];
        e.notes.unshift({ ts: NX.now(), by: NX.actorName(), text: text });
        NX.log('أضاف ملاحظة تطوير', 'employee', e.id, text.slice(0, 80));
        NX.save(); NX.closeModal(); NX.go('employee', { id: e.id }); NX.toast('تمت الإضافة', 'ok');
      });
    }
  });
};

NX.act.msgPerson = function (d) {
  const person = NX.personById(d.id);
  if (!person) return;
  NX.channelList();
  let ch = NX.state.channels.filter(function (c) {
    return c.members && c.members.length === 2 && c.members.indexOf(person.id) >= 0 && c.members.indexOf('OWNER') >= 0;
  })[0];
  if (!ch) {
    ch = {
      id: NX.uid('chn'),
      type: person.id === NX.state.director.id ? 'owner-director' : 'owner-employee',
      name: 'المالك ↔ ' + person.name,
      members: ['OWNER', person.id], createdAt: NX.now()
    };
    NX.state.channels.push(ch);
    NX.save();
  }
  NX.closeModal();
  NX.go('chat', { channel: ch.id });
};

NX.act.newChannel = function () {
  NX.modal({
    title: 'قناة جديدة',
    body: '<div class="field"><label>اسم القناة</label><input id="ncName" placeholder="مثال: فريق الإنتاج"></div>' +
      '<div class="field"><label>الأعضاء</label><select id="ncMem" multiple size="7" style="padding:6px">' +
      '<option value="' + NX.attr(NX.state.director.id) + '" selected>' + NX.esc(NX.state.director.name) + '</option>' +
      NX.state.employees.map(function (e) { return '<option value="' + NX.attr(e.id) + '">' + NX.esc(e.name) + '</option>'; }).join('') +
      '</select></div>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button><button class="btn primary right" id="ncSave" type="button">إنشاء</button>',
    onMount: function (w) {
      w.querySelector('#ncSave').addEventListener('click', function () {
        const name = w.querySelector('#ncName').value.trim();
        if (!name) { NX.toast('اسم القناة مطلوب', 'err'); return; }
        const mem = Array.prototype.slice.call(w.querySelector('#ncMem').selectedOptions).map(function (o) { return o.value; });
        const ch = { id: NX.uid('chn'), type: 'group', name: name, members: ['OWNER'].concat(mem), createdAt: NX.now() };
        NX.state.channels.push(ch);
        NX.log('أنشأ قناة', 'channel', ch.id, name);
        NX.save(); NX.closeModal(); NX.go('chat', { channel: ch.id });
      });
    }
  });
};

NX.act.msgAsDirector = function (d) {
  const emp = NX.empById(d.id);
  if (!emp) return;
  NX.channelList();
  const mem = [NX.state.director.id, emp.id];
  let ch = NX.state.channels.filter(function (c) {
    return c.type === 'director-employee' && (c.members || []).join(',') === mem.join(',');
  })[0];
  if (!ch) {
    ch = { id: NX.uid('chn'), type: 'director-employee', name: NX.state.director.name + ' ↔ ' + emp.name, members: mem, createdAt: NX.now() };
    NX.state.channels.push(ch);
    NX.log('أنشأ قناة مدير-موظف', 'channel', ch.id, emp.name);
    NX.save();
  }
  NX.closeModal();
  NX.ui.role = 'director';
  document.querySelectorAll('.role-btn').forEach(function (x) { x.classList.toggle('active', x.dataset.role === 'director'); });
  NX.go('chat', { channel: ch.id });
};
