// Modo Explorar: the heart and its image first. Large 3D heart (the same view and plane as the console, moved into this
// layout), the image of that plane beside it, the teaching views, continuous sweeps, the dissection, structures to find,
// and one shared clock. Practicar is the console as it was; the change keeps the patient, the plane and the orientation
// (it is the same state: nothing is copied). Resolver hides what would give the answer away.
import {VIEW_INFO,planeAgreement,suggestManeuver} from './views.mjs';
import {SWEEP_PATHS,buildSweep,sweepState,sweepPlace} from './sweep-engine.mjs';
import {ANATOMY,ANATOMY_BY_ID,STATUS,searchAnatomy,entryOfMesh,planeRelation,evidence,tissueName,groupByEvidence} from './anatomy-registry.mjs';
import {ANATOMY_GROUPS} from './dissection.mjs';
import {STAGES,transitionAt,stageStart,blendCamera} from './anatomy-transition.mjs';
import {ecgValue} from './cycle.mjs';
import {mountAgeCompare} from './age-compare.mjs';
import {WALK,walkStart} from './scene.mjs';

const MODE_KEY='cardiolab.mode.v1',INTRO_KEY='cardiolab.explore.intro.v1',LEVEL_KEY='cardiolab.explore.labels.v1',SCENE_KEY='cardiolab.explore.scene.v1',SCENE_TIP='cardiolab.explore.scene.tip.v1';
const WINDOWS=[['plax','Paraesternal largo'],['psax','Paraesternal corto'],['apical','Apical'],['subcostal','Subcostal'],['ssn','Supraesternal']];
const ORDER=['plax','plaxRVIn','plaxRVOut','psaxAV','psaxMV','psaxPM','psaxApex','psaxBranch','ductal','a4c','a5c','a2c','a3c','a4cRV','a4cCS','sc4c','scLVOT','scSAX','scBicaval','scRVOT','scRAO','scLAO','ssn','ssnSAX','ssnCrab'];
const store={get:k=>{try{return localStorage.getItem(k)}catch{return null}},set:(k,v)=>{try{localStorage.setItem(k,v)}catch{}}};
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const pct=v=>`${Math.round(v*100)} %`;
// layout of the explore grid from the space it has (pure, tests/explore-layout.test.mjs)
export function exploreLayout(width,height){
 if(width<760)return height<width?'landscape':'stack';
 if(width<1100)return 'compact';
 return 'wide';
}
// initial mode: what the person chose last; a first visit starts in Explorar unless a link opens a precise state
export function initialMode(saved,hasLink){if(['explore','practice','solve'].includes(saved))return saved;return hasLink?'practice':'explore'}

