// "Cabina" layout: the probe maneuvers and a compact console sit together right under the three views, so the
// image, the probe and the knobs are on screen at the same time (no scrolling, no hiding the console).
// Also: keyboard shortcuts for the probe and the image, and the mouse wheel on the echo image.
const KEY='cardiolab.layout.v1';
const $=id=>document.getElementById(id);

export const SHORTCUTS=[
 ['Sonda',[['← →','Desplazar lateral'],['↑ ↓','Desplazar vertical'],['Q / E','Rotar (antihorario / horario)'],['W / S','Inclinar (tilt): barre el plano; la imagen indica hacia dónde'],['A / D','Bascular: haz a la izquierda / derecha de la imagen (D = hacia el marcador)'],['Mayús + tecla','Paso fino'],['R','Restablecer ventana'],['B','Barrido']]],
 ['Imagen',[['Espacio','Congelar / descongelar'],['+ / −','Profundidad'],[', / .','Ganancia − / +'],['F','Frecuencia (2,5 → 12 MHz)'],['G','Eco grande / tres vistas iguales'],['[ / ]','Foco más superficial / más profundo'],['H','Armónico (THI) sí / no'],['← → congelado','Recorrer el cine cuadro a cuadro'],['C','Doppler color'],['P / K','Doppler PW / CW'],['M','Modo M'],['Rueda sobre la eco','Profundidad (con Mayús: ganancia)'],['?','Mostrar u ocultar esta ayuda']]]
];

// ---- layout decisions (pure, tested in tests/layout.test.mjs) ----
// Smallest useful heights (px): the echo image, the image with a spectral or M-mode trace under it, a 3D view.
export const MIN_IMAGE=300,MIN_SPECTRAL=440,MIN_3D=150;
// Layout from the width of the practice area: wide ≥ 1180 · mid 900–1180 · narrow < 900 (image docked on top). 20 px of
// hysteresis around each limit: a scrollbar appearing or going must not flip the layout back and forth.
export function layoutMode(width,previous=null){
 const lo=previous==='narrow'?920:900,hi=previous==='mid'?1200:1180;
 return width<lo?'narrow':width<hi?'mid':'wide';
}
// «Eco grande»: chest and heart stacked in a column beside the image, or side by side at full height (chest | heart |
// image)? Stacked, each 3D picture gets half the height; on a short window that is too little to read the reference, while
// the image, limited by its height, has width to spare. Side by side when stacked they would be under 200 px (250 px to
// go back: no flip-flop) and the image keeps at least 440 px of width. The width of each 3D view depends only on the
// width available (never on heights: a narrower image wraps its toolbar, which would feed back). Returns {row, refWidth}.
export function refRow({ws,width,chrome,wasRow=false}){
 const each=ws/2-Math.max(chrome.patient,chrome.anatomy),refWidth=Math.round(Math.max(220,Math.min(300,.26*width))/10)*10;
 const row=each<(wasRow?250:200)&&width-2*refWidth>=440;
 return {row,refWidth:row?refWidth:null};
}
// Heights of the views. chrome.* is what each view needs besides its picture (heading, toolbar, card).
// Returns {ws, scan, dock, flow}: height of the grid of views, of the image when the views are stacked, of the docked
// image, and whether the deck follows in the page (true) instead of staying fixed at the bottom of the window.
export function planHeights({mode,big,row=false,reference=false,hidden=false,cabina,full=false,spectral=false,innerHeight,top=0,deck=0,chrome}){
 const image=spectral?MIN_SPECTRAL:MIN_IMAGE;
 if(mode==='narrow')return {ws:null,scan:null,flow:false,dock:Math.min(innerHeight-70,Math.max(chrome.scan+(spectral?330:230),Math.min(.5*innerHeight,470)))};
 if(hidden)return {ws:null,scan:null,dock:null,flow:cabina}; // a study or physics figure takes the place of the views
 // views stacked at their own heights (reference clip open, or three equal views without room for a row of three): the
 // page scrolls, so the deck scrolls with it
 if(reference||(!big&&mode!=='wide'))return {ws:null,dock:null,scan:Math.max(420,chrome.scan+image),flow:cabina};
 // «Eco grande» stacks chest and heart in one column (two equal rows) unless they stand side by side (row, see refRow)
 const need=big&&!row?Math.max(chrome.scan+image,2*(Math.max(chrome.patient,chrome.anatomy)+MIN_3D)+1):Math.max(chrome.scan+image,chrome.patient+MIN_3D+50,chrome.anatomy+MIN_3D+50);
 if(!cabina)return {scan:null,dock:null,flow:false,ws:Math.max(need,big?Math.min(.66*innerHeight,620):Math.max(385,Math.min(.43*innerHeight,590)))};
 if(mode==='wide'&&big&&!full)return {scan:null,dock:null,flow:false,ws:Math.max(need,Math.min(1100,innerHeight-top-14))}; // deck in a column beside the views
 // deck under the views: fixed at the bottom of the window only when the views keep a useful size above it; otherwise the
 // views take that size and the deck follows in the page (views + deck still fit one window once scrolled, when they can)
 const room=innerHeight-top-deck-14;
 return room>=need?{scan:null,dock:null,flow:false,ws:Math.min(820,room)}:{scan:null,dock:null,flow:true,ws:Math.max(need,Math.min(820,innerHeight-deck-16))};
}

