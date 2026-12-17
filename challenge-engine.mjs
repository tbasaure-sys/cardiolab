// Short challenges of the Resolver mode (60-second exercises) and the adaptive summary built from real attempts. Pure:
// tested in tests/challenge-engine.test.mjs; resolver-panel.mjs runs them on the simulator.
//  B «Busca la estructura»: from a start view, bring a structure into the image; graded on the evidence obtained (the
//    four levels of anatomy-registry.mjs), the plane against the view where it is studied, time and aids used.
//  C «Predice el siguiente corte»: a view and a probe maneuver; what appears? Then the maneuver is executed.
//  D «Corrige la imagen»: one simulated acquisition error (marker, rotation, foreshortening, depth, gain) to undo.
// A percentage here measures performance inside the simulator; it never certifies clinical competence.
import {ANATOMY_BY_ID,tissueName} from './anatomy-registry.mjs';
import {VIEW_INFO} from './views.mjs';

// ---------------------------------------------------------------- B · find a structure
// start: where the probe is placed; goal: the teaching view in which the structure is studied (for the plane grade)
export const FIND_POOL=[
 {entry:'aortic',start:'a4c',goal:'a5c'},{entry:'coronary-sinus',start:'a4c',goal:'a4cCS'},
 {entry:'pulmonary',start:'sc4c',goal:'scRVOT'},{entry:'tricuspid',start:'plax',goal:'plaxRVIn'},
 {entry:'papillary-lv',start:'psaxMV',goal:'psaxPM'},{entry:'mitral',start:'psaxAV',goal:'psaxMV'},
 {entry:'svc',start:'sc4c',goal:'scBicaval'},{entry:'rpa',start:'ssn',goal:'ssnSAX'},
 {entry:'rupv',start:'ssn',goal:'ssnCrab'},{entry:'ivc',start:'sc4c',goal:'scSAX'}
];
// level: evidence level reached (0–3) · agreement: planeAgreement score (0–100) against the goal view · aids: hints used
export function gradeFind({level,agreement,secs,aids=0,flipped=false}){
 const found=level>=2,notes=[];
 let score=found?Math.round(50+agreement*.5):Math.round(Math.min(30,agreement*.3));
 score=Math.max(0,score-aids*10);
 if(!found)notes.push(level===1?'El plano la cruza, pero queda fuera del sector: inclina o desliza para meterla en la imagen.':'Todavía no está en el plano.');
 else if(agreement<60)notes.push('La estructura entra en la imagen, pero el corte no es el de estudio: ajusta hasta la vista de referencia.');
 if(flipped)notes.push('El marcador apunta al lado contrario: la imagen sale en espejo.');
 if(aids)notes.push(`Usaste ${aids} pista${aids>1?'s':''}: cada una resta 10 puntos.`);
 if(found&&secs>90)notes.push('Lo encontraste, pero tardaste más de 90 s: repítelo para automatizar la maniobra.');
 return {found,score,notes};
}

