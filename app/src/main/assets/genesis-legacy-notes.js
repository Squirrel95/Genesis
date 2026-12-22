/*
 * Genesis 0.8 game notes, recovered (read-only).
 *
 * Genesis 0.8.x stored per-game and per-map notes in localStorage key
 * "genesis.gameNotes.v1" as { "<GAME>::<Folder>": [ {id,title,body,source,createdAt,updatedAt} ] },
 * with ARK map notes under "ASA::map::<mapId>::<category>::<subfolder>".
 * The 0.9 rebuild never read that key, so those notes were still on the phone
 * but invisible. This module only READS that key. It never writes or deletes it.
 */
(function (root) {
  'use strict';
  var KEY = 'genesis.gameNotes.v1';
  // 0.8 game ids -> 0.9 game ids
  var GAME_MAP = { ASA: 'ark', '7D2D': '7d2d', GTA5: 'gta', RDR2: 'rdr2' };

  function readAll(storage) {
    var ls = storage || root.localStorage;
    try {
      var raw = ls && ls.getItem(KEY);
      if (!raw) return {};
      var v = JSON.parse(raw);
      return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch (_) { return {}; }
  }

  function clean(n, folderKey) {
    if (!n || typeof n !== 'object') return null;
    var title = String(n.title || '').slice(0, 200);
    var body = String(n.body || n.text || '').slice(0, 10000);
    if (!title && !body) return null;
    return {
      id: String(n.id || ''), title: title, body: body,
      source: typeof n.source === 'string' ? n.source : '',
      updatedAt: String(n.updatedAt || n.createdAt || ''),
      folderKey: folderKey
    };
  }

  // Parses "ASA::map::ragnarok::creatures::bison" or "7D2D::Mods".
  function parseKey(k) {
    var parts = String(k).split('::');
    var game = GAME_MAP[parts[0]] || null;
    if (parts[1] === 'map' && parts[2]) {
      return { game: game, map: parts[2], folder: parts.slice(3).join(' › ') || 'Map', label: 'Map ' + parts[2] + (parts.length > 3 ? ' › ' + parts.slice(3).join(' › ') : '') };
    }
    return { game: game, map: null, folder: parts.slice(1).join(' › ') || 'General', label: parts.slice(1).join(' › ') || 'General' };
  }

  function list(storage) {
    var all = readAll(storage);
    var out = [];
    Object.keys(all).forEach(function (k) {
      var arr = Array.isArray(all[k]) ? all[k] : [];
      var info = parseKey(k);
      arr.forEach(function (n) {
        var c = clean(n, k);
        if (c) { c.game = info.game; c.map = info.map; c.folder = info.folder; c.label = info.label; c.legacyGame = String(k).split('::')[0]; out.push(c); }
      });
    });
    return out;
  }

  function forGame(gameId, storage) { return list(storage).filter(function (n) { return n.game === gameId; }); }
  function forMap(mapId, storage) {
    return list(storage).filter(function (n) {
      return n.game === 'ark' && (n.map === mapId || (!n.map && mapId === 'ragnarok' && /^Ragnarok/i.test(n.folder)));
    });
  }
  function count(storage) { return list(storage).length; }

  root.GenesisLegacyNotes = { KEY: KEY, list: list, forGame: forGame, forMap: forMap, count: count, parseKey: parseKey };
  if (typeof module === 'object' && module.exports) module.exports = root.GenesisLegacyNotes;
})(typeof window !== 'undefined' ? window : globalThis);

/* Screen part: shows a game's recovered 0.8 notes on its game card. COPY only puts the text
 * into the note box below; nothing is saved until you press SAVE NOTES OFFLINE. */
(function (root) {
  'use strict';
  if (typeof document === 'undefined') return;
  var shown = {};
  function esc(v) { return typeof escapeHtml === 'function' ? escapeHtml(v) : String(v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  root.renderLegacyGameNotes = function (gameId) {
    var notes = root.GenesisLegacyNotes.forGame(gameId);
    shown[gameId] = notes;
    if (!notes.length) return '';
    return '<section class="pane"><h2>EARLIER NOTES FROM GENESIS 0.8 • ' + notes.length + '</h2><p class="fine">Recovered from the older version and kept exactly as they were. COPY puts a note into the box above so you can save it here.</p>' +
      notes.map(function (n, i) {
        return '<div class="pane" style="margin:9px 0"><span class="tag">' + esc(n.label) + '</span><h3 style="margin:8px 0 6px">' + esc(n.title) + '</h3><p style="margin:0;white-space:pre-wrap">' + esc(n.body) + '</p><small class="fine">' + esc(n.updatedAt.slice(0, 10)) + '</small> <button class="metal" data-legacy-copy="' + i + '" data-game="' + esc(gameId) + '">COPY INTO NOTE</button></div>';
      }).join('') + '</section>';
  };
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button[data-legacy-copy]');
    if (!b) return;
    e.preventDefault();
    var n = (shown[b.dataset.game] || [])[Number(b.dataset.legacyCopy)];
    var box = document.getElementById('gameNote');
    if (!n || !box) return;
    box.value = (box.value ? box.value.replace(/\s+$/, '') + '\n\n' : '') + (n.title ? n.title + '\n' : '') + n.body;
    box.focus();
    if (typeof toast === 'function') toast('Copied into the note. Press SAVE NOTES OFFLINE to keep it');
  });
})(typeof window !== 'undefined' ? window : globalThis);
