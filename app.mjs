import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {PRESETS,defaultState,poseFromState,toWorld,toPlane,inSector,surface,chestRadius,chestDepth,rad,sub,norm} from './geometry.mjs';
import {scanYSign,screenToPlane,CHEST_Y,CHEST_X,placeAtlasPositions,BODY,setBodyScale,physical,tightenSkin,setBodyFit,skinParams,placeThorax} from './geometry.mjs';
import {bodyFor} from './thorax-fit.mjs';
import {PATIENTS,PATIENT_BY_ID,bsaHaycock,bodyScale,describePatient,ageYears} from './patient.mjs';
import {PHN,PHN_SOURCE,zScore,formatZ} from './zscores.mjs';
import {mountTutor} from './tutor.mjs';
import {mountVideoImage} from './video-image.mjs';
import {mountReferenceClips} from './reference-clips.mjs';
import {createVideoRecorder,recordingExtension} from './recording-format.mjs';
import {initialDisplay,mountInstrument,applyDisplayTone,boundedCursor,distanceMM} from './instrument.mjs';
import {createSimEngine,CINE_PHASES} from './sim-engine.mjs';
import {BREATH_BEATS} from './breath.mjs';
import {scanConvert,COLOR_MAP} from './bmode.mjs';
import {VIEW_INFO,VIEW_CARD,nearestView,markerClock,describeManeuver,VIEWS_VERSION} from './views.mjs';
import {mountPlaneMap,WINDOW_COLORS} from './plane-map.mjs';
import {mountCoach} from './coach.mjs';
import {mountCHD} from './chd-panel.mjs';
import {mountExam} from './exam.mjs';
import {shorteningFraction} from './mmode.mjs';
import {traceVTI} from './spectral.mjs';
import {SHEET} from './calc.mjs';
import {mountDrills} from './drills.mjs';
import {mountPhoneProbe} from './phone-probe.mjs';
import {VARIANT_BY_ID} from './chd-data.mjs';
import {roiAround} from './flow.mjs';
import {HeartMotion,gunzip,ventricularContraction} from './tissue.mjs';
import {mountBeamMap} from './beam-map.mjs';
import {mountCabina} from './cabina.mjs';
import {mountProbeGuide} from './probe-guide.mjs';
import {mountProtocol} from './protocol-panel.mjs';
import {mountFunctionLab} from './function-panel.mjs';
import {mountTour} from './tour.mjs';
import {buildValves,sliceValves} from './valves.mjs';
import {createSketch} from './sketch.mjs';
import {mountLessons} from './lesson-panel.mjs';
import {mountStudy} from './study.mjs';
import {mountPhysics} from './physics.mjs';
import {parseLink,formatLink,numParam} from './links.mjs';
import {explainPixel,pixelOf} from './pixel-trace.mjs';
import {tag} from './provenance.mjs';
import {LESIONS,PVR,systolicPressure} from './shunt-model.mjs';
import {ecgValue,setHeartRate} from './cycle.mjs';
import {mountDissection,SECTION_MESH} from './dissection.mjs';
import {mountScene} from './scene.mjs';
import {tissueName,entryOfMesh,meshOfTissue} from './anatomy-registry.mjs';
import {markerWords,probeDrawing} from './probe-where.mjs';
import {mountExplore} from './explore.mjs';
import {mountResolver} from './resolver-panel.mjs';

// patient size first: every default depth below is scaled to it
const PATIENT_KEY='cardiolab.patient.v1';let patient=(()=>{try{return PATIENT_BY_ID[localStorage.getItem(PATIENT_KEY)]}catch{return null}})()||PATIENT_BY_ID.child;setBodyScale(bodyScale(patient));let body=bodyFor(ageYears(patient));setBodyFit(body.fit); // size, thorax and thymus of the patient (thorax-fit.mjs)
const $=id=>document.getElementById(id),state={...defaultState(),mode:'echo'},scan=$('scan'),ctx=scan.getContext('2d',{willReadFrequently:true});
let beam=null,scene=null,planeMap=null,mainValves=null,sketch=createSketch(),manifest,meshes=[],byId=new Map(),views=[],worker,ready=false,busy=false,pending=null,revision=0,active=null,selected=null,crosshair=null;
let frozen=false,sweeping=false,sweepStart=0,sweepBase=0,recording=null,dragging=false,latestRequestedAt=0,frameCount=0;
let tutor=null,pediatricDisplay=true,instrument=null,references=null,videoImage=null,echoSource='sim',resumeAfterFreeze=false,imageOnly=false;const display=initialDisplay();
// simulated B-mode: engine, cardiac phase, cine cache of scan-converted images
// the standard views are precomputed (assets/views.json, tools/build-views.mjs); the worker computes them only as a fallback
const viewsPromise=fetch('assets/views.json').then(r=>r.ok?r.json():null).catch(()=>null);
const engine=createSimEngine();engine.setBody(body);engine.set({bodyScale:BODY.k,hr:patient.hr});setHeartRate(patient.hr);display.freq=patient.freq;let shownPhaseIndex=-1,dissect=null,explore=null,resolver=null,phase=0,fnlab=null,study=null,exam=null,tour=null,phaseLock=null,blockedWindows=null,lessonPanel=null,beatSpeed=1,breathBeat=0,heartRate=patient.hr,lastTick=performance.now(),lastPoseChange=0,simQuick=false,simViews=null,viewsPre=null,presetsFromViews=null,coach=null,chd=null,targetPose=null,lesion=null,overlayContours=false;
const scanCache=new WeakMap();let scanCacheKey='';
const latencies=[],poseLog=[],controls=[];let lastInputAt=0;let projection={cx:0,cy:30,scale:1},scanWidth=600,scanHeight=400;
const status=(text,error=false)=>{$('status').textContent=text;$('status').classList.toggle('error',error)};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
// depth marks every 1, 2 or 5 physical cm, returned as [atlas depth, label]
function depthTicks(atlasDepth){const d=physical(atlasDepth),step=d<=.07?.01:d<=.13?.02:.05,out=[];for(let v=step;v<=d+1e-9;v+=step)out.push([v/BODY.k,(v*100).toFixed(0)]);return out}
const cmText=atlasDepth=>{const d=physical(atlasDepth)*100;return `${d<10?d.toFixed(1).replace('.',','):d.toFixed(0)} cm`};
function realEcho(){return state.mode==='echo'&&echoSource==='real'}
function simEcho(){return state.mode==='echo'&&echoSource==='sim'}
function colorFor(m){return new THREE.Color(...m.color).getStyle()}
function makeControl(container,key,label,min,max,step,unit,factor=1,help=''){
  const div=document.createElement('div');div.className='slider';
  const row=document.createElement('label');row.htmlFor=`control-${key}`;const text=document.createElement('span');text.textContent=label;
  const number=document.createElement('input');number.type='number';number.min=min;number.max=max;number.step=step;number.setAttribute('aria-label',label+' valor');number.id=`number-${key}`;
  const unitTag=document.createElement('span');unitTag.className='unit';unitTag.textContent=unit;const val=document.createElement('span');val.className='value';val.append(number,unitTag);
  row.append(text,val);const range=document.createElement('input');range.type='range';range.id=`control-${key}`;range.min=min;range.max=max;range.step=step;range.setAttribute('aria-label',label);
  if(help){range.title=`${help} · doble clic: valor inicial de la ventana · rueda: ±1 ${unit} (Mayús ×5)`;text.title=range.title}
  const desc=document.createElement('small');desc.textContent=help||unit;div.append(row,range,desc);$(container).append(div);
  const change=e=>{lastInputAt=performance.now();if(!ready||(frozen&&!(realEcho()&&key==='gain'))||(realEcho()&&['depth','sector'].includes(key)))return;const v=Number(e.target.value);if(!Number.isFinite(v))return;const before=state[key];state[key]=clamp(v,min,max)/factor;noteManeuver(key,before,state[key]);if(['tilt','rock','rotation','x','z'].includes(key))stopSweep();syncControls();if(realEcho()&&key==='gain')renderScan();else requestSlice()};
  range.addEventListener('input',change);number.addEventListener('change',change);
  // double click (slider or its name): back to the window's starting value; wheel: one unit per notch (Shift ×5)
  const reset=()=>{if(!ready||frozen)return;const d=defaultState(state.preset)[key];if(d==null)return;range.value=String(d*factor);change({target:range})};
  range.addEventListener('dblclick',reset);text.addEventListener('dblclick',reset);
  range.addEventListener('wheel',e=>{if(range.disabled)return;e.preventDefault();const n=(e.deltaY<0?1:-1)*step*(e.shiftKey?5:1);range.value=String(clamp(Number(range.value)+n,min,max));change({target:range})},{passive:false});
  controls.push({key,range,number,factor});
}
makeControl('pose-controls','x','Desplazar lateral',-110,110,1,'mm',1000,'− derecha / + izquierda del atlas');
makeControl('pose-controls','z','Desplazar vertical',-155,200,1,'mm',1000,'− caudal / + craneal');
makeControl('pose-controls','rotation','Rotar',-180,180,1,'°',1,'− antihorario / + horario (visto desde el mango)');
makeControl('pose-controls','tilt','Inclinar · tilt',-60,60,1,'°',1,'Barre el plano fuera del corte (la imagen muestra hacia dónde va el haz)');
makeControl('pose-controls','rock','Bascular · rock',-50,50,1,'°',1,'− lejos del marcador (izquierda de la imagen) / + hacia el marcador (derecha)');
makeControl('image-controls','depth','Profundidad',30,240,5,'mm',1000);
makeControl('image-controls','sector','Sector',45,110,1,'°');
makeControl('image-controls','gain','Ganancia',.3,2.5,.1,'×',1,'ajuste visual de la imagen eco');
function syncControls(){for(const c of controls){const raw=state[c.key]*c.factor,value=Number(raw.toFixed(c.factor===1000?1:Math.abs(raw-Math.round(raw))<.05?0:1));c.range.value=c.number.value=value;c.range.disabled=c.number.disabled=!ready||(frozen&&!(realEcho()&&c.key==='gain'))||(realEcho()&&['depth','sector'].includes(c.key))}document.querySelectorAll('[data-preset]').forEach(b=>{b.classList.toggle('active',b.dataset.preset===state.preset);b.disabled=frozen||!ready});$('goal').textContent=PRESETS[state.preset].goal;$('reset-pose').disabled=frozen||!ready;$('sweep').disabled=frozen||!ready;instrument?.update();references?.update({...teachingSnapshot(),frozen});videoImage?.update()}

function makeView(id,isPatient){
  const host=$(id),renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,preserveDrawingBuffer:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.7));renderer.setClearColor(0x0a1016);renderer.localClippingEnabled=true;host.append(renderer.domElement);
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(isPatient?33:32,1,.001,5);camera.up.set(0,0,1);
  const orbit=new OrbitControls(camera,renderer.domElement);orbit.enableDamping=true;orbit.dampingFactor=.12;orbit.minDistance=isPatient?.30:.12;orbit.maxDistance=isPatient?1.7:.8;orbit.target.set(-.013,0,.015);
  if(isPatient){orbit.mouseButtons.LEFT=-1;orbit.mouseButtons.RIGHT=THREE.MOUSE.ROTATE;orbit.touches.ONE=-1}
  scene.add(new THREE.HemisphereLight(0xd7ecfa,0x2b333d,2.3));for(const [pos,power] of [[[.3,-.4,.5],2.8],[[-.4,.1,.1],1.6]]){const light=new THREE.DirectionalLight(0xffffff,power);light.position.set(...pos);scene.add(light)}
  const group=new THREE.Group();scene.add(group);const anatomical=[];
  for(const m of meshes){if(!isPatient&&m.kind==='bone')continue;const mat=new THREE.MeshStandardMaterial({color:new THREE.Color(...m.color),roughness:.57,metalness:0,side:THREE.DoubleSide,transparent:true,opacity:m.kind==='bone'?.20:(isPatient?.8:.74),depthWrite:false});
    const mesh=new THREE.Mesh(m.geometry,mat);mesh.userData.id=m.id;group.add(mesh);anatomical.push(mesh)}
  const fanGeometry=new THREE.BufferGeometry(),fan=new THREE.Mesh(fanGeometry,new THREE.MeshBasicMaterial({color:0x64e8cd,side:THREE.DoubleSide,transparent:true,opacity:.11,depthWrite:false}));scene.add(fan);
  const border=new THREE.Line(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({color:0x63ddc8,transparent:true,opacity:.7}));scene.add(border);
  const ray=new THREE.Line(new THREE.BufferGeometry(),new THREE.LineDashedMaterial({color:0xb3fff0,dashSize:.004,gapSize:.003,transparent:true,opacity:.65}));scene.add(ray);
  const probe=new THREE.Group(),white=new THREE.MeshStandardMaterial({color:0xe2e5dd,roughness:.32});
  const body=new THREE.Mesh(new THREE.CylinderGeometry(.010,.006,.036,20),white);body.position.y=.023;
  const tip=new THREE.Mesh(new THREE.BoxGeometry(.016,.006,.009),new THREE.MeshStandardMaterial({color:0x35444e}));tip.position.y=.003;probe.add(tip);
  const mark=new THREE.Mesh(new THREE.SphereGeometry(.0022,12,8),new THREE.MeshBasicMaterial({color:0x63ddc8}));mark.position.set(.009,.010,0);probe.add(mark);probe.userData.mark=mark;mark.userData.base=isPatient?1:.6;
  const cable=new THREE.Mesh(new THREE.CylinderGeometry(.0016,.0016,.04,8),new THREE.MeshStandardMaterial({color:0x6c7c86}));cable.position.y=.06;const grip=new THREE.Group();grip.add(body,cable);probe.add(grip);probe.userData.grip=grip;scene.add(probe);
  // In the heart view the probe now rests almost on the heart (the thorax is fitted to it): its handle would hide the very
  // plane the view is there to show. Only the footprint and the marker stay, the footprint see-through.
  if(!isPatient){body.visible=false;cable.visible=false;tip.material.transparent=true;tip.material.opacity=.55;tip.material.depthWrite=false}
  const point=new THREE.Mesh(new THREE.SphereGeometry(.0018,12,8),new THREE.MeshBasicMaterial({color:0xffe98c}));point.visible=false;scene.add(point);
  const targetFan=new THREE.Line(new THREE.BufferGeometry(),new THREE.LineDashedMaterial({color:0xffb454,dashSize:.004,gapSize:.003,transparent:true,opacity:.95}));targetFan.visible=false;scene.add(targetFan);
  const lesionMark=new THREE.Mesh(new THREE.SphereGeometry(.0045,18,12),new THREE.MeshBasicMaterial({color:0xff5d6c,transparent:true,opacity:.9,depthTest:false}));lesionMark.visible=false;lesionMark.renderOrder=5;scene.add(lesionMark);
  const previewFan=new THREE.Line(new THREE.BufferGeometry(),new THREE.LineDashedMaterial({color:0xffffff,dashSize:.003,gapSize:.003,transparent:true,opacity:.9,depthTest:false}));previewFan.visible=false;previewFan.renderOrder=7;scene.add(previewFan);
  let torso=null;
  if(isPatient){
    const indices=[],rings=48,sides=72;
    const shell=()=>{const positions=[],t=[0,0,0];for(let r=0;r<=rings;r++){const z=-.205+r*.49/rings;for(let i=0;i<sides;i++){const angle=2*Math.PI*i/sides,p=[CHEST_X+chestRadius(z)*Math.cos(angle),CHEST_Y+chestDepth(z)*Math.sin(angle),z];
      // the front of the chest follows the tightened skin the probe sits on (blended out toward the flanks), in this patient's thorax
      const w=Math.max(0,Math.min(1,-Math.sin(angle)*3)),q=w?tightenSkin(p):p;placeThorax(p.map((v,k)=>v+(q[k]-v)*w),t);positions.push(t[0],t[1],t[2])}}return positions};
    for(let r=0;r<rings;r++)for(let i=0;i<sides;i++){const a=r*sides+i,b=r*sides+(i+1)%sides,c=a+sides,d=b+sides;indices.push(a,b,d,a,d,c)}
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(shell(),3));geo.setIndex(indices);geo.computeVertexNormals();
    torso=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:0xb4c3ce,transparent:true,opacity:.14,depthWrite:false,side:THREE.DoubleSide,roughness:.7}));scene.add(torso);
    const outline=new THREE.LineSegments(new THREE.EdgesGeometry(geo,16),new THREE.LineBasicMaterial({color:0x6a7c88,transparent:true,opacity:.28}));scene.add(outline);
    torso.refit=()=>{geo.setAttribute('position',new THREE.Float32BufferAttribute(shell(),3));geo.computeVertexNormals();geo.computeBoundingSphere();geo.computeBoundingBox();outline.geometry.dispose();outline.geometry=new THREE.EdgesGeometry(geo,16)};
    const sternumLine=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(CHEST_X,CHEST_Y-.129,-.14),new THREE.Vector3(CHEST_X,CHEST_Y-.129,.16)]),new THREE.LineDashedMaterial({color:0x607988,dashSize:.005,gapSize:.005,transparent:true,opacity:.4}));sternumLine.computeLineDistances();scene.add(sternumLine);torso.extras=[outline,sternumLine];
  }
  const view={host,renderer,scene,camera,orbit,fan,border,ray,probe,point,anatomical,torso,isPatient,targetFan,previewFan,lesionMark};resetCamera(view);
  new ResizeObserver(()=>{const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix()}).observe(host);
  return view;
}
function setTargetPose(pose){targetPose=pose;for(const v of views){if(!pose){v.targetFan.visible=false;continue}const edge=[...pose.origin];for(let i=0;i<=48;i++){const a=rad(-pose.sector/2+pose.sector*i/48);edge.push(...toWorld(pose,pose.depth*Math.sin(a),pose.depth*Math.cos(a)))}edge.push(...pose.origin);replaceGeometry(v.targetFan,edge);v.targetFan.computeLineDistances();v.targetFan.visible=true}}
// the plane a maneuver would lead to (probe-guide.mjs), drawn dashed in both 3D views while its hint is pointed at
function setPreviewPose(pose){for(const v of views){if(!pose){v.previewFan.visible=false;continue}const edge=[...pose.origin];for(let i=0;i<=48;i++){const a=rad(-pose.sector/2+pose.sector*i/48);edge.push(...toWorld(pose,pose.depth*Math.sin(a),pose.depth*Math.cos(a)))}edge.push(...pose.origin);replaceGeometry(v.previewFan,edge);v.previewFan.computeLineDistances();v.previewFan.visible=true}}
function setLesionMarker(pos){lesion=pos;for(const v of views){v.lesionMark.visible=!!pos&&!imageOnly;if(pos)v.lesionMark.position.set(...pos)}}
function resetCamera(v){v.camera.up.set(0,0,1);v.camera.position.set(...(v.isPatient?[.27,-.95,.19]:[.18,-.33,.11]));v.orbit.target.set(-.012,0,.012);v.orbit.update()}
function replaceGeometry(object,points,triangles=false){object.geometry.dispose();object.geometry=new THREE.BufferGeometry();object.geometry.setAttribute('position',new THREE.Float32BufferAttribute(points,3));if(triangles)object.geometry.computeVertexNormals()}
function updateView(v,pose){
  const edge=[...pose.origin],tri=[];let previous=null;
  for(let i=0;i<=64;i++){const angle=rad(-pose.sector/2+pose.sector*i/64),point=toWorld(pose,pose.depth*Math.sin(angle),pose.depth*Math.cos(angle));edge.push(...point);if(previous)tri.push(...pose.origin,...previous,...point);previous=point}edge.push(...pose.origin);
  replaceGeometry(v.fan,tri,true);replaceGeometry(v.border,edge);replaceGeometry(v.ray,[...pose.origin,...toWorld(pose,0,pose.depth)]);v.ray.computeLineDistances();
  v.probe.position.set(...pose.origin);const matrix=new THREE.Matrix4().makeBasis(new THREE.Vector3(...pose.u),new THREE.Vector3(...pose.d).negate(),new THREE.Vector3(...pose.n).negate());v.probe.quaternion.setFromRotationMatrix(matrix);const drawn=probeDrawing(BODY.k),{grip,arrow,mark}=v.probe.userData;mark.scale.setScalar(mark.userData.base*drawn.girth);mark.position.y=drawn.markY;v.probe.scale.setScalar(drawn.scale);grip.scale.set(drawn.girth,drawn.length,drawn.girth);grip.position.y=drawn.handleY;if(arrow){arrow.scale.setScalar(drawn.length);arrow.position.x=drawn.arrowX} // same head, smaller patient
  // clipping keeps the half of the heart behind the plane as seen from the camera (the cut face looks at you)
  const nrm=new THREE.Vector3(...pose.n),o3=new THREE.Vector3(...pose.origin);const camPos=(!v.isPatient&&beam?.follow&&beam.goalPosition)?beam.goalPosition:v.camera.position;if(camPos.clone().sub(o3).dot(nrm)>0)nrm.negate();
  const plane=new THREE.Plane(nrm,-nrm.dot(o3)),clip=!v.isPatient&&($('expose').checked||!!beam?.follow);
  for(const mesh of v.anatomical){const m=byId.get(mesh.userData.id),chosen=selected===m.id;mesh.material.opacity=m.kind==='bone'?.20:(!selected?(v.isPatient?.8:.74):(chosen?1:.15));mesh.material.emissive.set(chosen?0x263b31:0x000000);mesh.material.clippingPlanes=clip?[plane]:[]}
  v.point.visible=!!crosshair;if(crosshair)v.point.position.set(...crosshair);
  if(!v.isPatient&&beam?.enabled)beam.style(selected);
}
function bindProbeDrag(view){
  const canvas=view.renderer.domElement,raycaster=new THREE.Raycaster();
  // the point of the skin under the pointer, nearest to where the probe is (the chest has a front and a back)
  view.skinAt=(clientX,clientY)=>{const rect=canvas.getBoundingClientRect(),o=poseFromState(state).origin;raycaster.setFromCamera(new THREE.Vector2((clientX-rect.left)/rect.width*2-1,-(clientY-rect.top)/rect.height*2+1),view.camera);
    const near=h=>Math.hypot(h.point.x-o[0],h.point.y-o[1],h.point.z-o[2]),hit=raycaster.intersectObject(view.torso).filter(h=>h.point.y<.02).sort((a,b)=>near(a)-near(b))[0];if(!hit)return null;
    const [sx,sz]=skinParams([hit.point.x,hit.point.y,hit.point.z]);return {x:clamp(sx,...LIMITS.x),z:clamp(sz,...LIMITS.z)}};
  function move(event){if(!dragging||frozen||!ready||view.sceneOn)return;const rect=canvas.getBoundingClientRect();raycaster.setFromCamera(new THREE.Vector2((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1),view.camera);
    const hits=raycaster.intersectObject(view.torso).filter(h=>h.point.y<0);if(!hits.length)return;const point=hits[0].point,[sx,sz]=skinParams([point.x,point.y,point.z]);const bx=state.x,bz=state.z;state.x=clamp(sx,-.110,.110);state.z=clamp(sz,-.155,.2);if(Math.abs(state.x-bx)>Math.abs(state.z-bz))noteManeuver('x',bx,state.x);else noteManeuver('z',bz,state.z);stopSweep();syncControls();requestSlice()}
  canvas.addEventListener('pointerdown',event=>{if(event.button!==0||frozen||view.sceneOn)return;dragging=true;canvas.setPointerCapture(event.pointerId);move(event)});
  canvas.addEventListener('pointermove',move);for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,()=>{if(!view.sceneOn)dragging=false});
}

