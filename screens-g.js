/* ============================================================
   NEXUS OFFICE — الشاشات (ز): المقر الافتراضي 3D + الوضع الاحتياطي
   ============================================================ */

NX.HQ_ROOMS = [
  { key: 'lobby', name: 'البهو الرئيسي', short: 'البهو', desc: 'المدخل ومنسّق العمليات', pos: [0, 9, 26], look: [0, 1, 8] },
  { key: 'director', name: 'مكتب المدير', short: 'المدير', desc: 'السيد حازم — الإدارة الكاملة', pos: [-9, 8, -6], look: [-13, 1, -11] },
  { key: 'hr', name: 'الموارد البشرية والتطوير', short: 'الموارد البشرية', desc: 'تقييمات، لوحة ترقيات، خطط تطوير', pos: [-1, 7, -6], look: [-4, 1, -12] },
  { key: 'creative', name: 'الاستوديو الإبداعي', short: 'الاستوديو', desc: 'أم خالد · مروان مسلماني', pos: [-12, 7, 8], look: [-15, 1, 4] },
  { key: 'research', name: 'غرفة البحث', short: 'البحث', desc: 'مراجع بصرية · أدوات · ترندات', pos: [0, 7, 8], look: [-3, 1, 4] },
  { key: 'media', name: 'غرفة الإنتاج الإعلامي', short: 'الإنتاج', desc: 'مونتاج · صوت · موسيقى · جودة', pos: [10, 7, 8], look: [6, 1, 4] },
  { key: 'meeting', name: 'قاعة الاجتماعات', short: 'الاجتماعات', desc: 'الاجتماعات والقرارات', pos: [11, 8, -6], look: [7, 1, -11] },
  { key: 'archive', name: 'الأرشيف', short: 'الأرشيف', desc: 'ذكاء الشركة والسجلات', pos: [15, 6, -4], look: [17, 1, -10] }
];

NX.register('hq', {
  title: 'المقر الافتراضي',
  render: function () {
    const busy = NX.state.employees.filter(function (e) { return NX.hqIsBusy(e.id); }).length;
    let html = '<div class="page-head"><div><h1>المقر الافتراضي — NEXUS OFFICE</h1>' +
      '<div class="sub">' + NX.state.employees.length + ' محطة عمل · ' + busy + ' مشغول الآن · الحالة معروضة من السجلات الفعلية</div></div>' +
      '<div class="spacer"></div>' +
      '<button class="btn" data-act="go" data-screen="dashboard">لوحة الإدارة</button>' +
      '<button class="btn primary" data-act="hqActions">أدوات المدير</button>' +
      '<button class="btn" data-act="go" data-screen="employees">الموظفون</button>' +
      '<button class="btn" data-act="go" data-screen="tasks">المهام</button>' +
      '<button class="btn" data-act="hqReset">إعادة ضبط الكاميرا</button>' +
      '<button class="btn" data-act="hqFull">ملء الشاشة</button></div>';

    html += '<div class="hq-stage" id="hqStage">' +
      '<div id="hqCanvas" class="hq-canvas"></div>' +
      '<div class="hq-hud" id="hqHud">' + NX.HQ_ROOMS.map(function (r) {
        return '<button class="hq-chip" data-act="hqRoom" data-room="' + r.key + '" type="button" title="' + NX.attr(r.desc) + '">' +
          '<span class="chip-full">' + NX.esc(r.name) + '</span>' +
          '<span class="chip-short">' + NX.esc(r.short || r.name) + '</span></button>';
      }).join('') + '</div>' +
      '<div class="hq-tip" id="hqTip" hidden></div>' +
      '<div class="hq-legend">' +
        '<span><i class="dot on"></i> متاح</span><span><i class="dot busy"></i> مشغول</span><span><i class="dot off"></i> بلا مهام</span>' +
      '</div>' +
      '<div class="hq-loading" id="hqLoading">جارٍ بناء المقر…</div>' +
      '<div class="hq-fallback" id="hqFallback" hidden></div>' +
      '</div>';

    html += '<div class="note small mt-s">انقر على أي محطة عمل أو شخص لتفتح ملفه الحقيقي. الحركة في المشهد لا تعني نشاطًا: الموظف يظهر مشغولًا فقط إذا كانت له مهام مسجّلة.</div>';
    return html;
  },
  after: function () {
    NX.mountHQ();
  }
});

