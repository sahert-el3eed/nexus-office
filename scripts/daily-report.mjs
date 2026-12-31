/* ============================================================
   NEXUS OFFICE — التقرير اليومي
   يُشغّله GitHub Actions كل يوم 12:00 بتوقيت القاهرة.
   يقرأ بيانات الشركة من Firestore (المصدر الحقيقي)، يبني تقريرًا
   من العمل المسجّل فعليًا، ويكتبه مستندًا في Firestore ليُسلَّم منه.
   لا يخترع أي نشاط: ما لم يُسجَّل في التطبيق لا يظهر في التقرير.
   ============================================================ */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const API_KEY = process.env.FB_API_KEY || 'AIzaSyCGJlI_oLLRlGKTL2HtGzfk6vEL9C83U9U';
const PROJECT = process.env.FB_PROJECT || 'nexus-office-20d98';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

/* ---------- أدوات Firestore REST ---------- */
function fromValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
  if ('mapValue' in v) {
    const out = {};
    const f = v.mapValue.fields || {};
    for (const k of Object.keys(f)) out[k] = fromValue(f[k]);
    return out;
  }
  return null;
}
function toValue(x) {
  if (x === null || x === undefined) return { nullValue: null };
  if (typeof x === 'string') return { stringValue: x };
  if (typeof x === 'boolean') return { booleanValue: x };
  if (typeof x === 'number') return Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  if (Array.isArray(x)) return { arrayValue: { values: x.map(toValue) } };
  if (typeof x === 'object') {
    const fields = {};
    for (const k of Object.keys(x)) fields[k] = toValue(x[k]);
    return { mapValue: { fields } };
  }
  return { nullValue: null };
}
function docToObj(doc) {
  const out = {};
  const f = doc.fields || {};
  for (const k of Object.keys(f)) out[k] = fromValue(f[k]);
  return out;
}

async function signIn() {
  const email = process.env.FB_BOT_EMAIL;
  const password = process.env.FB_BOT_PASS;
  if (!email || !password) throw new Error('FB_BOT_EMAIL / FB_BOT_PASS غير مضبوطين في أسرار المستودع');
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true })
  });
  if (!r.ok) throw new Error('فشل دخول حساب الأتمتة: ' + (await r.text()).slice(0, 300));
  return (await r.json()).idToken;
}

async function listCompanies(token) {
  const uids = (process.env.FB_COMPANY_UIDS || 'NwEHKd6l5eUka03NJ7Aq7lNfwT22,p9eAV4VlLFQWJcQp8hiy9TfaZ3g1')
    .split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  const out = [];
  for (const uid of uids) {
    const r = await fetch(`${BASE}/companies/${uid}`, { headers: { authorization: `Bearer ${token}` } });
    if (r.status === 404) { console.log('لا توجد شركة ' + uid); continue; }
    if (!r.ok) throw new Error('فشل قراءة الشركة ' + uid + ': ' + (await r.text()).slice(0, 200));
    out.push({ uid: uid, data: docToObj(await r.json()) });
  }
  return out;
}

/* بريد مالك الشركة: هوية حساب الشركة أولًا (كما كتبها التطبيق من الجلسة المسجّلة)،
   ثم حالة المالك، ثم إعدادات التقرير. لا عنوان احتياطي مشترك. */
function resolveRecipient(company, state) {
  const owner = (state && state.owner) || {};
  const settings = (state && state.settings) || {};
  const report = settings.report || {};
  const cands = [
    ['company_account', company && company.data && company.data.email],
    ['company_owner', owner.email],
    ['company_settings', report.email]
  ];
  for (let i = 0; i < cands.length; i++) {
    const v = String(cands[i][1] == null ? '' : cands[i][1]).trim();
    if (v && v.length <= 254 && !/[,;\s]/.test(v) && /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(v)) {
      return { email: v, source: cands[i][0] };
    }
  }
  return { email: '', source: 'none' };
}