function syncEngine(){engine.set({gain:state.gain,freq:display.freq,tgc:[...display.tgc],focus:display.focus,dynamicRange:display.dr,harmonic:display.thi})}
// position in the cine loop, in beats: the cardiac phase, plus the beat within the breath when the patient breathes (breath.mjs)
const loopPhase=(ph=phase)=>engine.params.breathing?breathBeat+ph:ph;
function requestSim(quick=false){if(!simEcho()||!ready)return;syncEngine();if(dop.mode==='m')requestSpectrum();simQuick=quick;engine.show(poseFromState(state),loopPhase(),{quick})}
function requestSlice(){
  if(!ready)return;requestSpectrum();lastPoseChange=performance.now();requestSim(dragging||sweeping||(performance.now()-lastInputAt<180));revision++;latestRequestedAt=performance.now();pending={type:'slice',id:revision,state:{...state},pose:poseFromState(state),requestedAt:latestRequestedAt};status('Muestreando el plano…');dispatch();
}
function dispatch(){if(!busy&&pending){busy=true;const next=pending;pending=null;worker.postMessage(next)}}
function visibleCut(c,pose){const a=c.segments;for(let i=0;i<a.length;i+=4){if(inSector(a[i],a[i+1],pose)||inSector(a[i+2],a[i+3],pose)||inSector((a[i]+a[i+2])/2,(a[i+1]+a[i+3])/2,pose))return true}return false}
// what the axis of the beam crosses, nearest first, with depths in cm: shown inside the heart view
function showBeamPath(){const el=$('beam-path'),on=!!(beam?.enabled&&beam.path);el.hidden=!on;el.textContent=on?'Eje del haz (cm) · '+beam.path:''}
function accept(msg){
  busy=false;if(msg.type==='error'){status('No se pudo calcular el corte: '+msg.message,true);dispatch();return}
  if(msg.id===revision){if(active&&JSON.stringify(active.pose)!==JSON.stringify(msg.pose)){crosshair=null;display.points=[];if(pixelAsk){pixelAsk=null;PX.hidden=true}}active=msg;active.visible=msg.cuts.filter(c=>visibleCut(c,msg.pose));active.elapsed=performance.now()-latestRequestedAt;latencies.push(active.elapsed);if(latencies.length>100)latencies.shift();
    if(selected&&!active.visible.some(c=>c.id===selected))crosshair=null; // the selection stays when the structure leaves the plane (it can be followed and found again)
    dissect?.setPose(msg.pose,scanYSign(msg.state.preset,pediatricDisplay));scene?.dissect.setPose(msg.pose,scanYSign(msg.state.preset,pediatricDisplay));if(scene?.on)scene.beam.update(active,selected);
    beam?.update(active,selected);beam?.track(msg.pose,scanYSign(msg.state.preset,pediatricDisplay));updateViewCard();showBeamPath();guide?.update(msg.pose,msg.state);if(openPanel==='protocol')protocol?.update();
    for(const v of views)updateView(v,msg.pose);renderScan();renderStructures();scene?.update();$('latency').textContent=`${Math.round(active.elapsed)} ms`;
    status(frozen?'Plano congelado':(sweeping?'Barrido de sonda':'Vistas sincronizadas'));$('marker-clock').textContent=`Marcador ${Math.round(markerClock(msg.pose.u))||12} h`;coach?.update();$('depth-readout').textContent=realEcho()?'Vídeo':cmText(msg.pose.depth);
    tutor?.observe(teachingSnapshot());references?.update({...teachingSnapshot(),frozen});explore?.onSlice(msg);resolver?.onSlice(msg);chd?.onSlice?.(msg);
    if(recording)poseLog.push({t:performance.now()-recording.start,pose:msg.pose,controls:msg.state,display:displaySnapshot()});
  }dispatch();
}
function renderStructures(){
  const host=$('structures');host.replaceChildren();
  for(const cut of active.visible){const m=byId.get(cut.id),button=document.createElement('button');button.textContent=m.name;button.style.setProperty('--structure-color',colorFor(m));button.classList.toggle('active',selected===m.id);button.onclick=()=>select(m.id,null);host.append(button)}
  $('empty-scan').hidden=realEcho()||simEcho()||active.visible.length>0;$('selection').textContent=selected?(active.visible.some(c=>c.id===selected)?`${byId.get(selected).name} · resaltada en ambas vistas`:`${byId.get(selected).name} · fuera del plano: sigue seleccionada; vuelve a cortarla moviendo la sonda`):'Elige una estructura para resaltarla.';
}
function select(id,point){selected=selected===id&&!point?null:id;crosshair=point;for(const v of views)updateView(v,active.pose);renderScan();renderStructures();tutor?.observe(teachingSnapshot());explore?.onSelectMesh(selected)}
// selection set from outside (modo Explorar): never toggles, never reported back
function selectMesh(id){selected=id??null;crosshair=null;if(!active)return;for(const v of views)updateView(v,active.pose);renderScan();renderStructures()}
const speckle=document.createElement('canvas');speckle.width=speckle.height=128;const noise=speckle.getContext('2d'),pixels=noise.createImageData(128,128);let seed=18273;
for(let i=0;i<pixels.data.length;i+=4){seed=(seed*1664525+1013904223)>>>0;const a=(seed>>>24);pixels.data.set([a,a,a,120],i)}noise.putImageData(pixels,0,0);
function pathFor(c,scale,cx,cy,ySign){const p=new Path2D();for(const loop of c.loops){loop.forEach((v,i)=>{const x=cx+v[0]*scale,y=cy+ySign*v[1]*scale;i?p.lineTo(x,y):p.moveTo(x,y)});p.closePath()}return p}
function renderScan(){
  if(!active)return;const rect=$('scan-view').getBoundingClientRect(),w=rect.width,h=rect.height;if(!w||!h)return;scanWidth=w;scanHeight=h;
  const ratio=Math.min(devicePixelRatio,1.7);if(scan.width!==Math.round(w*ratio)||scan.height!==Math.round(h*ratio)){scan.width=Math.round(w*ratio);scan.height=Math.round(h*ratio)}ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);ctx.fillStyle='#05080b';ctx.fillRect(0,0,w,h);
  if(realEcho()){projection={source:'video'};videoImage?.paint(ctx,w,h,{...display,gain:state.gain});instrument?.update();return}
  if(simEcho()){drawSim();instrument?.update();return}
  $('depth-readout').textContent=cmText(active.pose.depth);
  const p=active.pose,s=active.state,ySign=scanYSign(s.preset,pediatricDisplay),cx=w/2,baseScale=Math.max(1,Math.min((w-45)/(2*p.depth*Math.sin(rad(p.sector/2))),(h-65)/p.depth)),scale=baseScale*display.zoom,cy=(ySign===1?28:h-32)+ySign*p.depth*.55*(baseScale-scale);projection={cx,cy,scale,ySign};
  $('orientation-note').textContent=ySign===-1?'Vértice abajo · presentación pediátrica':'Vértice arriba';
  const left=ySign*Math.PI/2-rad(p.sector/2),right=ySign*Math.PI/2+rad(p.sector/2),sector=new Path2D();sector.moveTo(cx,cy);sector.arc(cx,cy,p.depth*scale,left,right);sector.closePath();
  $('mode-anatomy').classList.toggle('active',s.mode==='anatomy'&&!display.sketch);$('mode-sketch').classList.toggle('active',s.mode==='anatomy'&&!!display.sketch);
  if(s.mode==='anatomy'&&display.sketch){
   // «Lámina»: pencil drawing of the cut (leaflets closed, a still sheet)
   sketch.draw(ctx,{w,h,projection,pose:p,cuts:active.visible,byId,leaflets:mainValves?sliceValves(mainValves,p,.2):null,engine,variantKey:chdVariantKey,redraw:renderScan});
   ctx.font="10px 'Segoe UI'";ctx.fillStyle='#6f6b62';ctx.textAlign='left';ctx.fillText(`LÁMINA · ${VIEW_INFO[nearestView(p,simViews||{})?.id]?.name?.toUpperCase()||'CORTE ANATÓMICO'}`,10,16);ctx.textAlign='right';ctx.fillText('MARCADOR →',w-10,16);
   drawCalipers();instrument?.update();return}
  ctx.save();ctx.clip(sector);ctx.fillStyle=s.mode==='echo'?'#030405':'#0b141c';ctx.fillRect(0,0,w,h);
  ctx.strokeStyle='#20313c';ctx.lineWidth=.5;ctx.setLineDash([2,5]);for(const [depth] of depthTicks(p.depth)){ctx.beginPath();ctx.arc(cx,cy,depth*scale,0,Math.PI*2);ctx.stroke()}ctx.setLineDash([]);
  for(const cut of active.cuts){const m=byId.get(cut.id),path=pathFor(cut,scale,cx,cy,ySign);ctx.save();
    if(s.mode==='anatomy'){ctx.globalAlpha=selected&&selected!==m.id?.13:.50;ctx.fillStyle=colorFor(m);ctx.fill(path,'evenodd');ctx.globalAlpha=selected&&selected!==m.id?.20:1;ctx.strokeStyle=selected===m.id?'#fbe499':colorFor(m);ctx.lineWidth=selected===m.id?2.5:1.1}
    else{ctx.globalAlpha=clamp(s.gain*.45,.1,.9);ctx.fillStyle=ctx.createPattern(speckle,'repeat');ctx.fill(path,'evenodd');ctx.globalAlpha=clamp(.52*s.gain,.1,1);ctx.strokeStyle=selected===m.id?'#fbe499':'#e2e6e9';ctx.lineWidth=selected===m.id?2.6:1.8;ctx.shadowColor='#b4c9d9';ctx.shadowBlur=2.5}
    ctx.beginPath();const a=cut.segments;for(let i=0;i<a.length;i+=4){ctx.moveTo(cx+a[i]*scale,cy+ySign*a[i+1]*scale);ctx.lineTo(cx+a[i+2]*scale,cy+ySign*a[i+3]*scale)}ctx.stroke();ctx.restore();
  }ctx.restore();
  if(s.mode==='echo'&&(display.contrast!==1||display.tgc.some(v=>v!==50))){const raster=ctx.getImageData(0,0,scan.width,scan.height);applyDisplayTone(raster,projection,ratio,p,display);ctx.putImageData(raster,0,0)}
  ctx.strokeStyle='#314753';ctx.lineWidth=1;ctx.stroke(sector);
  ctx.fillStyle='#63ddc8';ctx.beginPath();ctx.arc(cx+Math.sin(rad(p.sector/2))*20,cy+ySign*Math.cos(rad(p.sector/2))*20,3,0,Math.PI*2);ctx.fill();
  ctx.font='10px Segoe UI';ctx.fillStyle='#95a7b4';ctx.textAlign='right';ctx.fillText('MARCADOR →',w-10,16);ctx.textAlign='left';ctx.fillText(s.mode==='echo'?'ECO SINTÉTICO · SIN ACÚSTICA':'CORTE ANATÓMICO',10,16);
  for(const [depth,label] of depthTicks(p.depth)){const x=cx+depth*scale*Math.sin(rad(p.sector/2)),y=cy+ySign*depth*scale*Math.cos(rad(p.sector/2));ctx.textAlign='left';ctx.fillText(label,x+5,y)}
  ctx.textAlign='left';ctx.font='10px Consolas';ctx.fillStyle='#8aa1ae';ctx.fillText(`T ${s.tilt.toFixed(0)}°  R ${s.rock.toFixed(0)}°  ROT ${s.rotation.toFixed(0)}°  Z ${display.zoom.toFixed(1)}×`,12,h-10);
  if(crosshair){const q=toPlane(p,crosshair);if(Math.abs(q[2])<1e-5){const x=cx+q[0]*scale,y=cy+ySign*q[1]*scale;ctx.strokeStyle='#ffe98c';ctx.beginPath();ctx.moveTo(x-7,y);ctx.lineTo(x+7,y);ctx.moveTo(x,y-7);ctx.lineTo(x,y+7);ctx.stroke()}}
  drawCalipers();instrument?.update();
}
new ResizeObserver(()=>renderScan()).observe($('scan-view'));
scan.addEventListener('dblclick',e=>{if(trace2d.on){e.preventDefault();finishTrace()}});
scan.addEventListener('click',e=>{
  if(!active||realEcho())return;
  if(simEcho()&&dop.mode&&dop.geom){const rr=scan.getBoundingClientRect(),py=e.clientY-rr.top;if(py>dop.geom.hImg){const g=dop.geom,sp=dop.spec,px=e.clientX-rr.left;if(sp&&py>=g.y0&&py<=g.y0+g.H){if(sp.mode==='m'){if(px>=g.x0&&px<=g.x0+g.W)addMCaliper(dop.beat-sweepBeats()*(1-(px-g.x0)/g.W),(py-g.y0)/g.H*sp.depth)}else{dop.caliper=sp.top-(py-g.y0)/g.H*(sp.top-sp.bottom);if(px>=g.x0&&px<=g.x0+g.W){if(dop.tcal.length===2)dop.tcal=[];dop.tcal.push({b:dop.beat-sweepBeats()*(1-(px-g.x0)/g.W),v:dop.caliper})}renderScan();fnlab?.update()}}return}}const r=scan.getBoundingClientRect(),[x,y]=screenToPlane(projection,e.clientX-r.left,e.clientY-r.top);if(!inSector(x,y,active.pose))return;
  if(trace2d.on){addTracePoint(x,y);return}
  if(askingPixel&&simEcho()){askPixel(x,y);return}
  if(display.measuring){addCaliper(x,y);return}
  if(simEcho()&&dop.mode){aimDoppler(x,y);return}
  if(simEcho()&&engine.params.color.on){moveColorBox(x,y);return}
  if(imageOnly)return; // naming what was clicked would give the answer away
  let best=7/projection.scale,found=null,point=null;
  for(const cut of active.visible){const a=cut.segments;for(let i=0;i<a.length;i+=4){const ax=a[i],ay=a[i+1],dx=a[i+2]-ax,dy=a[i+3]-ay,t=clamp(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1),0,1),px=ax+t*dx,py=ay+t*dy,d=Math.hypot(x-px,y-py);if(d<best){best=d;found=cut.id;point=toWorld(active.pose,px,py)}}}
  if(found)select(found,point);
});
// ---------------------------------------------------------------- «¿Por qué este píxel?» (pixel-trace.mjs)
let askingPixel=false,pixelAsk=null,pixelSeq=0;
const PX=$('pixel-card');
function setAskPixel(on){askingPixel=!!on&&!!simEcho();$('ask-pixel').classList.toggle('active',askingPixel);$('ask-pixel').setAttribute('aria-pressed',String(askingPixel));scan.style.cursor=askingPixel?'help':'';
 if(askingPixel){display.measuring=false;$('scan-foot').textContent='Pulsa un punto de la imagen eco: el simulador explica por qué se ve así'}else{pixelAsk=null;PX.hidden=true;renderScan()}}
$('ask-pixel').onclick=()=>setAskPixel(!askingPixel);
// re-render the very frame on screen (same pose, settings and cardiac phase, hence the same noise) with the ray of that line recorded
async function askPixel(x,y){
 if(!active||active.id!==revision)return;const pose=active.pose,my=++pixelSeq;
 const geo={lines:168,sector:pose.sector,depth:pose.depth,samples:Math.min(960,Math.round(pose.depth*BODY.k/.00025))},px=pixelOf(geo,x,y);if(!px)return;
 pixelAsk={x,y};renderScan();PX.hidden=false;PX.innerHTML='<p class="micro">Siguiendo el rayo…</p>';
 const idx=engine.params.beating?Math.floor(((phase%1)+1)%1*20):0;
 const frame=await engine.renderOnce(pose,{lines:168,phase:(idx+.5)/20,trace:{j:px.j}});if(my!==pixelSeq||!frame.trace)return;
 const e=explainPixel(frame.trace,px.k);if(!e)return;pixelAsk={x,y,e};renderScan();renderPixelCard(e)}
function renderPixelCard(e){
 const bars=e.shares.slice(0,5).map(s=>`<li title="${s.note}"><span>${s.label}</span><i style="width:${Math.max(3,s.pct).toFixed(0)}%"></i><b>${s.pct.toFixed(0)} %</b></li>`).join('');
 PX.innerHTML=`<div class="pixel-head"><strong>¿Por qué este píxel?</strong> ${tag('medido')}<button id="pixel-close" aria-label="Cerrar">✕</button></div>
  <p class="pixel-verdict k-${e.verdict.id}">${e.verdict.text}</p>
  <canvas id="pixel-profile" aria-label="Energía del pulso y brillo a lo largo del rayo"></canvas>
  <ul class="pixel-shares">${bars}</ul>
  <p class="micro">${e.sentences.slice(0,2).join(' ')}</p>`;
 $('pixel-close').onclick=()=>setAskPixel(false);drawPixelProfile(e)}
function drawPixelProfile(e){const c=$('pixel-profile');if(!c)return;const W=c.width=Math.max(200,c.clientWidth||280),H=c.height=84,g=c.getContext('2d'),P=e.profile,n=P.depthCm.length,maxD=P.depthCm[n-1];
 g.fillStyle='#05080b';g.fillRect(0,0,W,H);const X=d=>8+d/maxD*(W-16),maxL=Math.max(20,...P.lossDB.filter(v=>isFinite(v)));
 g.strokeStyle='#ffb454';g.lineWidth=1.4;g.beginPath();for(let i=0;i<n;i+=2){const y=6+Math.min(maxL,P.lossDB[i])/maxL*(H-26);i?g.lineTo(X(P.depthCm[i]),y):g.moveTo(X(P.depthCm[i]),y)}g.stroke();
 g.strokeStyle='#63ddc866';g.beginPath();for(let i=0;i<n;i+=2){const y=H-16-P.grey[i]/255*(H-30);i?g.lineTo(X(P.depthCm[i]),y):g.moveTo(X(P.depthCm[i]),y)}g.stroke();
 for(const ev of e.events){g.fillStyle=ev.kind==='iface'?'#9fb2bd':'#ff6b6b';g.fillRect(X(ev.depthCm),H-14,1.5,6)}
 g.strokeStyle='#ffe398';g.setLineDash([3,3]);g.beginPath();g.moveTo(X(e.depthCm),0);g.lineTo(X(e.depthCm),H-12);g.stroke();g.setLineDash([]);
 g.fillStyle='#9fb2bd';g.font='9px Consolas, monospace';g.fillText(`pérdida ${e.loss.total.toFixed(0)} dB`,8,10);g.fillStyle='#63ddc8';g.fillText('brillo',W-40,10);g.fillStyle='#9fb2bd';g.fillText('0',8,H-2);g.fillText(`${maxD.toFixed(0)} cm`,W-34,H-2)}
function drawPixelMark(){if(!pixelAsk||!active)return;const {cx,cy,scale,ySign}=projection,px=cx+pixelAsk.x*scale,py=cy+pixelAsk.y*scale*ySign;ctx.save();ctx.strokeStyle='#ffe398';ctx.fillStyle='#ffe398';ctx.lineWidth=1;ctx.setLineDash([4,4]);ctx.beginPath();ctx.moveTo(cx,cy);ctx.lineTo(px,py);ctx.stroke();ctx.setLineDash([]);ctx.lineWidth=1.6;ctx.beginPath();ctx.arc(px,py,7,0,Math.PI*2);ctx.stroke();ctx.restore()}
// ---------------------------------------------------------------- simulated B-mode display
// the scale never drops to zero or below, however small the canvas: a negative radius made the drawing throw on every frame
function simProjection(w,h,p,ySign){const baseScale=Math.max(1,Math.min((w-45)/(2*p.depth*Math.sin(rad(p.sector/2))),(h-72)/p.depth)),scale=baseScale*display.zoom,cy=(ySign===1?28:h-44)+ySign*p.depth*.55*(baseScale-scale);return {cx:w/2,cy,scale,ySign}}
// ECG from the beat timing at the patient's heart rate (cycle.mjs)
function drawECG(x,y,w,h){ctx.save();ctx.strokeStyle='#2fe07a';ctx.lineWidth=1.2;ctx.beginPath();const span=2;for(let i=0;i<=w;i+=2){const t=phase-span+span*i/w,v=ecgValue(t);const yy=y+h*.72-v*h*.62;i?ctx.lineTo(x+i,yy):ctx.moveTo(x+i,yy)}ctx.stroke();
 ctx.fillStyle='#2fe07a';ctx.beginPath();ctx.arc(x+w,y+h*.72-ecgValue(phase)*h*.62,2.4,0,Math.PI*2);ctx.fill();ctx.font='10px Consolas';ctx.textAlign='right';ctx.fillText(`FC ${heartRate}${engine.params.breathing&&engine.params.beating?` · FR ${Math.round(heartRate/BREATH_BEATS)}`:''}${beatSpeed!==1?` · ${String(beatSpeed).replace('.',',')}×`:''}`,x+w,y+8);
 const sys=phase<.36;ctx.textAlign='left';ctx.fillStyle=sys?'#ffb454':'#7fb6ff';if(engine.params.beating)ctx.fillText(sys?'SÍSTOLE':'DIÁSTOLE',x,y+8);ctx.restore()}
