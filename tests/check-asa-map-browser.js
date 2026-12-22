// ARK map workspaces in the v0.9.6 ARK library (retargeted from the 0.8.7 map browser test:
// same guarantees, new screen). Run: node tests/check-asa-map-browser.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadPage, ARK_FILES, assets } = require('./lib/page-harness');

const html = fs.readFileSync(path.join(assets, 'index.html'), 'utf8');
const loaded = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((x) => x[1]);
for (const f of ARK_FILES) assert(loaded.includes(f), 'index.html does not load ' + f);
assert(html.includes('function renderArk(){if(window.GenesisArkLibrary)return window.GenesisArkLibrary.render();'), 'ARK page not using the library');

// A phone that used Genesis 0.8: legacy map notes in genesis.gameNotes.v1 must show and stay untouched.
const legacy = JSON.stringify({
  'ASA::Ragnarok': [{ id: 'legacy', title: 'Old Ragnarok note', body: 'Must persist', updatedAt: '2026-10-01' }],
  'ASA::map::ragnarok::creatures::bison': [{ id: 'b', title: 'Bison spot', body: 'River', updatedAt: '2026-10-02' }],
  'ASA::map::the-island::caves::tek-cave': [{ id: 'i', title: 'Island cave', body: 'Bring scuba', updatedAt: '2026-10-03' }],
  '7D2D::Mods': [{ id: 'm', title: 'Mod list', body: 'SS-Drones', updatedAt: '2026-10-04' }]
});
const p = loadPage(ARK_FILES, { storage: { 'genesis.gameNotes.v1': legacy } });
const L = 'window.GenesisArkLibrary';
assert.equal(p.run(L + '.maps.length'), 10, 'Ten map workspaces required');
assert.equal(p.run(L + ".mapFacts('ragnarok').length"), 96, 'Original Ragnarok reference facts lost');
assert.equal(p.run(L + ".mapFacts('the-island').length"), 0, 'Ragnarok facts may not leak into another map');

let page = p.run(L + '.render()');
for (const m of ['RAGNAROK', 'THE ISLAND', 'ABERRATION', 'GENESIS: PART 1']) assert(page.includes(m), 'Map list missing ' + m);
assert(page.includes('96 references'), 'Ragnarok card should show its 96 references');
assert(page.includes('no sourced records yet'), 'Other maps must not pretend to have sources');

p.click({ ark: 'map', v: 'ragnarok' });
page = p.run(L + '.render()');
assert(page.includes('EARLIER NOTES FROM GENESIS 0.8 • 2'), 'Legacy Ragnarok notes not recovered');
assert(page.includes('Old Ragnarok note') && page.includes('Bison spot'));
assert(!page.includes('Island cave'), 'Another map\'s legacy note leaked into Ragnarok');

// Save a map note, then check scoping and that the legacy key never changes.
p.elements.arkMapNoteTitle = { value: 'Bison observation' };
p.elements.arkMapNoteBody = { value: 'Bison near river: needs confirmation' };
p.click({ ark: 'addMapNote', v: 'ragnarok' });
assert.equal(p.run(L + ".mapNotes('ragnarok').length"), 1, 'New map note not saved');
p.click({ ark: 'copyLegacy', v: 'ragnarok', i: '0' });
assert.equal(p.run(L + ".mapNotes('ragnarok').length"), 2, 'Legacy note not copied');
assert.equal(p.storage.getItem('genesis.gameNotes.v1'), legacy, 'Legacy 0.8 notes must never be changed');

p.click({ ark: 'back' });
p.click({ ark: 'map', v: 'the-island' });
page = p.run(L + '.render()');
assert(!page.includes('Bison observation'), 'Other map showed Ragnarok note');
assert(page.includes('Island cave'), 'Island legacy note missing');
assert(page.includes('no sourced records yet'));
p.elements.arkMapNoteTitle = { value: 'Island discovery' };
p.elements.arkMapNoteBody = { value: 'Unique to island' };
p.click({ ark: 'addMapNote', v: 'the-island' });
assert.equal(p.run(L + ".mapNotes('the-island').length"), 1);
assert.equal(p.run(L + ".mapNotes('ragnarok').length"), 2, 'Ragnarok notes overwritten');
p.click({ ark: 'delMapNote', v: 'the-island', id: p.run(L + ".mapNotes('the-island')[0].id") });
assert.equal(p.run(L + ".mapNotes('the-island').length"), 0, 'Delete failed');

// Android Back goes up one level inside the library.
assert.equal(p.run('window.genesisBack()'), true);
assert.equal(p.run(L + '.state.map'), null, 'Back did not return to the map list');
console.log('PASS: 10 map workspaces, 96 Ragnarok facts scoped to Ragnarok, map notes, recovered 0.8 notes untouched, Back');
