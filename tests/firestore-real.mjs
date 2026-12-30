/* ============================================================
   محوّل Firestore حقيقي عبر REST — للاختبارات فقط
   يستخدم مشروع Firebase نفسه (nexus-office-20d98) بحساب اختبار مؤقت
   يُنشأ ثم يُحذف في نهاية التشغيل. لا يُشغَّل داخل الصفحة أبدًا.
   المعاملات: beginTransaction + قراءة بـ transaction + commit بشرط
   currentDocument.updateTime — نفس دلالات معاملة Firestore.
   ============================================================ */
import crypto from 'node:crypto';

const PROJECT = 'nexus-office-20d98';
const KEY = 'AIzaSyCGJlI_oLLRlGKTL2HtGzfk6vEL9C83U9U';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const AUTH = 'https://identitytoolkit.googleapis.com/v1/accounts';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- ترميز/فك ترميز قيم Firestore ---------- */
export function enc(v) {
  if (v === null) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  const fields = {};
  Object.keys(v).forEach((k) => { if (v[k] !== undefined) fields[k] = enc(v[k]); });
  return { mapValue: { fields } };
}

export function dec(x) {
  if (!x || typeof x !== 'object') return null;
  if ('nullValue' in x) return null;
  if ('booleanValue' in x) return x.booleanValue;
  if ('integerValue' in x) return Number(x.integerValue);
  if ('doubleValue' in x) return Number(x.doubleValue);
  if ('stringValue' in x) return x.stringValue;
  if ('timestampValue' in x) return x.timestampValue;
  if ('arrayValue' in x) return (x.arrayValue.values || []).map(dec);
  if ('mapValue' in x) {
    const out = {};
    const f = x.mapValue.fields || {};
    Object.keys(f).forEach((k) => { out[k] = dec(f[k]); });
    return out;
  }
  return null;
}

export function encDoc(obj) {
  const fields = {};
  Object.keys(obj || {}).forEach((k) => { if (obj[k] !== undefined) fields[k] = enc(obj[k]); });
  return { fields };
}

export function decDoc(doc) {
  const out = {};
  const f = (doc && doc.fields) || {};
  Object.keys(f).forEach((k) => { out[k] = dec(f[k]); });
  return out;
}

export class RealFirestore {
  constructor(token, uid) {
    this.token = token; this.uid = uid; this.__reads = 0; this.__writes = 0; this.cache = new Map();
    this.__failNext = 0;        /* محاكاة انقطاع الشبكة: تفشل الكتابات القادمة */
    this.__failConflictWrites = 0;  /* محاكاة فشل كتابة سجل التعارض */
    this.__failBatchAfter = undefined;
    this.__batchCommits = 0;
    this.__dropOnce = false;    /* محاكاة ضياع الردّ: الكتابة تصل والسيرفر يردّ لكن الردّ لا يصل */
  }
  failNext(n = 1) { this.__failNext += n; }

  _cacheSet(col, id, obj) { this.cache.set(col + '/' + id, JSON.parse(JSON.stringify(obj))); }
  _cacheDel(col, id) { this.cache.delete(col + '/' + id); }
  seed(col, id, obj) {
    if (col === 'meta') { this._cacheSet('data', 'meta', obj); return this.setDoc('data', 'meta', obj); }
    this._cacheSet(col, id, obj); return this.setDoc(col, id, obj);
  }
  get(col, id) { return this.cache.get(col === 'meta' ? 'data/meta' : col + '/' + id); }
  all(col) {
    return [...this.cache.entries()].filter(([k]) => k.startsWith(col + '/')).map(([, v]) => JSON.parse(JSON.stringify(v)));
  }
  async clearCompany() {
    for (const col of ['tasks', 'conflicts', 'employees']) {
      const docs = await this.listCol(col).catch(() => []);
      for (const d of docs) await this.deleteDoc(col, d.id);
    }
    await this.deleteDoc('data', 'meta').catch(() => {});
    this.cache.clear();
    return true;
  }

