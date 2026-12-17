// Modo Resolver: what the person can do without help. The heart, the structure names and the contours are hidden
// (app setImageOnly) while a challenge runs; the answer is shown only after it is given.
// Challenges B–D (challenge-engine.mjs): find a structure, predict the next cut, fix the image; and «Tu progreso», the
// adaptive summary of real attempts here and in «Leer la imagen» (drills.mjs), with the next practice it suggests.
// «Reconstruye el plano»: only a target echo image is shown; the person moves the probe until the image matches, then the
// two planes are compared in 3D (angle, offset of the plane, marker side, landmarks missing). Agreement inside the simulator
// is the planeAgreement score of views.mjs: a measure of performance in the model, not a certification of clinical skill.
import {VIEW_INFO,planeAgreement,solveState,suggestManeuver} from './views.mjs';
import {BODY,physical,poseFromState} from './geometry.mjs';
import {ANATOMY_BY_ID,planeRelation,evidence} from './anatomy-registry.mjs';
import {FIND_POOL,gradeFind,PREDICT_POOL,predictOptions,FIX_ERRORS,diagnoseFix,competencies,recommend} from './challenge-engine.mjs';
import {stepBetween} from './sweep-engine.mjs';

const KEY='cardiolab.resolver.v1';
export const PLANE_POOL=['plax','psaxAV','psaxMV','psaxPM','a4c','a5c','a2c','a3c','sc4c','scSAX','scBicaval','ssn','plaxRVIn','plaxRVOut','a4cCS','ssnSAX'];
// verdict of one attempt (pure, tests/challenge-engine.test.mjs)
export function gradePlane(a){
 const missing=a.visible.filter(v=>!v.ok).map(v=>v.name),tips=[];
 if(a.flipped)tips.push('El marcador apunta al lado contrario: la imagen sale en espejo. Rota la sonda 180°.');
 if(a.angle>15)tips.push(`El plano está girado ${Math.round(a.angle)}° respecto del objetivo: corrige la rotación o la inclinación.`);
 if(a.offset>8)tips.push(`El plano pasa a ${Math.round(a.offset)} mm del centro del objetivo: desliza o inclina hacia él.`);
 if(a.beam>25)tips.push(`El haz entra con otra dirección (${Math.round(a.beam)}°): probablemente es otra ventana o el contacto está lejos.`);
 const level=a.score>=80?'excelente':a.score>=60?'bien':a.score>=35?'cerca':'lejos';
 return {score:a.score,level,missing,tips};
}
const load=()=>{try{return JSON.parse(localStorage.getItem(KEY))||{attempts:[]}}catch{return {attempts:[]}}};
const save=d=>{try{localStorage.setItem(KEY,JSON.stringify(d))}catch{}};

const DRILLS_KEY='cardiolab.echo.drills.v1';
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const pick=a=>a[Math.floor(Math.random()*a.length)];
const PRESET={plax:'plax',psax:'psax',apical:'apical',subcostal:'subcostal',ssn:'ssn'};
const TABS=[['plane','Reconstruye el plano'],['find','Busca la estructura'],['predict','Predice el corte'],['fix','Corrige la imagen'],['progress','Tu progreso']];

