// Function laboratory: the arithmetic of each method, the pressure model behind dP/dt, the patient's function levels on the
// moving heart, and what a careful tracing of the model gives against the model's own volumes.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import zlib from 'node:zlib';
import {parseTissue,HeartMotion,LABEL,ventricularContraction} from '../tissue.mjs';import {buildViews,fanObstruction,VIEW_INFO} from '../views.mjs';
import {lvVolumeCurve,rvFocused} from '../physio.mjs';import {renderSpectrum,spectralEnvelope} from '../spectral.mjs';import {buildFlow,functionJets} from '../flow.mjs';import {cycleTiming,setHeartRate} from '../cycle.mjs';
import {FUNCTION_SOURCES,LV_LEVELS,RV_LEVELS,METHODS,FAMILIES,functionSpec,pressureRamp,mrVelocity,dpdtOfJet,dpdtFromInterval,polygonArea,ventricleTrace,discVolume,bulletVolume,fraction,strain,compute,verdict,isNormal} from '../function-lab.mjs';
const meta=JSON.parse(fs.readFileSync(new URL('../assets/tissue.json',import.meta.url)));
const tissue=parseTissue(meta,zlib.gunzipSync(fs.readFileSync(new URL(`../assets/${meta.fine.file}`,import.meta.url))),zlib.gunzipSync(fs.readFileSync(new URL(`../assets/${meta.coarse.file}`,import.meta.url))));
const lm=tissue.landmarks,views=buildViews(lm,fanObstruction(tissue,LABEL.LUNG,LABEL.BONE)),sources=JSON.parse(fs.readFileSync(new URL('../lessons/sources.json',import.meta.url))).sources;
const near=(a,b,tol,msg)=>assert.ok(Math.abs(a-b)<=tol,`${msg||''} ${a} vs ${b}`);