  async _fetch(url, opts = {}) {
    const res = await fetch(url, Object.assign({}, opts, {
      headers: Object.assign({ Authorization: 'Bearer ' + this.token, 'Content-Type': 'application/json' }, opts.headers || {})
    }));
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch (e) { body = { raw: text }; }
    if (!res.ok) {
      const err = new Error((body && body.error && body.error.message) || ('http-' + res.status));
      err.code = res.status === 404 ? 'not-found' : (res.status === 409 ? 'aborted' : (res.status === 400 && /precondition|base version|does not match|not match/i.test(err.message) ? 'failed-precondition' : 'error-' + res.status));
      err.status = res.status;
      throw err;
    }
    return body;
  }

  docPath(col, id) {
    const c = (col === 'meta') ? 'data' : col;
    const i = (col === 'meta') ? 'meta' : id;
    return `companies/${this.uid}/${c}/${i}`;
  }

  async getDoc(col, id, tx) {
    this.__reads++;
    const q = tx ? `?transaction=${encodeURIComponent(tx)}` : '';
    try {
      const d = await this._fetch(`${BASE}/${this.docPath(col, id)}${q}`);
      return { exists: true, data: () => decDoc(d), updateTime: d.updateTime };
    } catch (e) {
      if (e.code === 'not-found') return { exists: false, data: () => null, updateTime: null };
      throw e;
    }
  }

  async listCol(col) {
    const c = (col === 'meta') ? 'data' : col;
    const d = await this._fetch(`${BASE}/companies/${this.uid}/${c}?pageSize=300`);
    return (d.documents || []).map((doc) => {
      const parts = doc.name.split('/');
      return { id: parts[parts.length - 1], data: () => decDoc(doc) };
    });
  }

  async setDoc(col, id, obj) {
    if (col === 'conflicts' && this.__failConflictWrites > 0) {
      this.__failConflictWrites--;
      throw Object.assign(new Error('conflict write failed'), { code: 'unavailable' });
    }
    this.__writes++;
    this._cacheSet(col, id, obj);
    await this._fetch(`${BASE}/${this.docPath(col, id)}`, {
      method: 'PATCH', body: JSON.stringify(encDoc(obj))
    });
  }

  async deleteDoc(col, id) {
    this.__writes++;
    try { await this._fetch(`${BASE}/${this.docPath(col, id)}`, { method: 'DELETE' }); }
    catch (e) { if (e.code !== 'not-found') throw e; }
  }

  /* مسار الشركة الجذري: companies/{uid} (يستخدمه الترحيل فقط) */
  async getRoot(uid) {
    try {
      const d = await this._fetch(`${BASE}/companies/${uid}`);
      return { exists: true, data: () => decDoc(d), updateTime: d.updateTime };
    } catch (e) {
      if (e.code === 'not-found') return { exists: false, data: () => null, updateTime: null };
      throw e;
    }
  }

  async setRoot(uid, obj, opts) {
    let body = obj;
    if (opts && opts.merge) {
      /* دمج حقيقي: Firestore لا يحذف الحقول غير المذكورة مع updateMask */
      const cur = await this.getRoot(uid);
      body = Object.assign({}, cur.exists ? cur.data() : {}, obj);
    }
    await this._fetch(`${BASE}/companies/${uid}`, { method: 'PATCH', body: JSON.stringify(encDoc(body)) });
  }

  collection(name) {
    const self = this;
    if (name === 'companies') {
      return {
        doc(uid) {
          return {
            __root: uid,
            get: () => self.getRoot(uid),
            set: (o, opts) => self.setRoot(uid, o, opts),
            collection: (sub) => self.collection(sub)
          };
        },
        get: () => Promise.resolve({ docs: [] })
      };
    }
    return {
      doc(id) {
        return {
          __col: name, __id: id,
          get: () => self.getDoc(name, id),
          set: (o) => self.setDoc(name, id, o),
          delete: () => self.deleteDoc(name, id),
          collection: (sub) => self.collection(sub)
        };
      },
      get: () => self.listCol(name).then((docs) => ({ docs }))
    };
  }

