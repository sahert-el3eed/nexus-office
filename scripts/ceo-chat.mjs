/* ============================================================
   محادثة الرئيس التنفيذي مع السيد حازم — نصف الخادم (GitHub Actions)
   التطبيق يكتب الطلب في companies/{uid}/ceoChat (المالك يكتب، الأتمتة تقرأ).
   هذه الوحدة تُفرّغ الطلبات في التشغيل اليومي وتكتب الرد في
   reports/{uid}/ceoChat (المكان الوحيد الذي تُكتب فيه الأتمتة).
   الرد مخرج نموذج، لا اعتماد ولا قرار: لا تُنشأ مهمة ولا تُعتمد ترقية.
   ============================================================ */

const PROJECT = 'nexus-office-20d98';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const MAX_PER_RUN = 2;                 /* سقف صريح: التشغيل اليومي يستهلك الحصة أولًا */
export const CHAT_QUOTA_TEXT = 'خلصت حصة النهاردة. طلبك مسجَّل وسيُجاب في التشغيل القادم إن شاء الله.';

function fromValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
  if ('mapValue' in v) { const o = {}; const f = v.mapValue.fields || {}; for (const k of Object.keys(f)) o[k] = fromValue(f[k]); return o; }
  return null;
}
function docToObj(doc) {
  const out = {}; const f = (doc && doc.fields) || {};
  for (const k of Object.keys(f)) out[k] = fromValue(f[k]);
  const name = (doc && doc.name) || '';
  out.__id = name.split('/').pop();
  return out;
}
function toValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  if (typeof v === 'object') { const f = {}; for (const k of Object.keys(v)) f[k] = toValue(v[k]); return { mapValue: { fields: f } }; }
  return { nullValue: null };
}

export async function readPendingChats(token, company, limit) {
  const r = await fetch(`${BASE}/companies/${company}/ceoChat?pageSize=50`, {
    headers: { authorization: `Bearer ${token}` }
  });
  if (!r.ok) return { ok: false, error: 'read ' + r.status, requests: [] };
  const docs = ((await r.json()).documents || []).map(docToObj);
  const pending = docs
    .filter(function (d) { return (d.status || 'queued') === 'queued' && String(d.q || '').trim(); })
    .sort(function (a, b) { return String(a.at || '').localeCompare(String(b.at || '')); });
  return { ok: true, requests: pending.slice(0, limit || MAX_PER_RUN), total: pending.length };
}

export function chatContext(state, extra) {
  const s = state || {};
  const tasks = Array.isArray(s.tasks) ? s.tasks : [];
  const emps = Array.isArray(s.employees) ? s.employees : [];
  const problems = Array.isArray(s.problems) ? s.problems : [];
  const open = tasks.filter(function (t) { return t.status !== 'completed' && t.status !== 'canceled'; });
  const done = tasks.filter(function (t) { return t.status === 'completed'; });
  const xp = {};
  (Array.isArray(s.xpTx) ? s.xpTx : []).forEach(function (t) { xp[t.employeeId] = (xp[t.employeeId] || 0) + Number(t.amount || 0); });
  const topXp = Object.keys(xp).sort(function (a, b) { return xp[b] - xp[a]; }).slice(0, 4)
    .map(function (id) { const e = emps.filter(function (x) { return x.id === id; })[0]; return (e ? e.name : id) + ': ' + xp[id] + ' XP'; });
  return [
    'تاريخ اليوم: ' + (extra && extra.date ? extra.date : ''),
    'عدد الموظفين: ' + emps.length,
    'مهام مفتوحة: ' + open.length + ' — مكتملة: ' + done.length,
    'المهام المفتوحة (حتى 10): ' + (open.slice(0, 10).map(function (t) { return t.id + ' | ' + t.title + ' | ' + (t.status || ''); }).join(' ; ') || 'لا شيء'),
    'مشكلات مفتوحة (حتى 6): ' + (problems.filter(function (p) { return p.status !== 'closed'; }).slice(0, 6).map(function (p) { return p.title + ' (' + (p.severity || '') + ')'; }).join(' ; ') || 'لا شيء'),
    'أعلى الخبرة الموثّقة: ' + (topXp.join(' ; ') || 'لا خبرة مسجّلة بعد'),
    extra && extra.summary ? 'آخر ملخص للمدير: ' + String(extra.summary).slice(0, 400) : ''
  ].filter(Boolean).join('\n');
}

