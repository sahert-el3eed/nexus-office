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

function reportHtml(rep, now) {
  const c = rep.counts;
  const li = function (arr, fn) {
    if (!arr.length) return '<li class="muted">لا شيء مسجّل</li>';
    return arr.map(function (x) { return '<li>' + fn(x) + '</li>'; }).join('');
  };
  const box = function (label, value) {
    return '<td style="padding:10px 12px;border:1px solid #e2e8f0;border-radius:8px;text-align:center">' +
      '<div style="font-size:22px;font-weight:700;color:#0f1e3d">' + value + '</div>' +
      '<div style="font-size:12px;color:#64748b">' + label + '</div></td>';
  };
  const nothing = (c.newTasks + c.doneTasks + c.activity) === 0;

  return `<!DOCTYPE html><html lang="ar" dir="rtl"><body style="margin:0;background:#f6f8fb;font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#0f172a">
<div style="max-width:640px;margin:0 auto;padding:24px">
  <div style="background:#0f1e3d;color:#fff;border-radius:12px;padding:18px 20px">
    <div style="font-size:13px;letter-spacing:1px;opacity:.75">NEXUS OFFICE</div>
    <div style="font-size:20px;font-weight:700;margin-top:4px">التقرير اليومي — ${esc(fmt(now))}</div>
    <div style="font-size:13px;opacity:.8;margin-top:4px">${esc(rep.ownerName)} · ${esc(fmtTime(now))} بتوقيت القاهرة</div>
  </div>

  <div style="background:#fff;border-radius:12px;padding:18px 20px;margin-top:16px;border:1px solid #e6ebf2">
    ${nothing
      ? '<div style="color:#64748b">لا يوجد عمل مسجّل في الشركة خلال آخر 24 ساعة. التطبيق لا يخترع نشاطًا: هذا التقرير يعكس ما سُجّل فعليًا فقط.</div>'
      : `<table style="width:100%;border-collapse:separate;border-spacing:6px"><tr>
          ${box('مهام جديدة', c.newTasks)}${box('مهام مكتملة', c.doneTasks)}${box('سجلات نشاط', c.activity)}${box('خبرة مكتسبة', c.xp)}
        </tr></table>`}
  </div>

  <div style="background:#fff;border-radius:12px;padding:18px 20px;margin-top:16px;border:1px solid #e6ebf2">
    <h3 style="margin:0 0 8px;font-size:15px">ما تم إنجازه</h3>
    <ul style="margin:0;padding-inline-start:18px;line-height:1.9;font-size:14px">
      ${li(rep.doneTasks, function (t) { return '<b>' + esc(t.title) + '</b>' + (t.projectId ? ' — ' + esc(rep.projName(t.projectId)) : '') + ' · ' + esc(rep.empName(t.assigneeId)); })}
    </ul>
  </div>

  <div style="background:#fff;border-radius:12px;padding:18px 20px;margin-top:16px;border:1px solid #e6ebf2">
    <h3 style="margin:0 0 8px;font-size:15px">مهام جديدة أُضيفت</h3>
    <ul style="margin:0;padding-inline-start:18px;line-height:1.9;font-size:14px">
      ${li(rep.newTasks, function (t) { return esc(t.title) + ' — ' + esc(rep.empName(t.assigneeId)) + (t.deadline ? ' · التسليم ' + esc(t.deadline) : ''); })}
    </ul>
  </div>

  <div style="background:#fff;border-radius:12px;padding:18px 20px;margin-top:16px;border:1px solid #e6ebf2">
    <h3 style="margin:0 0 8px;font-size:15px">يحتاج انتباهك</h3>
    <ul style="margin:0;padding-inline-start:18px;line-height:1.9;font-size:14px">
      <li>مهام متأخرة عن موعدها: <b>${c.overdue}</b></li>
      <li>موافقات معلّقة: <b>${c.approvals}</b></li>
      <li>مشكلات مفتوحة: <b>${c.problems}</b></li>
      <li>تنبيهات غير مقروءة: <b>${c.unread}</b></li>
      <li>إجمالي المهام المفتوحة: <b>${c.openTasks}</b></li>
    </ul>
  </div>

  <div style="background:#fff;border-radius:12px;padding:18px 20px;margin-top:16px;border:1px solid #e6ebf2">
    <h3 style="margin:0 0 8px;font-size:15px">آخر النشاط المسجّل</h3>
    <ul style="margin:0;padding-inline-start:18px;line-height:1.9;font-size:13px;color:#334155">
      ${li(rep.dayActivity, function (a) { return esc(fmtTime(a.ts)) + ' · ' + esc(a.actorName || '') + ' — ' + esc(a.action || '') + (a.detail ? ': ' + esc(a.detail) : ''); })}
    </ul>
  </div>

  <div style="color:#94a3b8;font-size:12px;margin-top:16px;text-align:center">
    تقرير آلي من NEXUS OFFICE — يُبنى من البيانات المحفوظة في حساب الشركة على Firestore.
  </div>
</div></body></html>`;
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
    const date = dayKey(now);
    const text = reportText(rep, now);
    const title = 'تقرير NEXUS OFFICE — ' + fmt(now) + (rep.email ? ' — ' + rep.email : '');
    const html = reportHtml(rep, now);
    const contentHash = crypto.createHash('sha256').update(text).digest('hex').slice(0, 32);
    await writeLog(token, c.uid, date, {
      date,
      generatedAt: now.toISOString(),
      html,
      contentHash,
      ownerName: rep.ownerName,
      toEmail: rep.email || 'iyadyassers@gmail.com',
      title,
      text,
      counts: rep.counts,
      timezone: 'Africa/Cairo',
      source: 'github-actions',
      delivery: 'stored',
      deliveredAt: null,
      gmailMessageId: null
    });
    console.log('كُتب تقرير ' + date + ' للشركة ' + c.uid + ' في reports/' + c.uid + '/daily/' + date);
    console.log('— نص التقرير —');
    console.log(text);
  }
}

main().catch(function (e) {
  console.error('فشل التقرير اليومي: ' + (e && e.stack || e));
  process.exit(1);
});
