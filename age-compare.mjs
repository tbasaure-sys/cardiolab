// Comparación entre edades (CardioLab 2.0, parte VII): two patients side by side, the same teaching view, each with its
// own acoustic settings (transducer frequency, depth, heart rate), the echo images drawn at ONE common scale so the sizes
// can be compared. Only what the model really changes with age is listed (audited in patient.mjs and thorax-fit.mjs):
//  · body scale k: the adult atlas heart scaled by √(BSA / BSA of the atlas) — the same anatomy, scaled, not a validated
//    paediatric heart;
//  · thorax fitted to the heart (thorax-fit.mjs): the chest closes in around the heart toward the newborn cardiothoracic
//    ratio (Edwards 1981);
//  · thymus filling its bed (full in the first year, gone by six years in this model);
//  · heart rate and transducer frequency of the preset; the depth of each view is its atlas depth × k.
// Pure parts here (tested in tests/age-compare.test.mjs); app.mjs renders the stills with a second, short-lived engine.
import {PATIENTS,PATIENT_BY_ID,bodyScale,bsaHaycock,ageYears} from './patient.mjs';
import {bodyFor,ctrTarget} from './thorax-fit.mjs';

const num=(v,d=1)=>v.toFixed(d).replace('.',',');
// what the model uses for one patient (depthAtlas: the view's depth in atlas metres)
export function patientFacts(p,depthAtlas=null){
 const age=ageYears(p),k=bodyScale(p),body=bodyFor(age);
 return {id:p.id,name:p.name,age:p.age,weight:p.weight,height:p.height,bsa:bsaHaycock(p.weight,p.height),k,hr:p.hr,freq:p.freq,
  fit:body.fit,thymus:body.thymus,key:body.key,ctr:ctrTarget(age),depthCm:depthAtlas!=null?depthAtlas*k*100:null};
}
// one scale for both images: pixels per physical metre so the deeper sector fills the canvas height
export function commonScale(depthsCm,height,margin=36){const d=Math.max(...depthsCm)/100;return d>0?(height-margin)/d:1}
// the differences that exist in the model, in words (a → b)
export function whatChanges(a,b){
 const out=[];
 if(a.k!==b.k)out.push(`Tamaño del corazón: ${num(b.k/a.k,2)}× (atlas × ${num(a.k,2)} → × ${num(b.k,2)}; misma anatomía escalada por superficie corporal)`);
 if(a.depthCm!=null&&b.depthCm!=null&&Math.abs(a.depthCm-b.depthCm)>=.1)out.push(`Profundidad de la vista: ${num(a.depthCm)} → ${num(b.depthCm)} cm`);
 if(a.freq!==b.freq)out.push(`Frecuencia del transductor: ${a.freq} → ${b.freq} MHz (más alta penetra menos y resuelve más)`);
 if(a.hr!==b.hr)out.push(`Frecuencia cardíaca: ${a.hr} → ${b.hr} lpm`);
 if(a.fit!==b.fit)out.push(`Tórax más ceñido al corazón en ${a.fit<b.fit?a.name:b.name} (índice cardiotorácico objetivo ${Math.round(a.ctr*100)} → ${Math.round(b.ctr*100)} %)`);
 if(a.thymus!==b.thymus)out.push(`Timo: ${Math.round(a.thymus*100)} → ${Math.round(b.thymus*100)} % de su lecho`);
 return out;
}
export const AGE_LIMITS='El corazón de todos los pacientes es el mismo atlas adulto escalado: las proporciones entre cavidades, la posición neonatal y la geometría de los grandes vasos no cambian con la edad en este modelo. No es anatomía pediátrica validada.';
export const DEFAULT_PAIR=['neonate','child'];
export {PATIENTS,PATIENT_BY_ID};

