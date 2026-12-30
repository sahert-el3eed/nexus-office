/* ============================================================
   NEXUS OFFICE — تسجيل حالة تسليم التقرير في مستنده
   الاستخدام:
     node scripts/mark-delivered.mjs <companyUid> <YYYY-MM-DD> <gmailMessageId>
   يكتب delivery=sent و deliveredAt و gmailMessageId على مستند التقرير.
   ============================================================ */
import fs from 'node:fs/promises';

const API_KEY = process.env.FB_API_KEY || 'AIzaSyCGJlI_oLLRlGKTL2HtGzfk6vEL9C83U9U';
const PROJECT = process.env.FB_PROJECT || 'nexus-office-20d98';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

const [uid, date, messageId] = process.argv.slice(2);
if (!uid || !date || !messageId) {
  console.error('الاستخدام: node scripts/mark-delivered.mjs <companyUid> <YYYY-MM-DD> <gmailMessageId>');
  process.exit(2);
}

const cred = JSON.parse(await fs.readFile(new URL('../.secrets/firestore-reader.json', import.meta.url), 'utf8'));
const auth = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: cred.email, password: cred.password, returnSecureToken: true })
});
if (!auth.ok) throw new Error('sign-in failed: ' + (await auth.text()).slice(0, 200));
const token = (await auth.json()).idToken;

const url = `${BASE}/reports/${uid}/daily/${date}?updateMask.fieldPaths=delivery&updateMask.fieldPaths=deliveredAt&updateMask.fieldPaths=gmailMessageId`;
const body = {
  fields: {
    delivery: { stringValue: 'sent' },
    deliveredAt: { stringValue: new Date().toISOString() },
    gmailMessageId: { stringValue: String(messageId) }
  }
};
const r = await fetch(url, {
  method: 'PATCH',
  headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  body: JSON.stringify(body)
});
if (!r.ok) throw new Error('تعذّر تسجيل حالة التسليم: ' + (await r.text()).slice(0, 300));
console.log('سُجّل التسليم: ' + uid + ' ' + date + ' → ' + messageId);
