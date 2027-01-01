// Escena integrada (modo Explorar): the three questions of every echo in one picture —
//  ① where the transducer is: on the skin of a see-through chest, with the ribs and the numbered intercostal spaces;
//  ② what it points at: the beam leaves the probe and opens the heart by its own plane, inside that chest;
//  ③ what the screen shows: that cut face is drawn as the ultrasound image, registered with the screen beside it.
// Nothing here has geometry or acoustics of its own: the chest is the fitted thorax (thorax-fit.mjs), the plane is the
// pose of the probe, the cut is dissection.mjs on the patient view, the echo is the canvas of the screen laid on its
// sector. The probe is handled where it is: taken by its body it slides on the skin, by its marker it rotates, by the
// end of the beam it is aimed. A point under the pointer is marked in the heart and on the screen at once.
// The first part is pure (tests/scene.test.mjs); mountScene receives THREE and the app's objects.
import {poseFromState,toWorld,toPlane,inSector,dot,sub,cross,unit,BODY} from './geometry.mjs';
import {blendCamera} from './anatomy-transition.mjs';
import {probeDrawing} from './probe-where.mjs';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),deg=r=>r*180/Math.PI,wrap=d=>((d+540)%360+360)%360-180;
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)};

// ---------------------------------------------------------------- handling the probe (pure)
// The tilt and rock that point the beam at a world point, with the contact and the marker as they are. From
// poseFromState: d = (d0·cos t + n0·sin t)·cos r + u0·sin r, so both angles are exact (then limited to the probe's range).
export function aimAt(state,point,limits={tilt:[-60,60],rock:[-50,50]}){
 const b=poseFromState({...state,tilt:0,rock:0,rotation:0}),q=sub(point,b.origin);if(Math.hypot(...q)<1e-6)return {tilt:state.tilt,rock:state.rock};
 const w=unit(q);return {tilt:clamp(deg(Math.atan2(dot(w,b.n),dot(w,b.d))),...limits.tilt),rock:clamp(deg(Math.asin(clamp(dot(w,b.u),-1,1))),...limits.rock)}}
// Where the end of the beam (at `depth` from the contact, so on a sphere) meets the line of sight of the pointer: of the two
// points the one nearest to where it is now; beyond the edge of the sphere, the point of its rim closest to the pointer.
export function beamEndOnRay(eye,dir,origin,depth,now){const q=sub(eye,origin),b=dot(q,dir),h=b*b-dot(q,q)+depth*depth,at=t=>eye.map((x,i)=>x+dir[i]*t);if(h<=0)return at(-b);
 const A=at(-b-Math.sqrt(h)),B=at(-b+Math.sqrt(h)),far=P=>Math.hypot(...sub(P,now));return far(A)<far(B)?A:B}
// The rotation that turns the index marker toward a world point (its projection on the plane the probe turns in).
export function markerToward(state,point){const p=poseFromState(state),w=sub(point,p.origin),a=dot(w,p.u),b=dot(w,cross(p.d,p.u));
 if(Math.hypot(a,b)<1e-6)return state.rotation;return wrap(state.rotation+deg(Math.atan2(b,a)))}

// ---------------------------------------------------------------- layers (pure)
// t = 1: the skin as one sees the patient · around .5: glass chest with a window in front of the heart · 0: no chest
export function thoraxLook(t){t=clamp(+t||0,0,1);
 return {skin:.05*smooth(0,.3,t)+.95*smooth(.62,.97,t),rim:.5*smooth(0,.35,t),bone:.62*smooth(.02,.45,t),window:1-smooth(.62,.95,t),solid:t>.97,inside:1-smooth(.8,.97,t)}}