export function mountCabina(api){
 // api: {nudge(key,delta), set(key,value), value(key), click(id), ready()}
 const main=document.querySelector('.practice-main'),workspace=document.querySelector('.workspace'),probe=document.querySelector('.probe-controls'),instrument=$('instrument');
 const deck=document.createElement('div');deck.id='deck';deck.className='deck';deck.setAttribute('aria-label','Sonda y consola');
 const probeHome=document.createComment('probe-controls'),instrumentHome=document.createComment('instrument');
 let on=false;
 // extra controls for the compact console: TGC popover, full console, shortcuts
 const tools=document.createElement('div');tools.className='deck-tools';
 tools.innerHTML='<button id="deck-reset" title="Vuelve la imagen a sus valores de partida">Restablecer imagen</button><button id="deck-tgc" aria-expanded="false" title="Compensación por profundidad">TGC ▴</button><button id="deck-keys" title="Atajos de teclado (?)">⌨ Atajos</button><button id="deck-full" aria-pressed="false" title="Muestra la consola completa (TGC, esfera, ayuda)">Consola completa</button>';
 const help=document.createElement('div');help.id='shortcut-help';help.className='shortcut-help';help.hidden=true;
 help.innerHTML=`<div class="shortcut-head"><strong>Atajos de teclado</strong><button id="shortcut-close" aria-label="Cerrar">×</button></div><div class="shortcut-cols">${SHORTCUTS.map(([t,rows])=>`<section><h3>${t}</h3><dl>${rows.map(([k,d])=>`<dt><kbd>${k}</kbd></dt><dd>${d}</dd>`).join('')}</dl></section>`).join('')}</div><p>Los atajos no actúan mientras escribes en un campo.</p>`;
 document.body.append(help);
 const sweep=$('sweep');const sweepHome=document.createComment('sweep');
 // in the cabina the two buttons of the probe (reset window, sweep) take the empty sixth cell of the grid of maneuvers:
 // beside the title they made it wrap or cut it whenever the panel was narrow
 const resetPose=$('reset-pose'),resetHome=document.createComment('reset-pose'),poseActions=document.createElement('div');poseActions.className='pose-actions';

 // ---- layout by the width the simulator really has ----
 // The breakpoints follow the width of the practice area (an open side panel or a zoomed browser narrow it without the
 // window changing), not the width of the window: see layoutMode and planHeights above.
 const root=document.documentElement,B=document.body.classList,scanView=document.querySelector('.workspace>.scan'),patient=workspace.querySelector('.patient'),anatomy=workspace.querySelector('.anatomy'),scanHome=document.createComment('scan');
 let mode=null,pref=false;
 // height a view needs besides its picture (heading, toolbar, card, foot)
 const chrome=view=>{let h=0;for(const c of view.children)if(!c.classList.contains('viewport')&&getComputedStyle(c).position!=='absolute')h+=c.offsetHeight;return h};
 const spectral=()=>{const t=$('dop-tools');return !!t&&!t.hidden};
 function fit(){
  const px=(k,v)=>v==null?root.style.removeProperty(k):root.style.setProperty(k,`${Math.round(v)}px`);
  const big=B.contains('echo-big');
  // Applying a plan can change what it was computed from (side by side, the image is narrower and its toolbar may wrap):
  // measure, plan and apply again until nothing changes, in this same call, so the page never shows an in-between state.
  for(let pass=0,last='';pass<4;pass++){
   const args={mode,big,row:B.contains('ref-row'),reference:workspace.classList.contains('with-reference'),hidden:!B.contains('phone-dock')&&!workspace.offsetParent,cabina:on,full:B.contains('console-full'),spectral:spectral(),
    innerHeight,top:workspace.getBoundingClientRect().top+scrollY,deck:on?deck.offsetHeight:0,chrome:{scan:chrome(scanView),patient:chrome(patient),anatomy:chrome(anatomy)}};
   // chest and heart side by side when stacked they would be too short (decided on the height the stacked layout would get)
   const stacked=planHeights({...args,row:false}),ref=big&&stacked.ws!=null?refRow({ws:stacked.ws,width:workspace.clientWidth,chrome:args.chrome,wasRow:args.row}):{row:false,refWidth:null};
   const plan=ref.row?planHeights({...args,row:true}):stacked,key=JSON.stringify([plan,ref]);
   if(key===last)break;last=key;
   B.toggle('ref-row',ref.row);px('--ref-w',ref.refWidth);px('--ws-h',plan.ws);px('--scan-h',plan.scan);px('--dock-h',plan.dock);B.toggle('deck-flow',!!plan.flow);
  }
 }
 // the cabina is what the user chose (pref) unless the image is docked (narrow): there the classic stack is used
 function apply(){
  const v=pref&&!B.contains('phone-dock');
  if(v!==on){on=v;B.toggle('cabina',on);
   if(on){probe.before(probeHome);instrument.before(instrumentHome);sweep.before(sweepHome);workspace.after(deck);deck.append(probe,instrument);instrument.append(tools);resetPose.before(resetHome);poseActions.append(resetPose,sweep);$('pose-controls').append(poseActions)}
   else{probeHome.replaceWith(probe);instrumentHome.replaceWith(instrument);sweepHome.replaceWith(sweep);resetHome.replaceWith(resetPose);poseActions.remove();tools.remove();deck.remove();instrument.classList.remove('full','tgc-open');B.remove('deck-flow','console-full');const f=tools.querySelector('#deck-full');f.setAttribute('aria-pressed','false');f.textContent='Consola completa'}}
  $('layout-toggle').textContent=pref?'Diseño: cabina':'Diseño: clásico';$('layout-toggle').setAttribute('aria-pressed',String(pref));
 }
 function enable(v){pref=v;try{localStorage.setItem(KEY,v?'cabina':'clasico')}catch{}apply();dispatchEvent(new Event('resize'));requestAnimationFrame(fit)}
 // narrow: the echo image leaves the grid of views and is docked at the top (sticky) while probe, console and 3D views scroll under it
 function dock(v){if(v===B.contains('phone-dock'))return;B.toggle('phone-dock',v);if(v){scanView.before(scanHome);workspace.before(scanView)}else scanHome.replaceWith(scanView)}
 function layout(){
  if(document.body.classList.contains('explore'))return; // modo Explorar has its own layout (explore.mjs)
  const w=main.clientWidth;if(!w)return;
  const next=layoutMode(w,mode);
  if(next!==mode){mode=next;for(const m of ['wide','mid','narrow'])B.toggle('lay-'+m,m===mode);dock(mode==='narrow');apply();dispatchEvent(new Event('resize'))}
  fit();
 }
 const watch=new ResizeObserver(()=>layout());for(const e of [main,deck,scanView.querySelector('.scan-modes'),$('view-card'),anatomy.querySelector('.view-heading'),patient.querySelector('.view-heading')])if(e)watch.observe(e);
 addEventListener('resize',layout);
 const changed=new MutationObserver(()=>fit());changed.observe(workspace,{attributes:true,attributeFilter:['class']}); // reference clip opened or closed
 for(const f of [...document.querySelectorAll('.study-figure'),$('dop-tools'),$('color-tools'),$('echo-tools'),$('sim-tools')])if(f)changed.observe(f,{attributes:true,attributeFilter:['hidden']}); // a figure replaces the views; a spectral trace needs a taller image
 tools.querySelector('#deck-reset').onclick=()=>$('console-auto').click();
 tools.querySelector('#deck-tgc').onclick=e=>{const open=instrument.classList.toggle('tgc-open');e.currentTarget.setAttribute('aria-expanded',String(open))};
 tools.querySelector('#deck-full').onclick=e=>{const full=instrument.classList.toggle('full');e.currentTarget.setAttribute('aria-pressed',String(full));e.currentTarget.textContent=full?'Consola compacta':'Consola completa';B.toggle('console-full',full);requestAnimationFrame(layout)};
 const toggleHelp=()=>{help.hidden=!help.hidden};tools.querySelector('#deck-keys').onclick=toggleHelp;help.querySelector('#shortcut-close').onclick=()=>help.hidden=true;
 $('layout-toggle').onclick=()=>enable(!pref);

 // keyboard: ignored while typing or while a knob/slider/trackball has the focus (they use the arrows themselves)
 addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey||!api.ready())return;const t=e.target;
  if(t.closest?.('input,select,textarea,[role=slider],.trackball,dialog,[contenteditable]'))return;
  const fine=e.shiftKey,k=e.key.length===1?e.key.toLowerCase():e.key;let done=true;
  const mm=fine?.001:.003,deg=fine?1:4;
  if(api.frozen?.()&&(k==='ArrowLeft'||k==='ArrowRight')){api.cine?.(k==='ArrowLeft'?-1:1);e.preventDefault();return}
  switch(k){
   case 'ArrowLeft':api.nudge('x',-mm);break;case 'ArrowRight':api.nudge('x',mm);break;
   case 'ArrowUp':api.nudge('z',mm);break;case 'ArrowDown':api.nudge('z',-mm);break;
   case 'q':api.nudge('rotation',-deg*2);break;case 'e':api.nudge('rotation',deg*2);break;
   case 'w':api.nudge('tilt',deg);break;case 's':api.nudge('tilt',-deg);break;
   case 'a':api.nudge('rock',-deg);break;case 'd':api.nudge('rock',deg);break;
   case 'g':bigBtn.click();break;
   case 'r':api.click('reset-pose');break;case 'b':api.click('sweep');break;
   case ' ':api.click('freeze');break;
   case '+':case '=':api.set('depth',api.value('depth')+(fine?.005:.01));break;case '-':case '_':api.set('depth',api.value('depth')-(fine?.005:.01));break;
   case ',':api.set('gain',api.value('gain')-.1);break;case '.':api.set('gain',api.value('gain')+.1);break;
   case 'f':{const F=[2.5,3,4,5,6,7,8,10,12],i=F.findIndex(f=>f>api.value('freq')+1e-6);api.set('freq',F[i<0?0:i]);break}
   case '[':api.set('focus',api.value('focus')-.05);break;case ']':api.set('focus',api.value('focus')+.05);break;case 'h':api.click('console-thi');break;
   case 'c':api.click('console-color');break;case 'p':api.click('console-pw');break;case 'm':api.click('console-m');break;case 'k':api.click('console-cw');break;
   case '?':toggleHelp();break;case 'Escape':if(!help.hidden)help.hidden=true;else done=false;break;
   default:done=false}
  if(done){e.preventDefault();e.stopPropagation()}
 });
 // wheel on the echo image: depth (Shift: gain)
 $('scan').addEventListener('wheel',e=>{if(!api.ready())return;e.preventDefault();const s=e.deltaY<0?1:-1;if(e.shiftKey)api.set('gain',api.value('gain')+.1*s);else api.set('depth',api.value('depth')-.01*s)},{passive:false});


 // «Eco grande»: the image is the main object; the probe on the chest and the heart stack in a narrow column beside it
 const BIG='cardiolab.echoBig.v1',bigBtn=document.createElement('button');bigBtn.id='echo-big';bigBtn.className='echo-big-toggle';
 bigBtn.title='Eco grande: el tórax y el corazón se apilan a la izquierda (tecla G)';
 function setBig(v){document.body.classList.toggle('echo-big',v);bigBtn.setAttribute('aria-pressed',String(v));bigBtn.textContent=v?'⤡ Tres vistas':'⤢ Eco grande';
  bigBtn.title=v?'Vuelve a las tres vistas del mismo tamaño (tecla G)':'Eco grande: el tórax y el corazón se apilan a la izquierda (tecla G)';try{localStorage.setItem(BIG,v?'1':'0')}catch{}dispatchEvent(new Event('resize'));requestAnimationFrame(fit)}
 bigBtn.onclick=()=>setBig(!document.body.classList.contains('echo-big'));
 document.querySelector('.scan .scan-meta')?.prepend(bigBtn);
 let big=null;try{big=localStorage.getItem(BIG)}catch{}
 setBig(big?big==='1':true);

 let saved=null;try{saved=localStorage.getItem(KEY)}catch{}
 pref=saved?saved==='cabina':true;layout();apply();requestAnimationFrame(layout);
 return {enable,get on(){return on},get mode(){return mode},fit};
}
