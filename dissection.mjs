// Dissection of the heart view (modo Explorar): the anatomy between the viewer and the ultrasound plane is taken away
// little by little, the cut face is drawn solid, and the echo image can be laid on the very sector it comes from.
// Three geometric ideas are kept apart:
//  · the acquisition plane (pose): where the probe images; nothing here ever changes it;
//  · the dissection plane: the same plane, with the side that is removed fixed by the image orientation (the side the
//    echo is looked at from), not by wherever the camera happens to be — orbiting never swaps the halves;
//  · the camera: free (or aligned «como la imagen» by beam-map.mjs).
// The cut face comes from the tissue volume of the simulator (the same lookup as one echo sample, at the phase of the
// frame on screen: bmode-worker 'section'), because the atlas chamber meshes are open surfaces whose cuts do not close
// (geometry.joinContours fills only closed chains): drawing the wall from them would invent tissue. The meshes stay the
// static reference anatomy; the cut face beats with the image.
import {LABEL} from './tissue.mjs';

const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)};

// What the dissection slider (0 = whole heart … 1 = cut exposed) shows. Pure, tested.
//  cut: the heart is split by the plane · front: opacity and retreat (fraction of the heart radius) of the removed half ·
//  section: opacity of the solid cut face · plane: extra emphasis of the sector
export function dissectionStage(t){
 t=Math.max(0,Math.min(1,+t||0));
 return {cut:t>.12,front:{opacity:t<=.12?1:1-smooth(.2,.82,t),offset:smooth(.45,.95,t)*.9},section:smooth(.25,.75,t),plane:smooth(0,.2,t)};
}
// direction (unit) toward the removed half: the side the echo image is looked at from (beam-map aim: camera at
// centre − ySign·n), so «Como la imagen» always looks at the cut face
export function removedSide(pose,ySign=1){return pose.n.map(v=>-ySign*v)}
// Grid of plane points covering the heart: centre projected on the plane ± half, nx × nx points (worker 'section').
export function sectionGrid(pose,centre,half,nx=144){
 const q=[0,1,2].map(i=>centre[i]-pose.origin[i]),cx=q[0]*pose.u[0]+q[1]*pose.u[1]+q[2]*pose.u[2],cy=q[0]*pose.d[0]+q[1]*pose.d[1]+q[2]*pose.d[2];
 const step=2*half/(nx-1),x0=cx-half,y0=cy-half,o=[0,1,2].map(i=>pose.origin[i]+pose.u[i]*x0+pose.d[i]*y0);
 return {o,u:pose.u.map(v=>v*step),v:pose.d.map(v=>v*step),nx,ny:nx,x0,y0,size:2*half,step};
}
// Tissue labels of the cut face (worker 'section'): each grid point sampled like one echo sample — remodelling undone,
// then the heart's motion undone at contraction s (fading out 2–14 mm from the heart) — so the face beats with the image.
export function sectionLabels(tissue,motion,g,s){const out=new Uint8Array(g.nx*g.ny),p=[0,0,0],q=[0,0,0],remodel=tissue.remodel;
 for(let j=0;j<g.ny;j++)for(let i=0;i<g.nx;i++){for(let a=0;a<3;a++)p[a]=g.o[a]+g.u[a]*i+g.v[a]*j;if(remodel)remodel.inverse(p,p);let x=p[0],y=p[1],z=p[2];
  if(s){tissue.lookup(x,y,z);const dd=tissue.lastDistance,fall=dd<=.002?1:dd>=.014?0:1-(dd-.002)/.012;if(fall>0){motion.inverse(p,s,q,fall);x=q[0];y=q[1];z=q[2]}}
  out[j*g.nx+i]=tissue.tissueAt(x,y,z)}
 return out}
// colours of the cut face by tissue label: muscle opaque, blood tinted and see-through (the depth of the chamber shows
// behind it), everything outside the heart transparent. Blood takes the colour of its chamber mesh in the atlas view.
export const SECTION_MESH={[LABEL.LV_BLOOD]:4,[LABEL.RV_BLOOD]:3,[LABEL.LA_BLOOD]:2,[LABEL.RA_BLOOD]:1,[LABEL.AO_BLOOD]:5,[LABEL.PA_BLOOD]:11,[LABEL.CAVA_BLOOD]:15,[LABEL.PV_BLOOD]:17,[LABEL.CS_BLOOD]:38,[LABEL.CORONARY]:34};
const WALL={[LABEL.LV_MYO]:[148,48,50,255],[LABEL.RV_MYO]:[172,72,66,255],[LABEL.LA_WALL]:[176,92,82,255],[LABEL.RA_WALL]:[180,98,86,255],[LABEL.PAPILLARY]:[132,40,44,255],[LABEL.VESSEL_WALL]:[206,170,160,255],[LABEL.FOSSA]:[222,190,176,235],
 [LABEL.MITRAL]:[246,226,150,255],[LABEL.TRICUSPID]:[246,226,150,255],[LABEL.AORTIC_VALVE]:[250,246,230,255],[LABEL.PULMONARY_VALVE]:[236,244,255,255],[LABEL.FAT]:[200,170,96,90],[LABEL.PERICARDIUM]:[190,170,150,45],[LABEL.EFFUSION]:[38,44,70,200],[LABEL.THROMBUS]:[120,38,60,255]};
