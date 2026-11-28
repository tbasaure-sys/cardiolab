// Layout decisions of the practice page (cabina.mjs). The page used to choose its layout from the width of the window and
// to give the views whatever height was left: with browser zoom, a short window or a side panel open, the echo image went
// down to 120 px, the fixed console covered the views or the lesson panel, and a negative drawing radius stopped the 3D
// views. These tests pin the rules that replaced that.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {layoutMode,planHeights,MIN_IMAGE,MIN_SPECTRAL,MIN_3D} from '../cabina.mjs';

const chrome={scan:130,patient:34,anatomy:78};

test('layout follows the width of the practice area, with hysteresis',()=>{
 assert.equal(layoutMode(1400),'wide');assert.equal(layoutMode(1002),'mid');assert.equal(layoutMode(696),'narrow');
 // a scrollbar (≈15 px) appearing or going at a limit does not flip the layout
 assert.equal(layoutMode(905,'narrow'),'narrow');assert.equal(layoutMode(925,'narrow'),'mid');
 assert.equal(layoutMode(1190,'mid'),'mid');assert.equal(layoutMode(1205,'mid'),'wide');assert.equal(layoutMode(1185,'wide'),'wide');
 for(let w=600;w<1500;w+=7)for(const prev of [null,'narrow','mid','wide']){const m=layoutMode(w,prev);assert.equal(layoutMode(w,m),m,`stable at ${w} from ${prev}`)}
});

test('the echo image and the 3D views never go below a useful height',()=>{
 for(const mode of ['wide','mid'])for(const big of [true,false])for(const cabina of [true,false])for(const spectral of [false,true])for(const innerHeight of [520,600,700,758,860,1000,1300])for(const deck of [214,289,600]){
  const p=planHeights({mode,big,cabina,spectral,innerHeight,top:187,deck,chrome}),image=spectral?MIN_SPECTRAL:MIN_IMAGE,tag=JSON.stringify({mode,big,cabina,spectral,innerHeight,deck});
  if(p.ws!=null){assert.ok(p.ws-chrome.scan>=image,'image '+tag);
   if(big)assert.ok(Math.floor(p.ws/2)-Math.max(chrome.patient,chrome.anatomy)>=MIN_3D,'3D (two equal rows) '+tag);else assert.ok(p.ws-chrome.anatomy>=MIN_3D,'3D '+tag)}
  else assert.ok(p.scan-chrome.scan>=image,'stacked image '+tag);
 }
});

test('the deck is fixed at the bottom only when the views fit above it',()=>{
 for(const innerHeight of [520,600,700,758,860,1000,1300])for(const deck of [214,289,600])for(const spectral of [false,true]){
  const top=187,p=planHeights({mode:'mid',big:true,cabina:true,spectral,innerHeight,top,deck,chrome});
  if(!p.flow)assert.ok(top+p.ws+deck<=innerHeight,`fixed deck covers the views at ${innerHeight}/${deck}`);
 }
 // the window of the report (≈1050×758 after browser zoom): the views keep their size and the deck follows in the page
 const p=planHeights({mode:'mid',big:true,cabina:true,innerHeight:758,top:187,deck:214,chrome});
 assert.equal(p.flow,true);assert.ok(p.ws+214<=758,'views and deck fit one window once scrolled');
 // a tall window: everything on screen, deck fixed
 const q=planHeights({mode:'mid',big:true,cabina:true,innerHeight:1000,top:187,deck:214,chrome});
 assert.equal(q.flow,false);assert.ok(187+q.ws+214<=1000);
});

test('stacked views, a replaced workspace and the full console never get a fixed or side deck',()=>{
 assert.equal(planHeights({mode:'mid',big:false,cabina:true,innerHeight:900,top:187,deck:214,chrome}).flow,true);
 assert.equal(planHeights({mode:'wide',big:true,reference:true,cabina:true,innerHeight:900,top:187,deck:214,chrome}).flow,true);
 assert.equal(planHeights({mode:'wide',big:true,hidden:true,cabina:true,innerHeight:900,top:187,deck:214,chrome}).flow,true);
 // full console (600 px) on a wide screen: under the views, following in the page
 assert.equal(planHeights({mode:'wide',big:true,cabina:true,full:true,innerHeight:768,top:150,deck:600,chrome}).flow,true);
});

test('narrow: the docked image leaves room for the controls under it',()=>{
 for(const innerHeight of [600,758,900,1100])for(const spectral of [false,true]){
  const p=planHeights({mode:'narrow',big:true,cabina:false,spectral,innerHeight,chrome});
  assert.ok(p.dock<=innerHeight-70,'room under the dock');assert.ok(p.dock>=Math.min(innerHeight-70,chrome.scan+230));assert.equal(p.ws,null);
 }
});

test('style sheets: no layout rule keyed on the window width remains for the views or the deck',()=>{
 const css=fs.readFileSync(new URL('../style.css',import.meta.url),'utf8')+fs.readFileSync(new URL('../sim.css',import.meta.url),'utf8');
 for(const m of css.matchAll(/@media\(([^)]*(?:min|max)-width[^{]*)\{((?:[^{}]|\{[^{}]*\})*)\}/g)){
  const body=m[2];
  assert.ok(!/(^|[\s,}])\.workspace[\s{:>,.]/.test(body.replace(/\.workspace\.with-reference[^{]*\{[^}]*\}/g,'').replace(/body\.phone-dock[^{]*\{[^}]*\}/g,'')),`workspace sized by window width in @media(${m[1]})`);
  assert.ok(!/\.deck[\s{]/.test(body),`deck placed by window width in @media(${m[1]})`);
 }
 assert.match(css,/#echo-tools:not\(\[hidden\]\)/,'toolbar groups flattened only while shown');
});

test('the image projection cannot produce a negative radius on a tiny canvas',()=>{
 const app=fs.readFileSync(new URL('../app.mjs',import.meta.url),'utf8');
 for(const m of app.matchAll(/baseScale=([^;]*?),scale=/g))assert.ok(m[1].startsWith('Math.max(1,'),'scale clamped: '+m[1].slice(0,60));
});
