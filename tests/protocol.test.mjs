// The ASE 2024 protocol in the simulator (ase-protocol.mjs): the list of views must be complete and each entry must be
// honest about what the simulator can show; the anatomy notes must agree with the geometry of the atlas.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import zlib from 'node:zlib';
import {ASE_VIEWS,ASE_CALCULATIONS,STATUS,ANATOMY,ASE_SOURCE} from '../ase-protocol.mjs';
import {VIEW_INFO,VIEW_CARD,markerClock} from '../views.mjs';
import {viewsShowing} from '../protocol-panel.mjs';
import {placeAtlasPositions,setBodyFit} from '../geometry.mjs';

setBodyFit(null);
const views=JSON.parse(fs.readFileSync(new URL('../assets/views.json',import.meta.url))).fits['1|0'];
const sources=JSON.parse(fs.readFileSync(new URL('../lessons/sources.json',import.meta.url))).sources;
const man=JSON.parse(fs.readFileSync(new URL('../assets/anatomy.json',import.meta.url))),buf=zlib.gunzipSync(fs.readFileSync(new URL('../assets/anatomy.bin.gz',import.meta.url))),ab=buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength);
const meshes=man.objects.filter(o=>o.kind==='heart').map(o=>({name:o.name,positions:placeAtlasPositions('heart',new Float32Array(ab,o.positionOffset,o.positionCount)),indices:new Uint32Array(ab,o.indexOffset,o.indexCount)}));

test('the 17 standard views of the guideline, complete and in its order',()=>{
 assert.equal(ASE_VIEWS.length,17);assert.equal(new Set(ASE_VIEWS.map(v=>v.id)).size,17);assert.ok(sources[ASE_SOURCE],'source in the catalogue');
 assert.deepEqual([...new Set(ASE_VIEWS.map(v=>v.group))],['Subcostal','Apical','Paraesternal','Supraesternal','Paraesternal derecha']);
 for(const v of ASE_VIEWS){assert.ok(v.name&&v.position.length>10&&v.probe.length>5&&v.reference.length>10,v.id);assert.ok(Number.isInteger(v.clock)&&v.clock>=1&&v.clock<=12,v.id);
  assert.ok(v.utility.length>=1&&v.protocol.length>=1,v.id);assert.ok(STATUS[v.status],v.id)}
 // the marker hours of the guideline's table
 assert.deepEqual(Object.fromEntries(ASE_VIEWS.map(v=>[v.id,v.clock])),{'sc-situs':3,'sc-ivc':12,'sc-coronal':3,'sc-sagittal':6,'sc-rao':2,'sc-lao':5,a4c:3,a2c:2,a3c:11,'a4c-rv':3,plax:10,psax:2,ductal:12,'ssn-long':12,'ssn-short':3,'rps-sag':12,'rps-trans':3});
 assert.ok(ASE_CALCULATIONS.length>=6);
});

test('each entry is honest about the simulator: simulated views exist, limits carry their reason',()=>{
 for(const v of ASE_VIEWS){
  if(v.status==='si'||v.status==='parcial'){assert.ok(VIEW_INFO[v.sim]&&VIEW_CARD[v.sim]&&views[v.sim],`${v.id} → ${v.sim}`);for(const m of v.more||[])assert.ok(VIEW_INFO[m]&&views[m],`${v.id} sweep ${m}`)}
  if(v.status==='parcial'||v.status==='postura'||v.status==='no')assert.ok(v.note&&v.note.length>40,`${v.id} explains its limit`);
  if(v.status==='no')assert.equal(v.sim,null);
  if(v.status==='postura'){assert.ok(views[v.sim]&&!VIEW_INFO[v.sim],v.id);assert.ok(views[v.sim].blocked>5,`${v.id} is reported as covered`);assert.ok(VIEW_INFO[v.alt],v.id)}}
 assert.equal(ASE_VIEWS.filter(v=>v.status==='si').length,12);assert.deepEqual(ASE_VIEWS.filter(v=>v.status==='no').map(v=>v.id),['sc-situs']);
 // every teaching view of the simulator belongs to some entry of the protocol
 const used=new Set(ASE_VIEWS.flatMap(v=>[v.sim,...(v.more||[])]));for(const id of Object.keys(VIEW_INFO))assert.ok(used.has(id),`${id} is not reachable from the protocol`);
});

test('marker of the simulated view against the guideline: the known differences, and no other',()=>{
 const far=[];for(const v of ASE_VIEWS){if(v.status!=='si'&&v.status!=='parcial')continue;const h=Math.round(markerClock(views[v.sim].u))%12||12,d=Math.min(Math.abs(h-v.clock),12-Math.abs(h-v.clock));if(d>=2)far.push(v.id)}
 // subcostal sagittal: the guideline gives 6 o'clock; the simulator keeps the marker toward the head (the panel says so).
 // Every other simulated view has its marker within an hour or so of the guideline's table.
 assert.deepEqual(far,['sc-sagittal']);
});

test('anatomy notes agree with the atlas: the structures exist and the recommended views really cut them',()=>{
 const names=new Set(meshes.map(m=>m.name));
 for(const a of ANATOMY){for(const m of a.mesh)assert.ok(names.has(m),`${a.key}: «${m}» is in the atlas`);assert.ok(a.relations.length>30,a.key);
  for(const b of a.best)assert.ok(VIEW_INFO[b],`${a.key}: ${b}`);
  const seen=viewsShowing(a.mesh,views,meshes);assert.ok(a.best.some(b=>seen.includes(b)),`${a.key}: none of ${a.best} cuts it (cut by ${seen})`)}
 // the crab view holds the four pulmonary veins and the right pulmonary artery lies in the suprasternal short axis
 for(const k of ['rupv','rlpv','lupv','llpv'])assert.ok(viewsShowing(ANATOMY.find(a=>a.key===k).mesh,views,meshes).includes('ssnCrab'),k+' in the crab view');
 assert.ok(viewsShowing(['Arteria pulmonar derecha'],views,meshes).includes('ssnSAX'));
 // the right upper pulmonary vein in the subcostal bicaval view, as the guideline says
 assert.ok(viewsShowing(['Vena pulmonar superior derecha'],views,meshes).includes('scBicaval'));
});
