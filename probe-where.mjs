// Where the probe is on the chest, in the words used at the bedside: intercostal space or rib, the vertical line (sternal,
// parasternal, midclavicular, axillary), where the index marker points (clock face on the chest) and where the beam goes.
// Everything is read from the geometry in use: the ribs and the sternum of the atlas as they are placed for this patient,
// and the pose of the probe. The vertical lines are fractions of the half-width of the rib cage: descriptors of the model,
// not measurements on a patient.
const ORD_M=['','1.er','2.º','3.er','4.º','5.º','6.º','7.º','8.º','9.º','10.º'],ORD_F=['','1.ª','2.ª','3.ª','4.ª','5.ª','6.ª','7.ª','8.ª','9.ª','10.ª'];
const RIBS=['First','Second','Third','Fourth','Fifth','Sixth','Seventh','Eighth','Ninth','Tenth'];
const BIN=.008; // lateral step (atlas metres) at which the level of each rib is tabulated
// Limits of the vertical lines, as fractions of the half-width of the rib cage at its widest
export const LINES=[[.36,'paraesternal'],[.52,'entre paraesternal y medioclavicular'],[.7,'línea medioclavicular'],[.88,'línea axilar anterior'],[9,'línea axilar media']];

// bones: [{name, positions}] with positions in the coordinates of the scene (x>0 patient left, y posterior, z cranial).
// Returns the landmarks: midline, sternal notch, xiphoid tip, half-width of the sternum and of the rib cage, and for each
// rib and side the level (z) of its anterior arc against the distance from the midline.
// The atlas has the bony ribs only. The costal cartilages are modelled as straight lines: for ribs 1–7 from the anterior end
// of the rib to the border of the sternum (the 2nd at the sternal angle, the 7th at the xiphisternal junction, the others
// evenly between; the 1st on the manubrium), for ribs 8–10 from the end of the rib to the cartilage above, 3 cm medially.
export function chestLandmarks(bones){
 const get=n=>bones.find(b=>b.name===n),box=p=>{const lo=[1e9,1e9,1e9],hi=[-1e9,-1e9,-1e9];for(let i=0;i<p.length;i+=3)for(let k=0;k<3;k++){const v=p[i+k];if(v<lo[k])lo[k]=v;if(v>hi[k])hi[k]=v}return {lo,hi}};
 const man=box(get('Manubrium of sternum').positions),body=box(get('Body of sternum').positions),xi=box(get('Xiphoid process').positions);
 const midX=(body.lo[0]+body.hi[0])/2,sternumHalf=(body.hi[0]-body.lo[0])/2,angleZ=body.hi[2],junctionZ=body.lo[2];
 // sternal ends of the cartilages 1–7
 const sternal=k=>k===1?angleZ+.55*(man.hi[2]-angleZ):angleZ+(junctionZ-angleZ)*(k-2)/5;
 let half=0;const ribs={l:[],r:[]};
 for(const side of ['l','r'])for(let k=1;k<=RIBS.length;k++){const b=get(`${RIBS[k-1]} rib.${side}`),rib={k,bins:[],tip:null,cart:null};ribs[side].push(rib);if(!b)continue;
  const p=b.positions,r=box(p),yFront=(r.lo[1]+r.hi[1])/2; // the anterior half of this rib's own depth
  let ta=0,tz=0,tn=0;const yTip=r.lo[1]+.012*(r.hi[1]-r.lo[1])+.003;
  for(let i=0;i<p.length;i+=3){const a=Math.abs(p[i]-midX);if(a>half)half=a;if(p[i+1]>yFront)continue;
   const j=Math.floor(a/BIN),c=rib.bins[j]||(rib.bins[j]={n:0,z:0});c.n++;c.z+=p[i+2];
   if(p[i+1]<=yTip){ta+=a;tz+=p[i+2];tn++}}
  for(const c of rib.bins)if(c)c.z/=c.n;
  // anterior end: the most medial tabulated point of the anterior arc (the most anterior vertices lie there)
  let j0=rib.bins.findIndex(c=>c&&c.n>=3);if(j0<0)continue;rib.tip={a:(j0+.5)*BIN,z:rib.bins[j0].z};
  if(k<=7)rib.cart={a:sternumHalf,z:sternal(k)};
  else{const up=ribs[side][k-2],a1=Math.max(sternumHalf,rib.tip.a-.03),z1=up?levelOf(up,a1):null;rib.cart=z1==null?null:{a:a1,z:z1}}}
 return {midX,sternumHalf,half,notchZ:man.hi[2],xiphoidZ:xi.lo[2],angleZ,junctionZ,frontY:body.lo[1],ribs};
}
// level (z) of the centre of a rib or of its cartilage at a distance a from the midline; null where it does not reach
export function levelOf(rib,a){
 if(!rib.tip)return null;
 if(a>=rib.tip.a){const j=Math.floor(a/BIN);for(const d of [0,-1,1]){const c=rib.bins[j+d];if(c&&c.n>=3)return c.z}return null}
 if(!rib.cart||a<rib.cart.a-1e-9)return null;
 const t=(a-rib.cart.a)/Math.max(1e-6,rib.tip.a-rib.cart.a);return rib.cart.z+(rib.tip.z-rib.cart.z)*t;
}
export const RIB_HALF=.006; // half the height of a rib or cartilage (atlas metres): within it the probe is "on the rib"