function applyContrast(img,c){const lut=new Uint8Array(256);for(let v=0;v<256;v++)lut[v]=255*(v/255)**c;const a=img.data;for(let i=0;i<a.length;i+=4){a[i]=lut[a[i]];a[i+1]=lut[a[i+1]];a[i+2]=lut[a[i+2]]}}
// ---------------------------------------------------------------- machine display: frame rate, persistence, overlay, maneuver HUD
// acquisition frame rate: every scan line waits for the echo from the full depth (2·depth / c); 2 lines per
// transmit (multi-line acquisition); colour adds an ensemble of ~10 pulses per colour line inside the box
function frameRate(){const d=state.depth,c=1540,lines=Math.round(state.sector/.55)/2;let t=lines*2*d/c;const col=engine.params.color;if(simEcho()&&col.on)t+=Math.round(2*col.roi.half/1.5)*10*2*d*col.roi.r1/c;return Math.min(120,1/t)}
const PERSIST_NEW=[1,.5,.32,.2]; // weight of a new frame in the running average
const frameBuf=document.createElement('canvas'),persistBuf=document.createElement('canvas');let persistKey='',lastBlended=null;
let gesture=null,hud=null;
const HUD_GLYPH={rotation:d=>d>0?'↻':'↺',rock:d=>d>0?'▶':'◀',tilt:()=>'⤢',x:d=>d>0?'⇥':'⇤',z:d=>d>0?'⇡':'⇣'};
// say what a probe input did, in the same words as the hints, while the student moves (keys, sliders, drag, phone)
function noteManeuver(key,before,after){if(!HUD_GLYPH[key]||before===after)return;const now=performance.now();
 if(!gesture||gesture.key!==key||now-gesture.t>900)gesture={key,start:before,base:{...state,[key]:before}};gesture.t=now;
 const delta=key==='rotation'?((after-gesture.start+540)%360)-180:after-gesture.start;if(Math.abs(delta)<1e-6)return;
 const text=describeManeuver(gesture.base,key,delta);hud={text:`${HUD_GLYPH[key](delta)}  ${text[0].toUpperCase()}${text.slice(1)}`,t:now}}
// visible for 1.6 s and at least a few drawn frames (slow machines draw few frames per second)
function drawHud(w,y){if(!hud)return;const age=performance.now()-hud.t;hud.frames=(hud.frames||0)+1;if(age>1600&&hud.frames>4){hud=null;return}ctx.save();ctx.globalAlpha=age<1100||hud.frames<=3?1:Math.max(.15,1-(age-1100)/500);ctx.font='12px Segoe UI';const tw=ctx.measureText(hud.text).width+20;ctx.fillStyle='rgba(8,20,24,.82)';ctx.strokeStyle='#3f8f84';ctx.beginPath();ctx.roundRect((w-tw)/2,y,tw,22,11);ctx.fill();ctx.stroke();ctx.fillStyle='#bafcef';ctx.textAlign='center';ctx.fillText(hud.text,w/2,y+15);ctx.restore()}
const probeName=f=>f>=7?'S12-4':f>=4.5?'S8-3':'S5-1';
// depth ruler on the right edge: a dot per cm, labels, and the transmit focus as a triangle
function drawRuler(p,cy,scale,ySign,w){const dPhys=physical(p.depth),x=w-12;ctx.save();ctx.fillStyle='#7f939f';ctx.font='10px Consolas';ctx.textAlign='right';
 const label=dPhys<=.07?1:dPhys<=.13?2:5;for(let c=0;c<=dPhys*100+1e-6;c++){const y=cy+ySign*(c/100/BODY.k)*scale;ctx.fillRect(x-1,y-1,c%label?2:4,2);if(c&&c%label===0)ctx.fillText(String(c),x-5,y+3)}
 const fy=cy+ySign*display.focus*p.depth*scale;ctx.fillStyle='#ffd166';ctx.beginPath();ctx.moveTo(x+6,fy-5);ctx.lineTo(x+1,fy);ctx.lineTo(x+6,fy+5);ctx.closePath();ctx.fill();ctx.restore()}
function drawSim(){
 const w=scanWidth,h=scanHeight,ratio=Math.min(devicePixelRatio,1.7);if(!w||!h)return;const p=poseFromState(state),ySign=scanYSign(state.preset,pediatricDisplay);
 const hImg=dop.mode==='m'?Math.round(h*.45):dop.mode?Math.round(h*.55):h; // spectral Doppler shares the screen with the 2D image (top)
 projection=simProjection(w,hImg,p,ySign);const {cx,cy,scale}=projection;
 ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle='#05080b';ctx.fillRect(0,0,scan.width,scan.height);
 // the screen only shows the frames the machine acquired: at a low frame rate motion gets choppy
 const fr=frameRate(),perBeat=fr*60/heartRate,shown=engine.params.beating&&!frozen?Math.floor(phase*perBeat)/perBeat:phase;
 const frame=engine.frameFor(loopPhase(shown));shownPhaseIndex=frame?.phaseIndex??-1; // the phase of the frame really on screen (not the one asked for): the 3D cut face follows it
 if(frame){const key=`${scan.width}x${scan.height}|${cx.toFixed(2)}|${cy.toFixed(2)}|${scale.toFixed(3)}|${ySign}|${display.contrast}`;let e=scanCache.get(frame);
  if(!e||e.key!==key){const img=ctx.createImageData(scan.width,scan.height);scanConvert(frame,img,projection,ratio);if(display.contrast!==1)applyContrast(img,display.contrast);e={key,img};scanCache.set(frame,e)}
  if(!display.persistence||frozen)ctx.putImageData(e.img,0,0);
  else{if(frameBuf.width!==scan.width||frameBuf.height!==scan.height){frameBuf.width=persistBuf.width=scan.width;frameBuf.height=persistBuf.height=scan.height;persistKey=''}
   const pc=persistBuf.getContext('2d');if(persistKey!==e.key){persistKey=e.key;pc.putImageData(e.img,0,0);lastBlended=frame}
   else if(lastBlended!==frame){frameBuf.getContext('2d').putImageData(e.img,0,0);pc.globalAlpha=PERSIST_NEW[display.persistence];pc.drawImage(frameBuf,0,0);pc.globalAlpha=1;lastBlended=frame}
   ctx.drawImage(persistBuf,0,0)}}
 ctx.setTransform(ratio,0,0,ratio,0,0);
 const left=ySign*Math.PI/2-rad(p.sector/2),right=ySign*Math.PI/2+rad(p.sector/2),sector=new Path2D();sector.moveTo(cx,cy);sector.arc(cx,cy,p.depth*scale,left,right);sector.closePath();
 if(overlayContours&&active){ctx.save();ctx.clip(sector);for(const cut of active.cuts){const m=byId.get(cut.id);ctx.strokeStyle=selected===m.id?'#fbe499':colorFor(m);ctx.globalAlpha=selected===m.id?.95:.55;ctx.lineWidth=selected===m.id?2:1;ctx.beginPath();const a=cut.segments;for(let i=0;i<a.length;i+=4){ctx.moveTo(cx+a[i]*scale,cy+ySign*a[i+1]*scale);ctx.lineTo(cx+a[i+2]*scale,cy+ySign*a[i+3]*scale)}ctx.stroke()}ctx.restore()}
 ctx.strokeStyle='#263842';ctx.lineWidth=1;ctx.stroke(sector);
 ctx.fillStyle='#63ddc8';ctx.beginPath();ctx.arc(cx+Math.sin(rad(p.sector/2))*20,cy+ySign*Math.cos(rad(p.sector/2))*20,3,0,Math.PI*2);ctx.fill();
 // machine-style annotations: probe and preset, mode and frequency, frame rate, gain / dynamic range / persistence
 const fmt1=v=>v.toFixed(1).replace('.',','),gDB=Math.round(20*Math.log10(state.gain)*1.6);
 ctx.font='10px Consolas';ctx.textAlign='left';ctx.fillStyle='#b9c7cf';ctx.fillText(`${probeName(display.freq)} · ${patient.id==='adult'?'CARD ADULTO':'CARD PED'}`,10,14);
 ctx.fillStyle='#95a7b4';ctx.fillText(`${display.thi?'THI':'FUND'} ${fmt1(display.freq)} MHz · FR ${Math.round(fr)} Hz`,10,27);ctx.fillText(`G ${gDB>=0?'+':''}${gDB} dB · DR ${display.dr} · P ${['off','baja','media','alta'][display.persistence]}`,10,40);
 ctx.textAlign='right';ctx.fillText(`${patient.name} · SC ${fmt1(bsaHaycock(patient.weight,patient.height))} m²`,w-10,14);ctx.fillStyle='#5f7482';ctx.fillText('ECO SIMULADO · NO DIAGNÓSTICO',w-10,27);
 drawRuler(p,cy,scale,ySign,w);
 ctx.textAlign='left';ctx.fillStyle='#8aa1ae';ctx.fillText(`T ${state.tilt.toFixed(0)}°  R ${state.rock.toFixed(0)}°  ROT ${state.rotation.toFixed(0)}°  Z ${display.zoom.toFixed(1)}×`,12,dop.mode?hImg-8:h-48);
 if(frozen&&engine.params.beating){ctx.textAlign='right';ctx.fillStyle='#ffd166';ctx.fillText(`CONGELADO · cine ${Math.floor(phase*CINE_PHASES)+1}/${CINE_PHASES} (← →)`,w-24,dop.mode?hImg-8:h-48)}
 drawHud(w,48);
 if(!frame){ctx.fillStyle='#8aa1ae';ctx.font='12px Segoe UI';ctx.textAlign='center';ctx.fillText(engine.failed?'Simulador no disponible: '+engine.failed:'Simulando la imagen…',w/2,h/2)}
 if(crosshair&&active){const q=toPlane(p,crosshair);if(Math.abs(q[2])<1e-4){const x=cx+q[0]*scale,y=cy+ySign*q[1]*scale;ctx.strokeStyle='#ffe98c';ctx.beginPath();ctx.moveTo(x-7,y);ctx.lineTo(x+7,y);ctx.moveTo(x,y-7);ctx.lineTo(x,y+7);ctx.stroke()}}
 drawColorBox(p,cx,cy,scale,ySign);drawDopplerCursor(p,cx,cy,scale,ySign);drawCalipers();drawTrace();drawPixelMark();if(dop.mode)drawSpectrum(w,h,hImg);else drawECG(12,h-34,w-24,28);
 drawTutorOverlay(w,hImg,sector);
}
// lesson tutor on the image: only a window that fails in this case (gas, lung, dressing) is drawn; the lesson text
// stays in the panel, so the image carries no text that could run ahead of or behind it
function drawTutorOverlay(w,h,sector){
 if(blockedWindows?.includes(state.preset)){ctx.save();ctx.fillStyle='#05080b';ctx.fill(sector);ctx.fillStyle='#e0a24a';ctx.font='13px Segoe UI, sans-serif';ctx.textAlign='center';ctx.fillText('Ventana no disponible en este caso',w/2,h*.42);ctx.fillStyle='#94a5b2';ctx.font='11px Segoe UI, sans-serif';ctx.fillText('(gas, pulmón o apósito: busca una ventana alternativa)',w/2,h*.42+17);ctx.restore()}
}
// ---------------------------------------------------------------- spectral Doppler (PW / CW)
const dop={mode:null,theta:0,depth:.55,baseline:.5,scale:null,spec:null,key:'',pending:false,caliper:null,beat:0,sweep:100,mcal:[],mkind:'',mm:{},traceOn:false,trace:null,tcal:[],guides:null};
// time between the last two points pressed on the spectral strip (ms at the patient's heart rate)
const spectralDt=()=>dop.tcal.length===2?Math.abs(dop.tcal[1].b-dop.tcal[0].b)*60000/heartRate:null;
// Tracing on the frozen image (function laboratory): points in the image plane (atlas metres, as the callipers).
// 'ventricle': from one hinge of the valve round the apex to the other (the closing line is the valve plane); 'area': a
// closed contour; 'line': two points. Double click, a click on the first point or «Terminar» closes it.
const trace2d={on:false,shape:'ventricle',points:[],done:null,cancelled:null,label:'',hint:'',closed:false};
// the controls of a tracing sit on the image itself (frame back and forth, undo, close, cancel), as on a machine: one line on
// the far-field side of the sector (at the top when the vertex is drawn at the bottom), so the near field stays clear
const traceBar=document.createElement('div');traceBar.className='trace-bar';traceBar.hidden=true;traceBar.innerHTML='<span class="tb-text"></span><span class="tb-value"></span><span class="tb-keys"><button data-t="prev" aria-label="Cuadro anterior">◀</button><span class="tb-frame"></span><button data-t="next" aria-label="Cuadro siguiente">▶</button><button data-t="undo">Deshacer</button><button data-t="done">Terminar</button><button data-t="cancel">Cancelar</button></span>';$('scan-view').append(traceBar);
traceBar.addEventListener('click',e=>{const t=e.target.closest('button')?.dataset.t;if(!t)return;e.stopPropagation();if(t==='prev'||t==='next')cineStep(t==='prev'?-1:1);else if(t==='undo')undoTracePoint();else if(t==='done')finishTrace();else{const c=trace2d.cancelled;cancelTrace();c?.()}});
function syncTraceBar(){traceBar.hidden=!trace2d.on;if(!trace2d.on)return;traceBar.classList.toggle('top',projection.ySign<0);const tt=traceBar.querySelector('.tb-text');tt.textContent=trace2d.label;tt.title=trace2d.hint;traceBar.querySelector('.tb-value').textContent=traceValue();traceBar.querySelector('.tb-frame').textContent=`cuadro ${Math.floor(phase*CINE_PHASES)%CINE_PHASES+1}/${CINE_PHASES}`;traceBar.querySelector('[data-t="done"]').disabled=trace2d.points.length<(trace2d.shape==='line'?2:3)}
function startTrace({shape='ventricle',label='',hint='',done,cancelled=null}){if(!ready||realEcho())return;if(dop.mode)setDopMode(dop.mode);if(!frozen)$('freeze').click();display.measuring=false;display.points=[];if(askingPixel)$('ask-pixel')?.click();Object.assign(trace2d,{on:true,shape,label,hint,points:[],done,cancelled,closed:false});
 const r=$('scan-view').getBoundingClientRect();if(r.top<0||r.bottom>innerHeight)$('scan-view').scrollIntoView({block:'nearest'});renderScan()}
function cancelTrace(){Object.assign(trace2d,{on:false,points:[],done:null,cancelled:null,closed:false});renderScan()}
function undoTracePoint(){if(trace2d.on){trace2d.points.pop();renderScan();fnlab?.update()}}
function addTracePoint(x,y){if(!frozen){status('Congela la imagen para trazar (Espacio)');return}const p=trace2d.points,last=p.at(-1),px=projection.scale;if(last&&Math.hypot(x-last[0],y-last[1])*px<3)return;
 if(trace2d.shape!=='line'&&p.length>=3&&Math.hypot(x-p[0][0],y-p[0][1])*px<9){finishTrace();return}
 p.push([x,y]);if(trace2d.shape==='line'&&p.length===2){finishTrace();return}renderScan();fnlab?.update()}
function finishTrace(){if(!trace2d.on||!active)return;const p=trace2d.points,need=trace2d.shape==='line'?2:3;if(p.length<need){status(`Faltan puntos: marca al menos ${need}`);return}
 const k=BODY.k,pose=active.pose,ph=(Math.floor(phase*CINE_PHASES)%CINE_PHASES+.5)/CINE_PHASES,done=trace2d.done;trace2d.on=false;trace2d.closed=true;
 done?.({shape:trace2d.shape,points:p.map(q=>[q[0]*k,q[1]*k]),world:p.map(q=>toWorld(pose,q[0],q[1])),phase:ph,contraction:engine.params.beating?ventricularContraction(ph):0,view:simViews?nearestView(pose,simViews):null});renderScan()}
function traceValue(){const p=trace2d.points,k=BODY.k,f=v=>v.toFixed(1).replace('.',',');if(p.length<2)return '';if(trace2d.shape==='line')return `${f(Math.hypot(p[1][0]-p[0][0],p[1][1]-p[0][1])*k*1000)} mm`;
 let area=0;for(let i=0;i<p.length;i++){const b=p[(i+1)%p.length];area+=p[i][0]*b[1]-b[0]*p[i][1]}return p.length<3?'':`${f(Math.abs(area)/2*k*k*1e4)} cm²`}
function drawTrace(){syncTraceBar();const p=trace2d.points;if(!active||!p.length||!frozen||!projection.scale)return;const {cx,cy,scale,ySign}=projection,q=p.map(a=>[cx+a[0]*scale,cy+a[1]*scale*ySign]),k=BODY.k;ctx.save();ctx.strokeStyle='#63ddc8';ctx.fillStyle='#63ddc8';ctx.lineWidth=1.6;
 ctx.beginPath();q.forEach((a,i)=>i?ctx.lineTo(...a):ctx.moveTo(...a));ctx.stroke();
 if(trace2d.shape!=='line'&&q.length>2){ctx.setLineDash([4,3]);ctx.beginPath();ctx.moveTo(...q.at(-1));ctx.lineTo(...q[0]);ctx.stroke();ctx.setLineDash([])}
 q.forEach((a,i)=>{ctx.beginPath();ctx.arc(a[0],a[1],i?2.2:4,0,7);i?ctx.fill():ctx.stroke()});
 if(!trace2d.on){ctx.font='11px Consolas';ctx.textAlign='left';ctx.fillText(`${trace2d.label||'Trazado'} · ${traceValue()}`,12,projection.ySign<0?scanHeight-52:34)}ctx.restore()}
// strip width in beats for the sweep speed (mm/s over a nominal 150 mm strip), at the patient's heart rate
const sweepBeats=()=>150/dop.sweep*heartRate/60;
let specCanvas=null;
function dopSpec(){const p=poseFromState(state);if(dop.mode==='m')return {pose:p,theta:dop.theta,cols:320,mode:'m',freq:display.freq,bodyScale:BODY.k,image:[state.gain,display.tgc,display.dr,display.focus,display.thi]};return {pose:p,theta:dop.theta,gateDepth:dop.depth*p.depth,gateLen:display.gate/1000,wallFilter:display.wall,mode:dop.mode,freq:display.freq,scale:dop.mode==='cw'?(dop.scale||4):dop.scale,baseline:dop.baseline,gain:display.dgain,bodyScale:BODY.k}}
let dopTimer=0;
const specKey=spec=>JSON.stringify([spec.pose.origin,spec.pose.u,spec.pose.d,spec.pose.depth,spec.theta,spec.gateDepth,spec.gateLen,spec.wallFilter,spec.gain,spec.mode,spec.freq,spec.scale,spec.baseline,spec.bodyScale,spec.image,heartRate,chdVariantKey]);
function requestSpectrum(){if(!dop.mode||!ready)return;clearTimeout(dopTimer);dopTimer=setTimeout(async()=>{const spec=dopSpec(),key=specKey(spec);if(key===dop.key)return;dop.key=key;
 if(dop.optimize){dop.optimize=false;spec.optimize={range:10,step:1}}
 if(spec.mode==='m'){syncEngine();const {image,mode,...ms}=spec,mm=await engine.mmode(ms);if(dop.key!==key)return;dop.spec={...mm,mode:'m'};updateDopReadout();return}
 const sp=await engine.spectrum(spec);if(dop.key!==key)return;
 if(spec.optimize)dop.optimized=(dop.optimized||0)+1;
 if(sp.theta!==spec.theta){dop.theta=sp.theta;dop.key=specKey({...spec,theta:sp.theta});renderScan()} // the worker refined the cursor angle
 dop.spec=sp;dop.trace=dop.traceOn?traceVTI(sp,heartRate):null;updateDopReadout()},160)}
let chdVariantKey='normal';
function setDopMode(mode){if(!ready)return;if(mode&&(state.mode!=='echo'||echoSource!=='sim')){state.mode='echo';echoSource='sim';$('echo-source').value='sim';for(const m of ['anatomy','echo'])$(`mode-${m}`).classList.toggle('active',m==='echo');$('echo-tools').hidden=false;$('sim-tools').hidden=false;syncControls()}
 dop.mode=dop.mode===mode?null:mode;dop.spec=null;dop.key='';dop.caliper=null;dop.scale=null;dop.mcal=[];dop.tcal=[];dop.traceOn=false;dop.trace=null;$('dop-trace').hidden=!(dop.mode==='pw'||dop.mode==='cw');$('dop-trace').classList.remove('active');$('dop-tools').hidden=!dop.mode;$('dop-scale').hidden=$('dop-baseline').hidden=dop.mode==='m';$('m-kind').hidden=dop.mode!=='m';$('dop-scale').innerHTML=dop.mode==='cw'?[2,3,4,5,6].map(v=>`<option value="${v}"${v===4?' selected':''}>Escala ${v} m/s</option>`).join(''):'<option value="">Escala: Nyquist</option><option value="0.5">±0,5 m/s</option><option value="1">±1,0 m/s</option><option value="1.5">±1,5 m/s</option>';
 requestSpectrum();renderScan();instrument?.update();status(dop.mode==='m'?'Modo M · pulsa la imagen para orientar la línea (perpendicular al septo y a la pared posterior); congela y pulsa la tira dos veces para medir':dop.mode?`Doppler ${dop.mode.toUpperCase()} · pulsa la imagen para colocar ${dop.mode==='pw'?'el volumen de muestra':'la línea'}`:mode==='m'?'Modo M apagado':'Doppler espectral apagado')}
function aimDoppler(x,y){dop.mcal=[];dop.theta=Math.max(-45,Math.min(45,Math.atan2(x,y)*180/Math.PI));dop.depth=Math.max(.05,Math.min(.97,Math.hypot(x,y)/poseFromState(state).depth));dop.caliper=null;requestSpectrum();renderScan()}
function updateDopReadout(){const sp=dop.spec;if(!sp)return;if(sp.mode==='m'){status(mText()||'Modo M · congela (Espacio) y pulsa la tira dos veces para medir una distancia');return}
 // after 'Medir con Doppler continuo', move the baseline so the jet envelope has the whole screen
 if(dop.autoBase&&Math.abs(sp.vPeak)>.5){dop.autoBase=false;const b=sp.vPeak>0?.15:.85;if(b!==dop.baseline){dop.baseline=b;$('dop-baseline').value=String(b);requestSpectrum();return}}
 if(dop.trace){status(`${sp.mode.toUpperCase()} · ${traceText(dop.trace)}${traceWarning(dop.trace)?' · '+traceWarning(dop.trace):''}`);return}
 status(`${sp.mode==='pw'?'PW':'CW'} · Vmáx ${Math.abs(sp.vPeak).toFixed(2)} m/s (${sp.vPeak>=0?'hacia':'alejándose de'} la sonda) · ΔP ${(4*sp.vPeak*sp.vPeak).toFixed(0)} mmHg`)}