export function mountExplore(api){
 const B=document.body.classList,host=api.host;let mode=null,level=store.get(LEVEL_KEY)||'essential';
 host.innerHTML=`
 <aside class="ex-nav" aria-label="Vistas y estructuras">
  <div class="ex-nav-head"><span class="eyebrow">VISTAS</span><button class="ex-icon" id="ex-nav-toggle" aria-expanded="true" title="Mostrar u ocultar el panel">⟨</button></div>
  <div class="ex-seg ex-stage-seg" id="ex-stage-seg" role="group" aria-label="Disposición"><button data-stage-kind="panels" title="Corazón e imagen en paneles separados">Paneles</button><button data-stage-kind="scene" title="Sonda, corazón y pantalla en una sola escena">Escena integrada</button></div>
  <div class="ex-views" id="ex-views"></div>
  <div class="ex-search"><label class="eyebrow" for="ex-q">ESTRUCTURAS</label><input id="ex-q" type="search" placeholder="Buscar: mitral, vena pulmonar…" autocomplete="off"><div id="ex-results" class="ex-results" role="listbox" aria-label="Resultados"></div></div>
  <details class="ex-layers"><summary>Capas anatómicas</summary><div id="ex-groups" class="ex-groups"></div><label class="ex-check"><input type="checkbox" id="ex-isolate"> Aislar la selección</label></details>
  <div class="ex-level"><span class="eyebrow">ETIQUETAS</span><div class="ex-seg" id="ex-level"><button data-level="essential">Esencial</button><button data-level="detailed">Detallado</button><button data-level="complete">Completo</button></div></div>
 </aside>
 <section class="ex-heart" id="ex-heart" aria-label="Corazón 3D">
  <div class="ex-slot" id="ex-heart-slot"></div>
  <div class="ex-thorax" id="ex-thorax-slot"></div>
  <div class="ex-heart-tools">
   <label class="ex-dissect"><span>Entero</span><input type="range" id="ex-dissect" min="0" max="100" value="0" aria-label="Exponer el corte"><span>Corte</span></label>
   <div class="ex-buttons"><button id="ex-align" title="El corte de frente, orientado como la imagen">Como la imagen</button><button id="ex-split" aria-pressed="false" title="Abre el corazón por el plano como un libro">Separar mitades</button><button id="ex-echo3d" aria-pressed="false" title="La ecografía colocada sobre su propio sector, en 3D">Eco en el plano</button><button id="ex-thorax-btn" aria-pressed="true" title="Tórax con la sonda">Tórax</button><button id="ex-story" class="ex-primary">▶ Del corazón a la imagen</button></div>
  </div>
  <p class="ex-ref" id="ex-ref">Mallas: anatomía de referencia (estática) · cara de corte: volumen del simulador en la fase mostrada</p>
 </section>
 <section class="ex-scene" id="ex-scene" aria-label="Escena integrada: sonda, corazón y pantalla" hidden>
  <ol class="sc-reading" id="sc-reading" aria-live="polite"></ol>
  <div class="sc-stage"><div class="ex-slot" id="ex-scene-slot"></div><button id="sc-recentre" title="Vuelve al encuadre después de girar la escena a mano" hidden>Recentrar</button></div>
  <div class="sc-walk" id="sc-walk" hidden><div class="sc-walk-top"><strong id="sc-walk-name"></strong><span id="sc-walk-text"></span><button class="ex-icon" id="sc-walk-close" aria-label="Cerrar el recorrido">×</button></div><div class="sc-walk-steps" id="sc-walk-steps"></div></div>
  <div class="sc-tools">
   <label>Tórax<span class="sc-range"><small>sin él</small><input type="range" id="sc-thorax" data-layer="thorax" min="0" max="100"><small>piel</small></span></label>
   <label>Corazón<span class="sc-range"><small>entero</small><input type="range" id="sc-cut" data-layer="cut" min="0" max="100"><small>abierto</small></span></label>
   <label>Cara del corte<span class="sc-range"><small>anatomía</small><input type="range" id="sc-echo" data-layer="echo" min="0" max="100"><small>eco</small></span></label>
   <label>Punto de vista<span class="sc-range"><small>paciente</small><input type="range" id="sc-look" data-layer="look" min="0" max="100"><small>pantalla</small></span></label>
   <button id="sc-play" class="ex-primary" title="De la sonda a la pantalla, paso a paso">▶ Recorrido</button>
  </div>
 </section>
 <div class="ex-split-handle" id="ex-handle" role="separator" aria-orientation="vertical" aria-label="Proporción corazón / imagen" tabindex="0"></div>
 <section class="ex-image" id="ex-image" aria-label="Imagen del plano"><div class="ex-slot" id="ex-image-slot"></div><button id="ex-loupe-btn" class="ex-loupe-btn" aria-pressed="false" title="Lupa anatómica: amplía la imagen bajo el puntero y nombra lo que hay">Lupa</button></section>
 <div class="ex-loupe" id="ex-loupe" hidden aria-hidden="true"><canvas width="176" height="176"></canvas><span id="ex-loupe-name"></span></div>
 <section class="ex-sweep" aria-label="Barrido anatómico">
  <div class="ex-sweep-head"><select id="ex-sweep-path" aria-label="Barrido"></select><div class="ex-seg" id="ex-kind"><button data-kind="fixed" title="La sonda no se mueve del sitio: solo cambian sus ángulos">Contacto fijo</button><button data-kind="tour" title="Las vistas de referencia, con el desplazamiento de la sonda entre ellas">Entre vistas</button></div><button id="ex-sweep-play" aria-label="Recorrer el barrido">▶</button></div>
  <div class="ex-track"><span id="ex-end0" class="ex-end"></span><div class="ex-rail"><input type="range" id="ex-sweep-t" min="0" max="1000" value="0" aria-label="Posición en el barrido"><div id="ex-stops" class="ex-stops"></div></div><span id="ex-end1" class="ex-end"></span></div>
  <p id="ex-sweep-text" class="ex-sweep-text" aria-live="polite"></p>
 </section>
 <section class="ex-card" id="ex-card" aria-live="polite"></section>
 <div class="ex-transport" role="group" aria-label="Ciclo cardíaco">
  <button id="ex-play" aria-label="Pausar el latido">❚❚</button><select id="ex-speed" aria-label="Velocidad del latido"><option value="1">1×</option><option value="0.5">0,5×</option><option value="0.25">0,25×</option></select>
  <button id="ex-prev" aria-label="Cuadro anterior">◀</button><canvas id="ex-ecg" aria-label="ECG: arrastra para elegir la fase"></canvas><button id="ex-next" aria-label="Cuadro siguiente">▶</button>
  <span id="ex-phase" class="ex-phase"></span><button id="ex-practice" class="ex-primary">Practicar con la sonda →</button>
 </div>
 <div class="ex-story" id="ex-storybar" hidden><div class="ex-story-top"><strong id="ex-story-name"></strong><span id="ex-story-text"></span><button class="ex-icon" id="ex-story-close" aria-label="Cerrar la secuencia">×</button></div>
  <div class="ex-chips" id="ex-chips"></div>
  <div class="ex-story-ctl"><button id="ex-story-back" aria-label="Etapa anterior">⏮</button><button id="ex-story-play" aria-label="Reproducir">▶</button><input type="range" id="ex-story-u" min="0" max="1000" value="0" aria-label="Línea de tiempo"><select id="ex-story-speed" aria-label="Velocidad"><option value="0.5">0,5×</option><option value="1" selected>1×</option><option value="2">2×</option></select><button id="ex-beat" hidden>Reactivar latido</button></div></div>
 <div class="ex-toast" id="ex-toast" role="status" hidden></div>
 <section class="ex-ages" id="ex-ages" role="dialog" aria-label="Comparar edades" hidden></section>`;
 const $=id=>host.querySelector('#'+id),heart=api.heartSection,scanSec=api.scanSection,patientSec=api.patientSection;
 const homes=new Map();const park=el=>{if(!homes.has(el)){const c=document.createComment('explore-home');el.before(c);homes.set(el,c)}};
 const unpark=()=>{for(const [el,c] of homes){c.replaceWith(el)}homes.clear()};

 // ---------------------------------------------------------------- modes
 const tabs=[...document.querySelectorAll('[data-mode]')];
 // the stage fills the window under the header, whatever height the header wraps to
 const header=document.querySelector('header');if(header&&typeof ResizeObserver==='function')new ResizeObserver(()=>document.documentElement.style.setProperty('--ex-hdr',header.offsetHeight+'px')).observe(header);
 function setMode(next,{save=true}={}){
  if(next===mode)return;const prev=mode;mode=next;if(save)store.set(MODE_KEY,next);
  for(const t of tabs){const on=t.dataset.mode===next;t.classList.toggle('active',on);t.setAttribute('aria-selected',String(on))}
  stopStory(false);stopSweepPlay();if(next!=='explore'){setScene(false,{save:false});setLoupe(false);if(!$('ex-ages').hidden)ages.close()}
  if(next==='explore'){
   if(prev==='solve')api.imageOnly(false);api.closePanels();
   B.add('explore');B.remove('mode-solve');host.hidden=false;
   park(heart);park(scanSec);park(patientSec);$('ex-heart-slot').append(heart);$('ex-image-slot').append(scanSec);$('ex-thorax-slot').append(patientSec);
   api.dissect.setEnabled(true);api.dissect.setAmount(+$('ex-dissect').value/100);api.beam.setLevel(level);api.beam.setEnabled(true);
   if(api.mode()!=='echo')api.scanMode('echo');if(store.get(SCENE_KEY)==='1')setScene(true,{save:false});
   const row=scanSec.querySelector('.scan-modes');if(row)row.insertBefore($('ex-loupe-btn'),row.querySelector(':scope>span:last-child'));
  }else{
   $('ex-image').append($('ex-loupe-btn'));B.remove('explore');host.hidden=true;unpark();api.dissect.setEnabled(false);api.beam.setLevel('complete');api.dissect.setEcho(0);
   B.toggle('mode-solve',next==='solve');
   if(next==='solve'){clearTarget();api.imageOnly(true);api.openSolve()}else{if(prev==='solve')api.imageOnly(false);api.closeSolve?.()}
  }
  api.refresh();dispatchEvent(new Event('resize'));requestAnimationFrame(()=>dispatchEvent(new Event('resize')));
 }
 for(const t of tabs)t.onclick=()=>setMode(t.dataset.mode);
 $('ex-practice').onclick=()=>setMode('practice');

 // ---------------------------------------------------------------- integrated scene (scene.mjs): an extra arrangement of the
 // same plane — the patient view fills the stage with the opened heart inside the chest, and the screen stays beside it
 let sceneOn=false;const scene=api.scene,layers=[...host.querySelectorAll('[data-layer]')],forBoth=f=>{f(api.dissect);if(scene)f(scene.dissect)};
 function setScene(on,{save=true}={}){on=!!on&&!!scene;if(save)store.set(SCENE_KEY,on?'1':'0');if(on===sceneOn)return;if(on&&mode!=='explore')return;sceneOn=on;stopStory(false);
  B.toggle('ex-scene-on',on);$('ex-scene').hidden=!on;$('ex-heart').hidden=on;
  if(on){if(api.mode()!=='echo')api.scanMode('echo');api.align(false);$('ex-scene-slot').append(patientSec);api.dissect.setEnabled(false);scene.beam.setLevel(level);scene.enter();api.sceneRefresh();
   if(!store.get(SCENE_TIP)){store.set(SCENE_TIP,'1');toast('Toma la sonda para deslizarla, la marca para girarla y el extremo del haz para apuntarlo. Arrastra el fondo para girar la escena.',9000)}}
  else{scene.leave();$('ex-thorax-slot').append(patientSec);if(mode==='explore'){api.dissect.setEnabled(true);api.dissect.setAmount(+$('ex-dissect').value/100);alignWanted=true;api.align(true)}}
  for(const b of $('ex-stage-seg').querySelectorAll('button')){const me=(b.dataset.stageKind==='scene')===on;b.classList.toggle('active',me);b.setAttribute('aria-pressed',String(me))}
  syncScene();api.refresh();dispatchEvent(new Event('resize'));requestAnimationFrame(()=>dispatchEvent(new Event('resize')))}
 let readingShown='';
 function syncScene(){if(!scene)return;const L=scene.layers();for(const r of layers)if(document.activeElement!==r||scene.walk)r.value=String(Math.round(L[r.dataset.layer]*100));$('sc-recentre').hidden=!scene.free;
  const w=scene.walk,html=(scene.reading||[]).map(x=>`<li class="${w&&WALK[w.stage].step===x.step?'here':''}"><b class="sc-num">${x.step}</b><div><small>${esc(x.title)}</small><strong>${esc(x.main)}</strong><span>${esc(x.sub)}</span></div></li>`).join('');
  if(html!==readingShown){readingShown=html;$('sc-reading').innerHTML=html}
  $('sc-walk').hidden=!w;$('sc-play').textContent=w?w.playing?'❚❚ Pausa':'▶ Seguir':'▶ Recorrido';
  if(w){const s=WALK[w.stage];$('sc-walk-name').textContent=`${w.stage+1}/${WALK.length} · ${s.name}`;$('sc-walk-text').textContent=s.text;for(const b of $('sc-walk-steps').children)b.classList.toggle('active',+b.dataset.walk===w.stage)}}
 if(scene){scene.onChange=syncScene;
  for(const r of layers)r.oninput=()=>scene.setLayer(r.dataset.layer,r.value/100);
  $('sc-walk-steps').innerHTML=WALK.map((s,i)=>`<button data-walk="${i}">${i+1}. ${esc(s.name)}</button>`).join('');for(const b of $('sc-walk-steps').children)b.onclick=()=>scene.walkTo(walkStart(+b.dataset.walk));
  $('sc-play').onclick=()=>{if(scene.walk)scene.pauseWalk();else scene.startWalk();$('ex-scene-slot').scrollIntoView({block:'nearest',behavior:'smooth'})};$('sc-walk-close').onclick=()=>scene.stopWalk();$('sc-recentre').onclick=()=>scene.recentre();
  for(const b of $('ex-stage-seg').querySelectorAll('button'))b.onclick=()=>setScene(b.dataset.stageKind==='scene')}

 // ---------------------------------------------------------------- views
 const viewsHost=$('ex-views');
 function renderViews(){const targets=api.views()||{};viewsHost.innerHTML=WINDOWS.map(([w,name])=>{const ids=ORDER.filter(id=>VIEW_INFO[id]?.window===w&&targets[id]);if(!ids.length)return '';
   return `<div class="ex-win"><span class="ex-win-name">${name}</span>${ids.map(id=>`<button data-view="${id}" title="${esc(VIEW_INFO[id].goal)}"><b>${VIEW_INFO[id].short}</b> ${esc(VIEW_INFO[id].name.replace(/^(Paraesternal|Apical|Subcostal|Supraesternal)( eje)?( ·)? ?/,'').replace(/^./,c=>c.toUpperCase()))}</button>`).join('')}</div>`}).join('');
  for(const b of viewsHost.querySelectorAll('[data-view]'))b.onclick=()=>goView(b.dataset.view)}
 let current=null,currentAt=0;
 function goView(id,{animate=true}={}){current=id;stopStory(false);stopSweepPlay();const path=SWEEP_PATHS.find(p=>p.views.includes(id));if(path&&path.id!==sweepPath?.id)setPath(path.id,false);
  if(sweep){const s=sweep.stops.find(x=>x.id===id);if(s){$('ex-sweep-t').value=String(Math.round(s.t*1000));describeSweep(s.t)}}currentAt=performance.now();
  alignWanted=true;if(sceneOn)scene.recentre();api.go(id,animate);markView()}
 function markView(){for(const b of viewsHost.querySelectorAll('[data-view]'))b.classList.toggle('active',b.dataset.view===current)}

 // ---------------------------------------------------------------- dissection and 3D tools
 const dis=$('ex-dissect');dis.oninput=()=>{api.dissect.setAmount(dis.value/100);if(+dis.value>0&&api.mode()==='echo'&&!api.followOn())alignSoon()};
 let alignWanted=false;const alignSoon=()=>{alignWanted=true};
 $('ex-align').onclick=()=>{alignWanted=true;api.align(true)};
 let sep=0,sepGoal=0;$('ex-split').onclick=e=>{sepGoal=sepGoal?0:1;e.currentTarget.setAttribute('aria-pressed',String(!!sepGoal));if(sepGoal&&+dis.value<60){dis.value='100';api.dissect.setAmount(1)}alignWanted=true};
 $('ex-echo3d').onclick=e=>{const on=api.dissect.echo<.5;api.dissect.setEcho(on?1:0);e.currentTarget.setAttribute('aria-pressed',String(on));if(on){if(api.mode()!=='echo')api.scanMode('echo');alignWanted=true}};
 $('ex-thorax-btn').onclick=e=>{const on=!B.contains('ex-no-thorax');B.toggle('ex-no-thorax',on);e.currentTarget.setAttribute('aria-pressed',String(!on));dispatchEvent(new Event('resize'))};
 // anatomy groups and labels
 const hiddenGroups=new Set();
 $('ex-groups').innerHTML=ANATOMY_GROUPS.map(g=>`<label class="ex-check"><input type="checkbox" data-group="${g.id}" checked> ${g.name}</label>`).join('');
 for(const c of $('ex-groups').querySelectorAll('input'))c.onchange=()=>{c.checked?hiddenGroups.delete(c.dataset.group):hiddenGroups.add(c.dataset.group);forBoth(d=>d.setHidden(ANATOMY_GROUPS.filter(g=>hiddenGroups.has(g.id)).flatMap(g=>g.ids)))};
 $('ex-isolate').onchange=()=>applySelectionStyle();
 function setLevel(l){level=l;store.set(LEVEL_KEY,l);for(const b of $('ex-level').querySelectorAll('button'))b.classList.toggle('active',b.dataset.level===l);scene?.beam.setLevel(l);if(mode==='explore')api.beam.setLevel(l)}
 for(const b of $('ex-level').querySelectorAll('button'))b.onclick=()=>setLevel(b.dataset.level);setLevel(level);
 // proportion heart / image: drag the handle; double click: back to 55 / 45
 {const h=$('ex-handle');let drag=false;let frac=.55;const set=v=>{frac=Math.max(.3,Math.min(.75,v));host.style.setProperty('--ex-hfr',(frac*100).toFixed(1)+'fr');host.style.setProperty('--ex-ifr',((1-frac)*100).toFixed(1)+'fr')};
  h.onpointerdown=e=>{drag=true;h.setPointerCapture(e.pointerId)};h.onpointerup=h.onpointercancel=()=>{drag=false;dispatchEvent(new Event('resize'))};
  h.onpointermove=e=>{if(!drag)return;const a=$('ex-heart').getBoundingClientRect(),b=$('ex-image').getBoundingClientRect();set((e.clientX-a.left)/(b.right-a.left))};
  h.ondblclick=()=>{set(.55);dispatchEvent(new Event('resize'))};
  h.onkeydown=e=>{if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;e.preventDefault();set(frac+(e.key==='ArrowRight'?.03:-.03));dispatchEvent(new Event('resize'))}}
 $('ex-nav-toggle').onclick=e=>{const closed=host.classList.toggle('nav-closed');e.currentTarget.setAttribute('aria-expanded',String(!closed));e.currentTarget.textContent=closed?'⟩':'⟨';dispatchEvent(new Event('resize'))};

 // ---------------------------------------------------------------- sweeps
 let sweepPath=null,sweep=null,kind=null;
 $('ex-sweep-path').innerHTML=SWEEP_PATHS.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('');
 function setPath(id,apply=true){sweepPath=SWEEP_PATHS.find(p=>p.id===id)||SWEEP_PATHS[0];$('ex-sweep-path').value=sweepPath.id;kind=sweepPath.mode;rebuild();if(apply)toT(+$('ex-sweep-t').value/1000)}
 function rebuild(){const targets=api.views();if(!targets||!sweepPath)return;sweep=buildSweep(sweepPath,targets,{mode:kind});
  for(const b of $('ex-kind').querySelectorAll('button'))b.classList.toggle('active',b.dataset.kind===kind);
  $('ex-end0').textContent=sweepPath.ends[0];$('ex-end1').textContent=sweepPath.ends[1];
  $('ex-stops').innerHTML=sweep.stops.map(s=>`<button style="left:${(s.t*100).toFixed(1)}%" data-t="${s.t}" class="${s.score<50?'weak':''}" title="${esc(VIEW_INFO[s.id].name)} · coincidencia ${s.score} %">${VIEW_INFO[s.id].short}</button>`).join('');
  for(const b of $('ex-stops').querySelectorAll('button'))b.onclick=()=>{$('ex-sweep-t').value=String(Math.round(+b.dataset.t*1000));toT(+b.dataset.t)};
  describeSweep(+$('ex-sweep-t').value/1000)}
 $('ex-sweep-path').onchange=()=>{setPath($('ex-sweep-path').value,false);const s=sweep?.stops.find(x=>x.id===sweepPath.anchor)||sweep?.stops[0];if(s){$('ex-sweep-t').value=String(Math.round(s.t*1000));toT(s.t)}};
 for(const b of $('ex-kind').querySelectorAll('button'))b.onclick=()=>{kind=b.dataset.kind;rebuild();toT(+$('ex-sweep-t').value/1000)};
 function toT(t){if(!sweep)return;const st=sweepState(sweep,t);if(!st)return;api.applyState(st);const pl=sweepPlace(sweep,t);current=pl.near;markView();describeSweep(t)}
 function describeSweep(t){if(!sweep)return;const pl=sweepPlace(sweep,t),S=sweep.stops,i=Math.min(S.length-1,Math.max(1,Math.ceil(t*(S.length-1)))),seg=S[i],from=S[i-1];
  const near=S.find(s=>s.id===pl.near),where=pl.frac<.08||pl.frac>.92?`<b>${VIEW_INFO[pl.near].name}</b>`:`Entre <b>${VIEW_INFO[pl.from].short}</b> y <b>${VIEW_INFO[pl.to].short}</b>`;
  const reach=near&&near.score<50?` · <span class="warn">desde este contacto no se alcanza (coincidencia ${near.score} %): prueba «Entre vistas»</span>`:'';
  const mv=seg?.move;const how=mv&&from?`${VIEW_INFO[from.id].short} → ${VIEW_INFO[seg.id].short}: ${mv.words.length?mv.words.join('; '):'casi sin cambio'}${mv.pureAngles?' · mismo contacto':` · <span class="warn">la sonda se desplaza ${mv.contact} mm</span>`}`:'';
  $('ex-sweep-text').innerHTML=`${where}${reach}<br><small>${how}</small>`}
 const sweepInput=$('ex-sweep-t');sweepInput.oninput=()=>{api.setDragging(true);toT(sweepInput.value/1000)};sweepInput.onchange=()=>{api.setDragging(false);api.refine()};
 let sweepPlay=null;function stopSweepPlay(){if(sweepPlay){sweepPlay=null;api.setDragging(false);$('ex-sweep-play').textContent='▶';api.refine()}}
 $('ex-sweep-play').onclick=()=>{if(sweepPlay){stopSweepPlay();return}sweepPlay={dir:+sweepInput.value>=990?-1:1,last:performance.now()};$('ex-sweep-play').textContent='❚❚';api.setDragging(true)};
 function stepSweep(now){if(!sweepPlay||!sweep)return;const dt=Math.min(.1,(now-sweepPlay.last)/1000);sweepPlay.last=now;let t=+sweepInput.value/1000+sweepPlay.dir*dt/(2.6*(sweep.stops.length-1));
  if(t>=1){t=1;sweepPlay.dir=-1}if(t<=0){t=0;sweepPlay.dir=1}sweepInput.value=String(Math.round(t*1000));toT(t)}

 // ---------------------------------------------------------------- structures: search, persistent selection, finding
 let target=null,hunt=null;const res=$('ex-results');
 function renderResults(){const list=searchAnatomy($('ex-q').value,$('ex-q').value?10:0);res.innerHTML=list.map(e=>`<button data-id="${e.id}" role="option" class="${target?.id===e.id?'active':''}">${esc(e.name)}<small>${esc(STATUS[e.status].split(' (')[0])}</small></button>`).join('');
  for(const b of res.querySelectorAll('button'))b.onclick=()=>setTarget(ANATOMY_BY_ID[b.dataset.id])}
 $('ex-q').oninput=renderResults;$('ex-q').onkeydown=e=>{if(e.key==='Enter'){const f=res.querySelector('button');if(f)f.click()}};
 function setTarget(e,{fromMesh=false}={}){target=e;hunt=null;api.setTarget(null);if(!fromMesh)api.selectMesh(e?.meshIds?.[0]??null);applySelectionStyle();renderResults();renderCard()}
 function clearTarget(){target=null;hunt=null;api.setTarget(null);api.guideText(null);renderCard()}
 function applySelectionStyle(){forBoth(d=>{d.setIsolate($('ex-isolate').checked&&target?target.meshIds:null);d.setDim(!!target)})}
 const selectedMeshIds=()=>target?target.meshIds:null;
 function relation(){return target?relationOf(target):null}
 function relationOf(target){const pose=api.pose();if(!pose)return null;const own=target.meshIds.filter(id=>id<39);
  const rel=own.length?planeRelation(api.positions(own),pose,api.k()):null,keys=api.contents()||new Map();
  const inSector=own.some(id=>keys.has('mesh:'+id))||(target.valve&&keys.has('valve:'+target.valve));
  const labels=api.labelsInSector?.()||null,acoustic=labels&&target.tissueLabels.length?target.tissueLabels.some(l=>labels.has(l)):null;
  if(rel&&inSector&&!rel.crosses){rel.crosses=true;rel.distance=0}
  return {rel,ev:rel?evidence({crosses:rel.crosses,inSector,acoustic}):{level:inSector?2:-1,text:target.status==='noDisponible'?'Sin geometría en el atlas':acoustic?'Su tejido aparece en el sector (volumen acústico)':acoustic===false?'Su tejido no aparece en este corte':'Sin malla propia: se reconoce por sus relaciones'},inSector,acoustic}}
 // «¿Qué estoy viendo?»: every catalogued structure related to the current plane, by level of evidence (never merged)
 let whatOpen=false;
 function whatList(){const items=[];for(const e of ANATOMY){if(e.category==='extracardíaca'&&e.id!=='liver')continue;if(e.meshIds.length&&e.meshIds.every(id=>entryOfMesh(id)!==e))continue; // parts of a larger mesh (outflow tracts, appendages, septum): no boundary of their own
  const r=relationOf(e);if(!r||r.ev.level<0&&!r.rel)continue;items.push({entry:e,ev:r.ev,distance:r.rel?.distance??null})}
  const g=groupByEvidence(items),chip=x=>`<button data-entry="${x.entry.id}" title="${esc(x.ev.text)}">${esc(x.entry.name)}${x.distance?` <small>${x.distance} mm</small>`:''}</button>`,sec=(t,a,cls)=>a.length?`<p class="micro ex-what-h ${cls}">${t}</p><div class="ex-what">${a.map(chip).join('')}</div>`:'';
  return `<div class="ex-what-list">${sec('En la imagen (dentro del sector)',g.sector,'lv3')}${sec('El plano las cruza fuera del sector',g.outside,'lv1')}${sec('Cerca del plano, sin cortarlas',g.near,'lv0')}
   <p class="micro">Tractos de salida, orejuelas y septo no tienen límite propio en el atlas: se reconocen por sus relaciones. Que el plano cruce una estructura no garantiza reconocerla: depende de la calidad de la imagen, el ángulo y la ganancia.</p></div>`}
 // Lupa anatómica: the echo under the pointer magnified, with the structure (contour within 3 mm) or the tissue of the cut
 let loupeOn=false;const lens=$('ex-loupe'),lensC=lens.querySelector('canvas'),lensG=lensC.getContext('2d');
 function loupeAt(e){const sc=api.scanCanvas?.();if(!loupeOn||!sc||mode!=='explore')return;const r=sc.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom){lens.hidden=true;return}
  const kx=sc.width/r.width,ky=sc.height/r.height,src=64,W=lensC.width;lensG.fillStyle='#05080b';lensG.fillRect(0,0,W,W);
  lensG.imageSmoothingEnabled=true;lensG.drawImage(sc,(e.clientX-r.left)*kx-src*kx/2,(e.clientY-r.top)*ky-src*ky/2,src*kx,src*ky,0,0,W,W);
  lensG.strokeStyle='#ffd166';lensG.beginPath();lensG.moveTo(W/2-8,W/2);lensG.lineTo(W/2+8,W/2);lensG.moveTo(W/2,W/2-8);lensG.lineTo(W/2,W/2+8);lensG.stroke();
  const at=api.imageAt?.(e.clientX,e.clientY),entry=at?.mesh!=null?entryOfMesh(at.mesh):null,tissue=tissueName(at?.label);
  $('ex-loupe-name').innerHTML=!at?.inside?'Fuera del sector':`${entry?`<b>${esc(entry.name)}</b>`:at.meshName?`<b>${esc(at.meshName)}</b>`:''}${tissue?`<span>${esc(tissue)}</span>`:entry||at.meshName?'':'<span>Sin tejido del corte aquí</span>'}<small>${at.depthCm.toFixed(1).replace('.',',')} cm</small>`;
  const left=Math.min(innerWidth-W-14,e.clientX+22),top=Math.max(8,Math.min(innerHeight-W-60,e.clientY-W-16));lens.style.left=left+'px';lens.style.top=top+'px';lens.hidden=false}
 function setLoupe(on){loupeOn=!!on;const lb=document.getElementById('ex-loupe-btn');lb.setAttribute('aria-pressed',String(loupeOn));lb.classList.toggle('active',loupeOn);if(!loupeOn)lens.hidden=true}
 host.querySelector('#ex-loupe-btn').onclick=()=>setLoupe(!loupeOn);
 addEventListener('pointermove',loupeAt,{passive:true});addEventListener('pointerdown',loupeAt,{passive:true});
 const ages=mountAgeCompare($('ex-ages'),{ageStill:api.ageStill,ageViewDepth:api.ageViewDepth,ageClose:api.ageClose,patient:api.patient,views:Object.entries(VIEW_INFO).map(([id,v])=>[id,v.name])});
 // temporal comparison: the same plane at end-diastole (largest ventricles) and end-systole (smallest), same settings
 const cycleBox=document.createElement('div');cycleBox.className='ex-cycle';cycleBox.hidden=true;
 cycleBox.innerHTML='<div class="chd-pair"><figure><canvas width="300" height="225"></canvas><figcaption>Telediástole</figcaption></figure><figure><canvas width="300" height="225"></canvas><figcaption>Telesístole</figcaption></figure></div><p class="micro"></p>';
 async function compareCycle(){const pose=api.pose();if(!pose||!api.still)return;const note=cycleBox.querySelector('p');cycleBox.hidden=false;note.textContent='Generando…';
  let ed=0,es=0,lo=Infinity,hi=-Infinity;for(let i=0;i<80;i++){const p=i/80,c=api.contraction(p);if(c<lo){lo=c;ed=p}if(c>hi){hi=c;es=p}}
  const [a,b]=cycleBox.querySelectorAll('canvas'),w=a.width,h=a.height;
  try{const [A,S]=[await api.still(pose,ed,w,h),await api.still(pose,es,w,h)];a.getContext('2d').drawImage(A,0,0);b.getContext('2d').drawImage(S,0,0);
   note.textContent=`Mismo plano y ajustes; fase ${Math.round(ed*100)} % (telediástole) frente a ${Math.round(es*100)} % (telesístole) del ciclo del simulador.`}
  catch{note.textContent='No se pudo generar la comparación.'}}
 function renderCard(){const c=$('ex-card');
  if(!target){const id=current&&VIEW_INFO[current]?current:null;c.innerHTML=id?`<div class="ex-card-title"><span class="ex-badge">${VIEW_INFO[id].short}</span><strong>${esc(VIEW_INFO[id].name)}</strong></div><p>${esc(VIEW_INFO[id].goal)}</p><p class="micro">Toca un nombre en el corazón o busca una estructura para seguirla al mover el plano.</p>`:`<p class="micro">Elige una vista a la izquierda, o busca una estructura.</p>`;
   c.insertAdjacentHTML('beforeend',`<div class="ex-find"><button id="ex-what" aria-expanded="${whatOpen}">¿Qué estoy viendo?</button><button id="ex-cycle" title="Telediástole y telesístole del mismo plano, lado a lado">Diástole y sístole</button><button id="ex-ages-btn" title="La misma vista en dos pacientes de distinta edad, a la misma escala">Comparar edades</button></div>${whatOpen?whatList():''}`);c.append(cycleBox);c.querySelector('#ex-what').onclick=()=>{whatOpen=!whatOpen;renderCard()};c.querySelector('#ex-cycle').onclick=compareCycle;c.querySelector('#ex-ages-btn').onclick=()=>ages.open(current);for(const b of c.querySelectorAll('[data-entry]'))b.onclick=()=>setTarget(ANATOMY_BY_ID[b.dataset.entry]);return}
  const r=relation(),targets=api.views()||{},rec=target.recommendedViews.filter(v=>targets[v]);
  const where=!r?'':r.rel?(r.rel.crosses?'':`<span class="warn">a ${r.rel.distance} mm del corte</span>`):'';
  c.innerHTML=`<div class="ex-card-title"><span class="ex-badge st-${target.status}">${esc(STATUS[target.status])}</span><strong>${esc(target.name)}</strong><button class="ex-icon" id="ex-unselect" aria-label="Quitar la selección">×</button></div>
   <p class="ex-ev lv${r?.ev.level??-1}">${esc(r?.ev.text||'')}${where?' · '+where:''}</p>
   ${target.teaching?`<p>${esc(target.teaching)}</p>`:''}${target.mistake?`<p class="micro"><b>Error frecuente:</b> ${esc(target.mistake)}</p>`:''}${target.limitation?`<p class="micro"><b>Límite del modelo:</b> ${esc(target.limitation)}</p>`:''}
   ${rec.length?`<div class="ex-recs"><span class="micro">Vistas para estudiarla:</span>${rec.map(v=>`<button data-go="${v}" title="${esc(VIEW_INFO[v].name)}">${VIEW_INFO[v].short}</button>`).join('')}</div>
   <div class="ex-find"><button id="ex-show">Mostrarme</button><button id="ex-guide">Guiarme</button><button id="ex-try">Dejarme intentarlo</button></div>`:''}
   <p id="ex-hunt" class="ex-hunt" ${hunt?'':'hidden'}></p>`;
  c.querySelector('#ex-unselect').onclick=()=>{setTarget(null)};
  for(const b of c.querySelectorAll('[data-go]'))b.onclick=()=>goView(b.dataset.go);
  if(rec.length){c.querySelector('#ex-show').onclick=()=>{hunt=null;api.setTarget(null);goView(bestView(rec))};c.querySelector('#ex-guide').onclick=()=>startHunt(bestView(rec),true);c.querySelector('#ex-try').onclick=()=>startHunt(bestView(rec),false)}
  updateHunt()}
 // the recommended view closest to the plane in use (fewest maneuvers), else the first
 function bestView(rec){const pose=api.pose(),targets=api.views();if(!pose)return rec[0];let best=rec[0],bc=Infinity;for(const v of rec){const a=planeAgreement(pose,targets[v]),c=a.cost+Math.hypot(...[0,1,2].map(i=>pose.origin[i]-targets[v].origin[i]))*1500;if(c<bc){bc=c;best=v}}return best}
 // «Guiarme» and «Dejarme intentarlo» happen at the console (the probe is moved by hand); the hint follows every plane
 function startHunt(viewId,guided){hunt={viewId,guided,t0:performance.now(),done:false};api.setTarget(guided?api.views()[viewId]:null);setMode('practice');api.guideStrip(true);updateHunt()}
 function updateHunt(){const el=host.querySelector('#ex-hunt');const strip=api.guideText;if(!hunt||!target){strip(null);if(el)el.hidden=true;return}
  const t=api.views()[hunt.viewId],st=api.state(),pose=api.pose();if(!t||!pose)return;const ag=planeAgreement(pose,t),r=relation(),got=ag.score>=70&&r?.inSector;
  if(got&&!hunt.done){hunt.done=true;hunt.secs=Math.round((performance.now()-hunt.t0)/1000)}
  const text=hunt.done?`✓ ${target.name}: encontrada en ${VIEW_INFO[hunt.viewId].short} (${hunt.secs} s${hunt.guided?', con guía':', sin ayudas'}).`:hunt.guided?`Buscando ${target.name} en ${VIEW_INFO[hunt.viewId].short} · coincidencia ${ag.score} % · ${suggestManeuver(st,t).text||'ajusta finamente'}`:`Busca ${target.name} (${VIEW_INFO[hunt.viewId].short}) sin ayudas · ${Math.round((performance.now()-hunt.t0)/1000)} s`;
  strip(text,{done:hunt.done,onGiveUp:hunt.done?null:()=>{hunt.guided=true;api.setTarget(t);updateHunt()},onClose:()=>{hunt=null;api.setTarget(null);updateHunt()}});if(el){el.hidden=false;el.textContent=text}}

 // ---------------------------------------------------------------- the beat (one clock: the app's phase)
 const ecg=$('ex-ecg');let scrubbing=false;
 function setPlaying(on){if(on){api.setSpeed(+$('ex-speed').value)}else api.setSpeed(0);syncPlay()}
 function syncPlay(){const on=api.speed()>0;$('ex-play').textContent=on?'❚❚':'▶';$('ex-play').setAttribute('aria-label',on?'Pausar el latido':'Reanudar el latido')}
 $('ex-play').onclick=()=>setPlaying(!(api.speed()>0));$('ex-speed').onchange=()=>{if(api.speed()>0)api.setSpeed(+$('ex-speed').value)};
 const step=d=>{setPlaying(false);api.stepPhase(d)};$('ex-prev').onclick=()=>step(-1);$('ex-next').onclick=()=>step(1);
 const scrub=e=>{const r=ecg.getBoundingClientRect();setPlaying(false);api.setPhase(Math.max(0,Math.min(.999,(e.clientX-r.left)/r.width)))};
 ecg.onpointerdown=e=>{scrubbing=true;ecg.setPointerCapture(e.pointerId);scrub(e)};ecg.onpointermove=e=>{if(scrubbing)scrub(e)};ecg.onpointerup=ecg.onpointercancel=()=>scrubbing=false;
 function drawEcg(){const r=ecg.getBoundingClientRect(),w=Math.round(r.width),h=Math.round(r.height);if(!w||!h)return;const dpr=Math.min(2,devicePixelRatio||1);if(ecg.width!==w*dpr){ecg.width=w*dpr;ecg.height=h*dpr}
  const c=ecg.getContext('2d');c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h);const ph=api.phase(),s=api.contraction(ph);
  c.fillStyle='rgba(69,216,192,.10)';for(let i=0;i<w;i++){const k=api.contraction(i/w);if(k>.04)c.fillRect(i,0,1,h)} // systole: the ventricles contracting
  c.strokeStyle='#45d8c0';c.lineWidth=1.4;c.beginPath();for(let i=0;i<=w;i++){const y=h*.62-ecgValue(i/w)*h*.42;i?c.lineTo(i,y):c.moveTo(i,y)}c.stroke();
  const x=ph*w;c.strokeStyle='#ffd166';c.lineWidth=2;c.beginPath();c.moveTo(x,2);c.lineTo(x,h-2);c.stroke();
  $('ex-phase').textContent=`${pct(ph)} · ${s>.04?'sístole':'diástole'}`}

 // ---------------------------------------------------------------- «Del corazón a la imagen»
 let story=null;const chips=$('ex-chips');
 chips.innerHTML=STAGES.map((s,i)=>`<button data-stage="${i}" title="${esc(s.text)}">${i+1}. ${esc(s.name)}</button>`).join('');
 for(const b of chips.querySelectorAll('button'))b.onclick=()=>{if(!story)startStory();story.u=stageStart(+b.dataset.stage);story.playing=false;syncStory()};
 function framings(){const cam=api.camera();return {A:api.anatomicalFraming(),B:api.faceOnFraming(),cur:cam}}
 function startStory({intro=false,from=0,to=1,secs=18}={}){if(sceneOn)setScene(false,{save:false});stopSweepPlay();const f=framings();
  const wasPlaying=api.speed()>0;setPlaying(false);api.align(false);
  story={u:from,from,to,playing:true,speed:+$('ex-story-speed').value,last:performance.now(),A:f.A,B:f.B,intro,secs,resume:wasPlaying,scan:null,lastStage:-1};
  $('ex-storybar').hidden=intro;B.add('ex-story-on');if(intro)B.add('ex-intro');syncStory()}
 function stopStory(finish=true){if(!story)return;const s=story;story=null;$('ex-storybar').hidden=true;B.remove('ex-story-on','ex-intro');api.contours(false);
  host.style.removeProperty('--ex-thorax-o');host.classList.remove('thorax-big');if(finish){api.dissect.setEcho(0);$('ex-echo3d').setAttribute('aria-pressed','false');api.beam.setLevel(level);alignWanted=true;api.align(true);if(s.resume)setPlaying(true)}}
 $('ex-story').onclick=()=>{if(story)stopStory();else startStory()};
 $('ex-story-close').onclick=()=>stopStory();
 $('ex-story-play').onclick=()=>{if(!story)return;if(story.u>=story.to-1e-3)story.u=story.from;story.playing=!story.playing;story.last=performance.now();syncStory()};
 $('ex-story-back').onclick=()=>{if(!story)return;const st=transitionAt(story.u).stage;story.u=stageStart(Math.max(0,st-(story.u-stageStart(st)<.01?1:0)));story.playing=false;syncStory()};
 $('ex-story-u').oninput=()=>{if(!story)return;story.u=$('ex-story-u').value/1000;story.playing=false;syncStory()};
 $('ex-story-speed').onchange=()=>{if(story)story.speed=+$('ex-story-speed').value};
 $('ex-beat').onclick=()=>{setPlaying(true);$('ex-beat').hidden=true};
 function syncStory(){if(!story)return;const T=transitionAt(story.u),S=STAGES[T.stage];
  $('ex-story-name').textContent=`${T.stage+1}/${STAGES.length} · ${S.name}`;$('ex-story-text').textContent=S.text;$('ex-story-u').value=String(Math.round(story.u*1000));$('ex-story-play').textContent=story.playing?'❚❚':'▶';
  for(const b of chips.querySelectorAll('button'))b.classList.toggle('active',+b.dataset.stage===T.stage);
  $('ex-beat').hidden=!(story.u>=.999&&api.speed()===0);
  // layers
  host.style.setProperty('--ex-thorax-o',T.thorax.toFixed(3));host.classList.toggle('thorax-big',T.stage<=1);if(T.stage<=1)B.remove('ex-no-thorax');api.probeEmphasis?.(T.probe);
  api.dissect.setAmount(T.dissect);dis.value=String(Math.round(T.dissect*100));api.dissect.setEcho(T.echo);$('ex-echo3d').setAttribute('aria-pressed',String(T.echo>.5));
  const B2=api.faceOnFraming()||story.B,cam=blendCamera(story.A,B2,T.align); // the face-on framing of the plane on screen now (the slice may arrive after the story starts)api.setCamera(cam);
  if(T.scanMode!==story.scan){story.scan=T.scanMode;api.scanMode(T.scanMode)}
  api.beam.setLevel(T.labels>.5?'essential':'none');api.contours(T.contours>.5&&T.scanMode==='echo')}
 function stepStory(now){if(!story)return;if(story.playing){const dt=Math.min(.1,(now-story.last)/1000);story.u=Math.min(story.to,story.u+dt*story.speed*(story.to-story.from)/story.secs);if(story.u>=story.to){story.playing=false;if(story.intro){finishIntro();return}}}story.last=now;syncStory()}

 // ---------------------------------------------------------------- first visit: a short demonstration, interruptible
 function intro(){if(store.get(INTRO_KEY)||mode!=='explore')return false;store.set(INTRO_KEY,'1');
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;goView('a4c',{animate:false});
  setTimeout(()=>{if(mode!=='explore')return;if(reduce){endState();return}startStory({intro:true,from:stageStart(2),to:stageStart(7),secs:6});
   const stop=()=>{removeEventListener('pointerdown',stop,true);removeEventListener('keydown',stop,true);removeEventListener('wheel',stop,true);if(story?.intro)finishIntro()};
   addEventListener('pointerdown',stop,true);addEventListener('keydown',stop,true);addEventListener('wheel',stop,true)},900);return true}
 function endState(){dis.value='100';api.dissect.setAmount(1);api.scanMode('echo');api.beam.setLevel(level);if(sceneOn)return;alignWanted=true;api.align(true);toast('Arrastra el barrido para inclinar el plano de 4 a 5 cámaras, o elige otra vista.')}
 function finishIntro(){stopStory(false);setPlaying(true);endState()}
 let toastTimer=0;function toast(text,ms=6500){const t=$('ex-toast');t.textContent=text;t.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.hidden=true,ms)}

 // ---------------------------------------------------------------- hooks from the app
 let sepShown=0;
 function frame(now){if(mode!=='explore')return;stepSweep(now);stepStory(now);
  if(Math.abs(sep-sepGoal)>1e-3){sep+=(sepGoal-sep)*Math.min(1,.12);if(Math.abs(sep-sepGoal)<.002)sep=sepGoal;api.dissect.setSeparation(sep);api.frameShift(sep)}
  if(Math.abs(sepShown-sep)>.01){sepShown=sep}
  drawEcg();syncPlay()}
 function onSlice(msg){if(alignWanted&&mode==='explore'&&!story&&!sceneOn){alignWanted=false;api.align(true)}
  if(current&&api.views()?.[current]){const s=planeAgreement(msg.pose,api.views()[current]).score;if(s<40&&!sweepPlay&&!api.isDragging()&&performance.now()-currentAt>2500){current=null;markView()}}
  if(target||!current)renderCard();else if(mode==='explore')renderCard();updateHunt()}
 function onSelectMesh(id){if(id==null){if(target&&target.meshIds.length)setTarget(null,{fromMesh:true});return}const e=entryOfMesh(id)||ANATOMY.find(x=>x.meshIds.includes(id));if(e&&e!==target)setTarget(e,{fromMesh:true})}
 function ready(){renderViews();setPath(SWEEP_PATHS[0].id,false);renderCard();
  const m=initialMode(store.get(MODE_KEY),api.hasLink());setMode(m,{save:false});if(m==='explore'&&!intro()){if(!current)goView('a4c',{animate:false});endState()}}
 return {ready,frame,onSlice,onSelectMesh,setMode,setScene,get sceneOn(){return sceneOn},get mode(){return mode},selectedMeshIds,get target(){return target},get story(){return story?{u:story.u,stage:transitionAt(story.u).stage,playing:story.playing}:null},
  sweepTo:t=>{sweepInput.value=String(Math.round(t*1000));toT(t)},setPath:id=>setPath(id),sweepInfo:()=>sweep&&{path:sweep.path.id,kind:sweep.mode,stops:sweep.stops.map(s=>({id:s.id,score:s.score,move:s.move}))},
  find:q=>{const e=searchAnatomy(q,1)[0];if(e)setTarget(e);return e?.id||null},goView,startStory,stopStory,separate:on=>{if(!!sepGoal!==!!on)$('ex-split').click()}};
}
