// «Escena integrada» (scene.mjs): the probe is handled where it is, so its geometry has to be exact — the beam ends where
// it is aimed, the marker points where it is turned — and the walk shows each layer complete at its stage.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {poseFromState,sub,dot,cross,unit,toWorld,inSector} from '../geometry.mjs';
import {aimAt,beamEndOnRay,markerToward,thoraxLook,WALK,walkStart,walkAt,beamChain,sceneReading,uprightUp,fitFactor,sectorCorners} from '../scene.mjs';

const near=(a,b,e=1e-9,m='')=>assert.ok(Math.abs(a-b)<=e,`${m} ${a} ≠ ${b}`);
const PRESETS=['plax','psax','apical','subcostal','ssn'],state=(preset,o={})=>({preset,x:.02,z:.01,tilt:0,rock:0,rotation:0,depth:.15,sector:90,...o});

test('aiming: the central line goes through the point, whatever the window, the marker and the previous angles',()=>{
 for(const preset of PRESETS)for(const [tilt,rock,rotation] of [[12,-20,0],[-35,18,70],[48,40,-130]]){
  const target=poseFromState(state(preset,{tilt,rock})),point=toWorld(target,0,.08);
  const from=state(preset,{tilt:-5,rock:9,rotation}),aim=aimAt(from,point),p=poseFromState({...from,...aim});
  near(dot(p.d,unit(sub(point,p.origin))),1,1e-9,preset);near(aim.tilt,tilt,1e-6,preset);near(aim.rock,rock,1e-6,preset)}
});

test('aiming stays within the travel of the probe and ignores the contact point itself',()=>{
 const s=state('apical'),b=poseFromState(s),lim={tilt:[-60,60],rock:[-50,50]};
 for(const q of [b.u,b.u.map(x=>-x),b.n,b.n.map(x=>-x),b.d.map(x=>-x)]){const a=aimAt(s,b.origin.map((x,i)=>x+q[i]*.1),lim);
  assert.ok(a.tilt>=-60&&a.tilt<=60&&a.rock>=-50&&a.rock<=50)}
 assert.deepEqual(aimAt({...s,tilt:7,rock:3},b.origin),{tilt:7,rock:3});
});

test('the end of the beam follows the line of sight of the pointer',()=>{
 const p=poseFromState(state('plax',{tilt:10})),end=toWorld(p,0,p.depth),eye=[.3,-.6,.2];
 // a pointer right on the end gives the end back
 const same=beamEndOnRay(eye,unit(sub(end,eye)),p.origin,p.depth,end);near(Math.hypot(...sub(same,end)),0,1e-9);
 // anywhere else: on the line of sight, and at the depth of the beam
 const dir=unit(sub(end.map((x,i)=>x+[.02,0,.015][i]),eye)),q=beamEndOnRay(eye,dir,p.origin,p.depth,end);
 near(Math.hypot(...sub(q,p.origin)),p.depth,1e-9);near(Math.hypot(...cross(sub(q,eye),dir)),0,1e-9);
 // a line that misses the sphere gives its closest point, never NaN
 const far=beamEndOnRay([1,1,1],[0,0,1],p.origin,p.depth,end);assert.ok(far.every(Number.isFinite));
});

test('turning: the index marker ends up pointing at the pointer',()=>{
 for(const preset of PRESETS)for(const ang of [-150,-60,0,35,120]){
  const s=state(preset,{tilt:15,rock:-10,rotation:25}),p=poseFromState(s),v=cross(p.d,p.u),a=ang*Math.PI/180;
  const point=p.origin.map((x,i)=>x+.05*(p.u[i]*Math.cos(a)+v[i]*Math.sin(a))+.03*p.d[i]);
  const q=poseFromState({...s,rotation:markerToward(s,point)}),w=sub(point,q.origin);
  near(Math.atan2(dot(w,cross(q.d,q.u)),dot(w,q.u)),0,1e-9,preset);assert.ok(Math.abs(markerToward(s,point))<=180)}
});

test('chest: from opaque skin to nothing; the heart is seen as soon as the skin lets it',()=>{
 const skin=thoraxLook(1),glass=thoraxLook(.5),none=thoraxLook(0);
 assert.ok(skin.solid&&skin.skin>=.99&&skin.inside===0&&skin.window===0);
 assert.ok(!glass.solid&&glass.skin<.1&&glass.bone>.4&&glass.window===1&&glass.inside===1);
 assert.ok(none.skin===0&&none.bone===0&&none.rim===0);
 let prev=none;for(let t=0;t<=1.0001;t+=.02){const l=thoraxLook(t);for(const k of ['skin','rim','bone'])assert.ok(l[k]>=prev[k]-1e-12);assert.ok(l.inside<=prev.inside+1e-12);prev=l}
 assert.deepEqual(thoraxLook(NaN),none);
});