// the traced envelope in words, and what is wrong with the display when the trace cannot be trusted
function traceText(t){const c=(v,d)=>v.toFixed(d).replace('.',',');return `VTI ${c(t.vti*100,1)} cm · Vmáx ${c(t.vMax,2)} · Vmedia ${c(t.vMean,2)} m/s · ΔP máx ${Math.round(t.peakGradient)} · medio ${Math.round(t.meanGradient)} mmHg`}
function traceWarning(t){return t.noise?'ganancia Doppler alta: el trazo sigue el ruido':t.clipped?'la envolvente toca el borde: sube la escala o mueve la línea base':t.wrapped?'hay señal envuelta al otro lado (aliasing): no entra en el trazo':''}
function drawDopplerCursor(p,cx,cy,scale,ySign){if(!dop.mode)return;const t=rad(dop.theta),R=p.depth*scale,ex=cx+Math.sin(t)*R,ey=cy+ySign*Math.cos(t)*R;ctx.save();ctx.strokeStyle='rgba(240,240,240,.8)';ctx.setLineDash([4,4]);ctx.beginPath();ctx.moveTo(cx,cy);ctx.lineTo(ex,ey);ctx.stroke();ctx.setLineDash([]);
 if(dop.mode==='pw'){const r=dop.depth*p.depth*scale,g=.0015/BODY.k*scale+2,px=cx+Math.sin(t)*r,py=cy+ySign*Math.cos(t)*r,nx=Math.cos(t),ny=-ySign*Math.sin(t);ctx.lineWidth=2;for(const s of [-1,1]){const qx=px+Math.sin(t)*g*s,qy=py+ySign*Math.cos(t)*g*s;ctx.beginPath();ctx.moveTo(qx-nx*6,qy-ny*6);ctx.lineTo(qx+nx*6,qy+ny*6);ctx.stroke()}}
 ctx.restore()}
// M-mode measurements: two points on the strip → distance (mm, physical) and time (ms at the patient's heart rate);
// named as the diastolic and systolic minor axis they give the shortening fraction (mmode.mjs)
function mMeasure(){if(dop.mcal.length<2||!dop.spec)return null;const [p,q]=dop.mcal;return {mm:Math.abs(q.d-p.d)*1000*BODY.k,ms:Math.abs(q.b-p.b)*60000/heartRate}}
function mText(){const m=mMeasure(),f1=v=>v.toFixed(1).replace('.',','),dd=dop.mm.LVIDd,ds=dop.mm.LVIDs,fs=shorteningFraction(dd,ds);
 return [m?`Modo M · ${f1(m.mm)} mm · ${Math.round(m.ms)} ms`:'',dd!=null?`DdVI ${f1(dd)} mm`:'',ds!=null?`DsVI ${f1(ds)} mm`:'',fs!=null?`FA ${Math.round(fs*100)} %`:'',dop.mm.MAPSE!=null?`MAPSE ${f1(dop.mm.MAPSE)} mm`:'',dop.mm.TAPSE!=null?`TAPSE ${f1(dop.mm.TAPSE)} mm`:''].filter(Boolean).join(' · ')}
function addMCaliper(b,d){if(dop.mcal.length===2)dop.mcal=[];dop.mcal.push({b,d});const m=mMeasure();if(m&&dop.mkind)dop.mm[dop.mkind]=m.mm;updateDopReadout();renderScan();fnlab?.update()}
function drawMMode(w,h,hImg){
 const x0=44,y0=hImg+4,W=w-x0-12,H=h-hImg-44,sp=dop.spec,wb=sweepBeats(),beatNow=dop.beat;ctx.save();ctx.fillStyle='#000';ctx.fillRect(0,hImg,w,h-hImg);ctx.strokeStyle='#22313a';ctx.strokeRect(x0,y0,W,H);dop.geom={x0,y0,W,H,hImg};
 if(sp&&sp.mode==='m'){const IW=Math.max(1,Math.round(W)),IH=Math.max(1,Math.round(H));if(!specCanvas||specCanvas.width!==IW||specCanvas.height!==IH){specCanvas=document.createElement('canvas');specCanvas.width=IW;specCanvas.height=IH}
  const sc=specCanvas.getContext('2d'),img=sc.createImageData(IW,IH),a=img.data;
  for(let x=0;x<IW;x++){const b=beatNow-wb*(1-x/IW),c=Math.floor((((b%1)+1)%1)*sp.cols)*sp.samples;for(let yy=0;yy<IH;yy++){const v=sp.data[c+Math.min(sp.samples-1,Math.floor(yy/IH*sp.samples))],i=(yy*IW+x)*4;a[i]=v*.96;a[i+1]=v;a[i+2]=v*1.04;a[i+3]=255}}
  sc.putImageData(img,0,0);ctx.drawImage(specCanvas,x0,y0,W,H);
  // depth axis (physical cm), same scale as the 2D image above
  const cm=sp.depth*BODY.k*100,step=cm>12?2:1;ctx.font='10px Consolas';ctx.fillStyle='#9fb2bd';ctx.textAlign='right';
  for(let d=0;d<=cm+1e-9;d+=step){const y=y0+d/cm*H;ctx.fillText(String(d),x0-4,y+3);ctx.strokeStyle='#1c2a32';ctx.beginPath();ctx.moveTo(x0,y);ctx.lineTo(x0+4,y);ctx.stroke()}
  ctx.fillText('cm',x0-4,y0+H+12);ctx.textAlign='left';const label=(t,y,col)=>{ctx.fillStyle='rgba(0,0,0,.72)';ctx.fillRect(x0+3,y-10,ctx.measureText(t).width+8,13);ctx.fillStyle=col;ctx.fillText(t,x0+7,y)};label(`Modo M · ${dop.sweep} mm/s`,y0+12,'#e6edf2');
  const X=b=>x0+W*(1-(beatNow-b)/wb),Y=d=>y0+d/sp.depth*H;ctx.strokeStyle='#ffe398';ctx.fillStyle='#ffe398';ctx.lineWidth=1.4;
  const pts=dop.mcal.map(p=>[X(p.b),Y(p.d)]).filter(p=>p[0]>=x0&&p[0]<=x0+W);for(const [x,y] of pts){ctx.beginPath();ctx.moveTo(x-5,y);ctx.lineTo(x+5,y);ctx.moveTo(x,y-5);ctx.lineTo(x,y+5);ctx.stroke()}
  if(pts.length===2){ctx.setLineDash([3,3]);ctx.beginPath();ctx.moveTo(...pts[0]);ctx.lineTo(...pts[1]);ctx.stroke();ctx.setLineDash([])}
  const t=mText();if(t)label(t.replace('Modo M · ',''),y0+27,'#ffe398');
 }else{ctx.fillStyle='#8aa1ae';ctx.font='12px Segoe UI';ctx.textAlign='center';ctx.fillText('Calculando el modo M…',x0+W/2,y0+H/2)}
 ctx.strokeStyle='#2fe07a';ctx.lineWidth=1.2;ctx.beginPath();for(let x=0;x<=W;x+=2){const b=beatNow-wb*(1-x/W),yy=h-20-ecgValue(((b%1)+1)%1)*20;x?ctx.lineTo(x0+x,yy):ctx.moveTo(x0+x,yy)}ctx.stroke();
 ctx.restore()}
function drawSpectrum(w,h,hImg){
 if(dop.mode==='m'){drawMMode(w,h,hImg);return}
 const x0=44,y0=hImg+4,W=w-x0-12,H=h-hImg-44,sp=dop.spec;ctx.save();ctx.fillStyle='#000';ctx.fillRect(0,hImg,w,h-hImg);
 ctx.strokeStyle='#22313a';ctx.strokeRect(x0,y0,W,H);
 const windowBeats=sweepBeats(),beatNow=dop.beat;
 dop.geom={x0,y0,W,H,hImg};
 if(sp){const IW=Math.max(1,Math.round(W)),IH=Math.max(1,Math.round(H));if(!specCanvas||specCanvas.width!==IW||specCanvas.height!==IH){specCanvas=document.createElement('canvas');specCanvas.width=IW;specCanvas.height=IH}
  const sc=specCanvas.getContext('2d'),img=sc.createImageData(IW,IH),a=img.data;
  for(let x=0;x<IW;x++){const b=beatNow-windowBeats*(1-x/IW),c=Math.floor((((b%1)+1)%1)*sp.cols);for(let yy=0;yy<IH;yy++){const k=Math.min(sp.bins-1,Math.floor(yy/IH*sp.bins)),v=sp.data[k*sp.cols+c],i=(yy*IW+x)*4;a[i]=v*.96;a[i+1]=v;a[i+2]=v*1.04;a[i+3]=255}}
  sc.putImageData(img,0,0);ctx.drawImage(specCanvas,x0,y0,W,H);
  // velocity axis and baseline
  const vy=v=>y0+(sp.top-v)/(sp.top-sp.bottom)*H;ctx.font='10px Consolas';ctx.fillStyle='#9fb2bd';ctx.textAlign='right';const step=[.25,.5,1,2].find(v=>v*H/(sp.top-sp.bottom)>=15)||2;
  for(let v=Math.ceil(sp.bottom/step)*step;v<=sp.top+1e-9;v+=step){const y=vy(v);ctx.fillText(v.toFixed(step<.5?2:1),x0-4,y+3);ctx.strokeStyle='#1c2a32';ctx.beginPath();ctx.moveTo(x0,y);ctx.lineTo(x0+4,y);ctx.stroke()}
  ctx.strokeStyle='#7fb6ff';ctx.beginPath();ctx.moveTo(x0,vy(0));ctx.lineTo(x0+W,vy(0));ctx.stroke();ctx.fillText('m/s',x0-4,y0+H+12);
  ctx.textAlign='left';ctx.fillStyle='#e6edf2';ctx.fillText(sp.mode==='pw'?`PW · Nyquist ${sp.nyquist.toFixed(2)} m/s`:'CW',x0+6,y0+12);
  const vmax=Math.abs(sp.vPeak);ctx.fillStyle='#ffe398';ctx.fillText(`Vmáx ${vmax.toFixed(2)} m/s · ΔP máx ${(4*vmax*vmax).toFixed(0)} mmHg`,x0+6,y0+26);
  if(sp.mode==='pw'&&sp.angle!=null&&sp.angle>20){ctx.fillStyle='#ffb454';ctx.fillText(`Ángulo haz-flujo ≈ ${sp.angle.toFixed(0)}°: la velocidad se subestima (× cos θ)`,x0+6,y0+40)}
  if(sp.mode==='pw'&&sp.blocked){ctx.fillStyle='#ffb454';ctx.fillText('El trayecto hasta el volumen de muestra está bloqueado (costilla o pulmón)',x0+6,y0+40)}
  if(sp.mode==='pw'&&vmax>sp.nyquist*1.02){ctx.fillStyle='#ff9c8a';ctx.fillText('Aliasing: supera el límite de Nyquist → prueba CW o baja la línea base',x0+6,y0+54)}
  if(dop.trace){const t=dop.trace,n=t.to-t.from;ctx.strokeStyle='#63ddc8';ctx.lineWidth=1.5;ctx.beginPath();let pen=false;
   for(let x=0;x<=W;x+=1){const b=beatNow-windowBeats*(1-x/W),c=Math.floor((((b%1)+1)%1)*sp.cols),inside=((c-t.from)%sp.cols+sp.cols)%sp.cols<=n;if(!inside){pen=false;continue}const y=vy(t.side*t.env[c]);if(pen)ctx.lineTo(x0+x,y);else{ctx.moveTo(x0+x,y);pen=true}}
   ctx.stroke();ctx.lineWidth=1;ctx.fillStyle='#63ddc8';ctx.textAlign='left';ctx.fillText(traceText(t),x0+6,y0+H-8);const tw=traceWarning(t);if(tw){ctx.fillStyle='#ffb454';ctx.fillText(tw,x0+6,y0+H-22)}}
  // velocity guides of the function laboratory (dP/dt: 1 and 3 m/s on the side of the jet) and the time calliper
  if(dop.guides&&sp.mode==='cw'){const sg=sp.vPeak<0?-1:1;ctx.strokeStyle='rgba(99,221,200,.75)';ctx.fillStyle='#63ddc8';ctx.setLineDash([2,4]);ctx.textAlign='left';for(const g of dop.guides){const y=vy(sg*g);if(y<y0||y>y0+H)continue;ctx.beginPath();ctx.moveTo(x0,y);ctx.lineTo(x0+W,y);ctx.stroke();ctx.fillText(`${g} m/s`,x0+6,y-3)}ctx.setLineDash([])}
  if(dop.tcal.length){ctx.strokeStyle='#ffe398';ctx.fillStyle='#ffe398';ctx.setLineDash([3,3]);const xs=dop.tcal.map(t=>x0+W*(1-(beatNow-t.b)/windowBeats));for(const x of xs){if(x<x0||x>x0+W)continue;ctx.beginPath();ctx.moveTo(x,y0);ctx.lineTo(x,y0+H);ctx.stroke()}ctx.setLineDash([]);
   const dt=spectralDt();if(dt!=null){ctx.textAlign='left';ctx.fillText(`Δt ${Math.round(dt)} ms${dop.guides?` · 32/Δt = ${Math.round(32000/Math.max(1,dt))} mmHg/s`:''}`,Math.min(x0+W-190,Math.max(x0+6,Math.min(...xs)+6)),y0+12)}}
  if(dop.caliper!=null){const y=vy(dop.caliper);ctx.strokeStyle='#ffe398';ctx.setLineDash([3,3]);ctx.beginPath();ctx.moveTo(x0,y);ctx.lineTo(x0+W,y);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#ffe398';ctx.textAlign='right';ctx.fillText(`${dop.caliper.toFixed(2)} m/s · ${(4*dop.caliper*dop.caliper).toFixed(0)} mmHg`,x0+W-4,y-4)}
 }else{ctx.fillStyle='#8aa1ae';ctx.font='12px Segoe UI';ctx.textAlign='center';ctx.fillText('Calculando el espectro…',x0+W/2,y0+H/2)}
 // ECG under the spectrum, same time axis
 ctx.strokeStyle='#2fe07a';ctx.lineWidth=1.2;ctx.beginPath();for(let x=0;x<=W;x+=2){const b=beatNow-windowBeats*(1-x/W),yy=h-20-ecgValue(((b%1)+1)%1)*20;x?ctx.lineTo(x0+x,yy):ctx.moveTo(x0+x,yy)}ctx.stroke();
 ctx.restore()}
// ---------------------------------------------------------------- colour Doppler controls
function setColor(values){engine.set({color:{...engine.params.color,...values}});$('color-tools').hidden=!engine.params.color.on;requestSim(false);instrument?.update()}
function colorToggle(){if(!ready)return;if(state.mode!=='echo'||echoSource!=='sim'){state.mode='echo';echoSource='sim';$('echo-source').value='sim';for(const m of ['anatomy','echo'])$(`mode-${m}`).classList.toggle('active',m==='echo');$('echo-tools').hidden=false;$('sim-tools').hidden=false;syncControls()}setColor({on:!engine.params.color.on});status(engine.params.color.on?'Doppler color activo · pulsa la imagen para mover la caja':'Doppler color apagado')}
function moveColorBox(x,y){const c=engine.params.color,p=poseFromState(state),span=(c.roi.r1-c.roi.r0)*p.depth,r=Math.hypot(x,y),lim=p.sector/2,half=c.roi.half;
 setColor({roi:{...c.roi,center:Math.max(-lim+half*.5,Math.min(lim-half*.5,Math.atan2(x,y)*180/Math.PI)),r0:Math.max(.02,(r-span/2)/p.depth),r1:Math.min(1,(r+span/2)/p.depth)}})}
function focusColorOn(point){if(!point)return;setColor({on:true,roi:roiAround(poseFromState(state),point,{half:engine.params.color.roi.half,span:.05})})}
$('dop-scale').onchange=()=>{const v=$('dop-scale').value;dop.scale=v?Number(v):null;dop.caliper=null;requestSpectrum()};
$('dop-baseline').onchange=()=>{dop.baseline=Number($('dop-baseline').value);dop.caliper=null;requestSpectrum()};
$('dop-trace').onclick=()=>{dop.traceOn=!dop.traceOn;$('dop-trace').classList.toggle('active',dop.traceOn);dop.trace=dop.traceOn&&dop.spec&&dop.spec.mode!=='m'?traceVTI(dop.spec,heartRate):null;if(dop.traceOn&&!dop.trace)status('Sin envolvente que trazar: coloca el cursor sobre un flujo');else updateDopReadout();renderScan()};
$('dop-sweep').onchange=()=>{dop.sweep=Number($('dop-sweep').value);dop.mcal=[];dop.tcal=[];renderScan()};
$('m-kind').onchange=()=>{dop.mkind=$('m-kind').value;dop.mcal=[];const m=dop.mkind;status(m?`Modo M · mide ${{LVIDd:'el diámetro diastólico (el mayor, al final de la diástole) de borde a borde de la cavidad',LVIDs:'el diámetro sistólico (el menor) de borde a borde de la cavidad',MAPSE:'la excursión del anillo mitral lateral: del punto más bajo al más alto de su línea',TAPSE:'la excursión del anillo tricuspídeo lateral: del punto más bajo al más alto de su línea'}[m]}`:'Modo M · distancia libre');renderScan()};
// CW line through a lesion at its systolic position (the heart moves under a fixed line). Each lesion is measured
// from the window that best aligns the beam with its jet, as in practice.
const CW_PLAN={ebstein:{view:'a4c',why:'apical 4 cámaras: el jet de insuficiencia tricuspídea va alineado con el haz'},vsdpm:{view:'plax',why:'paraesternal largo: el jet de la CIV va hacia la sonda'},vsdm:{view:'plax',why:'paraesternal largo: jet hacia la sonda'},coarct:{view:'ssn',why:'supraesternal: el haz sigue la aorta descendente'},lvh:{view:'a3c',why:'apical 3 cámaras: el tracto de salida alineado con el haz'},pda:{view:'psaxAV',why:'eje corto inclinado hacia la bifurcación pulmonar: el jet ductal vuelve por el tronco hacia la sonda'}};
function cwTarget(id){const plan=CW_PLAN[id],t=simViews?.[plan.view];if(!t)return null;if(id!=='pda')return t;
 const lm=engine.landmarks,pv=lm.pulmonaryValve,dp=lm.ductPulmonary,tgt=pv.map((v,i)=>v+(dp[i]-v)*.6),o=t.origin,unit=a=>{const l=Math.hypot(...a)||1;return a.map(v=>v/l)},cr=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
 const d=unit(sub(tgt,o)),n=unit(cr(d,sub(dp,pv)));let u=unit(cr(d,n));if(u[0]+u[2]<0)u=u.map(v=>-v);return {origin:o,d,u,n:unit(cr(u,d)),depth:.15,sector:80,meta:{center:tgt,landmarks:{}}}}
async function cwOnLesion(id){const plan=CW_PLAN[id];let pt=lesionPosition(id);if(!plan||!pt||!ready)return;
 if(id==='pda'){const lm=engine.landmarks;pt=lm.ductPulmonary.map((v,i)=>v+(lm.pulmonaryValve[i]-v)*.25)}
 const target=cwTarget(id);if(target){const {solveState}=await import('./views.mjs');const sol=solveState(target,PRESET_OF_WINDOW[VIEW_INFO[plan.view].window]);applyState({...sol.state,depth:physical(target.depth),mode:'echo'})}
 const m=new HeartMotion(engine.landmarks),cur=m.forward(pt,.8),p=poseFromState(state),q=cur.map((v,i)=>v-p.origin[i]),x=q[0]*p.u[0]+q[1]*p.u[1]+q[2]*p.u[2],y=q[0]*p.d[0]+q[1]*p.d[1]+q[2]*p.d[2];
 if(dop.mode!=='cw')setDopMode('cw');dop.autoBase=true;dop.optimize=true;dop.scale=5;$('dop-scale').value='5';aimDoppler(x,y);status(`CW desde ${plan.why}. Ajustando el ángulo…`)}
$('color-scale').onchange=()=>setColor({nyquist:Number($('color-scale').value)});
$('color-size').onchange=()=>setColor({roi:{...engine.params.color.roi,half:Number($('color-size').value)}});
function drawColorBox(p,cx,cy,scale,ySign){const c=engine.params.color;if(!c.on)return;const r=c.roi,a0=ySign*Math.PI/2-rad(r.center+r.half)*ySign,a1=ySign*Math.PI/2-rad(r.center-r.half)*ySign;
 // angles on canvas: a beam at angle θ (toward +u, image right) is drawn at canvas angle π/2−θ (ySign=1)
 const t0=rad(r.center-r.half),t1=rad(r.center+r.half),R0=r.r0*p.depth*scale,R1=r.r1*p.depth*scale,pt=(t,R)=>[cx+Math.sin(t)*R,cy+ySign*Math.cos(t)*R];
 ctx.save();ctx.strokeStyle='rgba(230,236,240,.75)';ctx.lineWidth=1;ctx.beginPath();let q=pt(t0,R0);ctx.moveTo(...q);for(let i=0;i<=24;i++)ctx.lineTo(...pt(t0+(t1-t0)*i/24,R0));for(let i=0;i<=24;i++)ctx.lineTo(...pt(t1-(t1-t0)*i/24,R1));ctx.closePath();ctx.stroke();
 // colour bar
 const bx=14,by=36,bh=90;for(let i=0;i<bh;i++){const w=1-2*i/bh,v=Math.round(w*127)+128;ctx.fillStyle=`rgb(${COLOR_MAP[v*3]},${COLOR_MAP[v*3+1]},${COLOR_MAP[v*3+2]})`;ctx.fillRect(bx,by+i,9,1)}
 ctx.font='10px Consolas';ctx.fillStyle='#cfd8de';ctx.textAlign='left';ctx.fillText(`+${c.nyquist.toFixed(1)}`,bx+12,by+8);ctx.fillText(`−${c.nyquist.toFixed(1)}`,bx+12,by+bh);ctx.fillText('m/s',bx+12,by+bh/2+3);ctx.restore()}
function stopSweep(){sweeping=false;$('sweep').textContent='▶ Barrido';$('sweep').classList.remove('active');if(active&&active.id===revision)status(frozen?'Plano congelado':'Vistas sincronizadas')}
function preset(key){if(frozen||!ready)return;stopSweep();Object.assign(state,defaultState(key),{mode:state.mode,gain:state.gain});selected=null;crosshair=null;syncControls();requestSlice()}
document.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>preset(b.dataset.preset));
$('reset-pose').onclick=()=>preset(state.preset);$('reset-camera').onclick=()=>{beam?.setFollow(false);views.forEach(resetCamera)};
$('expose').onchange=()=>{if(active)views.forEach(v=>updateView(v,active.pose))};
$('mode-sketch').onclick=()=>{if(frozen||imageOnly||!ready)return;display.sketch=true;if(state.mode!=='anatomy')$('mode-anatomy').onclick();else renderScan()};
$('mode-anatomy').addEventListener('click',()=>{display.sketch=false}); // a real click (the Lámina button calls onclick directly)
for(const mode of ['anatomy','echo'])$(`mode-${mode}`).onclick=()=>{if(frozen||(imageOnly&&mode==='anatomy'))return;state.mode=mode;$('echo-tools').hidden=mode!=='echo';for(const m of ['anatomy','echo'])$(`mode-${m}`).classList.toggle('active',m===mode);if(!realEcho())references?.video.pause();syncControls();requestSlice()};
$('echo-source').onchange=()=>{if($('echo-source').value==='volume'){location.href='echo4d.html';return}echoSource=$('echo-source').value;$('sim-tools').hidden=echoSource!=='sim';requestSim(false);display.measuring=false;display.points=[];crosshair=null;if(active)views.forEach(v=>updateView(v,active.pose));if(!realEcho())references?.video.pause();syncControls();renderScan();renderStructures()};
$('freeze').onclick=()=>{if(!ready)return;frozen=!frozen;if(realEcho()){if(frozen){resumeAfterFreeze=!references.video.paused;references.video.pause()}else if(resumeAfterFreeze){resumeAfterFreeze=false;references.video.play().catch(()=>{})}}stopSweep();$('freeze').textContent=frozen?'Reanudar':'Congelar';$('freeze').classList.toggle('active',frozen);syncControls();status(frozen?'Plano congelado':'Vistas sincronizadas')};
$('sweep').onclick=()=>{if(!ready||frozen)return;if(sweeping){stopSweep();return}sweeping=true;sweepStart=performance.now();sweepBase=state.tilt;$('sweep').textContent='■ Detener barrido';$('sweep').classList.add('active')};

