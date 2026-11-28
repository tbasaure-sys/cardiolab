// «Si mueves la sonda…» (scout.mjs): the quick test «does this mesh cross the sector» must agree with the full slicer the
// 3D view uses, and the forecast must report the first step at which something enters or leaves.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import zlib from 'node:zlib';
import {placeAtlasPositions,defaultState,poseFromState,sliceMesh,inSector,setBodyFit} from '../geometry.mjs';
import {meshInSector,boundingSphere,sphereReachable,candidates,forecast,STEPS,MANEUVERS} from '../scout.mjs';

setBodyFit(null);
const man=JSON.parse(fs.readFileSync(new URL('../assets/anatomy.json',import.meta.url))),buf=zlib.gunzipSync(fs.readFileSync(new URL('../assets/anatomy.bin.gz',import.meta.url))),ab=buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength);
const hearts=man.objects.filter(o=>o.kind==='heart').map((o,i)=>{const positions=placeAtlasPositions('heart',new Float32Array(ab,o.positionOffset,o.positionCount));return {id:i,name:o.name,positions,indices:new Uint32Array(ab,o.indexOffset,o.indexCount),sphere:boundingSphere(positions)}});
const LIMITS={x:[-.11,.11],z:[-.155,.2],tilt:[-60,60],rock:[-50,50]};
const full=(m,p)=>{const s=sliceMesh(m.positions,m.indices,p);for(let i=0;i<s.length;i+=4)if(inSector((s[i]+s[i+2])/2,(s[i+1]+s[i+3])/2,p))return true;return false};

test('the quick sector test agrees with the full slicer on every heart mesh, for the windows and around them',()=>{
 let n=0;
 for(const k of ['plax','psax','apical','subcostal','ssn']){const st=defaultState(k);
  for(const s of [st,{...st,tilt:17},{...st,rotation:-40,rock:9},{...st,x:st.x+.01,z:st.z-.012}]){const p=poseFromState(s);
   for(const m of hearts){const quick=sphereReachable(m.sphere,p)&&meshInSector(m.positions,m.indices,p);assert.equal(quick,full(m,p),`${m.name} in ${k} ${JSON.stringify(s)}`);n++}}}
 assert.ok(n>700);
});

test('candidates stay within the limits of each control and cover both directions',()=>{
 const st=defaultState('plax'),c=candidates(st,LIMITS);
 for(const key of MANEUVERS)for(const dir of [-1,1])assert.equal(c.filter(q=>q.key===key&&q.dir===dir).length,STEPS[key].length,`${key} ${dir}`);
 const edge=candidates({...st,tilt:58,x:.109},LIMITS);
 assert.equal(edge.filter(q=>q.key==='tilt'&&q.dir===1).length,0,'no tilt beyond +60°');assert.equal(edge.filter(q=>q.key==='x'&&q.dir===1).length,0);
 assert.ok(edge.filter(q=>q.key==='tilt'&&q.dir===-1).length>0);
 // rotation wraps instead of stopping
 const r=candidates({...st,rotation:175},LIMITS).filter(q=>q.key==='rotation'&&q.dir===1);assert.equal(r.length,3);for(const q of r)assert.ok(q.value>=-180&&q.value<=180);
});

test('forecast: the first step at which something enters; if nothing does, the first at which something leaves',()=>{
 const E=(short,prio=0)=>({name:short,short,prio}),base=new Map([['a',E('VI')],['b',E('AI')],['m',E('Cx',4)]]);
 const R=(key,dir,step,keys)=>({key,dir,step,value:dir*step,contents:new Map(keys.map(k=>[k[0],E(k[1],k[2]??0)]))});
 const same=[['a','VI'],['b','AI'],['m','Cx',4]];
 const fc=forecast(base,[
  R('tilt',1,8,same),R('tilt',1,16,[...same,['c','V. aórtica',1]]),R('tilt',1,24,[...same,['c','V. aórtica',1],['d','Ao ascendente',2]]),
  R('tilt',-1,8,[['a','VI'],['m','Cx',4]]),R('tilt',-1,16,[['a','VI']]),R('tilt',-1,24,[['a','VI']]),
  R('rock',1,8,same),R('rock',1,16,same),R('rock',1,24,same),
  R('rock',-1,8,[...same,['x','DA',4]]),R('rock',-1,16,[['a','VI'],['e','VD']]),
 ]);
 assert.deepEqual(fc.tilt[1],{step:16,value:16,plus:['V. aórtica'],minus:[]},'enters at the second step');
 assert.deepEqual(fc.tilt[-1],{step:8,value:-8,plus:[],minus:['AI']},'nothing enters: the first loss');
 assert.equal(fc.rock[1],null,'no change');
 assert.deepEqual(fc.rock[-1],{step:16,value:-16,plus:['VD'],minus:['AI']},'a minor structure (coronary) does not count; the entry reports what is lost with it');
 assert.equal(fc.x[1],null);assert.equal(fc.rotation[-1],null);
});

test('on the atlas: from the apical four chambers, tilting toward the front brings the aorta (five chambers)',()=>{
 const st=defaultState('apical'),contents=p=>new Map(hearts.filter(m=>sphereReachable(m.sphere,p)&&meshInSector(m.positions,m.indices,p)).map(m=>[m.name,{name:m.name,short:m.name,prio:/^(Ventr|Aur)/.test(m.name)?0:/Valva/.test(m.name)?1:/Aorta|Vena cava|Tronco pulmonar/.test(m.name)?2:4}]));
 const central=p=>({...p,sector:p.sector*.7,depth:p.depth*.94}),base=contents(central(poseFromState(st)));
 assert.ok(!base.has('Aorta ascendente'),'four chambers: no aorta in the central part of the image');
 const fc=forecast(base,candidates(st,LIMITS).map(c=>({...c,contents:contents(central(poseFromState({...st,[c.key]:c.value})))})));
 const withAorta=[fc.tilt[1],fc.tilt[-1]].filter(h=>h&&h.plus.some(n=>/Aorta ascendente|Valva aórtica/.test(n)));
 assert.equal(withAorta.length,1,'exactly one direction of tilt brings the aorta: '+JSON.stringify(fc.tilt));
});
