// «Protocolo ASE»: the standard views of the ASE 2024 guideline as a working list — how each is obtained, what it is for,
// what is acquired and measured there — with a button that takes the probe to it; and an anatomy finder: where a vessel
// is, what lies next to it, in which views it crosses the plane (computed on the atlas) and how to move to it from here.
import {ASE_VIEWS,ASE_CALCULATIONS,STATUS,ANATOMY,VEIN_NOTE} from './ase-protocol.mjs';
import {VIEW_INFO,markerClock,suggestManeuver} from './views.mjs';
import {meshInSector,boundingSphere,sphereReachable} from './scout.mjs';

const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const WINDOW_NAME={plax:'paraesternal',psax:'paraesternal',apical:'apical',subcostal:'subcostal',ssn:'supraesternal'};

// Which views show a structure: one of its meshes crosses the sector of the view (the same test as the labels of the 3D
// view; it says the plane cuts the structure, not that no shadow hides it). views: {id: pose}; meshes: [{name,
// positions, indices}]. Returns the ids, the standard teaching views first, in the order of `order`.
export function viewsShowing(meshNames,views,meshes,order=Object.keys(views)){
 const ms=meshes.filter(m=>meshNames.includes(m.name)).map(m=>m.sphere?m:{...m,sphere:boundingSphere(m.positions)});
 return order.filter(id=>{const v=views[id];if(!v)return false;const p={origin:v.origin,u:v.u,d:v.d,n:v.n,sector:v.sector||80,depth:v.depth};return ms.some(m=>sphereReachable(m.sphere,p)&&meshInSector(m.positions,m.indices,p))});
}