$('display-orientation').onchange=()=>{pediatricDisplay=$('display-orientation').value==='pediatric';renderScan();tutor?.observe(teachingSnapshot())};

const composite=document.createElement('canvas');composite.width=1440;composite.height=720;const cc=composite.getContext('2d');
function compositeFrame(){
  cc.fillStyle='#0a1118';cc.fillRect(0,0,1440,720);cc.fillStyle='#dcf3ee';cc.font='23px Segoe UI';cc.fillText('CARDIOLAB / ECO INTERACTIVO',24,35);
  const names=['Sonda en el tórax','Plano anatómico',realEcho()?'Clip real procesado · sin registro 3D':'Imagen 2D del mismo plano'];[...views.map(v=>v.renderer.domElement),scan].forEach((canvas,i)=>{cc.fillStyle='#b0c2cc';cc.font='16px Segoe UI';cc.fillText(names[i],24+480*i,75);const scale=Math.min(450/canvas.width,530/canvas.height),w=canvas.width*scale,h=canvas.height*scale;cc.drawImage(canvas,24+480*i+(450-w)/2,100+(530-h)/2,w,h)});
  cc.fillStyle='#8fa3b0';cc.font='13px Segoe UI';cc.fillText(realEcho()?'Atlas estático + clip real independiente · ajustes digitales · sin registro espacial ni validación clínica':`Atlas estático · corte sintético · presentación ${pediatricDisplay?'pediátrica':'vértice arriba'} · no validado clínicamente`,24,662);
  if(active)cc.fillText(`${PRESETS[active.state.preset].name}  |  Tilt ${active.state.tilt.toFixed(1)}° · Rock ${active.state.rock.toFixed(1)}° · Rotación ${active.state.rotation.toFixed(1)}°`,24,691);
}
function download(blob,name){const a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)}
function exportMetadata(poses=[]){return {application:'CardioLab Echo 0.1',created:new Date().toISOString(),source:manifest.source,license:manifest.license,geometrySHA256:manifest.geometrySHA256,anatomy:'Adult reference atlas; procedural torso fitted to the heart by age (thorax-fit.mjs)',body:{...body},image:realEcho()?'Processed frames of acquired echocardiography video; no spatial registration to atlas':'mesh-plane section; synthetic display, no acoustic propagation',video:realEcho()?videoImage.metadata():null,clipLicense:realEcho()?'User supplied; not covered by atlas license; no public distribution authorization established':null,clinicalValidation:false,cardiacMotion:false,patient:{...patient,bsa:bsaHaycock(patient.weight,patient.height),bodyScale:BODY.k,note:'Adult atlas scaled linearly by bodyScale; lengths in this file are atlas units unless stated'},recordedCardiacMotion:realEcho(),processing:realEcho()?{gain:state.gain,...displaySnapshot()}:null,console:displaySnapshot(),presentation:{videoNativeOrientation:realEcho(),atlasPediatric:pediatricDisplay,pediatric:pediatricDisplay,ySign:active?scanYSign(active.state.preset,pediatricDisplay):1},pose:active?.pose,controls:active?.state,poses}}
$('capture').onclick=()=>{if(!active||active.id!==revision)return;compositeFrame();composite.toBlob(blob=>download(blob,'CardioLab_Eco_captura.png'));download(new Blob([JSON.stringify(exportMetadata(),null,2)],{type:'application/json'}),'CardioLab_Eco_posicion.json')};
let lastRecordingUrls=[];
function presentRecording(blob,metadata){
  for(const url of lastRecordingUrls)URL.revokeObjectURL(url);
  const videoUrl=URL.createObjectURL(blob),metadataUrl=URL.createObjectURL(new Blob([JSON.stringify(metadata,null,2)],{type:'application/json'}));lastRecordingUrls=[videoUrl,metadataUrl];
  const ext=recordingExtension(blob.type),link=$('download-video');link.href=videoUrl;link.download=`CardioLab_Eco_barrido.${ext}`;link.textContent=`Descargar ${ext.toUpperCase()}`;
  $('download-positions').href=metadataUrl;$('download-positions').download='CardioLab_Eco_barrido_posiciones.json';
  $('recording-result').hidden=false;$('recording-message').textContent=ext==='mp4'?'MP4 listo. Pulsa Descargar MP4 para guardarlo.':'Este navegador solo pudo grabar WebM. Puedes guardarlo aquí; para grabar MP4, abre el simulador en Edge actualizado.';
  $('recording-result').dataset.format=ext;
  $('recording-result').scrollIntoView({block:'nearest',behavior:'smooth'});
}
$('record').onclick=()=>{
  if(recording){if(recording.recorder.state==='recording')recording.recorder.stop();return}if(!active)return;
  if(!window.MediaRecorder||!composite.captureStream){status('Este navegador no permite grabar; usa Capturar.',true);return}
  compositeFrame();const stream=composite.captureStream(20),chunks=[];let recorder;
  try{recorder=createVideoRecorder(stream)}catch(e){stream.getTracks().forEach(t=>t.stop());status(e.message,true);return}
  poseLog.length=0;poseLog.push({t:0,pose:active.pose,controls:active.state,display:displaySnapshot()});const session={recorder,start:performance.now(),stream,lastFrame:0,failed:false};recording=session;
  recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
  const cleanup=()=>{stream.getTracks().forEach(t=>t.stop());if(recording===session)recording=null;$('record').textContent='● Grabar 10 s';$('record').disabled=false;$('record').classList.remove('active');instrument?.update()};
  recorder.onerror=()=>{session.failed=true;cleanup();status('No se pudo grabar el clip. Reintenta en Edge actualizado.',true)};
  recorder.onstop=()=>{
    const metadata=exportMetadata([...poseLog]),blob=new Blob(chunks,{type:recorder.mimeType});cleanup();
    if(session.failed)return;
    if(!blob.size){status('El clip quedó vacío. Graba durante al menos un segundo.',true);return}
    metadata.recording={mimeType:recorder.mimeType,extension:recordingExtension(recorder.mimeType),sizeBytes:blob.size};presentRecording(blob,metadata);
  };
  try{recorder.start()}catch(e){cleanup();status('No se pudo iniciar la grabación: '+e.message,true);return}
  $('record').classList.add('active');$('record').disabled=true;setTimeout(()=>{if(recording===session){$('record').disabled=false;instrument?.update()}},300);instrument?.update();
};
// calculation sheet (calc.mjs): each formula with its inputs, filled with what was measured in this session when there is something
function openCalc(){
 const esc=t=>String(t??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])),n=(v,d)=>v==null||!Number.isFinite(v)?'':String(+v.toFixed(d)),t=dop.trace;
 const vel=dop.caliper!=null?Math.abs(dop.caliper):t?t.vMax:dop.spec&&dop.spec.mode!=='m'?Math.abs(dop.spec.vPeak):null;
 const pre={bernoulli:{v:n(vel,2)},fs:{dd:n(dop.mm.LVIDd,1),ds:n(dop.mm.LVIDs,1)},sv:{vti:n(t?t.vti*100:null,1),hr:String(Math.round(heartRate))},qpqs:{}};
 openInfo('Cálculos',`<p class="micro">Fórmulas con lo que has medido en esta sesión (velocidad, trazo de VTI, modo M) o con lo que escribas. Ayuda docente: no valida las entradas ni sustituye el criterio de cuándo aplica cada fórmula.</p>${SHEET.map(c=>`<section class="calc" data-calc="${c.id}"><h3>${esc(c.name)} ${tag(['ecuacion',{fuente:c.source}],c.formula)}</h3><p class="calc-formula">${esc(c.formula)}</p><div class="calc-in">${c.inputs.map(([id,label,unit,def])=>`<label>${esc(label)} <span><input type="text" inputmode="decimal" data-in="${id}" value="${esc(pre[c.id]?.[id]||(def??''))}"> ${esc(unit)}</span></label>`).join('')}</div><output></output>${c.note?`<p class="micro">${esc(c.note)}</p>`:''}</section>`).join('')}`);
 for(const sec of $('info-body').querySelectorAll('[data-calc]')){const c=SHEET.find(x=>x.id===sec.dataset.calc),out=sec.querySelector('output');
  const run=()=>{const i={};for(const el of sec.querySelectorAll('[data-in]')){const s=el.value.trim().replace(',','.');i[el.dataset.in]=s===''?NaN:Number(s)}const r=c.run(i);out.textContent=r==null?'—':`= ${(r*(c.scale||1)).toFixed(c.digits).replace('.',',')} ${c.unit}${c.extra&&c.extra(i)?' · '+c.extra(i):''}`};
  sec.querySelectorAll('[data-in]').forEach(el=>el.oninput=run);run()}
}
function openInfo(title,html){$('info-title').textContent=title;$('info-body').innerHTML=html;$('info').showModal()}
$('close-info').onclick=()=>$('info').close();$('help').onclick=()=>{openInfo('Cómo usarlo',`<p><button id="tour-start" class="primary">Ver el recorrido de 1 minuto</button></p><ol><li><b>Elige una ventana</b> arriba (paraesternal, apical, subcostal o supraesternal). Es un punto de partida aproximado, como apoyar la sonda en el sitio correcto.</li><li><b>Mueve la sonda</b>: arrastra sobre el tórax para deslizarla y usa <b>Rotar</b>, <b>Inclinar (tilt)</b> y <b>Bascular (rock)</b>. El marcador de la sonda corresponde al lado derecho de la imagen; arriba a la derecha verás hacia qué hora del reloj torácico apunta.</li><li><b>Oriéntate con la referencia</b>: en «Sonda en el tórax» ves la sonda, la flecha del marcador, los espacios intercostales numerados sobre el esternón, un perfil visto desde la izquierda y la posición en palabras (espacio intercostal, línea, hora del marcador y hacia dónde va el haz). En «Plano en el corazón» cada estructura que corta el haz lleva su nombre al margen, y abajo se lee lo que atraviesa el eje del haz, de cerca a lejos. Bajo cada maniobra aparece qué entra (+) o sale (−) del centro de la imagen si mueves en ese sentido y cuánto hay que mover: pasa el cursor para ver el plano previsto, haz clic para moverte.</li><li><b>Tu teléfono como sonda</b> (arriba, «Sonda: teléfono»): escanea el QR, sujeta el teléfono con la pantalla hacia ti, el borde inferior sobre el tórax de un muñeco o una almohada y el borde derecho como marcador. Elige la ventana, pulsa Calibrar y gira, inclina y bascula: la sonda virtual sigue al teléfono. El deslizamiento se hace con el panel táctil del teléfono.</li><li><b>Mide la función sistólica</b> (pestaña «Función»): elige cómo se contraen los ventrículos, o pide un paciente sorpresa, y mide con cada método —fracción de acortamiento, Simpson biplano, área–longitud, MAPSE, TAPSE, FAC, dP/dt por la insuficiencia mitral, acortamiento longitudinal—. Los trazados se hacen sobre la imagen congelada, con los botones de cuadro, deshacer y terminar sobre la propia imagen; cada ficha explica qué mide el método, cómo se adquiere y dónde engaña, y «Comparar con el modelo» enseña lo que hace de verdad el corazón simulado.</li><li><b>Elige el paciente</b> (arriba, junto a Presentación): de recién nacido a adolescente. Cambian el tamaño del corazón y del tórax, la frecuencia cardíaca, la profundidad de partida y la frecuencia de la sonda; en un niño pequeño usa poca profundidad y más MHz.</li><li><b>Mira la imagen eco simulada</b>: se calcula en tiempo real atravesando un modelo acústico del tórax (costillas, pulmón, hígado, miocardio, sangre, pericardio). Las costillas y el pulmón dan sombra: si la imagen se oscurece, cambia de espacio intercostal o de ángulo.</li><li><b>Ajusta como en un ecógrafo</b>: ganancia, TGC, profundidad, sector, frecuencia (más MHz = más detalle y menos penetración), foco (triángulo en la escala de profundidad), rango dinámico, armónico (THI), persistencia y zoom. Arriba a la izquierda de la imagen ves sonda, modo, frecuencia de cuadros (FR) y ajustes, como en un equipo real: más profundidad, más sector o el color bajan la FR.</li><li><b>Cada maniobra se anuncia sobre la imagen</b> con las mismas palabras que las pistas (por ejemplo «bascula hacia el marcador»). El marcador está a la derecha de la imagen: D o + en «Bascular» dirige el haz hacia él. Congelado, ← → recorren el cine.</li><li><b>Entrenador de vistas</b>: elige una vista estándar y corrige la sonda hasta que el medidor llegue a verde. Pide pistas, mira la vista ideal o la solución. Cuando la domines, elige <b>Ponerme a prueba</b>: el corazón se oculta y solo te guía la imagen eco; al evaluar se revela tu plano frente al ideal.</li><li><b>Leer la imagen</b>: preguntas que genera el propio simulador (qué vista es, qué estructura marca la cruz, qué maniobra o qué ajuste corrige la imagen). Solo ves la eco; después puedes abrir ese plano en el simulador con el corazón visible. Lo que fallas vuelve a salir antes. Teclas 1–4 para responder.</li><li><b>Doppler color</b>: tecla Color de la consola. Pulsa la imagen para mover la caja y cambia la escala para ver el aliasing.</li><li><b>Diseño cabina</b> (arriba a la derecha): la sonda y una consola compacta quedan juntas bajo las imágenes, sin tener que desplazarte. TGC, «Consola completa» y los atajos están en la esquina de la consola. Teclado: flechas deslizan la sonda, Q/E rotan, W/S inclinan, A/D basculan (Mayús = paso fino), Espacio congela, +/− profundidad, coma/punto ganancia, C color, P/K Doppler PW/CW; la rueda sobre la eco cambia la profundidad. Pulsa <kbd>?</kbd> para ver todos.</li><li><b>Mapa del haz</b> (vista 02): las estructuras que cruza el plano se ven sólidas, con su corte dibujado y su nombre; el resto queda en transparencia. Cuando algo entra al haz parpadea con «+», y cuando sale queda un rótulo «−» unos segundos: si pierdes la mitral al inclinar, lo ves en 3D. Abajo, la línea central lista lo que atraviesa en orden de profundidad. «Como la imagen» pone el corte de frente, orientado como la eco (marcador a la derecha, sonda donde la muestra la pantalla) y lo sigue mientras mueves la sonda; arrastra la vista para salir.</li><li><b>Doppler espectral</b>: teclas PW y CW. Pulsa la imagen para colocar el volumen de muestra (PW) o la línea (CW); pulsa el espectro para medir una velocidad y su gradiente (4v²). Cambia la escala y la línea base para resolver el aliasing. En Cardiopatías, «Medir con Doppler continuo» lleva la sonda a la ventana que alinea el haz con el jet.</li><li><b>Modo M</b>: tecla M. Pulsa la imagen para orientar la línea (perpendicular al septo y a la pared posterior); congela y pulsa la tira dos veces para medir distancia y tiempo. Con «DdVI» y «DsVI» obtienes la fracción de acortamiento.</li><li><b>Trazo y cálculos</b>: con PW o CW, «Trazar VTI» sigue la envolvente y da VTI, velocidades y gradientes; si la escala la corta, hay aliasing o sobra ganancia, lo avisa. Las perillas de ganancia de color, ganancia Doppler, volumen de muestra y filtro de pared aparecen con su modo. «Cálculos» (consola) reúne las fórmulas con lo que has medido.</li><li><b>Evalúa tu ajuste</b>: en «Leer la imagen», abre una imagen mal ajustada, corrígela con la consola y pulsa «Evaluar mi ajuste»: el simulador mide tu imagen frente a la de referencia.</li><li><b>Cardiopatías</b>: carga una lesión (CIA, CIV, canal AV, ductus, coartación, derrame, hipertrofias) y búscala; o resuelve un caso incógnito.</li></ol><p>Ratón derecho: girar el tórax · ratón izquierdo sobre el corazón: girar la anatomía · rueda: acercar.</p>`);$('tour-start').onclick=()=>{$('info').close();tour?.start()}};
const SOURCES=`<p><b>Qué es y qué no es.</b> CardioLab es una herramienta docente para aprender orientación, adquisición e interpretación básica de ecocardiografía pediátrica. No es un ecógrafo, no está validada clínicamente y no acredita competencia: complementa, no sustituye, la práctica supervisada.</p>
<p><b>Anatomía.</b> <a href="https://github.com/Z-Anatomy/Models-of-human-anatomy" target="_blank" rel="noopener">Z-Anatomy</a> (CC BY-SA 4.0), derivado de BodyParts3D / DBCLS (CC BY-SA 2.1 Japan): 38 estructuras cardíacas y la caja torácica. Es un corazón adulto de referencia, sin variantes. Para acercar el eje del ventrículo izquierdo a la orientación habitual se aplica al cargarlo una rotación rígida de 20° sobre el eje vertical; el tórax es una superficie ilustrativa. <a href="assets/LICENSE-anatomy.txt" target="_blank">Licencia y atribuciones</a>.</p>
<p><b>Tamaño del paciente.</b> El atlas es un corazón adulto. Para cada paciente (de recién nacido a adolescente) se escala toda la anatomía, tórax incluido, por un factor lineal √(SC / SC del adulto del atlas), con la superficie corporal (SC) de Haycock: las dimensiones cardíacas lineales crecen aproximadamente con SC<sup>0,5</sup>. La física acústica (atenuación, longitud de onda, anchura del haz, PRF del Doppler) no se escala: por eso en un niño pequeño se usan menos profundidad y más frecuencia. La frecuencia cardíaca y la frecuencia de sonda de partida son valores típicos por edad.</p>
<p><b>El tórax, a la medida del corazón.</b> El atlas es un adulto en supino e inspiración: su corazón queda lejos de la pared. El simulador no mueve el corazón sino el tórax: piel, costillas, pulmón e hígado se acercan a lo largo de rayos desde el centro del corazón, sin tocar el corazón ni los grandes vasos. Por delante del corazón la pared se apoya en él, como en decúbito lateral izquierdo (decisión docente). En el recién nacido todo el tórax se ajusta para que el índice cardiotorácico sea el punto medio del rango normal publicado (43,2–56,5 %; Edwards 1981); entre 1 mes y 2 años se interpola hasta el del atlas (0,45), sin fuente. Hasta el año el timo ocupa el mediastino anterosuperior, con el patrón ecográfico descrito por Han (2001), y se reduce hasta desaparecer del modelo a los 6 años (decisión docente). El hígado llega hasta el diafragma bajo el corazón y la ventana subcostal queda junto al xifoides. No se modelan el grosor relativo de la pared del VD del recién nacido ni la orientación más horizontal de su corazón.</p>
<p><b>Respiración y ventrículo derecho.</b> Con «Respira» el corazón se desplaza bajo la sonda en cada respiración (una cada cuatro latidos; excursión, dirección y forma son supuestos docentes); Doppler, modo M y las figuras del estudio se calculan en apnea. El VD tiene tamaño de adulto normal y su anillo tricuspídeo desciende una distancia normal (TAPSE; Sawada 2023, adultos), pero su cambio fraccional de área es de ~20 % frente al 43 % normal: es un límite del modelo. El Qp/Qs medido con VTI × área de anillo en las válvulas semilunares reproduce el del modelo si el haz está alineado.</p>
<p><b>Puntuaciones Z.</b> El cáliper puede nombrar la medida y calcular su puntuación Z con las ecuaciones del <a href="https://doi.org/10.1161/CIRCIMAGING.117.006979" target="_blank" rel="noopener">Pediatric Heart Network (Lopez 2017)</a>: Z = (medida / SC<sup>α</sup> − media) / DE. Por ahora solo se incluyen los coeficientes verificados con el texto publicado (anillo mitral). Al escalar la anatomía con √SC, un corazón normal conserva su puntuación Z en todos los tamaños.</p>
<p><b>Imagen eco simulada.</b> Las mallas se convierten en un volumen de tejidos de 1 mm (miocardio, cavidades, válvulas, grandes vasos, pericardio, costillas) y un volumen torácico de 2,5 mm. Pulmón, hígado, diafragma y la vena cava inferior abdominal con las venas suprahepáticas son aproximaciones propias, porque el atlas no los incluye. El esternón y el xifoides se tratan como cartílago con núcleos de osificación, como en el niño: atenúan pero no bloquean. Las costillas quedan registradas con el corazón del atlas. La piel se ajusta al tórax: queda a pocos milímetros de la parrilla costal y a ~1,5 cm del corazón en las ventanas paraesternales (medidas del adulto, escaladas al paciente). El atlas dejaba además un espacio de 3–4 cm entre la parrilla costal y el ápex que en el paciente no existe: el corazón se ha desplazado 2 cm hacia la izquierda y adelante (en horizontal), con el tejido de alrededor adaptándose de forma suave y sin mover cuello, escotadura supraesternal ni manubrio; el volumen acústico, las mallas 3D y los puntos de referencia comparten exactamente esa deformación. El tejido profundo que aún queda entre costillas y corazón se muestra tenue. La textura del miocardio, el brillo del pericardio (sin saturar), el grosor irregular de los velos y la reverberación del campo cercano imitan el aspecto de una imagen armónica. Cada línea del sector se traza con atenuación dependiente de la frecuencia, reflexión especular según el ángulo, speckle fijado a la anatomía, sombra de costillas y pulmón, reverberaciones pleurales y la resolución del haz. Para acercarla a un equipo real se añaden heterogeneidad del tejido (agrupación del speckle y bordes irregulares), directividad del elemento, un velo de lóbulos laterales, ruido de campo cercano, reducción de speckle y un mapa de grises con rechazo. El modo armónico (THI, por defecto) se aproxima con sus efectos visibles: menos ruido cercano y lóbulos laterales, haz más estrecho, señal débil junto a la sonda y algo menos de penetración; no se simula la propagación no lineal. El foco de transmisión estrecha el haz a su profundidad. La frecuencia de cuadros se calcula con la profundidad, el sector y la caja de color, y la pantalla solo muestra los cuadros adquiridos. Es una simulación simplificada, sin valores medibles con significado clínico.</p>
<p><b>Doppler color.</b> Cada compartimento sanguíneo tiene un campo de dirección calculado por distancia geodésica entre su entrada y su salida (1 mm). Encima se aplican ondas E y A, la eyección y los retornos venosos, y las lesiones agregan jets (cortocircuitos, coartación, obstrucción del tracto de salida). La velocidad radial se muestra con límite de Nyquist, aliasing, filtro de pared y mosaico por turbulencia. Las velocidades son docentes, no mediciones, y no hay insuficiencias valvulares.</p>
<p><b>Doppler espectral.</b> PW promedia el flujo dentro de un volumen de muestra de 3 mm; su límite de Nyquist baja con la profundidad (PRF limitada por el trayecto de ida y vuelta) y las velocidades mayores se repliegan. CW suma todo el haz, que sale de una apertura de ~12 mm y converge en el foco, sin aliasing. Ambos incluyen filtro de pared, ensanchamiento espectral (mayor en flujo turbulento) y bloqueo por costilla o pulmón. El gradiente se estima con Bernoulli simplificada (ΔP = 4v²). Las curvas siguen el mismo campo de flujo docente: la CIV restrictiva es holosistólica, el ductus continuo, la coartación con cola diastólica y la obstrucción dinámica del tracto de salida con pico telesistólico. No sustituyen mediciones reales.</p>
<p><b>Latido.</b> Movimiento esquemático: contracción radial y descenso de la base de los ventrículos, apertura de válvulas AV (ondas E y A) y semilunares. El velo anterior mitral no existe en el atlas y se genera; los tiempos no corresponden a un paciente.</p>
<p><b>Vistas del entrenador.</b> Se calculan a partir de reparos anatómicos del atlas (ápex, válvulas, septos, arco aórtico), buscando una ventana libre de costillas y pulmón. Son vistas de referencia del modelo, no posiciones universales en pacientes.</p>
<p><b>Cardiopatías.</b> Cada lesión es una edición reversible del volumen acústico (por ejemplo, un defecto esférico en el septo o un derrame de 9 mm). Muestran dónde buscar y qué vista usar; no reproducen la morfología completa ni la hemodinámica.</p>
<p><b>Clips reales.</b> Vídeos aportados por el usuario, sin registro al atlas. No publicar sin anonimización y autorización.</p>
<p><b>Código.</b> Código abierto bajo <a href="LICENSE" target="_blank">licencia MIT</a>. La licencia MIT no cubre los datos anatómicos (CC BY-SA) ni el volumen 4D, que conservan sus licencias.</p>
<p><b>Curso.</b> Actividades originales con referencias a la <a href="https://www.asecho.org/wp-content/uploads/2024/02/2024-Peds-TTE_PIIS0894731723006223.pdf" target="_blank" rel="noopener">guía ASE de ecocardiografía pediátrica 2024</a>; terminología de maniobras según <a href="https://www.asecho.org/wp-content/uploads/2019/01/2019_Comprehensive-TTE.pdf" target="_blank" rel="noopener">ASE 2019</a>. Las guías no validan esta herramienta.</p>`;
$('sources').onclick=()=>openInfo('Alcance y fuentes',SOURCES);
// public build (no user clips): hide the real-clip entry points
if(window.CARDIOLAB_PUBLIC){document.querySelector('#echo-source option[value=real]')?.remove();$('reference-toggle').hidden=true}

