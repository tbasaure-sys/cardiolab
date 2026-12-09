// «Función sistólica»: a patient whose ventricles contract as well or as badly as chosen (or a blind one), one card per
// method with what it measures, how to acquire it and its limits, the measurement itself on the simulator (tracing on the
// frozen image, M-mode calliper, time calliper on the spectrum) and the comparison with what the model really does.
// Content and arithmetic: function-lab.mjs. The app gives: go(view), startTrace/undoTrace/finishTrace/cancelTrace,
// cine(±1), mKind(kind), cwMitral(), measures(), clearMeasures(), setFunction(spec), truth(), advect(points, from, to),
// sbp(), patientKey(), frames, status(text).
import {LV_LEVELS,RV_LEVELS,METHODS,FAMILIES,methodById,functionSpec,levelOf,isNormal,compute,verdict,ventricleTrace,polygonArea,dist,nearestLevel} from './function-lab.mjs';
import {VIEW_INFO} from './views.mjs';

const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const num=(v,d=0)=>v==null||!isFinite(v)?'—':v.toFixed(d).replace('.',',').replace('-','−');
const DEC={'%':0,mm:1,mL:1,'mmHg/s':0,ms:0,'cm²':1};
const WORD={bien:'coincide',cerca:'cerca',lejos:'lejos'};

