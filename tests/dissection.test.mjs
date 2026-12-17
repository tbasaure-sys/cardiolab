// Dissection (dissection.mjs): the slider curves, the side that is removed (fixed by the image, not by the camera), the
// grid of the cut face, and the cut face itself sampled from the tissue volume at the cardiac phase of the frame shown.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import zlib from 'node:zlib';
import {parseTissue,HeartMotion,LABEL} from '../tissue.mjs';
import {dissectionStage,removedSide,sectionGrid,sectionLabels,sectionColour,paintSection,SECTION_MESH,ANATOMY_GROUPS,groupOf,hingeAngle} from '../dissection.mjs';

const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],sub=(a,b)=>a.map((v,i)=>v-b[i]),nrm=a=>{const l=Math.hypot(...a);return a.map(v=>v/l)},cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

test('slider: 0 is the whole heart, 1 the exposed cut; every layer moves one way only',()=>{
 const a=dissectionStage(0),b=dissectionStage(1);
 assert.equal(a.cut,false);assert.equal(a.front.opacity,1);assert.equal(a.section,0);
 assert.equal(b.cut,true);assert.ok(b.front.opacity<.01);assert.equal(b.section,1);assert.ok(b.front.offset>.8);
 let prev=dissectionStage(0);for(let t=.01;t<=1.0001;t+=.01){const s=dissectionStage(t);
  assert.ok(s.front.opacity<=prev.front.opacity+1e-12,`opacity at ${t}`);assert.ok(s.section>=prev.section-1e-12);assert.ok(s.front.offset>=prev.front.offset-1e-12);prev=s}
 assert.deepEqual(dissectionStage(NaN),dissectionStage(0));assert.deepEqual(dissectionStage(7),dissectionStage(1));
});

test('removed side follows the image orientation (ySign), never the camera',()=>{
 const pose={n:[0,0,1]};assert.deepEqual(removedSide(pose,1),[-0,-0,-1]);assert.deepEqual(removedSide(pose,-1),[0,0,1]);
});

test('halves open like a book: 0 closed, 180° fully open, monotonic',()=>{
 assert.equal(hingeAngle(0),0);assert.ok(Math.abs(hingeAngle(1)-Math.PI)<1e-12);let p=0;for(let s=0;s<=1;s+=.05){const h=hingeAngle(s);assert.ok(h>=p-1e-12);p=h}
});

test('section grid: in the plane, centred on the heart, square, with the requested resolution',()=>{
 const pose={origin:[.01,.02,.03],u:[1,0,0],d:[0,0,-1],n:[0,1,0]},c=[.05,.09,-.02],g=sectionGrid(pose,c,.04,9);
 assert.equal(g.nx,9);assert.equal(g.ny,9);const at=(i,j)=>[0,1,2].map(k=>g.o[k]+g.u[k]*i+g.v[k]*j);
 for(const [i,j] of [[0,0],[8,0],[0,8],[8,8],[4,4]])assert.ok(Math.abs(dot(sub(at(i,j),pose.origin),pose.n))<1e-12,'in the plane');
 const m=at(4,4);assert.ok(Math.abs(m[0]-c[0])<1e-12&&Math.abs(m[2]-c[2])<1e-12,'centre projected on the plane');
 assert.ok(Math.abs(Math.hypot(...sub(at(8,0),at(0,0)))-.08)<1e-12,'side = 2·half');
});

test('colours: walls opaque, blood see-through in its chamber colour, outside the heart transparent',()=>{
 const mesh=id=>id===4?[1,0,0]:[0,0,1];
 assert.equal(sectionColour(LABEL.LV_MYO,mesh)[3],255);assert.equal(sectionColour(LABEL.AIR,mesh)[3],0);assert.equal(sectionColour(LABEL.LUNG,mesh)[3],0);
 const lv=sectionColour(LABEL.LV_BLOOD,mesh),rv=sectionColour(LABEL.RV_BLOOD,mesh);assert.ok(lv[3]>0&&lv[3]<255);assert.ok(lv[0]>rv[0]&&lv[2]<rv[2],'LV blood takes mesh 4');
 assert.ok(sectionColour(LABEL.FAT,mesh)[3]<128&&sectionColour(LABEL.PERICARDIUM,mesh)[3]<128,'fat and pericardium do not hide the wall');
 const px=paintSection(new Uint8Array([LABEL.LV_MYO,LABEL.AIR]),mesh);assert.equal(px.length,8);assert.equal(px[3],255);assert.equal(px[7],0);
 for(const id of Object.values(SECTION_MESH))assert.ok(Number.isInteger(id)&&id>0);
});

test('groups: every heart mesh 1–38 in exactly one group',()=>{
 for(let id=1;id<=38;id++){const g=ANATOMY_GROUPS.filter(x=>x.ids.includes(id));assert.equal(g.length,1,`mesh ${id}`);assert.equal(groupOf(id),g[0].id)}
 assert.equal(groupOf(99),null);
});

test('cut face from the tissue volume: four chambers in a 4-chamber plane, the LV smaller in systole',()=>{
 const meta=JSON.parse(fs.readFileSync(new URL('../assets/tissue.json',import.meta.url)));
 const tissue=parseTissue(meta,zlib.gunzipSync(fs.readFileSync(new URL(`../assets/${meta.fine.file}`,import.meta.url))),zlib.gunzipSync(fs.readFileSync(new URL(`../assets/${meta.coarse.file}`,import.meta.url))));
 const lm=tissue.landmarks,motion=new HeartMotion(lm);
 // a four-chamber plane through the apex and both atrioventricular valves
 const base=lm.mitralValve.map((v,i)=>(v+lm.tricuspidValve[i])/2),d=nrm(sub(base,lm.lvApex)),side=sub(lm.mitralValve,lm.tricuspidValve),u=nrm(sub(side,d.map(v=>v*dot(side,d)))),n=cross(u,d);
 const pose={origin:lm.lvApex,u,d,n},centre=base.map((v,i)=>(v+lm.lvApex[i])/2),g=sectionGrid(pose,centre,.06,96);
 const count=(labels,l)=>labels.reduce((s,x)=>s+(x===l),0);
 const dia=sectionLabels(tissue,motion,g,0),sys=sectionLabels(tissue,motion,g,1);
 for(const l of [LABEL.LV_BLOOD,LABEL.RV_BLOOD,LABEL.LA_BLOOD,LABEL.RA_BLOOD,LABEL.LV_MYO])assert.ok(count(dia,l)>40,`label ${l}: ${count(dia,l)}`);
 const lvD=count(dia,LABEL.LV_BLOOD),lvS=count(sys,LABEL.LV_BLOOD);assert.ok(lvS<lvD*.9,`LV blood ${lvD} → ${lvS}`);
 assert.deepEqual(sectionLabels(tissue,motion,g,0),dia,'same phase, same face');
});