export function sectionColour(label,meshColour){
 if(WALL[label])return WALL[label];
 const id=SECTION_MESH[label];if(id!=null){const c=meshColour(id)||[.8,.3,.3];return [Math.round(40+c[0]*150),Math.round(20+c[1]*120),Math.round(30+c[2]*150),150]}
 return [0,0,0,0];
}
export function paintSection(labels,meshColour){const out=new Uint8Array(labels.length*4),cache=new Map();
 for(let i=0;i<labels.length;i++){const l=labels[i];let c=cache.get(l);if(!c){c=sectionColour(l,meshColour);cache.set(l,c)}out.set(c,i*4)}return out}
// groups for showing, dimming or isolating anatomy (atlas meshes, assets/anatomy.json)
export const ANATOMY_GROUPS=[
 {id:'chambers',name:'Cavidades',ids:[1,2,3,4]},
 {id:'valves',name:'Válvulas',ids:[21,22,23,24,25,26,27,28,29]},
 {id:'papillary',name:'Papilares',ids:[30,31,32,33]},
 {id:'arteries',name:'Grandes arterias',ids:[5,6,7,8,9,10,11,12,13,14]},
 {id:'systemicVeins',name:'Venas sistémicas',ids:[15,16]},
 {id:'pulmonaryVeins',name:'Venas pulmonares',ids:[17,18,19,20]},
 {id:'coronary',name:'Coronarias',ids:[34,35,36,37,38]}
];
export const groupOf=id=>ANATOMY_GROUPS.find(g=>g.ids.includes(id))?.id||null;
// Separated halves («Separar mitades»): the removed half turns about a hinge line in the plane, parallel to the beam, at
// the edge of the heart, like opening a book; at 1 it lies beside the other half with its own cut face up (a mirror image).
export function hingeAngle(sep){return Math.PI*smooth(0,1,sep)}