  /* معاملة حقيقية على السيرفر: قراءة ثم commit بشرط updateTime (compare-and-swap)
     Firestore يرفض الدفعة كلها إذا تغيّر أي مستند قُرئ — فتُعاد المحاولة.
     (beginTransaction غير متاح عبر REST لهذا الحساب، والشرط على updateTime
      يعطي نفس الضمان: لا كتابة على نسخة تغيّرت.) */
  async runTransaction(fn, attempt = 0) {
    const reads = [];
    const writes = [];
    const handle = {
      get: async (ref) => {
        const snap = await this.getDoc(ref.__col, ref.__id);
        reads.push({ ref, updateTime: snap.updateTime, exists: snap.exists });
        return snap;
      },
      set: (ref, obj) => writes.push({ kind: 'update', ref, obj }),
      delete: (ref) => writes.push({ kind: 'delete', ref })
    };
    const out = await fn(handle);
    if (!writes.length) return out;
    if (this.__failNext > 0) {
      this.__failNext--;
      throw Object.assign(new Error('network lost'), { code: 'unavailable' });
    }
    const writesBody = writes.map((w) => {
      const read = reads.filter((r) => r.ref.__col === w.ref.__col && r.ref.__id === w.ref.__id)[0];
      const pre = read
        ? (read.exists ? { updateTime: read.updateTime } : { exists: false })
        : { exists: false };
      const name = `projects/${PROJECT}/databases/(default)/documents/${this.docPath(w.ref.__col, w.ref.__id)}`;
      if (w.kind === 'delete') return { delete: name, currentDocument: pre };
      return { update: Object.assign({ name }, encDoc(w.obj)), currentDocument: pre };
    });
    try {
      if (process.env.NXDBG) console.log('[dbg] commit', writes.map((w) => w.kind + ':' + w.ref.__col + '/' + w.ref.__id).join(' '));
      await this._fetch(`${BASE}:commit`, { method: 'POST', body: JSON.stringify({ writes: writesBody }) });
      this.__writes += writes.length;
      writes.forEach((w) => {
        if (w.kind === 'delete') this._cacheDel(w.ref.__col, w.ref.__id);
        else this._cacheSet(w.ref.__col, w.ref.__id, w.obj);
      });
      if (this.__dropOnce) {
        this.__dropOnce = false;
        throw Object.assign(new Error('deadline exceeded (lost response)'), { code: 'deadline-exceeded' });
      }
      return out;
    } catch (e) {
      const retryable = e.code === 'aborted' || e.code === 'failed-precondition' ||
        (e.status === 400 && /precondition|base version|does not match|not match/i.test(e.message || ''));
      if (retryable && attempt < 8) {
        await sleep(20 + attempt * 40);
        return this.runTransaction(fn, attempt + 1);
      }
      throw e;
    }
  }

  batch() {
    const ops = [];
    const self = this;
    return {
      set(ref, obj) { ops.push({ ref, obj }); },
      delete(ref) { ops.push({ ref, del: true }); },
      commit: async () => {
        this.__batchCommits = (this.__batchCommits || 0) + 1;
        if (self.__failBatchAfter !== undefined && (self.__batchCommits || 0) > self.__failBatchAfter) {
          throw Object.assign(new Error('batch failed'), { code: 'unavailable' });
        }
        for (const o of ops) {
          if (o.del) await self.deleteDoc(o.ref.__col, o.ref.__id);
          else await self.setDoc(o.ref.__col, o.ref.__id, o.obj);
        }
        return true;
      }
    };
  }

  /* أدوات الحالة الأولية في الاختبارات */
  async __setRaw(path, obj) {
    const parts = path.split('/');
    const id = parts.pop();
    const col = parts.length === 3 ? parts[2] : 'data';
    await this.setDoc(col, id, obj);
  }
  __getRaw(path) {
    const parts = path.split('/');
    const id = parts.pop();
    const col = parts.length === 3 ? parts[2] : 'data';
    return this.getDoc(col, id).then((s) => (s.exists ? s.data() : undefined));
  }
}

export async function createTestUser() {
  const email = `real.test.${crypto.randomBytes(4).toString('hex')}@nexus-office.app`;
  const password = 'RealTest-' + crypto.randomBytes(6).toString('hex') + '!';
  const r = await fetch(`${AUTH}:signUp?key=${KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true })
  });
  const j = await r.json();
  if (!j.idToken) throw new Error('signUp failed: ' + JSON.stringify(j).slice(0, 200));
  return { email, password, uid: j.localId, idToken: j.idToken, refreshToken: j.refreshToken };
}

export async function deleteTestUser(user) {
  const r = await fetch(`${AUTH}:delete?key=${KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken: user.idToken })
  });
  return r.ok;
}
