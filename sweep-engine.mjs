// Continuous sweeps through the heart between teaching views (views.mjs VIEW_INFO, SWEEPS). Two honest kinds:
//  · «fixed»: the probe keeps one contact on the chest (the anchor view's), only rotation, tilt and rock change. Each stop
//    is the closest plane reachable from that contact, with its agreement with the true view — some levels are simply not
//    reachable from there (in the model, psaxPM → psaxApex moves the contact 24–28 mm), and the sweep says so.
//  · «tour»: the reference views themselves, contact included; the displacement of the probe between stops is shown.
// Interpolation is done on the probe controls (x, z, rotation, tilt, rock): every intermediate plane is one the probe can
// really make, the contact stays on the skin (geometry.surface), rotation takes the short way round (no 180° flips) and
// the marker side never jumps. Pure: tested in tests/sweep-engine.test.mjs.
import {poseFromState,BODY} from './geometry.mjs';
import {planeAgreement,solveState,describeManeuver,VIEW_INFO} from './views.mjs';

export const PRESET_OF_WINDOW={plax:'plax',psax:'psax',apical:'apical',subcostal:'subcostal',ssn:'ssn'};
// sweeps of the Explore mode: views in anatomical order, the default kind, and the stop whose contact a fixed sweep keeps
export const SWEEP_PATHS=[
 {id:'apical',name:'Apical: posterior → anterior',views:['a4cCS','a4c','a5c'],anchor:'a4c',mode:'fixed',ends:['Posterior · seno coronario','Anterior · cinco cámaras'],how:'Mismo contacto y mismo marcador: solo cambia la inclinación del haz.'},
 {id:'psax',name:'Eje corto: base → ápex',views:['psaxAV','psaxMV','psaxPM','psaxApex'],anchor:'psaxMV',mode:'tour',ends:['Base · válvula aórtica','Ápex'],how:'Inclinar hacia el ápex; para el ápex suele hacer falta deslizar la sonda hacia abajo y afuera.'},
 {id:'plax',name:'Paraesternal largo: entrada → salida del VD',views:['plaxRVIn','plax','plaxRVOut'],anchor:'plax',mode:'fixed',ends:['Entrada del VD','Salida del VD'],how:'Inclinar de la cadera derecha al hombro izquierdo sin mover el contacto ni el marcador.'},
 {id:'scCoronal',name:'Subcostal coronal: posterior → anterior',views:['sc4c','scLVOT'],anchor:'sc4c',mode:'fixed',ends:['Cuatro cámaras','Salida del VI'],how:'Marcador a las 3 h: inclinar de posterior a anterior.'},
 {id:'scSagittal',name:'Subcostal sagital: derecha → izquierda',views:['scBicaval','scSAX','scRVOT'],anchor:'scSAX',mode:'fixed',ends:['Bicava','Salida del VD'],how:'Marcador hacia la cabeza: inclinar de la derecha a la izquierda del paciente.'},
 {id:'scOblique',name:'Subcostal oblicuas: OAD → OAI',views:['scRAO','sc4c','scLAO'],anchor:'sc4c',mode:'fixed',ends:['Oblicua anterior derecha','Oblicua anterior izquierda'],how:'Desde la coronal, rotar en sentido antihorario (OAD) u horario (OAI).'},
 {id:'ssn',name:'Supraesternal: arco → venas pulmonares',views:['ssn','ssnSAX','ssnCrab'],anchor:'ssnSAX',mode:'fixed',ends:['Eje largo del arco','«Cangrejo» · venas pulmonares'],how:'Rotar 90° del arco al eje corto y luego inclinar hacia abajo y atrás.'}
];
const KEYS=['x','z','rotation','tilt','rock'];
const wrap=d=>((d+540)%360)-180;
const cost=(st,target)=>{const a=planeAgreement(poseFromState(st),target);return a.angle+a.offset*.8+Math.max(0,a.beam-8)*.4+(a.flipped?200:0)};
// best rotation / tilt / rock for a target with the contact (x, z) of `base` kept
export function solveAngles(target,base){
 let s={...base},bv=cost(s,target);
 for(let r=-180;r<180;r+=12){const t={...s,rotation:r};const v=cost(t,target);if(v<bv){bv=v;s=t}}
 for(const tl of [-40,-20,20,40]){const t={...s,tilt:tl};const v=cost(t,target);if(v<bv){bv=v;s=t}}
 const steps={rotation:8,tilt:8,rock:8},lim={rotation:[-180,180],tilt:[-60,60],rock:[-50,50]};
 for(let it=0;it<80;it++){let improved=false;for(const k of Object.keys(steps))for(const sg of [1,-1]){const t={...s,[k]:Math.max(lim[k][0],Math.min(lim[k][1],s[k]+sg*steps[k]))};const v=cost(t,target);if(v<bv-1e-6){bv=v;s=t;improved=true}}if(!improved){for(const k in steps)steps[k]/=2;if(steps.tilt<.25)break}}
 return {state:s,cost:bv};
}
// The stops of a sweep: one solved probe state per view, rotation unwrapped against the previous stop.
export function buildSweep(path,targets,{mode=path.mode}={}){
 const preset=PRESET_OF_WINDOW[VIEW_INFO[path.views[0]].window],stops=[];
 // each view solved on its own and from its neighbour (a local search can stall far from a view the next one is near)
 const solveFull=(t,start)=>{const a=solveState(t,preset),b=start?solveState(t,preset,start):null;return b&&b.cost<a.cost?b:a};
 const solved={};let prevFull=null;for(const id of path.views){const t=targets[id];if(!t)continue;solved[id]=solveFull(t,prevFull).state;prevFull=solved[id]}
 const anchor=solved[path.anchor]||Object.values(solved)[0];
 for(const id of path.views){const t=targets[id];if(!t)continue;const prev=stops[stops.length-1];
  let st;
  if(mode==='fixed'){
   if(id===path.anchor)st={...anchor,preset};
   else{const starts=[anchor,solved[id],prev?.state].filter(Boolean).map(a=>({...a,x:anchor.x,z:anchor.z,preset}));let best=null;for(const s0 of starts){const r=solveAngles(t,s0);if(!best||r.cost<best.cost)best=r}st=best.state}
  }else st={...solved[id],preset};
  if(prev)st={...st,rotation:prev.state.rotation+wrap(st.rotation-prev.state.rotation)};
  const ag=planeAgreement(poseFromState(st),t);
  stops.push({id,state:st,score:ag.score,angle:ag.angle,offset:ag.offset})}
 stops.forEach((s,i)=>s.t=stops.length>1?i/(stops.length-1):0);
 for(let i=1;i<stops.length;i++)stops[i].move=stepBetween(stops[i-1].state,stops[i].state);
 return {path,mode,stops};
}
// probe state at position t (0…1) of the sweep
export function sweepState(sweep,t){const S=sweep.stops;if(!S.length)return null;t=Math.max(0,Math.min(1,+t||0));if(S.length===1)return {...S[0].state};
 const f=t*(S.length-1),i=Math.min(S.length-2,Math.floor(f)),k=f-i,a=S[i].state,b=S[i+1].state,e=k; // linear in the controls: a steady sweep
 const out={...a};for(const key of KEYS)out[key]=a[key]+(b[key]-a[key])*e;return out}
