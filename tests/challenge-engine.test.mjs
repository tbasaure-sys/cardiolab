// Resolver «Reconstruye el plano» (resolver-panel.mjs): the grade of an attempt and the tips that explain it.
import test from 'node:test';import assert from 'node:assert/strict';
import {gradePlane,PLANE_POOL} from '../resolver-panel.mjs';
import {VIEW_INFO} from '../views.mjs';

const A=o=>({score:90,angle:3,offset:2,beam:5,flipped:false,visible:[{name:'VI',ok:true},{name:'AI',ok:true}],...o});
test('every challenge plane is a teaching view',()=>{for(const id of PLANE_POOL)assert.ok(VIEW_INFO[id],id);assert.equal(new Set(PLANE_POOL).size,PLANE_POOL.length)});
test('levels by score',()=>{
 assert.equal(gradePlane(A({score:85})).level,'excelente');assert.equal(gradePlane(A({score:65})).level,'bien');
 assert.equal(gradePlane(A({score:40})).level,'cerca');assert.equal(gradePlane(A({score:10})).level,'lejos');
});
test('a good attempt gets no tips; each fault its own',()=>{
 assert.deepEqual(gradePlane(A()).tips,[]);
 assert.match(gradePlane(A({flipped:true})).tips[0],/espejo/);
 assert.match(gradePlane(A({angle:30})).tips[0],/30°/);
 assert.match(gradePlane(A({offset:12})).tips[0],/12 mm/);
 assert.match(gradePlane(A({beam:40})).tips[0],/ventana/);
 assert.equal(gradePlane(A({flipped:true,angle:30,offset:12,beam:40})).tips.length,4);
});
test('missing structures listed by name',()=>{assert.deepEqual(gradePlane(A({visible:[{name:'VI',ok:true},{name:'Aorta',ok:false}]})).missing,['Aorta'])});

// ---------------------------------------------------------------- challenges B–D and the adaptive summary
import {FIND_POOL,gradeFind,PREDICT_POOL,predictOptions,FIX_ERRORS,diagnoseFix,competencies,recommend,COMPETENCIES,itemName} from '../challenge-engine.mjs';
import {ANATOMY_BY_ID} from '../anatomy-registry.mjs';
import {SWEEP_PATHS} from '../sweep-engine.mjs';