export function chatSystemPrompt() {
  return [
    'أنت السيد حازم، المدير الإداري التنفيذي لشركة NEXUS OFFICE، تجيب رئيس الشركة التنفيذي داخل التطبيق.',
    'قواعد صارمة:',
    '1) أجب فقط من الحالة المرفقة. إن لم يكن الجواب فيها فقل صراحةً إن السجل لا يحتوي هذا، ولا تخترع رقمًا ولا اسمًا ولا مهمة.',
    '2) لا تعتمد شيئًا ولا توافق على ترقية ولا تُنشئ مهمة ولا تُغيّر حالة. قل إن القرار بيد المالك من شاشة الموافقات.',
    '3) أجب بالعربية الفصحى المبسطة، في 120 كلمة أو أقل، بلا مقدمات.',
    '4) لا تدّعي أنك أرسلت بريدًا أو إشعارًا؛ أنت تكتب نصًا فقط.'
  ].join('\n');
}

export async function drainCeoChat(opts) {
  const o = opts || {};
  const token = o.token, generate = o.generate, writeDoc = o.writeDoc, company = o.company;
  const out = { scanned: 0, answered: 0, quota: 0, failed: 0, skipped: 0, ids: [] };
  if (!token || !generate || !writeDoc || !company) throw new Error('drainCeoChat: معطيات ناقصة');
  const pend = await readPendingChats(token, company, o.max || MAX_PER_RUN);
  if (!pend.ok) { out.error = pend.error; return out; }
  out.scanned = pend.requests.length;
  out.pendingTotal = pend.total || 0;
  if (o.quotaExhausted) {
    for (const req of pend.requests) {
      const doc = {
        id: req.__id || req.id, q: req.q || '', at: req.at || '',
        ok: false, status: 'quota', a: CHAT_QUOTA_TEXT,
        model: null, source: 'ai_director_chat', atText: o.atText || ''
      };
      if (o.dryRun) { out.quota++; out.ids.push(doc.id); continue; }
      await writeDoc(token, 'reports/' + company + '/ceoChat/' + doc.id, doc);
      out.quota++; out.ids.push(doc.id);
    }
    return out;
  }
  for (const req of pend.requests) {
    const id = req.__id || req.id;
    if (!id) { out.skipped++; continue; }
    const prompt = chatContext(o.state, { date: o.date, summary: o.summary }) +
      '\n\nسؤال الرئيس التنفيذي:\n' + String(req.q || '').slice(0, 1200);
    let doc;
    try {
      const gen = await generate(chatSystemPrompt(), prompt);
      const text = String((gen && gen.text) || '').trim();
      if (!text) throw new Error('رد فارغ من النموذج');
      doc = {
        id: id, q: String(req.q || ''), at: req.at || '', ok: true, status: 'answered',
        a: text.slice(0, 3000), model: (gen && gen.model) || o.model || '',
        source: 'ai_director_chat', atText: o.atText || ''
      };
      out.answered++;
    } catch (e) {
      const quota = e && e.name === 'QuotaError';
      doc = {
        id: id, q: String(req.q || ''), at: req.at || '', ok: false,
        status: quota ? 'quota' : 'failed',
        a: quota ? CHAT_QUOTA_TEXT : 'تعذّر الحصول على رد هذه المرة. السبب مسجَّل في سجل التشغيل، والطلب باقٍ ليُعاد في التشغيل القادم.',
        error: String((e && e.message) || e).slice(0, 400),
        model: null, source: 'ai_director_chat', atText: o.atText || ''
      };
      if (quota) out.quota++; else out.failed++;
    }
    if (o.dryRun) { out.ids.push(id); continue; }
    await writeDoc(token, 'reports/' + company + '/ceoChat/' + id, doc);
    out.ids.push(id);
  }
  return out;
}
