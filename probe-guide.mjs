// Reference of the probe: where it is on the chest and what moving it will bring into the image.
//  · On the view «Sonda en el tórax»: the intercostal spaces numbered along the left sternal border, a line of text with the
//    position in bedside words (probe-where.mjs), the direction of the index marker drawn on the skin, and a small profile
//    of the same scene seen from the patient's left, where the angulation of the beam shows.
//  · Under each maneuver of the probe: what enters (+) or leaves (−) the beam, and after how much movement, in each
//    direction (scout.mjs). A click makes the movement; pointing at it draws the plane it leads to.
import * as THREE from 'three';
import {surface,skinParams,poseFromState,BODY} from './geometry.mjs';
import {chestLandmarks,chestLocation,levelOf,markerHour,markerWords,beamWords} from './probe-where.mjs';
import {candidates,forecast,MANEUVERS} from './scout.mjs';

const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
const MANEUVER_NAME={x:'Deslizar lateral',z:'Deslizar vertical',rotation:'Rotar',tilt:'Inclinar',rock:'Bascular'};

// api: {view (patient view), bones():[{name,positions}], hearts:[{id,positions,indices}], beam, limits, nudge(key,delta),
//       preview(pose|null), blocked():boolean}
export function mountProbeGuide(api){
 const {view,beam}=api,host=view.host,layer=el('div','probe-guide');host.append(layer);
 const where=el('div','probe-where'),whereMain=el('b'),whereLine=el('span'),whereSub=el('span');where.append(whereMain,whereLine,whereSub);where.setAttribute('aria-live','polite');layer.append(where);
 const inset=el('div','probe-inset');inset.append(el('span',null,'perfil'));inset.title='La misma escena vista desde la izquierda del paciente: el frente del tórax queda a la izquierda';layer.append(inset);
 const marks=[]; // {el, world:[x,y,z], space?}
 let L=null,current=null;

 // the direction of the index marker, drawn on the skin beside the probe
 const teal=new THREE.MeshBasicMaterial({color:0x63ddc8,depthTest:false,transparent:true}),arrow=new THREE.Group();
 const shaft=new THREE.Mesh(new THREE.CylinderGeometry(.0017,.0017,.03,8),teal);shaft.rotation.z=Math.PI/2;shaft.position.set(.026,.004,0);
 const head=new THREE.Mesh(new THREE.ConeGeometry(.0055,.014,12),teal);head.rotation.z=-Math.PI/2;head.position.set(.047,.004,0);
 arrow.add(shaft,head);arrow.renderOrder=9;for(const m of [shaft,head])m.renderOrder=9;view.probe.add(arrow);view.probe.userData.arrow=arrow;
 view.fan.material.opacity=.2;view.border.material.opacity=1;

 // profile: the same scene from the patient's left (front of the chest to the left of the picture). It is drawn into a
 // texture only when something changed (probe, patient, size) and copied to the corner on every frame: drawing the whole
 // scene twice per frame would cost a third of the frame rate on a computer without a graphics card.
 const side=new THREE.OrthographicCamera(-.2,.2,.25,-.25,.01,5);side.up.set(0,0,1);
 let target=null,dirty=true,age=0;
 const quadScene=new THREE.Scene(),quadCam=new THREE.OrthographicCamera(-1,1,1,-1,0,1),quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.MeshBasicMaterial({depthTest:false,depthWrite:false,toneMapped:false}));quadScene.add(quad);
 function renderInset(){
  // at most 38 % of the width and 46 % of the height of the view: a reference in a corner, not a second picture
  const W=host.clientWidth,H=host.clientHeight,h=Math.round(Math.min(180,W*.38*1.2,H*.46)),w=Math.round(h/1.2);
  if(W<210||h<96){inset.hidden=true;return}
  inset.hidden=false;inset.style.width=w+'px';inset.style.height=h+'px';
  const r=view.renderer,pr=r.getPixelRatio(),tw=Math.round(w*pr),th=Math.round(h*pr);
  if(!target||target.width!==tw||target.height!==th){target?.dispose();target=new THREE.WebGLRenderTarget(tw,th,{samples:4});quad.material.map=target.texture;quad.material.needsUpdate=true;dirty=true}
  if(dirty||++age>90){dirty=false;age=0;
   const cx=L?L.midX:0,half=.27;side.left=-half*w/h;side.right=half*w/h;side.top=half;side.bottom=-half;side.updateProjectionMatrix();
   side.position.set(cx+1.2,.02,.035);side.lookAt(cx,.02,.035);
   r.setRenderTarget(target);r.setClearColor(0x0c151c);r.clear();r.render(view.scene,side);r.setRenderTarget(null);r.setClearColor(0x0a1016)}
  const x=W-w-6,y=H-h-6; // top right corner (WebGL counts from the bottom)
  r.setScissorTest(true);r.setViewport(x,y,w,h);r.setScissor(x,y,w,h);r.render(quadScene,quadCam);r.setScissorTest(false);r.setViewport(0,0,W,H);
 }

 // numbered intercostal spaces along the left sternal border, the notch and the xiphoid
 function skinPoint(x,z){const [sx,sz]=skinParams([x,L.frontY,z]);return surface(sx,sz)}
 function refit(){
  for(const m of marks)m.el.remove();marks.length=0;L=chestLandmarks(api.bones());
  const a=L.sternumHalf+.014,ribs=L.ribs.l;
  for(let k=1;k<ribs.length;k++){const z0=levelOf(ribs[k-1],a),z1=levelOf(ribs[k],a);if(z0==null||z1==null||k>6)continue;
   const e=el('i','eic',String(k));layer.append(e);marks.push({el:e,world:skinPoint(L.midX,(z0+z1)/2),space:k})}
  for(const [text,z] of [['horquilla',L.notchZ+.004],['xifoides',L.xiphoidZ+.004]]){const e=el('i','landmark',text);layer.append(e);marks.push({el:e,world:skinPoint(L.midX,z)})}
  dirty=true;if(current)describe(current.pose,current.state);
 }
 const v3=new THREE.Vector3();
 function frame(){
  const W=host.clientWidth,H=host.clientHeight,cam=view.camera,ir=inset.hidden?null:[W-inset.offsetWidth-8,inset.offsetHeight+8];
  for(const m of marks){v3.set(...m.world).project(cam);const x=(v3.x*.5+.5)*W,y=(-v3.y*.5+.5)*H;
   const off=v3.z>1||x<4||x>W-4||y<4||y>H-where.offsetHeight-4||(ir&&x>ir[0]&&y<ir[1]);m.el.hidden=off;if(!off)m.el.style.transform=`translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%,-50%)`}
 }
 // inward normal of the skin under the probe
 function skinNormal(state){const o=surface(state.x,state.z),e=.002,ax=surface(state.x+e,state.z).map((c,i)=>c-o[i]),az=surface(state.x,state.z+e).map((c,i)=>c-o[i]);
  let n=[ax[1]*az[2]-ax[2]*az[1],ax[2]*az[0]-ax[0]*az[2],ax[0]*az[1]-ax[1]*az[0]];const l=Math.hypot(...n)||1;n=n.map(c=>c/l);return n[1]<0?n.map(c=>-c):n}
 function describe(pose,state){
  const loc=chestLocation(pose.origin,L),hour=markerHour(pose.u),bw=beamWords(pose.d,skinNormal(state));
  whereMain.textContent=loc.level;whereLine.textContent=loc.line;whereLine.hidden=!loc.line;whereSub.textContent=`Marcador ${hour} h (${markerWords(hour)}) · ${bw.text}`;
  where.title=`${loc.text}${loc.note?' · '+loc.note:''}. Marcador: reloj sobre el tórax visto de frente (12 cabeza, 3 izquierda del paciente). Haz: hacia dónde se aparta de la perpendicular a la piel.`;
  for(const m of marks)if(m.space)m.el.classList.toggle('here',loc.region==='space'?loc.space===m.space:(loc.region==='rib'||loc.region==='cartilage')&&(m.space===loc.rib||m.space===loc.rib-1));
  return {...loc,hour,beam:bw};
 }

 // ---- what each maneuver would bring ----
 const hints={};
 for(const key of MANEUVERS){const range=document.getElementById('control-'+key);if(!range)continue;const box=el('div','next');
  const lo=el('button','lo'),hi=el('button','hi');lo.type=hi.type='button';box.append(lo,hi);range.after(box);hints[key]={'-1':lo,'1':hi};
  for(const [dir,b] of [[-1,lo],[1,hi]]){
   b.onclick=()=>{const h=b._hint;if(h&&!api.blocked())api.nudge(key,dir*h.step)};
   const show=on=>{const h=b._hint;api.preview(on&&h&&current?poseFromState({...current.state,[key]:h.value}):null)};
   b.onmouseenter=b.onfocus=()=>show(true);b.onmouseleave=b.onblur=()=>show(false)}}
 const amount=(key,step)=>key==='x'||key==='z'?`${Math.round(step*BODY.k*1000)} mm`:`${step}°`;
 const some=a=>a.length>2?`${a.slice(0,2).join(', ')} (+${a.length-2})`:a.join(', ');
 function showHints(fc){
  for(const key of MANEUVERS)for(const dir of [-1,1]){const b=hints[key]?.[dir];if(!b)continue;const h=fc?fc[key][dir]:null;b._hint=h;b.replaceChildren();
   b.disabled=!h;if(!h){b.append(el('span','amt',dir<0?'◂':'▸'),el('span','none',fc?'sin cambios':''));b.title=fc?'Con este movimiento no entra ni sale ninguna estructura principal':'';continue}
   const parts=[el('span','amt',(dir<0?'◂ ':'▸ ')+amount(key,h.step))];
   if(h.plus.length)parts.push(el('span','in','+ '+some(h.plus)));else parts.push(el('span','out','− '+some(h.minus)));
   b.append(...parts);
   b.title=`${MANEUVER_NAME[key]} ${dir<0?'−':'+'}${amount(key,h.step)}${h.plus.length?' · entra: '+h.plus.join(', '):''}${h.minus.length?' · sale: '+h.minus.join(', '):''} · clic para hacerlo`}
 }
 // The forecast looks at the central part of the image (70 % of the sector, 94 % of the depth): a structure that only
 // touches a far corner of the sector has not come into view in any useful sense.
 // chambers, valves, great vessels, pulmonary arteries and veins, the papillary muscles of the LV (they mark the level of a
 // short axis) and the coronary sinus; not the papillary muscles of the RV nor the coronary arteries
 const worthNaming=e=>e.prio<=2||(e.prio===3&&!/^Músculo papilar .* · VD$/.test(e.name))||e.name==='Seno coronario';
 const central=p=>({...p,sector:p.sector*.7,depth:p.depth*.94});
 let worker=null,ready=false,seq=0,timer=0,pendingCands=null,last=null;
 try{worker=new Worker('scout-worker.mjs',{type:'module'});
  worker.onmessage=e=>{const m=e.data;if(m.type==='ready'){ready=true;if(current)schedule();return}
   if(m.type!=='scout'||m.id!==seq||!pendingCands)return;const {cands,poses}=pendingCands;
   const base=beam.contentsFor(m.results[0],poses[0]);
   last=forecast(base,cands.map((c,i)=>({...c,contents:beam.contentsFor(m.results[i+1],poses[i+1])})),worthNaming);showHints(last)};
  worker.onerror=()=>{ready=false;showHints(null)};
  worker.postMessage({type:'init',meshes:api.hearts});
 }catch{worker=null}
 function schedule(){if(!worker||!ready||!current)return;clearTimeout(timer);timer=setTimeout(()=>{
  const cands=candidates(current.state,api.limits),poses=[current.pose,...cands.map(c=>poseFromState({...current.state,[c.key]:c.value}))].map(central);
  pendingCands={cands,poses};worker.postMessage({type:'scout',id:++seq,poses})},140)}

 function update(pose,state){dirty=true;current={pose,state:{...state}};const d=L?describe(pose,state):null;schedule();return d}
 refit();
 return {update,frame,renderInset,refit,get location(){return current&&L?describe(current.pose,current.state):null},get forecast(){return last}};
}
