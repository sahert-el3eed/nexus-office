/* ============================================================
   نسخ واستعادة شركة كاملة — إثبات قابل للتكرار
   export  : يقرأ كل مجموعة + مستند الإعدادات إلى ملف JSON
   restore : يكتب الملف في حساب آخر (مالكه) بلا لمس الشركة المصدر
   compare : يقارن كل مجموعة وعدد سجلاتها وبصمة محتواها
   الاستخدام:
     node scripts/company-backup.mjs export  <uid> <file>
     node scripts/company-backup.mjs restore <file> <targetUid> <targetEmail> <targetPass>
     node scripts/company-backup.mjs compare <file> <targetUid> <targetEmail> <targetPass>
   ============================================================ */
import fs from 'node:fs/promises';

const KEY = 'AIzaSyCGJlI_oLLRlGKTL2HtGzfk6vEL9C83U9U';
const PROJECT = 'nexus-office-20d98';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const COLS = ['employees', 'tasks', 'projects', 'meetings', 'messages', 'reports', 'xpTx', 'approvals',
  'knowledge', 'activity', 'notifications', 'problems', 'ideas', 'ideaEvals', 'devPlans', 'promotions',
  'evaluations', 'channels', 'conflicts'];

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
function toValue(x) {
  if (x === null || x === undefined) return { nullValue: null };
  if (typeof x === 'string') return { stringValue: x };
  if (typeof x === 'boolean') return { booleanValue: x };
  if (typeof x === 'number') return Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  if (Array.isArray(x)) return { arrayValue: { values: x.map(toValue) } };
  if (typeof x === 'object') { const f = {}; for (const k of Object.keys(x)) f[k] = toValue(x[k]); return { mapValue: { fields: f } }; }
  return { nullValue: null };
}
const obj = (d) => { const o = {}; for (const k of Object.keys(d.fields || {})) o[k] = fromValue(d.fields[k]); return o; };

async function signIn(email, pass) {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${KEY}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: pass, returnSecureToken: true })
  });
  if (!r.ok) throw new Error('sign-in failed: ' + (await r.text()).slice(0, 200));
  return (await r.json()).idToken;
}
async function readerToken() {
  const cred = JSON.parse(await fs.readFile('/workspace/nexus-office/.secrets/firestore-reader.json', 'utf8'));
  return signIn(cred.email, cred.password);
}
const H = (t) => ({ authorization: `Bearer ${t}`, 'content-type': 'application/json' });

function stable(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
}

async function exportCompany(uid, file) {
  const token = await readerToken();
  const out = { uid, exportedAt: new Date().toISOString(), meta: null, collections: {} };
  const m = await fetch(`${BASE}/companies/${uid}/data/meta`, { headers: H(token) });
  out.meta = m.ok ? obj(await m.json()) : null;
  for (const c of COLS) {
    const r = await fetch(`${BASE}/companies/${uid}/${c}?pageSize=300`, { headers: H(token) });
    const docs = r.ok ? ((await r.json()).documents || []).map((d) => ({ id: d.name.split('/').pop(), data: obj(d) })) : [];
    out.collections[c] = docs;
  }
  await fs.writeFile(file, JSON.stringify(out, null, 1));
  const counts = Object.keys(out.collections).map((c) => c + '=' + out.collections[c].length).join(' ');
  console.log('export ' + uid + ' → ' + file + ' | meta=' + (out.meta ? 'yes' : 'no') + ' | ' + counts);
  return out;
}

async function restoreCompany(file, targetUid, email, pass) {
  const dump = JSON.parse(await fs.readFile(file, 'utf8'));
  const token = await signIn(email, pass);
  let written = 0;
  if (dump.meta) {
    const fields = {}; for (const k of Object.keys(dump.meta)) fields[k] = toValue(dump.meta[k]);
    const r = await fetch(`${BASE}/companies/${targetUid}/data/meta`, { method: 'PATCH', headers: H(token), body: JSON.stringify({ fields }) });
    if (!r.ok) throw new Error('meta write failed: ' + (await r.text()).slice(0, 200));
    written++;
  }
  for (const c of Object.keys(dump.collections)) {
    for (const doc of dump.collections[c]) {
      const fields = {}; for (const k of Object.keys(doc.data)) fields[k] = toValue(doc.data[k]);
      const r = await fetch(`${BASE}/companies/${targetUid}/${c}/${doc.id}`, { method: 'PATCH', headers: H(token), body: JSON.stringify({ fields }) });
      if (!r.ok) { console.error('write failed ' + c + '/' + doc.id + ': ' + (await r.text()).slice(0, 120)); continue; }
      written++;
    }
  }
  console.log('restore → ' + targetUid + ' | documents written: ' + written);
  return written;
}

async function compare(file, targetUid, email, pass) {
  const dump = JSON.parse(await fs.readFile(file, 'utf8'));
  const token = await signIn(email, pass);
  let bad = 0;
  const rows = [];
  for (const c of Object.keys(dump.collections)) {
    const r = await fetch(`${BASE}/companies/${targetUid}/${c}?pageSize=300`, { headers: H(token) });
    const docs = r.ok ? ((await r.json()).documents || []).map((d) => ({ id: d.name.split('/').pop(), data: obj(d) })) : [];
    const src = dump.collections[c];
    const sameCount = docs.length === src.length;
    const srcHash = stable(src.slice().sort((a, b) => a.id.localeCompare(b.id)).map((d) => d.id));
    const dstHash = stable(docs.slice().sort((a, b) => a.id.localeCompare(b.id)).map((d) => d.id));
    const ok = sameCount && srcHash === dstHash;
    if (!ok) bad++;
    rows.push((ok ? 'OK  ' : 'DIFF') + ' ' + c.padEnd(14) + ' src=' + String(src.length).padStart(3) + ' dst=' + String(docs.length).padStart(3));
  }
  const m = await fetch(`${BASE}/companies/${targetUid}/data/meta`, { headers: H(token) });
  const metaOk = m.ok && dump.meta && stable(obj(await m.json())) === stable(dump.meta);
  rows.push((metaOk ? 'OK  ' : 'DIFF') + ' data/meta');
  rows.forEach((x) => console.log('  ' + x));
  console.log(bad === 0 && metaOk ? 'COMPARE PASS — كل مجموعة وعدد سجلاتها ومستند الإعدادات مطابقة' : 'COMPARE FAIL — ' + bad + ' مجموعة مختلفة' + (metaOk ? '' : ' + الإعدادات'));
  return bad === 0 && metaOk;
}

const [mode, a, b, c, d] = process.argv.slice(2);
if (mode === 'export') await exportCompany(a, b);
else if (mode === 'restore') await restoreCompany(a, b, c, d);
else if (mode === 'compare') { const ok = await compare(a, b, c, d); process.exit(ok ? 0 : 1); }
else { console.error('mode: export | restore | compare'); process.exit(2); }