export function mountFunctionLab(api){
 const host=api.host,S={lv:'normal',rv:'normal',mr:true,blind:false,revealed:true,guess:'',method:'fa'};
 const values={}; // method id → slot id → value
 let tracing=null,truth=null,truthKey='',truthBusy=false,shown={},strainTruth=null,seen=false;
 const patientKey=()=>`${api.patientKey()}|${S.lv}|${S.rv}|${S.mr}`;
 host.innerHTML=`<h2>Función sistólica</h2>
<p class="pr-note">Elige cómo se contraen los ventrículos del paciente (o pide uno sorpresa), mide con cada método y compara con lo que hace el modelo. Cada ficha dice qué mide el método, cómo se adquiere y dónde engaña.</p>
<section class="fn-patient"><h3>Paciente</h3>
<div class="field"><label for="fn-lv">Ventrículo izquierdo</label><select id="fn-lv">${LV_LEVELS.map(l=>`<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select></div>
<div class="field"><label for="fn-rv">Ventrículo derecho</label><select id="fn-rv">${RV_LEVELS.map(l=>`<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select></div>
<label class="check"><input id="fn-mr" type="checkbox" checked> Insuficiencia mitral leve (para medir dP/dt)</label>
<div class="fn-row"><button id="fn-blind" title="Un grado de función del VI elegido al azar y oculto: mide y decide">Paciente sorpresa</button><button id="fn-normal">Función normal</button></div>
<div id="fn-blindbox" class="fn-blind" hidden><div class="field"><label for="fn-guess">Tu impresión del VI</label><select id="fn-guess"><option value="">—</option>${LV_LEVELS.map(l=>`<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select></div><button id="fn-reveal">Revelar</button></div>
<p id="fn-state" class="pr-note" aria-live="polite"></p></section>
<section><h3>Método</h3><div class="field"><label for="fn-method">Qué medir</label><select id="fn-method">${Object.entries(FAMILIES).map(([f,F])=>`<optgroup label="${esc(F.name)}">${METHODS.filter(m=>m.family===f).map(m=>`<option value="${m.id}">${esc(m.short)} · ${esc(m.ventricle)}${m.theory?' · teoría':''}</option>`).join('')}</optgroup>`).join('')}</select></div>
<div id="fn-card"></div></section>
<section><h3>Tus medidas frente al modelo</h3><div id="fn-table"></div></section>`;
 const $=id=>host.querySelector('#'+id);
 const slotValue=(m,s)=>{if(s.kind==='m')return api.measures().mm?.[s.m]??null;if(s.kind==='time')return values[m.id]?.[s.id]??null;return values[s.shared||m.id]?.[s.id]??null};
 const valuesOf=m=>Object.fromEntries(m.slots.map(s=>[s.id,slotValue(m,s)]));
 const slotText=(s,v)=>{if(v==null)return '—';if(s.kind==='m')return `${num(v,1)} mm`;if(s.kind==='time')return `${num(v,0)} ms`;const t=v.trace;return s.shape==='line'?`${num(t.length*1000,1)} mm`:`${num(t.area*1e4,2)} cm²${s.shape==='ventricle'?` · eje ${num(t.length*1000,1)} mm`:''}`};

 function clearAll(){for(const k of Object.keys(values))delete values[k];shown={};strainTruth=null;truth=null;truthKey='';if(tracing){tracing=null;api.cancelTrace()}api.clearMeasures()}
 async function applyPatient(text){clearAll();seen=true;await api.setFunction(isNormal(S)&&!S.mr?null:functionSpec(S,api.sbp()));if(text)api.status(text);render()}
 async function needTruth(){const key=patientKey();if(truth&&truthKey===key)return truth;if(truthBusy)return null;truthBusy=true;renderTable();
  try{const t=await api.truth();if(patientKey()===key){truth=t;truthKey=key}}finally{truthBusy=false}return truth}

 // ---- the card of the chosen method
 function card(){const m=methodById(S.method),F=FAMILIES[m.family],list=(a,tag='ul')=>`<${tag}>${a.map(x=>`<li>${esc(x)}</li>`).join('')}</${tag}>`;
  $('fn-card').innerHTML=`<p class="fn-family"><b>${esc(F.name)}.</b> ${esc(F.text)}</p>
<h4>${esc(m.name)}</h4><p>${esc(m.measures)}</p>
<details open><summary>Cómo se adquiere</summary>${list(m.acquire,'ol')}</details>
<p class="fn-formula"><code>${esc(m.formula)}</code></p><p class="pr-note"><b>Referencia.</b> ${esc(m.normal)}</p>
<details><summary>Límites</summary>${list(m.limits)}</details><details><summary>Errores típicos</summary>${list(m.errors)}</details>
${m.model?`<p class="pr-note fn-model">${esc(m.model)}</p>`:''}
${m.theory?'':`<h4>Medir aquí</h4><div id="fn-slots"></div><div id="fn-result" aria-live="polite"></div>`}`;
  renderSlots()}
 function renderSlots(){const m=methodById(S.method),el=$('fn-slots');if(!el)return;
  el.innerHTML=m.slots.map(s=>{const v=slotValue(m,s),on=tracing&&tracing.slot===s.id&&tracing.method===(s.shared||m.id),view=VIEW_INFO[s.view]?.short||s.view;
   const act=s.kind==='trace'?(on?`<span class="fn-live">${tracing.n} punto${tracing.n===1?'':'s'}</span><button data-act="undo">Deshacer</button><button data-act="done">Terminar</button><button data-act="cancel">Cancelar</button>`:`<button data-act="trace" data-slot="${s.id}">${v?'Repetir':'Trazar'}</button>`)
    :s.kind==='m'?`<button data-act="m" data-slot="${s.id}">Medir en modo M</button>`:`<button data-act="cw">Doppler continuo</button><button data-act="time" data-slot="${s.id}">Tomar Δt</button>`;
   return `<div class="fn-slot${on?' on':''}"><div><b>${esc(s.label)}</b><span class="fn-val">${esc(slotText(s,v))}</span></div><div class="fn-acts"><button data-act="go" data-view="${s.view}" title="Ir a ${esc(VIEW_INFO[s.view]?.name||s.view)}">${esc(view)}</button>${act}</div>
${on?`<div class="fn-cine"><button data-act="prev" aria-label="Cuadro anterior">◀ cuadro</button><button data-act="next" aria-label="Cuadro siguiente">cuadro ▶</button><span>${esc(frameHint(s))}</span></div>`:''}</div>`}).join('')
   +(m.id==='dpdt'?'<p class="pr-note">Congela, pulsa en el espectro donde el borde de subida cruza 1 m/s y luego donde cruza 3 m/s (las dos guías), y pulsa «Tomar Δt».</p>':'')
   +(m.slots.some(s=>s.kind==='m')?'<p class="pr-note">Coloca la línea del modo M pulsando sobre la imagen; congela y marca dos puntos en la tira.</p>':'');
  renderResult()}
 const frameHint=s=>s.shape==='line'?'Marca dos puntos: centro del anillo mitral y endocardio del ápex.':s.phase==='ed'?'Fin de diástole: el cuadro del cierre mitral, con la cavidad más grande.':'Fin de sístole: el cuadro previo a la apertura mitral, con la cavidad más pequeña.';
 function renderResult(){const m=methodById(S.method),el=$('fn-result');if(!el)return;const r=compute(m.id,valuesOf(m));
  if(!r.ready){el.innerHTML=r.bad?`<p class="fn-bad">${esc(r.bad)}</p>`:`<p class="pr-note">${m.id==='simpson'?'Con los dos trazados de cuatro cámaras ya hay un resultado de un plano; con los de dos cámaras, el biplano.':`Faltan ${r.missing} medida${r.missing===1?'':'s'}.`}</p>`;renderTable();return}
  const t=shown[m.id]?comparison(m,r):null;
  el.innerHTML=`<p class="fn-main"><b>${esc(r.main.label)}</b> ${num(r.main.value,DEC[r.main.unit]??1)} ${esc(r.main.unit)}</p>${r.values.length?`<p class="fn-vals">${r.values.map(v=>`${esc(v.label)} ${num(v.value,DEC[v.unit]??1)} ${esc(v.unit)}`).join(' · ')}</p>`:''}
${t?t:`<button data-act="compare">Comparar con el modelo</button>`}`;renderTable()}

 // ---- comparison with the model
 const hidden=()=>S.blind&&!S.revealed;
 function truthOf(id){if(!truth)return null;const lv=levelOf(LV_LEVELS,S.lv);
  return {fa:{v:truth.fs!=null?truth.fs*100:null,u:'%',kind:'pct',ok:.05,near:.1},simpson:{v:truth.ef*100,u:'%',kind:'pct',ok:.05,near:.1},bala:{v:truth.ef*100,u:'%',kind:'pct',ok:.05,near:.1},
   mapse:{v:truth.mapse,u:'mm'},tapse:{v:truth.tapse,u:'mm'},fac:{v:truth.fac!=null?truth.fac*100:null,u:'%',kind:'pct',ok:.05,near:.1},dpdt:{v:S.mr?lv.dpdt:null,u:'mmHg/s',ok:.15,near:.3},
   gls:{v:strainTruth,u:'%',kind:'pct',ok:.03,near:.06}}[id]||null}
 function notes(m,r){const out=[],v=valuesOf(m);
  if(!truth)return out;
  for(const s of m.slots){const x=v[s.id];if(s.kind!=='trace'||!x||s.shape==='line')continue;const c=x.contraction??0;
   // the frame chosen, by how far the ventricle was along its contraction (0 = end-diastole, 1 = end-systole)
   if(s.phase==='ed'&&c>.1)out.push(`${s.label}: en ese cuadro el ventrículo ya llevaba un ${Math.round(c*100)} % de su contracción (o aún no había terminado de llenarse): no es el fin de diástole.`);
   if(s.phase==='es'&&c<.9)out.push(`${s.label}: en ese cuadro al ventrículo le faltaba un ${Math.round((1-c)*100)} % para su tamaño mínimo: no es el fin de sístole.`);
   if(x.view&&x.view.id!==s.view&&!(s.view==='a4cRV'&&x.view.id==='a4c'))out.push(`${s.label}: el plano se parecía más a ${VIEW_INFO[x.view.id]?.short||x.view.id} que a ${VIEW_INFO[s.view]?.short||s.view}.`)}
  if((m.id==='simpson'||m.id==='gls')&&truth.axis&&v.a4d){const L=v.a4d.trace.length*1000;if(L<.9*truth.axis)out.push(`Eje largo de ${num(L,1)} mm frente a ${num(truth.axis,1)} mm del modelo: el ápex está acortado o el trazado no llega al ápex.`)}
  if(m.id==='simpson'&&v.a4d&&v.a2d){const a=v.a4d.trace.length,b=v.a2d.trace.length;if(Math.abs(a-b)/Math.max(a,b)>.1)out.push('Los ejes largos de cuatro y dos cámaras difieren más de un 10 %: uno de los dos planos está acortado.')}
  if(m.id==='simpson'&&r.ready)out.push(`Volúmenes 3D del modelo: VTD ${num(truth.edv,1)} mL, VTS ${num(truth.esv,1)} mL. Los planos apicales no contienen el tracto de salida: es propio del método quedar algo por debajo del volumen completo.`);
  if(m.id==='fa'&&truth.dd!=null)out.push(`En la línea central del eje corto el modelo mide DdVI ${num(truth.dd,1)} mm y DsVI ${num(truth.ds,1)} mm.`);
  if(m.id==='bala')out.push('El modelo no es una bala perfecta: unos puntos de diferencia con el volumen real son propios del método.');
  if(m.id==='dpdt'&&v.dt!=null)out.push(`Un píxel de error en un intervalo de ${num(v.dt,0)} ms cambia mucho el resultado: por eso se sube el barrido.`);
  return out}
 function comparison(m,r){if(hidden())return '<p class="pr-note">Paciente sorpresa: el valor del modelo se muestra al revelar.</p>';
  if(!truth)return `<p class="pr-note">${truthBusy?'Calculando lo que hace el modelo…':'—'}</p>`;const t=truthOf(m.id);if(!t||t.v==null)return '<p class="pr-note">El modelo no tiene un valor para comparar en esta medida.</p>';
  const w=verdict(r.main.value,t.v,t),n=notes(m,r);
  return `<p class="fn-truth ${w}"><b>Modelo:</b> ${num(t.v,DEC[t.u]??1)} ${esc(t.u)} · tu medida ${esc(WORD[w])}</p>${n.length?`<ul class="fn-notes">${n.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}`}
 async function compare(id){shown[id]=true;renderResult();const t=await needTruth();if(!t)return;
  if(id==='gls'){const v=values.simpson||{};if(v.a4d&&v.a4s){const from=v.a4d.contraction,pts=await api.advect(v.a4d.world,from,1),len=p=>{let l=0;for(let i=1;i<p.length;i++)l+=Math.hypot(p[i][0]-p[i-1][0],p[i][1]-p[i-1][1],p[i][2]-p[i-1][2]);return l};strainTruth=(len(pts)-len(v.a4d.world))/len(v.a4d.world)*100}}
  renderResult()}
 function renderTable(){const el=$('fn-table');if(!el)return;const rows=METHODS.filter(m=>!m.theory).map(m=>{const r=compute(m.id,valuesOf(m));if(!r.ready)return null;const t=shown[m.id]&&truth&&!hidden()?truthOf(m.id):null,w=t&&t.v!=null?verdict(r.main.value,t.v,t):null;
   return `<tr><th scope="row">${esc(m.short)}</th><td>${num(r.main.value,DEC[r.main.unit]??1)} ${esc(r.main.unit)}</td><td>${t&&t.v!=null?`${num(t.v,DEC[t.u]??1)} ${esc(t.u)}`:'—'}</td><td class="${w||''}">${w?esc(WORD[w]):''}</td></tr>`}).filter(Boolean);
  el.innerHTML=rows.length?`<table class="fn-table"><thead><tr><th>Método</th><th>Tú</th><th>Modelo</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table><p class="pr-note">${truthBusy?'Calculando lo que hace el modelo…':'Los métodos no tienen por qué coincidir entre sí: miden cosas distintas del mismo ventrículo.'}</p>`:'<p class="pr-note">Aún no hay medidas completas.</p>'}

 // ---- patient
 function stateText(){const lv=levelOf(LV_LEVELS,S.lv),rv=levelOf(RV_LEVELS,S.rv);
  if(hidden())return 'Paciente sorpresa: la función del VI está oculta. Mide, anota tu impresión y revela.';
  const t=S.blind&&S.revealed?`Era: ${lv.name.toLowerCase()}. ${S.guess?(S.guess===S.lv?'Tu impresión coincide.':`Tu impresión fue «${levelOf(LV_LEVELS,S.guess).name.toLowerCase()}».`):''} `:'';
  return `${t}VI: ${lv.name.toLowerCase()} · VD: ${rv.name.toLowerCase()}${S.mr?' · con insuficiencia mitral leve':''}. Es un modelo docente: un solo número por ventrículo, sin alteraciones regionales.`}
 function render(){$('fn-lv').value=S.lv;$('fn-rv').value=S.rv;$('fn-mr').checked=S.mr;$('fn-lv').disabled=hidden();$('fn-blindbox').hidden=!hidden();$('fn-guess').value=S.guess;$('fn-state').textContent=stateText();$('fn-method').value=S.method;card();renderTable()}
 $('fn-lv').onchange=()=>{S.lv=$('fn-lv').value;S.blind=false;S.revealed=true;applyPatient(`Función del VI: ${levelOf(LV_LEVELS,S.lv).name.toLowerCase()}`)};
 $('fn-rv').onchange=()=>{S.rv=$('fn-rv').value;applyPatient(`Función del VD: ${levelOf(RV_LEVELS,S.rv).name.toLowerCase()}`)};
 $('fn-mr').onchange=()=>{S.mr=$('fn-mr').checked;applyPatient(S.mr?'Insuficiencia mitral leve añadida':'Sin insuficiencia mitral')};
 $('fn-blind').onclick=()=>{const pick=LV_LEVELS[Math.floor(Math.random()*LV_LEVELS.length)];S.lv=pick.id;S.blind=true;S.revealed=false;S.guess='';applyPatient('Paciente sorpresa: función del VI oculta')};
 $('fn-normal').onclick=()=>{S.lv='normal';S.rv='normal';S.blind=false;S.revealed=true;applyPatient('Función normal')};
 $('fn-guess').onchange=()=>{S.guess=$('fn-guess').value};
 $('fn-reveal').onclick=async()=>{S.revealed=true;render();await needTruth();render()};
 $('fn-method').onchange=()=>{if(tracing){tracing=null;api.cancelTrace()}S.method=$('fn-method').value;api.guides(S.method==='dpdt'?[1,3]:null);card()};
 // start the tracing of a slot; when it closes, the next empty tracing of the same view starts by itself (diastole → systole)
 function begin(m,slot){const owner=slot.shared||m.id;tracing={method:owner,slot:slot.id,n:0};
  api.startTrace({shape:slot.shape,label:slot.label,hint:frameHint(slot),cancelled:()=>{tracing=null;renderSlots()},done:r=>{const t=slot.shape==='line'?{length:dist(r.points[0],r.points[1])}:slot.shape==='area'?{area:polygonArea(r.points)}:ventricleTrace(r.points);tracing=null;
   if(!t||(slot.shape!=='line'&&!(t.area>0))){api.status('El trazado no encierra un área: repítelo');renderSlots();return}
   (values[owner]||(values[owner]={}))[slot.id]={trace:t,phase:r.phase,contraction:r.contraction,world:r.world,view:r.view};if(owner==='simpson')strainTruth=null;
   const next=S.method===m.id?m.slots.find(x=>x.kind==='trace'&&x.view===slot.view&&slotValue(m,x)==null):null;
   api.status(`${slot.label}: ${slotText(slot,values[owner][slot.id])}${next?` · ahora ${next.label}`:''}`);if(next)begin(m,next);else renderSlots()}});
  api.status(`${slot.label} · ${slot.shape==='line'?frameHint(slot):slot.shape==='ventricle'?'marca el endocardio de una inserción de la válvula a la otra pasando por el ápex; doble clic o «Terminar» cierra.':'marca el endocardio alrededor de la cavidad; doble clic o «Terminar» cierra.'}`);renderSlots()}
 host.addEventListener('click',e=>{const b=e.target.closest('button[data-act]');if(!b)return;const m=methodById(S.method),a=b.dataset.act,slot=m.slots.find(s=>s.id===b.dataset.slot);
  if(a==='go'){if(tracing){tracing=null;api.cancelTrace()}api.go(b.dataset.view);renderSlots();return}
  if(a==='trace'&&slot){begin(m,slot);return}
  if(a==='undo'){api.undoTrace();return}if(a==='done'){api.finishTrace();return}if(a==='cancel'){tracing=null;api.cancelTrace();renderSlots();return}
  if(a==='prev'||a==='next'){api.cine(a==='prev'?-1:1);return}
  if(a==='m'&&slot){api.mKind(slot.m);return}
  if(a==='cw'){api.cwMitral();return}
  if(a==='time'&&slot){const dt=api.measures().dt;if(dt==null){api.status('Marca dos puntos en el espectro: donde la subida cruza 1 m/s y donde cruza 3 m/s');return}(values[m.id]||(values[m.id]={}))[slot.id]=dt;renderSlots();return}
  if(a==='compare'){compare(m.id);return}});
 render();
 return {
  // the app calls this when a measurement, a tracing point or the patient changed
  update(){if(host.hidden)return;if(tracing){const n=api.tracePoints();if(n!==tracing.n){tracing.n=n;renderSlots()}return}renderSlots()},
  patientChanged(){if(!seen)return;clearAll();api.setFunction(isNormal(S)&&!S.mr?null:functionSpec(S,api.sbp()));if(!host.hidden)render()},
  enter(){if(!seen)applyPatient('');else render();api.guides(S.method==='dpdt'?[1,3]:null)},
  leave(){if(tracing){tracing=null;api.cancelTrace()}api.guides(null)},
  // another teaching panel opens: its exercises assume the normal heart, so the laboratory's patient is put away
  suspend(){if(!seen)return;seen=false;clearAll();api.setFunction(null)},
  state:()=>({...S,active:seen&&!(isNormal(S)&&!S.mr)}),
 };
}
