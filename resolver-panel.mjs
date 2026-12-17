// Modo Resolver: what the person can do without help. The heart, the structure names and the contours are hidden
// (app setImageOnly) while a challenge runs; the answer is shown only after it is given.
// «Reconstruye el plano»: only a target echo image is shown; the person moves the probe until the image matches, then the
// two planes are compared in 3D (angle, offset of the plane, marker side, landmarks missing). Agreement inside the simulator
// is the planeAgreement score of views.mjs: a measure of performance in the model, not a certification of clinical skill.
import {VIEW_INFO,planeAgreement} from './views.mjs';
import {BODY} from './geometry.mjs';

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

export function mountResolver(api){
 const host=api.host;let run=null,data=load();
 host.innerHTML=`<div class="rs-head"><span class="eyebrow">RESOLVER</span><h2>Demuestra lo que sabes</h2><p class="micro">Sin corazón, sin nombres y sin contornos mientras resuelves. La puntuación mide la coincidencia dentro del simulador, no certifica competencia clínica.</p></div>
 <section class="rs-card"><h3>Reconstruye el plano</h3><p>Te mostramos solo una ecografía. Mueve la sonda hasta obtener la misma imagen y compara los dos planos en 3D.</p>
  <div class="rs-target" hidden><canvas width="320" height="240" aria-label="Imagen objetivo"></canvas><p class="micro rs-hint"></p></div>
  <div class="rs-actions"><button class="rs-start">Nuevo objetivo</button><button class="rs-check" disabled>Comprobar</button><button class="rs-reveal" disabled>Ver la respuesta</button></div>
  <div class="rs-result" aria-live="polite"></div></section>
 <section class="rs-card"><h3>Más desafíos</h3><div class="rs-links">
  <button data-panel="coach">Encuentra la vista (Entrenador)</button><button data-panel="drills">Identifica estructuras (Leer la imagen)</button><button data-panel="chd">Cardiopatía desconocida</button><button data-panel="funcion">Función: paciente sorpresa</button></div></section>
 <p class="micro rs-progress"></p>`;
 const q=s=>host.querySelector(s),canvas=q('.rs-target canvas');
 for(const b of host.querySelectorAll('[data-panel]'))b.onclick=()=>api.showPanel(b.dataset.panel);
 function progress(){const a=data.attempts.slice(-20);q('.rs-progress').textContent=a.length?`Últimos ${a.length} intentos · media ${Math.round(a.reduce((s,x)=>s+x.score,0)/a.length)} % · sin ayuda: ${a.filter(x=>!x.revealed).length}`:''}
 async function start(){const targets=api.views();if(!targets)return;const pool=PLANE_POOL.filter(id=>targets[id]&&id!==run?.id),id=pool[Math.floor(Math.random()*pool.length)],t=targets[id];
  run={id,t,t0:performance.now(),checked:false,revealed:false};api.imageOnly(true);api.setTarget(null);
  q('.rs-target').hidden=false;q('.rs-hint').textContent=`Ventana sugerida: ${{plax:'paraesternal',psax:'paraesternal',apical:'apical',subcostal:'subcostal',ssn:'supraesternal'}[VIEW_INFO[id].window]} · profundidad ${(t.depth*BODY.k*100).toFixed(0)} cm`;
  q('.rs-result').textContent='';q('.rs-check').disabled=false;q('.rs-reveal').disabled=false;
  const g=canvas.getContext('2d');g.fillStyle='#05080b';g.fillRect(0,0,canvas.width,canvas.height);g.fillStyle='#8aa';g.font='13px system-ui';g.fillText('Generando la imagen objetivo…',16,24);
  try{const still=await api.still(t,api.ySign(VIEW_INFO[id].window),canvas.width,canvas.height);if(run?.id===id){g.fillStyle='#05080b';g.fillRect(0,0,canvas.width,canvas.height);g.drawImage(still,0,0)}}catch{g.fillText('No se pudo generar la imagen',16,44)}
  api.status('Resolver · reproduce la imagen objetivo con la sonda')}
 function check(){if(!run)return;const pose=api.pose();if(!pose)return;const a=planeAgreement(pose,run.t),g=gradePlane(a),secs=Math.round((performance.now()-run.t0)/1000);
  run.checked=true;data.attempts.push({id:run.id,score:a.score,secs,revealed:run.revealed,at:Date.now()});data.attempts=data.attempts.slice(-200);save(data);progress();
  q('.rs-result').innerHTML=`<p class="rs-score lv-${g.level}"><b>${g.score} %</b> · ${g.level} · ${secs} s</p>${g.tips.map(t=>`<p>${t}</p>`).join('')}${g.missing.length?`<p class="micro">Faltan en tu corte: ${g.missing.join(', ')}</p>`:''}<p class="micro">Pulsa «Ver la respuesta» para comparar los dos planos en 3D.</p>`}
 function reveal(){if(!run)return;run.revealed=true;api.reveal();api.setTarget(run.t);q('.rs-result').insertAdjacentHTML('beforeend',`<p><b>Era: ${VIEW_INFO[run.id].name}.</b> El plano objetivo aparece discontinuo en naranja sobre el corazón; el tuyo, en verde.</p>`);q('.rs-reveal').disabled=true}
 q('.rs-start').onclick=start;q('.rs-check').onclick=check;q('.rs-reveal').onclick=reveal;progress();
 return {onSlice(){},leave(){if(run&&!run.revealed){api.setTarget(null)}},get run(){return run&&{id:run.id,checked:run.checked,revealed:run.revealed}},start,check,reveal};
}