let lastSweepRequest=0;
let guide=null; // reference of the probe on the chest and forecast of each maneuver (probe-guide.mjs)
let drawSimFailed=false; // a failure drawing the image is reported once and never stops the 3D views
function animate(now){requestAnimationFrame(animate);frameCount++;videoImage?.tick();
  const dt=Math.min(.1,(now-lastTick)/1000);lastTick=now;if(!frozen&&engine.params.beating&&beatSpeed>0){const np=phase+dt*heartRate/60*beatSpeed;if(np>=1)breathBeat=(breathBeat+1)%BREATH_BEATS;phase=np%1;dop.beat+=dt*heartRate/60*beatSpeed}if(phaseLock!=null){phase=phaseLock;dop.beat=phaseLock}
  if(simEcho()&&ready&&active){if(simQuick&&!dragging&&!sweeping&&now-lastPoseChange>260)requestSim(false);try{drawSim()}catch(e){if(!drawSimFailed){drawSimFailed=true;console.error(e)}}}if(sweeping&&ready&&!frozen&&now-lastSweepRequest>65){state.tilt=clamp(sweepBase+12*Math.sin((now-sweepStart)/1500),-60,60);syncControls();requestSlice();lastSweepRequest=now}beam?.frame(now,selected);planeMap?.frame();explore?.frame(now);
  if(scene?.on){scene.beam.frame(now,selected);scene.frame(now)}
  for(const D of [dissect,scene?.dissect])if(D?.enabled){const N=CINE_PHASES,idx=!engine.params.beating?0:simEcho()&&shownPhaseIndex>=0?shownPhaseIndex%N:Math.floor(phase*N)%N;D.request(idx,N);D.apply(explore?.selectedMeshIds()||(selected!=null?[selected]:[]),projection,scanWidth,scanHeight)}
  for(const v of views){if(v===views[1]&&scene?.on)continue;v.orbit.update();v.renderer.render(v.scene,v.camera)}if(!scene?.on)guide?.renderInset();guide?.frame();if(recording){if(now-recording.lastFrame>50){compositeFrame();poseLog.push({t:now-recording.start,imageSource:realEcho()?'real-video':'atlas',video:realEcho()?videoImage.metadata():null,display:displaySnapshot(),gain:state.gain});recording.lastFrame=now}$('record').textContent=`■ ${Math.min(10,(now-recording.start)/1000).toFixed(1)} / 10 s`;if(now-recording.start>=10000&&recording.recorder.state==='recording')recording.recorder.stop()}}
async function boot(){
  manifest=await (await fetch('assets/anatomy.json')).json();const buffer=await gunzip(await (await fetch('assets/anatomy.bin.gz')).arrayBuffer()); // gzip: half the download
  const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',buffer))].map(b=>b.toString(16).padStart(2,'0')).join('');if(hash!==manifest.geometrySHA256)throw Error('La geometría no coincide con su manifiesto');
  meshes=manifest.objects.map(m=>{const positions=placeAtlasPositions(m.kind,new Float32Array(buffer,m.positionOffset,m.positionCount)),indices=new Uint32Array(buffer,m.indexOffset,m.indexCount),atlas=m.kind==='bone'?positions.slice():null;if(atlas)fitBone(atlas,positions);const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));geometry.setIndex(new THREE.BufferAttribute(indices,1));geometry.computeVertexNormals();const item={...m,positions,indices,geometry,atlas};byId.set(m.id,item);return item});
  views=[makeView('patient-view',true),makeView('heart-view',false)];bindProbeDrag(views[0]);
  beam=mountBeamMap({view:views[1],byId,colorFor,onSelect:id=>{if(active)select(id,null)}});
  dissect=mountDissection({THREE,view:views[1],byId,engine,scan,heartIds:[1,2,3,4]});
  // anything that changes the heart (lesion, patient, function) makes the cached cut faces stale
  for(const k of ['setVariant','setBody','setFunction']){const f=engine[k];engine[k]=(...a)=>{dissect?.invalidate();scene?.dissect.invalidate();return f(...a)}}
  beam.onFollow=on=>{$('beam-align').classList.toggle('active',on);$('beam-align').setAttribute('aria-pressed',String(on));if(active)views.forEach(v=>updateView(v,active.pose))};
  guide=mountProbeGuide({view:views[0],beam,limits:LIMITS,bones:()=>meshes.filter(m=>m.kind==='bone').map(m=>({name:m.name,positions:m.positions})),hearts:meshes.filter(m=>m.kind==='heart').map(m=>({id:m.id,positions:m.positions,indices:m.indices})),nudge:nudgeProbe,preview:setPreviewPose,blocked:()=>!ready||frozen});
  $('beam-align').onclick=()=>{const p=active?.pose;if(!p)return;beam.setFollow(!beam.follow,p,scanYSign(state.preset,pediatricDisplay))};
  $('beam-map').onchange=()=>{beam.setEnabled($('beam-map').checked);showBeamPath();if(active)views.forEach(v=>updateView(v,active.pose))};
  worker=new Worker('slice-worker.mjs',{type:'module'});worker.onmessage=event=>{if(event.data.type==='ready'){ready=true;$('course-toggle').disabled=false;syncControls();requestSlice()}else accept(event.data)};worker.onerror=e=>{status('Error del motor de corte: '+e.message,true);busy=false};worker.postMessage({type:'init',meshes:meshes.filter(m=>m.kind==='heart').map(m=>({id:m.id,positions:m.positions,indices:m.indices}))});
  requestAnimationFrame(animate);
  window.echoLab={engine,fn:()=>({...fnlab?.state(),tracing:trace2d.on,points:trace2d.points.length,dt:spectralDt(),mm:{...dop.mm},guides:dop.guides,geom:dop.geom&&{...dop.geom},sweep:dop.sweep,beat:dop.beat,frozen,phase}),screenOf:w=>{if(!active||!projection.scale)return null;const q=toPlane(active.pose,w),r=scan.getBoundingClientRect();return [r.left+projection.cx+q[0]*projection.scale,r.top+projection.cy+q[1]*projection.scale*projection.ySign]},beam:()=>beam?.snapshot(),doppler:()=>({mode:dop.mode,optimized:dop.optimized||0,theta:dop.theta,depth:dop.depth,baseline:dop.baseline,scale:dop.scale,vPeak:dop.spec?.vPeak,nyquist:dop.spec?.nyquist,blocked:dop.spec?.blocked,variant:chdVariantKey,state:{...state}}),cwOnLesion:id=>cwOnLesion(id),aimDopplerAt:point=>{const p=poseFromState(state),q=point.map((v,i)=>v-p.origin[i]);aimDoppler(q[0]*p.u[0]+q[1]*p.u[1]+q[2]*p.u[2],q[0]*p.d[0]+q[1]*p.d[1]+q[2]*p.d[2])},landmarks:()=>engine.landmarks,sim:()=>({cached:engine.cached,failed:engine.failed,views:!!simViews,phase,source:echoSource,mode:state.mode}),apply:(n,o)=>applyState(n,o),showPanel:n=>showPanel(n),snapshot:()=>({...teachingSnapshot(),ready,revision,appliedRevision:active?.id,frozen,sweeping,recording:!!recording,state:{...state},active:active?.state,pose:active?.pose,selected,crosshair,intersections:active?.visible.map(c=>byId.get(c.id).sourceName),latencies:[...latencies],frameCount,geometrySHA256:manifest.geometrySHA256,sourceObjectCount:meshes.length,display:displaySnapshot(),reference:references?.snapshot(),videoImage:videoImage?.snapshot()}),cuts:()=>active?.cuts.map(c=>({id:c.id,segments:Array.from(c.segments),closedLoops:c.loops.length})),projection:()=>({...projection}),hud:()=>hud?.text||null,setPhase:p=>{phase=((p%1)+1)%1;dop.beat=phase},phone:{receive:m=>phone.receive(m),get calibrated(){return phone.calibrated}},views:()=>views.map(v=>({width:v.renderer.domElement.width,height:v.renderer.domElement.height,triangles:v.renderer.info.render.triangles}))};
}
function teachingSnapshot(){return {ready,revision,appliedRevision:active?.id,active:active?.state,pediatricDisplay,selectedName:selected?byId.get(selected)?.sourceName:null,intersections:active?.visible.map(c=>byId.get(c.id).sourceName)}}
function displaySnapshot(){return {...display,tgc:[...display.tgc],points:display.points.map(p=>[...p])}}
function logDisplay(){if(recording&&active)poseLog.push({t:performance.now()-recording.start,pose:active.pose,controls:active.state,display:displaySnapshot()})}
function setEchoMode(){if(frozen||state.mode==='echo')return false;state.mode='echo';$('mode-anatomy').classList.remove('active');$('mode-echo').classList.add('active');return true}
function setConsoleValue(key,value){if(!ready)return;if(key==='cgain'){display.cgain=value;setColor({gain:value});logDisplay();return}if(['dgain','gate','wall'].includes(key)){display[key]=value;dop.caliper=null;requestSpectrum();renderScan();logDisplay();return}if(['focus','dr','thi','persistence'].includes(key)){display[key]=value;if(key!=='persistence')requestSim(false);renderScan();logDisplay();return}if(key==='freq'){display.freq=value;requestSim(false);renderScan();logDisplay();return}if(realEcho()&&['depth','sector'].includes(key))return;if(realEcho()&&key==='gain'){state.gain=value;syncControls();renderScan();logDisplay();return}if(['gain','depth','sector'].includes(key)){if(frozen)return;if(key==='gain')setEchoMode();state[key]=value;syncControls();requestSlice()}else{display[key]=value;if(key==='contrast'&&setEchoMode()){syncControls();requestSlice()}else renderScan()}logDisplay()}
function addCaliper(x,y){if(realEcho()||!active||active.id!==revision||!inSector(x,y,active.pose))return;if(display.points.length===2)display.points=[];display.points.push([x,y]);crosshair=toWorld(active.pose,x,y);views.forEach(v=>updateView(v,active.pose));renderScan();logDisplay()}
// caliper distance in physical mm; with a named measurement, its PHN Z-score for this patient's BSA
function caliperText(){const mm=distanceMM(...display.points)*BODY.k,k=display.measureKind,z=k?zScore(k,mm/10,bsaHaycock(patient.weight,patient.height)):null;return `${mm.toFixed(1).replace('.',',')} mm${z!=null?` · ${PHN[k].name} ${formatZ(z)} (${PHN_SOURCE.label})`:''}`}
// bones of the 3D views in this patient's thorax (atlas positions → fitted positions, in place)
function fitBone(atlas,positions){const t=[0,0,0];for(let i=0;i<atlas.length;i+=3){placeThorax([atlas[i],atlas[i+1],atlas[i+2]],t);positions[i]=t[0];positions[i+1]=t[1];positions[i+2]=t[2]}}
// The patient's body by age (thorax-fit.mjs): skin and bones of the 3D views, the simulator's tissue (thorax and thymus) and
// the standard views all change together. The probe stays on the same spot of skin; when it was on a standard view it goes
// to that view again.
function refitThorax(){const b=bodyFor(ageYears(patient));if(b.key===body.key)return;const near=active&&simViews&&!imageOnly?nearestView(active.pose,simViews):null;
 body=b;setBodyFit(b.fit);engine.setBody(b);
 for(const m of meshes)if(m.atlas){fitBone(m.atlas,m.positions);m.geometry.attributes.position.needsUpdate=true;m.geometry.computeVertexNormals();m.geometry.computeBoundingSphere();m.geometry.computeBoundingBox()}guide?.refit();
 views[0]?.torso?.refit?.();
 if(!simViews)return;
 const swap=v=>{for(const k of Object.keys(simViews))delete simViews[k];Object.assign(simViews,v);presetsFromViews?.();if(near?.score>=55)goToView(near.id,false);else if(ready&&!frozen)requestSlice()};
 const pre=viewsPre?.[b.key];if(pre)swap(pre);else engine.getViews().then(v=>{if(body.key===b.key)swap(v)})}
function setPatient(id){const p=PATIENT_BY_ID[id];if(!p)return;patient=p;try{localStorage.setItem(PATIENT_KEY,id)}catch{}
 setBodyScale(bodyScale(p));refitThorax();engine.set({bodyScale:BODY.k,hr:p.hr});setHeartRate(p.hr);heartRate=p.hr;display.freq=p.freq;display.points=[];crosshair=null;updatePatientUI();
 if(ready&&!frozen){stopSweep();state.depth=defaultState(state.preset).depth;syncControls();requestSlice()}else renderScan();
 study?.sync?.();
 dop.key='';requestSpectrum();instrument?.update();fnlab?.patientChanged();status(`Paciente: ${describePatient(p)}`)}
function updatePatientUI(){$('patient').value=patient.id;$('patient-info').textContent=`${patient.age} · SC ${bsaHaycock(patient.weight,patient.height).toFixed(2).replace('.',',')} m² · FC ${patient.hr}${fnText()}`;$('patient').title=describePatient(patient)}
// the function laboratory changed how this patient's heart contracts: say so next to the patient (function-panel.mjs)
function fnText(){const s=fnlab?.state();return !s?.active?'':s.blind&&!s.revealed?' · función: sorpresa':` · función VI ${s.lv}${s.rv!=='normal'?', VD '+s.rv:''}${s.mr?' · IM leve':''}`}
$('patient').replaceChildren(...PATIENTS.map(p=>{const o=document.createElement('option');o.value=p.id;o.textContent=`${p.name} · ${String(p.weight).replace('.',',')} kg`;return o}));$('patient').onchange=()=>setPatient($('patient').value);updatePatientUI();
function drawCalipers(){if(!active||!display.points.length)return;const {cx,cy,scale,ySign}=projection;ctx.save();ctx.strokeStyle='#ffe398';ctx.fillStyle='#ffe398';ctx.lineWidth=1.5;const points=display.points.map(p=>[cx+p[0]*scale,cy+p[1]*scale*ySign]);for(const [x,y] of points){ctx.beginPath();ctx.moveTo(x-5,y-5);ctx.lineTo(x+5,y+5);ctx.moveTo(x-5,y+5);ctx.lineTo(x+5,y-5);ctx.stroke()}if(points.length===2){ctx.beginPath();ctx.moveTo(...points[0]);ctx.lineTo(...points[1]);ctx.stroke();ctx.font='11px Consolas';ctx.textAlign='left';ctx.fillText(`${caliperText()}`,12,34)}ctx.restore()}
function moveCursor(dx,dy){if(realEcho()||!active||active.id!==revision)return;const q=crosshair?toPlane(active.pose,crosshair):[0,active.pose.depth*.55,0];const [x,y]=boundedCursor(q[0]+dx/projection.scale,q[1]+dy/(projection.scale*projection.ySign),active.pose);crosshair=toWorld(active.pose,x,y);views.forEach(v=>updateView(v,active.pose));renderScan()}
function explainConsole(mode){const texts={M:'Modo M registra la posición a lo largo de una línea frente al tiempo. Actívalo con la tecla M de la consola: la tira se calcula con el mismo motor que la imagen.',controls:'Arrastra las perillas hacia arriba o abajo; también aceptan rueda, flechas y un valor numérico. TGC modifica la intensidad por profundidad en el corte sintético y por bandas de imagen en el vídeo. Sobre un clip exportado los ajustes son digitales; no recuperan señal cruda, tejido fuera del encuadre ni información perdida. La orientación del vídeo se conserva. Zoom y contraste son ajustes de presentación. La esfera mueve un cursor sobre el plano 2D y su punto en 3D. Cáliper permite fijar dos puntos del corte: mide distancia geométrica del atlas, no una medida clínica calibrada. Congelar detiene la sonda y pausa el clip si está en Eco; se mantienen disponibles los ajustes de presentación. Restablecer imagen recupera valores docentes, no aplica optimización clínica.'};openInfo(mode==='controls'?'Consola: controles y perillas':`${mode} · concepto`, `<p>${texts[mode]}</p><p>Consola docente: no reproduce el software ni la calibración de un equipo comercial.</p>`)}
// cockpit layout and keyboard: probe nudges go through the same state as the sliders
const LIMITS={x:[-.11,.11],z:[-.155,.2],tilt:[-60,60],rock:[-50,50],depth:[.03,.24],gain:[.3,2.5],freq:[2,12],focus:[.1,.95]};
function nudgeProbe(key,delta){if(!ready||frozen)return;stopSweep();let v=state[key]+delta;if(key==='rotation')v=((v+540)%360)-180;else v=clamp(v,...LIMITS[key]);noteManeuver(key,state[key],v);state[key]=v;syncControls();requestSlice()}
// frozen: step through the cine loop (the frames of one beat), as with the trackball on a machine
function cineStep(d){if(!frozen||!simEcho())return;phase=(((Math.floor(phase*CINE_PHASES)+d)%CINE_PHASES+CINE_PHASES)%CINE_PHASES+.5)/CINE_PHASES;drawSim()}
function consoleValue(key){return ['freq','focus'].includes(key)?display[key]:state[key]}
function setFromKeys(key,value){const [lo,hi]=LIMITS[key];setConsoleValue(key,Number(clamp(value,lo,hi).toFixed(4)));instrument?.update()}
instrument=mountInstrument({defaults:()=>({gain:1,depth:defaultState(state.preset).depth*100,sector:90,freq:patient.freq,focus:.55*state.depth*100,dr:52,zoom:1,contrast:1,cgain:1,dgain:1,gate:3,wall:.06}),snapshot:()=>({ready:ready&&!!active,state,display,frozen,imageOnly,realEcho:realEcho(),sim:simEcho(),color:simEcho()&&engine.params.color.on,dop:dop.mode,recording:!!recording}),colorToggle:()=>colorToggle(),dopplerMode:m=>setDopMode(m),set:setConsoleValue,tgc:(i,v)=>{if(!ready)return;display.tgc[i]=v;requestSim(false);if(setEchoMode()){syncControls();requestSlice()}else renderScan();logDisplay()},mode:mode=>$(`mode-${mode}`).click(),cursor:moveCursor,measure:on=>{if(realEcho())return;display.measuring=on;display.points=[];renderScan()},fixPoint:()=>{if(!active||!display.measuring)return;moveCursor(0,0);if(crosshair){const [x,y]=toPlane(active.pose,crosshair);addCaliper(x,y)}},clear:()=>{display.points=[];crosshair=null;if(active)views.forEach(v=>updateView(v,active.pose));renderScan()},reset:()=>{if(!ready||frozen)return;Object.assign(display,initialDisplay(),{freq:patient.freq});engine.set({color:{...engine.params.color,gain:1}});state.gain=1;state.depth=defaultState(state.preset).depth;state.sector=90;setEchoMode();syncControls();requestSlice();logDisplay()},explain:explainConsole,calc:openCalc,caliperText:()=>display.points.length===2?caliperText():null,measureKinds:Object.entries(PHN).map(([k,v])=>[k,v.name]),measureKind:k=>{display.measureKind=k;renderScan();logDisplay()}});
// phone as probe: orientation → tilt/rock/rotation, touch pad → slide (same state path as keys and sliders)
let phoneSliceAt=0,phoneSliceTimer=0;
function phoneAngles(a){if(!ready||frozen)return;stopSweep();let best=null;
 for(const k of ['tilt','rock','rotation']){const before=state[k],after=Number(a[k].toFixed(1)),d=Math.abs(k==='rotation'?((after-before+540)%360)-180:after-before);if(!best||d>best.d)best={k,before,after,d};state[k]=after}
 if(best&&best.d>.4)noteManeuver(best.k,best.before,best.after);lastInputAt=performance.now();syncControls();
 const now=performance.now();if(now-phoneSliceAt>60){phoneSliceAt=now;requestSlice()}else if(!phoneSliceTimer)phoneSliceTimer=setTimeout(()=>{phoneSliceTimer=0;phoneSliceAt=performance.now();requestSlice()},60)}