// origin: where the probe touches the skin (scene coordinates). Returns {region, space, rib, side, f, level, line, text}:
// level is the height on the chest («3.er espacio intercostal izquierdo»), line the vertical line («Paraesternal»),
// text both together.
export function chestLocation(origin,L){
 const dx=origin[0]-L.midX,a=Math.abs(dx),z=origin[2],side=dx>=0?'l':'r',lado=side==='l'?'izquierdo':'derecho',lada=side==='l'?'izquierda':'derecha',f=a/L.half;
 const onSternum=a<=L.sternumHalf+.002,name=onSternum?'':LINES.find(([lim])=>f<lim)[1],line=name?name[0].toUpperCase()+name.slice(1):'';
 const out=(region,level,more={})=>({region,side,f,level,line:more.line??line,text:[level,(more.line??line).toLowerCase()].filter(Boolean).join(', '),...more});
 if(a<=L.sternumHalf+.012&&z>L.notchZ-.004)return out('suprasternal','Horquilla supraesternal',{line:''});
 if(onSternum)return z<L.junctionZ?out('subcostal','Subcostal (subxifoideo)',{line:''}):out('sternum',z>L.angleZ?'Sobre el manubrio del esternón':'Sobre el cuerpo del esternón',{line:''});
 const levels=[];for(const rib of L.ribs[side]){const v=levelOf(rib,a);if(v!=null)levels.push({k:rib.k,z:v})}
 if(!levels.length)return out('unknown','Tórax '+lado);
 if(z>levels[0].z+RIB_HALF)return out('above',`Por encima de la ${ORD_F[levels[0].k]} costilla ${lada}`);
 const last=levels[levels.length-1];
 if(z<last.z-RIB_HALF)return f<.36&&z<L.junctionZ+.03?out('subcostal','Subcostal (subxifoideo)',{line:''}):out('subcostal',`Bajo el reborde costal ${lado}`);
 for(let i=0;i<levels.length;i++){const r=levels[i];
  if(Math.abs(z-r.z)<=RIB_HALF){
   // medial to the bony end of the rib there is only the modelled cartilage: the position is given by the spaces it separates
   const rib=L.ribs[side][r.k-1],cart=rib.tip&&a<rib.tip.a;
   if(cart&&r.k>1&&levels[i+1])return out('cartilage',`${ORD_M[r.k-1]}–${ORD_M[r.k]} espacio intercostal ${lado}`,{rib:r.k,space:r.k,note:`sobre el ${ORD_M[r.k]} cartílago costal (modelado)`});
   return out('rib',`Sobre la ${ORD_F[r.k]} costilla ${lada}`,{rib:r.k})}
  const next=levels[i+1];if(next&&z<r.z&&z>next.z)return out('space',`${ORD_M[r.k]} espacio intercostal ${lado}`,{space:r.k})}
 return out('unknown','Tórax '+lado);
}
// Clock position of the index marker on the chest seen from the front: 12 head, 3 patient's left, 6 feet, 9 right.
export function markerHour(u){const h=Math.round((Math.atan2(u[0],u[2])/(2*Math.PI)*12+12)%12);return h||12}
export function markerWords(h){return h===12?'cabeza':h===6?'pies':h===3?'izquierda':h===9?'derecha':h<3?'hombro izq.':h<6?'cadera izq.':h<9?'cadera der.':'hombro der.'}
// Where the beam points besides straight in: the component of its direction along the head–feet and the right–left axes,
// as the angle each makes with the straight-in direction (normal: unit vector into the chest at the probe).
export function beamWords(d,normal){
 const along=d[0]*normal[0]+d[1]*normal[1]+d[2]*normal[2],deg=v=>Math.round(Math.atan2(v,Math.max(1e-6,along))*180/Math.PI),cr=deg(d[2]-along*normal[2]),lt=deg(d[0]-along*normal[0]),parts=[];
 if(Math.abs(cr)>=8)parts.push(`${Math.abs(cr)}° ${cr>0?'craneal':'caudal'}`);
 if(Math.abs(lt)>=8)parts.push(`${Math.abs(lt)}° a la ${lt>0?'izquierda':'derecha'}`);
 return {cranial:cr,left:lt,text:parts.length?'haz '+parts.join(' y '):'haz perpendicular a la piel'};
}

// How the probe is drawn on a patient of size k (BODY.k). The head — the part that touches the skin — keeps
// its true size against the chest: on a newborn one head covers more than one intercostal space, and that is worth
// seeing. The handle, the cable, the dot of the marker and its arrow only say where the probe is held and turned: below the size of
// the schoolchild they stop growing with the picture (the handle narrows half as much, to stay a handle), or on a newborn
// they would hide the chest and leave it. Factors apply on top of 1/k; lengths are in metres of the probe.
export const PROBE_REF=.669; // patient.mjs bodyScale of the schoolchild
export function probeDrawing(k){const q=Math.min(1,k/PROBE_REF),from=.005,arrow=.011; // the handle leaves the head at 5 mm, the arrow starts 11 mm to its side
 return {scale:1/k,length:q,girth:Math.sqrt(q),handleY:from*(1-q),arrowX:arrow*(1-q),markY:.002+.008*q,slide:from+(.024-from)*q,turn:arrow+(.054-arrow)*q}}