test('content: every method is complete, cites catalogued sources and asks for views that exist',()=>{
 for(const id of FUNCTION_SOURCES)assert.ok(sources[id]?.supports,id);
 assert.equal(new Set(METHODS.map(m=>m.id)).size,METHODS.length);
 for(const m of METHODS){assert.ok(FAMILIES[m.family],m.id);for(const k of ['name','short','measures','formula','normal'])assert.ok(m[k]?.length>=2,`${m.id}.${k}`);
  assert.ok(m.acquire.length>=2&&m.limits.length>=1&&m.errors.length>=1,m.id);for(const s of m.sources)assert.ok(FUNCTION_SOURCES.includes(s)&&sources[s],`${m.id}: ${s}`);
  assert.equal(!!m.theory,m.slots.length===0,`${m.id}: a method without measurement says it is theory`);if(m.theory)assert.ok(/teóric/.test(m.model),m.id);
  for(const s of m.slots){assert.ok(VIEW_INFO[s.view],`${m.id}.${s.id}: ${s.view}`);assert.ok(['trace','m','time'].includes(s.kind));if(s.kind==='trace')assert.ok(['ventricle','area','line'].includes(s.shape)&&['ed','es'].includes(s.phase))}}
 for(const id of ['fa','simpson','bala','mapse','tapse','fac','dpdt','gls'])assert.ok(METHODS.find(m=>m.id===id&&!m.theory),id);
});
test('arithmetic: discs, bullet, fractions and strain on shapes with a known answer',()=>{
 // half an ellipse of radius a and length L traced hinge → apex → hinge: discs give the half ellipsoid of revolution, 2/3·π·a²·L
 const a=.02,L=.06,pts=[];for(let i=0;i<=60;i++){const t=Math.PI*i/60;pts.push([-a*Math.cos(t),L*Math.sin(t)])}
 const tr=ventricleTrace(pts);near(tr.length,L,1e-6,'long axis');near(tr.annulus,2*a,1e-9,'annulus');near(tr.area,Math.PI*a*L/2,2e-6,'area');
 near(discVolume(tr),2/3*Math.PI*a*a*L*1e6,.4,'single plane (mL)');
 const narrow=ventricleTrace(pts.map(p=>[p[0]*.8,p[1]]));near(discVolume(tr,narrow),2/3*Math.PI*a*(.8*a)*L*1e6,.4,'biplane: product of the two diameters');
 near(bulletVolume(Math.PI*a*a,L),5/6*Math.PI*a*a*L*1e6,1e-9);near(polygonArea([[0,0],[2,0],[2,1],[0,1]]),2,1e-12);
 near(fraction(100,40),.6,1e-12);assert.equal(fraction(40,100),null);near(strain(100,82),-.18,1e-12);
 const r=compute('simpson',{a4d:{trace:tr},a4s:{trace:ventricleTrace(pts.map(p=>[p[0]*.7,p[1]*.9]))}});assert.ok(r.ready);near(r.main.value,(1-.49*.9)*100,.5,'EF of a ventricle that narrows 30 % and shortens 10 %');
 assert.equal(compute('fa',{dd:40,ds:26}).main.value.toFixed(0),'35');assert.equal(compute('fa',{dd:40}).ready,false);assert.ok(compute('fa',{dd:26,ds:40}).bad);
 near(compute('dpdt',{dt:25}).main.value,1280,1e-9);assert.equal(verdict(52,55,{kind:'pct',ok:.05,near:.1}),'bien');assert.equal(verdict(1000,1400),'lejos');
});
test('dP/dt: the jet rises 32 mmHg in exactly the time its dP/dt says, at any heart rate, and never past its gradient',()=>{
 for(const hr of [60,95,140,160]){const open=cycleTiming(hr).events.avOpen;for(const L of LV_LEVELS)for(const sbp of [70,105,120]){const sp={...functionSpec({lv:L.id},sbp).mr,open},d=dpdtOfJet(sp,{dt:.05});
   assert.ok(d,`${hr} ${L.id} ${sbp}: the jet reaches 3 m/s`);near(d.dpdt,L.dpdt,L.dpdt*.01,`${hr} lpm ${L.id}`);near(dpdtFromInterval(d.ms),d.dpdt,1e-9);
   let peak=0;for(let ms=0;ms<=open;ms+=.5){const v=mrVelocity(ms,sp);assert.ok(v>=0);peak=Math.max(peak,v)}assert.ok(peak<=Math.sqrt(sp.gradient/4)+1e-9&&peak>=3,`peak ${peak}`);assert.equal(mrVelocity(open+5,sp),0)}}
 near(pressureRamp(1e4,1200,90),90,1e-6);assert.equal(pressureRamp(-1,1200,90),0);
 assert.ok(isNormal({lv:'normal',rv:'normal'})&&!isNormal({lv:'leve'}));assert.equal(functionSpec({mr:false}).mr,null);
 // the jet is in the flow model: from the mitral valve into the left atrium, silent in diastole
 setHeartRate(95);const flow=buildFlow(tissue),jets=functionJets(tissue,functionSpec({lv:'moderada'},100));assert.equal(jets.length,1);assert.equal(functionJets(tissue,{lv:1,rv:1,mr:null}).length,0);
 const j=jets[0],toLA=lm.laCentre.map((v,i)=>v-lm.mitralValve[i]);assert.ok(j.d[0]*toLA[0]+j.d[1]*toLA[1]+j.d[2]*toLA[2]>0,'toward the left atrium');near(j.timing(.2),1,.08,'plateau in systole');assert.equal(j.timing(.7),0);setHeartRate(null);assert.ok(flow);
});
test('patient: each level of LV function lowers EF and the mitral excursion together; the RV is independent',()=>{
 const motion=new HeartMotion(lm),dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
 const mapse=()=>{const mv=lm.mitralValve,side=mv.map((v,i)=>v-lm.tricuspidValve[i]),k=dot(side,motion.a),lat=side.map((v,i)=>v-k*motion.a[i]),n=Math.hypot(...lat),p=mv.map((v,i)=>v+lat[i]/n*.012),q=motion.forward(p,1);return -dot(q.map((v,i)=>v-p[i]),motion.a)*1000};
 const ef=()=>{const c=lvVolumeCurve(tissue,motion,{phases:10}),a=Math.max(...c.map(p=>p.ml)),b=Math.min(...c.map(p=>p.ml));return (a-b)/a*100};
 const rows=LV_LEVELS.map(L=>{motion.setFunction(functionSpec({lv:L.id}));return {id:L.id,ef:ef(),mapse:mapse(),tapse:rvFocused(tissue,motion,views.a4cRV,lm).tapse*1000}});
 assert.ok(rows[0].ef>52&&rows[0].ef<65,`normal EF ${rows[0].ef.toFixed(0)} %`);assert.ok(rows.at(-1).ef<36,`severe EF ${rows.at(-1).ef.toFixed(0)} %`);
 for(let i=1;i<rows.length;i++){assert.ok(rows[i].ef<rows[i-1].ef-4,`EF falls: ${rows.map(r=>r.ef.toFixed(0))}`);assert.ok(rows[i].mapse<rows[i-1].mapse-1,`MAPSE falls: ${rows.map(r=>r.mapse.toFixed(1))}`);near(rows[i].tapse,rows[0].tapse,.3,'TAPSE does not follow the LV')}
 motion.setFunction(functionSpec({rv:'disminuida'}));const rv=rvFocused(tissue,motion,views.a4cRV,lm);assert.ok(rv.tapse*1000<.6*rows[0].tapse,`TAPSE ${(rv.tapse*1000).toFixed(1)} mm`);near(ef(),rows[0].ef,.5,'EF does not follow the RV');near(mapse(),rows[0].mapse,.2);
 motion.setFunction();near(motion.longitudinal,.13,1e-12);near(motion.lv.endo,.37,1e-12);near(motion.tapse,.8,1e-12);near(motion.rvIn,.22,1e-12);assert.equal(RV_LEVELS[0].rv,1);
});
// the LV cavity in a plane as the model defines it (left-ventricular blood up to the left atrium, papillary muscles inside),
// traced with a point every few millimetres from one side of the valve plane round the apex to the other
function traceLV(motion,view,s){const o=view.origin,dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],on=p=>{const q=p.map((v,i)=>v-o[i]);return [dot(q,view.u),dot(q,view.d)]},mv=on(lm.mitralValve),ap=on(lm.lvApexCavity||lm.lvApex);
 const q=[0,0,0],inLV=(x,y)=>{let p=[0,1,2].map(i=>o[i]+view.u[i]*x+view.d[i]*y);if(s){motion.inverse(p,s,q);p=q}const l=tissue.tissueAt(p[0],p[1],p[2]);return l===LABEL.LV_BLOOD||l===LABEL.MITRAL||l===LABEL.PAPILLARY};
 const c=[(mv[0]+ap[0])/2,(mv[1]+ap[1])/2],base=Math.atan2(mv[1]-c[1],mv[0]-c[0]),pts=[],N=40;
 for(let i=0;i<=N;i++){const t=base+2*Math.PI*(i+.5)/(N+1),dx=Math.cos(t),dy=Math.sin(t);let r=0,miss=0;for(let d=0;d<.09;d+=.0004){if(inLV(c[0]+dx*d,c[1]+dy*d)){r=d;miss=0}else if(++miss>8)break}pts.push([c[0]+dx*r,c[1]+dy*r])}
 return ventricleTrace(pts)}
