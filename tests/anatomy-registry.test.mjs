// Anatomy registry (anatomy-registry.mjs): stable ids, honest statuses, views that exist, search, the relation of a
// structure to the imaging plane and the four levels of evidence kept apart.
import test from 'node:test';import assert from 'node:assert/strict';
import {ANATOMY,ANATOMY_BY_ID,STATUS,searchAnatomy,entryOfMesh,planeRelation,evidence,groupByEvidence,tissueName,meshOfTissue} from '../anatomy-registry.mjs';
import {VIEW_INFO} from '../views.mjs';
import {LABEL} from '../tissue.mjs';

test('unique ids, valid statuses, recommended views that exist, tissue labels that exist',()=>{
 const ids=new Set();const labels=new Set(Object.values(LABEL));
 for(const e of ANATOMY){assert.ok(!ids.has(e.id),e.id);ids.add(e.id);assert.ok(STATUS[e.status],`${e.id}: ${e.status}`);
  for(const v of e.recommendedViews)assert.ok(VIEW_INFO[v],`${e.id}: view ${v}`);
  for(const l of e.tissueLabels)assert.ok(labels.has(l),`${e.id}: label ${l}`);
  assert.equal(ANATOMY_BY_ID[e.id],e)}
});

test('what is not exact says so: approximate, derived and missing entries carry their limitation',()=>{
 for(const e of ANATOMY)if(e.status==='aproximada'||e.status==='noDisponible'||e.status==='derivada')assert.ok(e.limitation.length>10,e.id);
 // a structure with no geometry of its own is never presented as an atlas mesh
 for(const e of ANATOMY)if(e.status==='noDisponible')assert.equal(e.meshIds.length,0,e.id);
});

test('every atlas heart mesh (1–38) and the bones resolve to one entry, the most specific one',()=>{
 for(let id=1;id<=38;id++)assert.ok(entryOfMesh(id),`mesh ${id}`);
 assert.equal(entryOfMesh(1).id,'ra','the atrium, not its appendage');assert.equal(entryOfMesh(4).id,'lv','the ventricle, not its outflow tract');
 assert.equal(entryOfMesh(29).id,'mitral');assert.equal(entryOfMesh(33).id,'papillary-lv');assert.equal(entryOfMesh(45).id,'ribs');
 assert.equal(entryOfMesh(999),null);
});

test('search: names, abbreviations and accents, prefix first',()=>{
 assert.equal(searchAnatomy('VI')[0].id,'lv');assert.equal(searchAnatomy('mitral')[0].id,'mitral');
 assert.equal(searchAnatomy('valvula mitral')[0]?.id,searchAnatomy('válvula mitral')[0]?.id,'accent-folded');
 assert.ok(searchAnatomy('pulmonar').some(e=>e.id==='rupv'));assert.equal(searchAnatomy('zzzz').length,0);
 assert.ok(searchAnatomy('').length>0);
});

test('plane relation from mesh vertices: crosses, or distance in mm (× body scale) and side',()=>{
 const pose={origin:[0,0,0],n:[0,0,1]};
 const across=planeRelation([new Float32Array([0,0,-.01, 0,0,.01])],pose);assert.equal(across.crosses,true);assert.equal(across.distance,0);
 const above=planeRelation([new Float32Array([0,0,.02, 0,0,.03])],pose,.5);assert.equal(above.crosses,false);assert.equal(above.distance,10);assert.equal(above.side,1);assert.deepEqual(above.nearest.map(v=>+v.toFixed(3)),[0,0,.02]);
 assert.equal(planeRelation([],pose),null);
});

test('four levels of evidence, never merged',()=>{
 assert.equal(evidence({crosses:false}).level,0);
 assert.equal(evidence({crosses:true,inSector:false}).level,1);
 assert.equal(evidence({crosses:true,inSector:true,acoustic:false}).level,2);
 const top=evidence({crosses:true,inSector:true,acoustic:true});assert.equal(top.level,3);assert.match(top.text,/calidad de la imagen/,'recognising it is not claimed');
});

test('«¿Qué estoy viendo?»: in the image, crossed outside the sector, near — kept apart and in registry order',()=>{
 const it=(id,level,distance=null)=>({entry:ANATOMY_BY_ID[id],ev:{level},distance});
 const g=groupByEvidence([it('mitral',3,0),it('lv',2,0),it('ra',1,0),it('rupv',0,5),it('lpa',0,40)]);
 assert.deepEqual(g.sector.map(x=>x.entry.id),['lv','mitral'],'chambers before valves');
 assert.deepEqual(g.outside.map(x=>x.entry.id),['ra']);assert.deepEqual(g.near.map(x=>x.entry.id),['rupv'],'far structures are not listed');
});

test('every tissue label of the acoustic volume has a name for the magnifier (air has none)',()=>{
 for(const [k,v] of Object.entries(LABEL))if(k!=='AIR')assert.ok(tissueName(v),k);
 assert.equal(tissueName(LABEL.AIR),null);assert.equal(tissueName(null),null);
});

test('a point on muscle, wall or leaflet names its structure: none of them is a dead spot of the cut',()=>{
 for(const [label,id] of [['LV_MYO','lv'],['RV_MYO','rv'],['LA_WALL','la'],['RA_WALL','ra'],['MITRAL','mitral'],['TRICUSPID','tricuspid'],['AORTIC_VALVE','aortic'],['PULMONARY_VALVE','pulmonary'],['PAPILLARY','papillary-lv']])
  assert.equal(entryOfMesh(meshOfTissue(LABEL[label]))?.id,id,label);
 for(const label of [LABEL.AIR,LABEL.LUNG,LABEL.SOFT,LABEL.LIVER,null,undefined])assert.equal(meshOfTissue(label),null);
});
