/* ============================================================
   NEXUS OFFICE — النواة: الحالة، التخزين، الأدوات، الرسم، النوافذ
   ============================================================ */

NX.SCREENS = {};
NX.register = function (key, def) { NX.SCREENS[key] = def; };

NX.ui = { role: 'owner', screen: 'dashboard', params: {}, tab: {} };

/* ---------------- أدوات نصية ---------------- */
NX.esc = function (s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
};
NX.attr = function (s) { return NX.esc(s); };
NX.nl2br = function (s) { return NX.esc(s).replace(/\n/g, '<br>'); };

/* ---------------- الوقت والتواريخ ---------------- */
NX.LOC = 'ar-EG-u-nu-latn';
NX.now = function () { return new Date().toISOString(); };
NX.today = function () { return new Date().toISOString().slice(0, 10); };

NX.fmtDate = function (iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d)) return '—';
  return new Intl.DateTimeFormat(NX.LOC, { day: '2-digit', month: 'short', year: 'numeric' }).format(d);
};
NX.fmtDateTime = function (iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d)) return '—';
  return new Intl.DateTimeFormat(NX.LOC, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);
};
NX.fmtTime = function (iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d)) return '—';
  return new Intl.DateTimeFormat(NX.LOC, { hour: '2-digit', minute: '2-digit' }).format(d);
};
NX.monthKey = function (d) {
  const x = d ? new Date(d) : new Date();
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0');
};
NX.monthLabel = function (key) {
  if (!key) return '—';
  const [y, m] = key.split('-');
  const d = new Date(Number(y), Number(m) - 1, 1);
  return new Intl.DateTimeFormat(NX.LOC, { month: 'long', year: 'numeric' }).format(d);
};
NX.daysBetween = function (a, b) {
  const d1 = new Date(a), d2 = new Date(b);
  return Math.round((d2.setHours(0, 0, 0, 0) - d1.setHours(0, 0, 0, 0)) / 86400000);
};
NX.relTime = function (iso) {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return 'الآن';
  if (m < 60) return 'قبل ' + m + ' دقيقة';
  const h = Math.round(m / 60);
  if (h < 24) return 'قبل ' + h + ' ساعة';
  const d = Math.round(h / 24);
  if (d < 30) return 'قبل ' + d + ' يوم';
  return NX.fmtDate(iso);
};

