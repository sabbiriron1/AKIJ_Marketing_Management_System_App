/* node tools/test_manual.js — every chapter of the Admin Manual has all its parts, and the page and the printed book can be drawn. */
const fs = require('fs'), path = require('path'), vm = require('vm');
let bad = 0;
for (const file of ['manual.js', 'v2.0/manual.js']) {
  const c = { console, VIEWS: {}, esc: s => String(s), icon: () => '', sessionStorage: { getItem() {}, setItem() {} }, document: { createElement: () => ({}), head: { appendChild() {} }, addEventListener() {} } };
  c.window = c; vm.createContext(c);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), c);
  const ids = new Set();
  for (const ch of c.MANUAL.chapters) {
    const miss = ['id', 'g', 't', 'who', 'p', 'fig', 'steps', 'ex', 'admin', 'fix'].filter(k => !ch[k]);
    if (miss.length || ids.has(ch.id)) { bad++; console.log('FAIL', file, ch.id, 'missing:', miss.join(', ') || 'the id is used twice'); }
    ids.add(ch.id);
    try { c.MANUAL.cur = ch.id; const h = c.MANUAL.render(); if (/undefined|\*\*/.test(h)) { bad++; console.log('FAIL', file, ch.id, 'undefined or ** in the text'); } }
    catch (e) { bad++; console.log('FAIL', file, ch.id, e.message); }
  }
  console.log(file, c.MANUAL.chapters.length, 'chapters');
}
console.log(bad ? bad + ' FAILED' : 'ALL PASS'); process.exit(bad ? 1 : 0);
