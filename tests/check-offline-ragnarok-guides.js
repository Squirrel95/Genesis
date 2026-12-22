// Offline Ragnarok guides must be readable inside the app (retargeted to the v0.9.6 ARK library).
'use strict';
const assert = require('node:assert/strict');
const { loadPage, ARK_FILES } = require('./lib/page-harness');
const p = loadPage(ARK_FILES);
assert.equal(p.run('window.GENESIS_RAG_GUIDES.length'), 7, 'Seven offline guides required');
for (const id of ['bison', 'griffin', 'wyverns', 'nunatak', 'caves', 'resources', 'map']) {
  const g = p.run('genesisGuideById(' + JSON.stringify(id) + ')');
  assert(g, 'Guide missing: ' + id);
  assert(g.sections.length >= 3, 'Guide too shallow: ' + id);
  assert(g.sections.every((s) => s.items.length >= 2), 'Missing full guidance: ' + id);
}
p.click({ ark: 'tab', v: 'guides' });
let page = p.run('window.GenesisArkLibrary.render()');
assert(page.includes('OFFLINE GUIDES • 7'));
for (const t of ['Bison', 'Griffin', 'Nunatak']) assert(page.includes(t), 'Guide not shown: ' + t);
assert(page.includes('Superior Kibble'), 'Guide body (food) not rendered offline');
assert(page.indexOf('<summary>Sources (optional)</summary>') > 0, 'Sources must sit behind an optional section');
const firstLink = page.indexOf('<a href=');
assert(firstLink === -1 || page.lastIndexOf('<summary>Sources (optional)</summary>', firstLink) > 0, 'A link appears outside the optional sources');
p.click({ ark: 'map', v: 'ragnarok' });
assert(p.run('window.GenesisArkLibrary.render()').includes('READ HERE • OFFLINE GUIDES'), 'Ragnarok map missing guides');
p.click({ ark: 'back' });
p.click({ ark: 'map', v: 'the-island' });
assert(!p.run('window.GenesisArkLibrary.render()').includes('Superior Kibble'), 'Ragnarok guide leaked to another map');
assert.equal(p.run('ragAllFactsCount=window.GenesisArkLibrary.allFacts().length'), 96, 'Existing original facts removed');
console.log('PASS: seven offline Ragnarok guides readable in-app, sources optional, scoped to Ragnarok, 96 facts kept');
