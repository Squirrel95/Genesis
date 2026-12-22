// v0.9.6: automatic safety snapshots, per-module game notes, recovered 0.8 game notes.
// Run: node tests/check-auto-backup-and-notes.js   (GENESIS_REAL_IDB=1 uses fake-indexeddb if installed)
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { MemoryStorage, makeMiniIDB } = require('./lib/mini-idb');
const assets = path.resolve(__dirname, '../app/src/main/assets');
const REAL = process.env.GENESIS_REAL_IDB === '1';

function load(env) {
  const g = { localStorage: env.localStorage, indexedDB: env.indexedDB, Blob, File, TextEncoder, btoa, atob, ArrayBuffer, DataView, Uint8Array, Map, Set, Date, RegExp, BigInt,
    Int8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array };
  g.window = g;
  for (const f of ['genesis-full-backup.js', 'genesis-auto-backup.js', 'genesis-legacy-notes.js']) {
    new Function('window', 'globalThis', 'module', 'document', fs.readFileSync(path.join(assets, f), 'utf8'))(g, g, undefined, undefined);
  }
  return g;
}
function env() {
  const indexedDB = REAL ? new (require('fake-indexeddb').IDBFactory)() : makeMiniIDB();
  return { localStorage: new MemoryStorage(), indexedDB };
}
const results = [];
async function test(name, fn) { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name + ' :: ' + (e && e.stack || e)]); } }

(async () => {
  await test('first run makes a snapshot; a second run the same week does not', async () => {
    const e = env(); e.localStorage.setItem('genesis.rebuild.20261123.notes', '["a"]');
    const g = load(e); const A = g.GenesisAutoBackup;
    const t0 = Date.parse('2026-12-22T10:00:00Z');
    assert.equal((await A.run(false, t0)).state, 'saved');
    assert.equal((await A.run(false, t0 + 3 * 86400000)).state, 'fresh');
    assert.equal((await A.list()).length, 1);
  });

  await test('keeps only the newest 2 snapshots, and each one is a valid full backup', async () => {
    const e = env(); e.localStorage.setItem('k', 'v1'); const g = load(e); const A = g.GenesisAutoBackup;
    const day = 86400000, t0 = Date.parse('2026-12-01T10:00:00Z');
    await A.run(false, t0); e.localStorage.setItem('k', 'v2'); await A.run(false, t0 + 8 * day); e.localStorage.setItem('k', 'v3'); await A.run(false, t0 + 16 * day);
    const rows = await A.list();
    assert.deepEqual(rows.map((r) => r.createdAt), [new Date(t0 + 16 * day).toISOString(), new Date(t0 + 8 * day).toISOString()]);
    const text = await A.getText(rows[0].createdAt);
    const check = g.GenesisFullBackup.verify(text);
    assert.ok(check.ok, check.problems.join(' '));
    assert.equal(check.doc.payload.localStorage.k, 'v3');
  });

  await test('snapshots are never copied into backups, and restore leaves them alone', async () => {
    const e = env(); e.localStorage.setItem('k', 'v'); const g = load(e);
    await g.GenesisAutoBackup.run(true);
    const doc = JSON.parse((await g.GenesisFullBackup.create()).text);
    assert.deepEqual(doc.payload.indexedDB.map((d) => d.name), [], 'auto snapshot database leaked into a backup');
    await g.GenesisFullBackup.restore(JSON.stringify(doc));
    assert.equal((await g.GenesisAutoBackup.list()).length, 1, 'restore touched the snapshots');
  });

  await test('home shows how long ago a backup file was saved', async () => {
    const e = env(); const g = load(e); const A = g.GenesisAutoBackup;
    assert.equal(A.ageLabel(), 'NEVER');
    const now = Date.parse('2026-12-22T12:00:00Z');
    e.localStorage.setItem('genesis.backup.lastSavedFile', '2026-12-22T08:00:00.000Z'); assert.equal(A.ageLabel(now), 'TODAY');
    e.localStorage.setItem('genesis.backup.lastSavedFile', '2026-12-21T08:00:00.000Z'); assert.equal(A.ageLabel(now), '1 DAY AGO');
    e.localStorage.setItem('genesis.backup.lastSavedFile', '2026-12-12T08:00:00.000Z'); assert.equal(A.ageLabel(now), '10 DAYS AGO');
  });

  await test('recovered 0.8 game notes map to the right 0.9 games and are read-only', async () => {
    const legacy = JSON.stringify({ 'ASA::Creatures & Taming': [{ id: '1', title: 'Rex tame', body: 'Use kibble', updatedAt: '2026-09-01' }],
      '7D2D::Mods': [{ id: '2', title: 'Mods', body: 'SS-Drones' }], 'GTA5::Vehicles': [{ id: '3', title: 'Tow truck', body: 'Titan' }],
      'RDR2::Wildlife': [{ id: '4', body: 'Legendary bear' }], 'ASA::map::valguero::caves::x': [{ id: '5', title: 'Cave', body: 'Ice' }], 'junk': 'not an array', 'ASA::Empty': [{}] });
    const e = env(); e.localStorage.setItem('genesis.gameNotes.v1', legacy); const g = load(e); const N = g.GenesisLegacyNotes;
    assert.equal(N.count(), 5, 'empty and malformed entries skipped, the rest kept');
    assert.deepEqual(N.forGame('ark').map((n) => n.title), ['Rex tame', 'Cave']);
    assert.equal(N.forGame('7d2d')[0].body, 'SS-Drones'); assert.equal(N.forGame('gta')[0].title, 'Tow truck'); assert.equal(N.forGame('rdr2')[0].body, 'Legendary bear');
    assert.equal(N.forMap('valguero')[0].title, 'Cave'); assert.equal(N.forMap('ragnarok').length, 0);
    assert.equal(e.localStorage.getItem('genesis.gameNotes.v1'), legacy, 'legacy key changed');
  });

  await test('index.html: per-module notes, GENERAL tab, legacy pane and backup age on Home are wired', async () => {
    const html = fs.readFileSync(path.join(assets, 'index.html'), 'utf8');
    new Function(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
    for (const x of ["function gameNoteKey(id){const g=GAMES.find(x=>x.id===id);return state.currentSection&&state.game===id&&g&&g.sections.includes(state.currentSection)?id+'::'+state.currentSection:id}",
      "notes[gameNoteKey(id)]=$('gameNote').value", "${escapeHtml(notes[gameNoteKey(g.id)]||'')}", 'data-section="">GENERAL</button>',
      "window.renderLegacyGameNotes?window.renderLegacyGameNotes(g.id):''", 'LAST BACKUP FILE <b>${window.genesisBackupAgeLabel()}</b>', '<div id="fullBackupAuto"></div>', '<script src="genesis-auto-backup.js"></script>'])
      assert.ok(html.includes(x), 'missing: ' + x.slice(0, 70));
    // The old single note per game is still what GENERAL shows, so nothing saved before is hidden.
    assert.ok(html.includes("?id+'::'+state.currentSection:id}"));
    const tracker = fs.readFileSync(path.join(assets, 'ark-personal-tracker.js'), 'utf8');
    assert.ok(tracker.includes("window.genesisSaveTextFile(name,'application/json',text)"), 'dino backup still cannot save a file');
  });

  for (const [s, n] of results) console.log(s + '  ' + n);
  const failed = results.filter((r) => r[0] === 'FAIL').length;
  console.log(`\n${results.length - failed}/${results.length} passed${REAL ? ' (fake-indexeddb)' : ' (built-in mini IndexedDB)'}`);
  process.exit(failed ? 1 : 0);
})();
