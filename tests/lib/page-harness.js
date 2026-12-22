// Loads Genesis add-on scripts in a sandbox with the page helpers they rely on
// (get, put, state, render, toast, escapeHtml, attr, uid, heading, ARK_CORE), stubbed
// the same way index.html defines them. No browser needed, so it runs in CI.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assets = path.resolve(__dirname, '../../app/src/main/assets');

function makeStorage(init) {
  const m = new Map(Object.entries(init || {}));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(String(k), String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } };
}

function loadPage(files, opts = {}) {
  const storage = makeStorage(opts.storage);
  const listeners = {};
  const elements = {};
  const document = {
    addEventListener: (t, fn) => (listeners[t] = listeners[t] || []).push(fn),
    getElementById: (id) => elements[id] || null,
    body: {}
  };
  const toasts = [];
  const ctx = {
    console, URL, Date, JSON, Math, Object, Array, Set, Map, Number, String, Boolean, RegExp, Promise, setTimeout: () => 0,
    localStorage: storage, document, scrollY: 0, scrollTo() {}, MutationObserver: class { observe() {} },
    toasts, renders: 0
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  // Page helpers, matching index.html.
  vm.runInContext(`
    const K='genesis.rebuild.20261123.';
    function get(k,fallback){try{const x=JSON.parse(localStorage.getItem(K+k));return x===null?fallback:x}catch{return fallback}}
    function put(k,value){try{localStorage.setItem(K+k,JSON.stringify(value));return true}catch{return false}}
    function escapeHtml(v){return String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\\'':'&#39;'}[c]))}
    function attr(v){return escapeHtml(v)}
    let __n=0; function uid(){return 'id'+(++__n)}
    function heading(k,t){return '<h1>'+escapeHtml(t)+'</h1>'}
    function toast(t){toasts.push(t)}
    function render(){renders++}
    const ARK_CORE=[{title:'ASA and ASE are different games',category:'Basics',info:'x',source:'Reference guidance'}];
    var state={page:'ark',drawerOpen:false,game:'ark',currentSection:''};
    window.genesisBack=function(){return false};
  `, ctx);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(assets, f), 'utf8'), ctx, { filename: f });
  const run = (js) => vm.runInContext(js, ctx);
  const fire = (type, target) => (listeners[type] || []).forEach((fn) => fn({ target, preventDefault() {} }));
  const click = (dataset) => {
    const btn = { dataset, closest: (sel) => (sel.includes('data-ark') && dataset.ark ? btn : sel.includes('data-legacy-copy') && dataset.legacyCopy !== undefined ? btn : null) };
    fire('click', { closest: btn.closest });
  };
  return { ctx, run, storage, elements, click, fire, toasts };
}

const ARK_FILES = ['ragnarok-data.js', 'ragnarok-update-1-explore.js', 'ragnarok-update-2-taming.js', 'ragnarok-update-3-progression.js', 'ark-offline-guides.js', 'genesis-legacy-notes.js', 'ark-library.js'];
module.exports = { loadPage, ARK_FILES, assets };