NX.hqIsBusy = function (empId) {
  return NX.state.tasks.some(function (t) {
    return t.assigneeId === empId && ['assigned', 'in_progress', 'under_review', 'blocked'].indexOf(t.status) >= 0;
  });
};
NX.hqOpenTasks = function (empId) {
  return NX.state.tasks.filter(function (t) {
    return t.assigneeId === empId && ['assigned', 'in_progress', 'under_review', 'blocked'].indexOf(t.status) >= 0;
  });
};

/* ---- تركيب المشهد أو إظهار البديل ---- */
NX.mountHQ = function () {
  const stage = document.getElementById('hqStage');
  if (!stage) return;
  const fail = function (reason) {
    const el = document.getElementById('hqFallback');
    const load = document.getElementById('hqLoading');
    if (load) load.hidden = true;
    if (!el) return;
    el.hidden = false;
    el.innerHTML = '<div class="hq-fb-head">المقر ثلاثي الأبعاد غير متاح على هذا الجهاز</div>' +
      '<div class="small muted">' + NX.esc(reason) + ' — كل الوظائف الإدارية تعمل كاملة بدون المقر. تقدر تفتح أي موظف من القائمة:</div>' +
      '<div class="hq-fb-grid">' + NX.state.employees.map(function (e) {
        const busy = NX.hqIsBusy(e.id);
        return '<button class="hq-fb-item" data-act="openEmp" data-id="' + NX.attr(e.id) + '" type="button">' +
          NX.avatar(e, 'sm') + '<span><strong>' + NX.esc(e.name) + '</strong>' +
          '<span class="xs muted">' + NX.esc(e.position) + '</span></span>' +
          '<span class="badge-i ' + (busy ? 'b-in_progress' : 'b-completed') + '">' + (busy ? 'مشغول' : 'متاح') + '</span></button>';
      }).join('') + '</div>' +
      '<button class="btn mt-s" data-act="hqRetry">إعادة المحاولة</button>';
  };

  if (!window.NXHQ3D) {
    fail('لم يُحمّل محرك الرسم ثلاثي الأبعاد (قد يكون الشبكة أو المتصفح منع المكتبة).');
    return;
  }
  try {
    if (NX.onLeave) { NX.onLeave(); NX.onLeave = null; }
    NX.onLeave = window.NXHQ3D.mount(document.getElementById('hqCanvas'), {
      rooms: NX.HQ_ROOMS,
      employees: NX.state.employees,
      director: NX.state.director,
      isBusy: NX.hqIsBusy,
      openTasks: NX.hqOpenTasks,
      levelInfo: NX.levelInfo,
      xpOf: NX.empXp,
      counts: NX.counts(),
      evalCount: NX.state.evaluations.length,
      pendingPromos: NX.state.promotions.filter(function (x) { return x.status === 'pending'; }).length,
      onActions: function () { NX.act.hqActions(); },
      onPick: function (id) {
        if (id === NX.state.director.id) NX.go('employee', { id: id });
        else NX.go('employee', { id: id });
      },
      onRoom: function (key) {
        document.querySelectorAll('.hq-chip').forEach(function (c) {
          const on = c.dataset.room === key;
          c.classList.toggle('active', on);
          if (on && c.scrollIntoView) { try { c.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); } catch (e) { c.scrollIntoView(); } }
        });
      }
    });
    const load = document.getElementById('hqLoading');
    if (load) load.hidden = true;
    NX.syncHud();
    setTimeout(NX.syncHud, 150);
    if (!window.__hudSyncBound) {
      window.__hudSyncBound = true;
      window.addEventListener('resize', function () { NX.syncHud(); });
      window.addEventListener('orientationchange', function () { setTimeout(NX.syncHud, 260); });
    }
  } catch (err) {
    console.error(err);
    fail('تعذّر تشغيل WebGL: ' + err.message);
  }
};