// ---------------------------------------------------------------- C · predict the next cut
// the structure that appears with the maneuver from one teaching view to the next one of the same sweep
export const PREDICT_POOL=[
 {from:'a4c',to:'a5c',answer:'aortic',others:['coronary-sinus','pulmonary','tricuspid'],why:'Inclinar el haz hacia anterior desde la 4C abre el tracto de salida del VI: aparece la válvula aórtica (la «quinta cámara»).'},
 {from:'a4c',to:'a4cCS',answer:'coronary-sinus',others:['aortic','pulmonary','lvot'],why:'Inclinar hacia posterior recorre el surco auriculoventricular: el seno coronario aparece sobre la válvula mitral.'},
 {from:'plax',to:'plaxRVIn',answer:'tricuspid',others:['pulmonary','aortic','mitral'],why:'Inclinar hacia la cadera derecha lleva el plano al tracto de entrada del VD: aparecen la AD y la tricúspide.'},
 {from:'plax',to:'plaxRVOut',answer:'pulmonary',others:['tricuspid','aortic','coronary-sinus'],why:'Inclinar hacia el hombro izquierdo pasa por delante de la aorta: aparece el tracto de salida del VD con la válvula pulmonar.'},
 {from:'psaxAV',to:'psaxMV',answer:'mitral',others:['papillary-lv','aortic','pulmonary'],why:'Inclinar hacia el ápex baja del nivel de los grandes vasos a la base del VI: aparece la mitral en «boca de pez».'},
 {from:'psaxMV',to:'psaxPM',answer:'papillary-lv',others:['mitral','aortic','tricuspid'],why:'Seguir inclinando hacia el ápex pasa las valvas: aparecen los dos músculos papilares del VI.'},
 {from:'scSAX',to:'scRVOT',answer:'pulmonary',others:['svc','aortic','ivc'],why:'Desde el eje corto subcostal, girar e inclinar hacia la izquierda del paciente muestra el tracto de salida del VD y la válvula pulmonar.'},
 {from:'ssnSAX',to:'ssnCrab',answer:'rupv',others:['ivc','lpa','aortic'],why:'Inclinar hacia abajo y atrás desde el eje corto del arco llega a la AI con las venas pulmonares («cangrejo»).'}
];
// options in random order (rand injectable for the tests)
export function predictOptions(item,rand=Math.random){const a=[item.answer,...item.others];for(let i=a.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}

// ---------------------------------------------------------------- D · fix the image
// apply(ideal state) → state with the error; ideal is the solved probe state of the view (physical depth, gain 1)
export const FIX_ERRORS=[
 {id:'marker',name:'Marcador invertido',views:['plax','a4c','psaxPM','sc4c'],apply:s=>({...s,rotation:wrapDeg(s.rotation+180)}),hint:'La imagen sale en espejo: ¿hacia dónde apunta el marcador?'},
 {id:'oblique',name:'Plano oblicuo',views:['plax','a4c','psaxPM'],apply:s=>({...s,rotation:wrapDeg(s.rotation+28)}),hint:'Las cavidades salen deformadas: el plano está girado.'},
 {id:'foreshortened',name:'Ápex acortado',views:['a4c','a2c'],apply:s=>({...s,z:s.z+.018,tilt:s.tilt+10}),hint:'El VI parece corto y redondeado: la sonda no está sobre el ápex real.'},
 {id:'depth',name:'Profundidad excesiva',views:['plax','a4c','psaxPM','sc4c'],apply:s=>({...s,depth:Math.min(.24,s.depth*1.7)}),hint:'El corazón queda pequeño y sobra campo vacío.'},
 {id:'gain',name:'Ganancia excesiva',views:['plax','a4c','psaxPM','sc4c'],apply:s=>({...s,gain:2.3}),hint:'Las cavidades se llenan de ecos en toda la imagen.'}
];
const wrapDeg=d=>((d+540)%360)-180;
// what is still wrong: plane (agreement), marker, depth (ratio to the ideal) and gain
export function diagnoseFix({agreement,flipped,depthRatio,gain}){
 const remaining=[];
 if(flipped)remaining.push('El marcador sigue invertido.');
 if(agreement<75)remaining.push(`El plano coincide al ${Math.round(agreement)} %: falta ajustar la sonda.`);
 if(depthRatio>1.3)remaining.push('Sobra profundidad.');else if(depthRatio<.7)remaining.push('Falta profundidad: se cortan estructuras.');
 if(gain>1.6)remaining.push('La ganancia sigue alta.');else if(gain<.6)remaining.push('La ganancia quedó baja.');
 return {fixed:!remaining.length,remaining};
}

// ---------------------------------------------------------------- adaptive summary
export const COMPETENCIES=[
 {id:'orientation',name:'Orientación espacial',practice:'predict',practiceName:'Predice el siguiente corte'},
 {id:'anatomy',name:'Reconocimiento anatómico',practice:'find',practiceName:'Busca la estructura'},
 {id:'views',name:'Reconocimiento de vistas',practice:'drills',practiceName:'Leer la imagen'},
 {id:'acquisition',name:'Adquisición del plano',practice:'plane',practiceName:'Reconstruye el plano'},
 {id:'optimization',name:'Optimización de la imagen',practice:'fix',practiceName:'Corrige la imagen'}
];
const OF_KIND={plane:['acquisition'],find:['anatomy','acquisition'],predict:['orientation'],fixPlane:['acquisition'],fixKnob:['optimization']};
const OF_DRILL={view:'views',structure:'anatomy',maneuver:'orientation',knob:'optimization'};
// attempts: resolver records {kind?, id, score 0–100, at} (records without kind are «Reconstruye el plano») ·
// drills: drills.mjs stats {items:{'kind:id':{seen,correct}}}. Each competency: mean of its last 20 results.
export function competencies(attempts=[],drills=null,last=20){
 const by=Object.fromEntries(COMPETENCIES.map(c=>[c.id,[]]));
 for(const a of attempts){const kind=a.kind||'plane',k=kind==='fix'?(['depth','gain'].includes(a.error)?'fixKnob':'fixPlane'):kind;for(const c of OF_KIND[k]||[])by[c].push({score:a.score,item:a.item||a.id,at:a.at||0})}
 for(const [key,it] of Object.entries(drills?.items||{})){const c=OF_DRILL[key.split(':')[0]];if(!c||!it.seen)continue;by[c].push({score:100*it.correct/it.seen,item:key,at:it.last||0,weight:it.seen})}
 return COMPETENCIES.map(c=>{const r=by[c.id].sort((a,b)=>a.at-b.at).slice(-last);const w=r.reduce((s,x)=>s+(x.weight||1),0);
  const pct=w?Math.round(r.reduce((s,x)=>s+x.score*(x.weight||1),0)/w):null;
  const items={};for(const x of r){(items[x.item]??=[]).push(x.score)}
  const weakest=Object.entries(items).map(([item,s])=>({item,mean:s.reduce((a,b)=>a+b,0)/s.length,n:s.length})).sort((a,b)=>a.mean-b.mean)[0]||null;
  return {...c,pct,n:r.length,weakest}});
}
// next practice: the weakest competency with data, else one never tried, else the plane reconstruction
export function recommend(comps){
 const tried=comps.filter(c=>c.n>0).sort((a,b)=>a.pct-b.pct),untried=comps.filter(c=>!c.n);
 const c=tried.length&&tried[0].pct<80?tried[0]:untried[0]||tried[0]||comps.find(x=>x.id==='acquisition');
 const item=c?.weakest&&c.weakest.mean<70?itemName(c.weakest.item):null;
 return {competency:c.id,name:c.name,practice:c.practice,practiceName:c.practiceName,item,reason:c.n?`${c.pct} % en tus últimos ${c.n} intentos`:'Todavía sin intentos'};
}
// readable name of an item key (registry entry, drills key or view id)
export function itemName(key){if(!key)return null;const fix=FIX_ERRORS.find(e=>e.id===key);if(fix)return fix.name;if(ANATOMY_BY_ID[key])return ANATOMY_BY_ID[key].name;if(VIEW_INFO[key])return VIEW_INFO[key].name;const [k,v]=String(key).split(':');
 if(k==='structure')return tissueName(+v)||v;if(VIEW_INFO[v])return VIEW_INFO[v].name;return v||k}

// ---------------------------------------------------------------- F · unknown congenital case: is the evidence enough?
// visited: teaching views reached during the case (agreement ≥ 70) · best: the lesion's best views (chd-data.mjs). A right
// answer counts fully only when the person looked where the lesion shows (one of its best views) from enough windows
// (three to call a heart normal, two otherwise): a lucky guess without the views is reported as such.
export function caseEvidence(visited,best,isNormal=false){
 const seen=[...new Set(visited)],key=best.filter(v=>seen.includes(v)),windows=new Set(seen.map(v=>VIEW_INFO[v]?.window).filter(Boolean)),need=isNormal?3:2;
 const missing=[];if(!key.length)missing.push(best[0]);if(windows.size<need)missing.push(`${need-windows.size} ventana${need-windows.size>1?'s':''} más`);
 return {sufficient:key.length>0&&windows.size>=need,key,windows:windows.size,need,missing};
}