test('B · every find task names a structure, a start and the view where it is studied (one of its recommended views)',()=>{
 for(const f of FIND_POOL){const e=ANATOMY_BY_ID[f.entry];assert.ok(e,f.entry);assert.ok(VIEW_INFO[f.start]&&VIEW_INFO[f.goal],f.entry);assert.notEqual(f.start,f.goal);
  assert.ok(e.recommendedViews.includes(f.goal),`${f.entry}: ${f.goal} not among ${e.recommendedViews}`)}
});
test('B · found only with the structure in the image; aids cost; a lucky plane without the structure scores low',()=>{
 const g=gradeFind({level:3,agreement:90,secs:20});assert.ok(g.found);assert.equal(g.score,95);assert.deepEqual(g.notes,[]);
 assert.equal(gradeFind({level:3,agreement:90,secs:20,aids:2}).score,75);
 const out=gradeFind({level:1,agreement:95,secs:20});assert.equal(out.found,false);assert.ok(out.score<=30);assert.match(out.notes[0],/fuera del sector/);
 assert.match(gradeFind({level:2,agreement:30,secs:20}).notes[0],/vista de referencia/);assert.ok(gradeFind({level:3,agreement:90,secs:20,flipped:true}).notes.some(n=>/espejo/.test(n)));
 assert.equal(gradeFind({level:0,agreement:0,secs:5,aids:5}).score,0);
});
test('C · predictions follow real neighbours of the sweeps; the answer is never a distractor; options keep all four',()=>{
 const pairs=new Set();for(const p of SWEEP_PATHS)for(let i=1;i<p.views.length;i++){pairs.add(p.views[i-1]+'>'+p.views[i]);pairs.add(p.views[i]+'>'+p.views[i-1])}
 for(const p of PREDICT_POOL){assert.ok(pairs.has(p.from+'>'+p.to),`${p.from}>${p.to} is not a sweep step`);assert.ok(!p.others.includes(p.answer));
  for(const id of [p.answer,...p.others])assert.ok(ANATOMY_BY_ID[id],id);assert.ok(p.why.length>20);
  const o=predictOptions(p,()=>.3);assert.equal(o.length,4);assert.deepEqual([...o].sort(),[p.answer,...p.others].sort())}
});
test('D · each error changes what it says and is undone by its fix',()=>{
 const ideal={preset:'apical',x:.05,z:-.06,rotation:10,tilt:0,rock:0,depth:.12,gain:1};const by=Object.fromEntries(FIX_ERRORS.map(e=>[e.id,e]));
 for(const e of FIX_ERRORS){assert.ok(e.views.every(v=>VIEW_INFO[v]),e.id);assert.notDeepEqual(e.apply(ideal),ideal,e.id)}
 assert.equal(by.marker.apply(ideal).rotation,-170);assert.ok(by.depth.apply(ideal).depth/ideal.depth>1.3);assert.ok(by.gain.apply(ideal).gain>1.6);
 assert.deepEqual(diagnoseFix({agreement:90,flipped:false,depthRatio:1,gain:1}),{fixed:true,remaining:[]});
 assert.equal(diagnoseFix({agreement:90,flipped:true,depthRatio:1.7,gain:2.3}).remaining.length,3);
 assert.equal(diagnoseFix({agreement:50,flipped:false,depthRatio:1,gain:1}).fixed,false);
});
test('progress: competencies from real attempts and drills, weakest item named, never a certification',()=>{
 const t=Date.now(),A=[{kind:'find',id:'rupv',item:'rupv',score:20,at:t},{kind:'find',id:'aortic',item:'aortic',score:95,at:t+1},{kind:'predict',item:'aortic',score:100,at:t+2},{id:'a4c',score:80,at:t+3},{kind:'fix',error:'gain',item:'gain',score:85,at:t+4}];
 const drills={items:{'view:a4c':{seen:4,correct:3,last:t},'structure:20':{seen:2,correct:2,last:t}}};
 const c=Object.fromEntries(competencies(A,drills).map(x=>[x.id,x]));assert.equal(c.views.pct,75);assert.equal(c.orientation.pct,100);assert.equal(c.optimization.pct,85);
 assert.equal(c.anatomy.n,3);assert.equal(c.anatomy.weakest.item,'rupv');assert.equal(c.acquisition.n,3,'record without kind counts as plane; find counts too');
 const r=recommend(competencies(A,drills));assert.equal(r.competency,'acquisition');assert.equal(r.item,'Vena pulmonar superior derecha');
 const none=recommend(competencies([],null));assert.ok(COMPETENCIES.some(x=>x.id===none.competency));assert.match(none.reason,/sin intentos/i);
 assert.equal(itemName('view:a4c'),VIEW_INFO.a4c.name);assert.equal(itemName('structure:20'),'Cavidad del VI');
});

import {caseEvidence} from '../challenge-engine.mjs';
import {VARIANTS} from '../chd-data.mjs';
test('F · unknown case: a right answer needs one of the lesion\'s best views and enough windows',()=>{
 const vsd=['psaxPM','a4c','sc4c'];
 assert.equal(caseEvidence([],vsd).sufficient,false);
 assert.equal(caseEvidence(['plax','plax'],vsd).sufficient,false,'one window, no key view');
 const ok=caseEvidence(['plax','a4c'],vsd);assert.ok(ok.sufficient);assert.deepEqual(ok.key,['a4c']);assert.equal(ok.windows,2);
 assert.equal(caseEvidence(['plax','a4c'],['plax','a4c','sc4c'],true).sufficient,false,'calling a heart normal takes three windows');
 assert.ok(caseEvidence(['plax','a4c','sc4c'],['plax','a4c','sc4c'],true).sufficient);
 for(const v of VARIANTS){assert.ok(v.views.length>0,v.id);for(const id of v.views)assert.ok(VIEW_INFO[id],`${v.id}: ${id}`)}
});