// The walk «De la sonda a la pantalla»: every layer at u (0…1). Each stage is complete when it is reached and rests there
// for half of its time, to be read and looked at; its words come with the change, not before.
export const WALK=[
 {id:'probe',step:1,name:'Dónde está la sonda',text:'Sobre la piel, en su espacio intercostal; la flecha es la marca del transductor.',at:{thorax:1,cut:0,echo:0,look:0}},
 {id:'glass',step:2,name:'El tórax deja ver el corazón',text:'Detrás de las costillas está el corazón; el haz sale de la sonda y lo alcanza.',at:{thorax:.5,cut:0,echo:0,look:.12}},
 {id:'cut',step:2,name:'El haz abre el corazón',text:'El plano del haz es un corte: se retira lo que queda delante y aparecen cavidades, septos y válvulas.',at:{thorax:.5,cut:1,echo:0,look:.5}},
 {id:'echo',step:3,name:'El corte se ve como ecografía',text:'Ese mismo corte, tal como lo devuelve el ultrasonido, en su sitio dentro del corazón.',at:{thorax:.45,cut:1,echo:1,look:.5}},
 {id:'screen',step:3,name:'Como en la pantalla',text:'Al mirarlo de frente coincide con la pantalla: mismo vértice, mismo lado del marcador, misma escala.',at:{thorax:.3,cut:1,echo:1,look:1}}
];
export const walkStart=i=>i/(WALK.length-1);
export function walkAt(u){u=clamp(+u||0,0,1);const f=u*(WALK.length-1),i=Math.min(WALK.length-2,Math.floor(f)),k=smooth(.5,.98,f-i),a=WALK[i].at,b=WALK[i+1].at,out={};
 for(const key of Object.keys(a))out[key]=a[key]+(b[key]-a[key])*k;
 return {...out,stage:Math.min(WALK.length-1,Math.floor(f+.4+1e-9))}}

// ---------------------------------------------------------------- the reading of the scene in three steps (pure)
// loc: probe-where.mjs chestLocation + {hour, beam}; path: what the central line crosses («VD 1,7 → VI 5,9», cm); main: the
// names worth reading in it (chambers, valves, great vessels); near: {name, score, shows};
// seen: the chambers and vessels that take up the sector, when the plane is not one of the teaching views
export function beamChain(path,main=null,max=5){const out=[];for(const part of String(path||'').split(' → ')){const m=/^(.*) (\d+,\d)$/.exec(part);if(!m||main&&!main.has(m[1])||out.some(x=>x[0]===m[1]))continue;out.push([m[1],m[2]])}return out.slice(0,max)}
export function sceneReading({loc,hourWords='',path='',main=null,near=null,seen=[]}){const chain=beamChain(path,main);
 const where=loc?[loc.level,(loc.line||'').toLowerCase()].filter(Boolean).join(', '):'—';
 return [
  {step:1,title:'La sonda',main:where,sub:loc?`Marcador a las ${loc.hour} h${hourWords?` (${hourWords})`:''} · ${loc.beam?.text||''}`.replace(/ · $/,''):''},
  {step:2,title:'El haz atraviesa',main:chain.length?chain.map(c=>c[0]).join(' → '):'Ninguna cavidad en su eje',sub:chain.length?`a ${chain.map(c=>c[1]).join(' · ')} cm de la sonda`:'Apunta el haz hacia el corazón'},
  {step:3,title:'La pantalla muestra',main:near?near.score>=70?near.name:near.score>=45?`Cerca de: ${near.name}`:'Un plano intermedio':'Un plano sin vista de referencia',sub:[near?`${near.score} %`:'',near?.score>=70&&near.shows?near.shows.slice(0,2).join(', '):seen.slice(0,6).join(', ')].filter(Boolean).join(' · ')}
 ]}
// «up» of the camera between the patient (head up) and the screen (rolled as the echo is presented): the roll is left for the end
export function uprightUp(cam,screenUp,look){const k=smooth(.55,1,look),dir=unit(sub(cam.pos,cam.target)),flat=v=>{const q=sub(v,dir.map(x=>x*dot(v,dir)));return Math.hypot(...q)<1e-3?null:unit(q)};
 const a=flat([0,0,1])||flat(screenUp),b=flat(screenUp)||a,ang=Math.atan2(dot(cross(a,b),dir),dot(a,b))*k,s=cross(dir,a);return a.map((x,i)=>x*Math.cos(ang)+s[i]*Math.sin(ang))}
