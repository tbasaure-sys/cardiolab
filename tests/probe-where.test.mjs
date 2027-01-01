// Where the probe is on the chest (probe-where.mjs): the words must agree with the geometry in use. The standard windows
// of the simulator, placed on the atlas, have to read as the positions the teaching text gives for them.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import zlib from 'node:zlib';
import {placeAtlasPositions,placeThorax,setBodyFit,defaultState,poseFromState,surface} from '../geometry.mjs';
import {chestLandmarks,chestLocation,levelOf,markerHour,markerWords,beamWords,RIB_HALF,PROBE_REF,probeDrawing} from '../probe-where.mjs';
import {PATIENTS,bodyScale} from '../patient.mjs';
import {fitAgeFor} from '../thorax-fit.mjs';

const man=JSON.parse(fs.readFileSync(new URL('../assets/anatomy.json',import.meta.url))),buf=zlib.gunzipSync(fs.readFileSync(new URL('../assets/anatomy.bin.gz',import.meta.url))),ab=buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength);
function bones(){return man.objects.filter(o=>o.kind==='bone').map(o=>{const a=placeAtlasPositions('bone',new Float32Array(ab,o.positionOffset,o.positionCount)),p=new Float32Array(a.length),t=[0,0,0];for(let i=0;i<a.length;i+=3){placeThorax([a[i],a[i+1],a[i+2]],t);p[i]=t[0];p[i+1]=t[1];p[i+2]=t[2]}return {name:o.name,positions:p}})}
const where=k=>chestLocation(poseFromState(defaultState(k)).origin,L);
setBodyFit(null);const L=chestLandmarks(bones());

test('landmarks: ribs descend from the first to the tenth, the same on both sides, and the cartilages reach the sternum',()=>{
 assert.ok(L.notchZ>L.angleZ&&L.angleZ>L.junctionZ&&L.junctionZ>L.xiphoidZ,'notch > sternal angle > xiphisternal junction > xiphoid tip');
 for(const side of ['l','r']){const a=L.sternumHalf+.014;let prev=Infinity;
  for(const rib of L.ribs[side].slice(0,7)){const z=levelOf(rib,a);assert.ok(z!=null,`rib ${rib.k}.${side} reaches the sternal border`);assert.ok(z<prev,`rib ${rib.k}.${side} below the one above`);prev=z}
  // ribs 8–10 do not reach the sternum
  for(const rib of L.ribs[side].slice(7))assert.equal(levelOf(rib,a),null);}
 // the second cartilage meets the sternum at the sternal angle, the seventh at the xiphisternal junction
 assert.ok(Math.abs(levelOf(L.ribs.l[1],L.sternumHalf)-L.angleZ)<1e-6);assert.ok(Math.abs(levelOf(L.ribs.l[6],L.sternumHalf)-L.junctionZ)<1e-6);
 for(let k=0;k<7;k++)assert.ok(Math.abs(levelOf(L.ribs.l[k],.06)-levelOf(L.ribs.r[k],.06))<.012,`rib ${k+1} symmetric`);
});

test('the standard windows read as their textbook positions',()=>{
 const plax=where('plax');assert.equal(plax.side,'l');assert.equal(plax.line,'Paraesternal');assert.ok([3,4].includes(plax.space),'3rd–4th left intercostal space: '+plax.text);
 const psax=where('psax');assert.equal(psax.line,'Paraesternal');assert.ok([3,4].includes(psax.space));
 const ap=where('apical');assert.equal(ap.side,'l');assert.ok(['Línea medioclavicular','Línea axilar anterior'].includes(ap.line),ap.text);assert.ok(ap.space===5||ap.rib===5||ap.rib===6,'5th space or the ribs that bound it: '+ap.text);
 assert.equal(where('subcostal').region,'subcostal');assert.match(where('subcostal').text,/subxifoideo/);
 assert.equal(where('ssn').region,'suprasternal');
});

