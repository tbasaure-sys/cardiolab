// Systolic function laboratory: the patient (how well each ventricle contracts), the methods (what each one measures, how
// it is acquired, its formula, limits and typical errors) and the arithmetic of each method on what the user traces or
// measures in the simulator. Pure: no DOM, no engine. The panel (function-panel.mjs) puts it on screen; the worker moves the
// heart with HeartMotion.setFunction and adds the mitral regurgitation jet whose rise gives dP/dt (flow.mjs).
// Sources (lessons/sources.json): ase2024 (acquisition, end-diastole / end-systole, short-axis level, biplane Simpson,
// area–length, TAPSE, FAC, strain), lai2016 (chapter 7: dP/dt from the mitral regurgitation jet, 32 mmHg between 1 and
// 3 m/s, normal ≥ 1200 mmHg/s; shortening fraction 28–38 %; method of discs; indices by family and their load dependence;
// appendix: volume = 5/6 · area · length), lang2015 (adult EF limits), sawada2023 (adult RV FAC and TAPSE). The text is a
// summary written for this simulator, not a copy. Model values (EF of each level, pressures, dP/dt of each level) are
// teaching assumptions and say so on screen.
export const FUNCTION_SOURCES=['ase2024','lai2016','lang2015','sawada2023','docencia'];

// Left ventricle: fraction of the normal contraction (HeartMotion.setFunction), the rate of pressure rise the mitral
// regurgitation jet shows, how much the systolic pressure falls and the left atrial pressure assumed (model assumptions).
export const LV_LEVELS=[
 {id:'normal',name:'Normal',lv:1,dpdt:1400,sbp:1,lap:8},
 {id:'leve',name:'Disfunción leve',lv:.8,dpdt:1000,sbp:.97,lap:11},
 {id:'moderada',name:'Disfunción moderada',lv:.6,dpdt:750,sbp:.92,lap:15},
 {id:'grave',name:'Disfunción grave',lv:.42,dpdt:500,sbp:.85,lap:20}];
export const RV_LEVELS=[{id:'normal',name:'Normal',rv:1},{id:'disminuida',name:'Disminuida',rv:.5}];
export const levelOf=(list,id)=>list.find(l=>l.id===id)||list[0];
// what the worker needs for a patient: {lv, rv, mr:{dpdt, gradient}|null}. `sbp` = systolic pressure for the age (mmHg).
export function functionSpec({lv='normal',rv='normal',mr=true}={},sbp=100){const L=levelOf(LV_LEVELS,lv),R=levelOf(RV_LEVELS,rv);
 return {lv:L.lv,rv:R.rv,mr:mr?{dpdt:L.dpdt,gradient:Math.max(40,Math.round(sbp*L.sbp-L.lap))}:null}}
export const isNormal=s=>!s||((s.lv||'normal')==='normal'&&(s.rv||'normal')==='normal');

// ---------------------------------------------------------------- pressure rise and the regurgitant velocity
// LV − LA pressure difference (mmHg) `x` ms after it starts to rise at `rate` mmHg/s toward `top`: a short curved start
// (to 3 mmHg), then a straight rise — so the time between 4 and 36 mmHg (1 and 3 m/s) is exactly 32/rate — and a rounded
// approach to the plateau. The same shape, mirrored, is the fall during isovolumic relaxation.
export function pressureRamp(x,rate,top){if(!(x>0))return 0;const r=rate/1000,p0=3,x0=2*p0/r;if(x<=x0)return r/(2*x0)*x*x;
 const p1=Math.max(.75*top,Math.min(top,38)),x1=x0+(p1-p0)/r;if(x<=x1)return p0+r*(x-x0);const rest=top-p1;return rest<=0?top:top-rest*Math.exp(-(x-x1)*r/rest)}
// velocity of the regurgitant jet (m/s, simplified Bernoulli) `ms` after mitral closure, the valve opening at `open` ms
export function mrVelocity(ms,{dpdt=1200,gradient=90,relax=null,delay=12,open=300}){
 const p=Math.min(pressureRamp(ms-delay,dpdt,gradient),pressureRamp(open-ms,relax||dpdt,gradient));return p>0?Math.sqrt(p/4):0}
