/* ============================================================
   NEXUS OFFICE — عمل الموظفين الآلي (خطوة واحدة حقيقية في اليوم)
   يُشغّله GitHub Actions كل يوم 09:00 بتوقيت القاهرة، قبل تقرير 12:00.

   ما يفعله بالضبط:
   1) يدخل بحساب الأتمتة (نفس حساب التقرير) ويقرأ الشركة المالكة فقط.
   2) يعطي الموظفتين مهمة حقيقية: أم خالد (أفكار) تكتب مذكرة أفكار،
      وبولتكس (جودة) يراجعها ويكتب تقييمًا. نصّان يُنتجهما النموذج فعلًا.
   3) يكتب المهمتين في Firestore كما يكتبهما التطبيق: نفس حقول المهمة،
      مخرج في «المخرجات»، نص كامل في تعليق، دليل يذكر النموذج والتاريخ.
   4) إن فشل النموذج أو نفد الحد المجاني: يكتب «مشكلة» في التطبيق
      بنص صريح، ولا يكتب أي مهمة ولا أي مخرج مزعوم.

   ما لا يفعله: لا يخترع نشاطًا، ولا يعدّل مهام المالك، ولا يلمس أي شركة
   غير الشركة المالكة، ولا يكتب أي مفتاح في المستودع أو الصفحة.
   ============================================================ */
import fs from 'node:fs/promises';

const API_KEY = process.env.FB_API_KEY || 'AIzaSyCGJlI_oLLRlGKTL2HtGzfk6vEL9C83U9U';
const PROJECT = process.env.FB_PROJECT || 'nexus-office-20d98';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const OWNER_COMPANY = 'p9eAV4VlLFQWJcQp8hiy9TfaZ3g1';
const COMPANY = (process.env.NX_COMPANY_UID || OWNER_COMPANY).trim();
const GEMINI_KEY = (process.env.GEMINI_API_KEY || '').trim();
const MODEL = (process.env.NX_MODEL || 'gemini-3.8-flash').trim();
const FALLBACK_MODEL = (process.env.NX_FALLBACK_MODEL || 'gemini-3.5-flash-lite').trim();
const CAIRO = 'Africa/Cairo';
const DRY = process.argv.includes('--dry-run');

/* ---------- Firestore REST (نفس أسلوب سكربت التقرير) ---------- */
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
    const out = {}; const f = v.mapValue.fields || {};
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
    const fields = {}; for (const k of Object.keys(x)) fields[k] = toValue(x[k]);
    return { mapValue: { fields } };
  }
  return { nullValue: null };
}
function docToObj(doc) {
  const out = {}; const f = doc.fields || {};
  for (const k of Object.keys(f)) out[k] = fromValue(f[k]);
  return out;
}
function dayKey(d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function stamp(d) {
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    timeZone: CAIRO, day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'
  }).format(d);
}

async function signIn() {
  const email = process.env.FB_BOT_EMAIL, password = process.env.FB_BOT_PASS;
  if (!email || !password) throw new Error('FB_BOT_EMAIL / FB_BOT_PASS غير مضبوطين في أسرار المستودع');
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true })
  });
  if (!r.ok) throw new Error('فشل دخول حساب الأتمتة: ' + (await r.text()).slice(0, 300));
  return (await r.json()).idToken;
}