test('positions across the chest: every point gets a description and neighbours change one step at a time',()=>{
 const a=L.midX+L.sternumHalf+.014;let last=null;
 for(let z=L.angleZ;z>L.junctionZ;z-=.002){const loc=chestLocation([a,-.08,z],L);assert.ok(loc.text.length>5);assert.notEqual(loc.region,'unknown');
  const k=loc.space??loc.rib;if(last!=null&&k!=null)assert.ok(k===last||k===last+1,`level goes ${last} → ${k}`);if(k!=null)last=k}
 assert.ok(last>=5,'the ruler reaches the lower spaces');
 // right side mirrors the left
 const l=chestLocation([L.midX+.06,-.08,0],L),r=chestLocation([L.midX-.06,-.08,0],L);assert.equal(l.side,'l');assert.equal(r.side,'r');assert.match(r.text,/derech/);
 // on the sternum
 assert.equal(chestLocation([L.midX,-.1,(L.angleZ+L.junctionZ)/2],L).region,'sternum');
 // on a bony rib (lateral to its anterior end)
 const rib=L.ribs.l[4],onRib=chestLocation([L.midX+rib.tip.a+.02,-.08,levelOf(rib,rib.tip.a+.02)],L);assert.equal(onRib.region,'rib');assert.equal(onRib.rib,5);
 assert.ok(RIB_HALF>.003&&RIB_HALF<.01);
});

test('the newborn thorax: the windows keep sensible positions',()=>{
 setBodyFit(fitAgeFor(3/365));const N=chestLandmarks(bones());
 const plax=chestLocation(poseFromState(defaultState('plax')).origin,N);assert.equal(plax.side,'l');assert.ok([2,3,4].includes(plax.space),plax.text);
 assert.equal(chestLocation(poseFromState(defaultState('subcostal')).origin,N).region,'subcostal');
 assert.equal(chestLocation(poseFromState(defaultState('ssn')).origin,N).region,'suprasternal');
 setBodyFit(null);
});

test('marker clock and beam direction',()=>{
 assert.equal(markerHour([0,0,1]),12);assert.equal(markerHour([1,0,0]),3);assert.equal(markerHour([0,0,-1]),6);assert.equal(markerHour([-1,0,0]),9);
 assert.equal(markerWords(12),'cabeza');assert.equal(markerWords(10),'hombro der.');assert.equal(markerWords(2),'hombro izq.');assert.equal(markerWords(3),'izquierda');
 // parasternal long axis: marker toward the right shoulder
 assert.ok([10,11].includes(markerHour(poseFromState(defaultState('plax')).u)));
 const n=[0,1,0];assert.match(beamWords([0,1,0],n).text,/perpendicular/);
 const up=beamWords([0,Math.cos(.5),Math.sin(.5)],n);assert.equal(up.cranial,29);assert.match(up.text,/29° craneal/);
 const dn=beamWords([-Math.sin(.3),Math.cos(.3),0],n);assert.equal(dn.left,-17);assert.match(dn.text,/17° a la derecha/);
 // subcostal: the beam points toward the head
 const s=defaultState('subcostal'),o=surface(s.x,s.z);assert.ok(beamWords(poseFromState(s).d,[0,1,0]).cranial>25);
});

test('the drawn probe: the head keeps its size on every patient; handle and arrow stop growing below the schoolchild',()=>{
 assert.ok(Math.abs(bodyScale(PATIENTS.find(p=>p.id==='child'))-PROBE_REF)<5e-4);
 let previous=Infinity;for(const p of PATIENTS){const k=bodyScale(p),d=probeDrawing(k);
  assert.ok(Math.abs(d.scale*k-1)<1e-12,'head at true size');
  if(k>=PROBE_REF-5e-4){assert.ok(Math.abs(d.length-1)<1e-3&&Math.abs(d.turn-.054)<1e-4&&Math.abs(d.slide-.024)<1e-4,p.id+' as designed')}
  else{assert.ok(Math.abs(d.length*d.scale-1/PROBE_REF)<1e-9,p.id+' as long in the picture as on the schoolchild');assert.ok(d.girth>d.length&&d.girth<1)}
  // handle and arrow stay joined to the head, and the grips sit on them
  assert.ok(Math.abs(d.handleY+.005*d.length-.005)<1e-12);assert.ok(Math.abs(d.arrowX+.011*d.length-.011)<1e-12);
  assert.ok(d.slide>.005&&d.slide<d.handleY+.041*d.length);assert.ok(Math.abs(d.turn-(d.arrowX+.054*d.length))<1e-12);
  assert.ok(d.scale<previous);previous=d.scale}
});
