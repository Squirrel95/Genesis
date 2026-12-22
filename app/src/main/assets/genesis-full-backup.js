/*
 * Genesis Full Backup v1 (Squirrel Studios)
 *
 * Lossless snapshot of everything Genesis keeps on this phone:
 *   - every localStorage key, value kept as the exact original string
 *     (current genesis.rebuild.* data, older genesis.v2/v3 data, dino tracker,
 *     feeding log and dino photos)
 *   - every IndexedDB database, store, index and record, including custom
 *     artwork images, encoded byte-for-byte as base64
 *
 * Rules this module keeps:
 *   - Creating a backup only reads. It never changes or deletes anything.
 *   - Restore checks the file (format + SHA-256) before it writes anything.
 *   - Restore first stores a safety copy of the current data on the phone.
 *   - Restore adds and overwrites. It never deletes keys, stores or records
 *     that are not in the backup.
 *   - If restore fails part way, localStorage is rolled back.
 *
 * Public API: window.GenesisFullBackup = { create, verify, restore,
 *   restoreSafetyCopy, hasSafetyCopy, encodeValue, decodeValue, sha256Hex }
 */
(function (root) {
  'use strict';

  var FORMAT = 'Squirrel Studios Genesis full backup';
  var VERSION = 1;
  // Databases Genesis is known to create. Used only when the WebView cannot list them.
  var KNOWN_DATABASES = ['squirrel-genesis-artwork'];
  var SAFETY_DB = 'genesis-restore-safety';
  var AUTO_DB = 'genesis-auto-snapshots';
  // Genesis's own backup stores are never copied into a backup or overwritten by a restore.
  var INTERNAL_DBS = [SAFETY_DB, AUTO_DB];
  function isInternal(name) { return INTERNAL_DBS.indexOf(name) >= 0; }
  var SAFETY_STORE = 'snapshots';
  var SAFETY_KEY = 'last';
  var MAX_RESTORE_BYTES = 400 * 1024 * 1024;

  // ---------- base64 for bytes ----------
  function bytesToBase64(bytes) {
    var out = '';
    var CHUNK = 0x8000;
    for (var i = 0; i < bytes.length; i += CHUNK) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
    }
    return root.btoa(out);
  }
  function base64ToBytes(b64) {
    var bin = root.atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  // ---------- SHA-256 (pure JS, so it works on file:// pages too) ----------
  var K256 = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  function utf8Bytes(str) {
    if (typeof root.TextEncoder === 'function') return new root.TextEncoder().encode(str);
    var s = unescape(encodeURIComponent(str));
    var b = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b;
  }
  function sha256Hex(str) {
    var msg = utf8Bytes(str);
    var len = msg.length;
    var withPad = ((len + 9 + 63) >> 6) << 6;
    var buf = new Uint8Array(withPad);
    buf.set(msg);
    buf[len] = 0x80;
    var bitsHi = Math.floor(len / 0x20000000);
    var bitsLo = (len << 3) >>> 0;
    var dv = new DataView(buf.buffer);
    dv.setUint32(withPad - 8, bitsHi);
    dv.setUint32(withPad - 4, bitsLo);
    var h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a,
        h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    var w = new Uint32Array(64);
    for (var off = 0; off < withPad; off += 64) {
      for (var t = 0; t < 16; t++) w[t] = dv.getUint32(off + t * 4);
      for (t = 16; t < 64; t++) {
        var x = w[t - 15], y = w[t - 2];
        var s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
        var s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }
      var a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (t = 0; t < 64; t++) {
        var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        var ch = (e & f) ^ (~e & g);
        var t1 = (h + S1 + ch + K256[t] + w[t]) | 0;
        var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
      h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
    }
    return [h0, h1, h2, h3, h4, h5, h6, h7].map(function (v) {
      return ('00000000' + (v >>> 0).toString(16)).slice(-8);
    }).join('');
  }

  // ---------- value encoding (structured-clone values -> JSON, lossless) ----------
  var TYPED = ['Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array',
    'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array'];

  function isBlob(v) { return typeof root.Blob === 'function' && v instanceof root.Blob; }

  // Blobs are async to read, so encoding is async.
  async function encodeValue(v, stats) {
    if (v === undefined) return { $t: 'undef' };
    if (v === null || typeof v === 'boolean' || typeof v === 'string') return v;
    if (typeof v === 'number') return isFinite(v) ? (Object.is(v, -0) ? { $t: 'num', v: '-0' } : v) : { $t: 'num', v: String(v) };
    if (typeof v === 'bigint') return { $t: 'bigint', v: v.toString() };
    if (isBlob(v)) {
      var bytes = new Uint8Array(await v.arrayBuffer());
      if (stats) { stats.blobs++; stats.blobBytes += bytes.length; }
      var out = { $t: 'blob', type: v.type || '', b64: bytesToBase64(bytes) };
      if (typeof root.File === 'function' && v instanceof root.File) { out.$t = 'file'; out.name = v.name; out.lastModified = v.lastModified; }
      return out;
    }
    if (v instanceof Date) return { $t: 'date', v: isNaN(v.getTime()) ? 'Invalid' : v.toISOString() };
    if (v instanceof ArrayBuffer) return { $t: 'ab', b64: bytesToBase64(new Uint8Array(v)) };
    if (ArrayBuffer.isView(v)) {
      var name = v.constructor && v.constructor.name;
      var raw = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      if (name === 'DataView') return { $t: 'dv', b64: bytesToBase64(raw) };
      if (TYPED.indexOf(name) >= 0) return { $t: 'ta', ctor: name, b64: bytesToBase64(raw) };
    }
    if (v instanceof RegExp) return { $t: 're', source: v.source, flags: v.flags };
    if (v instanceof Map) {
      var entries = [];
      for (var pair of v) entries.push([await encodeValue(pair[0], stats), await encodeValue(pair[1], stats)]);
      return { $t: 'map', v: entries };
    }
    if (v instanceof Set) {
      var items = [];
      for (var item of v) items.push(await encodeValue(item, stats));
      return { $t: 'set', v: items };
    }
    if (Array.isArray(v)) {
      var arr = new Array(v.length);
      var holes = [];
      for (var i = 0; i < v.length; i++) {
        if (!(i in v)) { holes.push(i); arr[i] = null; continue; }
        arr[i] = await encodeValue(v[i], stats);
      }
      return holes.length ? { $t: 'arr', v: arr, holes: holes } : arr;
    }
    if (typeof v === 'object') {
      var obj = {};
      for (var k of Object.keys(v)) obj[k] = await encodeValue(v[k], stats);
      // An ordinary object that happens to have a "$t" field is wrapped so it can't be mistaken for a tag.
      return Object.prototype.hasOwnProperty.call(v, '$t') ? { $t: 'obj', v: obj } : obj;
    }
    throw new Error('Genesis backup cannot store a value of type ' + typeof v);
  }

  function decodeValue(v) {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(decodeValue);
    if (typeof v.$t !== 'string') {
      var o = {};
      for (var k of Object.keys(v)) o[k] = decodeValue(v[k]);
      return o;
    }
    switch (v.$t) {
      case 'undef': return undefined;
      case 'num': return v.v === '-0' ? -0 : Number(v.v);
      case 'bigint': return BigInt(v.v);
      case 'blob': return new root.Blob([base64ToBytes(v.b64)], { type: v.type });
      case 'file':
        if (typeof root.File === 'function') return new root.File([base64ToBytes(v.b64)], v.name, { type: v.type, lastModified: v.lastModified });
        return new root.Blob([base64ToBytes(v.b64)], { type: v.type });
      case 'date': return new Date(v.v === 'Invalid' ? NaN : v.v);
      case 'ab': return base64ToBytes(v.b64).buffer;
      case 'dv': return new DataView(base64ToBytes(v.b64).buffer);
      case 'ta': {
        var Ctor = root[v.ctor];
        if (TYPED.indexOf(v.ctor) < 0 || typeof Ctor !== 'function') throw new Error('Unknown typed array ' + v.ctor);
        return new Ctor(base64ToBytes(v.b64).buffer);
      }
      case 're': return new RegExp(v.source, v.flags);
      case 'map': return new Map(v.v.map(function (p) { return [decodeValue(p[0]), decodeValue(p[1])]; }));
      case 'set': return new Set(v.v.map(decodeValue));
      case 'arr': {
        var a = v.v.map(decodeValue);
        (v.holes || []).forEach(function (i) { delete a[i]; });
        return a;
      }
      case 'obj': {
        var w = {};
        for (var key of Object.keys(v.v)) w[key] = decodeValue(v.v[key]);
        return w;
      }
      default: throw new Error('Unknown backup tag ' + v.$t);
    }
  }

  // ---------- IndexedDB helpers ----------
  function idb() { return root.indexedDB; }
  function req(r) {
    return new Promise(function (resolve, reject) {
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
    });
  }
  function txDone(tx) {
    return new Promise(function (resolve, reject) {
      tx.oncomplete = function () { resolve(); };
      tx.onerror = function () { reject(tx.error); };
      tx.onabort = function () { reject(tx.error || new Error('Transaction aborted')); };
    });
  }

  // Opens an existing database without creating it. Resolves null if it does not exist.
  function openExisting(name) {
    return new Promise(function (resolve, reject) {
      var created = false;
      var r = idb().open(name);
      r.onupgradeneeded = function (ev) {
        if (ev.oldVersion === 0) { created = true; r.transaction.abort(); }
      };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function (ev) {
        if (created) { if (ev && ev.preventDefault) ev.preventDefault(); resolve(null); }
        else reject(r.error);
      };
      r.onblocked = function () { reject(new Error('Database ' + name + ' is busy')); };
    });
  }

  async function listDatabaseNames() {
    var f = idb();
    if (!f) return [];
    if (typeof f.databases === 'function') {
      try {
        var list = await f.databases();
        return list.map(function (d) { return d.name; }).filter(function (n) { return n && !isInternal(n); });
      } catch (_) { /* fall through to the known list */ }
    }
    return KNOWN_DATABASES.slice();
  }

  async function dumpDatabase(name, stats) {
    var db = await openExisting(name);
    if (!db) return null;
    try {
      var out = { name: name, version: db.version, stores: [] };
      var storeNames = Array.prototype.slice.call(db.objectStoreNames);
      for (var sn of storeNames) {
        var tx = db.transaction(sn, 'readonly');
        var st = tx.objectStore(sn);
        var meta = {
          name: sn,
          keyPath: st.keyPath === undefined ? null : st.keyPath,
          autoIncrement: !!st.autoIncrement,
          indexes: Array.prototype.slice.call(st.indexNames).map(function (iname) {
            var ix = st.index(iname);
            return { name: iname, keyPath: ix.keyPath, unique: !!ix.unique, multiEntry: !!ix.multiEntry };
          }),
          records: []
        };
        var rows = await new Promise(function (resolve, reject) {
          var acc = [];
          var cur = st.openCursor();
          cur.onsuccess = function () {
            var c = cur.result;
            if (!c) { resolve(acc); return; }
            acc.push([c.primaryKey, c.value]);
            c.continue();
          };
          cur.onerror = function () { reject(cur.error); };
        });
        await txDone(tx);
        for (var row of rows) {
          meta.records.push({ key: await encodeValue(row[0], stats), value: await encodeValue(row[1], stats) });
          stats.records++;
        }
        stats.stores++;
        out.stores.push(meta);
      }
      stats.databases++;
      return out;
    } finally {
      db.close();
    }
  }

  // ---------- create ----------
  async function create(options) {
    options = options || {};
    var ls = root.localStorage;
    var stats = { localStorageKeys: 0, localStorageChars: 0, databases: 0, stores: 0, records: 0, blobs: 0, blobBytes: 0 };
    var local = {};
    if (ls) {
      var keys = [];
      for (var i = 0; i < ls.length; i++) keys.push(ls.key(i));
      keys.sort();
      for (var k of keys) {
        var val = ls.getItem(k);
        if (val === null) continue;
        local[k] = val;
        stats.localStorageKeys++;
        stats.localStorageChars += val.length;
      }
    }
    var dbs = [];
    var names = await listDatabaseNames();
    names.sort();
    for (var n of names) {
      var d = await dumpDatabase(n, stats);
      if (d) dbs.push(d);
    }
    var payload = { localStorage: local, indexedDB: dbs };
    var payloadText = JSON.stringify(payload);
    var doc = {
      format: FORMAT,
      version: VERSION,
      createdAt: new Date().toISOString(),
      source: { app: 'Genesis', appVersion: options.appVersion || null },
      counts: stats,
      sha256: sha256Hex(payloadText),
      payload: payload
    };
    return { text: JSON.stringify(doc), counts: stats, sha256: doc.sha256 };
  }

  // ---------- verify ----------
  function verify(text) {
    var problems = [];
    var doc;
    try { doc = typeof text === 'string' ? JSON.parse(text) : text; }
    catch (e) { return { ok: false, problems: ['The file is not valid JSON.'] }; }
    if (!doc || doc.format !== FORMAT) problems.push('This is not a Genesis full backup.');
    else if (doc.version !== VERSION) problems.push('This full backup is version ' + doc.version + '; this app reads version ' + VERSION + '.');
    var p = doc && doc.payload;
    if (!p || typeof p.localStorage !== 'object' || p.localStorage === null || !Array.isArray(p.indexedDB)) problems.push('The backup has no data section.');
    if (!problems.length) {
      for (var k of Object.keys(p.localStorage)) {
        if (typeof p.localStorage[k] !== 'string') { problems.push('Saved setting ' + k + ' is damaged.'); break; }
      }
      p.indexedDB.forEach(function (d) {
        if (!d || typeof d.name !== 'string' || !Array.isArray(d.stores) || !(d.version >= 1)) problems.push('A saved database entry is damaged.');
        else d.stores.forEach(function (s) {
          if (!s || typeof s.name !== 'string' || !Array.isArray(s.records)) problems.push('Store in ' + d.name + ' is damaged.');
        });
      });
      if (!problems.length && sha256Hex(JSON.stringify(p)) !== doc.sha256) problems.push('The checksum does not match. The file was changed or cut short.');
    }
    return { ok: problems.length === 0, problems: problems, counts: doc && doc.counts, createdAt: doc && doc.createdAt, doc: problems.length ? null : doc };
  }

  // ---------- restore ----------
  async function writeDatabase(d) {
    var existing = await openExisting(d.name);
    var current = existing ? existing.version : 0;
    var need = [];
    if (existing) {
      d.stores.forEach(function (s) {
        if (!existing.objectStoreNames.contains(s.name)) { need.push(s.name); return; }
        var tx = existing.transaction(s.name, 'readonly');
        var st = tx.objectStore(s.name);
        (s.indexes || []).forEach(function (ix) { if (!st.indexNames.contains(ix.name)) need.push(s.name + '#' + ix.name); });
      });
      existing.close();
    }
    var target = Math.max(current, d.version);
    if (need.length || !existing) target = Math.max(target, current + 1, d.version);
    var db = await new Promise(function (resolve, reject) {
      var r = target > current ? idb().open(d.name, target) : idb().open(d.name);
      r.onupgradeneeded = function () {
        var up = r.result;
        var tx = r.transaction;
        d.stores.forEach(function (s) {
          var st;
          if (!up.objectStoreNames.contains(s.name)) {
            var opts = { autoIncrement: !!s.autoIncrement };
            if (s.keyPath !== null && s.keyPath !== undefined) opts.keyPath = s.keyPath;
            st = up.createObjectStore(s.name, opts);
          } else st = tx.objectStore(s.name);
          (s.indexes || []).forEach(function (ix) {
            if (!st.indexNames.contains(ix.name)) st.createIndex(ix.name, ix.keyPath, { unique: !!ix.unique, multiEntry: !!ix.multiEntry });
          });
        });
      };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
      r.onblocked = function () { reject(new Error('Close other Genesis windows and try again')); };
    });
    try {
      var written = 0;
      for (var s of d.stores) {
        if (!s.records.length) continue;
        var tx = db.transaction(s.name, 'readwrite');
        var st = tx.objectStore(s.name);
        var inline = st.keyPath !== null && st.keyPath !== undefined;
        s.records.forEach(function (rec) {
          var value = decodeValue(rec.value);
          if (inline) st.put(value); else st.put(value, decodeValue(rec.key));
          written++;
        });
        await txDone(tx);
      }
      return written;
    } finally { db.close(); }
  }

  async function saveSafetyCopy(text) {
    var db = await new Promise(function (resolve, reject) {
      var r = idb().open(SAFETY_DB, 1);
      r.onupgradeneeded = function () { r.result.createObjectStore(SAFETY_STORE); };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
    });
    try {
      var tx = db.transaction(SAFETY_STORE, 'readwrite');
      tx.objectStore(SAFETY_STORE).put({ createdAt: new Date().toISOString(), text: text }, SAFETY_KEY);
      await txDone(tx);
    } finally { db.close(); }
  }

  async function readSafetyCopy() {
    var db = await openExisting(SAFETY_DB);
    if (!db) return null;
    try {
      if (!db.objectStoreNames.contains(SAFETY_STORE)) return null;
      var tx = db.transaction(SAFETY_STORE, 'readonly');
      var v = await req(tx.objectStore(SAFETY_STORE).get(SAFETY_KEY));
      return v || null;
    } finally { db.close(); }
  }

  async function hasSafetyCopy() {
    try { var v = await readSafetyCopy(); return v ? v.createdAt : null; } catch (_) { return null; }
  }

  async function restore(text, options) {
    options = options || {};
    if (typeof text === 'string' && text.length > MAX_RESTORE_BYTES) throw new Error('This backup is too large to restore on this phone.');
    var check = verify(text);
    if (!check.ok) throw new Error(check.problems.join(' '));
    var p = check.doc.payload;

    // 1. Safety copy of what is on the phone right now, before any write.
    if (!options.skipSafetyCopy) {
      var before = await create({ appVersion: options.appVersion });
      await saveSafetyCopy(before.text);
    }

    // 2. localStorage: add/overwrite only, with rollback on failure.
    var ls = root.localStorage;
    var touched = [];
    try {
      for (var k of Object.keys(p.localStorage)) {
        touched.push([k, ls.getItem(k)]);
        ls.setItem(k, p.localStorage[k]);
      }
    } catch (err) {
      for (var i = touched.length - 1; i >= 0; i--) {
        try {
          if (touched[i][1] === null) ls.removeItem(touched[i][0]);
          else ls.setItem(touched[i][0], touched[i][1]);
        } catch (_) { /* best effort */ }
      }
      throw new Error('Phone storage is full. Nothing in settings was changed. (' + (err && err.message) + ')');
    }

    // 3. IndexedDB: create missing stores/indexes, then put every record.
    var records = 0;
    for (var d of p.indexedDB) {
      if (isInternal(d.name)) continue;
      records += await writeDatabase(d);
    }
    return { localStorageKeys: touched.length, records: records, createdAt: check.createdAt };
  }

  async function restoreSafetyCopy(options) {
    var copy = await readSafetyCopy();
    if (!copy) throw new Error('There is no safety copy on this phone yet.');
    // Swapping in the safety copy also keeps the data it replaces as the new safety copy.
    return restore(copy.text, options);
  }

  var api = {
    FORMAT: FORMAT, VERSION: VERSION, AUTO_DB: AUTO_DB,
    create: create, verify: verify, restore: restore,
    restoreSafetyCopy: restoreSafetyCopy, hasSafetyCopy: hasSafetyCopy,
    encodeValue: encodeValue, decodeValue: decodeValue, sha256Hex: sha256Hex
  };
  root.GenesisFullBackup = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