// what the Doppler method reads on that jet: 32 mmHg over the time between 1 and 3 m/s on the upstroke (ms resolution `dt`)
export function dpdtOfJet(spec,{dt=.25}={}){let t1=null,t3=null;for(let ms=0;ms<(spec.open??300);ms+=dt){const v=mrVelocity(ms,spec);if(t1==null&&v>=1)t1=ms;if(v>=3){t3=ms;break}}
 return t1!=null&&t3!=null&&t3>t1?{t1,t3,ms:t3-t1,dpdt:32000/(t3-t1)}:null}
export const dpdtFromInterval=ms=>ms>0?32000/ms:null;

// ---------------------------------------------------------------- geometry of a tracing (points [x, y] in metres)
export const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
export function polygonArea(p){let a=0;for(let i=0;i<p.length;i++){const q=p[(i+1)%p.length];a+=p[i][0]*q[1]-q[0]*p[i][1]}return Math.abs(a)/2}
export function pathLength(p){let l=0;for(let i=1;i<p.length;i++)l+=dist(p[i-1],p[i]);return l}
// A ventricle traced from one hinge of the atrioventricular valve, round the apex, to the other hinge (the straight line
// that closes it is the valve plane). Long axis: from the middle of that line to the farthest point of the tracing.
// Discs: `n` slices perpendicular to the long axis, each with the width of the tracing at its middle.
export function ventricleTrace(p,n=20){
 if(!p||p.length<3)return null;const a=p[0],b=p.at(-1),base=[(a[0]+b[0])/2,(a[1]+b[1])/2];let apex=p[0],L=0;for(const q of p){const d=dist(q,base);if(d>L){L=d;apex=q}}
 if(!(L>0))return null;const ax=[(apex[0]-base[0])/L,(apex[1]-base[1])/L],pe=[-ax[1],ax[0]],widths=[];
 for(let i=0;i<n;i++){const h=(i+.5)/n*L;let lo=Infinity,hi=-Infinity;
  for(let k=0;k<p.length;k++){const u=p[k],v=p[(k+1)%p.length],hu=(u[0]-base[0])*ax[0]+(u[1]-base[1])*ax[1],hv=(v[0]-base[0])*ax[0]+(v[1]-base[1])*ax[1];
   if((hu-h)*(hv-h)>0||hu===hv)continue;const t=(h-hu)/(hv-hu),x=u[0]+(v[0]-u[0])*t,y=u[1]+(v[1]-u[1])*t,w=(x-base[0])*pe[0]+(y-base[1])*pe[1];if(w<lo)lo=w;if(w>hi)hi=w}
  widths.push(hi>lo?hi-lo:0)}
 return {area:polygonArea(p),length:L,base,apex,widths,annulus:dist(a,b),contour:pathLength(p)}}
// method of discs: one plane (each disc a circle) or two orthogonal planes (each disc an ellipse); the longer of the two
// long axes is used. Metres in, millilitres out.
export function discVolume(t4,t2=null){if(!t4)return null;const n=t4.widths.length,L=t2?Math.max(t4.length,t2.length):t4.length;let s=0;
 for(let i=0;i<n;i++)s+=t4.widths[i]*(t2?t2.widths[i]:t4.widths[i]);return Math.PI/4*s*L/n*1e6}
// area–length («bullet»): 5/6 · short-axis area · long-axis length. m² and m in, mL out.
export const bulletVolume=(area,length)=>area>0&&length>0?5/6*area*length*1e6:null;
export const fraction=(d,s)=>d>0&&s>=0&&s<=d?(d-s)/d:null; // EF, FAC, shortening fraction: (diastole − systole)/diastole
export const strain=(l0,l)=>l0>0&&l>0?(l-l0)/l0:null; // Lagrangian strain: negative when it shortens

