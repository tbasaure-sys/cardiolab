// Continuous sweeps (sweep-engine.mjs): a fixed sweep keeps the contact and changes only angles, rotation always takes the
// short way round, unreachable levels are reported as such, and the tour shows the probe displacement.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {setBodyScale,setBodyFit,poseFromState} from '../geometry.mjs';
import {SWEEP_PATHS,buildSweep,sweepState,sweepPlace,stepBetween} from '../sweep-engine.mjs';
import {VIEW_INFO} from '../views.mjs';

const FITS=JSON.parse(fs.readFileSync(new URL('../assets/views.json',import.meta.url))).fits;
const withFit=(key,fn)=>{const [k,age]=key.split('|').map(Number);setBodyScale(k);setBodyFit(age);try{return fn(FITS[key])}finally{setBodyScale(1);setBodyFit(1)}};

test('every sweep names real views of one window, its anchor among them',()=>{
 for(const p of SWEEP_PATHS){assert.ok(p.views.length>=2,p.id);assert.ok(p.views.includes(p.anchor),p.id);
  const w=new Set(p.views.map(v=>VIEW_INFO[v]?.window));assert.equal(w.size,1,`${p.id}: ${[...w]}`);assert.ok(!w.has(undefined),p.id)}
});

test('apical sweep 4C-CS → 4C → 5C: same contact, pure angle changes, every stop a good plane (all fits)',()=>{
 for(const key of Object.keys(FITS))withFit(key,T=>{const s=buildSweep(SWEEP_PATHS.find(p=>p.id==='apical'),T,{mode:'fixed'});
  assert.deepEqual(s.stops.map(x=>x.id),['a4cCS','a4c','a5c']);
  for(const st of s.stops)assert.ok(st.score>=90,`${key} ${st.id} ${st.score}`);
  for(const st of s.stops.slice(1)){assert.equal(st.move.contact,0,key);assert.ok(st.move.pureAngles,key)}
  // 4C → 5C is mostly an anterior tilt, not a rotation
  const m=s.stops[2].move;assert.ok(Math.abs(m.rotation)<=10,`${key} rotation ${m.rotation}`);
 })
});

test('fixed sweeps never move the contact; rotation never jumps the long way round',()=>{
 for(const key of Object.keys(FITS))withFit(key,T=>{for(const p of SWEEP_PATHS){const s=buildSweep(p,T,{mode:'fixed'});
  const x0=s.stops[0].state.x,z0=s.stops[0].state.z;
  for(const st of s.stops){assert.equal(st.state.x,x0,`${key} ${p.id}`);assert.equal(st.state.z,z0,`${key} ${p.id}`)}
  for(let i=1;i<s.stops.length;i++)assert.ok(Math.abs(s.stops[i].state.rotation-s.stops[i-1].state.rotation)<=180,`${key} ${p.id} ${s.stops[i].id}`);
 }})
});

test('psax base → apex: the apex is not reachable from the mitral contact, the tour says how far to slide',()=>{
 for(const key of Object.keys(FITS))withFit(key,T=>{const p=SWEEP_PATHS.find(q=>q.id==='psax');
  const fixed=buildSweep(p,T,{mode:'fixed'}),tour=buildSweep(p,T,{mode:'tour'}),apexF=fixed.stops.at(-1),apexT=tour.stops.at(-1);
  assert.equal(apexF.id,'psaxApex');assert.ok(apexF.score<50,`${key} fixed apex ${apexF.score}`);
  assert.ok(apexT.score>=90,`${key} tour apex ${apexT.score}`);assert.ok(apexT.move.contact>=15,`${key} slide ${apexT.move.contact} mm`);
  assert.ok(apexT.move.words.length>0,key);
 })
});

test('in-between states are real probe states: linear in the controls, ends on the stops, NaN-safe',()=>withFit('0.92|1',T=>{
 const s=buildSweep(SWEEP_PATHS.find(p=>p.id==='plax'),T);
 assert.deepEqual(sweepState(s,0),s.stops[0].state);
 for(const k of ['x','z','rotation','tilt','rock'])assert.ok(Math.abs(sweepState(s,1)[k]-s.stops.at(-1).state[k])<1e-9,k);
 const mid=sweepState(s,.25),a=s.stops[0].state,b=s.stops[1].state;
 assert.ok(Math.abs(mid.tilt-(a.tilt+b.tilt)/2)<1e-9,'half way between the first two stops');
 assert.deepEqual(sweepState(s,NaN),s.stops[0].state);
 const pose=poseFromState(mid);for(const v of [pose.u,pose.d,pose.n])assert.ok(Math.abs(Math.hypot(...v)-1)<1e-6);
 const at=sweepPlace(s,.5);assert.equal(at.near,'plax');
}));

test('stepBetween describes the change in the probe\'s own terms',()=>{
 const a={preset:'apical',x:.05,z:-.06,rotation:170,tilt:0,rock:0},b={...a,rotation:-170,tilt:12};
 const m=stepBetween(a,b);assert.equal(m.contact,0);assert.equal(m.rotation,20,'short way round');assert.equal(m.tilt,12);assert.ok(m.pureAngles);assert.equal(m.words.length,2);
 const c=stepBetween(a,{...a,z:a.z-.02});assert.ok(c.contact>=15);assert.ok(!c.pureAngles);assert.equal(c.words.length,1);
});
