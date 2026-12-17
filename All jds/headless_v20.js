const fs = require('fs');
const HUB = "C:\\Abir\\Akij Resources\\Strategic planning Department\\Documents\\15122026 Marketing Activity Tracker in Calender\\v2.0\\index.html";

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
let js = blocks.join('\n;\n').replace(/\r\n/g, '\n');
js = js.replace("} else {\n  init();\n}", "} else {\n  init();\n}\nwindow.__selectProfile = selectProfile;\nwindow.__EMPLOYEE_DATA = EMPLOYEE_DATA;\nwindow.__MARTECH = MARTECH;\nwindow.__FUNCTIONS = FUNCTIONS;\nwindow.__getState = function(){ return state; };");

(new Function('document','localStorage','location','history','confirm','alert','setTimeout','window','Blob','URL','FileReader', js))(
  document, localStorage, location, history, confirm, alert, setTimeout, window, Blob, URL, FileReader);

console.log("MarTech categories:", global.__MARTECH.length, "(expect 18)");
console.log("Functions:", global.__FUNCTIONS.length, "(expect 9)");
console.log("Employees:", Object.keys(global.__EMPLOYEE_DATA).length, "(expect 37)");

// profile switching
const names = Object.keys(global.__EMPLOYEE_DATA);
let err = 0, badSwap = 0;
for (const n of names) {
  try {
    global.__selectProfile(n);
    const st = global.__getState();
    if (st.calendar.length !== global.__EMPLOYEE_DATA[n].calendar.length) badSwap++;
    if (st.settings.userName !== n) badSwap++;
  } catch(e){ err++; }
}
console.log(`Profile switching: ${names.length}, ${err} errors, ${badSwap} bad`);

// view render
const VIEWS = ['overall','tasks','dashboard','framework','processes','gateway','campaigns','coverage','crisis','registry','tracker','stakeholders','objectives','governance','controls','evidence','performance','calendar','reference','settings','martech','techbyfunction'];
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
