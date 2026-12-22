/*
 * Genesis automatic safety snapshots (v0.9.6).
 * About once a week, a few seconds after Genesis opens, a full backup is stored on the
 * phone (IndexedDB "genesis-auto-snapshots"; the newest 2 are kept). It is a safety net,
 * not a replacement for saving a FULL BACKUP file off the phone, so Home also shows how
 * long ago a backup file was last saved.
 * Snapshots are never included inside other backups and a restore never overwrites them.
 */
(function (root) {
  'use strict';
  var B = root.GenesisFullBackup;
  var DB = (B && B.AUTO_DB) || 'genesis-auto-snapshots';
  var STORE = 'snapshots';
  var INTERVAL_MS = 7 * 24 * 3600 * 1000;
  var KEEP = 2;
  var LAST_FILE_KEY = 'genesis.backup.lastSavedFile';
  var lastRun = { state: 'not run' };

  function idb() { return root.indexedDB; }
  function openDb() {
    return new Promise(function (resolve, reject) {
      var r = idb().open(DB, 1);
      r.onupgradeneeded = function () { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE); };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
    });
  }
  function done(tx) {
    return new Promise(function (resolve, reject) {
      tx.oncomplete = function () { resolve(); };
      tx.onerror = function () { reject(tx.error); };
      tx.onabort = function () { reject(tx.error || new Error('aborted')); };
    });
  }
  async function readAll() {
    var db = await openDb();
    try {
      var tx = db.transaction(STORE, 'readonly');
      var rows = await new Promise(function (resolve, reject) {
        var acc = [], c = tx.objectStore(STORE).openCursor();
        c.onsuccess = function () { var cur = c.result; if (!cur) return resolve(acc); acc.push([cur.primaryKey, cur.value]); cur.continue(); };
        c.onerror = function () { reject(c.error); };
      });
      await done(tx);
      return rows.sort(function (a, b) { return a[0] < b[0] ? 1 : -1; }); // newest first
    } finally { db.close(); }
  }

  async function list() {
    return (await readAll()).map(function (r) { return { createdAt: r[0], counts: r[1] && r[1].counts, sha256: r[1] && r[1].sha256 }; });
  }
  async function getText(createdAt) {
    var row = (await readAll()).find(function (r) { return r[0] === createdAt; });
    return row ? row[1].text : null;
  }

  // Makes a snapshot if the newest one is older than a week (or always when force is true).
  async function run(force, now) {
    if (!idb() || !B) { lastRun = { state: 'unavailable' }; return lastRun; }
    now = now || Date.now();
    var rows = await readAll();
    var newest = rows[0] && Date.parse(rows[0][0]);
    if (!force && newest && now - newest < INTERVAL_MS) { lastRun = { state: 'fresh', newest: rows[0][0] }; return lastRun; }
    var snap = await B.create({ appVersion: appVersion() });
    var key = new Date(now).toISOString();
    var db = await openDb();
    try {
      var tx = db.transaction(STORE, 'readwrite');
      var st = tx.objectStore(STORE);
      st.put({ text: snap.text, counts: snap.counts, sha256: snap.sha256 }, key);
      // Keep the newest KEEP snapshots, counting the one just added.
      var keys = [key].concat(rows.map(function (r) { return r[0]; })).sort().reverse();
      keys.slice(KEEP).forEach(function (k) { st.delete(k); });
      await done(tx);
    } finally { db.close(); }
    lastRun = { state: 'saved', newest: key, counts: snap.counts };
    return lastRun;
  }

  function appVersion() { try { return root.GenesisNative && GenesisNative.appVersion ? String(GenesisNative.appVersion()) : null; } catch (_) { return null; } }

  function lastSavedFile() { try { return root.localStorage.getItem(LAST_FILE_KEY); } catch (_) { return null; } }
  function ageLabel(now) {
    var t = Date.parse(lastSavedFile() || '');
    if (!t) return 'NEVER';
    var days = Math.floor(((now || Date.now()) - t) / 86400000);
    return days <= 0 ? 'TODAY' : days === 1 ? '1 DAY AGO' : days + ' DAYS AGO';
  }
  root.genesisBackupAgeLabel = ageLabel;

  // ---------- Settings screen ----------
  function escapeText(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  async function paint() {
    var el = document.getElementById('fullBackupAuto');
    if (!el) return;
    try {
      var rows = await list();
      var head = '<p class="fine">Automatic safety snapshots (kept on this phone, newest ' + KEEP + ', about weekly). Last FULL BACKUP file saved: ' + ageLabel() + '.</p>';
      el.innerHTML = head + (rows.map(function (r) {
        var sum = root.GenesisFullBackupUI ? root.GenesisFullBackupUI.summary(r.counts) : '';
        return '<div class="page-actions"><span class="fine">' + escapeText(r.createdAt.slice(0, 16).replace('T', ' ')) + ' • ' + escapeText(sum) + '</span>' +
          '<button class="metal" data-action="autoSave" data-v="' + escapeText(r.createdAt) + '">SAVE TO FILE</button>' +
          '<button class="metal" data-action="autoRestore" data-v="' + escapeText(r.createdAt) + '">RESTORE</button></div>';
      }).join('') || '<p class="fine">No snapshot yet. The first one is made shortly after Genesis opens.</p>');
    } catch (e) { el.innerHTML = '<p class="fine">Automatic snapshots are unavailable on this phone.</p>'; }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('click', async function (e) {
      var b = e.target.closest && e.target.closest('button[data-action="autoSave"],button[data-action="autoRestore"]');
      if (!b) return;
      var text = await getText(b.dataset.v);
      if (!text) { if (typeof toast === 'function') toast('That snapshot is gone'); return; }
      if (b.dataset.action === 'autoRestore') { if (root.GenesisFullBackupUI) root.GenesisFullBackupUI.offerRestore(text); return; }
      var name = 'Genesis-FULL-backup-' + b.dataset.v.slice(0, 16).replace(/[-:]/g, '').replace('T', '-') + '-auto.json';
      var r = await root.genesisSaveTextFile(name, 'application/json', text);
      if (r.ok) { try { root.localStorage.setItem(LAST_FILE_KEY, new Date().toISOString()); } catch (_) {} }
      if (typeof toast === 'function') toast(r.ok ? 'Snapshot saved to file' : 'Snapshot was not saved');
      paint();
    });
    new MutationObserver(function () {
      var el = document.getElementById('fullBackupAuto');
      if (el && !el.dataset.painted) { el.dataset.painted = '1'; paint(); }
    }).observe(document.getElementById('view') || document.body, { childList: true, subtree: true });

    // Show the backup age on Home right away, then make the weekly snapshot when the phone is idle.
    if (typeof state !== 'undefined' && state.page === 'home' && typeof render === 'function') render();
    setTimeout(function () { run(false).then(function () { paint(); }).catch(function (e) { lastRun = { state: 'error', message: String(e && e.message || e) }; }); }, 6000);
  }

  root.GenesisAutoBackup = { run: run, list: list, getText: getText, ageLabel: ageLabel, lastRun: function () { return lastRun; }, INTERVAL_MS: INTERVAL_MS, KEEP: KEEP };
  if (typeof module === 'object' && module.exports) module.exports = root.GenesisAutoBackup;
})(typeof window !== 'undefined' ? window : globalThis);