NX.act.hqRoom = function (d) {
  if (window.NXHQ3D && window.NXHQ3D.goRoom) window.NXHQ3D.goRoom(d.room);
  document.querySelectorAll('.hq-chip').forEach(function (c) {
    const on = c.dataset.room === d.room;
    c.classList.toggle('active', on);
    if (on && c.scrollIntoView) { try { c.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); } catch (e) { c.scrollIntoView(); } }
  });
};
NX.act.hqReset = function () { if (window.NXHQ3D && window.NXHQ3D.reset) window.NXHQ3D.reset(); };
NX.act.hqFull = function () {
  const s = document.getElementById('hqStage');
  if (!s) return;
  if (!document.fullscreenElement) { if (s.requestFullscreen) s.requestFullscreen(); }
  else if (document.exitFullscreen) document.exitFullscreen();
};
NX.act.hqRetry = function () { location.reload(); };

NX.act.hqActions = function () {
  const items = [
    ['newTask', 'إنشاء مهمة وإسنادها'],
    ['awardXp', 'منح خبرة XP بدليل'],
    ['recommendPromo', 'توصية بترقية'],
    ['genReport', 'إصدار تقرير تنفيذي'],
    ['newMeeting', 'جدولة اجتماع'],
    ['logProblem', 'تسجيل مشكلة'],
    ['newKnowledge', 'إضافة إلى ذكاء الشركة'],
    ['newIdea', 'تسجيل فكرة وتقييمها'],
    ['newEvaluation', 'تقييم شهري']
  ];
  NX.modal({
    title: 'أدوات الإدارة — من مكتب المدير',
    body: '<div class="note small">هذه نفس أدوات لوحة الإدارة، تُنفَّذ من داخل المقر وتُسجَّل باسم ' +
      NX.esc(NX.actorName()) + '.</div><div class="grid" style="gap:8px;margin-top:10px">' +
      items.map(function (it) {
        return '<button class="btn" data-act="' + it[0] + '" type="button" style="justify-content:flex-start">' + NX.esc(it[1]) + '</button>';
      }).join('') + '</div>' +
      '<div class="divider"></div><div class="row">' +
      '<button class="btn" data-act="go" data-screen="dashboard" type="button">لوحة الإدارة</button>' +
      '<button class="btn" data-act="go" data-screen="tasks" type="button">كل المهام</button>' +
      '<button class="btn" data-act="go" data-screen="approvals" type="button">الموافقات</button></div>'
  });
};

/* المشهد يبدأ تحت صف شرائح الغرف مهما كان عدد صفوفها (لا شرائح فوق الغرفة) */
NX.syncHud = function () {
  const hud = document.getElementById('hqHud');
  const cv = document.getElementById('hqCanvas');
  const stage = document.getElementById('hqStage');
  if (!hud || !cv || !stage) return;
  const hb = hud.getBoundingClientRect();
  const sb = stage.getBoundingClientRect();
  const top = Math.max(0, Math.round(hb.bottom - sb.top) + 8);
  if (cv.style.top !== top + 'px') cv.style.top = top + 'px';
};

/* ============================ خريطة المقر (2D) ============================ */
/* الغرف العشر كما في المواصفة. كل غرفة تعرض موظفيها من السجلات الفعلية،
   وإن لم يكن فيها أحد قال ذلك صراحةً بدل أن يخترع شاغلًا. */
NX.OFFICE_ROOMS = [
  { key: 'ceo', name: 'مكتب الرئيس التنفيذي', short: 'الرئيس', desc: 'المالك وحده — كل الاعتمادات تصدر من هنا', owner: true, match: [] },
  { key: 'director', name: 'مكتب المدير الإداري', short: 'المدير', desc: 'السيد حازم — الإسناد والمراجعة والملخص اليومي', director: true, match: ['منسق عمليات'] },
  { key: 'creative', name: 'الإبداع والإعلان', short: 'الإبداع', desc: 'أفكار وإبداع إعلاني', match: ['أفكار إبداعية', 'إبداع إعلاني'] },
  { key: 'visual', name: 'الوسائط البصرية والذكاء الاصطناعي', short: 'الوسائط', desc: 'برومبتات صور، بحث بصري، مونتاج فيديو', match: ['برومبتات الصور', 'بحث بصري', 'مونتاج'] },
  { key: 'audio', name: 'الصوت والموسيقى', short: 'الصوت', desc: 'مؤثرات صوتية وبحث موسيقي', match: ['مؤثرات صوتية', 'بحث موسيقي'] },
  { key: 'research', name: 'البحث بالذكاء الاصطناعي', short: 'البحث', desc: 'أدوات الذكاء الاصطناعي', match: ['أدوات ذكاء'] },
  { key: 'social', name: 'السوشيال ميديا', short: 'السوشيال', desc: 'تحليل ترندات المحتوى', match: ['ترندات'] },
  { key: 'quality', name: 'ضبط الجودة', short: 'الجودة', desc: 'مراجعة المخرجات قبل العرض', match: ['جودة'] },
  { key: 'hr', name: 'الموارد البشرية', short: 'الموارد', desc: 'التقييمات والترقيات وخطط التطوير', match: [], hr: true },
  { key: 'meeting', name: 'قاعة الاجتماعات', short: 'الاجتماعات', desc: 'الاجتماعات والقرارات المسجّلة', match: [], meeting: true }
];