const phone=mountPhoneProbe({state:()=>state,ready:()=>ready,preset:key=>preset(key),applyAngles:phoneAngles,slide:(dx,dz)=>{if(dx)nudgeProbe('x',dx);if(dz)nudgeProbe('z',dz)},freeze:()=>$('freeze').click(),status:t=>status(t),
 info:()=>active?`${PRESETS[state.preset].name} · marcador ${Math.round(markerClock(active.pose.u))||12} h · T ${state.tilt.toFixed(0)}° R ${state.rock.toFixed(0)}° ROT ${state.rotation.toFixed(0)}°${frozen?' · CONGELADO':''}`:'Preparando…'});
$('phone-probe').onclick=()=>phone.open();
const cabina=mountCabina({nudge:nudgeProbe,set:setFromKeys,value:consoleValue,click:id=>$(id)?.click(),ready:()=>ready,frozen:()=>frozen,cine:cineStep});
references=mountReferenceClips({snapshot:()=>({...teachingSnapshot(),state,frozen}),preset,usingVideo:realEcho});
videoImage=mountVideoImage({references,snapshot:()=>({real:realEcho(),sim:simEcho(),mode:state.mode}),redraw:renderScan,resume:()=>{if(frozen){resumeAfterFreeze=false;$('freeze').click()}}});
references.video.addEventListener('play',()=>{if(realEcho()&&frozen)references.video.pause()});
tutor=mountTutor({snapshot:teachingSnapshot,prepare:key=>{if(frozen){frozen=false;$('freeze').textContent='Congelar';$('freeze').classList.remove('active');syncControls()}preset(key)}});
// ---------------------------------------------------------------- coach, congenital mode and side panels
function applyState(next,{animate=false,keep=false}={}){
 if(!ready)return;stopSweep();if(frozen){frozen=false;$('freeze').textContent='Congelar';$('freeze').classList.remove('active')}
 if(next.mode&&next.mode!==state.mode){state.mode=next.mode;for(const m of ['anatomy','echo'])$(`mode-${m}`).classList.toggle('active',m===state.mode);$('echo-tools').hidden=state.mode!=='echo'}
 if(state.mode==='echo'&&echoSource!=='sim'){echoSource='sim';$('echo-source').value='sim';$('sim-tools').hidden=false}
 const keys=['x','z','tilt','rock','rotation','depth','sector'];
 if(!animate||(next.preset&&next.preset!==state.preset)){Object.assign(state,next);if(!keep)selected=null;crosshair=null;syncControls();requestSlice();return}
 const from={...state},t0=performance.now(),dur=1100;const wrap=d=>((d+540)%360)-180;
 const step=now=>{const k=Math.min(1,(now-t0)/dur),e=k<.5?2*k*k:1-(-2*k+2)**2/2;for(const key of keys){if(next[key]==null)continue;state[key]=key==='rotation'?from[key]+wrap(next[key]-from[key])*e:from[key]+(next[key]-from[key])*e}syncControls();requestSlice();if(k<1)requestAnimationFrame(step)};requestAnimationFrame(step);
}
// image-only practice: the heart is hidden (3D heart, structure names, contours); only the echo image guides the probe
function setImageOnly(on){on=!!on;if(on===imageOnly)return;imageOnly=on;queueMicrotask(updateViewCard);document.body.classList.toggle('image-only',on);
 if(on){overlayContours=false;$('sim-overlay').checked=false;selected=null;crosshair=null;display.measuring=false;display.points=[];beam?.setFollow(false);
  if(state.mode!=='echo'||(echoSource!=='sim'&&!engine.failed)){state.mode='echo';if(!engine.failed){echoSource='sim';$('echo-source').value='sim'}$('echo-tools').hidden=false;$('sim-tools').hidden=echoSource!=='sim';for(const m of ['anatomy','echo'])$(`mode-${m}`).classList.toggle('active',m==='echo');syncControls();requestSlice()}}
 for(const id of ['mode-anatomy','mode-sketch','echo-source','sim-overlay'])$(id).disabled=on;
 if(views[0])for(const mesh of views[0].anatomical)mesh.visible=!on||byId.get(mesh.userData.id).kind!=='heart';
 for(const v of views)v.lesionMark.visible=!on&&!!lesion;
 if(active){views.forEach(v=>updateView(v,active.pose));renderStructures();renderScan()}instrument?.update()}
function setTgcAll(values){if(!ready)return;display.tgc=[...values];requestSim(false);renderScan();instrument?.update();logDisplay()}
const PRESET_OF_WINDOW={plax:'plax',psax:'psax',apical:'apical',subcostal:'subcostal',ssn:'ssn'};
const LESION_AT={asd2:'asdSecundum',asd1:'asdPrimum',vsdpm:'vsdPerimembranous',vsdm:'vsdMuscular',avsd:'asdPrimum',pda:['ductAortic','ductPulmonary'],coarct:'ductAortic'};
// standard views: go to one (plane map), and the card naming the view the probe is closest to (where the probe goes and
// what the view shows). Both stay hidden while the answer is being tested (heart hidden, or «Leer la imagen» open).
async function goToView(id,animate=true){const t=simViews?.[id];if(!t||!ready||imageOnly)return;const {solveState}=await import('./views.mjs');
 const sol=solveState(t,PRESET_OF_WINDOW[VIEW_INFO[id].window]);applyState({...sol.state,mode:state.mode,depth:physical(t.depth)},{animate});status(`${VIEW_INFO[id].name} · ${VIEW_CARD[id]?.probe||''}`)}
// a plane that is not a teaching view (right parasternal: covered in the posture of the model): from whichever window reaches it best
async function goToPose(t,label=''){if(!t||!ready||imageOnly)return;const {solveState}=await import('./views.mjs');let best=null;for(const pr of Object.values(PRESET_OF_WINDOW)){const sol=solveState(t,pr);if(!best||sol.cost<best.cost)best={...sol,preset:pr}}
 applyState({...best.state,preset:best.preset,mode:state.mode,depth:physical(t.depth)},{animate:true});if(label)status(label)}
// ---- modo Explorar / Practicar / Resolver (explore.mjs, resolver-panel.mjs): the same state, three ways of working with it
// strip over the image while a structure is being searched for («Guiarme», «Dejarme intentarlo»)
function guideStrip(text,{done=false,onGiveUp=null,onClose=null}={}){let el=$('guide-strip');
 if(!text){if(el)el.hidden=true;return}
 if(!el){el=document.createElement('div');el.id='guide-strip';el.className='guide-strip';el.setAttribute('role','status');el.innerHTML='<span></span><button class="gs-give">Muéstrame la guía</button><button class="gs-close" aria-label="Terminar la búsqueda">×</button>';$('scan-view').append(el)}
 el.hidden=false;el.classList.toggle('done',done);el.querySelector('span').textContent=text;const g=el.querySelector('.gs-give');g.hidden=!onGiveUp;g.onclick=onGiveUp;el.querySelector('.gs-close').onclick=onClose}
function faceOnFraming(){const p=active?.pose;if(!p)return null;const y=scanYSign(state.preset,pediatricDisplay),c=[0,1,2].map(i=>p.origin[i]+p.d[i]*p.depth*.5),n=[p.u[1]*p.d[2]-p.u[2]*p.d[1],p.u[2]*p.d[0]-p.u[0]*p.d[2],p.u[0]*p.d[1]-p.u[1]*p.d[0]],dist=p.depth*2.3;
 return {pos:c.map((v,i)=>v-y*n[i]*dist),target:c,up:p.d.map(v=>-y*v)}}
// what lies at a point of the plane on screen: the contour of an atlas structure within 3 mm, and the tissue of the cut face
function planeInfo(x,y){const inside=inSector(x,y,active.pose),cut=(scene?.on?scene.dissect:dissect);
 let best=.003,mesh=null;if(inside)for(const c of active.visible){const a=c.segments;for(let i=0;i<a.length;i+=4){const ax=a[i],ay=a[i+1],dx=a[i+2]-ax,dy=a[i+3]-ay,t=clamp(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1),0,1),d=Math.hypot(x-ax-t*dx,y-ay-t*dy);if(d<best){best=d;mesh=c.id}}}
 return {x,y,inside,mesh,meshName:mesh!=null?byId.get(mesh)?.name:null,label:inside?cut.labelAt(x,y):null,depthCm:Math.hypot(x,y)*BODY.k*100}}
