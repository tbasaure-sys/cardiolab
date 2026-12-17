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
