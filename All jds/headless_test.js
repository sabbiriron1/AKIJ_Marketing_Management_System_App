const fs = require('fs');
const path = require('path');
const DIR = "C:\\Abir\\Akij Resources\\Strategic planning Department\\Documents\\15122026 Marketing Activity Tracker in Calender\\All Marketing";

function makeEl(tag){ return { tagName:tag, innerHTML:'', textContent:'', className:'', style:{}, children:[], value:'', dataset:{}, setAttribute(){}, classList:{add(){},remove(){},contains(){return false;},toggle(){}}, appendChild(c){this.children.push(c); return c;}, addEventListener(){}, querySelector(){return null;}, querySelectorAll(){return [];}, closest(){return null;}, getAttribute(){return null;}, matches(){return false;}, focus(){}, setSelectionRange(){}, insertBefore(){}, remove(){}, replaceChildren(){}, click(){} }; }
const elements = {};
global.document = {
  documentElement:{ dataset:{}, setAttribute(){} },
  body:{ classList:{add(){},remove(){}}, appendChild(){} },
  readyState:'complete',
  getElementById(id){ if(!elements[id]) elements[id]=makeEl(id); return elements[id]; },
  createElement(t){ return makeEl(t); },
  addEventListener(){},
  querySelector(){ return makeEl('div'); },
  querySelectorAll(){ return []; }
};
global.localStorage = { _d:{}, getItem(k){return this._d[k]||null;}, setItem(k,v){this._d[k]=v;} };
global.location = { hash:'' };
global.history = { replaceState(){} };
global.confirm = ()=>true; global.alert = ()=>{};
global.setTimeout = ()=>{};
global.window = global;
global.addEventListener = ()=>{};
global.scrollTo = ()=>{};
global.scrollY = 0;
global.innerWidth = 1200;
global.Blob = function(){ return { size: 0 }; };
global.URL = { createObjectURL(){return '';}, revokeObjectURL(){} };
global.FileReader = function(){};

const VIEWS = ['dashboard','framework','processes','gateway','campaigns','coverage','crisis','registry','tracker','stakeholders','objectives','governance','controls','evidence','performance','calendar','reference','settings','tasks'];
const files = fs.readdirSync(DIR).filter(f=>f.endsWith('.html'));

let totalErrors = 0;
for (const view of VIEWS) {
  let errs = 0;
  for (const fn of files) {
    try {
      const html = fs.readFileSync(path.join(DIR, fn),'utf8');
      const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];
      Object.keys(elements).forEach(k=>delete elements[k]);
      global.localStorage._d = {};
      global.location.hash = '#/' + view;
      (new Function('document','localStorage','location','history','confirm','alert','setTimeout','window','Blob','URL','FileReader', js))(
        document, localStorage, location, history, confirm, alert, setTimeout, window, Blob, URL, FileReader);
    } catch(e){ errs++; if (errs===1) console.log(`  ${view}: first error in ${fn} :: ${e.message}`); }
  }
  if (errs===0) console.log(`  ${view}: ${files.length} ok`);
  else console.log(`  ${view}: ${files.length-errs} ok, ${errs} ERRORS`);
  totalErrors += errs;
}
console.log(`\nTotal runtime errors across ${VIEWS.length} views x ${files.length} files: ${totalErrors}`);
