// Genesis Full Backup tests. Run: node tests/check-full-backup.js
// Uses a small in-memory IndexedDB (below). If the npm package fake-indexeddb is
// installed, set GENESIS_REAL_IDB=1 to run the same tests on that full spec implementation.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { MemoryStorage, makeMiniIDB } = require('./lib/mini-idb');

// ---------- load the module under test in a fake browser global ----------
function loadModule(env) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/genesis-full-backup.js'), 'utf8');
  const g = {
    localStorage: env.localStorage, indexedDB: env.indexedDB,
    Blob, File, TextEncoder, btoa, atob, ArrayBuffer, DataView, Uint8Array, Int16Array, Float64Array, Map, Set, Date, RegExp, BigInt,
    Int8Array, Uint8ClampedArray, Uint16Array, Int32Array, Uint32Array, Float32Array, BigInt64Array, BigUint64Array
  };
  g.window = g;
  new Function('window', 'globalThis', 'module', src)(g, g, undefined);
  return g.GenesisFullBackup;
}

const REAL = process.env.GENESIS_REAL_IDB === '1';
function freshEnv(lsLimit) {
  let indexedDB;
  if (REAL) { const { IDBFactory } = require('fake-indexeddb'); indexedDB = new IDBFactory(); }
  else indexedDB = makeMiniIDB();
  return { localStorage: new MemoryStorage(lsLimit), indexedDB };
}
function idbReq(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function openArtDb(idb) { // exactly how index.html opens it
  return new Promise((resolve, reject) => { const request = idb.open('squirrel-genesis-artwork', 1); request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains('images')) request.result.createObjectStore('images'); }; request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
}
async function putArt(idb, key, blob) {
  const db = await openArtDb(idb);
  await new Promise((res, rej) => { const t = db.transaction('images', 'readwrite'); const q = t.objectStore('images').put(blob, key); q.onsuccess = res; q.onerror = () => rej(q.error); });
  db.close();
}
async function getArt(idb, key) {
  const db = await openArtDb(idb);
  const v = await idbReq(db.transaction('images', 'readonly').objectStore('images').get(key));
  db.close();
  return v;
}

// Realistic phone data: current keys, legacy v2/v3 keys, dino tracker, a dino photo, two artwork images.
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 255, 0, 128, 7]);
const BIG = crypto.randomBytes(200 * 1024);
async function seedPhone(env) {
  const ls = env.localStorage;
  ls.setItem('genesis.rebuild.20261123.projects', JSON.stringify([{ id: '1', text: 'SS-Drones v2 🐿️ "quoted" \\ back', done: false, project: '' }]));
  ls.setItem('genesis.rebuild.20261123.rgb', JSON.stringify({ enabled: true, mode: 'chase', brightness: 85, hex: '#63ff34' }));
  ls.setItem('genesis.rebuild.20261123.reduceMotion', 'true');
  ls.setItem('genesis.v3.tasks', JSON.stringify([{ id: 'old1', text: 'legacy task', done: true }]));
  ls.setItem('genesis.v2.notes', '[{"id":"n","text":"ünïcödé ✓"}]');
  ls.setItem('genesis.dino.v1', JSON.stringify({ 12: { name: 'Rex', level: 150 } }));
  ls.setItem('genesis.dino.feedlog.v1', '[]');
  ls.setItem('genesis.dino.photo.12', 'data:image/jpeg;base64,' + Buffer.from(BIG.subarray(0, 3000)).toString('base64'));
  ls.setItem('weird key with spaces', 'not json at all {');
  ls.setItem('empty', '');
  await putArt(env.indexedDB, 'ark:0', new File([PNG], 'ark.png', { type: 'image/png', lastModified: 1700000000000 }));
  await putArt(env.indexedDB, '7d2d:2', new Blob([BIG], { type: 'image/webp' }));
}

const results = [];
async function test(name, fn) {
  try { await fn(); results.push(['PASS', name]); }
  catch (e) { results.push(['FAIL', name + ' :: ' + (e && e.stack || e)]); }
}