export function mountResolver(api){
 const host=api.host;let run=null,data=load(),tab='plane',task=null;
 host.innerHTML=`<div class="rs-head"><span class="eyebrow">RESOLVER</span><h2>Demuestra lo que sabes</h2><p class="micro">Sin corazón, sin nombres y sin contornos mientras resuelves. La puntuación mide la coincidencia dentro del simulador, no certifica competencia clínica.</p></div>
 <div class="rs-tabs" role="tablist">${TABS.map(([k,n])=>`<button role="tab" data-tab="${k}" aria-selected="${k===tab}">${n}</button>`).join('')}</div>
 <section class="rs-card" data-pane="plane"><h3>Reconstruye el plano</h3><p>Te mostramos solo una ecografía. Mueve la sonda hasta obtener la misma imagen y compara los dos planos en 3D.</p>
  <div class="rs-target" hidden><canvas width="320" height="240" aria-label="Imagen objetivo"></canvas><p class="micro rs-hint"></p></div>
  <div class="rs-actions"><button class="rs-start">Nuevo objetivo</button><button class="rs-check" disabled>Comprobar</button><button class="rs-reveal" disabled>Ver la respuesta</button></div>
  <div class="rs-result" aria-live="polite"></div></section>
 <section class="rs-card" data-pane="find" hidden><h3>Busca la estructura</h3><p>Partes de una vista; lleva la estructura pedida a la imagen. Cuenta la evidencia obtenida, el plano, el tiempo y las pistas.</p>
  <p class="rs-task" id="rs-find-task"></p><div class="rs-actions"><button id="rs-find-new">Nuevo reto</button><button id="rs-find-check" disabled>Comprobar</button><button id="rs-find-hint" disabled>Pista (−10)</button><button id="rs-find-show" disabled>Ver la solución</button></div>
  <div class="rs-result" id="rs-find-out" aria-live="polite"></div></section>
 <section class="rs-card" data-pane="predict" hidden><h3>Predice el siguiente corte</h3><p>Una vista y una maniobra de la sonda: ¿qué estructura aparece? Al responder se ejecuta el movimiento.</p>
  <p class="rs-task" id="rs-pred-task"></p><div class="rs-options" id="rs-pred-opts"></div><div class="rs-actions"><button id="rs-pred-new">Nueva pregunta</button><button id="rs-pred-again" disabled>Repetir el movimiento</button></div>
  <div class="rs-result" id="rs-pred-out" aria-live="polite"></div></section>
 <section class="rs-card" data-pane="fix" hidden><h3>Corrige la imagen</h3><p>La imagen tiene un error de adquisición simulado. Encuéntralo y corrígelo con la sonda o la consola.</p>
  <p class="rs-task" id="rs-fix-task"></p><div class="rs-actions"><button id="rs-fix-new">Nueva imagen</button><button id="rs-fix-check" disabled>Comprobar</button><button id="rs-fix-hint" disabled>Pista</button><button id="rs-fix-show" disabled>Ver la solución</button></div>
  <div class="rs-result" id="rs-fix-out" aria-live="polite"></div></section>
 <section class="rs-card" data-pane="progress" hidden><h3>Tu progreso</h3><div id="rs-comp"></div><div id="rs-next"></div>
  <p class="micro">Calculado con tus intentos guardados en este navegador (Resolver y «Leer la imagen»). Un porcentaje de coincidencia mide el rendimiento dentro del simulador; no certifica competencia clínica.</p></section>
 <section class="rs-card"><h3>Más desafíos</h3><div class="rs-links">
  <button data-panel="coach">Encuentra la vista (Entrenador)</button><button data-panel="drills">Identifica estructuras (Leer la imagen)</button><button data-panel="chd">Cardiopatía desconocida</button><button data-panel="funcion">Función: paciente sorpresa</button></div></section>
 <p class="micro rs-progress"></p>`;
 const q=s=>host.querySelector(s),canvas=q('.rs-target canvas');
 for(const b of host.querySelectorAll('[data-panel]'))b.onclick=()=>api.showPanel(b.dataset.panel);
 for(const b of host.querySelectorAll('[data-tab]'))b.onclick=()=>setTab(b.dataset.tab);
 function setTab(k){tab=k;for(const b of host.querySelectorAll('[data-tab]'))b.setAttribute('aria-selected',String(b.dataset.tab===k));for(const p of host.querySelectorAll('[data-pane]'))p.hidden=p.dataset.pane!==k;if(k==='progress')renderProgress()}
 function record(r){data.attempts.push({...r,at:Date.now()});data.attempts=data.attempts.slice(-300);save(data);progress()}
 function progress(){const a=data.attempts.filter(x=>!x.kind||x.kind==='plane').slice(-20);q('.rs-progress').textContent=a.length?`Reconstruye el plano · últimos ${a.length} intentos · media ${Math.round(a.reduce((s,x)=>s+x.score,0)/a.length)} % · sin ayuda: ${a.filter(x=>!x.revealed).length}`:''}
 // the probe at a teaching view (solved state, physical depth, neutral gain): works while the heart is hidden
 function stateOf(id){const t=api.views()?.[id];if(!t)return null;const sol=solveState(t,PRESET[VIEW_INFO[id].window]);return {...sol.state,depth:physical(t.depth),gain:1,mode:'echo'}}
 function place(id,{animate=false}={}){const st=stateOf(id);if(st)api.apply(st,{animate});return st}
 // ---------------------------------------------------------------- Reconstruye el plano
 async function start(){const targets=api.views();if(!targets)return;const pool=PLANE_POOL.filter(id=>targets[id]&&id!==run?.id),id=pool[Math.floor(Math.random()*pool.length)],t=targets[id];
  run={id,t,t0:performance.now(),checked:false,revealed:false};api.imageOnly(true);api.setTarget(null);
  q('.rs-target').hidden=false;q('.rs-hint').textContent=`Ventana sugerida: ${{plax:'paraesternal',psax:'paraesternal',apical:'apical',subcostal:'subcostal',ssn:'supraesternal'}[VIEW_INFO[id].window]} · profundidad ${(t.depth*BODY.k*100).toFixed(0)} cm`;
  q('.rs-result').textContent='';q('.rs-check').disabled=false;q('.rs-reveal').disabled=false;
  const g=canvas.getContext('2d');g.fillStyle='#05080b';g.fillRect(0,0,canvas.width,canvas.height);g.fillStyle='#8aa';g.font='13px system-ui';g.fillText('Generando la imagen objetivo…',16,24);
  try{const still=await api.still(t,api.ySign(VIEW_INFO[id].window),canvas.width,canvas.height);if(run?.id===id){g.fillStyle='#05080b';g.fillRect(0,0,canvas.width,canvas.height);g.drawImage(still,0,0)}}catch{g.fillText('No se pudo generar la imagen',16,44)}
  api.status('Resolver · reproduce la imagen objetivo con la sonda')}
 function check(){if(!run)return;const pose=api.pose();if(!pose)return;const a=planeAgreement(pose,run.t),g=gradePlane(a),secs=Math.round((performance.now()-run.t0)/1000);
  run.checked=true;record({kind:'plane',id:run.id,item:run.id,score:a.score,secs,revealed:run.revealed});
  q('.rs-result').innerHTML=`<p class="rs-score lv-${g.level}"><b>${g.score} %</b> · ${g.level} · ${secs} s</p>${g.tips.map(t=>`<p>${t}</p>`).join('')}${g.missing.length?`<p class="micro">Faltan en tu corte: ${g.missing.join(', ')}</p>`:''}<p class="micro">Pulsa «Ver la respuesta» para comparar los dos planos en 3D.</p>`}
 function reveal(){if(!run)return;run.revealed=true;api.reveal();api.setTarget(run.t);q('.rs-result').insertAdjacentHTML('beforeend',`<p><b>Era: ${VIEW_INFO[run.id].name}.</b> El plano objetivo aparece discontinuo en naranja sobre el corazón; el tuyo, en verde.</p>`);q('.rs-reveal').disabled=true}
 q('.rs-start').onclick=start;q('.rs-check').onclick=check;q('.rs-reveal').onclick=reveal;
 // ---------------------------------------------------------------- B · Busca la estructura
 function evidenceOf(entry){const pose=api.pose();if(!pose)return {level:0};const own=entry.meshIds.filter(id=>id<39),rel=own.length?planeRelation(api.positions(own),pose,api.bodyScale()):null,keys=api.contents()||new Map();
  const inSector=own.some(id=>keys.has('mesh:'+id))||(entry.valve&&keys.has('valve:'+entry.valve));const crosses=!!rel?.crosses||inSector;return {...evidence({crosses,inSector,acoustic:null}),distance:crosses?0:rel?.distance??null}}
 function newFind(){const pool=FIND_POOL.filter(f=>api.views()?.[f.goal]&&f.entry!==task?.f?.entry),f=pick(pool);if(!f)return;const e=ANATOMY_BY_ID[f.entry];
  api.imageOnly(true);api.setTarget(null);place(f.start);task={kind:'find',f,e,t0:performance.now(),aids:0,done:false};
  q('#rs-find-task').innerHTML=`Encuentra <b>${esc(e.name)}</b> partiendo de <b>${esc(VIEW_INFO[f.start].name)}</b>.`;q('#rs-find-out').innerHTML='';
  for(const id of ['check','hint','show'])q('#rs-find-'+id).disabled=false;api.status('Resolver · busca '+e.name)}
 function checkFind(){if(task?.kind!=='find')return;const pose=api.pose();if(!pose)return;const ev=evidenceOf(task.e),ag=planeAgreement(pose,api.views()[task.f.goal]),secs=Math.round((performance.now()-task.t0)/1000);
  const g=gradeFind({level:ev.level,agreement:ag.score,secs,aids:task.aids,flipped:ag.flipped});record({kind:'find',id:task.f.entry,item:task.f.entry,score:g.score,secs,aids:task.aids,found:g.found});
  q('#rs-find-out').innerHTML=`<p class="rs-score lv-${g.found?(g.score>=80?'excelente':'bien'):'lejos'}"><b>${g.score} %</b> · ${g.found?'encontrada':'no encontrada'} · ${secs} s</p><p class="micro">Evidencia: ${esc(ev.text)}${ev.distance?` · a ${ev.distance} mm del plano`:''} · plano frente a ${esc(VIEW_INFO[task.f.goal].short)}: ${ag.score} %</p>${g.notes.map(n=>`<p>${esc(n)}</p>`).join('')}`}
 function hintFind(){if(task?.kind!=='find')return;task.aids++;const s=suggestManeuver(api.state(),api.views()[task.f.goal]);q('#rs-find-out').innerHTML=`<p class="micro">Pista ${task.aids}: ${esc(s.text)}</p>`}
 function showFind(){if(task?.kind!=='find')return;task.aids+=3;api.reveal();place(task.f.goal,{animate:true});q('#rs-find-out').innerHTML=`<p><b>${esc(task.e.name)}</b> se estudia en ${esc(VIEW_INFO[task.f.goal].name)}.</p>${task.e.teaching?`<p class="micro">${esc(task.e.teaching)}</p>`:''}`;q('#rs-find-show').disabled=true}
 q('#rs-find-new').onclick=newFind;q('#rs-find-check').onclick=checkFind;q('#rs-find-hint').onclick=hintFind;q('#rs-find-show').onclick=showFind;
 // ---------------------------------------------------------------- C · Predice el siguiente corte
 function newPredict(){const pool=PREDICT_POOL.filter(p=>api.views()?.[p.from]&&api.views()?.[p.to]&&p!==task?.p),p=pick(pool);if(!p)return;
  api.imageOnly(true);api.setTarget(null);const a=place(p.from),b=stateOf(p.to),m=stepBetween(a,b);task={kind:'predict',p,a,b,answered:false};
  q('#rs-pred-task').innerHTML=`Estás en <b>${esc(VIEW_INFO[p.from].name)}</b>. Maniobra: <b>${esc(m.words.join('; ')||'ajuste fino')}</b>${m.pureAngles?' (sin mover el contacto)':` (desliza ${m.contact} mm)`}. ¿Qué estructura aparece?`;
  q('#rs-pred-opts').innerHTML=predictOptions(p).map(id=>`<button data-ans="${id}">${esc(ANATOMY_BY_ID[id].name)}</button>`).join('');q('#rs-pred-out').innerHTML='';q('#rs-pred-again').disabled=true;
  for(const b of host.querySelectorAll('[data-ans]'))b.onclick=()=>answerPredict(b.dataset.ans)}
 function answerPredict(id){if(task?.kind!=='predict'||task.answered)return;task.answered=true;const ok=id===task.p.answer,chosen=ANATOMY_BY_ID[id],right=ANATOMY_BY_ID[task.p.answer];
  record({kind:'predict',id:task.p.from+'>'+task.p.to,item:task.p.answer,score:ok?100:0});
  for(const b of host.querySelectorAll('[data-ans]')){b.disabled=true;b.classList.toggle('ok',b.dataset.ans===task.p.answer);b.classList.toggle('bad',b.dataset.ans===id&&!ok)}
  q('#rs-pred-out').innerHTML=`<p class="rs-score lv-${ok?'excelente':'lejos'}"><b>${ok?'Correcto':'No'}</b> · aparece ${esc(right.name)}.</p><p>${esc(task.p.why)}</p>${!ok&&chosen.mistake?`<p class="micro"><b>${esc(chosen.name)}:</b> ${esc(chosen.mistake)}</p>`:''}<p class="micro">Mira el corazón: el movimiento se está ejecutando.</p>`;
  api.reveal();api.apply(task.b,{animate:true});q('#rs-pred-again').disabled=false}
 q('#rs-pred-new').onclick=newPredict;q('#rs-pred-again').onclick=()=>{if(task?.kind!=='predict')return;api.apply(task.a);setTimeout(()=>api.apply(task.b,{animate:true}),700)};
 // ---------------------------------------------------------------- D · Corrige la imagen
 function newFix(){const err=pick(FIX_ERRORS.filter(e=>e.id!==task?.err?.id)),view=pick(err.views.filter(v=>api.views()?.[v]));if(!view)return;const ideal=stateOf(view);
  api.imageOnly(true);api.setTarget(null);api.apply(err.apply(ideal));task={kind:'fix',err,view,ideal,t0:performance.now(),aids:0};
  q('#rs-fix-task').innerHTML=`Objetivo: una <b>${esc(VIEW_INFO[view].name)}</b> correcta. Algo en la adquisición está mal.`;q('#rs-fix-out').innerHTML='';for(const id of ['check','hint','show'])q('#rs-fix-'+id).disabled=false}
 function checkFix(){if(task?.kind!=='fix')return;const pose=api.pose(),st=api.state();if(!pose)return;const ag=planeAgreement(pose,api.views()[task.view]),d=diagnoseFix({agreement:ag.score,flipped:ag.flipped,depthRatio:st.depth/task.ideal.depth,gain:st.gain});
  const secs=Math.round((performance.now()-task.t0)/1000),score=d.fixed?Math.max(20,100-task.aids*15):Math.round(Math.min(40,ag.score*.4));record({kind:'fix',id:task.err.id,error:task.err.id,item:task.err.id,score,secs,aids:task.aids});
  q('#rs-fix-out').innerHTML=`<p class="rs-score lv-${d.fixed?'excelente':'cerca'}"><b>${d.fixed?'Corregida':'Todavía no'}</b> · ${secs} s</p>${d.remaining.map(r=>`<p>${esc(r)}</p>`).join('')}${d.fixed?`<p class="micro">El error era: ${esc(task.err.name)}.</p>`:''}`}
 function hintFix(){if(task?.kind!=='fix')return;task.aids++;q('#rs-fix-out').innerHTML=`<p class="micro">Pista: ${esc(task.err.hint)}</p>`}
 function showFix(){if(task?.kind!=='fix')return;task.aids+=3;api.reveal();api.apply({...api.state(),gain:task.ideal.gain});api.apply(task.ideal,{animate:true});q('#rs-fix-out').innerHTML=`<p>El error era <b>${esc(task.err.name)}</b>. Así se ve corregida.</p>`;q('#rs-fix-show').disabled=true}
 q('#rs-fix-new').onclick=newFix;q('#rs-fix-check').onclick=checkFix;q('#rs-fix-hint').onclick=hintFix;q('#rs-fix-show').onclick=showFix;
 // ---------------------------------------------------------------- Tu progreso
 function renderProgress(){let drills=null;try{drills=JSON.parse(localStorage.getItem(DRILLS_KEY)||'null')}catch{}
  const comps=competencies(data.attempts,drills),next=recommend(comps);
  q('#rs-comp').innerHTML=comps.map(c=>`<div class="rs-comp"><span>${esc(c.name)}</span><span class="rs-bar"><i style="width:${c.pct??0}%"></i></span><b>${c.pct==null?'—':c.pct+' %'}</b></div>`).join('');
  q('#rs-next').innerHTML=`<p class="rs-next"><span class="eyebrow">PRÓXIMA PRÁCTICA RECOMENDADA</span><br><b>${esc(next.practiceName)}</b>${next.item?` · ${esc(next.item)}`:''} <small>(${esc(next.name)}: ${esc(next.reason)})</small></p><button id="rs-go-next">Empezar</button>`;
  q('#rs-go-next').onclick=()=>{if(next.practice==='drills'){api.showPanel('drills');return}setTab(next.practice);({plane:start,find:newFind,predict:newPredict,fix:newFix})[next.practice]?.()}}
 progress();
 return {onSlice(){},leave(){if(run&&!run.revealed){api.setTarget(null)}},get run(){return run&&{id:run.id,checked:run.checked,revealed:run.revealed}},get task(){return task&&{kind:task.kind,id:task.f?.entry||task.p?.answer||task.err?.id}},
  start,check,reveal,setTab,newFind,checkFind,hintFind,showFind,newPredict,answerPredict,newFix,checkFix,showFix,competencies:()=>competencies(data.attempts)};
}
