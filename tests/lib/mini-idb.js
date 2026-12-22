// In-memory localStorage and IndexedDB (only what Genesis and the backup use), for tests.
'use strict';
// ---------- minimal localStorage ----------
class MemoryStorage {
  constructor(limitChars) { this.m = new Map(); this.limit = limitChars || Infinity; }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.has(String(k)) ? this.m.get(String(k)) : null; }
  setItem(k, v) {
    k = String(k); v = String(v);
    let used = 0; for (const [a, b] of this.m) if (a !== k) used += a.length + b.length;
    if (used + k.length + v.length > this.limit) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; }
    this.m.set(k, v);
  }
  removeItem(k) { this.m.delete(String(k)); }
  clear() { this.m.clear(); }
}

// ---------- minimal IndexedDB (only what Genesis and the backup use) ----------
function makeMiniIDB() {
  const dbs = new Map(); // name -> {version, stores: Map(name -> {keyPath, autoIncrement, indexes: Map, data: Map(serialKey -> [key, value]), next})}
  const later = (fn) => setTimeout(fn, 0);
  const ser = (k) => JSON.stringify(k instanceof Date ? { d: k.getTime() } : k);
  const cmp = (a, b) => { // IndexedDB key order for numbers/strings/dates/arrays (enough for tests)
    const rank = (x) => typeof x === 'number' ? 1 : x instanceof Date ? 2 : typeof x === 'string' ? 3 : Array.isArray(x) ? 5 : 4;
    const ra = rank(a), rb = rank(b); if (ra !== rb) return ra - rb;
    if (ra === 2) return a - b;
    if (ra === 5) { for (let i = 0; i < Math.min(a.length, b.length); i++) { const c = cmp(a[i], b[i]); if (c) return c; } return a.length - b.length; }
    return a < b ? -1 : a > b ? 1 : 0;
  };
  // Blobs are immutable; keep them as-is (Node's structuredClone drops File names).
  const clone = (v) => (v instanceof Blob ? v : structuredClone(v));
  const names = (map) => { const arr = [...map.keys()].sort(); arr.contains = (n) => map.has(n); return arr; };

  function makeTx(dbRec, scope, mode, versionChange) {
    const tx = { error: null, oncomplete: null, onerror: null, onabort: null, aborted: false, pending: 0 };
    const snapshot = versionChange ? null : null;
    tx.objectStore = (n) => {
      const s = dbRec.stores.get(n);
      if (!s) throw new Error('NotFoundError: ' + n);
      return makeStore(n, s, tx, mode);
    };
    tx.abort = () => { tx.aborted = true; later(() => { tx.error = tx.error || Object.assign(new Error('AbortError'), { name: 'AbortError' }); tx.onabort && tx.onabort(); }); };
    tx._finish = () => later(() => { if (!tx.aborted && tx.pending === 0) tx.oncomplete && tx.oncomplete(); });
    return tx;
  }
  function makeReq(tx, fn) {
    const r = { result: undefined, error: null, onsuccess: null, onerror: null };
    tx.pending++;
    later(() => {
      try { r.result = fn(); tx.pending--; r.onsuccess && r.onsuccess({ target: r }); }
      catch (e) { tx.pending--; r.error = e; r.onerror && r.onerror({ target: r, preventDefault() {} }); tx.error = e; tx.aborted = true; tx.onerror && tx.onerror(); }
      tx._finish();
    });
    return r;
  }
  function makeStore(name, s, tx, mode) {
    return {
      name, keyPath: s.keyPath, autoIncrement: s.autoIncrement,
      get indexNames() { return names(s.indexes); },
      index(n) { const ix = s.indexes.get(n); if (!ix) throw new Error('NotFoundError'); return { name: n, ...ix }; },
      createIndex(n, keyPath, o) { s.indexes.set(n, { keyPath, unique: !!(o && o.unique), multiEntry: !!(o && o.multiEntry) }); },
      put(value, key) {
        if (mode !== 'readwrite' && mode !== 'versionchange') throw new Error('ReadOnlyError');
        const v = clone(value);
        return makeReq(tx, () => {
          let k = key;
          if (s.keyPath != null) { if (key !== undefined) throw new Error('DataError'); k = v[s.keyPath]; if (k === undefined && s.autoIncrement) { k = s.next++; v[s.keyPath] = k; } }
          if (k === undefined && s.autoIncrement) k = s.next++;
          if (k === undefined) throw new Error('DataError: no key');
          if (typeof k === 'number' && s.autoIncrement && k >= s.next) s.next = Math.floor(k) + 1;
          s.data.set(ser(k), [clone(k), v]);
          return k;
        });
      },
      get(key) { return makeReq(tx, () => { const e = s.data.get(ser(key)); return e ? clone(e[1]) : undefined; }); },
      delete(key) { if (mode !== 'readwrite' && mode !== 'versionchange') throw new Error('ReadOnlyError'); return makeReq(tx, () => { s.data.delete(ser(key)); return undefined; }); },
      openCursor() {
        const rows = [...s.data.values()].sort((a, b) => cmp(a[0], b[0]));
        let i = 0;
        const r = { result: null, onsuccess: null, onerror: null };
        tx.pending++;
        const step = () => later(() => {
          if (i < rows.length) {
            const row = rows[i++];
            r.result = { primaryKey: clone(row[0]), key: clone(row[0]), value: clone(row[1]), continue: step };
            r.onsuccess && r.onsuccess();
          } else { r.result = null; tx.pending--; r.onsuccess && r.onsuccess(); tx._finish(); }
        });
        step();
        return r;
      }
    };
  }
  function makeDb(name) {
    const rec = dbs.get(name);
    return {
      name, get version() { return rec.version; },
      get objectStoreNames() { return names(rec.stores); },
      transaction(scope, mode) {
        const list = Array.isArray(scope) ? scope : [scope];
        for (const n of list) if (!rec.stores.has(n)) throw new Error('NotFoundError: ' + n);
        const tx = makeTx(rec, list, mode || 'readonly');
        tx._finish();
        return tx;
      },
      createObjectStore(n, o) { rec.stores.set(n, { keyPath: o && o.keyPath !== undefined ? o.keyPath : null, autoIncrement: !!(o && o.autoIncrement), indexes: new Map(), data: new Map(), next: 1 }); return makeStore(n, rec.stores.get(n), this._vtx, 'versionchange'); },
      close() {}
    };
  }
  return {
    _dbs: dbs,
    databases: async () => [...dbs.entries()].map(([name, r]) => ({ name, version: r.version })),
    open(name, version) {
      const r = { result: null, error: null, transaction: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
      later(() => {
        const existed = dbs.has(name);
        const oldVersion = existed ? dbs.get(name).version : 0;
        const target = version === undefined ? Math.max(oldVersion, 1) : version;
        if (version !== undefined && version < oldVersion) { r.error = new Error('VersionError'); r.onerror && r.onerror({ preventDefault() {} }); return; }
        if (target > oldVersion) {
          const backup = existed ? structuredClone({ version: dbs.get(name).version, stores: [...dbs.get(name).stores] }) : null;
          if (!existed) dbs.set(name, { version: target, stores: new Map() });
          const rec = dbs.get(name);
          const prevVersion = rec.version;
          rec.version = target;
          const db = makeDb(name);
          const vtx = makeTx(rec, [], 'versionchange', true);
          db._vtx = vtx;
          r.result = db; r.transaction = vtx;
          r.onupgradeneeded && r.onupgradeneeded({ oldVersion, newVersion: target, target: r });
          if (vtx.aborted) {
            if (!existed) dbs.delete(name); else { rec.version = prevVersion; rec.stores = new Map(backup.stores); }
            r.result = undefined;
            r.error = Object.assign(new Error('AbortError'), { name: 'AbortError' });
            later(() => r.onerror && r.onerror({ preventDefault() {} }));
            return;
          }
          r.transaction = null;
          later(() => r.onsuccess && r.onsuccess());
          return;
        }
        r.result = makeDb(name);
        r.onsuccess && r.onsuccess();
      });
      return r;
    }
  };
}

module.exports = { MemoryStorage, makeMiniIDB };
