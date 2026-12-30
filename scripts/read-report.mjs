/* ============================================================
   NEXUS OFFICE — قراءة تقرير اليوم من Firestore
   يستخدم حساب الأتمتة (قراءة فقط) عبر Firebase Auth REST ثم Firestore REST.
   الاستخدام:
     node scripts/read-report.mjs            # تقرير اليوم بتوقيت القاهرة
     node scripts/read-report.mjs 2026-12-29 # تقرير يوم محدد
   الأسرار: متغيرات FB_BOT_EMAIL / FB_BOT_PASS أو ملف .secrets/firestore-reader.json
   ============================================================ */
import fs from 'node:fs/promises';

const API_KEY = process.env.FB_API_KEY || 'AIzaSyCGJlI_oLLRlGKTL2HtGzfk6vEL9C83U9U';
const PROJECT = process.env.FB_PROJECT || 'nexus-office-20d98';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

async function creds() {
  if (process.env.FB_BOT_EMAIL && process.env.FB_BOT_PASS) {
    return { email: process.env.FB_BOT_EMAIL, password: process.env.FB_BOT_PASS };
  }
  const raw = await fs.readFile(new URL('../.secrets/firestore-reader.json', import.meta.url), 'utf8');
  const j = JSON.parse(raw);
  return { email: j.email, password: j.password };
}

function fromValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
  if ('mapValue' in v) {
    const out = {};
    const f = v.mapValue.fields || {};
    for (const k of Object.keys(f)) out[k] = fromValue(f[k]);
    return out;
  }
  return null;
}

function cairoDay(d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d || new Date());
}

async function main() {
  const date = process.argv[2] || cairoDay();
  const { email, password } = await creds();
  const auth = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true })
  });
  if (!auth.ok) throw new Error('sign-in failed: ' + (await auth.text()).slice(0, 200));
  const token = (await auth.json()).idToken;

  const uids = (process.env.FB_COMPANY_UIDS || 'NwEHKd6l5eUka03NJ7Aq7lNfwT22,p9eAV4VlLFQWJcQp8hiy9TfaZ3g1')
    .split(',').map(x => x.trim()).filter(Boolean);
  const companies = uids.map(uid => ({ uid }));

  const out = [];
  for (const c of companies) {
    const r = await fetch(`${BASE}/reports/${c.uid}/daily/${date}`, { headers: { authorization: `Bearer ${token}` } });
    if (!r.ok) { out.push({ uid: c.uid, date, found: false }); continue; }
    const doc = (await r.json()).fields || {};
    const rec = {};
    for (const k of Object.keys(doc)) rec[k] = fromValue(doc[k]);
    out.push({ uid: c.uid, found: true, ...rec });
  }
  /* افتراضيًا: أرقام ومعرّفات فقط. نص التقرير لا يُطبع إلا بطلب صريح NX_FULL=1 (أداة يدوية، لا تعمل في Actions). */
  const full = process.env.NX_FULL === '1';
  const rows = out.map(function (r) {
    return full ? r : {
      uid: r.uid, date: r.date, delivery: r.delivery, gmailMessageId: r.gmailMessageId,
      contentHash: r.contentHash, counts: r.counts, textChars: (r.text || '').length, htmlChars: (r.html || '').length
    };
  });
  console.log(JSON.stringify({ date, count: rows.length, full: full, reports: rows }, null, 2));
}

main().catch(e => { console.error('read failed: ' + (e && e.message || e)); process.exit(1); });