// ---------------------------------------------------------------- the methods
// slot kinds: 'trace' (closed tracing on the frozen image; shape 'ventricle' = hinge → apex → hinge, 'area' = closed
// contour, 'line' = two points), 'm' (M-mode calliper, mm), 'time' (two points on the spectral strip, ms).
// phase: 'ed' | 'es' (which frame the tracing belongs to). view: where to acquire it (views.mjs id).
export const FAMILIES={eyeccion:{name:'Fase de eyección',text:'Cuánto se achica la cavidad entre el final de la diástole y el final de la sístole. Fáciles de entender y de comunicar, pero dependen de la precarga, de la poscarga y de la forma que se le supone al ventrículo.'},
 longitudinal:{name:'Función longitudinal',text:'Cuánto baja la base hacia el ápex. Las fibras longitudinales son subendocárdicas y suelen alterarse antes que la fracción de eyección; un punto del anillo resume un solo segmento de pared.'},
 isovolumetrica:{name:'Fase isovolumétrica',text:'Con qué rapidez sube la presión antes de que se abra la válvula aórtica. No depende de la geometría ni de la poscarga, sí de la precarga, y exige medir intervalos muy cortos.'},
 deformacion:{name:'Deformación del miocardio',text:'Cuánto se acorta el propio músculo (strain), no la cavidad. Menos dependiente del ángulo y de la geometría; depende del equipo, del programa y de la calidad de imagen.'},
 tiempos:{name:'Intervalos de tiempo',text:'Reparto del ciclo entre contracción y relajación isovolumétricas y eyección. Mezcla función sistólica y diastólica y depende de la carga.'}};

