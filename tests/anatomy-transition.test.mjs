// «Del corazón a la imagen» (anatomy-transition.mjs): nine stages in order, each layer appears once and goes once, the
// plane never moves, and the camera turns on the sphere without cutting through the heart.
import test from 'node:test';import assert from 'node:assert/strict';
import {STAGES,transitionAt,stageStart,blendCamera} from '../anatomy-transition.mjs';

test('nine stages; the stage chip and the timeline agree',()=>{
 assert.equal(STAGES.length,9);assert.equal(new Set(STAGES.map(s=>s.id)).size,9);
 STAGES.forEach((s,i)=>{const t=transitionAt(stageStart(i));assert.equal(t.stage,i);assert.equal(t.stageId,s.id)});
 assert.equal(transitionAt(-1).stage,0);assert.equal(transitionAt(2).stage,8);assert.equal(transitionAt(NaN).stage,0);
});

test('layers: appear in order and never flicker back',()=>{
 const up=['probe','plane','dissect','align','echo'],down=['thorax','aids'];let prev=transitionAt(0);
 for(let u=.005;u<=1.0001;u+=.005){const t=transitionAt(u);
  for(const k of up)assert.ok(t[k]>=prev[k]-1e-12,`${k} at ${u.toFixed(3)}`);
  for(const k of down)assert.ok(t[k]<=prev[k]+1e-12,`${k} at ${u.toFixed(3)}`);prev=t}
 const a=transitionAt(0),z=transitionAt(1);
 assert.equal(a.thorax,1);assert.equal(a.dissect,0);assert.equal(a.align,0);assert.equal(a.scanMode,'anatomy');
 assert.ok(z.thorax<1e-9);assert.equal(z.dissect,1);assert.equal(z.align,1);assert.equal(z.echo,1);assert.equal(z.scanMode,'echo');
 assert.ok(z.aids<1e-9&&z.labels<1e-9&&z.contours<1e-9,'the last stage is the image alone');
});

test('the image panel goes anatomy → sketch → echo once',()=>{
 const seq=[];for(let u=0;u<=1.0001;u+=.01){const m=transitionAt(u).scanMode;if(seq.at(-1)!==m)seq.push(m)}
 assert.deepEqual(seq,['anatomy','sketch','echo']);
 assert.equal(transitionAt(stageStart(5)).scanMode,'sketch');assert.equal(transitionAt(stageStart(7)).scanMode,'echo');
});

test('camera blend: exact ends, distance and target interpolated, up orthogonal to the view',()=>{
 const A={pos:[0,0,5],target:[0,0,0],up:[0,1,0]},B={pos:[3,0,0],target:[0,1,0],up:[0,0,1]};
 const a=blendCamera(A,B,0),b=blendCamera(B,B,1);for(let i=0;i<3;i++){assert.ok(Math.abs(a.pos[i]-A.pos[i])<1e-9);assert.ok(Math.abs(b.pos[i]-B.pos[i])<1e-9)}
 for(let k=0;k<=1.0001;k+=.1){const c=blendCamera(A,B,k),v=c.pos.map((x,i)=>x-c.target[i]),d=Math.hypot(...v);
  // on the sphere: no straight cut through the target (distance stays between the two)
  assert.ok(d>=Math.min(5,Math.hypot(3,-1))-1e-9&&d<=5+1e-9,`distance ${d} at ${k}`);
  assert.ok(Math.abs(c.up.reduce((s,x,i)=>s+x*v[i],0))<1e-9,'up ⟂ view');assert.ok(Math.abs(Math.hypot(...c.up)-1)<1e-9)}
 const opp=blendCamera(A,{...A,pos:[0,0,-5]},.5);assert.ok(Object.values(opp.pos).every(Number.isFinite),'opposite views do not break');
 assert.ok(Math.abs(Math.hypot(...opp.pos)-5)<1e-9,'turned round, not through');
});