test('the walk: each stage complete when reached; probe → heart → screen in that order',()=>{
 WALK.forEach((s,i)=>{const w=walkAt(walkStart(i));assert.equal(w.stage,i);for(const k of Object.keys(s.at))near(w[k],s.at[k],1e-9,`${s.id}.${k}`)});
 assert.deepEqual(WALK.map(s=>s.step),[...WALK.map(s=>s.step)].sort());assert.deepEqual([...new Set(WALK.map(s=>s.step))],[1,2,3]);
 let prev=walkAt(0);for(let u=0;u<=1.0001;u+=.01){const w=walkAt(u);assert.ok(w.stage>=prev.stage&&w.thorax<=prev.thorax+1e-12);for(const k of ['cut','echo','look'])assert.ok(w[k]>=prev[k]-1e-12);assert.ok(w.echo<=w.cut+1e-12,'the echo only on an open heart');prev=w}
});

test('the reading: what the axis crosses, once each and without the fine structures',()=>{
 const path='DA 1,6 → VD 1,7 → Papilar VD 2,0 → VD 4,9 → VI 5,9 → AI 8,3',main=new Set(['VD','VI','AI']);
 assert.deepEqual(beamChain(path,main),[['VD','1,7'],['VI','5,9'],['AI','8,3']]);assert.deepEqual(beamChain(''),[]);assert.deepEqual(beamChain(null),[]);
 const loc={level:'5.º espacio intercostal izquierdo',line:'Línea medioclavicular',hour:3,beam:{text:'haz 11° craneal'}};
 const [a,b,c]=sceneReading({loc,hourWords:'izquierda',path,main,near:{name:'Apical cuatro cámaras',score:96,shows:['Las cuatro cámaras','septos','válvulas','venas']},seen:['VI']});
 assert.equal(a.main,'5.º espacio intercostal izquierdo, línea medioclavicular');assert.equal(a.sub,'Marcador a las 3 h (izquierda) · haz 11° craneal');
 assert.equal(b.main,'VD → VI → AI');assert.equal(b.sub,'a 1,7 · 5,9 · 8,3 cm de la sonda');
 assert.equal(c.main,'Apical cuatro cámaras');assert.match(c.sub,/^96 % · Las cuatro cámaras, septos$/);
});

test('the reading never claims a view the plane has not reached',()=>{
 const main=o=>sceneReading(o)[2];
 assert.match(main({near:{name:'PLAX',score:60,shows:['aorta']},seen:['VI']}).main,/^Cerca de: PLAX$/);
 assert.equal(main({near:{name:'PLAX',score:60,shows:['aorta']},seen:['VI']}).sub,'60 % · VI');
 assert.equal(main({near:{name:'PLAX',score:20},seen:[]}).main,'Un plano intermedio');assert.equal(main({}).main,'Un plano sin vista de referencia');
 assert.equal(sceneReading({})[1].main,'Ninguna cavidad en su eje');
});

test('camera: the patient stays upright until the view approaches the screen, and there it takes its roll',()=>{
 const cam={pos:[.1,-.7,.05],target:[0,0,0]},dir=unit(sub(cam.pos,cam.target)),screen=unit([.9,.1,-.4]);
 const u0=uprightUp(cam,screen,.5),u1=uprightUp(cam,screen,1);near(dot(u0,dir),0,1e-9);near(dot(u1,dir),0,1e-9);near(Math.hypot(...u0),1,1e-9);
 assert.ok(u0[2]>.99,'head up');const f=sub(screen,dir.map(x=>x*dot(screen,dir)));near(dot(u1,unit(f)),1,1e-9);
});

test('camera: it backs away just enough for the grips of the probe to fit, and not otherwise',()=>{
 const cam={pos:[.15,-.6,.12],target:[0,0,0],up:[0,0,1]},fov=38,aspect=1.25,t=Math.tan(fov*Math.PI/360);
 const ndc=(c,p)=>{const dir=unit(sub(c.pos,c.target)),r=unit(cross(c.up,dir)),u=cross(dir,r),q=sub(p,c.pos),z=-dot(q,dir);return [dot(q,r)/(z*t*aspect),dot(q,u)/(z*t)]};
 assert.equal(fitFactor(cam,[[0,0,0],[.02,0,.03]],fov,aspect),1);
 for(const p of [[0,-.05,.3],[.35,.02,0],[-.3,-.1,-.2]]){const k=fitFactor(cam,[p],fov,aspect,.88);assert.ok(k>1);
  const far={...cam,pos:cam.pos.map(x=>x*k)};near(Math.max(...ndc(far,p).map(Math.abs)),.88,1e-9)}
});

test('the corners joined to the screen are the limits of its sector',()=>{
 for(const preset of PRESETS){const p=poseFromState(state(preset)),c=sectorCorners(p);assert.equal(c.length,3);
  for(const [x,y] of c.slice(1)){near(Math.hypot(x,y),p.depth,1e-12);assert.ok(inSector(x*.999,y*.999,p)&&!inSector(x*1.02,y,p))}}
});

test('the page: the scene is one more option and the panels stay',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),ex=readFileSync(new URL('../explore.mjs',import.meta.url),'utf8');
 assert.match(html,/<svg id="scene-link"/);
 for(const id of ['ex-stage-seg','ex-scene','ex-scene-slot','sc-reading','sc-walk','sc-play','ex-heart','ex-story','ex-sweep-path','ex-card'])assert.ok(ex.includes(`id="${id}"`),id);
 for(const k of Object.keys(WALK[0].at))assert.ok(ex.includes(`data-layer="${k}"`),k);
 assert.match(ex,/data-stage-kind="panels"/);assert.match(ex,/data-stage-kind="scene"/);
});