// How many times farther the camera has to be for these points to stay in the picture (1 when they already do): along its
// own line of sight, so nothing turns. fov in degrees (vertical); margin = fraction of the half picture that may be used.
export function fitFactor(cam,points,fov,aspect,margin=.88){const v=sub(cam.pos,cam.target),d=Math.hypot(...v),dir=unit(v),r=cross(cam.up,dir);if(!(d>0)||Math.hypot(...r)<1e-6)return 1;
 const right=unit(r),up=cross(dir,right),t=Math.tan(fov*Math.PI/360)*margin;let need=d;
 for(const p of points){const q=sub(p,cam.target);need=Math.max(need,dot(q,dir)+Math.max(Math.abs(dot(q,up))/t,Math.abs(dot(q,right))/(t*aspect)))}return need/d}
// corners of the sector in the plane (x lateral, y depth): vertex, marker side, other side
export function sectorCorners(pose){const a=pose.sector*Math.PI/360,x=pose.depth*Math.sin(a),y=pose.depth*Math.cos(a);return [[0,0],[x,y],[-x,y]]}

// ---------------------------------------------------------------- the scene
// api: {view (patient view), dissect, beam (on that view), state(), pose(), limits, skinAt(clientX,clientY)→{x,z}|null,
//  setProbe(partial state), nudge(key,delta), setDragging(on), refine(), location(), hourWords(h), nearest()→{name,score},
//  faceOn(), projection(), scan (canvas), info(x,y)→{name,tissue,depthCm,entry}|null, onPick(info), bones()→[mesh], link (svg)}
export function mountScene({THREE,...api}){
 const {view,dissect,beam}=api,host=view.host,cam=view.camera,orbit=view.orbit;
 const layer=document.createElement('div');layer.className='sc-layer';layer.hidden=true;host.append(layer);
 const handle=(cls,label,tip,keys)=>{const b=document.createElement('button');b.type='button';b.className='sc-handle '+cls;b.setAttribute('aria-label',label);b.innerHTML=`<span>${tip}</span>`;b.onkeydown=e=>{const m=keys[e.key];if(!m)return;e.preventDefault();e.stopPropagation();api.nudge(...m)};layer.append(b);return b};
 const grips={
  slide:handle('slide','Sonda: arrastra para deslizarla sobre la piel; flechas para moverla','Desliza',{ArrowLeft:['x',-.003],ArrowRight:['x',.003],ArrowUp:['z',.003],ArrowDown:['z',-.003]}),
  turn:handle('turn','Marcador: arrastra para rotar la sonda; flechas para rotarla','Gira',{ArrowLeft:['rotation',-5],ArrowRight:['rotation',5],ArrowUp:['rotation',-5],ArrowDown:['rotation',5]}),
  aim:handle('aim','Extremo del haz: arrastra para apuntarlo; flechas para inclinar y bascular','Apunta',{ArrowLeft:['rock',-3],ArrowRight:['rock',3],ArrowUp:['tilt',3],ArrowDown:['tilt',-3]})};
 const dotEl=document.createElement('i');dotEl.className='sc-dot';dotEl.hidden=true;layer.append(dotEl);
 const svg=api.link,NS='http://www.w3.org/2000/svg',line=cls=>{const l=document.createElementNS(NS,'line');l.setAttribute('class',cls);svg.append(l);return l};
 const ties=[line('tie'),line('tie marker'),line('tie')],ray3=line('ray'),ray2=line('ray'),mark2=document.createElementNS(NS,'circle');mark2.setAttribute('r','5');mark2.setAttribute('class','mark');svg.append(mark2);
 const tip=document.createElement('div');tip.className='sc-tip';tip.hidden=true;document.body.append(tip);

 // --- chest: glass with the edges denser than the middle, and a window in front of the heart
 const shared={uWin:{value:new THREE.Vector4(0,0,1,0)},uRes:{value:new THREE.Vector2(1,1)},uNear:{value:1}};
 function glass(color,own){const m=new THREE.MeshStandardMaterial({color,roughness:.55,metalness:0,side:THREE.DoubleSide,transparent:true,opacity:1,depthWrite:false});
  m.onBeforeCompile=s=>{Object.assign(s.uniforms,shared,own);
   s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>
uniform vec4 uWin;uniform vec2 uRes;uniform float uNear;uniform float uBase;uniform float uRim;`).replace('#include <opaque_fragment>',`#include <opaque_fragment>
float scF=pow(1.-min(1.,abs(dot(normalize(vViewPosition),normal))),2.2);
vec2 scP=(gl_FragCoord.xy/uRes*2.-1.)*vec2(uRes.x/uRes.y,1.);
float scHole=smoothstep(uWin.z*.62,uWin.z*1.2,distance(scP,uWin.xy));
float scFront=step(vViewPosition.z,uNear);
gl_FragColor.a=clamp(uBase+uRim*scF,0.,1.)*mix(1.,scHole*.94+.06,uWin.w*scFront);`)};
  return m}
 const skinU={uBase:{value:.05},uRim:{value:.5}},boneU={uBase:{value:.3},uRim:{value:.4}};
 const skin=glass(0xb2c3ce,skinU),bone=glass(0xe9dfca,boneU);
 const bones=api.bones(),saved=new Map();

 const S={thorax:.5,cut:1,echo:1,look:.5};let on=false,free=false,A=null,last=0,walk=null,held=null,pointer=null,sink=()=>{},lastWords='';
 const layers={get:()=>({...S})};
 function setLayer(key,v,{user=true}={}){if(!(key in S))return;S[key]=clamp(+v||0,0,1);if(key==='look')free=false;if(user&&walk)stopWalk();
  if(key==='cut')dissect.setAmount(S.cut);if(key==='echo')dissect.setEcho(S.echo);sink()}

 function enter(){if(on)return;on=true;view.sceneOn=true;layer.hidden=false;svg.removeAttribute('hidden');free=false;
  saved.set(view.torso,{m:view.torso.material,o:view.torso.renderOrder});view.torso.material=skin;view.torso.renderOrder=12;
  for(const b of bones){saved.set(b,{m:b.material,o:b.renderOrder});b.material=bone;b.renderOrder=11}
  for(const x of view.torso.extras||[])x.visible=false;
  saved.set('orbit',{l:orbit.mouseButtons.LEFT,r:orbit.mouseButtons.RIGHT,t:orbit.touches.ONE,min:orbit.minDistance,pos:cam.position.clone(),tg:orbit.target.clone(),up:cam.up.clone()});
  orbit.mouseButtons.LEFT=THREE.MOUSE.ROTATE;orbit.mouseButtons.RIGHT=THREE.MOUSE.PAN;orbit.touches.ONE=THREE.TOUCH.ROTATE;orbit.minDistance=.14;
  dissect.setEnabled(true);dissect.setAmount(S.cut);dissect.setEcho(S.echo);dissect.setSolidEcho(true);beam.setEnabled(true);last=0;update()}
 function leave(){if(!on)return;stopWalk();on=false;view.sceneOn=false;layer.hidden=true;svg.setAttribute('hidden','');tip.hidden=true;pointer=null;held=null;
  for(const [o,x] of saved)if(o.isMesh){o.material=x.m;o.renderOrder=x.o;o.visible=true}
  for(const x of view.torso.extras||[])x.visible=true;view.fan.visible=view.border.visible=view.ray.visible=true;
  const q=saved.get('orbit');orbit.mouseButtons.LEFT=q.l;orbit.mouseButtons.RIGHT=q.r;orbit.touches.ONE=q.t;orbit.minDistance=q.min;cam.position.copy(q.pos);orbit.target.copy(q.tg);cam.up.copy(q.up);orbit.update();saved.clear();
  dissect.setEcho(0);dissect.setSolidEcho(false);dissect.setEnabled(false);beam.setEnabled(false);host.style.removeProperty('--sc-in')}

 // --- camera: from facing the patient (0) to facing the cut as the screen does (1); turning the scene by hand frees it
 orbit.addEventListener('start',()=>{if(on){free=true;sink()}});
 function patientFraming(p){const c=dissect.centre,t=[0,1,2].map(i=>c[i]*.62+p.origin[i]*.38),asp=cam.aspect||1.4,d=.62*Math.max(1,1.18/asp),v=[.25,-.94,.20],l=Math.hypot(...v);return {pos:t.map((x,i)=>x+v[i]/l*d),target:t,up:[0,0,1]}}
 function goal(){const p=api.pose();if(!p)return null;const a=patientFraming(p),b=api.faceOn();if(!b)return a;const asp=cam.aspect||1.4,f=1.06*Math.max(1,1.12/asp);
  // the patient stays upright while the view turns; only near the screen's own view does the scene roll to match it
  const c=blendCamera(a,{...b,pos:b.pos.map((x,i)=>b.target[i]+(x-b.target[i])*f)},S.look),out={...c,up:uprightUp(c,b.up,S.look)};
  // the grips of the probe have to be within reach; the screen's own view keeps its framing
  const w=places(p),k=1+(fitFactor(out,[w.slide,w.turn,w.aim],cam.fov,asp)-1)*(1-smooth(.6,1,S.look));return k>1?{...out,pos:out.pos.map((x,i)=>out.target[i]+(x-out.target[i])*k)}:out}
 function stepCamera(dt,snap){if(free){const z=new THREE.Vector3(0,0,1),dir=cam.position.clone().sub(orbit.target).normalize();if(Math.abs(dir.z)<.92)cam.up.lerp(z,1-Math.exp(-dt/.5)).normalize();return}
  if(held)return;const g=goal();if(!g)return;const cur={pos:cam.position.toArray(),target:orbit.target.toArray(),up:cam.up.toArray()},c=snap?g:blendCamera(cur,g,1-Math.exp(-dt/(walk?.playing?.12:.28)));
  cam.position.set(...c.pos);orbit.target.set(...c.target);cam.up.set(...c.up);cam.lookAt(orbit.target)}

 // --- handles of the probe
 const v3=new THREE.Vector3(),rayc=new THREE.Raycaster();
 const toScreen=w=>{v3.set(...w).project(cam);return [(v3.x*.5+.5)*host.clientWidth,(-v3.y*.5+.5)*host.clientHeight,v3.z<1]};
 const rayAt=(cx,cy)=>{const r=view.renderer.domElement.getBoundingClientRect();rayc.setFromCamera(new THREE.Vector2((cx-r.left)/r.width*2-1,1-(cy-r.top)/r.height*2),cam);return rayc.ray};
 const onPlane=(ray,point,normal)=>{const n=normal.reduce((s,x,i)=>s+x*ray.direction.getComponent(i),0);if(Math.abs(n)<.12)return null;const t=point.reduce((s,x,i)=>s+(x-ray.origin.getComponent(i))*normal[i],0)/n;return t>0?[0,1,2].map(i=>ray.origin.getComponent(i)+ray.direction.getComponent(i)*t):null};
 const places=(p,w=probeDrawing(BODY.k))=>({slide:p.origin.map((x,i)=>x-p.d[i]*w.slide*w.scale),turn:p.origin.map((x,i)=>x+p.u[i]*w.turn*w.scale-p.d[i]*.004*w.length*w.scale),aim:toWorld(p,0,p.depth)});
 const camDir=()=>{const d=new THREE.Vector3();cam.getWorldDirection(d);return d.toArray()};
 for(const [kind,el] of Object.entries(grips)){
  el.onpointerdown=e=>{if(e.button)return;e.preventDefault();el.setPointerCapture(e.pointerId);el.focus({preventScroll:true});stopWalk();const r=host.getBoundingClientRect(),p=api.pose();if(!p)return;const s=toScreen(kind==='slide'?p.origin:places(p)[kind]);held={kind,dx:r.left+s[0]-e.clientX,dy:r.top+s[1]-e.clientY};el.classList.add('held','known');layer.classList.add('busy');api.setDragging(true)};
  el.onpointermove=e=>{if(held?.kind!==kind)return;const st=api.state(),p=poseFromState(st),x=e.clientX+held.dx,y=e.clientY+held.dy;
   if(kind==='slide'){const q=api.skinAt(x,y);if(q)api.setProbe(q)}
   else if(kind==='turn'){const P=onPlane(rayAt(x,y),p.origin,p.d);
    if(P)api.setProbe({rotation:markerToward(st,P)});
    else{const o=toScreen(p.origin),m=toScreen(places(p).turn),r=host.getBoundingClientRect(),was=Math.atan2(m[1]-o[1],m[0]-o[0]),is=Math.atan2(y-r.top-o[1],x-r.left-o[0]),sg=dot(camDir(),p.d)>0?1:-1;api.setProbe({rotation:wrap(st.rotation+sg*deg(Math.atan2(Math.sin(is-was),Math.cos(is-was))))})}} // the probe seen from the side: the turn read on the screen
   else{const ray=rayAt(x,y);api.setProbe(aimAt(st,beamEndOnRay(ray.origin.toArray(),ray.direction.toArray(),p.origin,p.depth,toWorld(p,0,p.depth)),api.limits))}};
  const end=()=>{if(held?.kind!==kind)return;held=null;el.classList.remove('held');layer.classList.remove('busy');api.setDragging(false);api.refine()};el.onpointerup=end;el.onpointercancel=end;el.onlostpointercapture=end}

 // --- one point, in the heart and on the screen at once
 const scan=api.scan;
 const scanPoint=e=>{const q=api.projection(),p=api.pose();if(!q?.scale||!p)return null;const r=scan.getBoundingClientRect(),x=(e.clientX-r.left-q.cx)/q.scale,y=(e.clientY-r.top-q.cy)/(q.scale*(q.ySign??1));return inSector(x,y,p)?[x,y]:null};
 const planePoint=e=>{const p=api.pose();if(!p||S.cut<.4)return null;const P=onPlane(rayAt(e.clientX,e.clientY),p.origin,p.n);if(!P)return null;const [x,y]=toPlane(p,P);return inSector(x,y,p)?[x,y]:null};
 const setPointer=(xy,e,from)=>{pointer=xy?{xy,cx:e.clientX,cy:e.clientY,from}:null};
 scan.addEventListener('pointermove',e=>{if(on)setPointer(scanPoint(e),e,'screen')});scan.addEventListener('pointerleave',()=>{pointer=null});
 const canvas=view.renderer.domElement;let down=null;
 canvas.addEventListener('pointermove',e=>{if(on)setPointer(e.buttons?null:planePoint(e),e,'heart')});canvas.addEventListener('pointerleave',()=>{pointer=null});
 canvas.addEventListener('pointerdown',e=>{down=[e.clientX,e.clientY]});
 canvas.addEventListener('click',e=>{if(!on||!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>5)return;const xy=planePoint(e);if(xy)api.onPick(api.info(...xy))});
 const put=(l,a,b)=>{const off=!a||!b;l.setAttribute('visibility',off?'hidden':'visible');if(off)return;l.setAttribute('x1',a[0]);l.setAttribute('y1',a[1]);l.setAttribute('x2',b[0]);l.setAttribute('y2',b[1])};
 function drawLinks(p){const q=api.projection(),r=host.getBoundingClientRect(),s=scan.getBoundingClientRect(),inHeart=w=>{const a=toScreen(w);return a[2]&&a[0]>-40&&a[0]<r.width+40&&a[1]>-40&&a[1]<r.height+40?[r.left+a[0],r.top+a[1]]:null},onScreen=([x,y])=>q?.scale&&s.width?[s.left+q.cx+x*q.scale,s.top+q.cy+y*q.scale*(q.ySign??1)]:null;
  const C=sectorCorners(p),side=s.left>=r.right-2; // the lines that tie the sector to the screen need both side by side
  C.forEach((c,i)=>put(ties[i],side&&S.echo>.5&&!pointer?inHeart(toWorld(p,...c)):null,onScreen(c)));
  if(!pointer){for(const l of [ray3,ray2])put(l,null,null);mark2.setAttribute('visibility','hidden');dotEl.hidden=tip.hidden=true;return}
  const w=toWorld(p,...pointer.xy),a=toScreen(w),b=onScreen(pointer.xy);put(ray3,inHeart(p.origin),inHeart(w));put(ray2,onScreen([0,0]),b);
  dotEl.hidden=false;dotEl.style.transform=`translate(${a[0]}px,${a[1]}px)`;if(b){mark2.setAttribute('cx',b[0]);mark2.setAttribute('cy',b[1]);mark2.setAttribute('visibility','visible')}
  const i=api.info(...pointer.xy),words=i?`<b>${i.name||i.tissue||'Sin tejido del corte aquí'}</b>${i.name&&i.tissue&&i.tissue!==i.name?`<span>${i.tissue}</span>`:''}<small>a ${i.depthCm.toFixed(1).replace('.',',')} cm de la sonda</small>`:'';
  if(words!==lastWords){lastWords=words;tip.innerHTML=words}tip.hidden=!words;
  const W=tip.offsetWidth||140;tip.style.left=clamp(pointer.cx+16,8,innerWidth-W-8)+'px';tip.style.top=clamp(pointer.cy+18,8,innerHeight-(tip.offsetHeight||40)-8)+'px'}

 // --- the walk
 function startWalk(u=0){walk={u,playing:true};free=false;applyWalk();sink()}
 function stopWalk(){if(!walk)return;walk=null;sink()}
 function applyWalk(){const w=walkAt(walk.u);for(const k of Object.keys(S))S[k]=w[k];dissect.setAmount(S.cut);dissect.setEcho(S.echo)}
 function stepWalk(dt){if(!walk?.playing)return;walk.u=Math.min(1,walk.u+dt/(6*(WALK.length-1)));applyWalk();if(walk.u>=1)walk.playing=false;sink()}

 // --- reading, on every new plane
 let reading=null;
 function update(){if(!on||!api.pose())return;const loc=api.location(),all=[...(beam.contents()?.values()||[])],wide=all.filter(e=>(e.prio===0||e.prio===2)&&e.size),most=Math.max(1,...wide.map(e=>e.size)),seen=wide.filter(e=>e.size>most*.22).sort((a,b)=>a.prio-b.prio||b.size-a.size).map(e=>e.short); // what takes up a real part of the picture
  reading=sceneReading({loc,hourWords:loc?api.hourWords(loc.hour):'',path:beam.path,main:new Set(all.filter(e=>e.prio<=2).map(e=>e.short)),near:api.nearest(),seen:[...new Set(seen)]});sink()}

 function frame(now){if(!on)return;const dt=last?Math.min(.1,(now-last)/1000):0,snap=!last;last=now;const p=api.pose();if(!p)return;
  stepWalk(dt);stepCamera(dt,snap);
  const L=thoraxLook(S.thorax),W=host.clientWidth,H=host.clientHeight,pr=view.renderer.getPixelRatio();
  skinU.uBase.value=L.skin;skinU.uRim.value=L.rim*.9;boneU.uBase.value=L.bone*.55;boneU.uRim.value=L.bone*.6;
  skin.depthWrite=L.solid;view.torso.visible=L.skin+L.rim>.01;for(const b of bones)b.visible=L.bone>.01&&!L.solid;
  // the window: a disc over the heart as the camera sees it; only what lies between the camera and the heart opens
  cam.updateMatrixWorld();v3.set(...dissect.centre).applyMatrix4(cam.matrixWorldInverse);const depth=-v3.z,rad=dissect.radius*1.12/(depth*Math.tan(cam.fov*Math.PI/360));v3.set(...dissect.centre).project(cam);
  shared.uRes.value.set(W*pr,H*pr);shared.uWin.value.set(v3.x*W/H,v3.y,rad,L.window);shared.uNear.value=depth;
  host.style.setProperty('--sc-in',L.inside.toFixed(2));view.fan.visible=view.border.visible=view.ray.visible=L.inside>.05; // under the skin the beam is not seen
  const at=places(p);for(const [k,el] of Object.entries(grips)){const [x,y,ok]=toScreen(at[k]),hide=!ok||x<-10||x>W+10||y<-10||y>H+10||(k==='aim'&&L.inside<.3);el.hidden=hide;if(!hide)el.style.transform=`translate(${clamp(x,14,W-14).toFixed(1)}px,${clamp(y,14,H-14).toFixed(1)}px)`}
  drawLinks(p)}

 return {enter,leave,frame,update,setLayer,layers:()=>({...S}),dissect,beam,startWalk,stopWalk,
  walkTo(u){walk={u:clamp(u,0,1),playing:false};free=false;applyWalk();sink()},pauseWalk(){if(walk){walk.playing=!walk.playing;if(walk.playing&&walk.u>=1)walk.u=0;sink()}},
  recentre(){free=false;sink()},set onChange(f){sink=f||(()=>{})},
  get on(){return on},get free(){return free},get walk(){return walk?{u:walk.u,playing:walk.playing,stage:walkAt(walk.u).stage}:null},get reading(){return reading},
  grips:()=>Object.fromEntries(Object.entries(grips).map(([k,e])=>{const r=e.getBoundingClientRect();return [k,e.hidden?null:[r.left+r.width/2,r.top+r.height/2]]}))};
}