/* يقرأ حالة الشركة من المجموعات المنفصلة، أو من المستند القديم إن لم تُرحَّل بعد */
async function loadCompanyState(token, company) {
  if (company.data && company.data.state) return company.data.state;
  const meta = await fetch(`${BASE}/companies/${company.uid}/data/meta`, { headers: { authorization: `Bearer ${token}` } });
  if (!meta.ok) return null;
  const metaObj = docToObj(await meta.json());
  const state = {};
  for (const k of ['owner', 'settings', 'director', 'schema']) if (metaObj[k] !== undefined) state[k] = metaObj[k];
  const cols = ['employees', 'tasks', 'projects', 'meetings', 'messages', 'reports', 'xpTx', 'approvals',
    'knowledge', 'activity', 'notifications', 'problems', 'ideas', 'ideaEvals', 'devPlans', 'promotions',
    'evaluations', 'channels'];
  for (const col of cols) {
    const r = await fetch(`${BASE}/companies/${company.uid}/${col}?pageSize=300`, { headers: { authorization: `Bearer ${token}` } });
    if (!r.ok) { state[col] = []; continue; }
    const j = await r.json();
    state[col] = (j.documents || []).map(docToObj);
  }
  return state;
}

async function readReportDoc(token, uid, dateKey) {
  const url = `${BASE}/reports/${uid}/daily/${dateKey}`;
  const r = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (r.status === 404) return null;
  if (!r.ok) return null;
  return docToObj(await r.json());
}

/* كتابة التقرير دون إعادة ضبط حالة التسليم:
   - المحتوى نفسه: تُحفظ حالة التسليم ومعرّف الرسالة كما هي (لا إرسال مكرر).
   - المحتوى تغيّر: تعود الحالة إلى stored ليتمكن المرحّل من إرسال النسخة المحدّثة. */
