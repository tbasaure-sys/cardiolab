// «Del corazón a la imagen»: one timeline from the chest to the echo image, in nine stages. Pure (tested in
// tests/anatomy-transition.test.mjs): given a position u (0…1) it says what every layer shows; explore.mjs applies it.
// The cardiac phase stays fixed during the explanation (motion of the heart is not mixed with changes of perspective),
// the plane never moves (the camera does), and the image laid on the plane is the one of that same plane, sector and
// scale — nothing is warped to make it match.
export const STAGES=[
 {id:'thorax',name:'El tórax y el corazón',text:'El corazón dentro del tórax, en su orientación anatómica.'},
 {id:'probe',name:'La sonda en el tórax',text:'La sonda apoyada en su ventana; el marcador indica un lado del plano.'},
 {id:'beam',name:'El haz atraviesa el corazón',text:'El sector de ultrasonido es un plano delgado que corta el corazón.'},
 {id:'cut',name:'Se retira el tejido anterior',text:'Quitamos lo que está entre tú y el plano: queda la superficie de corte.'},
 {id:'turn',name:'El corte gira hacia ti',text:'La cámara se coloca como mira la pantalla del ecógrafo: el plano de frente, el marcador a la derecha.'},
 {id:'section',name:'La sección anatómica en 2D',text:'Ese mismo corte, dibujado plano: cavidades, paredes y vasos.'},
 {id:'contours',name:'Contornos y válvulas',text:'Los bordes de cada estructura y las válvulas que cruza el plano.'},
 {id:'echo',name:'Llega la ecografía',text:'La imagen del motor acústico, en el mismo plano, sector y escala.'},
 {id:'image',name:'Solo la ecografía',text:'Sin ayudas: lo que verías en el ecógrafo.'}
];
const ramp=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)};
// state of every layer at u (0…1 over the nine stages)
export function transitionAt(u){
 u=Math.max(0,Math.min(1,+u||0));const N=STAGES.length,f=u*(N-1),stage=Math.min(N-1,Math.round(f)),s=i=>ramp(i-.65,i,f); // s(i): 0 before stage i, complete on reaching it (a stage chosen shows all of itself)
 return {u,stage,stageId:STAGES[stage].id,
  thorax:1-s(3),             // inset of the chest with the probe
  probe:s(1),                // probe and marker highlighted
  plane:s(2),                // sector drawn through the heart
  dissect:.2*s(2)+.8*s(3),   // dissection slider (dissection.mjs)
  align:s(4),                // camera: anatomical → face-on «como la imagen»
  scanMode:f<4.5?'anatomy':f<6.5?'sketch':'echo', // what the image panel shows
  labels:s(5)*(1-s(8)),      // essential labels
  contours:s(6)*(1-s(8)),    // structure outlines on the image
  echo:s(7),                 // the echo laid on the sector in 3D
  aids:1-s(8)};
}
export const stageStart=i=>i/(STAGES.length-1);
// Camera between two framings {pos,target,up} (arrays): target and distance interpolated, the viewing direction turned on
// the sphere (no straight cut through the heart), up re-orthogonalised. Pure.
export function blendCamera(A,B,k){
 k=Math.max(0,Math.min(1,k));const lerp=(a,b)=>a.map((v,i)=>v+(b[i]-v)*k),sub=(a,b)=>a.map((v,i)=>v-b[i]),len=a=>Math.hypot(...a),nrm=a=>{const l=len(a)||1;return a.map(v=>v/l)};
 const t=lerp(A.target,B.target),oa=sub(A.pos,A.target),ob=sub(B.pos,B.target),da=len(oa),db=len(ob),ua=nrm(oa),ub=nrm(ob);
 const c=Math.max(-1,Math.min(1,ua[0]*ub[0]+ua[1]*ub[1]+ua[2]*ub[2])),w=Math.acos(c);let dir;
 if(w<1e-4)dir=ua;else if(Math.PI-w<1e-3){const perp=nrm(Math.abs(ua[2])<.9?[-ua[1],ua[0],0]:[0,-ua[2],ua[1]]),a=Math.PI*k;dir=ua.map((v,i)=>v*Math.cos(a)+perp[i]*Math.sin(a))}
 else{const sa=Math.sin((1-k)*w)/Math.sin(w),sb=Math.sin(k*w)/Math.sin(w);dir=ua.map((v,i)=>v*sa+ub[i]*sb)}
 const d=da+(db-da)*k,pos=t.map((v,i)=>v+dir[i]*d);
 let up=nrm(lerp(A.up,B.up));const dot=up[0]*dir[0]+up[1]*dir[1]+up[2]*dir[2];up=nrm(up.map((v,i)=>v-dir[i]*dot));
 return {pos,target:t,up};
}
