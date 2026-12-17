// Simulated B-mode worker: owns a copy of the tissue volume, the valve leaflets and the current congenital variant.
import {loadTissue,HeartMotion,ventricularContraction,LABEL,gunzip} from './tissue.mjs';
import {buildViews,fanObstruction} from './views.mjs';
import {createBMode} from './bmode.mjs';
import {buildValves,sliceValves,setValveVariant} from './valves.mjs';
import {placeAtlasPositions,setBodyFit} from './geometry.mjs';
import {createFit} from './thorax-fit.mjs';
import {createBreath} from './breath.mjs';
import {applyVariant,valveVariant} from './chd-data.mjs';
import {buildFlow,lesionJets,outflowScale,functionJets} from './flow.mjs';
import {renderSpectrum,optimizeAim} from './spectral.mjs';
import {setHeartRate} from './cycle.mjs';
import {createPhantom,wireOverlay} from './phantom.mjs';
import {lvVolumeCurve,rvFocused} from './physio.mjs';
import {projectChest} from './cxr.mjs';
import {renderMMode,linePose,cavityTrack} from './mmode.mjs';
import {sectionLabels} from './dissection.mjs';
const phantom=createPhantom();

let normalP=null,tissue=null,flow=null,valves=[],motion=null,engine=createBMode(),variant={id:'normal'},initDone=null,fnSpec=null;
async function loadAnatomy(){
 const manifest=await (await fetch('assets/anatomy.json')).json(),buffer=await gunzip(await (await fetch('assets/anatomy.bin.gz')).arrayBuffer());const byName={};
 for(const o of manifest.objects){if(o.kind!=='heart')continue;byName[o.sourceName]={sourceName:o.sourceName,positions:placeAtlasPositions(o.kind,new Float32Array(buffer,o.positionOffset,o.positionCount)),indices:new Uint32Array(buffer,o.indexOffset,o.indexCount)}}
 return byName;
}
self.onmessage=async e=>{
 const m=e.data;
 try{
  if(m.type==='init'){
   initDone=Promise.all([loadTissue('assets/'),loadAnatomy()]).then(([t,byName])=>{tissue=t;tissue.setBreath(createBreath(tissue));valves=buildValves(byName,t.landmarks);motion=new HeartMotion(t.landmarks);flow=buildFlow(t)});
   await initDone;self.postMessage({type:'ready',landmarks:tissue.landmarks,labels:tissue.meta.labels});return;
  }
  // messages that arrive while the volume is still loading wait for it (never dropped)
  if(!tissue){if(!initDone)throw Error('Simulador sin inicializar');await initDone}
  // breathing (breath.mjs) only moves the heart in the frames of the live image; everything else is computed in apnoea
  tissue.breath.r=m.type==='render'&&!m.params.phantom?m.params.breath||0:0;
  // the patient's body by age (thorax-fit.bodyFor): thorax fit — the same in the tissue lookups and in the skin the views are built on — and thymus
  if(m.type==='fit'){const b=m.body||{};setBodyFit(b.fit??null);tissue.setFit(b.fit==null?null:createFit(b.fit));tissue.setThymus(b.thymus||0);normalP=null;self.postMessage({type:'fit',id:m.id});return}
  if(m.type==='variant'){normalP=null;tissue.reset();variant=m.spec||{id:'normal'};const info=applyVariant(tissue,variant);setValveVariant(valves,tissue,valveVariant(variant));const lj=lesionJets(tissue,variant);flow.jets=[...lj,...functionJets(tissue,fnSpec)];flow.scale=outflowScale(tissue,variant.params?.hemo?.flowScale||null);info.jets=lj.length;self.postMessage({type:'variant',id:m.id,info});return}
  // function laboratory (function-lab.mjs): how well each ventricle contracts and the mitral regurgitation that shows dP/dt
  if(m.type==='function'){fnSpec=m.spec||null;motion.setFunction(fnSpec||{});flow.jets=[...lesionJets(tissue,variant),...functionJets(tissue,fnSpec)];self.postMessage({type:'function',id:m.id});return}
  // what the model does, for comparison with what the user measures: LV volumes through the beat, minor axis along the M-line
  // of a short-axis pose, excursion of the lateral mitral annulus, RV area change and tricuspid excursion in a four-chamber plane
  if(m.type==='functionTruth'){setHeartRate(m.hr||null);const k=m.k||1,lm=tissue.landmarks,cur=lvVolumeCurve(tissue,motion,{phases:m.phases||40,k});let iMax=0,iMin=0;cur.forEach((p,i)=>{if(p.ml>cur[iMax].ml)iMax=i;if(p.ml<cur[iMin].ml)iMin=i});
   const edv=cur[iMax].ml,esv=cur[iMin].ml,out={edv,esv,ef:(edv-esv)/edv,edPhase:cur[iMax].t,esPhase:cur[iMin].t,fn:motion.fn||{lv:1,rv:1},mr:fnSpec?.mr||null};
   const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],mv=lm.mitralValve,side=mv.map((v,i)=>v-lm.tricuspidValve[i]),ka=dot(side,motion.a),lat=side.map((v,i)=>v-ka*motion.a[i]),ln=Math.hypot(...lat)||1,p=mv.map((v,i)=>v+lat[i]/ln*.012),q=motion.forward(p,1),ax=lm.lvApex.map((v,i)=>v-p[i]),al=Math.hypot(...ax)||1;
   out.mapse=dot(q.map((v,i)=>v-p[i]),ax)/al*1000*k;
   // long axis of the cavity as the model defines it: along the apex → mitral line, from the apical endocardium to the last left-ventricular blood before the atrium
   {const a0=lm.lvApexCavity||lm.lvApex,dv=mv.map((v,i)=>v-a0[i]),dl=Math.hypot(...dv)||1,dir=dv.map(v=>v/dl),isLV=d=>{const l=tissue.tissueAt(a0[0]+dir[0]*d,a0[1]+dir[1]*d,a0[2]+dir[2]*d);return l===LABEL.LV_BLOOD||l===LABEL.MITRAL||l===LABEL.PAPILLARY};let hi=0,lo=0;for(let d=0;d<.13;d+=.0005){if(isLV(d))hi=d;else if(d>dl)break}for(let d=0;d>-.03;d-=.0005){if(isLV(d))lo=d;else break}out.axis=(hi-lo)*1000*k}
   if(m.rvPlane){const rv=rvFocused(tissue,motion,m.rvPlane,lm);out.tapse=rv.tapse*1000*k;out.fac=rv.fac;out.rvAreaED=rv.areaED*1e4*k*k;out.rvAreaES=rv.areaES*1e4*k*k}
   if(m.fsPose){const c=cavityTrack(tissue,motion,linePose(m.fsPose,0));out.fs=c.fs;out.dd=c.diastole.length*1000*k;out.ds=c.systole.length*1000*k}
   self.postMessage({type:'functionTruth',id:m.id,truth:out});return}
  // points of the image at contraction `from` carried by the heart's motion to contraction `to` (a traced contour, later in the beat)
  if(m.type==='advect'){const r=[0,0,0];self.postMessage({type:'advect',id:m.id,points:m.points.map(p=>{motion.inverse(p,m.from||0,r);return motion.forward([r[0],r[1],r[2]],m.to??1)})});return}
  if(m.type==='render'){
   setHeartRate(m.params.hr||null); // beat timing at the patient's heart rate (cycle.mjs)
   const t0=performance.now(),p=m.params,phase=p.phase??0,s=p.beating?ventricularContraction(phase):0;
   // resolution phantom (physics chapters): same renderer, a block of tissue-mimicking material with wires and cysts
   if(p.phantom){const frame=engine.render(phantom,{seed:p.seed??1,pose:m.pose,lines:p.lines,samples:p.samples,bodyScale:1,freq:p.freq,gain:p.gain,tgc:p.tgc,dynamicRange:p.dynamicRange,focus:p.focus,harmonic:p.harmonic,elevation:p.elevation,overlays:[wireOverlay(1)],envelope:true});
    const data=frame.data.slice(),env=frame.envelope;self.postMessage({type:'frame',id:m.id,key:m.key,phaseIndex:m.phaseIndex,frame:{lines:frame.lines,samples:frame.samples,depth:frame.depth,sector:frame.sector,data,envelope:env},ms:performance.now()-t0},[data.buffer,env.buffer]);return}
   // leaflets cut across the slice thickness too (as the tissue): the central cut and two ±1.1 mm (physical, at 6 MHz; thinner at higher frequency) away, weaker
   const leaflets=[];if(p.valves!==false){const po=m.pose,e=.0011*(6/(p.freq||6))/(p.bodyScale||1);
    for(const [k,w] of [[0,1],[-1,.6],[1,.6]]){const pose=k?{...po,origin:po.origin.map((v,i)=>v+po.n[i]*e*k)}:po;
     for(const v of sliceValves(valves,pose,p.beating?phase:0,motion,s,tissue.remodel))leaflets.push({segments:v.segments,t:v.t,strength:.012*w})}}
   const frame=engine.render(tissue,{seed:p.seed??Math.round((p.phase||0)*997),elevation:p.elevation,envelope:!!p.envelope,pose:m.pose,lines:p.lines,samples:p.samples,bodyScale:p.bodyScale,freq:p.freq,gain:p.gain,tgc:p.tgc,dynamicRange:p.dynamicRange,focus:p.focus,harmonic:p.harmonic,trace:p.trace,motion,contraction:s,overlays:leaflets,color:p.color&&p.color.on?{flow,phase,roi:p.color.roi,nyquist:p.color.nyquist,gain:p.color.gain}:null});
   const data=frame.data.slice(),color=frame.color;
   self.postMessage({type:'frame',id:m.id,key:m.key,phaseIndex:m.phaseIndex,frame:{lines:frame.lines,samples:frame.samples,depth:frame.depth,sector:frame.sector,data,color,envelope:frame.envelope,trace:frame.trace},ms:performance.now()-t0},[data.buffer,...(color?[color.buffer]:[]),...(frame.envelope?[frame.envelope.buffer]:[])]);
   return;
  }
  if(m.type==='spectrum'){const spec={...m.spec};setHeartRate(spec.hr||null);if(spec.optimize){spec.theta=optimizeAim(tissue,flow,motion,spec,spec.optimize);delete spec.optimize}const sp=renderSpectrum(tissue,flow,motion,spec);self.postMessage({type:'spectrum',id:m.id,spectrum:sp},[sp.data.buffer]);return}
  if(m.type==='mmode'){setHeartRate(m.spec.hr||null);const mm=renderMMode(engine,tissue,valves,motion,m.spec);self.postMessage({type:'mmode',id:m.id,mmode:mm},[mm.data.buffer]);return} // one scan line through the beat (mmode.mjs)
  if(m.type==='cxr'){ // AP chest projection with the chambers' enlargement, and the same chest without it (reference silhouette)
   const variantP=projectChest(tissue,{remodel:tissue.remodel||null});normalP=tissue._lesion?(normalP||projectChest(tissue,{remodel:tissue.fit||null})):variantP;
   self.postMessage({type:'cxr',id:m.id,variant:variantP,normal:{metrics:normalP.metrics}});return}
  if(m.type==='lvVolume'){setHeartRate(m.hr||null);self.postMessage({type:'lvVolume',id:m.id,curve:lvVolumeCurve(tissue,motion,{phases:m.phases||40,k:m.k||1})});return}
  if(m.type==='views'){const views=buildViews(tissue.landmarks,fanObstruction(tissue,LABEL.LUNG,LABEL.BONE));self.postMessage({type:'views',id:m.id,views});return}
  if(m.type==='warp'){self.postMessage({type:'warp',id:m.id,points:m.points.map(p=>tissue.remodel?tissue.remodel.forward(p):p)});return} // reference landmark → where it is in the remodelled heart
  // section of the tissue volume on a grid of the plane (dissection.mjs): the same lookup as one echo sample — lesion
  // remodelling undone, then the heart's own motion at the phase of the frame on screen — so the cut face in 3D and the
  // image show the same anatomy at the same moment. Grid point (i,j) = o + u·i + v·j.
  if(m.type==='section'){setHeartRate(m.hr||null);const s=m.beating?ventricularContraction(m.phase||0):0,out=sectionLabels(tissue,motion,m.grid,s);
  self.postMessage({type:'section',id:m.id,labels:out,contraction:s},[out.buffer]);return}
  if(m.type==='probe'){ // label under one or several points (for teaching: "what am I looking at?")
   const at=p=>{const q=tissue.remodel?tissue.remodel.inverse(p):p;return tissue.tissueAt(q[0],q[1],q[2])};
   if(m.points){self.postMessage({type:'probe',id:m.id,labels:m.points.map(at)});return}
   const l=at(m.point);self.postMessage({type:'probe',id:m.id,label:l});return;
  }
 }catch(error){self.postMessage({type:'error',id:m.id,message:String(error&&error.message||error)})}
};
