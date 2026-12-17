// Congenital heart disease mode: explore a lesion with guided views, or scan a blinded case and commit a diagnosis.
import {VARIANTS,VARIANT_BY_ID} from './chd-data.mjs';
import {VIEW_INFO,solveState,planeAgreement} from './views.mjs';
import {caseEvidence} from './challenge-engine.mjs';
import {physical} from './geometry.mjs';

const KEY='cardiolab.echo.cases.v1';
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

export function mountCHD(api){
 // api: {host, views, engine, state(), apply(state,{animate}), status(text), onVariant(spec, reveal)}
 const host=api.host;let stats={seen:0,correct:0};try{stats={...stats,...JSON.parse(localStorage.getItem(KEY)||'{}')}}catch{}
 let mode='explore',active=VARIANT_BY_ID.normal,activeParams={},caseVariant=null,caseScale=1,answered=false,busy=false,queued=null,visited=[];
 const groups=[...new Set(VARIANTS.map(v=>v.group))];
 host.innerHTML=`<span class="eyebrow">CARDIOPATÍAS</span><h1>Lesiones en el mismo corazón</h1>
 <p class="lead">Las lesiones se modelan dentro del volumen acústico: aparecen en la imagen eco simulada, en el plano exacto donde estén. El atlas 3D sigue mostrando la anatomía normal.</p>
 <div class="seg" role="tablist"><button id="chd-mode-explore" class="active" role="tab">Explorar</button><button id="chd-mode-study" role="tab">Estudio por gravedad</button><button id="chd-mode-case" role="tab">Caso incógnito</button><button id="chd-mode-exam" role="tab">Estudio con informe</button></div>
 <section id="chd-explore"><label class="field"><span>Lesión</span><select id="chd-variant">${groups.map(g=>`<optgroup label="${g}">${VARIANTS.filter(v=>v.group===g).map(v=>`<option value="${v.id}">${esc(v.name)}</option>`).join('')}</optgroup>`).join('')}</select></label>
  <div id="chd-size-row" class="field" hidden><span>Tamaño</span><input id="chd-size" type="range" min="0.6" max="1.6" step="0.1" value="1"><output id="chd-size-out">1,0×</output></div>
  <article id="chd-card" class="chd-card"></article></section>
 <section id="chd-study" hidden></section><section id="chd-exam" hidden></section>
 <section id="chd-case" hidden><p class="micro">Se carga una anatomía al azar (puede ser normal). Explora con las vistas que consideres y responde.</p>
  <button id="chd-new" class="primary">Nuevo caso</button><div id="chd-answer" hidden><label class="field"><span>Tu diagnóstico</span><select id="chd-guess">${VARIANTS.map(v=>`<option value="${v.id}">${esc(v.name)}</option>`).join('')}</select></label><button id="chd-submit">Responder</button></div>
  <div id="chd-feedback" aria-live="polite"></div><p class="micro" id="chd-stats"></p></section>`;
 const $=id=>host.querySelector('#'+id);
 function card(v){
  const sizeable=v.params&&('radius' in v.params||'mm' in v.params);
  return `<h2>${esc(v.name)}</h2><p>${esc(v.teach)}</p>${v.look?`<h3>Qué buscar</h3><ul>${v.look.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}${v.pitfall?`<p class="pitfall">${esc(v.pitfall)}</p>`:''}
  ${v.id!=='normal'&&mode==='explore'?`<div class="chd-compare"><button data-compare>Comparar con el corazón normal en este plano</button><div class="chd-pair" hidden><figure><canvas width="320" height="240"></canvas><figcaption>Normal</figcaption></figure><figure><canvas width="320" height="240"></canvas><figcaption>${esc(v.short||v.name)} · diferencias en ámbar</figcaption></figure></div><p class="micro chd-compare-note"></p></div>`:''}<h3>Mejores vistas</h3><div class="chd-views">${v.views.map(id=>`<button data-go="${id}">${esc(VIEW_INFO[id]?.name||id)}</button>`).join('')}</div>${v.doppler?`<h3>Doppler color</h3><p>${esc(v.doppler)}</p>${v.id!=='normal'&&v.id!=='effusion'&&v.id!=='rvh'?`<button class="primary" data-color="${v.id}" data-view="${v.views[0]}">Ver la lesión con Doppler color</button>`:''}${['vsdpm','vsdm','pda','coarct','lvh','ebstein'].includes(v.id)?` <button data-cw="${v.id}" data-view="${v.views[0]}">Medir con Doppler continuo</button>`:''}`:''}`;
 }
 // same plane, same settings and phase (telediástole): the normal heart and the lesion side by side. The variant is switched
 // to normal for one still and restored; the live image may show the normal heart for that moment.
 async function compare(root){const btn=root.querySelector('[data-compare]'),pair=root.querySelector('.chd-pair'),note=root.querySelector('.chd-compare-note');if(!btn||!api.still)return;
  await settle();const v=active,params=activeParams;if(v.id==='normal')return;btn.disabled=true;note.textContent='Generando las dos imágenes…';
  let busyDone;busy=new Promise(r=>busyDone=r);
  try{const [cn,cl]=pair.querySelectorAll('canvas'),w=cn.width,h=cn.height;const lesion=await api.still(w,h);
   await api.engine.setVariant({id:'normal'});const normal=await api.still(w,h);await api.engine.setVariant({id:v.id,params});
   if(!lesion||!normal){note.textContent='Coloca la sonda en un plano primero.';return}
   const gn=cn.getContext('2d'),gl=cl.getContext('2d');gn.drawImage(normal,0,0);gl.drawImage(lesion,0,0);pair.hidden=false;
   // amber: where the two images differ (grown by one pixel so a small defect is visible)
   const A=gn.getImageData(0,0,w,h).data,L=gl.getImageData(0,0,w,h),D=L.data,diff=new Uint8Array(w*h);let n=0;
   for(let i=0;i<w*h;i++)if(Math.abs(A[i*4]-D[i*4])>28){diff[i]=1;n++}
   for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x;if(diff[i]||diff[i-1]||diff[i+1]||diff[i-w]||diff[i+w]){D[i*4]=Math.min(255,D[i*4]*.4+255*.6);D[i*4+1]=Math.min(255,D[i*4+1]*.4+209*.6);D[i*4+2]=D[i*4+2]*.4+102*.6}}
   gl.putImageData(L,0,0);
   note.textContent=n?'Mismo plano, mismos ajustes y misma fase (telediástole). En ámbar, dónde cambia la imagen con la lesión. Mueve la sonda y vuelve a comparar.':'En este plano las dos imágenes son iguales: la lesión no lo cruza. Prueba una de las mejores vistas.'}
  catch{note.textContent='No se pudo generar la comparación.'}
  finally{busy=false;busyDone();api.onVariant({id:v.id,params},true);btn.disabled=false;btn.textContent='Volver a comparar en este plano'}}
 function bindGo(root){root.querySelectorAll('[data-compare]').forEach(b=>b.onclick=()=>compare(root));root.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>go(b.dataset.go));root.querySelectorAll('[data-color]').forEach(b=>b.onclick=async()=>{await settle();await go(b.dataset.view);setTimeout(()=>api.colorOnLesion?.(b.dataset.color),1250)});root.querySelectorAll('[data-cw]').forEach(b=>b.onclick=async()=>{await settle();api.cwOnLesion?.(b.dataset.cw)})}
 async function settle(){while(busy)await busy}
 async function go(viewId){const target=api.views[viewId];if(!target)return;api.status('Llevando la sonda a '+VIEW_INFO[viewId].short+'…');await new Promise(r=>setTimeout(r,20));
  const s=api.state(),preset={plax:'plax',psax:'psax',apical:'apical',subcostal:'subcostal',ssn:'ssn'}[VIEW_INFO[viewId].window];
  const sol=solveState(target,preset);api.apply({...sol.state,depth:physical(target.depth),mode:'echo'},{animate:true});}
 async function load(v,{reveal=true,scale=1}={}){
  // a request made while another variant is loading is kept (the latest wins), never dropped
  if(busy){queued=[v,{reveal,scale}];return busy}
  active=v;api.status('Aplicando anatomía…');
  const params={};if(v.params){for(const [k,val] of Object.entries(v.params))params[k]=typeof val==='number'&&k!=='lumen'?val*scale:val}activeParams=params;
  busy=(async()=>{await api.engine.setVariant({id:v.id,params});api.onVariant({id:v.id,params},reveal);api.status(reveal?v.name:'Caso cargado · explora')})();
  await busy;busy=false;if(queued){const q=queued;queued=null;return load(...q)}
 }
 function showExplore(){const v=VARIANT_BY_ID[$('chd-variant').value];$('chd-card').innerHTML=card(v);bindGo($('chd-card'));$('chd-size-row').hidden=!(v.params&&('radius' in v.params||'mm' in v.params));}
 $('chd-variant').onchange=()=>{$('chd-size').value=1;$('chd-size-out').textContent='1,0×';showExplore();load(VARIANT_BY_ID[$('chd-variant').value])};
 $('chd-size').oninput=()=>{$('chd-size-out').textContent=`${Number($('chd-size').value).toFixed(1).replace('.',',')}×`};
 $('chd-size').onchange=()=>load(VARIANT_BY_ID[$('chd-variant').value],{scale:Number($('chd-size').value)});
 function setMode(m){const was=mode;mode=m;for(const k of ['explore','study','case','exam']){$('chd-mode-'+k).classList.toggle('active',m===k);$('chd-'+k).hidden=m!==k}
  if(was==='study'&&m!=='study')api.study?.()?.leave();if(was==='exam'&&m!=='exam')api.exam?.()?.leave();
  if(m==='explore'){caseVariant=null;load(VARIANT_BY_ID[$('chd-variant').value])}else if(m==='study'){caseVariant=null;api.study?.()?.enter()}else if(m==='exam'){caseVariant=null;api.exam?.()?.enter()}else{$('chd-feedback').innerHTML='';$('chd-answer').hidden=true;load(VARIANT_BY_ID.normal,{reveal:false})}}
 $('chd-mode-explore').onclick=()=>setMode('explore');$('chd-mode-study').onclick=()=>setMode('study');$('chd-mode-case').onclick=()=>setMode('case');$('chd-mode-exam').onclick=()=>setMode('exam');
 function updateStats(){$('chd-stats').textContent=stats.seen?`Aciertos: ${stats.correct} de ${stats.seen} casos · con evidencia suficiente: ${stats.supported||0}`:''}
 function evidenceNote(ev){const names=ev.key.map(id=>VIEW_INFO[id]?.short||id);return `<p class="micro">Vistas recorridas: ${visited.length?[...new Set(visited)].map(id=>VIEW_INFO[id]?.short||id).join(', '):'ninguna reconocible'} · ventanas: ${ev.windows} de ${ev.need} necesarias · vistas clave de esta anatomía: ${names.length?names.join(', '):'ninguna'}.${ev.sufficient?'':` Para sostener el diagnóstico faltó: ${ev.missing.map(m=>VIEW_INFO[m]?.name||m).join(' y ')}.`}</p>`}
 // views reached while a blinded case is open (agreement ≥ 70 with a teaching view)
 function onSlice(msg){if(mode!=='case'||!caseVariant||answered||!msg?.pose)return;let best=null;for(const [id,t] of Object.entries(api.views||{})){if(!VIEW_INFO[id])continue;const s=planeAgreement(msg.pose,t).score;if(!best||s>best.s)best={id,s}}if(best&&best.s>=70&&visited.at(-1)!==best.id)visited.push(best.id)}
 $('chd-new').onclick=async()=>{const pool=VARIANTS.filter(v=>v.id!==caseVariant?.id);caseVariant=pool[Math.floor(Math.random()*pool.length)];answered=false;$('chd-feedback').innerHTML='';$('chd-answer').hidden=false;$('chd-guess').value='normal';
  caseScale=.85+Math.random()*.4;visited=[];await load(caseVariant,{reveal:false,scale:caseScale});$('chd-feedback').innerHTML='<p class="micro">Caso listo. Recorre al menos una vista paraesternal, una apical y la subcostal antes de responder.</p>'};
 $('chd-submit').onclick=()=>{if(!caseVariant||answered)return;answered=true;const guess=$('chd-guess').value,ok=guess===caseVariant.id,ev=caseEvidence(visited,caseVariant.views,caseVariant.id==='normal');stats.seen++;if(ok)stats.correct++;if(ok&&ev.sufficient)stats.supported=(stats.supported||0)+1;try{localStorage.setItem(KEY,JSON.stringify(stats))}catch{}updateStats();
  $('chd-feedback').innerHTML=`<div class="result ${ok?'ok':'bad'}"><b>${ok?(ev.sufficient?'Correcto, con evidencia':'Acierto sin evidencia suficiente'):'No era eso'}</b> · era <b>${esc(caseVariant.name)}</b>.</div>${evidenceNote(ev)}${card(caseVariant)}`;bindGo($('chd-feedback'));api.onVariant({id:caseVariant.id},true)};
 showExplore();updateStats();
 return {host:$('chd-study'),examHost:$('chd-exam'),setMode,onSlice,get visited(){return [...visited]},enter(){if(mode==='explore')load(VARIANT_BY_ID[$('chd-variant').value]);else if(mode==='study')api.study?.()?.enter();else if(mode==='exam')api.exam?.()?.enter();else if(caseVariant)load(caseVariant,{reveal:answered,scale:caseScale})},leave(){if(mode==='study')api.study?.()?.leave();if(mode==='exam')api.exam?.()?.leave();api.engine.setVariant({id:'normal'});api.onVariant({id:'normal'},false)}};
}