function mountExploreMode(){
 const v=views[1];
 // the integrated scene lives on the patient view: a second dissection and beam map there, asleep until it is opened
 const sceneBeam=mountBeamMap({view:views[0],byId,colorFor,onSelect:id=>{if(active)select(id,null)},styled:false,width:2.1});sceneBeam.setEnabled(false);if(mainValves)sceneBeam.setValves(mainValves);
 scene=mountScene({THREE,view:views[0],dissect:mountDissection({THREE,view:views[0],byId,engine,scan,heartIds:[1,2,3,4]}),beam:sceneBeam,link:$('scene-link'),
  state:()=>({...state}),pose:()=>active?.pose||null,limits:LIMITS,skinAt:(x,y)=>views[0].skinAt(x,y),setProbe:q=>{if(!ready||frozen)return;stopSweep();for(const [k,v] of Object.entries(q)){noteManeuver(k,state[k],v);state[k]=v}syncControls();requestSlice()},nudge:nudgeProbe,
  setDragging:on=>{dragging=!!on},refine:()=>requestSlice(),location:()=>guide?.location,hourWords:markerWords,
  nearest:()=>{const n=active&&simViews?nearestView(active.pose,simViews):null;return n?{name:VIEW_INFO[n.id].name,score:n.score,shows:VIEW_CARD[n.id]?.shows}:null},
  faceOn:()=>faceOnFraming(),projection:()=>projection,scan,bones:()=>views[0].anatomical.filter(m=>byId.get(m.userData.id).kind==='bone'),
  info:(x,y)=>{if(!active)return null;const i=planeInfo(x,y),e=i.mesh!=null?entryOfMesh(i.mesh):null;return {...i,name:e?.name||i.meshName,tissue:tissueName(i.label)}},
  onPick:i=>{const id=i?.mesh??SECTION_MESH[i?.label]??meshOfTissue(i?.label);if(id!=null)select(id,toWorld(active.pose,i.x,i.y))}});
 if(active)scene.dissect.setPose(active.pose,scanYSign(state.preset,pediatricDisplay));
 explore=mountExplore({host:$('explore'),heartSection:document.querySelector('.view.anatomy'),scanSection:document.querySelector('.view.scan'),patientSection:document.querySelector('.view.patient'),
  views:()=>simViews,state:()=>({...state}),pose:()=>active?.pose||null,hasLink:()=>!!location.hash&&location.hash.length>2,
  go:(id,animate=true)=>goToView(id,animate),applyState:st=>applyState({...st,mode:state.mode,depth:state.depth,sector:state.sector},{keep:true}),
  setDragging:on=>{dragging=!!on},isDragging:()=>dragging,refine:()=>{if(ready)requestSim(false)},
  beam,dissect,mode:()=>state.mode==='anatomy'&&display.sketch?'sketch':state.mode,
  scanMode:m=>{if(m==='sketch')$('mode-sketch').onclick();else if(m==='anatomy'){display.sketch=false;$('mode-anatomy').onclick()}else{$('mode-echo').onclick();$('mode-sketch').classList.remove('active')}},
  contours:on=>{overlayContours=!!on&&!imageOnly;$('sim-overlay').checked=overlayContours},
  align:on=>{const p=active?.pose;if(p)beam.setFollow(!!on,p,scanYSign(state.preset,pediatricDisplay));else if(!on)beam.setFollow(false)},followOn:()=>beam.follow,
  camera:()=>({pos:v.camera.position.toArray(),target:v.orbit.target.toArray(),up:v.camera.up.toArray()}),
  setCamera:c=>{if(!c)return;v.camera.position.set(...c.pos);v.orbit.target.set(...c.target);v.camera.up.set(...c.up);v.camera.lookAt(v.orbit.target)},
  anatomicalFraming:()=>({pos:[.18,-.33,.11],target:[-.012,0,.012],up:[0,0,1]}),faceOnFraming,
  frameShift:sep=>{const p=active?.pose;if(!p)return;const k=dissect.radius*.95/p.depth*sep;beam.setFrame(p.u.map(x=>x*k),1+.85*sep)},
  // what lies under a point of the image (magnifier): the contour of an atlas structure within 3 mm, and the tissue of the
  // shown cut face (dissection labelAt), in the plane of the frame on screen
  imageAt:(clientX,clientY)=>{if(!active||!projection)return null;const r=scan.getBoundingClientRect();return planeInfo(...screenToPlane(projection,clientX-r.left,clientY-r.top))},
  scanCanvas:()=>scan,
  ageStill,ageViewDepth,ageClose,patient:()=>patient,
  scene,sceneRefresh:()=>{if(active){scene.beam.update(active,selected);scene.update()}},labelsInSector:()=>(scene.on?scene.dissect:dissect).labelsInSector(),
  still:(pose,phase,w,h)=>stillOf(pose,scanYSign(state.preset,pediatricDisplay),w,h,phase),
  selectMesh,positions:ids=>ids.map(id=>byId.get(id)?.positions).filter(Boolean),k:()=>BODY.k,contents:()=>beam?.contents(),
  setTarget:p=>setTargetPose(p),imageOnly:on=>setImageOnly(on),
  closePanels:()=>{if(openPanel)showPanel(openPanel)},openSolve:()=>{if(openPanel!=='resolver')showPanel('resolver')},closeSolve:()=>{if(openPanel==='resolver')showPanel('resolver')},
  refresh:()=>{if(active){views.forEach(w=>updateView(w,active.pose));renderScan()}},
  speed:()=>beatSpeed,setSpeed:x=>{const sel=$('beat-speed');if(sel.value==='off'&&x>0)engine.set({beating:true});sel.value=String(x);sel.dispatchEvent(new Event('change'))},
  phase:()=>phase,setPhase:p=>{phase=((p%1)+1)%1;dop.beat=phase},stepPhase:d=>{const N=CINE_PHASES;phase=(((Math.floor(phase*N)+d)%N+N)%N+.5)/N;dop.beat=phase},contraction:p=>ventricularContraction(p),
  guideStrip:()=>{},guideText:guideStrip});
 resolver=mountResolver({host:$('resolver'),engine,views:()=>simViews,state:()=>({...state}),pose:()=>active?.pose||null,ySign:w=>scanYSign(w||state.preset,pediatricDisplay),
  still:(t,ySign,w,h)=>stillOf(t,ySign,w,h),
  showPanel:k=>showPanel(k),setTarget:p=>setTargetPose(p),imageOnly:on=>setImageOnly(on),reveal:()=>{setImageOnly(false)},go:id=>goToView(id),bodyScale:()=>BODY.k,status,
  apply:(st,o)=>applyState(st,o),positions:ids=>ids.map(id=>byId.get(id)?.positions).filter(Boolean),contents:()=>beam?.contents()});
 explore.ready();
 if(window.echoLab){echoLab.scene=scene;echoLab.explore=explore;echoLab.resolver=resolver}
}
function updateViewCard(){const el=$('view-card'),hide=imageOnly||openPanel==='drills'||(openPanel==='lessons'&&!!lessonPanel?.run); // during a lesson the panel names the view
 planeMap?.setEnabled(!hide&&$('plane-map').checked);
 const near=!hide&&active&&simViews?nearestView(active.pose,simViews):null;planeMap?.setCurrent(near?.score>=55?near.id:null);
 if(!near){el.hidden=true;return}const info=VIEW_INFO[near.id],card=VIEW_CARD[near.id];el.hidden=false;
 const esc=t=>String(t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 el.style.setProperty('--c',WINDOW_COLORS[info.window]||'#9fb3c1');
 el.innerHTML=`<div class="view-card-head"><span class="view-card-dot"></span><strong>${near.score>=70?'':'Cerca de: '}${esc(info.name)}</strong><span class="view-card-score" title="Coincidencia del plano actual con la vista de referencia">${near.score} %</span></div><dl><dt>Sonda</dt><dd>${esc(card.probe)}</dd><dt>Muestra</dt><dd>${card.shows.map(esc).join(' · ')}</dd></dl>`}
function lesionPosition(id){const lm=engine.landmarks,k=LESION_AT[id];if(lm&&id==='lvh')return lm.aorticValve.map((v,i)=>v+(lm.mitralValve[i]-v)*.35); // subaortic outflow, where the septal bulge narrows it
 if(lm&&id==='ebstein'){const tv=lm.tricuspidValve,ax=lm.rvApex.map((v,i)=>v-tv[i]),l=Math.hypot(...ax);return tv.map((v,i)=>v+ax[i]/l*.019)} // displaced tricuspid coaptation
 if(!lm||!k)return null;if(Array.isArray(k))return k.map(n=>lm[n]).reduce((a,b)=>a.map((v,i)=>(v+b[i])/2));return lm[k]}
// ---------------------------------------------------------------- direct links (links.mjs): #/fisica/…, #/estudio/…, #/vista/…, #/leccion/…
function setLink(link){const base=location.pathname+location.search,url=base+(link?formatLink({...link,params:{...link.params,paciente:patient.id}}):''); // the patient size always travels with the link
 if(url!==base+location.hash)history.replaceState(null,'',url)}
async function copyLink(){const url=location.href;try{await navigator.clipboard.writeText(url);status('Enlace copiado: '+url)}catch{prompt('Copia este enlace:',url)}}
async function applyLink(link){if(!link||!physics||!study||!exam||!lessonPanel)return;const q=link.params||{};
 if(PATIENT_BY_ID[q.paciente]&&q.paciente!==patient.id)setPatient(q.paciente);
 if(link.route==='fisica'){physics.setParams(q);if(openPanel!=='physics')showPanel('physics');physics.select(physics.chapters.some(c=>c.id===link.id)?link.id:physics.chapters[0].id)}
 else if(link.route==='estudio'&&link.id==='examen'){if(openPanel!=='chd')showPanel('chd');chd.setMode('exam');await exam.start(numParam(q.semilla,1,999999)??undefined)}
 else if(link.route==='estudio'&&LESIONS[link.id]){const hrs=numParam(q.horas,0,2000);if(hrs!=null&&patient.id!=='neonate')setPatient('neonate'); // the hours of life belong to the newborn
  if(openPanel!=='chd')showPanel('chd');chd.setMode('study');study.show(true);await study.set({lesion:link.id,size:numParam(q.tam,0,1)??.6,pvr:PVR[q.rvp]?q.rvp:'normal',hours:hrs,closing:q.cierre==='1'});if(q.cab==='1'){study.show(false);study.showBedside(true)}}
 else if(link.route==='vista'&&VIEW_INFO[link.id]){for(let i=0;i<150&&!ready;i++)await new Promise(r=>setTimeout(r,100));if(openPanel)showPanel(openPanel);if(imageOnly)setImageOnly(false);setEchoMode();await goToView(link.id);setLink(link)} // the live simulator: close the panel that drives the probe
 else if(link.route==='leccion'){if(openPanel!=='lessons')showPanel('lessons');lessonPanel.open(link.id,{mode:['demostracion','practica','examen'].includes(q.modo)?q.modo:undefined,seed:numParam(q.semilla,1,1e9)??undefined})}
}
addEventListener('hashchange',()=>applyLink(parseLink(location.hash)));
// ---------------------------------------------------------------- theme: dark (default) or light chrome; the images stay on black
{const THEME_KEY='cardiolab.theme.v1',b=$('theme-toggle'),sync=()=>{const light=document.documentElement.dataset.theme==='light';b.textContent=light?'Tema: claro':'Tema: oscuro';b.setAttribute('aria-pressed',String(light))};
 b.onclick=()=>{const light=document.documentElement.dataset.theme!=='light';if(light)document.documentElement.dataset.theme='light';else delete document.documentElement.dataset.theme;try{localStorage.setItem(THEME_KEY,light?'light':'dark')}catch{}sync()};sync()}
const panels={lessons:$('lessons'),coach:$('coach'),drills:$('drills'),chd:$('chd'),physics:$('physics'),protocol:$('protocol'),funcion:$('funcion'),resolver:$('resolver')};let drills=null,physics=null,protocol=null;let openPanel=null;
function showPanel(name){
 if(name!=='course'&&!$('tutor').hidden)$('course-toggle').click();
 for(const [k,el] of Object.entries(panels)){const on=k===name&&openPanel!==name;el.hidden=!on;$('tab-'+k).classList.toggle('active',on);$('tab-'+k).setAttribute('aria-expanded',String(on))}
 const leaving=openPanel;openPanel=name==='course'||openPanel===name?null:name;
 if(leaving==='coach'&&openPanel!=='coach')coach?.stop();if(leaving==='drills'&&openPanel!=='drills')drills?.stop();if(leaving==='chd'&&openPanel!=='chd')chd?.leave();if(openPanel==='chd')chd?.enter();if(leaving==='lessons'&&openPanel!=='lessons')lessonPanel?.leave();if(leaving==='physics'&&openPanel!=='physics')physics?.leave();if(openPanel==='physics')physics?.enter();if(openPanel==='protocol')protocol?.enter();if(leaving==='funcion'&&openPanel!=='funcion')fnlab?.leave();if(leaving==='resolver'&&openPanel!=='resolver')resolver?.leave();if(openPanel==='funcion')fnlab?.enter();else if(openPanel)fnlab?.suspend();
 if(!openPanel)setLink(null);
 $('practice-shell').classList.toggle('with-tutor',!!openPanel||!$('tutor').hidden);$('practice-shell').classList.toggle('with-drills',openPanel==='drills');updateViewCard();
}
for(const k of Object.keys(panels))$('tab-'+k).onclick=()=>{if(!coach||!chd||!drills||!lessonPanel){status('Preparando el simulador…');return}showPanel(k)};
$('course-toggle').addEventListener('click',()=>{if(openPanel){for(const el of Object.values(panels))el.hidden=true;for(const k of Object.keys(panels))$('tab-'+k).classList.remove('active');if(openPanel==='coach')coach?.stop();if(openPanel==='drills')drills?.stop();if(openPanel==='chd')chd?.leave();if(openPanel==='lessons')lessonPanel?.leave();if(openPanel==='physics')physics?.leave();$('practice-shell').classList.remove('with-drills');openPanel=null}},true);
$('sim-overlay').onchange=()=>{overlayContours=$('sim-overlay').checked};
// the patient breathes (breath.mjs) or holds the breath; remembered between visits
const BREATH_KEY='cardiolab.breath.v1';function setBreathing(on,quiet=false){engine.set({breathing:!!on});$('breath').classList.toggle('active',!!on);$('breath').setAttribute('aria-pressed',String(!!on));try{localStorage.setItem(BREATH_KEY,on?'1':'0')}catch{}if(!quiet){requestSim(false);status(on?`El paciente respira (${Math.round(heartRate/BREATH_BEATS)} por minuto): el corazón se desplaza bajo la sonda. Doppler y modo M se calculan en apnea.`:'Apnea: el corazón no se desplaza con la respiración.')}}
$('breath').onclick=()=>setBreathing(!engine.params.breathing);setBreathing((()=>{try{return localStorage.getItem(BREATH_KEY)==='1'}catch{return false}})(),true);
$('beat-speed').onchange=()=>{const v=$('beat-speed').value;if(v==='off'){engine.set({beating:false});beatSpeed=0}else{engine.set({beating:true});beatSpeed=Number(v)}requestSim(false)};
$('sources-top').onclick=()=>$('sources').click();
$('echo-tools').hidden=state.mode!=='echo';
// ---------------------------------------------------------------- lesson tutor API (lesson-panel.mjs, lesson-export.mjs)
function ensureEcho(){if(state.mode!=='echo'||echoSource!=='sim'){state.mode='echo';echoSource='sim';$('echo-source').value='sim';for(const m of ['anatomy','echo'])$(`mode-${m}`).classList.toggle('active',m==='echo');$('echo-tools').hidden=false;$('sim-tools').hidden=false;syncControls()}}
// what is on screen, for the structured study: plane, colour box, spectral Doppler cursor and its reading, calipers
function captureForExam(){const p=poseFromState(state),col=engine.params.color,sp=dop.spec;
 return {ready:ready&&simEcho(),pose:{origin:[...p.origin],u:[...p.u],d:[...p.d],n:[...p.n],depth:p.depth,sector:p.sector},color:{on:!!col.on,roi:col.on&&col.roi?{...col.roi}:null},
  dop:dop.mode?{mode:dop.mode,theta:dop.theta,gateDepth:dop.depth*p.depth,scale:dop.mode==='cw'?(dop.scale||4):dop.scale,baseline:dop.baseline,freq:display.freq,bodyScale:BODY.k,reading:dop.caliper,spec:sp?{vPeak:sp.vPeak,top:sp.top,bottom:sp.bottom,nyquist:sp.nyquist,angle:sp.angle,mode:sp.mode}:null}:null,
  caliper:display.points.length===2?{points:display.points.map(q=>[...q]),mm:distanceMM(...display.points)*BODY.k}:null}}
function aimDopplerAtPoint(point){const p=poseFromState(state),q=point.map((v,i)=>v-p.origin[i]);aimDoppler(q[0]*p.u[0]+q[1]*p.u[1]+q[2]*p.u[2],q[0]*p.d[0]+q[1]*p.d[1]+q[2]*p.d[2])}
// resolves once the plane of the current state is sliced and drawn (or after a timeout)
// and the 3D cameras have stopped moving (orbit damping, beam follow), so that the same state draws the same pixels
function waitApplied(timeout=10000){return new Promise(res=>{const t0=performance.now(),camKey=()=>views.map(v=>[...v.camera.position.toArray(),...v.camera.quaternion.toArray()].map(x=>x.toFixed(6)).join()).join('|');
 let last=null,still=0;const settle=()=>{const k=camKey();still=k===last?still+1:0;last=k;if(still>=3||performance.now()-t0>timeout)requestAnimationFrame(()=>res(active?.id===revision));else requestAnimationFrame(settle)};
 const f=()=>{if((active&&active.id===revision&&!busy)||performance.now()-t0>timeout)requestAnimationFrame(settle);else setTimeout(f,25)};f()})}
// Comparación entre edades (age-compare.mjs): a second engine with one worker, created when a comparison is asked for and
// closed with it, so the live image never changes patient. Each patient keeps its own body (thorax fit, thymus, scale),
// heart rate and transducer frequency; gain, TGC, dynamic range and focus are the console's. Both stills are drawn at the
// pixels per physical metre given, so sizes compare; the phase is the same moment of each patient's own cycle.
let ageEngine=null;
function ageViewDepth(p,viewId){const b=bodyFor(ageYears(p));return (viewsPre?.[b.key]||simViews)?.[viewId]?.depth??null}
async function ageStill(p,viewId,which,w,h,pxPerMetre){
 const b=bodyFor(ageYears(p)),k=bodyScale(p);if(!ageEngine)ageEngine=createSimEngine({workers:1});
 await ageEngine.ready;await ageEngine.setBody(b);const pr=engine.params;
 ageEngine.set({bodyScale:k,hr:p.hr,freq:p.freq,gain:state.gain,tgc:[...display.tgc],dynamicRange:display.dr,focus:display.focus,harmonic:display.thi,beating:true,breathing:false,color:{...pr.color,on:false}});
 const t=(viewsPre?.[b.key]||await ageEngine.getViews())?.[viewId];if(!t)return null;
 setHeartRate(p.hr);let ed=0,es=0,lo=Infinity,hi=-Infinity;for(let i=0;i<80;i++){const c=ventricularContraction(i/80);if(c<lo){lo=c;ed=i/80}if(c>hi){hi=c;es=i/80}}setHeartRate(heartRate);
 const phase=which==='es'?es:ed,frame=await ageEngine.renderOnce(t,{phase,lines:168}),ySign=scanYSign(PRESET_OF_WINDOW[VIEW_INFO[viewId].window],pediatricDisplay);
 const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');g.fillStyle='#05080b';g.fillRect(0,0,w,h);const img=g.createImageData(w,h);
 scanConvert(frame,img,{cx:w/2,cy:ySign===1?18:h-18,scale:pxPerMetre*k,ySign},1);g.putImageData(img,0,0);return {canvas:c,phase,depthCm:t.depth*k*100}}
function ageClose(){ageEngine?.dispose();ageEngine=null}
// still of the simulated echo of a plane (Resolver target, comparison normal / lesion): same engine settings as the live image
async function stillOf(t,ySign,w,h,phase=.05){syncEngine();const frame=await engine.renderOnce(t,{phase,lines:168});const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');g.fillStyle='#05080b';g.fillRect(0,0,w,h);const img=g.createImageData(w,h);scanConvert(frame,img,simProjection(w,h,t,ySign),1);g.putImageData(img,0,0);return c}
// deterministic still of the simulated echo for a state and cardiac phase (export): no wall clock involved
async function renderEchoStill(st,ph,w,h){const p=poseFromState(st),ySign=scanYSign(st.preset,pediatricDisplay);syncEngine();const frame=await engine.renderOnce(p,{phase:ph,lines:168});
 const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');g.fillStyle='#05080b';g.fillRect(0,0,w,h);const img=g.createImageData(w,h);scanConvert(frame,img,simProjection(w,h,p,ySign),1);g.putImageData(img,0,0);return c}
function recordComposite(seconds){return new Promise((resolve,reject)=>{if(!window.MediaRecorder||!composite.captureStream){reject(Error('Este navegador no permite grabar vídeo.'));return}
 compositeFrame();const stream=composite.captureStream(20),chunks=[];let rec;try{rec=createVideoRecorder(stream)}catch(e){stream.getTracks().forEach(t=>t.stop());reject(e);return}
 const timer=setInterval(compositeFrame,50);rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};rec.onstop=()=>{clearInterval(timer);stream.getTracks().forEach(t=>t.stop());resolve(new Blob(chunks,{type:rec.mimeType}))};rec.onerror=e=>{clearInterval(timer);reject(e.error||Error('grabación'))};rec.start();setTimeout(()=>rec.state==='recording'&&rec.stop(),seconds*1000)})}
function tutorApi(){return {
 views:simViews,engine,landmarks:()=>engine.landmarks,state:()=>({...state}),pose:()=>active?.pose||poseFromState(state),structures:()=>active?.visible.map(c=>byId.get(c.id).sourceName)||[],
 apply:(s,o)=>{ensureEcho();applyState({...s,mode:'echo'},o)},status:t=>status(t),ready:()=>ready&&!!active,
 setVariant:async spec=>{const id=spec?.id||'normal';const key=id+JSON.stringify(spec?.params||{});if(key===chdVariantKey)return;await engine.setVariant({id,params:spec?.params});chdVariantKey=key;setLesionMarker(null);requestSim(false);requestSpectrum()},
 color:c=>{if(!c?.on){if(engine.params.color.on)setColor({on:false});return}ensureEcho();setColor({on:true,...(c.nyquist?{nyquist:c.nyquist}:{})});if(c.at&&engine.landmarks?.[c.at])focusColorOn(engine.landmarks[c.at])},
 doppler:d=>{if(!d?.mode){if(dop.mode)setDopMode(dop.mode);return}if(dop.mode!==d.mode)setDopMode(d.mode);if(d.at&&engine.landmarks?.[d.at])aimDopplerAtPoint(engine.landmarks[d.at])},
 measures:()=>({colorOn:simEcho()&&!!engine.params.color.on,dopplerMode:dop.mode||null,dopplerAngle:dop.mode==='pw'&&dop.spec?.angle!=null?Math.round(dop.spec.angle):null,vPeak:dop.spec?.vPeak??null,window:state.preset}),
 setTarget:p=>setTargetPose(p),imageOnly:on=>setImageOnly(on),lockPhase:p=>{phaseLock=p==null?null:((p%1)+1)%1;if(phaseLock!=null){phase=phaseLock;dop.beat=phaseLock}},
 refreshCard:()=>queueMicrotask(updateViewCard),settled:()=>!!active&&active.id===revision&&!busy&&(!simEcho()||engine.cached>0),blockWindows:list=>{blockedWindows=list?.length?[...list]:null;renderScan()},
 captureFrame:()=>new Promise(r=>{compositeFrame();composite.toBlob(r,'image/png')}),recordClip:s=>recordComposite(s),download:(blob,name)=>download(blob,name),
 waitApplied,renderEcho:renderEchoStill,resetCameras:()=>{beam?.setFollow(false);views.forEach(resetCamera)},
 // the 3D views drawn at a fixed size and pixel ratio (export): the pixels do not depend on the page layout
 renderViews:(w,h)=>views.map(v=>{const r=v.renderer,size=r.getSize(new THREE.Vector2()),pr=r.getPixelRatio(),aspect=v.camera.aspect;
  r.setPixelRatio(1);r.setSize(w,h,false);v.camera.aspect=w/h;v.camera.updateProjectionMatrix();r.render(v.scene,v.camera);
  const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(r.domElement,0,0);
  r.setPixelRatio(pr);r.setSize(size.x,size.y,false);v.camera.aspect=aspect;v.camera.updateProjectionMatrix();r.render(v.scene,v.camera);return c}),canvases:()=>({probe:views[0].renderer.domElement,plane:views[1].renderer.domElement,scan}),pediatric:()=>pediatricDisplay,
 metadata:()=>exportMetadata()}}
engine.ready.then(async()=>{
 {const pre=await viewsPromise;viewsPre=pre&&pre.version===VIEWS_VERSION&&(!manifest||pre.geometrySHA256===manifest.geometrySHA256)?pre.fits:null;simViews={...(viewsPre?.[body.key]||await engine.getViews())}} // its own container: every module keeps this object, refitThorax swaps its contents
 try{const byName={};for(const m of meshes)if(m.kind==='heart')byName[m.sourceName]={sourceName:m.sourceName,positions:m.positions,indices:m.indices};mainValves=buildValves(byName,engine.landmarks);beam?.setValves(mainValves);scene?.beam.setValves(mainValves);if(active){beam.update(active,selected);views.forEach(v=>updateView(v,active.pose))}}catch(e){console.warn('valvas del mapa del haz',e)}
 // window presets start exactly on the reference views computed from the anatomy
 const BASE={plax:'plax',psax:'psaxPM',apical:'a4c',subcostal:'sc4c',ssn:'ssn'};
 presetsFromViews=()=>{for(const [k,v] of Object.entries(BASE)){const t=simViews[v];if(t){const [x,z]=skinParams(t.origin);Object.assign(PRESETS[k],{x,z,target:t.origin.map((o,i)=>o+t.d[i]*.08),up:[...t.u],depth:t.depth})}}};presetsFromViews();
 // the probe starts on the reference view of its window. Not through preset(): that needs the cutting worker to be ready,
 // and when the simulator finished loading first the probe stayed on the atlas' rough starting point (a worse first image)
 if(!frozen&&state.tilt===0&&state.rock===0&&state.rotation===0){Object.assign(state,defaultState(state.preset),{mode:state.mode,gain:state.gain});if(ready){syncControls();requestSlice()}}
 const common={views:simViews,engine,state:()=>({...state}),apply:applyState,status:text=>status(text)};
 const ySign=w=>scanYSign(PRESET_OF_WINDOW[w]||'plax',pediatricDisplay);
 coach=mountCoach({...common,host:$('coach'),setTarget:setTargetPose,ySign,imageOnly:setImageOnly});
 drills=mountDrills({...common,host:$('drills'),ySign,setTgc:setTgcAll,visible:()=>openPanel==='drills'});
 protocol=mountProtocol({host:$('protocol'),views:()=>simViews,meshes:meshes.filter(m=>m.kind==='heart').map(m=>({name:m.name,positions:m.positions,indices:m.indices})),go:id=>goToView(id),goPose:goToPose,state:()=>({...state}),contents:()=>beam?.contents(),status:text=>status(text)});
 // function laboratory: the patient's ventricular function, tracings, M-mode and time callipers, and the model's own values
 fnlab=mountFunctionLab({host:$('funcion'),frames:CINE_PHASES,status:text=>status(text),sbp:()=>systolicPressure(ageYears(patient)),patientKey:()=>`${patient.id}|${heartRate}`,
  go:id=>{if(frozen)$('freeze').click();if(dop.mode&&VIEW_INFO[id])dop.key='';goToView(id)},
  startTrace,cancelTrace,undoTrace:undoTracePoint,finishTrace,tracePoints:()=>trace2d.points.length,cine:d=>{if(!frozen)$('freeze').click();cineStep(d)},
  mKind:kind=>{if(frozen)$('freeze').click();if(dop.mode!=='m')setDopMode('m');$('m-kind').value=kind;$('m-kind').onchange()},
  cwMitral:async()=>{if(frozen)$('freeze').click();await goToView('a4c',false);const pt=engine.landmarks.mitralValve,p=poseFromState(state),q=pt.map((v,i)=>v-p.origin[i]),x=q[0]*p.u[0]+q[1]*p.u[1]+q[2]*p.u[2],y=q[0]*p.d[0]+q[1]*p.d[1]+q[2]*p.d[2];
   if(dop.mode!=='cw')setDopMode('cw');dop.autoBase=true;dop.optimize=true;dop.scale=6;$('dop-scale').value='6';if($('dop-sweep').value!=='150'){$('dop-sweep').value='150';$('dop-sweep').onchange?.()}aimDoppler(x,y);status('CW sobre la válvula mitral desde el ápex: la insuficiencia se aleja de la sonda. Barrido al máximo para medir el borde de subida.')},
  measures:()=>({mm:{...dop.mm},dt:spectralDt()}),clearMeasures:()=>{dop.mm={};dop.mcal=[];dop.tcal=[];cancelTrace()},guides:g=>{dop.guides=g;renderScan()},
  setFunction:async spec=>{await engine.setFunction(spec);dop.key='';updatePatientUI();requestSim(false);requestSpectrum()},
  truth:()=>engine.functionTruth({rvPlane:simViews?.a4cRV?{origin:simViews.a4cRV.origin,n:simViews.a4cRV.n}:null,fsPose:simViews?.psaxPM?{origin:simViews.psaxPM.origin,u:simViews.psaxPM.u,d:simViews.psaxPM.d,n:simViews.psaxPM.n,depth:simViews.psaxPM.depth,sector:simViews.psaxPM.sector||80}:null}),
  advect:(points,from,to)=>engine.advect(points,from,to)});
 chd=mountCHD({...common,host:$('chd'),still:(w,h)=>active?stillOf(active.pose,scanYSign(state.preset,pediatricDisplay),w,h):null,study:()=>study,exam:()=>exam,onVariant:(spec,reveal)=>{chdVariantKey=spec.id+JSON.stringify(spec.params||{});setLesionMarker(reveal?lesionPosition(spec.id):null);requestSim(false);requestSpectrum()},colorOnLesion:id=>focusColorOn(lesionPosition(id)),cwOnLesion:id=>cwOnLesion(id)});
 planeMap=mountPlaneMap({view:views[1],targets:simViews,info:VIEW_INFO,onGo:goToView,core:['plax','psaxAV','psaxMV','psaxPM','a4c','a5c','a2c','a3c','sc4c','scSAX','ssn']});
 study=mountStudy({onRoute:setLink,copyLink,bedsideFigure:$('bedside-figure'),host:chd.host,figure:$('study-figure'),engine,views:simViews,landmarks:()=>engine.landmarks,patient:()=>patient,ySign:w=>scanYSign(w,pediatricDisplay),freq:()=>display.freq,bodyScale:()=>BODY.k,
  onVariant:spec=>{chdVariantKey=spec.id+JSON.stringify(spec.params||{});setLesionMarker(null);requestSim(false);requestSpectrum()},status:t=>status(t),goLive:p=>{setEchoMode();goToView(p.view||'psaxAV')}});
 if(window.echoLab)echoLab.study=study;
 exam=mountExam({host:chd.examHost,engine,views:simViews,landmarks:()=>engine.landmarks,patient:()=>patient,setPatient,status:t=>status(t),onRoute:setLink,copyLink,capture:captureForExam,
  onVariant:(spec,reveal)=>{chdVariantKey=spec.id+JSON.stringify(spec.params||{});setLesionMarker(reveal?lesionPosition(spec.id):null);requestSim(false);requestSpectrum()},
  openTruth:async(cs,{bedside})=>{chd.setMode('study');study.show(!bedside);await study.set({lesion:cs.lesion==='normal'?'asd2':cs.lesion,size:cs.size,pvr:cs.pvr||'normal',hours:cs.hours,closing:cs.closing});if(bedside){study.show(false);study.showBedside(true)}}});
 if(window.echoLab)echoLab.exam=exam;
 physics=mountPhysics({onRoute:setLink,copyLink,host:$('physics'),figure:$('physics-figure'),engine,views:simViews,landmarks:()=>engine.landmarks,patient:()=>patient,ySign:w=>scanYSign(w,pediatricDisplay),freq:()=>display.freq,bodyScale:()=>BODY.k,status:t=>status(t),
  normal:async()=>{if(chdVariantKey&&!chdVariantKey.startsWith('normal')){await engine.setVariant({id:'normal'});chdVariantKey='normal{}';setLesionMarker(null);requestSim(false);requestSpectrum()}}});
 if(window.echoLab)echoLab.physics=physics;
 {const api=tutorApi();lessonPanel=mountLessons({host:$('lessons'),...api,onRoute:setLink,visible:()=>openPanel==='lessons'});if(window.echoLab)echoLab.tutor=Object.assign(api,{panel:lessonPanel})}
 {let on=false;try{on=localStorage.getItem('cardiolab.planeMap.v1')==='1'}catch{}$('plane-map').checked=on;
  $('plane-map').onchange=()=>{try{localStorage.setItem('cardiolab.planeMap.v1',$('plane-map').checked?'1':'0')}catch{}updateViewCard()}}
 updateViewCard();
 if(ready)requestSim(false);
 applyLink(parseLink(location.hash));
 mountExploreMode();
 tour=mountTour({auto:!location.hash&&explore?.mode!=='explore'}); // first visit only, never over a direct link, and not over the Explore demonstration
 if(window.echoLab)echoLab.tour=tour;
}).catch(e=>{console.error(e);status('Simulador eco no disponible: '+e.message,true);echoSource='synthetic';$('echo-source').value='synthetic'});
syncControls();boot().catch(e=>{console.error(e);status('No se pudo iniciar: '+e.message,true)});

