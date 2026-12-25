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
    notifications: [], problems: [], approvals: [], activity: [], reports: [],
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

NX.migrate = function (s) {
  const b = NX.blankState();
  Object.keys(b).forEach(function (k) { if (s[k] === undefined) s[k] = b[k]; });
  ['tasks', 'projects', 'meetings', 'xpTx', 'promotions', 'evaluations', 'devPlans', 'ideas',
    'ideaEvals', 'knowledge', 'channels', 'messages', 'notifications', 'problems', 'approvals',
    'activity', 'reports', 'employees'].forEach(function (k) {
      if (!Array.isArray(s[k])) s[k] = [];
    });
  s.settings = Object.assign({}, b.settings, s.settings || {});
  s.settings.levels = s.settings.levels && s.settings.levels.length === 7 ? s.settings.levels : b.settings.levels;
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
  el.textContent = 'التخزين المحلي: ' + kb + ' كيلوبايت · آخر حفظ ' + NX.fmtTime(NX.state.updatedAt);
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
  const levels = NX.state.settings.levels;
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
NX.priorityBadge = function (key) {
  const p = NX.PRIORITIES.filter(function (x) { return x.key === key; })[0];
  return '<span class="badge-i b-' + key + '">' + NX.esc(p ? p.label : key) + '</span>';
};
NX.severityBadge = function (key) {
  const map = { low: 'b-low', medium: 'b-normal', high: 'b-high', critical: 'b-critical' };
  const p = NX.SEVERITIES.filter(function (x) { return x.key === key; })[0];
  return '<span class="badge-i ' + (map[key] || 'b-normal') + '">' + NX.esc(p ? p.label : key) + '</span>';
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
NX.empty = function (msg, icon) {
  return '<div class="empty"><span class="big">' + (icon || '◌') + '</span>' + NX.esc(msg) + '</div>';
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
      '<button class="icon-btn" data-close="1" type="button" aria-label="إغلاق">✕</button></div>' +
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
  items.forEach(function (it, i) {
    const bh = Math.max(2, Math.round((it.value / max) * (h - pad * 2)));
    const x = pad + i * (bw + gap);
    const y = h - pad - bh;
    bars += '<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + bh + '" rx="5" fill="' + (it.color || '#2f6fed') + '"><title>' + NX.esc(it.label + ': ' + it.value) + '</title></rect>';
    bars += '<text x="' + (x + bw / 2) + '" y="' + (y - 5) + '" font-size="10" fill="#64748b" text-anchor="middle">' + it.value + '</text>';
    labels += '<text x="' + (x + bw / 2) + '" y="' + (h - 8) + '" font-size="9.5" fill="#8a97ab" text-anchor="middle">' + NX.esc(it.label.length > 12 ? it.label.slice(0, 11) + '…' : it.label) + '</text>';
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
  const map = { approvals: c.pendingApprovals, problems: c.openProblems, tasks: c.overdueTasks };
  Object.keys(map).forEach(function (k) {
    const pill = document.querySelector('.nav-item[data-screen="' + k + '"] .pill');
    if (!pill) return;
    if (map[k] > 0) { pill.hidden = false; pill.textContent = map[k]; }
    else pill.hidden = true;
  });
};