export const METHODS=[
 {id:'fa',name:'Fracción de acortamiento (FA)',short:'FA',family:'eyeccion',ventricle:'VI',sources:['ase2024','lai2016'],
  measures:'El cambio del diámetro menor del VI entre diástole y sístole: función radial de dos paredes (septo y pared posterior) a un solo nivel.',
  acquire:['Eje corto paraesternal (o eje largo) a la altura de las puntas de los velos mitrales en el niño pequeño y de los músculos papilares en el mayor; el ventrículo debe verse redondo.','Modo M con la línea perpendicular al septo y a la pared posterior, por el centro de la cavidad; o cáliper sobre la imagen 2D.','Diástole: el diámetro mayor (cuadro del cierre mitral). Sístole: el menor (justo antes de que abra la mitral).'],
  formula:'FA = (DdVI − DsVI) / DdVI',normal:'28–38 % (Lai 2016). Los Z-score de la PHN se calcularon con medidas 2D, no con modo M.',
  limits:['Supone que todo el ventrículo se contrae como esos dos segmentos: falla con alteraciones regionales.','Un septo aplanado o paradójico (sobrecarga del VD, bloqueo de rama, postoperatorio) la falsea aunque el VI funcione bien.','Depende de la precarga y de la poscarga.'],
  errors:['Línea oblicua: sobreestima ambos diámetros.','Medir demasiado apical o sobre un músculo papilar.','Tomar la sístole en el punto de máxima excursión del septo y no en el diámetro mínimo.'],
  slots:[{id:'dd',label:'DdVI · diástole',kind:'m',m:'LVIDd',view:'psaxPM'},{id:'ds',label:'DsVI · sístole',kind:'m',m:'LVIDs',view:'psaxPM'}]},
 {id:'simpson',name:'Fracción de eyección por Simpson biplano',short:'FE Simpson',family:'eyeccion',ventricle:'VI',sources:['ase2024','lai2016','lang2015'],
  measures:'El volumen del VI como una pila de discos elípticos cuyos dos diámetros salen de dos planos apicales ortogonales. Es el método 2D que menos geometría supone.',
  acquire:['Apical de cuatro y de dos cámaras sin acortar el ápex: el eje largo debe ser el máximo y parecido en ambos planos. Ajusta la profundidad (y el zoom) para que el ventrículo ocupe casi todo el sector.','Congela y recorre el bucle: fin de diástole = cuadro del cierre mitral (cavidad máxima); fin de sístole = cuadro previo a la apertura mitral (cavidad mínima).','Traza el endocardio de un punto de inserción mitral al otro pasando por el ápex; los músculos papilares y las trabéculas quedan dentro de la cavidad. La recta que cierra es el plano del anillo.'],
  formula:'V = π/4 · Σ(aᵢ · bᵢ) · L/n   ·   FE = (VTD − VTS) / VTD',normal:'Adultos: 52–72 % en hombres y 54–74 % en mujeres (Lang 2015). En niños se usa el mismo orden de magnitud; interpreta con los valores de tu laboratorio.',
  limits:['Depende de ver bien el endocardio en todo el contorno.','Un ápex acortado subestima los volúmenes (y puede falsear la FE).','Depende de la carga; con insuficiencia mitral o CIV la FE sobreestima la función.'],
  errors:['Ápex acortado: sonda demasiado alta o medial.','Incluir el tracto de salida o cortar la base por debajo del anillo.','Trazar por dentro de las trabéculas.','Elegir mal los cuadros de fin de diástole y fin de sístole.'],
  slots:[{id:'a4d',label:'A4C · fin de diástole',kind:'trace',shape:'ventricle',phase:'ed',view:'a4c'},{id:'a4s',label:'A4C · fin de sístole',kind:'trace',shape:'ventricle',phase:'es',view:'a4c'},
   {id:'a2d',label:'A2C · fin de diástole',kind:'trace',shape:'ventricle',phase:'ed',view:'a2c'},{id:'a2s',label:'A2C · fin de sístole',kind:'trace',shape:'ventricle',phase:'es',view:'a2c'}]},
 {id:'bala',name:'Fracción de eyección por área–longitud (5/6 · A · L)',short:'FE área–longitud',family:'eyeccion',ventricle:'VI',sources:['ase2024','lai2016'],
  measures:'El volumen del VI como una «bala»: el área del eje corto por la longitud del eje largo. Es el método con el que se construyeron valores normales pediátricos de volumen y masa.',
  acquire:['Área: eje corto paraesternal a la altura de los músculos papilares; traza el endocardio dejando los papilares dentro.','Longitud: en apical cuatro cámaras (o subcostal), del centro del anillo mitral al endocardio del ápex.','Las dos medidas en fin de diástole y en fin de sístole.'],
  formula:'V = 5/6 · área · longitud   ·   FE = (VTD − VTS) / VTD',normal:'Los mismos límites de FE que por Simpson; los volúmenes se indexan por superficie corporal.',
  limits:['Supone un ventrículo con forma de bala: falla si el VI está deformado (septo aplanado, aneurisma).','Un solo eje corto representa toda la cavidad.'],
  errors:['Eje corto oblicuo (ovalado): sobreestima el área.','Longitud medida en una vista con el ápex acortado.'],
  slots:[{id:'ad',label:'Área del eje corto · diástole',kind:'trace',shape:'area',phase:'ed',view:'psaxPM'},{id:'as',label:'Área del eje corto · sístole',kind:'trace',shape:'area',phase:'es',view:'psaxPM'},
   {id:'ld',label:'Longitud · diástole',kind:'trace',shape:'line',phase:'ed',view:'a4c'},{id:'ls',label:'Longitud · sístole',kind:'trace',shape:'line',phase:'es',view:'a4c'}]},
 {id:'mapse',name:'MAPSE · excursión sistólica del anillo mitral',short:'MAPSE',family:'longitudinal',ventricle:'VI',sources:['lai2016'],
  measures:'Cuántos milímetros baja el anillo mitral lateral hacia el ápex en sístole: función longitudinal del VI, sin trazar bordes.',
  acquire:['Apical cuatro cámaras con el ápex arriba y la pared lateral bien alineada con el haz.','Modo M con la línea sobre el anillo mitral lateral, paralela al movimiento del anillo.','Mide del punto más bajo (fin de diástole) al más alto (fin de sístole) de la línea del anillo.'],
  formula:'MAPSE = desplazamiento del anillo (mm)',normal:'Aumenta con el tamaño del corazón: usa valores por edad o superficie corporal. El simulador no incorpora una tabla pediátrica.',
  limits:['Un punto del anillo: no ve alteraciones regionales de otros segmentos.','Depende del tamaño del corazón y del ángulo entre la línea y el movimiento.'],
  errors:['Línea oblicua al movimiento: subestima.','Medir la pared y no el anillo.'],
  slots:[{id:'mapse',label:'Excursión del anillo mitral lateral',kind:'m',m:'MAPSE',view:'a4c'}]},
 {id:'tapse',name:'TAPSE · excursión sistólica del anillo tricuspídeo',short:'TAPSE',family:'longitudinal',ventricle:'VD',sources:['ase2024','lai2016','sawada2023'],
  measures:'Cuántos milímetros baja el anillo tricuspídeo lateral hacia el ápex: la función longitudinal de la pared libre del VD, que es la que más aporta a su eyección.',
  acquire:['Apical cuatro cámaras (mejor centrada en el VD), con la pared libre alineada con el haz.','Modo M sobre el anillo tricuspídeo lateral, paralelo a su movimiento.','Del punto más bajo al más alto de la línea del anillo.'],
  formula:'TAPSE = desplazamiento del anillo (mm)',normal:'Adultos: 22,5 ± 3,7 mm (Sawada 2023); más de 15 mm (Lai 2016). En niños depende del tamaño: usa valores por edad.',
  limits:['Regional: solo la base de la pared libre. Tras cirugía del tracto de salida (Fallot) se relaciona poco con la FE global del VD.','Depende del ángulo y de la carga.'],
  errors:['Línea oblicua: subestima.','Confundir el movimiento de todo el corazón con el del anillo.'],
  slots:[{id:'tapse',label:'Excursión del anillo tricuspídeo lateral',kind:'m',m:'TAPSE',view:'a4cRV'}]},
 {id:'fac',name:'Cambio fraccional de área del VD (FAC)',short:'FAC VD',family:'eyeccion',ventricle:'VD',sources:['ase2024','sawada2023'],
  measures:'Cuánto se reduce el área del VD en la apical de cuatro cámaras: suma la función longitudinal y la radial de la entrada y el ápex, sin el tracto de salida.',
  acquire:['Apical cuatro cámaras centrada en el VD, con todo el VD (ápex y pared libre) dentro del sector.','Traza el endocardio del anillo tricuspídeo lateral al septal pasando por el ápex, con trabéculas y banda moderadora dentro de la cavidad.','Fin de diástole y fin de sístole.'],
  formula:'FAC = (área TD − área TS) / área TD',normal:'Adultos: 42,9 ± 4,2 % (Sawada 2023).',
  limits:['Un solo plano de un ventrículo de forma compleja; ignora el tracto de salida.','La pared libre trabeculada es difícil de delimitar.'],
  errors:['Vista no centrada en el VD: la pared libre se sale del sector.','Trazar por dentro de las trabéculas.'],model:'Límite declarado del modelo: la pared libre del VD se cierra menos que en un corazón real y el FAC del corazón «normal» del simulador queda bajo (≈ 20 %). Sirve para practicar el trazado y compararlo con el valor del modelo, no como referencia de normalidad.',
  slots:[{id:'ad',label:'Área del VD · fin de diástole',kind:'trace',shape:'ventricle',phase:'ed',view:'a4cRV'},{id:'as',label:'Área del VD · fin de sístole',kind:'trace',shape:'ventricle',phase:'es',view:'a4cRV'}]},
 {id:'dpdt',name:'dP/dt por la insuficiencia mitral',short:'dP/dt',family:'isovolumetrica',ventricle:'VI',sources:['lai2016'],
  measures:'La velocidad a la que el VI levanta presión durante la contracción isovolumétrica. Como la presión de la aurícula casi no cambia en ese instante, la subida de la velocidad del chorro de insuficiencia mitral es la subida de la presión ventricular.',
  acquire:['Apical cuatro cámaras, Doppler continuo alineado con el chorro de insuficiencia mitral (color para encontrarlo).','Sube la velocidad de barrido al máximo y ajusta escala y línea de base: la subida debe verse limpia.','Mide el tiempo entre 1 m/s y 3 m/s en el borde de subida: entre esos dos puntos la presión sube 32 mmHg (4·3² − 4·1²).'],
  formula:'dP/dt = 32 mmHg / Δt (s)',normal:'VI normal: 1200 mmHg/s o más (Lai 2016).',
  limits:['Necesita insuficiencia mitral con un registro continuo nítido.','El intervalo es muy corto (≈ 25 ms): poca reproducibilidad.','No depende de la poscarga ni de la geometría; sí de la precarga.'],
  errors:['Barrido lento: un píxel son varios milisegundos.','Medir en el borde tenue externo del espectro (ensanchamiento espectral): acorta el intervalo y sobreestima el dP/dt; usa el borde denso.','Medir sobre un chorro mal alineado o incompleto.','Medir en la bajada del chorro.'],model:'El simulador añade una insuficiencia mitral leve para poder medir; su velocidad máxima sale de la presión sistólica supuesta para la edad menos la presión auricular del modelo.',
  slots:[{id:'dt',label:'Δt entre 1 y 3 m/s',kind:'time',view:'a4c'}]},
 {id:'gls',name:'Strain longitudinal global (GLS)',short:'GLS',family:'deformacion',ventricle:'VI',sources:['ase2024','lai2016'],
  measures:'El porcentaje en que se acorta el miocardio de la base al ápex entre diástole y sístole. El equipo lo calcula siguiendo el moteado (speckle tracking) segmento a segmento en las tres vistas apicales; el valor es negativo porque el músculo se acorta.',
  acquire:['Apicales de cuatro, dos y tres cámaras, sin acortar, con buena definición del endocardio y frecuencia de cuadros alta.','El programa sigue el miocardio; se revisa que el seguimiento sea correcto en cada segmento.','Aquí se aproxima con tus trazados de Simpson: la longitud del contorno endocárdico en diástole y en sístole.'],
  formula:'Strain = (L sístole − L diástole) / L diástole',normal:'Más negativo es mejor. La guía ASE 2024 sitúa el límite de lo normal del VI alrededor de −17 a −18 %; depende del equipo y del programa.',
  limits:['Los valores cambian entre fabricantes y versiones de programa.','Exige buena imagen en todos los segmentos.','Sigue dependiendo de la carga.'],
  errors:['Vista acortada: el ápex no se sigue.','Comparar valores de equipos distintos.'],model:'El simulador no hace speckle tracking: calcula el acortamiento de tu contorno y lo compara con el del mismo contorno llevado por el movimiento del modelo. Límite declarado: en el corazón normal del modelo ese acortamiento ronda −10 a −14 %, menos que el strain de un corazón real.',
  slots:[{id:'a4d',label:'A4C · fin de diástole',kind:'trace',shape:'ventricle',phase:'ed',view:'a4c',shared:'simpson'},{id:'a4s',label:'A4C · fin de sístole',kind:'trace',shape:'ventricle',phase:'es',view:'a4c',shared:'simpson'}]},
 {id:'sprime',name:'Onda s′ del anillo (Doppler tisular)',short:'s′',family:'longitudinal',ventricle:'VI y VD',sources:['ase2024','lai2016'],theory:true,
  measures:'La velocidad máxima con que el anillo mitral (septal y lateral) o tricuspídeo baja hacia el ápex en sístole. Es la derivada en el tiempo de lo que miden MAPSE y TAPSE.',
  acquire:['Apical cuatro cámaras, Doppler pulsado tisular con el volumen de muestra en el miocardio junto al anillo.','Haz paralelo al movimiento longitudinal; escala baja (≈ 20 cm/s) y filtros de pared bajos.','Se mide el pico de la onda sistólica positiva.'],
  formula:'s′ = velocidad sistólica máxima del anillo (cm/s)',normal:'Aumenta con la edad; usa valores por edad. Adultos, anillo tricuspídeo: 13,4 ± 2,7 cm/s (Sawada 2023).',
  limits:['Depende del ángulo y del arrastre de los segmentos vecinos.','Regional: un punto del anillo.'],errors:['Volumen de muestra sobre la válvula o la cavidad.','Mala alineación.'],model:'El simulador no tiene Doppler tisular: esta ficha es teórica.',slots:[]},
 {id:'mpi',name:'Índice de rendimiento miocárdico (MPI, Tei)',short:'MPI',family:'tiempos',ventricle:'VI y VD',sources:['lai2016'],theory:true,
  measures:'La proporción del ciclo que el ventrículo gasta en las dos fases isovolumétricas respecto de la eyección. Sube cuando empeora la función sistólica, la diastólica o ambas.',
  acquire:['a: del cierre a la apertura de la válvula auriculoventricular (fin de la onda A al inicio de la E siguiente), con Doppler pulsado de entrada.','b: tiempo de eyección, con Doppler pulsado en el tracto de salida.','Con Doppler tisular se miden los tres intervalos en el mismo latido.'],
  formula:'MPI = (TCIV + TRIV) / TE = (a − b) / b',normal:'No se incorpora un valor de referencia pediátrico.',
  limits:['No separa sístole de diástole y depende mucho de la carga.','En el VD normal casi no hay fases isovolumétricas: su uso es conceptualmente discutible (Lai 2016).'],errors:['Medir a y b en latidos con frecuencia distinta.'],model:'Los tiempos isovolumétricos del modelo son fijos y no cambian con la función: esta ficha es teórica. El cáliper de tiempo del espectro sí permite practicar la medida de intervalos.',slots:[]}];