/* ---------------- معرّفات ---------------- */
NX.seq = {};
NX.nextId = function (prefix, list, pad) {
  pad = pad || 4;
  let max = 0;
  (list || []).forEach(function (r) {
    const m = String(r.id || '').match(/(\d+)$/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  });
  return prefix + '-' + String(max + 1).padStart(pad, '0');
};
NX.uid = function (p) {
  return (p || 'id') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
};

/* ---------------- الحالة والتخزين ---------------- */
NX.state = null;

NX.blankState = function () {
  const s = {
    schema: 1,
    createdAt: NX.now(),
    updatedAt: NX.now(),
    owner: { name: 'إياد ياسر', passcodeHash: null, passcodeSalt: null, createdAt: null, lastLogin: null },
    director: JSON.parse(JSON.stringify(NX.DIRECTOR)),
    employees: [],
    tasks: [], projects: [], meetings: [], xpTx: [], promotions: [], evaluations: [], devPlans: [],
    ideas: [], ideaEvals: [], knowledge: [], channels: [], messages: [],
    notifications: [], problems: [], approvals: [], activity: [], reports: [], ceoChat: [], announcements: [],
    settings: JSON.parse(JSON.stringify(NX.DEFAULT_SETTINGS))
  };
  s.employees = NX.EMPLOYEES.map(function (e) {
    return Object.assign({}, JSON.parse(JSON.stringify(e)), {
      level: 1, xp: 0, status: 'available', joinedAt: NX.now(),
      notes: [], skills: [], createdAt: NX.now(), updatedAt: NX.now()
    });
  });
  return s;
};

NX.save = function () {
  try {
    NX.state.updatedAt = NX.now();
    localStorage.setItem(NX.APP.storageKey, JSON.stringify(NX.state));
    NX.updateStorageLine();
    if (NX.store && NX.store.queue) NX.store.queue(NX.state);
    return true;
  } catch (err) {
    NX.toast('تعذّر الحفظ في المتصفح: ' + err.message, 'err');
    return false;
  }
};

NX.load = function () {
  let raw = null;
  try { raw = localStorage.getItem(NX.APP.storageKey); } catch (e) { raw = null; }
  if (!raw) return null;
  try {
    const s = JSON.parse(raw);
    return NX.migrate(s);
  } catch (e) {
    console.error('state parse failed', e);
    return null;
  }
};

/* الشركة الوحيدة التي يعمل عليها الموظفون الآليون حاليًا */
NX.AI_WORKFORCE_UID = 'p9eAV4VlLFQWJcQp8hiy9TfaZ3g1';
NX.aiScope = function () {
  const uid = (NX.store && NX.store.uid) || (NX.state && NX.state.owner && NX.state.owner.uid) || '';
  return uid === NX.AI_WORKFORCE_UID ? 'only' : 'none';
};

NX.migrate = function (s) {
  const b = NX.blankState();
  Object.keys(b).forEach(function (k) { if (s[k] === undefined) s[k] = b[k]; });
  ['tasks', 'projects', 'meetings', 'xpTx', 'promotions', 'evaluations', 'devPlans', 'ideas',
    'ideaEvals', 'knowledge', 'channels', 'messages', 'notifications', 'problems', 'approvals',
    'activity', 'reports', 'employees', 'ceoChat', 'announcements'].forEach(function (k) {
      if (!Array.isArray(s[k])) s[k] = [];
    });
  s.settings = Object.assign({}, b.settings, s.settings || {});
  /* المستويات صارت خمسين. عتبات قديمة (7) تُستبدل بالجدول الجديد؛ الخبرة نفسها لا تُمس. */
  s.settings.levels = (s.settings.levels && s.settings.levels.length >= 50) ? s.settings.levels : b.settings.levels;
  s.settings.xpCriteria = s.settings.xpCriteria && s.settings.xpCriteria.length ? s.settings.xpCriteria : b.settings.xpCriteria;
  s.settings.hrWeights = s.settings.hrWeights && s.settings.hrWeights.length ? s.settings.hrWeights : b.settings.hrWeights;
  s.settings.ideaWeights = s.settings.ideaWeights && s.settings.ideaWeights.length ? s.settings.ideaWeights : b.settings.ideaWeights;
  s.settings.integrations = Object.assign({}, b.settings.integrations, s.settings.integrations || {});
  s.director = Object.assign({}, b.director, s.director || {});
  s.owner = Object.assign({}, b.owner, s.owner || {});
  return s;
};

NX.updateStorageLine = function () {
  const el = document.getElementById('storageLine');
  if (!el || !NX.state) return;
  let bytes = 0;
  try { bytes = new Blob([localStorage.getItem(NX.APP.storageKey) || '']).size; } catch (e) { bytes = 0; }
  const kb = (bytes / 1024).toFixed(1);
  const cloud = (NX.store && NX.store.statusText) ? NX.store.statusText() : 'وضع محلي';
  el.textContent = cloud + ' · نسخة محلية ' + kb + ' كيلوبايت · إصدار ' + NX.BUILD;
  const st = (NX.store && NX.store.status) || 'idle';
  const open = (NX.store && NX.store.unresolved) ? NX.store.unresolved().length : 0;
  const unsaved = (NX.store && NX.store.unsavedConflicts) ? NX.store.unsavedConflicts() : 0;
  el.dataset.sync = st;
  el.dataset.conflicts = String(open);
  /* لا «متزامن» أخضر مع تعارضات غير محلولة */
  el.classList.toggle('sync-ok', st === 'synced' && !open && !unsaved);
  el.classList.toggle('sync-warn', open > 0 || unsaved > 0);
  el.classList.toggle('sync-busy', st === 'uploading' || st === 'local' || st === 'uncertain');
  el.classList.toggle('sync-bad', st === 'failed' || st === 'offline');
};

/* ---------------- السجل والتنبيهات ---------------- */
NX.actorName = function () {
  return NX.ui.role === 'director' ? NX.state.director.name : (NX.state.owner.name || 'المالك');
};
NX.actorId = function () { return NX.ui.role === 'director' ? NX.state.director.id : 'OWNER'; };

NX.log = function (action, entityType, entityId, detail) {
  NX.state.activity.unshift({
    id: NX.uid('act'),
    ts: NX.now(),
    actorId: NX.actorId(),
    actorName: NX.actorName(),
    role: NX.ui.role,
    action: action,
    entityType: entityType || '',
    entityId: entityId || '',
    detail: detail || ''
  });
  if (NX.state.activity.length > 800) NX.state.activity.length = 800;
};

NX.notify = function (type, title, body, link) {
  NX.state.notifications.unshift({
    id: NX.uid('ntf'), ts: NX.now(), type: type, title: title, body: body || '', link: link || null, read: false
  });
  if (NX.state.notifications.length > 300) NX.state.notifications.length = 300;
  NX.refreshBell();
};

NX.unreadCount = function () {
  return NX.state.notifications.filter(function (n) { return !n.read; }).length;
};

NX.refreshBell = function () {
  const b = document.getElementById('bellCount');
  if (!b || !NX.state) return;
  const n = NX.unreadCount();
  b.textContent = n > 99 ? '99+' : String(n);
  b.hidden = n === 0;
};

/* ---------------- المستويات والخبرة ---------------- */
NX.levelInfo = function (xp) {
  /* دفاعًا عن أي حالة قديمة وصلت من السحابة بلا ترحيل: الجدول خمسون دائمًا */
  const levels = (NX.state.settings.levels && NX.state.settings.levels.length >= 50)
    ? NX.state.settings.levels
    : (NX.DEFAULT_LEVELS || NX.state.settings.levels);
  let cur = levels[0], next = null;
  for (let i = 0; i < levels.length; i++) {
    if (xp >= levels[i].minXp) cur = levels[i];
    else { next = levels[i]; break; }
  }
  const base = cur.minXp;
  const target = next ? next.minXp : cur.minXp;
  const pct = next ? Math.max(0, Math.min(100, Math.round(((xp - base) / (target - base)) * 100))) : 100;
  return { level: cur.level, name: cur.name, nameEn: cur.nameEn, minXp: base, next: next, xpToNext: next ? Math.max(0, next.minXp - xp) : 0, pct: pct };
};

/* حساب الأوسمة من السجلات فقط: كل وسم له شرط يُقرأ من state، لا من قائمة يدوية */
NX.empBadges = function (empId) {
  const st = NX.state || {};
  const xpTx = (st.xpTx || []).filter(function (t) { return t.employeeId === empId; });
  const aiTx = xpTx.filter(function (t) { return t.source === 'ai_work'; });
  const xp = xpTx.reduce(function (a, t) { return a + Number(t.amount || 0); }, 0);
  const tasks = (st.tasks || []).filter(function (t) { return t.assigneeId === empId; });
  const done = tasks.filter(function (t) { return t.status === 'completed'; });
  const reviews = tasks.filter(function (t) { return t.aiRunId && /مراجعة/.test(t.title || ''); });
  const kb = (st.knowledge || []).filter(function (k) { return k.employeeId === empId; });
  const mtg = (st.meetings || []).filter(function (m) { return (m.participantIds || []).indexOf(empId) >= 0; });
  const promo = (st.approvals || []).filter(function (a) { return a.type === 'nomination' && a.employeeId === empId && a.status === 'approved'; });
  const has = {
    first_deliverable: aiTx.length >= 1,
    ten_deliverables: aiTx.length >= 10,
    first_approval: done.length >= 1,
    five_approvals: done.length >= 5,
    reviewer: reviews.length >= 1,
    knowledge: kb.length >= 1,
    meeting: mtg.length >= 1,
    promoted: promo.length >= 1,
    hundred_xp: xp >= 100,
    thousand_xp: xp >= 1000
  };
  return (NX.BADGES || []).map(function (b) {
    return { key: b.key, name: b.name, desc: b.desc, earned: !!has[b.key] };
  });
};

NX.personById = function (id) {
  if (!id) return null;
  if (id === NX.state.director.id) return NX.state.director;
  return NX.state.employees.filter(function (e) { return e.id === id; })[0] || null;
};
NX.empById = function (id) { return NX.state.employees.filter(function (e) { return e.id === id; })[0] || null; };

NX.empXp = function (empId) {
  return NX.state.xpTx.filter(function (t) { return t.employeeId === empId; })
    .reduce(function (a, t) { return a + Number(t.amount || 0); }, 0);
};

NX.recalcLevel = function (empId) {
  const emp = NX.empById(empId);
  if (!emp) return null;
  const xp = NX.empXp(empId);
  emp.xp = xp;
  emp.level = NX.levelInfo(xp).level;
  emp.updatedAt = NX.now();
  return emp;
};

NX.recalcAll = function () {
  /* جدول المستويات خمسون دائمًا: أي حالة قديمة من السحابة تُصحَّح هنا مرة واحدة */
  if (!NX.state.settings.levels || NX.state.settings.levels.length < 50) {
    NX.state.settings.levels = JSON.parse(JSON.stringify(NX.DEFAULT_LEVELS));
  }
  NX.state.employees.forEach(function (e) { NX.recalcLevel(e.id); });
  NX.state.director.xp = NX.empXp(NX.state.director.id);
  NX.state.director.level = NX.levelInfo(NX.state.director.xp).level;
};

/* ---------------- المهام: أدوات ---------------- */
NX.taskById = function (id) { return NX.state.tasks.filter(function (t) { return t.id === id; })[0] || null; };
NX.projectById = function (id) { return NX.state.projects.filter(function (p) { return p.id === id; })[0] || null; };

NX.isOverdue = function (t) {
  if (!t || !t.deadline) return false;
  if (t.status === 'completed') return false;
  return NX.daysBetween(new Date(), t.deadline) < 0;
};
NX.openTask = function (t) { return t.status !== 'completed'; };

NX.counts = function () {
  const t = NX.state.tasks;
  return {
    employees: NX.state.employees.length,
    activeTasks: t.filter(function (x) { return ['assigned', 'in_progress', 'under_review', 'blocked'].indexOf(x.status) >= 0; }).length,
    completedTasks: t.filter(function (x) { return x.status === 'completed'; }).length,
    pendingTasks: t.filter(function (x) { return x.status === 'pending' || x.status === 'assigned'; }).length,
    overdueTasks: t.filter(NX.isOverdue).length,
    rejectedTasks: t.filter(function (x) { return x.status === 'rejected'; }).length,
    activeProjects: NX.state.projects.filter(function (p) { return p.status !== 'completed' && p.status !== 'archived'; }).length,
    openProblems: NX.state.problems.filter(function (p) { return p.status !== 'resolved'; }).length,
    pendingApprovals: NX.state.approvals.filter(function (a) { return a.status === 'pending'; }).length
      + NX.state.promotions.filter(function (p) { return p.status === 'pending'; }).length,
    knowledge: NX.state.knowledge.length,
    ideas: NX.state.ideas.length,
    reports: NX.state.reports.length
  };
};

/* ---------------- شرائح وعناصر واجهة ---------------- */
NX.statusBadge = function (key) {
  const s = NX.TASK_STATUSES.filter(function (x) { return x.key === key; })[0];
  return '<span class="badge-i b-' + key + '">' + NX.esc(s ? s.label : key) + '</span>';
};
/* أي قيمة إنجليزية قديمة أو غريبة تُعرض بالعربية، ولا تظهر خامة في الواجهة */
NX.ENUM_AR = {
  low: 'منخفضة', normal: 'عادية', medium: 'متوسطة', high: 'عالية', critical: 'حرجة', urgent: 'عاجلة',
  pending: 'بالانتظار', assigned: 'مُسندة', in_progress: 'قيد التنفيذ', under_review: 'تحت المراجعة',
  blocked: 'متعطلة', completed: 'مكتملة', rejected: 'مرفوضة', canceled: 'ملغاة', cancelled: 'ملغاة',
  open: 'مفتوحة', closed: 'مغلقة', resolved: 'محلولة', active: 'نشط', archived: 'مؤرشف',
  draft: 'مسودة', approved: 'معتمدة', answered: 'أُجيب', queued: 'بانتظار التشغيل', failed: 'فشل', quota: 'خلصت الحصة',
  manual: 'يدوي', simulation: 'محاكاة'
};
NX.enumLabel = function (key) {
  if (key === null || key === undefined || key === '') return '—';
  const k = String(key);
  return NX.ENUM_AR[k] || k;
};

NX.priorityBadge = function (key) {
  const p = NX.PRIORITIES.filter(function (x) { return x.key === key; })[0];
  return '<span class="badge-i b-' + NX.attr(key || 'normal') + '">' + NX.esc(p ? p.label : NX.enumLabel(key)) + '</span>';
};
NX.severityBadge = function (key) {
  const map = { low: 'b-low', medium: 'b-normal', high: 'b-high', critical: 'b-critical' };
  const p = NX.SEVERITIES.filter(function (x) { return x.key === key; })[0];
  return '<span class="badge-i ' + (map[key] || 'b-normal') + '">' + NX.esc(p ? p.label : NX.enumLabel(key)) + '</span>';
};
NX.avatar = function (person, cls) {
  if (!person) return '<div class="av ' + (cls || '') + '">?</div>';
  const initials = person.name === NX.state.director.name ? 'ح' : person.name.trim().charAt(0);
  const isDir = person.id === NX.state.director.id;
  return '<div class="av ' + (isDir ? 'dir ' : '') + (cls || '') + '">' + NX.esc(initials) + '</div>';
};
NX.personCell = function (person) {
  if (!person) return '<span class="muted">—</span>';
  return '<div class="emp-cell">' + NX.avatar(person, 'sm') +
    '<div><div class="n">' + NX.esc(person.name) + '</div><div class="p">' + NX.esc(person.position) + '</div></div></div>';
};
NX.levelChip = function (xp) {
  const l = NX.levelInfo(xp);
  return '<span class="level-chip">L' + l.level + ' · ' + NX.esc(l.name) + '</span>';
};
/* ---------------- أيقونات SVG (لا تعتمد على خطوط الإيموجي) ---------------- */
NX.ICONS = {
  grid: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6"/>',
  star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.9z"/>',
  building: '<path d="M4 21V5.5A1.5 1.5 0 015.5 4h7A1.5 1.5 0 0114 5.5V21"/><path d="M14 10h4.5A1.5 1.5 0 0120 11.5V21"/><path d="M2.5 21h19"/><path d="M7 8h4M7 12h4M7 16h4"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.2 2.7-5.2 6-5.2s6 2 6 5.2"/><path d="M16.5 5.2a3.2 3.2 0 010 5.9"/><path d="M18 14.4c1.9.6 3 2.2 3 4.3"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  layers: '<path d="M12 3.2l8.5 4.6-8.5 4.6L3.5 7.8z"/><path d="M3.5 12.2l8.5 4.6 8.5-4.6"/><path d="M3.5 16.4l8.5 4.6 8.5-4.6"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2.2"/><path d="M3.6 6.4L12 13l8.4-6.6"/>',
  trend: '<path d="M3.5 16.5l5.5-5.5 3.5 3.5 7-7"/><path d="M15.5 7.5h4v4"/>',
  person: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c0-3.6 3.1-5.8 7-5.8s7 2.2 7 5.8"/>',
  bulb: '<path d="M9.2 17.5h5.6"/><path d="M10 20.5h4"/><path d="M12 3.5a5.8 5.8 0 013.4 10.5c-.5.4-.7.9-.7 1.5H9.3c0-.6-.2-1.1-.7-1.5A5.8 5.8 0 0112 3.5z"/>',
  spark: '<path d="M12 3.5l2 5.4 5.4 2-5.4 2-2 5.4-2-5.4-5.4-2 5.4-2z"/><path d="M18.5 16.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
  report: '<path d="M6 3.5h8l4.5 4.5v12a1.5 1.5 0 01-1.5 1.5H6a1.5 1.5 0 01-1.5-1.5V5A1.5 1.5 0 016 3.5z"/><path d="M13.5 3.6V8.5H18"/><path d="M8 12.5h8M8 16.5h5"/>',
  check: '<path d="M4.5 12.8l5 5L19.5 7"/>',
  alert: '<path d="M12 3.8l8.7 15.4H3.3z"/><path d="M12 9.6v4.2M12 16.6h.01"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3.2 2"/>',
  wallet: '<rect x="3" y="6" width="18" height="13" rx="2.2"/><path d="M3 10h18"/><path d="M16.5 14.6h1.5"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3.2v2.4M12 18.4v2.4M4.8 7.9l2 1.2M17.2 14.9l2 1.2M4.8 16.1l2-1.2M17.2 9.1l2-1.2"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  search: '<circle cx="10.8" cy="10.8" r="6.3"/><path d="M15.5 15.5l4.2 4.2"/>',
  bell: '<path d="M18 9.5a6 6 0 10-12 0c0 4.2-1.6 5.6-1.6 5.6h15.2S18 13.7 18 9.5z"/><path d="M10 18.6a2.2 2.2 0 004 0"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2.2"/><path d="M8 10.5V8a4 4 0 018 0v2.5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  dot: '<circle cx="12" cy="12" r="3.5"/>',
  box: '<path d="M12 3.5l8 4.3v8.4l-8 4.3-8-4.3V7.8z"/><path d="M4.3 8l7.7 4.2 7.7-4.2M12 12.2v8.3"/>'
};
/* رموز قديمة كانت تُمرر كنص — تُحوَّل إلى أيقونة SVG */
NX.GLYPH_ICON = { '◌': 'dot', '▦': 'grid', '◈': 'layers', '▣': 'report', '≡': 'list', '★': 'star', '◱': 'building', '☰': 'menu', '▤': 'list', '✉': 'mail', '↑': 'trend', '♟': 'users', '◍': 'bulb', '◇': 'spark', '✓': 'check', '!': 'alert', '¤': 'wallet', '⚙': 'gear' };
NX.icon = function (name, cls) {
  const p = NX.ICONS[name] || NX.ICONS[NX.GLYPH_ICON[name]] || NX.ICONS.dot;
  return '<svg class="ico-svg ' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
};

NX.empty = function (msg, icon) {
  return '<div class="empty"><span class="big">' + NX.icon(icon || 'dot') + '</span>' + NX.esc(msg) + '</div>';
};
NX.progressBar = function (pct, cls) {
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  return '<div class="bar ' + (cls || '') + '"><i style="width:' + p + '%"></i></div>';
};
NX.optionList = function (list, selected) {
  return list.map(function (o) {
    return '<option value="' + NX.attr(o.key) + '"' + (o.key === selected ? ' selected' : '') + '>' + NX.esc(o.label) + '</option>';
  }).join('');
};
NX.empOptions = function (selected, includeDirector) {
  let html = '<option value="">— اختر موظفًا —</option>';
  if (includeDirector) {
    html += '<option value="' + NX.attr(NX.state.director.id) + '"' + (selected === NX.state.director.id ? ' selected' : '') + '>' + NX.esc(NX.state.director.name) + ' — ' + NX.esc(NX.state.director.position) + '</option>';
  }
  NX.state.employees.forEach(function (e) {
    html += '<option value="' + NX.attr(e.id) + '"' + (selected === e.id ? ' selected' : '') + '>' + NX.esc(e.name) + ' — ' + NX.esc(e.position) + '</option>';
  });
  return html;
};

/* ---------------- رسائل ---------------- */
NX.toast = function (msg, type) {
  const root = document.getElementById('toastRoot');
  if (!root) return;
  const d = document.createElement('div');
  d.className = 'toast ' + (type || '');
  d.textContent = msg;
  root.appendChild(d);
  setTimeout(function () {
    d.style.transition = 'opacity .25s'; d.style.opacity = '0';
    setTimeout(function () { d.remove(); }, 260);
  }, 3200);
};

/* ---------------- نوافذ ---------------- */
NX.modal = function (opts) {
  const root = document.getElementById('modalRoot');
  if (opts.replace) { root.querySelectorAll('.modal-back').forEach(function (m) { m.remove(); }); }
  const id = NX.uid('mdl');
  const wrap = document.createElement('div');
  wrap.className = 'modal-back';
  wrap.id = id;
  wrap.innerHTML =
    '<div class="modal ' + (opts.wide ? 'wide' : '') + '" role="dialog" aria-modal="true">' +
      '<div class="modal-head"><h3>' + NX.esc(opts.title || '') + '</h3>' +
      '<button class="icon-btn" data-close="1" type="button" aria-label="إغلاق">' + NX.icon('close') + '</button></div>' +
      '<div class="modal-body">' + (opts.body || '') + '</div>' +
      (opts.footer === false ? '' : '<div class="modal-foot">' + (opts.footer || '<button class="btn" data-close="1" type="button">إغلاق</button>') + '</div>') +
    '</div>';
  root.appendChild(wrap);
  wrap.addEventListener('click', function (ev) {
    if (ev.target === wrap || ev.target.closest('[data-close]')) NX.closeModal(wrap);
  });
  if (opts.onMount) opts.onMount(wrap);
  const first = wrap.querySelector('input,select,textarea');
  if (first) setTimeout(function () { first.focus(); }, 40);
  return wrap;
};
NX.closeModal = function (which) {
  if (which) { which.remove(); return; }
  const all = document.querySelectorAll('#modalRoot .modal-back');
  if (all.length) all[all.length - 1].remove();
};
NX.confirm = function (title, message, onYes, yesLabel, danger) {
  NX.modal({
    title: title,
    body: '<p>' + NX.nl2br(message) + '</p>',
    footer: '<button class="btn" data-close="1" type="button">إلغاء</button>' +
      '<button class="btn ' + (danger ? 'danger' : 'primary') + ' right" id="cfmYes" type="button">' + NX.esc(yesLabel || 'تأكيد') + '</button>',
    onMount: function (w) {
      w.querySelector('#cfmYes').addEventListener('click', function () {
        NX.closeModal(w);
        onYes();
      });
    }
  });
};

/* ---------------- رسم بياني (SVG) ---------------- */
NX.chartBars = function (items, opts) {
  opts = opts || {};
  const w = opts.width || 520, h = opts.height || 190, pad = 26, gap = 10;
  const max = Math.max(1, Math.max.apply(null, items.map(function (i) { return i.value; })));
  const n = Math.max(1, items.length);
  const bw = Math.max(10, (w - pad * 2 - gap * (n - 1)) / n);
  let bars = '', labels = '';
  const narrowView = w < 460 || (typeof window !== 'undefined' && window.innerWidth && window.innerWidth < 560);
  items.forEach(function (it, i) {
    const bh = Math.max(2, Math.round((it.value / max) * (h - pad * 2)));
    const x = pad + i * (bw + gap);
    const y = h - pad - bh;
    bars += '<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + bh + '" rx="5" fill="' + (it.color || '#2f6fed') + '"><title>' + NX.esc(it.label + ': ' + it.value) + '</title></rect>';
    bars += '<text x="' + (x + bw / 2) + '" y="' + (y - 5) + '" font-size="10" fill="#64748b" text-anchor="middle">' + it.value + '</text>';
    /* على الشاشات الضيقة تُختصر التسميات الطويلة وتُخفَّض لتظهر بلا تزاحم */
    const narrow = narrowView;
    const cap = narrow ? 6 : 12;
    const short = it.label.length > cap ? it.label.slice(0, cap - 1) + '…' : it.label;
    labels += '<text x="' + (x + bw / 2) + '" y="' + (h - 8) + '" font-size="' + (narrow ? 8.5 : 9.5) + '" fill="#8a97ab" text-anchor="middle">' + NX.esc(short) + '</text>';
  });
  return '<svg class="chart" viewBox="0 0 ' + w + ' ' + h + '" role="img">' +
    '<line x1="' + pad + '" y1="' + (h - pad) + '" x2="' + (w - pad) + '" y2="' + (h - pad) + '" stroke="#e2e8f2"/>' +
    bars + labels + '</svg>';
};

NX.chartLine = function (points, opts) {
  opts = opts || {};
  const w = opts.width || 520, h = opts.height || 190, pad = 30;
  const max = Math.max(1, Math.max.apply(null, points.map(function (p) { return p.value; })));
  const n = points.length;
  if (!n) return NX.empty('لا توجد بيانات كافية للرسم');
  const step = n > 1 ? (w - pad * 2) / (n - 1) : 0;
  let path = '', dots = '', labels = '';
  points.forEach(function (p, i) {
    const x = pad + i * step;
    const y = h - pad - Math.round((p.value / max) * (h - pad * 2));
    path += (i === 0 ? 'M' : 'L') + x + ' ' + y + ' ';
    dots += '<circle cx="' + x + '" cy="' + y + '" r="3.5" fill="#2f6fed"><title>' + NX.esc(p.label + ': ' + p.value) + '</title></circle>';
    labels += '<text x="' + x + '" y="' + (h - 8) + '" font-size="9.5" fill="#8a97ab" text-anchor="middle">' + NX.esc(p.label) + '</text>';
  });
  return '<svg class="chart" viewBox="0 0 ' + w + ' ' + h + '" role="img">' +
    '<line x1="' + pad + '" y1="' + (h - pad) + '" x2="' + (w - pad) + '" y2="' + (h - pad) + '" stroke="#e2e8f2"/>' +
    '<path d="' + path + '" fill="none" stroke="#2f6fed" stroke-width="2.5" stroke-linejoin="round"/>' +
    dots + labels + '</svg>';
};

NX.chartRing = function (score, max, size, color) {
  const s = size || 64, r = (s / 2) - 5, c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, (Number(score) || 0) / (max || 100)));
  return '<svg class="score-ring" width="' + s + '" height="' + s + '" viewBox="0 0 ' + s + ' ' + s + '">' +
    '<circle cx="' + s / 2 + '" cy="' + s / 2 + '" r="' + r + '" fill="none" stroke="#eef2f9" stroke-width="7"/>' +
    '<circle cx="' + s / 2 + '" cy="' + s / 2 + '" r="' + r + '" fill="none" stroke="' + (color || '#2f6fed') + '" stroke-width="7" stroke-linecap="round" ' +
    'stroke-dasharray="' + (c * pct) + ' ' + c + '" transform="rotate(-90 ' + s / 2 + ' ' + s / 2 + ')"/>' +
    '<text x="' + s / 2 + '" y="' + (s / 2 + 4) + '" text-anchor="middle" font-size="13" font-weight="700" fill="#0f1e3d">' + (Number(score) || 0) + '</text></svg>';
};