test('practice: a careful biplane tracing of the model gives the model’s ejection fraction and follows the patient',()=>{
 const motion=new HeartMotion(lm),out=[];
 for(const L of [LV_LEVELS[0],LV_LEVELS[2]]){motion.setFunction(functionSpec({lv:L.id}));const c=lvVolumeCurve(tissue,motion,{phases:20}),edv=Math.max(...c.map(p=>p.ml)),esv=Math.min(...c.map(p=>p.ml)),ef=(edv-esv)/edv*100;
  const v={a4d:{trace:traceLV(motion,views.a4c,0)},a4s:{trace:traceLV(motion,views.a4c,1)},a2d:{trace:traceLV(motion,views.a2c,0)},a2s:{trace:traceLV(motion,views.a2c,1)}},r=compute('simpson',v),g=compute('gls',v);
  assert.ok(r.ready&&g.ready);out.push({ef,m:r.main.value,edv,mEdv:r.values[0].value,gls:g.main.value});
  near(r.main.value,ef,9,`${L.id}: Simpson EF vs the model`);// the apical planes do not contain the outflow tract: the discs give less than the whole cavity, never more
  assert.ok(r.values[0].value>.7*edv&&r.values[0].value<1.05*edv,`${L.id}: VTD ${r.values[0].value.toFixed(0)} vs ${edv.toFixed(0)} mL`);assert.ok(g.main.value<0,'the contour shortens')}
 assert.ok(out[1].m<out[0].m-8,`traced EF falls with the patient: ${out.map(o=>o.m.toFixed(0))}`);assert.ok(out[1].gls>out[0].gls+1,`contour shortening falls: ${out.map(o=>o.gls.toFixed(1))}`);
 assert.equal(ventricularContraction(0),0);
});
test('practice: the CW spectrum of the mitral regurgitation shows the patient’s dP/dt on its upstroke',()=>{
 const hr=95,cols=240,v=views.a4c,flow=buildFlow(tissue),motion=new HeartMotion(lm),dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],q=lm.mitralValve.map((x,i)=>x-v.origin[i]),theta=Math.atan2(dot(q,v.u),dot(q,v.d))*180/Math.PI,read=[];
 setHeartRate(hr);
 for(const L of LV_LEVELS){const fn=functionSpec({lv:L.id},100);motion.setFunction(fn);flow.jets=functionJets(tissue,fn);
  const sp=renderSpectrum(tissue,flow,motion,{pose:{origin:v.origin,u:v.u,d:v.d,n:v.n,depth:v.depth,sector:80},theta,mode:'cw',freq:4,cols,bins:180,scale:6,baseline:.85}),env=spectralEnvelope(sp),ms=60000/hr/cols;
  assert.ok(sp.vPeak<0,'away from the apical probe');near(-sp.vPeak,Math.sqrt(fn.mr.gradient/4),.35,`${L.id}: peak velocity from the gradient`);
  let c1=null,c3=null;for(let c=0;c<cols;c++){if(c1==null&&env.v[c]>=1)c1=c;if(c1!=null&&env.v[c]>=3){c3=c;break}}assert.ok(c3>c1,`${L.id}: the envelope crosses 1 and 3 m/s`);
  // the outer edge of the spectrum is a little ahead of the velocity (spectral broadening): the reading runs high, never low
  const d=32000/((c3-c1)*ms);read.push(d);assert.ok(d>L.dpdt*.9&&d<L.dpdt*1.35,`${L.id}: ${Math.round(d)} vs ${L.dpdt} mmHg/s`)}
 for(let i=1;i<read.length;i++)assert.ok(read[i]<read[i-1],`falls with the function: ${read.map(Math.round)}`);setHeartRate(null);
});
