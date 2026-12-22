/*
 * Genesis ARK library (v0.9.6).
 * Brings the audited 0.8.7 ARK content into the approved rebuild screen:
 *   - 96 source-backed Ragnarok references in 4 packs (ragnarok-data.js, ragnarok-update-*.js)
 *   - 7 offline guides you read inside the app (ark-offline-guides.js)
 *   - 10 ASA map workspaces, each with its own notes
 *   - recovered Genesis 0.8 map notes (read-only, see genesis-legacy-notes.js)
 *   - the existing starter facts and your own ARK notes, unchanged
 * Uses the page's own helpers (get, put, state, render, toast, escapeHtml, attr, uid, heading)
 * and its existing styles. Loaded after the main script.
 */
(function () {
  'use strict';
  var MAPS = [
    { id: 'ragnarok', name: 'Ragnarok', group: 'Free map', desc: 'Dungeons, Griffins, Bison, Wyverns and Nunatak' },
    { id: 'the-island', name: 'The Island', group: 'Story map', desc: 'Original island, caves and obelisks' },
    { id: 'scorched-earth', name: 'Scorched Earth', group: 'Story map', desc: 'Deserts, Wyverns and extreme weather' },
    { id: 'the-center', name: 'The Center', group: 'Free map', desc: 'Island clusters, floating landmass and ocean' },
    { id: 'aberration', name: 'Aberration', group: 'Story map', desc: 'Underground biomes and hazardous regions' },
    { id: 'extinction', name: 'Extinction', group: 'Story map', desc: 'Wasteland, Titans and special events' },
    { id: 'astraeos', name: 'Astraeos', group: 'Partner map', desc: 'Greek-mythology-themed world' },
    { id: 'valguero', name: 'Valguero', group: 'Free map', desc: 'Highlands, Deinonychus and varied biomes' },
    { id: 'lost-colony', name: 'Lost Colony', group: 'Story expansion', desc: 'Arat Prime and new story content' },
    { id: 'genesis-1', name: 'Genesis: Part 1', group: 'Story map', desc: 'Biome simulations, missions and unique rewards' }
  ];
  var PACKS = [
    { id: 'core', title: 'Overview & catalogue' },
    { id: 'explore', title: 'Exploration & caves' },
    { id: 'taming', title: 'Taming & breeding' },
    { id: 'progress', title: 'Bosses, Tek & resources' }
  ];
  var PAGE = 50;
  var lib = { tab: 'maps', map: null, pack: 'all', q: '', cat: 'all', limit: PAGE, guide: null };

  function esc(v) { return escapeHtml(v == null ? '' : v); }
  function updates() { return window.GENESIS_RAG_UPDATES || {}; }
  function packFacts(id) {
    if (id === 'core') return (window.GENESIS_RAGNAROK_FACTS || []).map(function (f) { return Object.assign({ pack: 'core' }, f); });
    return (updates()[id] || []).map(function (f) { return Object.assign({ pack: id }, f); });
  }
  function allFacts() { return PACKS.reduce(function (a, p) { return a.concat(packFacts(p.id)); }, []); }
  function guides() { return window.GENESIS_RAG_GUIDES || []; }
  function mapFacts(mapId) { return mapId === 'ragnarok' ? allFacts() : []; }
  function safeUrl(u) { try { var x = new URL(u); return x.protocol === 'https:' ? x.href : ''; } catch (_) { return ''; } }

  function mapNotesAll() { var v = get('arkMapNotes', {}); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  function mapNotes(id) { var a = mapNotesAll()[id]; return Array.isArray(a) ? a : []; }
  function legacyForMap(id) { return window.GenesisLegacyNotes ? window.GenesisLegacyNotes.forMap(id) : []; }

  function filterFacts(list) {
    var q = lib.q.trim().toLowerCase();
    return list.filter(function (f) {
      return (lib.pack === 'all' || f.pack === lib.pack) &&
        (lib.cat === 'all' || f.category === lib.cat) &&
        (!q || (f.title + ' ' + f.detail + ' ' + f.category + ' ' + (f.source || '')).toLowerCase().indexOf(q) >= 0);
    });
  }

  function factCard(f) {
    var url = safeUrl(f.url);
    var status = f.evidence === 'publisher' ? 'PUBLISHER DOCUMENTATION' : 'COMMUNITY DOCUMENTATION • CHECK IN ASA';
    return '<div class="pane" style="margin:9px 0"><span class="tag">' + esc(f.category) + '</span> <span class="fine">' + status + '</span>' +
      '<h3 style="margin:8px 0">' + esc(f.title) + '</h3><p style="margin:0">' + esc(f.detail) + '</p>' +
      '<details class="fine" style="margin-top:6px"><summary>Source (optional)</summary>' + esc(f.source || '') +
      (f.checked ? ' • checked ' + esc(f.checked) : '') + (url ? ' • <a href="' + attr(url) + '">' + esc(url.replace(/^https:\/\//, '').slice(0, 60)) + '</a>' : '') +
      (f.edition ? '<br>' + esc(f.edition) : '') + '</details></div>';
  }

  function guideCard(g, open) {
    var h = '<div class="pane" style="margin:9px 0"><details' + (open ? ' open' : '') + '><summary><span class="tag">' + esc(g.group) + ' • OFFLINE GUIDE</span> <b>' + esc(g.title) + '</b><br><small class="fine">' + esc(g.summary) + '</small></summary>';
    (g.sections || []).forEach(function (s) {
      h += '<h3 style="margin:12px 0 4px">' + esc(s.heading) + '</h3><ul style="margin:0;padding-left:18px">';
      (s.items || []).forEach(function (i) { h += '<li>' + esc(i) + '</li>'; });
      h += '</ul>';
    });
    var src = (g.source || []).map(function (s) { var u = safeUrl(s[1]); return u ? '<li><a href="' + attr(u) + '">' + esc(s[0]) + '</a></li>' : '<li>' + esc(s[0]) + '</li>'; }).join('');
    h += '<details class="fine" style="margin-top:8px"><summary>Sources (optional)</summary><ul>' + src + '</ul></details></details></div>';
    return h;
  }

  function tabs() {
    var t = [['maps', 'MAPS'], ['reference', 'REFERENCE'], ['guides', 'GUIDES'], ['notes', 'MY ARK NOTES']];
    return '<div class="btn-row">' + t.map(function (x) {
      return '<button class="metal ' + (lib.tab === x[0] && !lib.map ? 'active' : '') + '" data-ark="tab" data-v="' + x[0] + '">' + x[1] + '</button>';
    }).join('') + '</div>';
  }

  function factBrowser(list, label) {
    var cats = ['all'].concat(Array.from(new Set(list.map(function (f) { return f.category; }))));
    var shown = filterFacts(list);
    var h = '<div class="btn-row">' + [['all', 'ALL PACKS']].concat(PACKS.map(function (p) { return [p.id, p.title.toUpperCase()]; })).map(function (p) {
      var n = p[0] === 'all' ? list.length : list.filter(function (f) { return f.pack === p[0]; }).length;
      return '<button class="metal ' + (lib.pack === p[0] ? 'active' : '') + '" data-ark="pack" data-v="' + p[0] + '">' + esc(p[1]) + ' • ' + n + '</button>';
    }).join('') + '</div>';
    h += '<div class="fields"><input id="arkLibSearch" class="search" placeholder="Search ' + esc(label) + '..." value="' + attr(lib.q) + '">' +
      '<select id="arkLibCategory">' + cats.map(function (c) { return '<option value="' + attr(c) + '"' + (lib.cat === c ? ' selected' : '') + '>' + esc(c === 'all' ? 'ALL CATEGORIES' : c) + '</option>'; }).join('') + '</select></div>';
    h += '<div class="strip-status" style="margin:10px 0"><span>' + shown.length + ' OF ' + list.length + ' MATCHING</span><span>ASA REFERENCE (NOT ASE)</span><span>SOURCES OPTIONAL</span></div>';
    h += shown.slice(0, lib.limit).map(factCard).join('') || '<div class="empty">No matching references.</div>';
    if (shown.length > lib.limit) h += '<div class="page-actions"><button class="metal" data-ark="more">SHOW MORE • ' + (shown.length - lib.limit) + ' LEFT</button></div>';
    return h;
  }

  function notesSection(mapId) {
    var notes = mapNotes(mapId);
    var legacy = legacyForMap(mapId);
    var h = '<section class="pane"><h2>MY ' + esc(mapName(mapId).toUpperCase()) + ' NOTES</h2><div class="fields"><input id="arkMapNoteTitle" placeholder="Note title" maxlength="140"><textarea id="arkMapNoteBody" placeholder="What you found on this map..." maxlength="6000"></textarea><button class="metal gold" data-ark="addMapNote" data-v="' + attr(mapId) + '">SAVE MAP NOTE</button></div>';
    h += notes.map(function (n) {
      return '<div class="pane" style="margin:9px 0"><h3 style="margin:0 0 6px">' + esc(n.title) + '</h3><p style="margin:0;white-space:pre-wrap">' + esc(n.body) + '</p><small class="fine">' + esc((n.createdAt || '').slice(0, 10)) + '</small> <button class="metal" data-ark="delMapNote" data-v="' + attr(mapId) + '" data-id="' + attr(n.id) + '">DELETE</button></div>';
    }).join('') || '<div class="empty">No notes for this map yet.</div>';
    if (legacy.length) {
      h += '<h2 style="margin-top:14px">EARLIER NOTES FROM GENESIS 0.8 • ' + legacy.length + '</h2><p class="fine">Recovered from the older version and kept exactly as they were. Copy one to edit it here.</p>';
      h += legacy.map(function (n, i) {
        return '<div class="pane" style="margin:9px 0"><span class="tag">' + esc(n.label) + '</span><h3 style="margin:8px 0 6px">' + esc(n.title) + '</h3><p style="margin:0;white-space:pre-wrap">' + esc(n.body) + '</p><small class="fine">' + esc(n.updatedAt.slice(0, 10)) + '</small> <button class="metal" data-ark="copyLegacy" data-v="' + attr(mapId) + '" data-i="' + i + '">COPY TO MY NOTES</button></div>';
      }).join('');
    }
    return h + '</section>';
  }

  function mapName(id) { var m = MAPS.find(function (x) { return x.id === id; }); return m ? m.name : id; }

  function renderMaps() {
    return '<section class="pane"><h2>ASA MAP WORKSPACES</h2><div class="home-grid">' + MAPS.map(function (m) {
      var refs = mapFacts(m.id).length, notes = mapNotes(m.id).length + legacyForMap(m.id).length;
      return '<button class="metal home-tile" data-ark="map" data-v="' + m.id + '"><span class="nav-icon">▲</span><strong>' + esc(m.name.toUpperCase()) + '</strong><small>' + esc(m.group) + ' • ' + (refs ? refs + ' references' : 'no sourced records yet') + (notes ? ' • ' + notes + ' notes' : '') + '</small></button>';
    }).join('') + '</div></section>';
  }

  function renderMap(id) {
    var m = MAPS.find(function (x) { return x.id === id; }) || MAPS[0];
    var facts = mapFacts(m.id);
    var h = '<div class="page-actions"><button class="metal" data-ark="back">‹ ALL MAPS</button></div><section class="pane"><span class="eyebrow">' + esc(m.group.toUpperCase()) + '</span><h2 style="margin-top:4px">' + esc(m.name.toUpperCase()) + '</h2><p>' + esc(m.desc) + '</p>';
    if (m.id === 'ragnarok') {
      h += '<h2>READ HERE • OFFLINE GUIDES</h2>' + guides().map(function (g, i) { return guideCard(g, i === 0); }).join('');
      h += '<h2 style="margin-top:14px">RAGNAROK REFERENCE</h2>' + factBrowser(facts, 'Ragnarok references');
    } else {
      h += '<div class="notice">This map has no sourced records yet. Genesis does not invent facts; your own notes below are kept separate.</div>';
    }
    return h + '</section>' + notesSection(m.id);
  }

  function renderReference() { return '<section class="pane"><h2>RAGNAROK REFERENCE LIBRARY</h2>' + factBrowser(allFacts(), 'all references') + '</section>'; }
  function renderGuides() { return '<section class="pane"><h2>OFFLINE GUIDES • ' + guides().length + '</h2><p class="fine">Read everything inside Genesis. Websites are only optional source checks.</p>' + guides().map(function (g, i) { return guideCard(g, i === 0); }).join('') + '</section>'; }

  function renderNotes() {
    var list = ARK_CORE.concat(get('arkEntries', []));
    return '<section class="pane"><h2>STARTER FACTS & YOUR ARK NOTES</h2>' + list.map(function (x) {
      return '<div class="pane" style="margin:9px 0"><span class="tag">' + esc(x.category) + '</span><h3 style="margin:8px 0">' + esc(x.title) + '</h3><p style="margin:0">' + esc(x.info) + '</p><small class="fine">Source / scope: ' + esc(x.source || 'Personal note') + '</small></div>';
    }).join('') + '</section><section class="pane"><h2>ADD AN ARK NOTE</h2><div class="fields"><input id="arkTitle" placeholder="Entry title" maxlength="110"><input id="arkTag" placeholder="Category (e.g. Lost Colony)" maxlength="40"><textarea id="arkContent" placeholder="Write an accurate note..." maxlength="5000"></textarea><button class="metal" data-action="addArk">SAVE OFFLINE ENTRY</button></div></section>';
  }

  function renderLibrary() {
    var total = allFacts().length;
    var h = heading('ARK: SURVIVAL ASCENDED • OFFLINE', 'ASA KNOWLEDGE LIBRARY', '▲') +
      '<div class="page-actions"><button class="metal gold" data-go="dinos">OPEN PERSONAL DINO TRACKER</button></div>' +
      '<div class="pane"><div class="strip-status"><span>' + total + ' RAGNAROK REFERENCES</span><span>' + guides().length + ' OFFLINE GUIDES</span><span>' + MAPS.length + ' MAPS</span><span>ASA (NOT ASE)</span></div></div>' + tabs();
    if (lib.map) return h + renderMap(lib.map);
    if (lib.tab === 'reference') return h + renderReference();
    if (lib.tab === 'guides') return h + renderGuides();
    if (lib.tab === 'notes') return h + renderNotes();
    return h + renderMaps();
  }

  function rerender(keepFocus) {
    var y = window.scrollY;
    render();
    if (keepFocus) {
      var el = document.getElementById(keepFocus);
      if (el) { el.focus(); var v = el.value; if (el.setSelectionRange) el.setSelectionRange(v.length, v.length); }
      window.scrollTo(0, y);
    }
  }

  function handle(btn) {
    var a = btn.dataset.ark, v = btn.dataset.v;
    switch (a) {
      case 'tab': lib.tab = v; lib.map = null; lib.limit = PAGE; lib.q = ''; lib.cat = 'all'; lib.pack = 'all'; break;
      case 'map': lib.map = v; lib.limit = PAGE; lib.q = ''; lib.cat = 'all'; lib.pack = 'all'; break;
      case 'back': lib.map = null; break;
      case 'pack': lib.pack = v; lib.cat = 'all'; lib.limit = PAGE; break;
      case 'more': lib.limit += PAGE; break;
      case 'addMapNote': {
        var t = (document.getElementById('arkMapNoteTitle') || {}).value || '', b = (document.getElementById('arkMapNoteBody') || {}).value || '';
        t = t.trim(); b = b.trim();
        if (!t || !b) { toast('Enter a title and note text'); return; }
        var all = mapNotesAll(); var arr = Array.isArray(all[v]) ? all[v] : [];
        arr.unshift({ id: uid(), title: t.slice(0, 140), body: b.slice(0, 6000), createdAt: new Date().toISOString() });
        all[v] = arr; if (put('arkMapNotes', all)) toast('Map note saved');
        break;
      }
      case 'delMapNote': {
        var all2 = mapNotesAll(); all2[v] = (all2[v] || []).filter(function (n) { return n.id !== btn.dataset.id; });
        put('arkMapNotes', all2); toast('Map note deleted'); break;
      }
      case 'copyLegacy': {
        var n = legacyForMap(v)[Number(btn.dataset.i)]; if (!n) return;
        var all3 = mapNotesAll(); var arr3 = Array.isArray(all3[v]) ? all3[v] : [];
        arr3.unshift({ id: uid(), title: n.title || 'Earlier note', body: n.body, createdAt: new Date().toISOString(), copiedFrom: n.folderKey });
        all3[v] = arr3; if (put('arkMapNotes', all3)) toast('Copied. The original stays as it was');
        break;
      }
      default: return;
    }
    rerender();
    if (a === 'map' || a === 'back' || a === 'tab') window.scrollTo(0, 0);
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('button[data-ark]');
    if (btn && state.page === 'ark') { e.preventDefault(); handle(btn); }
  });
  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'arkLibSearch' && state.page === 'ark') { lib.q = e.target.value; lib.limit = PAGE; rerender('arkLibSearch'); }
  });
  document.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'arkLibCategory' && state.page === 'ark') { lib.cat = e.target.value; lib.limit = PAGE; rerender(); }
  });

  // Android Back inside the library goes up one level before leaving the page.
  var prevBack = window.genesisBack;
  window.genesisBack = function () {
    if (state.page === 'ark' && !state.drawerOpen && lib.map) { lib.map = null; rerender(); return true; }
    return prevBack ? prevBack() : false;
  };

  window.GenesisArkLibrary = { render: renderLibrary, state: lib, maps: MAPS, allFacts: allFacts, mapFacts: mapFacts, mapNotes: mapNotes, handle: handle };
})();