// where in the sweep t lies: the nearest stop, the two around it
export function sweepPlace(sweep,t){const S=sweep.stops,f=Math.max(0,Math.min(1,t))*(S.length-1),i=Math.round(f);return {near:S[i]?.id,from:S[Math.floor(f)]?.id,to:S[Math.min(S.length-1,Math.ceil(f))]?.id,frac:f-Math.floor(f)}}
// what changes from one stop to the next, in the probe's own terms (mm of contact, degrees of each angle)
export function stepBetween(a,b){const contact=Math.hypot(b.x-a.x,b.z-a.z)*1000*BODY.k,d={rotation:wrap(b.rotation-a.rotation),tilt:b.tilt-a.tilt,rock:b.rock-a.rock};
 const words=[];if(contact>=2){if(Math.abs(b.x-a.x)>=.002)words.push(describeManeuver(a,'x',b.x-a.x));if(Math.abs(b.z-a.z)>=.002)words.push(describeManeuver(a,'z',b.z-a.z))}
 for(const k of ['rotation','tilt','rock'])if(Math.abs(d[k])>=3)words.push(describeManeuver(a,k,d[k]));
 return {contact:Math.round(contact),...Object.fromEntries(Object.entries(d).map(([k,v])=>[k,Math.round(v)])),words,pureAngles:contact<2};
}