NX.officeRoomMembers = function (room) {
  if (!room) return [];
  if (room.owner) return [];
  const emps = NX.state.employees || [];
  if (room.director) return emps.filter(function (e) { return (room.match || []).some(function (k) { return String(e.position || '').indexOf(k) >= 0; }); });
  if (!room.match || !room.match.length) return [];
  return emps.filter(function (e) {
    return room.match.some(function (k) { return String(e.position || '').indexOf(k) >= 0; });
  });
};

NX.officeRoomStats = function (room) {
  const members = NX.officeRoomMembers(room);
  const ids = members.map(function (e) { return e.id; });
  const tasks = (NX.state.tasks || []).filter(function (t) { return ids.indexOf(t.assigneeId) >= 0; });
  const open = tasks.filter(function (t) { return t.status !== 'completed' && t.status !== 'canceled'; });
  const done = tasks.filter(function (t) { return t.status === 'completed'; });
  const xp = members.reduce(function (a, e) { return a + NX.empXp(e.id); }, 0);
  return { members: members, tasks: tasks, open: open, done: done, xp: xp };
};

NX.register('office', {
  title: 'خريطة المقر',
  render: function (p) {
    const sel = (p && p.room) || NX.ui.tab.officeRoom || '';
    const rooms = NX.OFFICE_ROOMS;
    let totalOpen = 0, empty = 0;
    rooms.forEach(function (r) { const s = NX.officeRoomStats(r); totalOpen += s.open.length; if (!s.members.length && !r.owner && !r.hr && !r.meeting) empty++; });

    let html = '<div class="page-head"><div><h1>خريطة المقر — عشرة أماكن</h1>' +
      '<div class="sub">' + rooms.length + ' غرفة · ' + totalOpen + ' مهمة مفتوحة · ' + empty + ' غرفة بلا موظف مسند · كل رقم من السجلات</div></div>' +
      '<div class="spacer"></div><button class="btn" data-act="go" data-screen="hq">المقر ثلاثي الأبعاد</button></div>';

    html += '<div class="floor"><div class="floor-head"><span class="floor-title">الطابق الإداري</span>' +
      '<span class="floor-legend">' + rooms.length + ' غرفة · اضغط أي غرفة لعرض من فيها</span></div>' +
      '<div class="office-map">' + rooms.map(function (r, ri) {
      const s = NX.officeRoomStats(r);
      const busy = s.members.filter(function (e) { return (NX.state.tasks || []).some(function (t) { return t.assigneeId === e.id && t.status !== 'completed' && t.status !== 'canceled'; }); }).length;
      let stateLine;
      if (r.owner) stateLine = 'المالك — إياد ياسر';
      else if (r.hr) stateLine = 'شاشة الموارد البشرية';
      else if (r.meeting) stateLine = 'لا اجتماعات مسجّلة بعد';
      else if (!s.members.length) stateLine = 'لا موظف مسند إلى هذه الغرفة';
      else stateLine = s.members.length + ' موظفًا · ' + busy + ' مشغول · ' + s.open.length + ' مهمة مفتوحة';
      return '<button class="room' + (sel === r.key ? ' on' : '') + '" data-act="openRoom" data-id="' + NX.attr(r.key) + '">' +
        '<div class="room-top"><span class="room-name">' + NX.esc(r.name) + '</span>' +
        '<span class="room-badge">' + (r.owner ? '★' : (s.members.length || 0)) + '</span>' +
        '<span class="room-num">' + (ri + 1) + '</span></div>' +
        '<div class="room-desc">' + NX.esc(r.desc) + '</div>' +
        '<div class="room-state' + (s.members.length || r.owner || r.hr || r.meeting ? '' : ' empty') + '">' + NX.esc(stateLine) + '</div>' +
        '<div class="room-dots">' + s.members.slice(0, 6).map(function (e) {
          const isBusy = (NX.state.tasks || []).some(function (t) { return t.assigneeId === e.id && t.status !== 'completed' && t.status !== 'canceled'; });
          return '<span class="rdot' + (isBusy ? ' busy' : '') + '" title="' + NX.attr(e.name + ' — ' + e.position) + '"></span>';
        }).join('') + '</div></button>';
    }).join('') + '</div></div>';

    if (sel) {
      const r = rooms.filter(function (x) { return x.key === sel; })[0];
      if (r) {
        const s = NX.officeRoomStats(r);
        html += '<div class="card mt"><div class="card-h"><h3>' + NX.esc(r.name) + '</h3><div class="spacer"></div>' +
          '<span class="xs muted">' + NX.esc(r.desc) + '</span></div>';
        if (r.owner) {
          html += '<div class="small">هذه الغرفة للمالك وحده: الاعتماد والترقية والقرار لا يصدر من غيرها.</div>';
        } else if (!s.members.length) {
          html += NX.empty(r.hr ? 'شاشة الموارد البشرية تعرض التقييمات والترقيات' : (r.meeting ? 'لا اجتماعات مسجّلة بعد' : 'لا موظف مسند إلى هذه الغرفة — لا يُخترع شاغل لها'));
        } else {
          html += '<table class="tbl tbl-cards"><thead><tr><th>الموظف</th><th>الدور</th><th>المستوى</th><th>XP</th><th>مهام مفتوحة</th><th>الحالة</th></tr></thead><tbody>' +
            s.members.map(function (e) {
              const open = (NX.state.tasks || []).filter(function (t) { return t.assigneeId === e.id && t.status !== 'completed' && t.status !== 'canceled'; }).length;
              const xp = NX.empXp(e.id);
              const l = NX.levelInfo(xp);
              return '<tr class="clickable" data-act="openEmp" data-id="' + NX.attr(e.id) + '">' +
                '<td class="t-title">' + NX.personCell(e) + '</td>' +
                '<td class="small" data-l="الدور">' + NX.esc(e.position) + '</td>' +
                '<td data-l="المستوى">L' + l.level + ' · ' + NX.esc(l.name) + '</td>' +
                '<td class="num" data-l="XP">' + xp + '</td>' +
                '<td class="num" data-l="مهام مفتوحة">' + open + '</td>' +
                '<td data-l="الحالة">' + (e.aiActive === false ? '<span class="badge-i b-critical">غير مُنتج</span>' : (open ? '<span class="badge-i b-in_progress">مشغول</span>' : '<span class="badge-i b-completed">متاح</span>')) + '</td></tr>';
            }).join('') + '</tbody></table>';
          if (s.open.length) {
            html += '<div class="divider"></div><div class="small"><strong>مهام الغرفة المفتوحة:</strong></div><div class="tl mt-s">' +
              s.open.slice(0, 8).map(function (t) {
                return '<div class="tl-item"><div class="tl-t"><span class="mono xs">' + NX.esc(t.id) + '</span> ' + NX.esc(t.title) + '</div>' +
                  '<div class="tl-m">' + NX.statusBadge(t.status) + ' · ' + NX.fmtDate(t.deadline) + '</div></div>';
              }).join('') + '</div>';
          }
        }
        html += '</div>';
      }
    }

    html += '<div class="note mt"><strong>ما هذه الخريطة.</strong> الغرف عشر، والموظفون فيها حسب أدوارهم المسجّلة في دليل الشركة، والأرقام من المهام والخبرة الفعلية. الغرفة التي لا موظف لها تُقال بلا موظف. الحالة «مشغول» تعني مهمة مفتوحة مسندة إليه الآن، لا نشاطًا متخيَّلًا.</div>';
    return html;
  }
});

NX.act.openRoom = function (d) {
  NX.ui.tab.officeRoom = (NX.ui.tab.officeRoom === d.id) ? '' : d.id;
  NX.go('office', { room: NX.ui.tab.officeRoom });
};