// THREE is passed in (the module stays importable by the node tests, which have no WebGL library)
export function mountDissection({THREE,view,byId,engine,scan,heartIds}){
 const group=new THREE.Group();group.matrixAutoUpdate=false;view.scene.add(group);
 const twins=new Map();
 for(const mesh of view.anatomical){const m=byId.get(mesh.userData.id);if(m.kind!=='heart')continue;
  const twin=new THREE.Mesh(mesh.geometry,mesh.material.clone());twin.userData.id=mesh.userData.id;twin.visible=false;group.add(twin);twins.set(mesh.userData.id,{mesh,twin})}
 // centre and radius of the heart (chambers), for the grid of the cut face and the hinge
 const box=new THREE.Box3();for(const id of heartIds){const m=byId.get(id);if(m){m.geometry.computeBoundingBox();box.union(m.geometry.boundingBox)}}
 const centre=box.getCenter(new THREE.Vector3()).toArray(),radius=box.getSize(new THREE.Vector3()).length()/2;
 // the cut face: a textured quad in the plane (and its mirror on the removed half when the halves are apart)
 const sectionTex=new THREE.DataTexture(new Uint8Array(4),1,1,THREE.RGBAFormat);sectionTex.magFilter=THREE.LinearFilter;sectionTex.minFilter=THREE.LinearFilter;
 const sectionMat=()=>new THREE.MeshBasicMaterial({map:sectionTex,transparent:true,side:THREE.DoubleSide,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
 const section=new THREE.Mesh(new THREE.BufferGeometry(),sectionMat());section.renderOrder=3;section.visible=false;view.scene.add(section);
 const mirror=new THREE.Mesh(section.geometry,sectionMat());mirror.renderOrder=3;mirror.visible=false;group.add(mirror);
 // the echo image laid on its own sector (registered: same plane, sector, scale and orientation as the canvas)
 const echoTex=new THREE.CanvasTexture(scan);echoTex.colorSpace=THREE.SRGBColorSpace;
 // in the integrated scene the echo is light on the cut face: where no echo comes back (blood) the opened heart shows through
 const echoFloor={value:1};
 const echo=new THREE.Mesh(new THREE.BufferGeometry(),new THREE.MeshBasicMaterial({map:echoTex,transparent:true,opacity:0,side:THREE.DoubleSide,depthWrite:false,depthTest:false}));echo.renderOrder=6;echo.visible=false;view.scene.add(echo);
 echo.material.onBeforeCompile=s=>{s.uniforms.echoFloor=echoFloor;s.fragmentShader='uniform float echoFloor;\n'+s.fragmentShader.replace('#include <opaque_fragment>','#include <opaque_fragment>\ngl_FragColor.a*=mix(echoFloor,1.,smoothstep(.0,.16,max(gl_FragColor.r,max(gl_FragColor.g,gl_FragColor.b))));')};
 let amount=0,sep=0,on=false,pose=null,ySign=1,grid=null,gridKey='',cache=new Map(),cacheKey='',want=-1,inflight=new Set(),echoOpacity=0,sectionShown=-1,variantSeq=0,colourOf=id=>byId.get(id)?.color,hidden=new Set(),dim=0,isolate=null;
 const planeOf=(p,sign)=>{const r=removedSide(p,sign),o=new THREE.Vector3(...p.origin),nr=new THREE.Vector3(...r);return {keep:new THREE.Plane(nr.clone().negate(),nr.dot(o)),cut:new THREE.Plane(nr,-nr.dot(o))}};
 function quad(g){const P=(x,y)=>[0,1,2].map(i=>pose.origin[i]+pose.u[i]*x+pose.d[i]*y),x1=g.x0+g.size,y1=g.y0+g.size,h=g.step/2;
  const pts=[P(g.x0-h,g.y0-h),P(x1+h,g.y0-h),P(x1+h,y1+h),P(g.x0-h,y1+h)],geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pts.flat(),3));geo.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,1,0,1,1,0,1],2));geo.setIndex([0,1,2,0,2,3]);return geo}
 function fan(projection,w,h){const pts=[...pose.origin],uv=[(projection.cx)/w,1-projection.cy/h],idx=[],N=64;
  for(let i=0;i<=N;i++){const a=(-pose.sector/2+pose.sector*i/N)*Math.PI/180,x=pose.depth*Math.sin(a),y=pose.depth*Math.cos(a);for(let k=0;k<3;k++)pts.push(pose.origin[k]+pose.u[k]*x+pose.d[k]*y);
   uv.push((projection.cx+x*projection.scale)/w,1-(projection.cy+(projection.ySign??1)*y*projection.scale)/h);if(i)idx.push(0,i,i+1)}
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(idx);return geo}
 // hinge of the separated halves: a line along the beam through the edge of the heart (in the plane, image-right side)
 function hingeMatrix(){const m=new THREE.Matrix4();if(!pose||sep<=0)return m;const q=[0,1,2].map(i=>centre[i]-pose.origin[i]),along=q[0]*pose.u[0]+q[1]*pose.u[1]+q[2]*pose.u[2],across=q[0]*pose.d[0]+q[1]*pose.d[1]+q[2]*pose.d[2];
  const H=new THREE.Vector3(...[0,1,2].map(i=>pose.origin[i]+pose.u[i]*(along+radius*.95)+pose.d[i]*across)),axis=new THREE.Vector3(...pose.d).normalize();
  return m.makeTranslation(H.x,H.y,H.z).multiply(new THREE.Matrix4().makeRotationAxis(axis,hingeAngle(sep))).multiply(new THREE.Matrix4().makeTranslation(-H.x,-H.y,-H.z))}
 function request(phaseIndex,phases){if(!pose||!grid||!on||amount<=.2)return;const idx=phaseIndex<0?0:phaseIndex;want=idx;if(cache.has(idx)||inflight.has(idx))return;
  const key=cacheKey;inflight.add(idx);engine.section({o:grid.o,u:grid.u,v:grid.v,nx:grid.nx,ny:grid.ny},(idx+.5)/phases).then(r=>{inflight.delete(idx);if(key!==cacheKey)return;cache.set(idx,{rgba:paintSection(r.labels,colourOf),labels:r.labels,set:null});if(want===idx)show(idx)}).catch(()=>inflight.delete(idx))}
 function show(idx){const c=cache.get(idx);if(!c){return}const data=c.rgba;if(sectionShown===idx)return;sectionShown=idx;if(sectionTex.image.width!==grid.nx)sectionTex.dispose();sectionTex.image={data,width:grid.nx,height:grid.ny};sectionTex.needsUpdate=true}
 // every frame: material of both halves, the cut face, the echo on the sector
 function apply(selected,projection,w,h){
  if(!pose)return;const sel=new Set(selected||[]);const st=dissectionStage(amount),{keep,cut}=planeOf(pose,ySign);group.matrix.copy(hingeMatrix());group.matrixWorldNeedsUpdate=true;
  const r=removedSide(pose,ySign),apart=sep>0,off=st.front.offset*radius;
  if(!apart)group.matrix.makeTranslation(r[0]*off,r[1]*off,r[2]*off);
  const cutWorld=cut.clone().applyMatrix4(group.matrix),split=on&&(st.cut||apart);
  for(const {mesh,twin} of twins.values()){const id=mesh.userData.id,m=mesh.material,chosen=sel.has(id),gHidden=hidden.has(id),solo=isolate&&!isolate.includes(id);
   const base=gHidden?0:(chosen?1:solo?.1:(sel.size&&dim?.14:.97));
   m.opacity=base;m.transparent=true;m.depthWrite=base>.5;m.clippingPlanes=split?[keep]:[];mesh.visible=base>.01;m.emissive.set(chosen?0x5a4a10:0);
   const t=twin.material,fo=apart?1:st.front.opacity;t.opacity=base*fo;t.depthWrite=t.opacity>.5;t.clippingPlanes=[cutWorld];t.emissive.set(chosen?0x5a4a10:0);twin.visible=split&&t.opacity>.01&&base>.01}
  const so=on?Math.max(st.section,apart?1:0):0;section.material.opacity=so;section.visible=so>.01&&sectionShown>=0;mirror.material.opacity=so;mirror.visible=apart&&section.visible;
  echo.visible=echoOpacity>.01;echo.material.opacity=echoOpacity;if(echo.visible&&projection&&w){if(echo.userData.k!==projection.cx+'|'+projection.cy+'|'+projection.scale+'|'+w+'|'+h+'|'+gridKey){echo.geometry.dispose();echo.geometry=fan(projection,w,h);echo.userData.k=projection.cx+'|'+projection.cy+'|'+projection.scale+'|'+w+'|'+h+'|'+gridKey}echoTex.needsUpdate=true}
 }
 function setPose(p,sign){pose=p;ySign=sign;const g=sectionGrid(p,centre,radius*1.3),k=JSON.stringify([p.origin,p.u,p.d,variantSeq]);
  if(k!==gridKey){gridKey=k;grid=g;cacheKey=k;cache=new Map();sectionShown=-1;section.geometry.dispose();section.geometry=quad(g);mirror.geometry=section.geometry}}
 function restore(){for(const {mesh,twin} of twins.values()){mesh.visible=true;mesh.material.clippingPlanes=[];mesh.material.emissive.set(0);mesh.material.depthWrite=false;twin.visible=false}section.visible=mirror.visible=echo.visible=false;group.matrix.identity()}
 return {
  setPose,apply,request,restore,
  setEnabled(v){on=!!v;if(!on)restore()},get enabled(){return on},
  setAmount(v){amount=Math.max(0,Math.min(1,v))},get amount(){return amount},
  setSeparation(v){sep=Math.max(0,Math.min(1,v))},get separation(){return sep},
  // the echo hides what lies behind its sector (ribs, back of the chest: scene.mjs) and never what it is drawn on
  setSolidEcho(v){const m=echo.material;m.depthTest=!!v;m.depthWrite=!!v;m.depthFunc=v?THREE.AlwaysDepth:THREE.LessEqualDepth;m.needsUpdate=true;echoFloor.value=v?.62:1},
  setEcho(v){echoOpacity=Math.max(0,Math.min(1,v))},get echo(){return echoOpacity},
  setHidden(ids){hidden=new Set(ids)},setDim(v){dim=v?1:0},setIsolate(ids){isolate=ids&&ids.length?ids:null},
  invalidate(){variantSeq++;gridKey='';cache=new Map();sectionShown=-1},
  // tissue labels of the shown cut face that fall inside the sector (what the acoustic model has in this image)
  labelsInSector(){const c=cache.get(sectionShown);if(!c||!pose||!grid)return null;if(c.set)return c.set;const set=new Set(),half=pose.sector*Math.PI/360;
   for(let j=0;j<grid.ny;j+=2)for(let i=0;i<grid.nx;i+=2){const x=grid.x0+i*grid.step,y=grid.y0+j*grid.step;if(y<=0||Math.hypot(x,y)>pose.depth||Math.abs(Math.atan2(x,y))>half)continue;set.add(c.labels[j*grid.nx+i])}
   c.set=set;return set},
  // tissue label of the shown cut face at a point of the plane (x lateral, y depth, metres); null outside the cut grid
  labelAt(x,y){const c=cache.get(sectionShown);if(!c||!grid)return null;const i=Math.round((x-grid.x0)/grid.step),j=Math.round((y-grid.y0)/grid.step);if(i<0||j<0||i>=grid.nx||j>=grid.ny)return null;return c.labels[j*grid.nx+i]},
  get centre(){return centre},get radius(){return radius},get shownPhase(){return sectionShown},get cached(){return cache.size}
 };
}