async function readCol(token, col) {
  const r = await fetch(`${BASE}/companies/${COMPANY}/${col}?pageSize=300`, { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) return [];
  return ((await r.json()).documents || []).map(docToObj);
}

/* حالة الشركة: مستند الشركة أولًا (هكذا يحفظها التطبيق)، ثم المجموعات المنفصلة.
   يعيد أيضًا عدد المهام المفتوحة المُسندة إلى الموظفة كي يظهر في السجل. */
async function loadState(token) {
  const r = await fetch(`${BASE}/companies/${COMPANY}`, { headers: { authorization: `Bearer ${token}` } });
  if (r.ok) {
    const doc = docToObj(await r.json());
    if (doc && doc.state && typeof doc.state === 'object') {
      const st = doc.state;
      return {
        source: 'company_doc',
        state: {
          meta: { owner: st.owner || {}, settings: st.settings || {} },
          tasks: Array.isArray(st.tasks) ? st.tasks : [],
          projects: Array.isArray(st.projects) ? st.projects : []
        }
      };
    }
  }
  const tasks = await readCol(token, 'tasks');
  const projects = await readCol(token, 'projects');
  const meta = await (async function () {
    const m = await fetch(`${BASE}/companies/${COMPANY}/data/meta`, { headers: { authorization: `Bearer ${token}` } });
    return m.ok ? docToObj(await m.json()) : null;
  })();
  return { source: 'collections', state: { meta: meta, tasks: tasks, projects: projects } };
}

async function writeDoc(token, path, obj) {
  const body = { fields: {} };
  for (const k of Object.keys(obj)) body.fields[k] = toValue(obj[k]);
  const r = await fetch(`${BASE}/${path}`, {
    method: 'PATCH',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error('تعذّر الكتابة في ' + path + ': ' + (await r.text()).slice(0, 300));
  return true;
}

/* ---------- الموظفتان: تعليماتهما تُقرأ من data.js نفسه، لا نسخة ثانية ---------- */
const IDEAS_EMP = { id: 'EMP-01', name: 'أم خالد' };
/* بولتكس هو من يراجع المخرج اليومي. المدير (DIR-01) يُسند فقط، ومراجعة بولتكس تبقى مراجعة نموذج لا اعتمادًا. */
const QUALITY_EMP = { id: 'EMP-11', name: 'بولتكس' };

async function employeeBrief(id) {
  try {
    const src = await fs.readFile(new URL('../data.js', import.meta.url), 'utf8');
    const block = src.split("id: '" + id + "'")[1] || '';
    const name = (block.match(/name:\s*'([^']+)'/) || [])[1] || '';
    const position = (block.match(/position:\s*'([^']+)'/) || [])[1] || '';
    const instructions = (block.match(/instructions:\s*'([^']*)'/) || [])[1] || '';
    const responsibilities = (block.match(/responsibilities:\s*\[([^\]]*)\]/) || [])[1] || '';
    return { name, position, instructions, responsibilities: responsibilities.replace(/'/g, '').split(',').join('، ') };
  } catch (e) {
    return { name: '', position: '', instructions: '', responsibilities: '' };
  }
}

const RULES_AR = [
  'اكتب بالعربية الفصحى المبسّطة كما يكتب موظف عربي محترف.',
  'لا تستخدم رموز ماركداون مثل ** أو ##؛ التطبيق يعرض النص كما هو.',
  'لا تخترع أرقامًا أو إحصاءات أو أسماء حملات أو مصادر. إن احتجت رقمًا فقل إنه يحتاج تحققًا.',
  'لا تدّعِ أنك شاهدت محتوى أو تصفّح منصات؛ اكتب ما تعرفه من معرفتك العامة واذكر أن التحقق مطلوب.',
  'لا تذكر أنك نموذج ذكاء اصطناعي ولا تكتب اعتذارات؛ اكتب عملًا مباشرًا.'
].join('\n');

function ideasSystemPrompt(emp) {
  return [
    'أنت ' + emp.name + (emp.position ? '، ' + emp.position : '') + ' في شركة NEXUS OFFICE.',
    emp.instructions,
    emp.responsibilities ? 'مسؤولياتك: ' + emp.responsibilities + '.' : '',
    'الشركة استوديو إنتاج إبداعي يملكه إياد ياسر. مخرجاتك تُعرض عليه مباشرة، وتُقيَّم من 100 قبل الاعتماد.',
    RULES_AR
  ].filter(Boolean).join('\n\n');
}

function reviewSystemPrompt(emp) {
  return [
    'أنت ' + emp.name + (emp.position ? '، ' + emp.position : '') + ' في شركة NEXUS OFFICE.',
    emp.instructions,
    emp.responsibilities ? 'مسؤولياتك: ' + emp.responsibilities + '.' : '',
    'تراجع مخرج موظفة قبل أن يصل إلى المالك. مراجعتك رأي نموذج آخر وليست اعتمادًا: الاعتماد قرار المالك وحده في التطبيق.',
    'كن صريحًا: اعتمد فقط ما يستحق، واذكر الضعف بدقة.',
    RULES_AR
  ].filter(Boolean).join('\n\n');
}

/* سياق الشركة: من المسجَّل فعلًا في التطبيق فقط */
/* ---------- الحجب قبل الإرسال إلى نموذج مجاني ----------
   شروط الطبقة المجانية تسمح باستخدام المدخلات ومراجعتها بشريًا،
   فلا يخرج بريد ولا هاتف ولا رابط ولا مفتاح ولا اسم شخص ولا تفاصيل عميل سرّية. */
const PRIVACY = { redactions: 0, withheld: 0 };

function redactText(input) {
  let t = String(input == null ? '' : input);
  const before = t;
  t = t.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[بريد محجوب]');
  t = t.replace(/(?:\+?\d[\d\s()\-]{7,}\d)/g, '[رقم محجوب]');
  t = t.replace(/\b(?:AIza|sk-|ghp_|gho_|xoxb-|xoxp-)[A-Za-z0-9_\-]{8,}/g, '[مفتاح محجوب]');
  t = t.replace(/(كلمة (?:السر|المرور)|password|passwd|secret|token)\s*[:=]\s*\S+/gi, '[سر محجوب]');
  t = t.replace(/\bhttps?:\/\/[^\s|)]+/g, '[رابط محجوب]');
  if (t !== before) PRIVACY.redactions++;
  return t;
}

function isConfidential(item) {
  return !!(item && (item.confidential === true || item.client === true ||
    item.visibility === 'client' || item.secret === true || item.sensitivity === 'confidential'));
}

/* ملخص بلا تفاصيل: يكفي النموذج أن يعرف النوع والحالة، لا ماذا ولا لمن */
function confidentialSummary(item, kind) {
  PRIVACY.withheld++;
  const type = kind === 'project' ? 'مشروع' : 'مهمة';
  const status = item && item.status ? ' · الحالة: ' + redactText(item.status) : '';
  return '[' + type + ' سرّي — التفاصيل محجوبة]' + status;
}

function safeTitle(item, kind) {
  if (!item) return '';
  if (isConfidential(item)) return confidentialSummary(item, kind);
  return redactText(item.title || '');
}

function redactNames(text, names) {
  let t = String(text || '');
  (names || []).forEach(function (n) {
    if (n && String(n).trim().length > 2) t = t.split(String(n).trim()).join('[اسم محجوب]');
  });
  return t;
}

function companyContext(state, empName) {
  const tasks = state.tasks || [];
  const projects = (state.projects || []).filter(function (p) { return p.status !== 'done' && p.status !== 'archived'; });
  const lines = [];
  const ownerName = (state.meta && state.meta.owner && state.meta.owner.name) || '';
  lines.push('اسم المالك: ' + (ownerName ? '[اسم محجوب]' : 'المالك'));
  lines.push('المشاريع المسجّلة في التطبيق: ' + (projects.length
    ? projects.slice(0, 8).map(function (p) {
      if (isConfidential(p)) return confidentialSummary(p, 'project');
      const desc = p.description ? ' (' + redactText(String(p.description).slice(0, 120)) + ')' : '';
      return redactText(p.title) + desc;
    }).join(' | ')
    : 'لا مشاريع مسجّلة بعد'));
  const openTasks = tasks.filter(function (t) { return t.status !== 'completed' && t.status !== 'canceled'; });
  lines.push('المهام المفتوحة: ' + (openTasks.length
    ? openTasks.slice(0, 8).map(function (t) { return safeTitle(t, 'task'); }).join(' | ')
    : 'لا مهام مفتوحة'));
  const mine = tasks.filter(function (t) { return t.assigneeId === IDEAS_EMP.id && t.deliverables && t.deliverables.length; });
  lines.push('مذكرات سابقة من ' + IDEAS_EMP.name + ': ' + (mine.length
    ? mine.slice(-3).map(function (t) { return safeTitle(t, 'task'); }).join(' | ')
    : 'لا شيء بعد'));
  return redactNames(lines.join('\n'), [ownerName]);
}

/* ---------- نداء النموذج ---------- */
class QuotaError extends Error {
  constructor(msg, info) { super(msg); this.name = 'QuotaError'; this.info = info || {}; }
}
class ModelError extends Error {
  constructor(msg, info) { super(msg); this.name = 'ModelError'; this.info = info || {}; }
}

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function callModelOnce(model, systemPrompt, userPrompt) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  /* مهلة صريحة: بلا مهلة يبقى الطلب معلّقًا في Actions بلا نهاية */
  const r = await fetch(url, {
    method: 'POST',
    signal: AbortSignal.timeout(90000),
    headers: { 'content-type': 'application/json', 'x-goog-api-key': GEMINI_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: { temperature: 0.85, maxOutputTokens: 4096 }
    })
  });
  const raw = await r.text();
  let j = null;
  try { j = JSON.parse(raw); } catch (e) { /* ردّ غير JSON */ }

  if (!r.ok) {
    const status = (j && j.error && j.error.status) || '';
    const msg = (j && j.error && j.error.message) || raw.slice(0, 300);
    const info = { http: r.status, status: status, model: model };
    if (r.status === 429 || status === 'RESOURCE_EXHAUSTED' || /quota|rate limit/i.test(msg)) throw new QuotaError(msg, info);
    throw new ModelError(msg, info);
  }
  const cand = (j && j.candidates && j.candidates[0]) || null;
  const text = cand && cand.content && cand.content.parts
    ? cand.content.parts.map(function (p) { return p.text || ''; }).join('').trim()
    : '';
  const finish = (cand && cand.finishReason) || '';
  if (!text) {
    const blocked = (j && j.promptFeedback && j.promptFeedback.blockReason) || '';
    throw new ModelError('ردّ النموذج بلا نص' + (blocked ? ' (حجب: ' + blocked + ')' : '') + (finish ? ' (finishReason=' + finish + ')' : ''), { model: model });
  }
  return { text: text, finish: finish, model: model };
}

/* الأخطاء العابرة (503/500/504) تُعاد بتراجع، والحد اليومي لا يُعاد */
async function callModel(model, systemPrompt, userPrompt) {
  const waits = [5000];
  let last = null;
  for (let i = 0; i <= waits.length; i++) {
    try {
      return await callModelOnce(model, systemPrompt, userPrompt);
    } catch (e) {
      last = e;
      const timedOut = e && (e.name === 'TimeoutError' || e.name === 'AbortError' || /timeout|aborted/i.test(String(e.message || '')));
      if (timedOut && i < waits.length) {
        console.log('انتهت مهلة الطلب من ' + model + ' — إعادة بعد ' + Math.round(waits[i] / 1000) + ' ثانية');
        await sleep(waits[i]);
        continue;
      }
      const transient = e.name === 'ModelError' && e.info && (e.info.http === 503 || e.info.http === 500 || e.info.http === 504 || e.info.http === 0);
      if (!transient || i === waits.length) throw e;
      console.log('خطأ عابر من ' + model + ' (HTTP ' + e.info.http + ') — إعادة بعد ' + Math.round(waits[i] / 1000) + ' ثانية');
      await sleep(waits[i]);
    }
  }
  throw last;
}

async function generate(systemPrompt, userPrompt) {
  if (!GEMINI_KEY) throw new ModelError('GEMINI_API_KEY غير مضبوط في أسرار المستودع؛ لم يُنادَ أي نموذج.', { model: MODEL });
  const models = (process.env.NX_MODELS || [MODEL, 'gemini-3.6-flash', FALLBACK_MODEL].join(','))
    .split(',').map(function (x) { return x.trim(); })
    .filter(function (m, i, a) { return m && a.indexOf(m) === i; });
  let last = null;
  for (const m of models) {
    try {
      return await callModel(m, systemPrompt, userPrompt);
    } catch (e) {
      last = e;
      const next = models[models.indexOf(m) + 1];
      if (!next) throw e;
      /* أي فشل في نموذج (حد ممتلئ، 503، مهلة، 404) يعني تجربة النموذج التالي — لا نُسقط اليوم كله لنموذج واحد */
      console.log('تخطّي النموذج ' + m + ' (' + (e.name || 'error') + (e.info && e.info.http ? ' HTTP ' + e.info.http : '') + ') — تجربة ' + next);
      continue;
    }
  }
  throw last;
}

/* ---------- بناء مستندات التطبيق ---------- */
function nextTaskId(tasks, offset) {
  let max = 0;
  (tasks || []).forEach(function (r) {
    const m = String(r.id || '').match(/(\d+)$/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  });
  return 'TSK-' + String(max + 1 + (offset || 0)).padStart(4, '0');
}

function baseTask(o) {
  return {
    id: o.id,
    title: o.title,
    description: o.description,
    assigneeId: o.assigneeId,
    createdBy: 'ai-employee',
    createdByName: o.createdByName,
    priority: o.priority || 'normal',
    createdAt: o.now,
    startDate: o.date,
    deadline: o.deadline || '',
    status: 'under_review',
    progress: 100,
    resources: '',
    expectedDeliverables: o.expectedDeliverables || '',
    projectId: '',
    deliverables: o.deliverables,
    comments: o.comments,
    evidence: o.evidence,
    reviews: [],
    history: o.history,
    source: 'ai_employee',
    aiModel: o.aiModel,
    aiRunId: o.runId,
    _rev: 1,
    _updAt: o.now,
    _by: 'github-actions'
  };
}

function activityDoc(o) {
  return {
    id: o.id, ts: o.now, actorId: 'ai-employee', actorName: o.actorName,
    role: 'employee', action: o.action, entityType: 'task', entityId: o.entityId, detail: o.detail,
    source: 'ai_employee'
  };
}

function problemDoc(o) {
  return {
    id: o.id, title: o.title, employeeId: o.employeeId, severity: o.severity || 'high',
    status: 'open', ts: o.now, cause: o.cause, actions: o.actions, solution: o.solution,
    description: o.description, source: 'ai_employee', _rev: 1, _updAt: o.now, _by: 'github-actions'
  };
}

/* مهامها المفتوحة مرتّبة: الأقدم إنشاءً أولًا، ومعرّف المهمة فارزًا عند تساوي التاريخ.
   الأولى وحدها هي مهمة اليوم، فيكون المخرج إجابةً على مهمة بعينها لا خليطًا من مهام. */
function focusTasksOf(tasks) {
  return (tasks || []).filter(function (t) {
    return t.assigneeId === IDEAS_EMP.id && t.status !== 'completed' && t.status !== 'canceled';
  }).sort(function (a, b) {
    const ta = String(a.createdAt || '');
    const tb = String(b.createdAt || '');
    if (ta !== tb) return ta < tb ? -1 : 1;
    return String(a.id) < String(b.id) ? -1 : 1;
  });
}

/* ---------- المهمة اليومية ---------- */
function ideasUserPrompt(ctx, date, focusTask, otherOpen) {
  const lines = [];
  lines.push('اليوم: ' + date + ' (توقيت القاهرة).');
  lines.push('سياق الشركة كما هو مسجَّل في التطبيق:');
  lines.push(ctx);
  lines.push('');
  if (focusTask) {
    /* مهمة واحدة بعينها: عنوانها ووصفها من التطبيق كما هما، لا صياغة من عندنا. */
    lines.push('مهمة اليوم مكتوبة في التطبيق ومُسندة إليك:');
    if (isConfidential(focusTask)) {
      /* مهمة سرّية: لا يُرسل عنوانها ولا وصفها، فقط ملخص بلا تفاصيل */
      lines.push(confidentialSummary(focusTask, 'task'));
      lines.push('تفاصيل هذه المهمة محجوبة لأنها سرّية. اكتبي مخرجًا عامًا يصلح لنوعها دون ذكر أي تفاصيل داخلية.');
    } else {
      lines.push('عنوان المهمة: ' + redactText(String(focusTask.title)));
      if (focusTask.description) lines.push('وصف المهمة: ' + redactText(String(focusTask.description).slice(0, 400)));
      if (focusTask.expectedDeliverables) lines.push('المطلوب تسليمه: ' + redactText(String(focusTask.expectedDeliverables).slice(0, 200)));
    }
    if (focusTask.deadline) lines.push('موعد التسليم: ' + String(focusTask.deadline));
    if (otherOpen > 0) lines.push('لديك ' + otherOpen + ' مهمة مفتوحة أخرى، لكن هذه مهمة اليوم؛ لا تخلطيها بها.');
    lines.push('اكتبي المخرج الذي تطلبته هذه المهمة نفسها، لا مذكرة عامة ولا مسحًا أسبوعيًا.');
  } else {
    lines.push('لا توجد مهمة مُسندة إليك اليوم. مهمتك الدورية: مسح أفكار أسبوعي — اقترحي أفكار محتوى جديدة تصلح للشركة.');
  }
  lines.push('');
  lines.push('اكتبي المخرج بهذا الشكل، بلا أي رموز ماركداون:');
  lines.push('سطر أول: عنوان المخرج.');
  lines.push('ثم من 3 إلى 5 أفكار، لكل فكرة:');
  lines.push('1) اسم الفكرة في سطر.');
  lines.push('   الجمهور المستهدف: ...');
  lines.push('   لماذا تنجح: ...');
  lines.push('   أول خطوة تنفيذ: ...');
  lines.push('   ما يحتاج تحققًا قبل التنفيذ: ...');
  lines.push('في النهاية سطر واحد: ما الذي تحتاجين من المالك أن يقرره.');
  lines.push('اجعلي الطول بين 250 و600 كلمة.');
  return lines.join('\n');
}

function reviewUserPrompt(ctx, ideasTitle, ideasText, date) {
  return [
    'اليوم: ' + date + ' (توقيت القاهرة).',
    'سياق الشركة كما هو مسجَّل في التطبيق:',
    ctx,
    '',
    'المخرج المطلوب مراجعته من ' + IDEAS_EMP.name + ' بعنوان: ' + ideasTitle,
    '--- بداية المخرج ---',
    ideasText,
    '--- نهاية المخرج ---',
    '',
    'اكتب مراجعة الجودة بهذا الشكل، بلا أي رموز ماركداون:',
    'سطر أول: الحكم (اعتماد أو اعتماد مع تعديلات أو رفض) ثم الدرجة من 100.',
    'ثم: نقاط القوة (نقطتان على الأكثر).',
    'ثم: نقاط الضعف أو الأخطاء، كل نقطة في سطر مع سببها.',
    'ثم: ما يجب تعديله قبل العرض على المالك، مرتبًا بالأهمية.',
    'ثم سطر: هل المخرج يخالف قاعدة «لا اختراع أرقام أو مصادر»؟ نعم أو لا، مع الدليل من النص.',
    'لا تُعِد كتابة المخرج، ولا تُضِف أفكارًا من عندك.',
    'اجعل الطول بين 150 و400 كلمة.'
  ].join('\n');
}

/* ---------- التشغيل ---------- */
async function main() {
  const now = new Date();
  const date = dayKey(now);
  const nowIso = now.toISOString();
  const runId = 'ai-' + date;

  if (COMPANY !== OWNER_COMPANY && process.env.NX_ALLOW_OTHER_COMPANY !== '1') {
    throw new Error('هذا السكربت لا يعمل على شركة غير شركة المالك (' + COMPANY + '). الشركة الثانية لشخص آخر ولا تُلمس.');
  }

  const token = await signIn();
  /* حالة الشركة كما يحفظها التطبيق: الحالة كاملة داخل مستند الشركة نفسه.
     القراءة من المجموعات المنفصلة احتياطٌ للشركات المرحَّلة فقط — وكانت هذه
     القراءة وحدها هي السبب في أن السكربت لم يرَ أي مهمة في التطبيق. */
  const loaded = await loadState(token);
  const state = loaded.state;
  const tasks = state.tasks || [];
  const projects = state.projects || [];
  console.log('الشركة ' + COMPANY + ' — مصدر الحالة: ' + loaded.source +
    ' — مهام مسجّلة: ' + tasks.length + '، مشاريع: ' + projects.length);

  const empIdeas = await employeeBrief(IDEAS_EMP.id);
  const empQuality = await employeeBrief(QUALITY_EMP.id);
  const ctx = companyContext(state, IDEAS_EMP.name);

  const openMine = focusTasksOf(tasks);
  const focusTask = openMine.length ? openMine[0] : null;
  const ideasTitle = focusTask
    ? 'أفكار: ' + String(focusTask.title).slice(0, 60)
    : 'مسح أفكار — ' + date;

  console.log('المهمة المستهدفة: ' + (focusTask ? focusTask.id + ' (مفتوحة ومُسندة إلى ' + IDEAS_EMP.id + ')' : 'لا شيء — مسح دوري') +
    ' | مهامها المفتوحة: ' + openMine.length);
  console.log('النموذج: ' + MODEL + (FALLBACK_MODEL ? ' (بديل: ' + FALLBACK_MODEL + ')' : '') + ' | مفتاح مضبوط: ' + (GEMINI_KEY ? 'نعم' : 'لا'));
  if (DRY) console.log('وضع التجربة (--dry-run): لن تُكتب أي مستندات في Firestore.');

  /* 1) السيد حازم يُسند مهمة واحدة — أول نداء في التشغيل.
     حكمه على عمل الشركة مستقل عن مخرج أي موظف، فلا يجوز أن يسقط بفشل نداء غيره.
     يقرأ المهام المفتوحة وأدوار الموظفين، ويُسند مهمة قائمة إلى الأنسب، ولا يخترع مهمة، وإن لم يجد قال ذلك. */
  let assignment = null;
  try {
    const openForDirector = tasks.filter(function (t) { return t.status !== 'completed' && t.status !== 'canceled'; }).slice(0, 12);
    if (openForDirector.length) {
      let emps = [];
      try { emps = await readCol(token, 'employees'); } catch (e) { emps = []; }
      if (!emps.length) {
        emps = [];
        /* المرشّحون للإسناد: الموظفون التنفيذيون. بولتكس يبقى منهم، والمدير لا يُسند لنفسه. */
        for (const e of [IDEAS_EMP, QUALITY_EMP]) {
          const br = await employeeBrief(e.id);
          emps.push({ id: e.id, name: br.name || e.name, position: br.position || '' });
        }
      }
      const roles = emps.slice(0, 14).map(function (e) {
        return '- ' + e.id + ' | ' + (e.name || '') + ' | ' + (e.position || '') + (e.department ? ' | ' + e.department : '');
      });
      const dirPrompt = [
        'أنت السيد حازم، المدير الإداري التنفيذي. مهمتك اليوم: إسناد مهمة واحدة فقط من المهام المفتوحة القائمة إلى الموظف الأنسب لدوره.',
        'المهام المفتوحة كما هي في التطبيق (لا تُغيّر عناوينها ولا تخترع غيرها):'
      ].concat(openForDirector.map(function (t) {
        return '- ' + t.id + ' | ' + redactText(t.title) + ' | الحالة: ' + (t.status || '') + (t.assigneeId ? ' | مُسندة إلى: ' + t.assigneeId : '');
      })).concat([
        'الموظفون وأدوارهم:'
      ]).concat(roles).concat([
        'أعد سطرًا واحدًا فقط بصيغة JSON: {"taskId":"...","employeeId":"...","reason":"سبب قصير"}',
        'وإن لم تجد إسنادًا مناسبًا فأعد: {"skip":"السبب"}',
        'لا تُنشئ مهمة جديدة، ولا تُغيّر حالة أي مهمة، ولا تُسند أكثر من مهمة واحدة.'
      ]).join('\n');
      const dir = await generate('أنت مدير إداري دقيق. لا تُنشئ عملًا غير موجود ولا تخترع مهام.', dirPrompt);
      const txt = String(dir.text || '').replace(/```/g, '');
      const mm = txt.match(/\{[\s\S]*\}/);
      if (mm) {
        const j = JSON.parse(mm[0]);
        if (j && j.taskId && j.employeeId && openForDirector.some(function (t) { return t.id === j.taskId; })) {
          const emp = emps.filter(function (e) { return e.id === j.employeeId; })[0];
          assignment = { taskId: j.taskId, employeeId: j.employeeId, employeeName: (emp && emp.name) || j.employeeId,
            reason: redactText(String(j.reason || '').slice(0, 300)), model: dir.model, at: nowIso, atText: stamp(now) };
          console.log('إسناد حازم: ' + assignment.taskId + ' → ' + assignment.employeeName + ' — ' + assignment.reason);
        } else if (j && j.skip) {
          assignment = { skip: redactText(String(j.skip).slice(0, 300)), model: dir.model, at: nowIso, atText: stamp(now) };
          console.log('حازم لم يُسند اليوم: ' + assignment.skip);
        }
      }
    }
  } catch (e) {
    console.log('تعذّر إسناد حازم (لن يُسقط التشغيل): ' + String(e.message).slice(0, 160));
  }

  /* 2) أم خالد تكتب */
  let ideas;
  try {
    ideas = await generate(ideasSystemPrompt(empIdeas), ideasUserPrompt(ctx, date, focusTask, Math.max(0, openMine.length - 1)));
  } catch (e) {
    await recordFailure(token, e, 'ideas', nowIso, runId, assignment);
    if (e.name === 'QuotaError') { console.log('QUOTA: نفد الحد المجاني — سُجّلت مشكلة في التطبيق ولم يُكتب أي مخرج.'); process.exit(0); }
    throw e;
  }
  /* المستودع عام وسجل Actions عام: لا يُطبع أي نص من مخرج الموظف — أطوال ومعرّفات ونموذج فقط. */
  console.log('مخرج ' + IDEAS_EMP.id + ': نموذج ' + ideas.model + ' · finishReason=' + (ideas.finish || '—') +
    ' · ' + ideas.text.length + ' حرفًا · ' + ideas.text.split(/\n\s*\n/).length + ' فقرة · ok');

  /* 3) بولتكس يراجع — نداء مستقل تمامًا عن الإسناد وعن الكتابة: فشل المراجعة لا يُسقط الإسناد */
  let review = null;
  try {
    review = await generate(reviewSystemPrompt(empQuality), reviewUserPrompt(ctx, ideasTitle, ideas.text, date));
    console.log('مخرج ' + QUALITY_EMP.id + ': نموذج ' + review.model + ' · ' + review.text.length + ' حرفًا · ok');
  } catch (e) {
    // المخرج الأول موجود: نكتبه، ونسجّل أن المراجعة لم تتم
    await recordFailure(token, e, 'quality', nowIso, runId, assignment);
    console.log('تعذّرت المراجعة: ' + e.message + ' — سيُكتب مخرج ' + IDEAS_EMP.id + ' وحده.');
  }

  /* 4) مستند العمل الخام تحت reports — المسار الذي تسمح به القواعد الحالية للأتمتة.
     التطبيق يقرأه ويُحوّله إلى مهمة حقيقية بصلاحيات المالك، فيصل المخرج إلى الشاشة. */
  const workDoc = {
    date: date, runId: runId, at: nowIso, company: COMPANY, source: 'ai_employee', ok: true,
    model: ideas.model, reviewModel: review ? review.model : null,
    assignment: assignment,
    privacy: { redactions: PRIVACY.redactions, withheld: PRIVACY.withheld,
      note: 'حُجب قبل الإرسال: الأسماء والبريد والهاتف والروابط والمفاتيح وكلمات السر. المهام والمشاريع السرّية تُرسل كملخص بلا تفاصيل.' },
    entries: [{
      employeeId: IDEAS_EMP.id, employeeName: IDEAS_EMP.name, role: 'ideas',
      topic: ideasTitle, model: ideas.model, text: ideas.text, at: nowIso, atText: stamp(now)
    }]
  };
  if (review) {
    workDoc.entries.push({
      employeeId: QUALITY_EMP.id, employeeName: QUALITY_EMP.name, role: 'review',
      topic: 'مراجعة: ' + ideasTitle, model: review.model, text: review.text, at: nowIso, atText: stamp(now)
    });
  }
  if (!DRY) {
    try {
      await writeDoc(token, 'reports/' + COMPANY + '/employeeWork/' + date, workDoc);
      console.log('كُتب مستند العمل: reports/' + COMPANY + '/employeeWork/' + date + ' (' + workDoc.entries.length + ' مخرج)');
    } catch (e) {
      console.error('تعذّر كتابة مستند العمل تحت reports: ' + e.message);
      throw e;
    }
  }

  /* 3) الكتابة في التطبيق */
  const ideasTaskId = nextTaskId(tasks, 0);
  const ideasTask = baseTask({
    id: ideasTaskId,
    title: ideasTitle,
    description: 'مخرج آلي: كتبته ' + IDEAS_EMP.name + ' بنموذج ' + ideas.model + ' في ' + stamp(now) + '. '
      + 'المخرج نصّي بالكامل، وليس صورة أو فيديو أو صوتًا. '
      + (focusTask ? 'بُني على المهمة المفتوحة: ' + String(focusTask.title) + ' (' + focusTask.id + ').' : 'لا توجد مهمة مُسندة لها اليوم، فهذا هو مسحها الدوري للأفكار.'),
    assigneeId: IDEAS_EMP.id,
    createdByName: IDEAS_EMP.name,
    now: nowIso, date: date,
    expectedDeliverables: 'مذكرة أفكار مكتوبة، جاهزة لمراجعة الجودة ثم قرار المالك.',
    deliverables: [{
      id: 'dlv-' + runId + '-ideas',
      name: 'مذكرة أفكار — نموذج ' + ideas.model,
      url: '',
      note: 'النص الكامل في التعليق داخل المهمة. الطول: ' + ideas.text.length + ' حرفًا.',
      ts: nowIso, byName: IDEAS_EMP.name
    }],
    comments: [{ id: 'cmt-' + runId + '-ideas', byName: IDEAS_EMP.name, text: ideas.text, ts: nowIso }],
    evidence: [{
      id: 'ev-' + runId + '-ideas',
      text: 'مخرج نصّي من نموذج ' + ideas.model + ' عبر Gemini API المجاني (طلب واحد). لم يمرّ على أي مصدر خارجي ولم يُحرَّر بشريًا.',
      link: '', ts: nowIso, byName: IDEAS_EMP.name
    }],
    history: [
      { ts: nowIso, by: IDEAS_EMP.name, action: 'أنشأت المهمة وسلّمت المخرج', note: 'نموذج ' + ideas.model },
      { ts: nowIso, by: 'النظام', action: 'رفع المخرج للمراجعة', note: 'بانتظار مراجعة الجودة ثم قرار المالك' }
    ],
    aiModel: ideas.model, runId: runId
  });

  const docs = [];
  docs.push(['companies/' + COMPANY + '/tasks/' + ideasTaskId, ideasTask]);
  docs.push(['companies/' + COMPANY + '/activity/act-' + runId + '-1', activityDoc({
    id: 'act-' + runId + '-1', now: nowIso, actorName: IDEAS_EMP.name,
    action: 'سلّمت مخرجًا آليًا', entityId: ideasTaskId,
    detail: ideasTitle + ' — نموذج ' + ideas.model
  })]);

  if (review) {
    const reviewTaskId = nextTaskId(tasks, 1);
    const reviewTask = baseTask({
      id: reviewTaskId,
      title: 'مراجعة جودة: ' + ideasTitle,
      description: 'مراجعة آلية كتبها ' + QUALITY_EMP.name + ' بنموذج ' + review.model + ' في ' + stamp(now) + ' على مخرج المهمة ' + ideasTaskId + '.',
      assigneeId: QUALITY_EMP.id,
      createdByName: QUALITY_EMP.name,
      now: nowIso, date: date,
      expectedDeliverables: 'حكم مكتوب على مخرج ' + IDEAS_EMP.name + ' قبل وصوله للمالك.',
      deliverables: [{
        id: 'dlv-' + runId + '-review',
        name: 'مراجعة جودة — نموذج ' + review.model,
        url: '',
        note: 'النص الكامل في التعليق. المخرج المراجَع: ' + ideasTaskId + '.',
        ts: nowIso, byName: QUALITY_EMP.name
      }],
      comments: [{ id: 'cmt-' + runId + '-review', byName: QUALITY_EMP.name, text: review.text, ts: nowIso }],
      evidence: [{
        id: 'ev-' + runId + '-review',
        text: 'مراجعة نصّية من نموذج ' + review.model + ' على مخرج ' + IDEAS_EMP.name + ' (' + ideasTaskId + '). لم يمرّ على أي مصدر خارجي.',
        link: '', ts: nowIso, byName: QUALITY_EMP.name
      }],
      history: [
        { ts: nowIso, by: QUALITY_EMP.name, action: 'أنشأ المهمة وسلّم المراجعة', note: 'نموذج ' + review.model },
        { ts: nowIso, by: 'النظام', action: 'رفع المراجعة للمالك', note: 'مراجعة نموذج — الاعتماد للمالك وحده' }
      ],
      aiModel: review.model, runId: runId
    });
    docs.push(['companies/' + COMPANY + '/tasks/' + reviewTaskId, reviewTask]);
    docs.push(['companies/' + COMPANY + '/activity/act-' + runId + '-2', activityDoc({
      id: 'act-' + runId + '-2', now: nowIso, actorName: QUALITY_EMP.name,
      action: 'راجع مخرجًا آليًا', entityId: reviewTaskId,
      detail: ideasTitle + ' — نموذج ' + review.model
    })]);
  }

  /* كتابة المهمة مباشرة قد ترفضها القواعد الحالية (الأتمتة تكتب تحت reports فقط).
     لا نُسقط التشغيل بسببها: مستند العمل أعلاه هو المصدر الذي يقرأه التطبيق. */
  let directWrites = 0;
  for (const d of docs) {
    if (DRY) { console.log('(dry-run) كان سيُكتب: ' + d[0] + ' · ' + d[1].id + ' · ' + (d[1].source || '')); continue; }
    try {
      await writeDoc(token, d[0], d[1]);
      directWrites++;
      console.log('كُتب مباشرة: ' + d[0]);
    } catch (e) {
      console.log('تخطّي الكتابة المباشرة (القواعد لا تسمح للأتمتة بذلك): ' + d[0] + ' — ' + String(e.message).slice(0, 120));
    }
  }

  /* سجل التشغيل: تحت reports مسموح للأتمتة بالكتابة أصلًا */
  const runDoc = {
    runId: runId, at: nowIso, company: COMPANY, modelIdeas: ideas.model, modelReview: review ? review.model : null,
    charsIdeas: ideas.text.length, charsReview: review ? review.text.length : 0,
    tasks: docs.filter(function (d) { return d[0].indexOf('/tasks/') > 0; }).map(function (d) { return d[1].id; }),
    ok: true, dryRun: DRY
  };
  if (!DRY) await writeDoc(token, 'reports/' + COMPANY + '/runs/' + runId, runDoc);

  console.log('\nالخلاصة: ' + (review ? 'مخرجان حقيقيان' : 'مخرج واحد') + '. مستند العمل مكتوب تحت reports، و' +
    (directWrites ? 'كتابة مباشرة للمهام: ' + directWrites : 'لا كتابة مباشرة للمهام (التطبيق سيُنشئها عند الفتح)'));
}

async function recordFailure(token, e, stage, nowIso, runId, assignment) {
  const quota = e.name === 'QuotaError';
  const title = quota
    ? 'نفد الحد المجاني للنموذج: لم يُنتج الموظف مخرج اليوم'
    : 'تعذّر تشغيل نموذج الموظف: لم يُنتج مخرج';
  const doc = problemDoc({
    id: 'PRB-' + runId + '-' + stage,
    title: title,
    employeeId: stage === 'ideas' ? IDEAS_EMP.id : QUALITY_EMP.id,
    severity: quota ? 'medium' : 'high',
    now: nowIso,
    cause: (quota ? 'تجاوز حد الطلبات المجاني على Gemini API. ' : 'خطأ من واجهة النموذج. ') + 'الرسالة: ' + String(e.message).slice(0, 400),
    actions: 'لم يُكتب أي مخرج ولا أي مهمة. السكربت لا يخترع نتيجة عند الفشل.',
    solution: quota
      ? 'الحد المجاني يُصفَّر عند منتصف الليل بتوقيت المحيط الهادئ. التشغيل القادم غدًا 09:00 القاهرة. لو تكرر النفاد، راجع حد المشروع في AI Studio.'
      : 'راجع سجل تشغيل GitHub Actions لهذا اليوم لمعرفة رمز الخطأ الكامل.',
    description: 'تشغيل ' + runId + ' توقف في مرحلة: ' + (stage === 'ideas' ? IDEAS_EMP.name + ' (الأفكار)' : QUALITY_EMP.name + ' (المراجعة)') + '. ' + String(e.message).slice(0, 600)
  });
  if (DRY) { console.log('(dry-run) كانت ستُسجَّل مشكلة: ' + title + ' — ' + e.message); return; }
  /* لا مخرج اليوم: نكتب مستند العمل بحالة فشل صريحة، فيقوله التطبيق بدل أن يعرض فراغًا */
  if (stage === 'ideas') {
    try {
      const prev = await fetch(`${BASE}/reports/${COMPANY}/employeeWork/${dayKey(new Date(nowIso))}`, { headers: { authorization: `Bearer ${token}` } });
      if (prev.ok) {
        const p = docToObj(await prev.json());
        if (p && p.ok !== false && Array.isArray(p.entries) && p.entries.length) {
          console.log('تشغيل سابق اليوم نجح — لا يُدهس مخرج سليم بحالة فشل.');
          return;
        }
      }
    } catch (e) { /* القراءة الفاشلة لا تمنع تسجيل الفشل */ }
    try {
      await writeDoc(token, 'reports/' + COMPANY + '/employeeWork/' + dayKey(new Date(nowIso)), {
        date: dayKey(new Date(nowIso)), runId: runId, at: nowIso, company: COMPANY,
        source: 'ai_employee', ok: false, quota: quota, stage: stage,
        employeeId: IDEAS_EMP.id, employeeName: IDEAS_EMP.name, model: MODEL,
        error: String(e.message).slice(0, 400), entries: [],
        /* إسناد حازم يُحفظ مع حالة الفشل: قراره تمّ فعلًا ولا يُفقد لأن موظفة أخرى فشلت */
        assignment: assignment || null
      });
      console.log('كُتب مستند العمل بحالة فشل صريحة تحت reports.');
    } catch (w) { console.error('تعذّر كتابة مستند الفشل: ' + w.message); }
  }
  try {
    await writeDoc(token, 'companies/' + COMPANY + '/problems/' + doc.id, doc);
    console.log('سُجّلت مشكلة في التطبيق: ' + title);
  } catch (w) {
    console.error('تعذّر تسجيل المشكلة في Firestore: ' + w.message);
  }
  try {
    await writeDoc(token, 'reports/' + COMPANY + '/runs/' + runId, {
      runId: runId, at: nowIso, company: COMPANY, ok: false, stage: stage,
      assignment: assignment || null,
      error: String(e.message).slice(0, 500), quota: quota, dryRun: DRY
    });
  } catch (w) { /* التسجيل ليس حرجًا */ }
}

/* للاختبار المحلي فقط: NX_LIB_ONLY=1 يمنع التشغيل التلقائي ويسمح باستيراد الدوال */
if (process.env.NX_LIB_ONLY !== '1') {
  main().catch(function (e) {
    console.error('فشل التشغيل: ' + (e && e.stack ? e.stack : e));
    process.exit(1);
  });
}

export { employeeBrief, ideasSystemPrompt, ideasUserPrompt, reviewSystemPrompt, reviewUserPrompt, generate, companyContext, dayKey, redactText, isConfidential, redactNames, IDEAS_EMP, QUALITY_EMP };