// ---------------------------------------------------------------- the comparison view (DOM)
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
// api: {ageStill(p,viewId,which,w,h,pxPerMetre), ageViewDepth(p,viewId), ageClose(), patient(), views:[[id,name]]}
export function mountAgeCompare(host,api){
 host.innerHTML=`<div class="ag-head"><div><span class="eyebrow">COMPARAR EDADES</span><h2>Misma vista, dos pacientes</h2></div><button class="ex-icon" id="ag-close" aria-label="Cerrar la comparación">×</button></div>
 <div class="ag-controls"><label>Vista <select id="ag-view">${api.views.map(([id,n])=>`<option value="${id}">${esc(n)}</option>`).join('')}</select></label>
  <label>Fase <select id="ag-phase"><option value="ed">Telediástole</option><option value="es">Telesístole</option></select></label>
  <button id="ag-go" class="ex-primary">Comparar</button></div>
 <div class="ag-cols">${[0,1].map(i=>`<section class="ag-col"><select id="ag-p${i}" aria-label="Paciente ${i+1}">${PATIENTS.map(p=>`<option value="${p.id}">${esc(p.name)} · ${esc(p.age)}</option>`).join('')}</select>
  <canvas id="ag-c${i}" width="440" height="330" aria-label="Ecografía simulada del paciente ${i+1}"></canvas><dl id="ag-f${i}" class="ag-facts"></dl></section>`).join('')}</div>
 <div class="ag-diff"><h3>Qué cambia en el modelo</h3><ul id="ag-changes"></ul><p class="micro">Las dos imágenes están a la misma escala (barra de 1 cm): el tamaño relativo es real dentro del modelo. Cada paciente conserva su frecuencia cardíaca, su frecuencia de transductor y su profundidad; ganancia, TGC y rango dinámico son los de la consola.</p><p class="micro warn">${esc(AGE_LIMITS)}</p></div>`;
 const $=id=>host.querySelector('#'+id);let seq=0;
 $('ag-p0').value=DEFAULT_PAIR[0];$('ag-p1').value=DEFAULT_PAIR[1];
 const facts=(f,ph)=>`<dt>SC</dt><dd>${num(f.bsa,2)} m² · ${String(f.weight).replace('.',',')} kg</dd><dt>Escala</dt><dd>atlas × ${num(f.k,2)}</dd><dt>FC</dt><dd>${f.hr} lpm${ph!=null?` · fase ${Math.round(ph*100)} %`:''}</dd><dt>Transductor</dt><dd>${f.freq} MHz</dd><dt>Profundidad</dt><dd>${f.depthCm!=null?num(f.depthCm)+' cm':'—'}</dd><dt>Tórax</dt><dd>ICT objetivo ${Math.round(f.ctr*100)} % · timo ${Math.round(f.thymus*100)} %</dd>`;
 function scaleBar(c,pxPerMetre){const g=c.getContext('2d'),L=pxPerMetre*.01,x=c.width-L-14,y=c.height-12;g.strokeStyle='#ffd166';g.lineWidth=2;g.beginPath();g.moveTo(x,y);g.lineTo(x+L,y);g.moveTo(x,y-4);g.lineTo(x,y+4);g.moveTo(x+L,y-4);g.lineTo(x+L,y+4);g.stroke();g.fillStyle='#ffd166';g.font='11px system-ui';g.fillText('1 cm',x,y-7)}
 async function run(){const my=++seq,view=$('ag-view').value,which=$('ag-phase').value,P=[0,1].map(i=>PATIENT_BY_ID[$('ag-p'+i).value]);
  const F=P.map(p=>patientFacts(p,api.ageViewDepth(p,view))),H=$('ag-c0').height,s=commonScale(F.map(f=>f.depthCm||10),H);
  $('ag-changes').innerHTML=(whatChanges(F[0],F[1]).map(t=>`<li>${esc(t)}</li>`).join(''))||'<li>Mismo paciente: nada cambia.</li>';
  for(let i=0;i<2;i++){$('ag-f'+i).innerHTML=facts(F[i]);const g=$('ag-c'+i).getContext('2d');g.fillStyle='#05080b';g.fillRect(0,0,999,999);g.fillStyle='#8aa';g.font='13px system-ui';g.fillText('Generando…',16,24)}
  $('ag-go').disabled=true;
  try{for(let i=0;i<2;i++){const r=await api.ageStill(P[i],view,which,$('ag-c0').width,H,s);if(my!==seq)return;const c=$('ag-c'+i),g=c.getContext('2d');g.fillStyle='#05080b';g.fillRect(0,0,c.width,c.height);
    if(r){g.drawImage(r.canvas,0,0);scaleBar(c,s);$('ag-f'+i).innerHTML=facts(F[i],r.phase)}else{g.fillStyle='#8aa';g.fillText('Vista no disponible',16,24)}}}
  catch(e){for(let i=0;i<2;i++){const g=$('ag-c'+i).getContext('2d');g.fillStyle='#f4a261';g.fillText('No se pudo generar la imagen',16,44)}}
  finally{if(my===seq)$('ag-go').disabled=false}}
 function open(viewId){host.hidden=false;if(viewId&&api.views.some(([id])=>id===viewId))$('ag-view').value=viewId;const cur=api.patient()?.id;if(cur&&cur!==$('ag-p0').value&&cur!==$('ag-p1').value)$('ag-p1').value=cur;run();$('ag-close').focus()}
 function close(){host.hidden=true;seq++;api.ageClose()}
 $('ag-go').onclick=run;$('ag-close').onclick=close;for(const id of ['ag-p0','ag-p1','ag-view','ag-phase'])$(id).onchange=run;
 host.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
 return {open,close,get open_(){return !host.hidden}};
}