async function writeLog(token, uid, dateKey, payload) {
  const url = `${BASE}/reports/${uid}/daily/${dateKey}`;
  const existing = await readReportDoc(token, uid, dateKey);
  const next = Object.assign({}, payload);
  if (existing) {
    const sameContent = existing.contentHash && payload.contentHash && existing.contentHash === payload.contentHash;
    if (sameContent) {
      next.delivery = existing.delivery || payload.delivery;
      next.deliveredAt = existing.deliveredAt || null;
      next.gmailMessageId = existing.gmailMessageId || null;
      next.recipients = existing.recipients || null;
    } else if (existing.delivery === 'sent') {
      next.previousContentHash = existing.contentHash || null;
      next.delivery = 'stored';
    }
  }
  const body = { fields: {} };
  for (const k of Object.keys(next)) body.fields[k] = toValue(next[k]);
  const r = await fetch(url, {
    method: 'PATCH',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error('تعذّر كتابة مستند التقرير في Firestore: ' + (await r.text()).slice(0, 300));
}

/* عمل الموظفين الآلي: يكتبه employee-work.mjs تحت reports/{uid}/employeeWork/{date} */
async function readEmployeeWork(token, uid, date) {
  const r = await fetch(`${BASE}/reports/${uid}/employeeWork/${date}`, { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const o = docToObj(await r.json());
  if (!o || (!o.entries && o.ok !== false)) return null;
  return {
    ok: o.ok !== false,
    quota: !!o.quota,
    stage: o.stage || null,
    error: o.error || null,
    model: o.model || null,
    entries: Array.isArray(o.entries) ? o.entries : []
  };
}

/* ---------- بناء التقرير من الحالة الحقيقية ---------- */
const CAIRO = 'Africa/Cairo';
function fmt(d) {
  if (!d) return '—';
  const x = new Date(d);
  if (isNaN(x)) return '—';
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    timeZone: CAIRO, day: '2-digit', month: 'long', year: 'numeric'
  }).format(x);
}
function fmtTime(d) {
  const x = new Date(d);
  if (isNaN(x)) return '—';
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    timeZone: CAIRO, hour: '2-digit', minute: '2-digit'
  }).format(x);
}
function dayKey(d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function buildReport(state, now) {
  const since = new Date(now.getTime() - 24 * 3600 * 1000);
  const inWindow = function (ts) { return ts && new Date(ts) >= since && new Date(ts) <= now; };
  const tasks = state.tasks || [];
  const projects = state.projects || [];
  const activity = state.activity || [];
  const approvals = state.approvals || [];
  const problems = state.problems || [];
  const notifications = state.notifications || [];
  const meetings = state.meetings || [];
  const xpTx = state.xpTx || [];

  const empName = function (id) {
    const e = (state.employees || []).find(function (x) { return x.id === id; });
    return e ? e.name : (id || 'بدون موظف');
  };
  const projName = function (id) {
    const p = projects.find(function (x) { return x.id === id; });
    return p ? p.title : '';
  };

  const newTasks = tasks.filter(function (t) { return inWindow(t.createdAt); });
  const doneTasks = tasks.filter(function (t) { return inWindow(t.completedAt); });
  const openTasks = tasks.filter(function (t) { return t.status !== 'done' && t.status !== 'completed' && t.status !== 'canceled'; });
  const todayKey = dayKey(now);
  const overdue = openTasks.filter(function (t) { return t.deadline && t.deadline < todayKey; });
  const dayActivity = activity.filter(function (a) { return inWindow(a.ts); });
  const dayXp = xpTx.filter(function (x) { return inWindow(x.ts || x.createdAt); });
  const openApprovals = approvals.filter(function (a) { return a.status === 'pending' || a.status === 'open'; });
  const openProblems = problems.filter(function (p) { return p.status !== 'resolved' && p.status !== 'closed'; });
  const unread = notifications.filter(function (n) { return !n.read; });
  const dayMeetings = meetings.filter(function (m) { return inWindow(m.createdAt) || (m.date && String(m.date).slice(0, 10) === todayKey); });

  return {
    ownerName: (state.owner && state.owner.name) || 'المالك',
    email: (state.owner && state.owner.email) || (state.settings && state.settings.report && state.settings.report.email) || '',
    counts: {
      newTasks: newTasks.length, doneTasks: doneTasks.length, openTasks: openTasks.length,
      overdue: overdue.length, activity: dayActivity.length, xp: dayXp.length,
      approvals: openApprovals.length, problems: openProblems.length, unread: unread.length,
      meetings: dayMeetings.length, projects: projects.length
    },
    newTasks, doneTasks, overdue: overdue.slice(0, 12), dayActivity: dayActivity.slice(0, 20),
    openApprovals: openApprovals.slice(0, 10), openProblems: openProblems.slice(0, 10),
    unread: unread.slice(0, 10), dayMeetings,
    empName, projName
  };
}

/* ---------- بريد التقرير: HTML بجداول وأنماط سطرية فقط، بلا صور ولا خطوط خارجية ---------- */
const MAIL = {
  bg: '#eef2f7', card: '#ffffff', border: '#e3e9f2', ink: '#0f172a', navy: '#0f1e3d',
  muted: '#64748b', faint: '#94a3b8', warn: '#b45309', warnBg: '#fff7ed', warnBorder: '#fed7aa',
  ok: '#0f766e', okBg: '#f0fdfa', aiBg: '#f5f3ff', aiBorder: '#ddd6fe', aiInk: '#4c1d95'
};

function cutText(s, max) {
  const t = String(s || '').replace(/\s+\n/g, '\n').trim();
  if (t.length <= max) return { text: t, cut: false };
  const slice = t.slice(0, max);
  const at = Math.max(slice.lastIndexOf('\n'), slice.lastIndexOf('. '), slice.lastIndexOf('، '));
  return { text: (at > max * 0.6 ? slice.slice(0, at) : slice).trim(), cut: true };
}

function ltr(t) { return '<span dir="ltr" style="unicode-bidi:isolate">' + esc(String(t == null ? '' : t)) + '</span>'; }

function kpiCell(label, value, accent, full) {
  return '<td width="' + (full ? '100%' : '50%') + '" valign="top" style="padding:0 0 8px 0">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:' + MAIL.card + ';border:1px solid ' + MAIL.border + ';border-radius:12px">' +
    '<tr><td align="center" style="padding:14px 10px;font-family:Tahoma,Arial,sans-serif">' +
    '<div style="font-size:26px;line-height:1.1;font-weight:700;color:' + (accent || MAIL.navy) + '">' + esc(String(value)) + '</div>' +
    '<div style="font-size:12px;color:' + MAIL.muted + ';padding-top:6px">' + esc(label) + '</div>' +
    '</td></tr></table></td>';
}

function sectionTitle(text, note) {
  return '<div style="font-size:13px;font-weight:700;color:' + MAIL.navy + ';letter-spacing:.2px">' + esc(text) +
    (note ? ' <span style="font-weight:400;color:' + MAIL.faint + '">· ' + esc(note) + '</span>' : '') + '</div>';
}

function card(inner, pad) {
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:' + MAIL.card +
    ';border:1px solid ' + MAIL.border + ';border-radius:12px"><tr><td style="padding:' + (pad || '16px 18px') + ';font-family:Tahoma,Arial,sans-serif">' + inner + '</td></tr></table>';
}

function listBlock(items, max) {
  const rows = items.slice(0, max || 8).map(function (html, i) {
    return '<tr><td width="14" valign="top" style="padding:6px 0 0 0;color:' + MAIL.faint + ';font-size:13px">•</td>' +
      '<td valign="top" style="padding:6px 6px 0 0;font-size:14px;line-height:1.7;color:' + MAIL.ink + '">' + html + '</td></tr>';
  }).join('');
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">' + rows + '</table>';
}

function aiBlock(ai) {
  if (!ai) return '';
  if (ai.ok === false) {
    const why = ai.quota
      ? 'نفد الحد المجاني للنموذج اليوم، فلم يُكتب أي مخرج.'
      : 'تعذّر تشغيل النموذج اليوم، فلم يُكتب أي مخرج.';
    return card(
      '<div style="font-size:13px;font-weight:700;color:' + MAIL.warn + '">الموظفون الآليون · لم يعملوا اليوم</div>' +
      '<div style="font-size:14px;line-height:1.7;color:' + MAIL.ink + ';padding-top:8px">' + esc(why) +
      ' السكربت لا يخترع نتيجة عند الفشل.</div>' +
      (ai.error ? '<div style="font-size:12px;line-height:1.6;color:' + MAIL.muted + ';padding-top:8px;word-break:break-word">' + esc(String(ai.error).slice(0, 240)) + '</div>' : ''),
      '14px 18px'
    ).replace('border:1px solid ' + MAIL.border, 'border:1px solid ' + MAIL.warnBorder).replace('background:' + MAIL.card, 'background:' + MAIL.warnBg);
  }
  const entries = (ai.entries || []).map(function (e) {
    const isReview = e.role === 'review';
    const t = cutText(e.text, isReview ? 380 : 600);
    return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;border-top:1px solid ' + MAIL.aiBorder + '">' +
      '<tr><td style="padding-top:12px">' +
      '<div style="font-size:14px;font-weight:700;color:' + MAIL.ink + '">' + esc(e.employeeName || '') +
      ' <span style="font-weight:400;color:' + MAIL.aiInk + ';font-size:12px">· ' + esc(isReview ? 'مراجعة جودة' : 'مخرج جديد') + '</span></div>' +
      '<div style="font-size:11px;color:' + MAIL.faint + ';padding-top:3px">' + ltr(e.model || '') + (e.atText ? ' · ' + esc(e.atText) : '') + '</div>' +
      '<div style="font-size:11px;color:' + MAIL.aiInk + ';padding-top:2px">مخرج نموذج — ليس اعتمادًا بشريًا</div>' +
      (e.topic ? '<div style="font-size:12px;color:' + MAIL.muted + ';padding-top:6px">' + esc(e.topic) + '</div>' : '') +
      '<div style="font-size:14px;line-height:1.85;color:' + MAIL.ink + ';padding-top:8px;white-space:pre-wrap">' + esc(t.text) + (t.cut ? ' …' : '') + '</div>' +
      (t.cut ? '<div style="font-size:12px;color:' + MAIL.muted + ';padding-top:6px">باقي النص في التطبيق، داخل المهمة.</div>' : '') +
      '</td></tr></table>';
  }).join('');
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:' + MAIL.aiBg +
    ';border:1px solid ' + MAIL.aiBorder + ';border-radius:12px"><tr><td style="padding:14px 18px;font-family:Tahoma,Arial,sans-serif">' +
    '<div style="font-size:13px;font-weight:700;color:' + MAIL.aiInk + '">الموظفون الآليون</div>' +
    '<div style="font-size:12px;color:' + MAIL.muted + ';padding-top:4px">مخرج نصّي من نموذج مجاني. ليس اعتمادًا بشريًا، والقرار لك.</div>' +
    entries + '</td></tr></table>';
}

function reportHtml(rep, now) {
  const c = rep.counts;
  const attention = [];
  if (c.overdue) attention.push(['مهام متأخرة', c.overdue, MAIL.warn]);
  if (c.approvals) attention.push(['موافقات معلّقة', c.approvals, MAIL.warn]);
  if (c.problems) attention.push(['مشكلات مفتوحة', c.problems, MAIL.warn]);
  if (c.unread) attention.push(['تنبيهات غير مقروءة', c.unread, MAIL.navy]);
  const quiet = (c.newTasks + c.doneTasks + c.activity) === 0 && !rep.ai;

  const kpi = [];
  const single = ((c.openTasks ? 1 : 0) + (c.newTasks ? 1 : 0) + (c.doneTasks ? 1 : 0) + (c.overdue ? 1 : 0)) === 1;
  if (c.openTasks) kpi.push(kpiCell('مهام نشطة', c.openTasks, null, single));
  if (c.newTasks) kpi.push(kpiCell('جديدة اليوم', c.newTasks, null, single));
  if (c.doneTasks) kpi.push(kpiCell('أُنجزت اليوم', c.doneTasks, MAIL.ok, single));
  if (c.overdue) kpi.push(kpiCell('متأخرة', c.overdue, MAIL.warn, single));
  const kpiRows = [];
  for (let i = 0; i < kpi.length; i += 2) {
    kpiRows.push('<tr>' + kpi[i] + (kpi[i + 1] || '<td width="50%"></td>') + '</tr>');
  }

  const blocks = [];

  const ai = aiBlock(rep.ai);
  if (ai) blocks.push(ai);

  if (kpiRows.length) {
    blocks.push('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td>' + kpiRows.join('') + '</td></tr></table>');
  }

  if (quiet) {
    blocks.push(card('<div style="font-size:14px;line-height:1.8;color:' + MAIL.muted + '">لا يوجد عمل مسجّل في آخر 24 ساعة. هذا التقرير يعكس ما سُجّل فعلًا فقط.</div>'));
  }

  if (rep.doneTasks.length) {
    blocks.push(card(sectionTitle('ما تم إنجازه') + '<div style="height:6px"></div>' + listBlock(rep.doneTasks.map(function (t) {
      return '<b style="font-weight:700">' + esc(t.title) + '</b>' +
        '<span style="color:' + MAIL.muted + '">' + (t.projectId ? ' — ' + esc(rep.projName(t.projectId)) : '') + ' · ' + esc(rep.empName(t.assigneeId)) + '</span>';
    }), 8)));
  }

  if (rep.newTasks.length) {
    blocks.push(card(sectionTitle('مهام جديدة') + '<div style="height:6px"></div>' + listBlock(rep.newTasks.map(function (t) {
      return esc(t.title) + '<span style="color:' + MAIL.muted + '"> — ' + esc(rep.empName(t.assigneeId)) +
        (t.deadline ? ' · التسليم ' + ltr(t.deadline) : '') + '</span>';
    }), 8)));
  }

  if (attention.length) {
    const rows = attention.map(function (a, i) {
      const bb = i === attention.length - 1 ? '' : ';border-bottom:1px solid ' + MAIL.border;
      return '<tr><td style="padding:7px 0;font-size:14px;color:' + MAIL.ink + bb + '">' + esc(a[0]) + '</td>' +
        '<td align="left" style="padding:7px 0;font-size:15px;font-weight:700;color:' + a[2] + bb + '">' + a[1] + '</td></tr>';
    }).join('');
    blocks.push(card(sectionTitle('يحتاج انتباهك') + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:4px">' + rows + '</table>'));
  } else {
    blocks.push(card('<div style="font-size:14px;color:' + MAIL.ok + ';line-height:1.8">لا شيء يحتاج انتباهك اليوم: لا مهام متأخرة، ولا موافقات أو مشكلات معلّقة.</div>', '14px 18px'));
  }

  if (rep.dayActivity.length) {
    blocks.push(card(sectionTitle('آخر النشاط') + '<div style="height:4px"></div>' +
      listBlock(rep.dayActivity.map(function (a) {
        return '<span style="color:' + MAIL.faint + ';font-size:12px">' + esc(fmtTime(a.ts)) + '</span> ' +
          '<span style="font-weight:700">' + esc(a.actorName || '') + '</span>' +
          '<span style="color:' + MAIL.muted + '"> — ' + esc(a.action || '') + (a.detail ? ': ' + esc(String(a.detail).slice(0, 120)) : '') + '</span>';
      }), 8)));
  }

  return '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="light only"><title>' + esc('تقرير NEXUS OFFICE') + '</title></head>' +
    '<body style="margin:0;padding:0;background:' + MAIL.bg + '">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0">تقرير ' + esc(fmt(now)) + ' — ' + (rep.ai && rep.ai.entries ? 'مع مخرج الموظفين الآليين. ' : '') + 'أرقام اليوم وما يحتاج انتباهك.</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:' + MAIL.bg + '"><tr><td align="center" style="padding:18px 12px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%">' +

    '<tr><td style="background:' + MAIL.navy + ';border-radius:14px;padding:20px 20px 18px 20px;font-family:Tahoma,Arial,sans-serif" dir="rtl">' +
    '<div style="font-size:11px;letter-spacing:2px;color:#93a5c4">NEXUS OFFICE</div>' +
    '<div style="font-size:21px;font-weight:700;color:#ffffff;padding-top:8px;line-height:1.4">التقرير اليومي · ' + esc(fmt(now)) + '</div>' +
    '<div style="font-size:13px;color:#c7d2e5;padding-top:6px">' + esc(rep.ownerName) + ' · ' + esc(fmtTime(now)) + ' بتوقيت القاهرة</div>' +
    '</td></tr>' +

    blocks.map(function (b) { return '<tr><td style="height:12px;line-height:12px">&nbsp;</td></tr><tr><td>' + b + '</td></tr>'; }).join('') +

    '<tr><td style="height:18px;line-height:18px">&nbsp;</td></tr>' +
    '<tr><td align="center" style="font-family:Tahoma,Arial,sans-serif;font-size:11px;line-height:1.8;color:' + MAIL.faint + ';padding:0 12px">' +
    'تقرير آلي من NEXUS OFFICE — يُبنى من العمل المسجّل في حساب الشركة فقط، ولا يخترع نشاطًا.' +
    '</td></tr>' +
    '</table></td></tr></table></body></html>';
}

function reportText(rep, now) {
  const c = rep.counts;
  const lines = [];
  lines.push('NEXUS OFFICE — التقرير اليومي — ' + fmt(now));
  lines.push(rep.ownerName + ' · ' + fmtTime(now) + ' بتوقيت القاهرة');
  lines.push('');
  if ((c.newTasks + c.doneTasks + c.activity) === 0) {
    lines.push('لا يوجد عمل مسجّل خلال آخر 24 ساعة.');
  } else {
    lines.push('مهام جديدة: ' + c.newTasks + ' · مكتملة: ' + c.doneTasks + ' · نشاط: ' + c.activity + ' · خبرة: ' + c.xp);
  }
  lines.push('');
  lines.push('ما تم إنجازه:');
  lines.push(rep.doneTasks.length ? rep.doneTasks.map(function (t) { return '- ' + t.title + (t.projectId ? ' (' + rep.projName(t.projectId) + ')' : ''); }).join('\n') : '- لا شيء مسجّل');
  lines.push('');
  lines.push('مهام جديدة:');
  lines.push(rep.newTasks.length ? rep.newTasks.map(function (t) { return '- ' + t.title + ' — ' + rep.empName(t.assigneeId); }).join('\n') : '- لا شيء');
  lines.push('');
  lines.push('يحتاج انتباهك: متأخرة ' + c.overdue + ' · موافقات ' + c.approvals + ' · مشكلات ' + c.problems + ' · تنبيهات ' + c.unread + ' · مهام مفتوحة ' + c.openTasks);
  lines.push('');
  if (rep.ai) {
    lines.push('');
    if (rep.ai.ok === false) {
      lines.push('الموظفون الآليون: لم يعملوا اليوم — ' + (rep.ai.quota ? 'نفد الحد المجاني للنموذج.' : 'تعذّر تشغيل النموذج.') + ' لم يُكتب أي مخرج.');
    } else {
      lines.push('الموظفون الآليون (' + rep.ai.entries.length + ' مخرج، أنتجه نموذج ولم يعتمده إنسان):');
      rep.ai.entries.forEach(function (e) {
        const t = String(e.text || '').replace(/\s+/g, ' ').trim();
        lines.push('- ' + (e.employeeName || '') + ' · ' + (e.role === 'review' ? 'مراجعة' : 'مخرج') + ' · ' + (e.model || '') + ': ' + t.slice(0, 240) + (t.length > 240 ? ' …' : ''));
      });
    }
  }
  lines.push('آخر النشاط:');
  lines.push(rep.dayActivity.length ? rep.dayActivity.map(function (a) { return '- ' + fmtTime(a.ts) + ' ' + (a.actorName || '') + ': ' + (a.action || '') + (a.detail ? ' — ' + a.detail : ''); }).join('\n') : '- لا شيء مسجّل');
  return lines.join('\n');
}

/* ---------- التشغيل ---------- */

async function main() {
  const now = new Date();
  const token = await signIn();
  const companies = await listCompanies(token);
  if (!companies.length) {
    console.log('لا توجد شركة محفوظة في Firestore بعد — لا شيء لكتابته.');
    return;
  }
  for (const c of companies) {
    const state = await loadCompanyState(token, c);
    if (!state) { console.log('شركة بلا بيانات: ' + c.uid); continue; }
    const rep = buildReport(state, now);
    /* المستلم من سلطة الحساب، لا من حقل إعدادات وحده. */
    const rcpt = resolveRecipient(c, state);
    rep.email = rcpt.email;
    rep.recipientSource = rcpt.source;
    const date = dayKey(now);
    rep.ai = await readEmployeeWork(token, c.uid, date);
    const text = reportText(rep, now);
    /* موضوع خاص بكل شركة: عنوان حسابها نفسه (هو ما يميّز الحساب فعلًا).
       اسم المالك لا يكفي: شركتان قد يحمل الحالة فيهما الاسم نفسه، فيتطابق الموضوعان
       ويصطدم منع التكرار في المرحّل. العنوان لا يتكرر بين شركتين. */
    const title = 'تقرير NEXUS OFFICE — ' + fmt(now) + (rep.email ? ' — ' + rep.email : (rep.ownerName ? ' — ' + rep.ownerName : ''));
    const html = reportHtml(rep, now);
    const contentHash = crypto.createHash('sha256').update(text).digest('hex').slice(0, 32);
    await writeLog(token, c.uid, date, {
      date,
      generatedAt: now.toISOString(),
      html,
      contentHash,
      ownerName: rep.ownerName,
      /* عنوان مالك هذه الشركة فقط. لا عنوان احتياطي مشترك: تقرير بلا عنوان لا يُرسل. */
      toEmail: rep.email || '',
      recipientSource: rep.recipientSource || 'none',
      title,
      text,
      counts: rep.counts,
      timezone: 'Africa/Cairo',
      source: 'github-actions',
      delivery: 'stored',
      deliveredAt: null,
      gmailMessageId: null
    });
    /* فشل صريح لا صامت: سطر في سجل التشغيل باسم الشركة حين لا يوجد بريد مالك صالح. */
    if (!rep.email) {
      console.log('::warning::' + c.uid + ' — لا بريد مالك صالح (سجل الشركة ولا الإعدادات) — سيُكتب التقرير ولن يُرسَل لهذه الشركة.');
    }
    /* المستودع عام: لا يُطبع نص التقرير كاملًا في سجل التشغيل، فقط ملخص الأرقام. */
    console.log('كُتب تقرير ' + date + ' للشركة ' + c.uid + ' في reports/' + c.uid + '/daily/' + date +
      ' — مهام جديدة ' + rep.counts.newTasks + ' · مكتملة ' + rep.counts.doneTasks + ' · نشاط ' + rep.counts.activity +
      ' · موظفون آليون: ' + (rep.ai ? (rep.ai.ok ? (rep.ai.entries.length + ' مخرج') : 'لم يعملوا (مسجّل في التقرير)') : 'لا تشغيل مسجّل') +
      ' · مصدر المستلم: ' + (rep.recipientSource || 'none') +
      ' · طول النص ' + text.length + ' حرفًا');
  }
}

main().catch(function (e) {
  console.error('فشل التقرير اليومي: ' + (e && e.stack || e));
  process.exit(1);
});