// api: {host, views():{id:pose}, meshes:[{name,positions,indices}], go(id), goPose(pose,label), state(), contents():Map, status(text)}
export function mountProtocol(api){
 const host=api.host,$=id=>host.querySelector('#'+id);
 const groups=[...new Set(ASE_VIEWS.map(v=>v.group))];
 const li=a=>a?.length?`<ul>${a.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:'';
 host.innerHTML=`<span class="eyebrow">PROTOCOLO ASE 2024</span><h1>Las vistas de un estudio completo</h1>
 <p class="micro">Las ${ASE_VIEWS.length} vistas estándar de la guía de la Sociedad Americana de Ecocardiografía para el ecocardiograma pediátrico (Lopez et al., 2024), en su orden. Abre una para ver cómo se obtiene, para qué sirve y qué se mide en ella; «Ir» lleva la sonda. El reloj del marcador se lee sobre el tórax: 12 cabeza, 3 izquierda del paciente.</p>
 <div class="seg" role="tablist"><button id="pr-tab-views" class="active" role="tab">Vistas</button><button id="pr-tab-anat" role="tab">Anatomía</button></div>
 <div id="pr-views">${groups.map(g=>`<h2>${esc(g)}</h2>`+ASE_VIEWS.filter(v=>v.group===g).map(v=>{const n=ASE_VIEWS.indexOf(v)+1;return `<details class="pr-view" data-id="${v.id}"><summary><b>${n}</b><span>${esc(v.name)}</span><i class="pr-status ${v.status}">${STATUS[v.status]}</i></summary>
   <dl><dt>Paciente</dt><dd>${esc(v.position)}</dd><dt>Sonda</dt><dd>${esc(v.probe)}</dd><dt>Marcador</dt><dd>${v.clock} h<span class="pr-clock" data-view="${v.sim||''}" data-ase="${v.clock}"></span></dd><dt>Referencia</dt><dd>${esc(v.reference)}</dd></dl>
   ${v.note?`<p class="pr-note">${esc(v.note)}</p>`:''}
   <div class="pr-go">${v.sim&&v.status!=='postura'?`<button class="primary" data-go="${v.sim}">Ir a la vista</button>`:''}${v.status==='postura'?`<button data-pose="${v.sim}">Ver el plano en 3D</button><button data-go="${v.alt}">Ir a ${esc(VIEW_INFO[v.alt]?.name||'')}</button>`:''}${(v.more||[]).filter(m=>VIEW_INFO[m]).map(m=>`<button data-go="${m}" title="${esc(VIEW_INFO[m].goal)}">${esc(VIEW_INFO[m].short)}</button>`).join('')}</div>
   <h3>Qué evaluar</h3>${li(v.utility)}<h3>Qué adquirir</h3>${li(v.protocol)}${v.measure?`<h3>Qué medir</h3>${li(v.measure)}`:''}</details>`}).join('')).join('')}
  <details class="pr-view"><summary><b>Σ</b><span>Cálculos de un estudio completo</span></summary>${li(ASE_CALCULATIONS)}</details>
  <p class="micro">Resumen redactado para este simulador a partir de las tablas 8 y 9 de la guía; no la sustituye. Estado: «Simulada» = la vista se puede obtener y la imagen se calcula; «Parcial» = falta alguna estructura en el atlas; «Solo el plano» = el plano se muestra en 3D pero la ventana está cubierta en la postura del modelo; «No simulable» = el atlas no tiene esa anatomía.</p></div>
 <div id="pr-anat" hidden><label class="field"><span>Quiero encontrar</span><select id="pr-structure">${ANATOMY.map(a=>`<option value="${a.key}">${esc(a.name)}</option>`).join('')}</select></label>
  <div id="pr-anat-body"></div><h2>En el plano de ahora</h2><div id="pr-now" class="micro"></div><p class="micro">${esc(VEIN_NOTE)}</p></div>`;
 const tab=on=>{$('pr-views').hidden=!on;$('pr-anat').hidden=on;$('pr-tab-views').classList.toggle('active',on);$('pr-tab-anat').classList.toggle('active',!on);if(!on){showStructure();update()}};
 $('pr-tab-views').onclick=()=>tab(true);$('pr-tab-anat').onclick=()=>tab(false);
 host.addEventListener('click',e=>{const b=e.target.closest('button[data-go],button[data-pose]');if(!b)return;
  if(b.dataset.go)api.go(b.dataset.go);else{const v=api.views()?.[b.dataset.pose];if(v)api.goPose(v,'Plano de la paraesternal derecha: en esta postura la ventana queda cubierta por pulmón y hueso')}});
 // one view open at a time; the marker hour of the simulated view beside the guideline's
 host.addEventListener('toggle',e=>{const d=e.target;if(!d.matches?.('details.pr-view')||!d.open)return;for(const o of host.querySelectorAll('details.pr-view[open]'))if(o!==d)o.open=false;
  const c=d.querySelector('.pr-clock'),v=c&&api.views()?.[c.dataset.view];if(c&&v){const h=Math.round(markerClock(v.u))%12||12,ase=+c.dataset.ase,diff=Math.min(Math.abs(h-ase),12-Math.abs(h-ase));c.textContent=diff>=1?` · en el simulador, ${h} h`:''}},true);

 // ---- anatomy finder ----
 let meshes=null;const order=()=>[...Object.keys(VIEW_INFO),'rpsSag','rpsTrans'];
 const showing=a=>{meshes??=api.meshes.map(m=>({...m,sphere:boundingSphere(m.positions)}));return viewsShowing(a.mesh,api.views()||{},meshes,order())};
 const viewBtn=id=>VIEW_INFO[id]?`<button data-go="${id}" title="${esc(VIEW_INFO[id].name)}">${esc(VIEW_INFO[id].short)}</button>`:'';
 function showStructure(){
  const a=ANATOMY.find(x=>x.key===$('pr-structure').value);if(!a)return;const seen=showing(a),std=seen.filter(id=>VIEW_INFO[id]),s=api.state(),views=api.views()||{};
  // from here: the first of the recommended views in the window the probe is on
  const here=[...a.best,...std].find(id=>VIEW_INFO[id]&&views[id]&&PRESET[VIEW_INFO[id].window]===s.preset),hint=here?suggestManeuver(s,views[here]):null;
  const others=[...new Set(a.best.filter(id=>VIEW_INFO[id]).map(id=>WINDOW_NAME[VIEW_INFO[id].window]))];
  $('pr-anat-body').innerHTML=`<p>${esc(a.relations)}</p>${a.tip?`<p>${esc(a.tip)}</p>`:''}${a.caution?`<p class="pr-note">${esc(a.caution)}</p>`:''}${a.anomalous?`<p class="micro">Cuando drena de forma anómala, su conexión típica es a ${esc(a.anomalous)}.</p>`:''}
   <h3>Dónde la busca la guía</h3><div class="pr-go">${a.best.map(viewBtn).join('')}</div>
   <h3>Dónde cruza el plano en este atlas</h3><div class="pr-go">${std.length?std.map(viewBtn).join(''):'<span class="micro">En ninguna vista estándar.</span>'}</div>
   <h3>Desde donde estás</h3><p class="micro">${here?(hint?.text?`Para ${esc(VIEW_INFO[here].short)}: ${esc(hint.text)}.`:`Ya estás en ${esc(VIEW_INFO[here].short)}: mira el rótulo en «Plano en el corazón».`):`Desde esta ventana no hay una vista estándar para verla: cambia a la ventana ${esc(others.join(' o '))}.`}</p>`;
 }
 const PRESET={plax:'plax',psax:'psax',apical:'apical',subcostal:'subcostal',ssn:'ssn'};
 $('pr-structure').onchange=showStructure;
 // which of the vessels of the list are in the plane right now
 function update(){if($('pr-anat').hidden)return;const c=api.contents?.();if(!c){$('pr-now').textContent='';return}
  const names=new Set([...c.values()].map(e=>e.name)),inPlane=ANATOMY.filter(a=>a.mesh.some(m=>names.has(m)));
  $('pr-now').textContent=inPlane.length?inPlane.map(a=>a.name).join(' · '):'Ninguno de los vasos de la lista cruza el plano ahora.';
  if(document.activeElement!==$('pr-structure'))showStructure()}
 return {update,showing:key=>showing(ANATOMY.find(a=>a.key===key)),enter:()=>{update()},leave:()=>{}};
}