/* ---------------- التنقل ---------------- */
NX.go = function (screen, params) {
  NX.ui.screen = screen;
  NX.ui.params = params || {};
  document.body.classList.remove('nav-open');
  const _bd = document.getElementById('navBackdrop');
  if (_bd) _bd.hidden = true;
  const _tb = document.querySelector('.topbar');
  if (_tb) _tb.classList.remove('search-open');
  const def = NX.SCREENS[screen];
  const view = document.getElementById('view');
  const crumb = document.getElementById('crumb');
  if (!def) { view.innerHTML = NX.empty('شاشة غير معروفة'); return; }
  crumb.textContent = def.title;
  document.querySelectorAll('.nav-item').forEach(function (b) {
    b.classList.toggle('active', b.dataset.screen === screen);
  });
  if (NX.onLeave) { try { NX.onLeave(); } catch (e) { console.error(e); } NX.onLeave = null; }
  view.innerHTML = '';
  try {
    view.innerHTML = def.render(NX.ui.params) || '';
  } catch (err) {
    console.error(err);
    view.innerHTML = '<div class="note bad">حدث خطأ في عرض الشاشة: ' + NX.esc(err.message) + '</div>';
  }
  if (def.after) { try { def.after(NX.ui.params); } catch (e) { console.error(e); } }
  window.scrollTo({ top: 0 });
  try { location.hash = '#' + screen; } catch (e) {}
  NX.renderNavBadges();
};

NX.renderNavBadges = function () {
  const c = NX.counts();
  const map = { approvals: c.pendingApprovals, problems: c.openProblems, tasks: c.overdueTasks, conflicts: (NX.store && NX.store.unresolved ? NX.store.unresolved().length : 0) };
  Object.keys(map).forEach(function (k) {
    const pill = document.querySelector('.nav-item[data-screen="' + k + '"] .pill');
    if (!pill) return;
    if (map[k] > 0) { pill.hidden = false; pill.textContent = map[k]; }
    else pill.hidden = true;
  });
};
