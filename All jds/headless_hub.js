const fs = require('fs');
const path = require('path');
const HUB = "C:\\Abir\\Akij Resources\\Strategic planning Department\\Documents\\15122026 Marketing Activity Tracker in Calender\\index.html";

function makeEl(tag){ return { tagName:tag, innerHTML:'', textContent:'', className:'', style:{}, children:[], value:'', dataset:{}, setAttribute(){}, classList:{add(){},remove(){},contains(){return false;},toggle(){}}, appendChild(c){this.children.push(c); return c;}, addEventListener(){}, querySelector(){return null;}, querySelectorAll(){return [];}, closest(){return null;}, getAttribute(){return null;}, matches(){return false;}, focus(){}, setSelectionRange(){}, insertBefore(){}, remove(){}, replaceChildren(){}, click(){} }; }
const elements = {};
global.document = {
  documentElement:{ dataset:{}, setAttribute(){} }, body:{ classList:{add(){},remove(){}}, appendChild(){} },
  readyState:'complete',
  getElementById(id){ if(!elements[id]) elements[id]=makeEl(id); return elements[id]; },
  createElement(t){ return makeEl(t); }, addEventListener(){},
  querySelector(){ return makeEl('div'); }, querySelectorAll(){ return []; }
};
global.localStorage = { _d:{}, getItem(k){return this._d[k]||null;}, setItem(k,v){this._d[k]=v;} };
global.location = { hash:'' };
global.history = { replaceState(){} };
global.confirm = ()=>true; global.alert = ()=>{};
global.setTimeout = ()=>{};
global.window = global; global.addEventListener = ()=>{}; global.scrollTo = ()=>{}; global.scrollY = 0; global.innerWidth = 1200;
global.Blob = function(){ return { size: 0 }; }; global.URL = { createObjectURL(){return '';}, revokeObjectURL(){} }; global.FileReader = function(){};

const html = fs.readFileSync(HUB,'utf8');
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
let js = blocks.join('\n;\n');
js = js.replace(/\r\n/g, '\n');
js = js.replace("} else {\n  init();\n}", "} else {\n  init();\n}\nwindow.__selectProfile = selectProfile;\nwindow.__EMPLOYEE_DATA = EMPLOYEE_DATA;\nwindow.__getState = function(){ return state; };window.__SEED = SEED;");

(new Function('document','localStorage','location','history','confirm','alert','setTimeout','window','Blob','URL','FileReader', js))(
  document, localStorage, location, history, confirm, alert, setTimeout, window, Blob, URL, FileReader);

const names = Object.keys(global.__EMPLOYEE_DATA);
console.log("Employees embedded:", names.length);

// 1. default state should be the first employee (alphabetically), not the function view
const first = names.slice().sort()[0];
const defSt = global.__getState();
console.log("Default user:", defSt.settings.userName, "(first employee:", first + ")");
console.log("Default is employee?", !!global.__EMPLOYEE_DATA[defSt.settings.userName], "| matches first?", defSt.settings.userName === first);

// 2. switch through every employee
let err = 0, badSwap = 0;
for (const n of names) {
  try {
    global.__selectProfile(n);
    const st = global.__getState();
    const expected = global.__EMPLOYEE_DATA[n].calendar.length;
    if (st.calendar.length !== expected) { badSwap++; console.log("  WRONG LENGTH for", n, st.calendar.length, "vs", expected); }
    if (st.settings.userName !== n) { badSwap++; console.log("  WRONG NAME for", n); }
  } catch(e){ err++; console.log("  ERROR switching", n, "::", e.message); }
}

// 3. old default name is no longer a valid profile — should be a no-op
try {
  global.__selectProfile('Strategic Planning and Analysis');
  const st = global.__getState();
  if (st.settings.userName === 'Strategic Planning and Analysis') { badSwap++; console.log("  OLD DEFAULT STILL SELECTABLE"); }
} catch(e){ err++; console.log("  ERROR old-default test ::", e.message); }

console.log(`\nProfile switching: ${names.length} employees, ${err} errors, ${badSwap} bad swaps`);

// 4. render every view (default + tasks + calendar)
const VIEWS = ['dashboard','framework','processes','gateway','campaigns','coverage','crisis','registry','tracker','stakeholders','objectives','governance','controls','evidence','performance','calendar','reference','settings','tasks'];
let verr = 0;
for (const v of VIEWS) {
  Object.keys(elements).forEach(k=>delete elements[k]);
  global.localStorage._d = {};
  global.location.hash = '#/' + v;
  try {
    (new Function('document','localStorage','location','history','confirm','alert','setTimeout','window','Blob','URL','FileReader', js))(
      document, localStorage, location, history, confirm, alert, setTimeout, window, Blob, URL, FileReader);
  } catch(e){ verr++; console.log("  view error", v, "::", e.message); }
}
console.log(`View render: ${VIEWS.length} views, ${verr} errors`);
