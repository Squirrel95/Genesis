/*
 * Genesis Full Backup: screen wiring for Settings > Local data and backup.
 * Uses the native GenesisNative bridge (Android save dialog) when present,
 * and a normal browser download otherwise.
 */
(function () {
  'use strict';
  var B = window.GenesisFullBackup;
  var pendingRestore = null;
  var busy = false;
  var saveCallbacks = {};
  var nextSaveId = 1;

  function status(text, html) {
    var el = document.getElementById('fullBackupStatus');
    if (!el) return;
    if (html) el.innerHTML = html; else el.textContent = text;
  }
  function note(text) { if (typeof window.toast === 'function') window.toast(text); }
  function appVersion() {
    try { return window.GenesisNative && GenesisNative.appVersion ? String(GenesisNative.appVersion()) : null; } catch (_) { return null; }
  }
  function mb(bytes) { return (bytes / 1048576).toFixed(bytes < 1048576 ? 2 : 1) + ' MB'; }
  function stamp() {
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }
  function summary(c) {
    if (!c) return '';
    return c.localStorageKeys + ' saved settings and records, ' + c.blobs + ' images (' + mb(c.blobBytes) + ')';
  }
  function escapeText(s) {
    return String(s).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; });
  }

  window.GenesisFullBackupUI = { offerRestore: function (text) { offerRestore(text); }, stamp: function () { return stamp(); }, summary: function (c) { return summary(c); } };

  // Called by MainActivity when the Android save dialog finishes.
  window.genesisNativeSaved = function (id, ok, message) {
    var cb = saveCallbacks[id];
    delete saveCallbacks[id];
    if (cb) cb(!!ok, message || '');
  };

  // Saves text to a file the user picks. Resolves true when written.
  window.genesisSaveTextFile = function (name, mime, text) {
    return new Promise(function (resolve) {
      if (window.GenesisNative && GenesisNative.saveTextFile) {
        var id = String(nextSaveId++);
        saveCallbacks[id] = function (ok, message) { resolve({ ok: ok, message: message, native: true }); };
        var started = false;
        try { started = GenesisNative.saveTextFile(id, name, mime, text); } catch (e) { started = false; }
        if (!started) { delete saveCallbacks[id]; resolve({ ok: false, message: 'The save dialog could not open', native: true }); }
        return;
      }
      try {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: mime }));
        a.download = name;
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
        resolve({ ok: true, message: '', native: false });
      } catch (e) { resolve({ ok: false, message: e.message, native: false }); }
    });
  };

  async function doBackup() {
    status('Collecting everything Genesis stores on this phone...');
    var result = await B.create({ appVersion: appVersion() });
    var check = B.verify(result.text);
    if (!check.ok) throw new Error('The backup failed its own check: ' + check.problems.join(' '));
    var name = 'Genesis-FULL-backup-' + stamp() + '.json';
    status('Backup ready: ' + summary(result.counts) + '. Choose where to save it.');
    var saved = await window.genesisSaveTextFile(name, 'application/json', result.text);
    if (saved.ok) {
      try { localStorage.setItem('genesis.backup.lastSavedFile', new Date().toISOString()); } catch (_) {}
      status('Saved ' + name + ': ' + summary(result.counts) + '. Checksum ' + result.sha256.slice(0, 12) + '. Keep a copy off this phone too.');
      note('Full backup saved');
    } else {
      status('Backup was not saved' + (saved.message ? ' (' + saved.message + ')' : '') + '. Nothing on the phone was changed.');
    }
  }

  async function pickRestoreFile(file) {
    pendingRestore = null;
    if (!file) return;
    status('Checking ' + file.name + '...');
    offerRestore(await file.text());
  }

  // Checks a backup and shows CONFIRM RESTORE. Used for files and for automatic snapshots.
  function offerRestore(text) {
    pendingRestore = null;
    var check = B.verify(text);
    if (!check.ok) { status('Not restored: ' + check.problems.join(' ')); return; }
    pendingRestore = text;
    status('', 'Backup from ' + escapeText(check.createdAt || 'unknown date') + ' passed its checksum: ' + escapeText(summary(check.counts)) +
      '. Restoring adds and overwrites; it never deletes anything, and a safety copy of your current data is kept first.' +
      '<div class="page-actions"><button class="metal gold" data-action="fullRestoreConfirm">CONFIRM RESTORE</button>' +
      '<button class="metal" data-action="fullRestoreCancel">CANCEL</button></div>');
  }

  async function doRestore(fromSafety) {
    status(fromSafety ? 'Putting back the safety copy...' : 'Saving a safety copy, then restoring...');
    var r = fromSafety ? await B.restoreSafetyCopy({ appVersion: appVersion() }) : await B.restore(pendingRestore, { appVersion: appVersion() });
    pendingRestore = null;
    status('Restored ' + r.localStorageKeys + ' settings and records and ' + r.records + ' database items. Reloading...');
    note('Backup restored');
    setTimeout(function () { location.reload(); }, 1200);
  }

  async function run(fn) {
    if (busy) { note('Backup is still working'); return; }
    busy = true;
    try { await fn(); }
    catch (e) { status('Stopped: ' + (e && e.message ? e.message : e)); note('Backup stopped'); }
    finally { busy = false; }
  }

  async function showSafetyInfo() {
    var el = document.getElementById('fullBackupSafety');
    if (!el || !B) return;
    var when = await B.hasSafetyCopy();
    el.hidden = !when;
    if (when) el.textContent = 'UNDO LAST RESTORE (' + when.slice(0, 16).replace('T', ' ') + ')';
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('button[data-action]');
    if (!btn || !B) return;
    switch (btn.dataset.action) {
      case 'fullBackup': run(doBackup); break;
      case 'fullRestore': { var input = document.getElementById('fullRestoreInput'); if (input) { input.value = ''; input.click(); } break; }
      case 'fullRestoreConfirm': if (pendingRestore) run(function () { return doRestore(false); }); break;
      case 'fullRestoreCancel': pendingRestore = null; status('Restore cancelled. Nothing was changed.'); break;
      case 'fullRestoreSafety': run(function () { return doRestore(true); }); break;
      default: return;
    }
  });
  document.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'fullRestoreInput') {
      var f = e.target.files && e.target.files[0];
      run(function () { return pickRestoreFile(f); });
    }
  });
  // The settings page is re-rendered on navigation; refresh the undo button when it appears.
  new MutationObserver(function () {
    var el = document.getElementById('fullBackupSafety');
    if (el && !el.dataset.checked) { el.dataset.checked = '1'; showSafetyInfo(); }
  }).observe(document.getElementById('view') || document.body, { childList: true, subtree: true });
})();