(async () => {
  // SHA-256 must match Node's own.
  await test('sha256 matches node:crypto on ASCII, unicode, empty and 1 MB', async () => {
    const B = loadModule(freshEnv());
    for (const s of ['', 'abc', 'ünïcödé 🐿️✓', 'x'.repeat(55), 'y'.repeat(56), 'z'.repeat(64), BIG.toString('latin1').slice(0, 1 << 20)]) {
      assert.equal(B.sha256Hex(s), crypto.createHash('sha256').update(s, 'utf8').digest('hex'));
    }
  });

  await test('value encoding round-trips every structured-clone type', async () => {
    const B = loadModule(freshEnv());
    const sparse = [1, , 3]; // eslint-disable-line no-sparse-arrays
    const v = {
      s: 'x', n: 1.5, neg0: -0, nan: NaN, inf: -Infinity, u: undefined, nul: null, b: true, big: 12345678901234567890n,
      d: new Date('2026-12-21T10:00:00Z'), bad: new Date(NaN), re: /a+b/gi, ab: Uint8Array.from([1, 2, 3]).buffer,
      ta: Int16Array.from([-2, 7]), f64: Float64Array.from([Math.PI]), dv: new DataView(Uint8Array.from([9, 8]).buffer),
      m: new Map([['k', 1], [2, { z: 1 }]]), set: new Set(['a', 3]), arr: [1, 'two', [3]], sparse,
      tagged: { $t: 'blob', b64: 'not really' }, blob: new Blob([PNG], { type: 'image/png' }),
      file: new File([PNG], 'p.png', { type: 'image/png', lastModified: 42 })
    };
    const stats = { blobs: 0, blobBytes: 0 };
    const enc = await B.encodeValue(v, stats);
    const dec = B.decodeValue(JSON.parse(JSON.stringify(enc)));
    assert.equal(stats.blobs, 2);
    assert.equal(dec.s, 'x'); assert.equal(dec.n, 1.5); assert.ok(Object.is(dec.neg0, -0)); assert.ok(Number.isNaN(dec.nan));
    assert.equal(dec.inf, -Infinity); assert.ok('u' in dec && dec.u === undefined); assert.equal(dec.nul, null); assert.equal(dec.big, 12345678901234567890n);
    assert.equal(dec.d.toISOString(), '2026-12-21T10:00:00.000Z'); assert.ok(Number.isNaN(dec.bad.getTime()));
    assert.equal(String(dec.re), '/a+b/gi'); assert.deepEqual([...new Uint8Array(dec.ab)], [1, 2, 3]);
    assert.ok(dec.ta instanceof Int16Array); assert.deepEqual([...dec.ta], [-2, 7]); assert.equal(dec.f64[0], Math.PI);
    assert.equal(dec.dv.getUint8(1), 8); assert.equal(dec.m.get(2).z, 1); assert.ok(dec.set.has(3)); assert.deepEqual(dec.arr, [1, 'two', [3]]);
    assert.equal(dec.sparse.length, 3); assert.ok(!(1 in dec.sparse));
    assert.deepEqual(dec.tagged, { $t: 'blob', b64: 'not really' });
    assert.deepEqual([...new Uint8Array(await dec.blob.arrayBuffer())], [...PNG]); assert.equal(dec.blob.type, 'image/png');
    assert.equal(dec.file.name, 'p.png'); assert.equal(dec.file.lastModified, 42);
  });

  await test('backup only reads: phone data is byte-identical afterwards', async () => {
    const env = freshEnv(); await seedPhone(env); const B = loadModule(env);
    const lsBefore = JSON.stringify([...env.localStorage.m]);
    const r = await B.create();
    assert.equal(JSON.stringify([...env.localStorage.m]), lsBefore);
    assert.equal(r.counts.localStorageKeys, 10);
    assert.equal(r.counts.blobs, 2);
    assert.equal(r.counts.blobBytes, PNG.length + BIG.length);
    const names = (await env.indexedDB.databases()).map((d) => d.name);
    assert.deepEqual(names, ['squirrel-genesis-artwork'], 'no extra databases created by a backup');
  });

  await test('full round trip onto an empty phone restores every key and every image byte-for-byte', async () => {
    const a = freshEnv(); await seedPhone(a); const A = loadModule(a);
    const backup = await A.create({ appVersion: '0.9.4-command-core' });
    const b = freshEnv(); const Bm = loadModule(b);
    const res = await Bm.restore(backup.text);
    assert.equal(res.localStorageKeys, 10); assert.equal(res.records, 2);
    for (const [k, v] of a.localStorage.m) assert.equal(b.localStorage.getItem(k), v, k);
    const img = await getArt(b.indexedDB, '7d2d:2');
    assert.equal(img.type, 'image/webp'); assert.ok(Buffer.from(await img.arrayBuffer()).equals(BIG));
    const f = await getArt(b.indexedDB, 'ark:0');
    assert.ok(Buffer.from(await f.arrayBuffer()).equals(Buffer.from(PNG)));
    // Browsers keep File names in IndexedDB; Node's structuredClone does not, so compare with the source phone.
    const src = await getArt(a.indexedDB, 'ark:0');
    if (src instanceof File) { assert.equal(f.name, 'ark.png'); assert.equal(f.lastModified, 1700000000000); }
    // A second backup of the restored phone has the same checksum: nothing was lost or changed.
    const again = await Bm.create({ appVersion: '0.9.4-command-core' });
    assert.equal(again.sha256, backup.sha256);
  });

  await test('restored artwork database still opens the way index.html opens it', async () => {
    const a = freshEnv(); await seedPhone(a); const backup = await loadModule(a).create();
    const b = freshEnv(); await loadModule(b).restore(backup.text);
    const db = await openArtDb(b.indexedDB);
    assert.equal(db.version, 1); assert.ok(db.objectStoreNames.contains('images')); db.close();
  });

  await test('restore never deletes data that is not in the backup, and keeps a safety copy first', async () => {
    const a = freshEnv(); a.localStorage.setItem('genesis.rebuild.20261123.notes', '["from backup"]');
    const backup = await loadModule(a).create();
    const b = freshEnv(); await seedPhone(b);
    b.localStorage.setItem('genesis.rebuild.20261123.notes', '["newer on phone"]');
    const Bm = loadModule(b);
    const before = await Bm.create();
    await Bm.restore(backup.text);
    assert.equal(b.localStorage.getItem('genesis.rebuild.20261123.notes'), '["from backup"]');
    assert.equal(b.localStorage.getItem('genesis.v3.tasks'), '[{"id":"old1","text":"legacy task","done":true}]', 'unrelated key kept');
    assert.ok(Buffer.from(await (await getArt(b.indexedDB, '7d2d:2')).arrayBuffer()).equals(BIG), 'unrelated image kept');
    assert.ok(await Bm.hasSafetyCopy(), 'safety copy exists');
    // Undo puts the overwritten note back exactly.
    await Bm.restoreSafetyCopy();
    assert.equal(b.localStorage.getItem('genesis.rebuild.20261123.notes'), '["newer on phone"]');
    const after = await Bm.create();
    assert.equal(after.sha256, before.sha256, 'undo returns the phone to exactly its pre-restore state');
  });

  await test('safety copy database is never included in backups', async () => {
    const env = freshEnv(); await seedPhone(env); const B = loadModule(env);
    await B.restore((await B.create()).text);
    const doc = JSON.parse((await B.create()).text);
    assert.deepEqual(doc.payload.indexedDB.map((d) => d.name), ['squirrel-genesis-artwork']);
  });

  await test('damaged, edited, cut-short or foreign files are refused before any write', async () => {
    const a = freshEnv(); await seedPhone(a); const text = (await loadModule(a).create()).text;
    const b = freshEnv(); b.localStorage.setItem('keep', '1'); const Bm = loadModule(b);
    const edited = text.replace('legacy task', 'legacy tasK');
    const cases = {
      notJson: '{oops', cut: text.slice(0, text.length - 50), edited,
      foreign: JSON.stringify({ format: 'Squirrel Studios Genesis local data', version: 4, data: {} }),
      future: text.replace('"version":1,', '"version":2,')
    };
    for (const [name, t] of Object.entries(cases)) {
      assert.equal(Bm.verify(t).ok, false, name);
      await assert.rejects(Bm.restore(t), undefined, name);
    }
    assert.match(Bm.verify(edited).problems.join(' '), /checksum/i);
    assert.deepEqual([...b.localStorage.m], [['keep', '1']], 'nothing written');
    assert.equal(await Bm.hasSafetyCopy(), null, 'no safety copy made for a refused file');
  });

  await test('storage full during restore rolls localStorage back to how it was', async () => {
    const a = freshEnv(); await seedPhone(a); const text = (await loadModule(a).create()).text;
    const b = freshEnv(4000); b.localStorage.setItem('genesis.v3.tasks', '["phone"]'); const Bm = loadModule(b);
    const before = JSON.stringify([...b.localStorage.m]);
    await assert.rejects(Bm.restore(text), /storage is full/i);
    assert.equal(JSON.stringify([...b.localStorage.m]), before);
  });

  await test('restore adds a store that the phone database is missing, keeping its records', async () => {
    const a = freshEnv();
    await new Promise((res, rej) => { const r = a.indexedDB.open('squirrel-genesis-artwork', 2); r.onupgradeneeded = () => { r.result.createObjectStore('images'); const s = r.result.createObjectStore('meta', { keyPath: 'id', autoIncrement: true }); s.createIndex('byGame', 'game', { unique: false }); }; r.onsuccess = () => { r.result.close(); res(); }; r.onerror = () => rej(r.error); });
    await new Promise((res, rej) => { const r = a.indexedDB.open('squirrel-genesis-artwork'); r.onsuccess = () => { const t = r.result.transaction('meta', 'readwrite'); t.objectStore('meta').put({ id: 5, game: 'ark' }); t.oncomplete = () => { r.result.close(); res(); }; t.onerror = () => rej(t.error); }; });
    const text = (await loadModule(a).create()).text;
    const b = freshEnv(); await putArt(b.indexedDB, 'gta:0', new Blob([PNG], { type: 'image/png' }));
    await loadModule(b).restore(text);
    const doc = JSON.parse((await loadModule(b).create()).text);
    const db = doc.payload.indexedDB[0];
    assert.equal(db.version, 2);
    assert.deepEqual(db.stores.map((s) => s.name), ['images', 'meta']);
    assert.equal(db.stores[1].keyPath, 'id'); assert.equal(db.stores[1].indexes[0].name, 'byGame');
    assert.equal(db.stores[1].records.length, 1);
    assert.equal(db.stores[0].records.length, 1, 'phone image kept');
  });

  await test('backup on a fresh install with no artwork creates no database', async () => {
    const env = freshEnv(); env.indexedDB.databases = undefined; // force the fallback path
    const B = loadModule(env);
    const r = await B.create();
    assert.equal(r.counts.databases, 0);
    env.indexedDB.databases = REAL ? undefined : makeMiniIDB().databases;
    if (!REAL) assert.equal(env.indexedDB._dbs.size, 0, 'probing did not create squirrel-genesis-artwork');
    // And the app can still create it normally afterwards with its "images" store.
    const db = await openArtDb(env.indexedDB); assert.ok(db.objectStoreNames.contains('images')); db.close();
  });

  // ---------- wiring into the app ----------
  await test('index.html loads the backup scripts after the app and has the buttons and file input', async () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/index.html'), 'utf8');
    const main = html.indexOf("const K='genesis.rebuild.20261123.'");
    const tag = html.indexOf('<script src="genesis-full-backup.js"></script><script src="genesis-full-backup-ui.js"></script>');
    assert.ok(main > 0 && tag > main, 'scripts load after the main app script');
    for (const x of ['data-action="fullBackup"', 'data-action="fullRestore"', 'data-action="fullRestoreSafety"', 'id="fullBackupStatus"', 'id="fullRestoreInput"', "window.genesisSaveTextFile('Genesis-backup.json'"]) assert.ok(html.includes(x), x);
    new Function(html.match(/<script>([\s\S]*?)<\/script>/)[1]); // main inline script still parses
    new Function(fs.readFileSync(path.join(__dirname, '..', 'app/src/main/assets/genesis-full-backup-ui.js'), 'utf8'));
  });

  await test('MainActivity exposes the save bridge and keeps app identity unchanged', async () => {
    const java = fs.readFileSync(path.join(__dirname, '..', 'app/src/main/java/com/squirrelstudios/genesis/MainActivity.java'), 'utf8');
    for (const x of ['addJavascriptInterface(new NativeBridge(), "GenesisNative")', '@JavascriptInterface public boolean saveTextFile', 'ACTION_CREATE_DOCUMENT', 'window.genesisNativeSaved']) assert.ok(java.includes(x), x);
    const gradle = fs.readFileSync(path.join(__dirname, '..', 'app/build.gradle.kts'), 'utf8');
    assert.ok(gradle.includes('applicationId = "com.squirrelstudios.genesis"'));
    const vc = Number((gradle.match(/versionCode = (\d+)/) || [])[1]);
    assert.ok(vc > 20, 'versionCode above the released v0.9.4 (20) so it installs as an update');
  });

  for (const [s, n] of results) console.log(s + '  ' + n);
  const failed = results.filter((r) => r[0] === 'FAIL').length;
  console.log(`\n${results.length - failed}/${results.length} passed${REAL ? ' (fake-indexeddb spec implementation)' : ' (built-in mini IndexedDB)'}`);
  process.exit(failed ? 1 : 0);
})();
