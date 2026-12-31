/* ============================================================
   NEXUS OFFICE — تسليم التقرير اليومي بالبريد
   يُشغّله GitHub Actions بعد كتابة التقرير في Firestore.
   يقرأ مستند تقرير اليوم لكل شركة، يرسله عبر تطبيق Apps Script
   (حساب instinctwork1prook@gmail.com)، يتحقق من معرّف الرسالة
   العائد، ثم يسجّل delivery=sent مع المعرّف والوقت.

   الحالات: stored (من كاتب التقرير) → sending → sent / failed.
   لا يُعلَن الإرسال بمجرّد HTTP 200: لازم JSON سليم وmessageId حقيقي.
   فشل المرحّل لا يمسّ كتابة التقرير نفسها، والسكربت يخرج بخطأ
   مع continue-on-error في الوركفلو حتى لا يسقط بقية المسار.
   ============================================================ */
const API_KEY = process.env.FB_API_KEY || 'AIzaSyCGJlI_oLLRlGKTL2HtGzfk6vEL9C83U9U';
const PROJECT = process.env.FB_PROJECT || 'nexus-office-20d98';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const RELAY_URL = (process.env.RELAY_URL || '').trim();
const RELAY_TOKEN = (process.env.RELAY_TOKEN || '').trim();
const CAIRO = 'Africa/Cairo';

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
function dayKey(d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: CAIRO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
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

async function getDoc(token, uid, date) {
  const r = await fetch(`${BASE}/reports/${uid}/daily/${date}`, { headers: { authorization: `Bearer ${token}` } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('فشل قراءة تقرير ' + uid + ': ' + (await r.text()).slice(0, 200));
  return docToObj(await r.json());
}

/* سجل الشركة نفسه: هوية حساب الشركة (uid المالك) كما كتبها التطبيق من الجلسة المسجّلة.
   البريد هنا مكتوب من الحساب المُصادَق (owner.email ثم user.email)، لا من حقل إعدادات. */
async function getCompany(token, uid) {
  const r = await fetch(`${BASE}/companies/${uid}`, { headers: { authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  return docToObj(await r.json());
}

/* ترتيب المستلم: هوية حساب الشركة أولًا، ثم حالة المالك، ثم إعدادات التقرير، ثم حقل التقرير المخزَّن.
   لا قائمة مشتركة ولا عنوان احتياطي عام: عنوان واحد صالح أو لا إرسال. */
function pickRecipient(company, doc) {
  const owner = (company && company.state && company.state.owner) || {};
  const settings = (company && company.state && company.state.settings) || {};
  const report = settings.report || {};
  const cands = [
    ['company_account', company && company.email],
    ['company_owner', owner.email],
    ['company_settings', report.email],
    ['report_doc', doc && doc.toEmail]
  ];
  for (let i = 0; i < cands.length; i++) {
    const v = String(cands[i][1] == null ? '' : cands[i][1]).trim();
    if (isSingleEmail(v)) return { email: v, source: cands[i][0] };
  }
  return { email: '', source: 'none' };
}

async function patchDoc(token, uid, date, payload) {
  const mask = Object.keys(payload).map((k) => 'updateMask.fieldPaths=' + encodeURIComponent(k)).join('&');
  const body = { fields: {} };
  for (const k of Object.keys(payload)) body.fields[k] = toValue(payload[k]);
  const r = await fetch(`${BASE}/reports/${uid}/daily/${date}?${mask}`, {
    method: 'PATCH',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error('تعذّر تحديث حالة التسليم: ' + (await r.text()).slice(0, 300));
  return docToObj(await r.json());
}

/* عنوان واحد فقط: لا قوائم ولا فواصل — كل شركة إلى مالكها */
function isSingleEmail(s) {
  const v = String(s || '').trim();
  if (!v || v.length > 254) return false;
  if (/[,;\s]/.test(v)) return false;
  return /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(v);
}

/* نداء المرحّل: POST ثم متابعة إعادة التوجيه التي يعيدها Apps Script */
async function callRelay(payload) {
  let res = await fetch(RELAY_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    redirect: 'manual'
  });
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get('location');
    if (!loc) return { ok: false, error: 'redirect_without_location', httpStatus: res.status };
    res = await fetch(loc, { method: 'GET', redirect: 'follow' });
  }
  const raw = await res.text();
  let json = null;
  try { json = JSON.parse(raw); } catch (err) { json = null; }
  return { ok: res.ok, httpStatus: res.status, json, raw: raw.slice(0, 400) };
}

function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* نسخة HTML من نص التقرير نفسه المخزَّن في Firestore (نفس المحتوى، بلا اختراع) */
function buildHtml(title, text) {
  const paras = String(text || '').split(/\n{2,}/).map(function (p) { return p.trim(); }).filter(Boolean);
  const body = paras.map(function (p) {
    const lines = p.split('\n').map(function (l) { return esc(l); }).join('<br>');
    return '<div style="margin:0 0 14px">' + lines + '</div>';
  }).join('');
  return '<!DOCTYPE html><html lang="ar" dir="rtl"><body style="margin:0;background:#f6f8fb;font-family:Tahoma,Arial,sans-serif;color:#0f172a">' +
    '<div style="max-width:640px;margin:0 auto;padding:24px">' +
    '<div style="background:#0f1e3d;color:#fff;border-radius:12px;padding:18px 20px">' +
    '<div style="font-size:13px;letter-spacing:1px;opacity:.75">NEXUS OFFICE</div>' +
    '<div style="font-size:18px;font-weight:700;margin-top:4px">' + esc(title) + '</div></div>' +
    '<div style="background:#fff;border-radius:12px;padding:18px 20px;margin-top:16px;border:1px solid #e6ebf2;font-size:14px;line-height:1.9">' + body + '</div>' +
    '<div style="color:#94a3b8;font-size:12px;margin-top:16px;text-align:center">تقرير آلي من NEXUS OFFICE</div>' +
    '</div></body></html>';
}

function validateRelay(result) {
  if (!result.ok) return { valid: false, reason: 'http_' + result.httpStatus };
  if (!result.json) return { valid: false, reason: 'non_json_response' };
  if (result.json.ok !== true) return { valid: false, reason: 'relay_error:' + (result.json.error || 'unknown') };
  const id = String(result.json.messageId || '');
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(id)) return { valid: false, reason: 'missing_message_id' };
  return { valid: true, messageId: id, duplicate: result.json.duplicate === true, json: result.json };
}

async function main() {
  const now = new Date();
  const date = dayKey(now);
  const uids = (process.env.FB_COMPANY_UIDS || 'NwEHKd6l5eUka03NJ7Aq7lNfwT22,p9eAV4VlLFQWJcQp8hiy9TfaZ3g1')
    .split(',').map((x) => x.trim()).filter(Boolean);

  if (!RELAY_URL || !RELAY_TOKEN) {
    console.log('::warning::مرحّل البريد غير مضبوط (RELAY_URL / RELAY_TOKEN) — التقرير مكتوب في Firestore كما هو، ولم يُرسَل بريد.');
    return 0;
  }

  const token = await signIn();
  const failures = [];

  for (const uid of uids) {
    let doc;
    try {
      doc = await getDoc(token, uid, date);
    } catch (err) {
      console.error('تخطّي ' + uid + ': ' + err.message);
      failures.push(uid + ': read');
      continue;
    }
    if (!doc) { console.log('لا تقرير اليوم للشركة ' + uid + ' — لا شيء لإرساله.'); continue; }

    if (!doc.text && !doc.html) { console.log('تقرير ' + uid + ' بلا نص — تخطّي.'); continue; }

    /* المستلم يُحلّ من سلطة الحساب (سجل الشركة) لا من حقل منسوخ فقط. */
    let company = null;
    try { company = await getCompany(token, uid); } catch (err) { company = null; }
    const rcpt = pickRecipient(company, doc);
    const to = rcpt.email;
    const prevTo = Array.isArray(doc.toEmails) ? doc.toEmails.map(function (x) { return String(x).toLowerCase(); }) : [];
    const addressedToOwner = !!to && prevTo.length === 1 && prevTo[0] === to.toLowerCase();

    /* أُرسل سابقًا إلى مستلم واحد هو مالك هذه الشركة: لا إعادة إرسال. */
    if (doc.delivery === 'sent' && doc.gmailMessageId && addressedToOwner) {
      console.log('تقرير ' + uid + ' مُرسل بالفعل (' + doc.gmailMessageId + ') إلى مستلم واحد هو مالك الشركة — لا إعادة إرسال.');
      continue;
    }
    /* أُرسل سابقًا إلى قائمة أو إلى غير المالك: يُعاد إرساله إلى المالك وحده. */
    if (doc.delivery === 'sent' && doc.gmailMessageId) {
      console.log('إعادة إرسال ' + uid + ': التسليم السابق لم يكن إلى مالك هذه الشركة وحده — تُرسل نسخة واحدة إلى المالك (' + rcpt.source + ').');
    }

    if (!to) {
      /* فشل صريح لا صامت: حالة على المستند + سطر في سجل التشغيل باسم الشركة. */
      await patchDoc(token, uid, date, {
        delivery: 'no_recipient',
        recipientSource: 'none',
        deliveryError: 'لا بريد مالك صالح لهذه الشركة في سجل الشركة ولا في إعداداتها',
        failedAt: new Date().toISOString()
      });
      console.error('::error::' + uid + ' — لا بريد مالك صالح (سجل الشركة ولا الإعدادات) — لم يُرسَل شيء لهذه الشركة.');
      failures.push(uid + ': no_recipient');
      continue;
    }

    const reportId = uid + ':' + date;
    await patchDoc(token, uid, date, { delivery: 'sending', sendingAt: now.toISOString(), deliveryError: null, toEmail: to, recipientSource: rcpt.source });

    let result;
    try {
      result = await callRelay({
        token: RELAY_TOKEN,
        to: to,
        reportId,
        uid,
        date,
        subject: doc.title || ('تقرير NEXUS OFFICE — ' + date),
        html: doc.html || buildHtml(doc.title || ('تقرير NEXUS OFFICE — ' + date), doc.text || ''),
        text: doc.text || ''
      });
    } catch (err) {
      result = { ok: false, httpStatus: 0, error: String(err && err.message || err), json: null };
    }

    const check = validateRelay(result);
    if (!check.valid) {
      const detail = (result.error || check.reason + ' ' + (result.raw || '')).slice(0, 300);
      await patchDoc(token, uid, date, { delivery: 'failed', deliveryError: detail, failedAt: new Date().toISOString() });
      console.error('::error::فشل إرسال تقرير ' + uid + ': ' + detail);
      failures.push(uid + ': ' + detail);
      continue;
    }

    /* المرحّل ردّ "مكرر": مقبول فقط إذا كان المستلم المسجَّل هو مالك هذه الشركة وحده. */
    const relayed = Array.isArray(check.json.recipients) ? check.json.recipients.map(function (x) { return String(x).toLowerCase(); }) : [];
    if (check.duplicate === true && !(relayed.length === 1 && relayed[0] === to.toLowerCase())) {
      await patchDoc(token, uid, date, {
        delivery: 'failed',
        deliveryError: 'relay_duplicate_other_recipient',
        failedAt: new Date().toISOString()
      });
      console.error('::error::' + uid + ' — المرحّل اعتبر الرسالة مكررة لمستلم آخر؛ لم تُرسل إلى مالك هذه الشركة.');
      failures.push(uid + ': relay_duplicate_other_recipient');
      continue;
    }

    const deliveredAt = (check.json.sentAt && String(check.json.sentAt)) || new Date().toISOString();
    await patchDoc(token, uid, date, {
      delivery: 'sent',
      gmailMessageId: check.messageId,
      deliveredAt,
      deliveryError: null,
      toEmail: to,
      recipientSource: rcpt.source,
      toEmails: relayed.length ? relayed : [to],
      relayDuplicate: check.duplicate === true
    });

    // تحقّق من الحالة الفعلية في Firestore بعد الكتابة
    const after = await getDoc(token, uid, date);
    const okState = after && after.delivery === 'sent' && after.gmailMessageId === check.messageId;
    console.log(
      (okState ? '✅ ' : '⚠️ ') + 'تقرير ' + uid + ' ' + date +
      ' → delivery=' + (after && after.delivery) +
      ' gmailMessageId=' + (after && after.gmailMessageId) +
      ' deliveredAt=' + (after && after.deliveredAt) +
      ' duplicate=' + (check.duplicate === true) +
      ' recipientSource=' + rcpt.source +
      ' recipients=' + ((after && after.toEmails) || []).length
    );
    if (!okState) failures.push(uid + ': state_mismatch');
  }

  if (failures.length) {
    console.error('::error::' + failures.length + ' شركة لم يكتمل تسليمها: ' + failures.join(' | '));
    return 1;
  }
  return 0;
}

main().then((code) => { process.exit(code || 0); }).catch((e) => {
  console.error('فشل تسليم التقرير اليومي: ' + (e && e.stack || e));
  process.exit(1);
});