export const methodById=id=>METHODS.find(m=>m.id===id)||null;

// ---------------------------------------------------------------- results
// `v`: the user's values by slot id (trace slots: {trace:ventricleTrace|{area}|{length}, phase, points}; m: mm; time: ms).
// Returns {ready, values:[{label, text, value}], main:{label, value, unit}} or {ready:false, missing:n}.
const pct=x=>x==null?null:x*100;
export function compute(id,v){
 const need=methodById(id)?.slots||[],missing=need.filter(s=>v?.[s.id]==null).length;if(!need.length)return {ready:false,theory:true};
 const out=(main,values=[])=>({ready:true,main,values});
 if(id==='fa'){if(missing)return {ready:false,missing};const fa=fraction(v.dd,v.ds);return fa==null?{ready:false,missing:0,bad:'El diámetro sistólico debe ser menor que el diastólico.'}:out({label:'FA',value:pct(fa),unit:'%'},[{label:'DdVI',value:v.dd,unit:'mm'},{label:'DsVI',value:v.ds,unit:'mm'}])}
 if(id==='simpson'){const d4=v?.a4d?.trace,s4=v?.a4s?.trace,d2=v?.a2d?.trace,s2=v?.a2s?.trace;if(!d4||!s4)return {ready:false,missing};
  const bi=!!(d2&&s2),edv=discVolume(d4,bi?d2:null),esv=discVolume(s4,bi?s2:null),ef=fraction(edv,esv);
  return ef==null?{ready:false,missing:0,bad:'El volumen sistólico debe ser menor que el diastólico: revisa qué cuadro trazaste.'}:out({label:bi?'FE biplano':'FE (solo 4C)',value:pct(ef),unit:'%'},[{label:'VTD',value:edv,unit:'mL'},{label:'VTS',value:esv,unit:'mL'},{label:'Eje largo 4C',value:d4.length*1000,unit:'mm'},...(bi?[{label:'Eje largo 2C',value:d2.length*1000,unit:'mm'}]:[])])}
 if(id==='bala'){if(missing)return {ready:false,missing};const edv=bulletVolume(v.ad.trace.area,v.ld.trace.length),esv=bulletVolume(v.as.trace.area,v.ls.trace.length),ef=fraction(edv,esv);
  return ef==null?{ready:false,missing:0,bad:'El volumen sistólico debe ser menor que el diastólico.'}:out({label:'FE',value:pct(ef),unit:'%'},[{label:'VTD',value:edv,unit:'mL'},{label:'VTS',value:esv,unit:'mL'}])}
 if(id==='mapse'||id==='tapse'){if(missing)return {ready:false,missing};return out({label:id.toUpperCase(),value:v[id],unit:'mm'})}
 if(id==='fac'){if(missing)return {ready:false,missing};const f=fraction(v.ad.trace.area,v.as.trace.area);
  return f==null?{ready:false,missing:0,bad:'El área sistólica debe ser menor que la diastólica.'}:out({label:'FAC',value:pct(f),unit:'%'},[{label:'Área TD',value:v.ad.trace.area*1e4,unit:'cm²'},{label:'Área TS',value:v.as.trace.area*1e4,unit:'cm²'}])}
 if(id==='dpdt'){if(missing)return {ready:false,missing};const d=dpdtFromInterval(v.dt);return d==null?{ready:false,missing:1}:out({label:'dP/dt',value:d,unit:'mmHg/s'},[{label:'Δt',value:v.dt,unit:'ms'}])}
 if(id==='gls'){const d=v?.a4d?.trace,s=v?.a4s?.trace;if(!d||!s)return {ready:false,missing};const e=strain(d.contour,s.contour);return out({label:'Acortamiento longitudinal del contorno',value:pct(e),unit:'%'},[{label:'Contorno TD',value:d.contour*1000,unit:'mm'},{label:'Contorno TS',value:s.contour*1000,unit:'mm'}])}
 return {ready:false,theory:true};
}
// How far the measurement is from the model, in words. `kind`: 'pct' (percentage points) or 'rel' (relative).
export function verdict(measured,truth,{kind='rel',ok=.1,near=.2}={}){if(measured==null||truth==null)return null;
 const d=kind==='pct'?Math.abs(measured-truth):Math.abs(measured-truth)/Math.max(1e-9,Math.abs(truth)),lim=kind==='pct'?[ok*100,near*100]:[ok,near];
 return d<=lim[0]?'bien':d<=lim[1]?'cerca':'lejos'}
// grade of LV function from an ejection fraction (%), for the blind patient: the nearest level of the model
export function nearestLevel(ef,truthByLevel){let best=null;for(const [id,t] of Object.entries(truthByLevel||{})){const d=Math.abs(t-ef);if(!best||d<best.d)best={id,d}}return best?.id||null}
