// «Si mueves la sonda…»: for each maneuver and direction, the first step at which a structure enters or leaves the beam.
// The candidate planes are cut through the same heart meshes as the plane in use (scout-worker.mjs), so the forecast and
// what the 3D view then shows agree. Pure functions here; tested in tests/scout.test.mjs.
import {inSector} from './geometry.mjs';

// Does this mesh cross the sector of the pose? Same criterion as the beam map (a cut segment whose midpoint lies in the
// sector), but stops at the first one instead of building the whole section.
export function meshInSector(positions,indices,pose){
 const n=pose.n,o=pose.origin,u=pose.u,d=pose.d,off=n[0]*o[0]+n[1]*o[1]+n[2]*o[2];
 for(let t=0;t<indices.length;t+=3){
  const a=indices[t]*3,b=indices[t+1]*3,c=indices[t+2]*3;
  const da=positions[a]*n[0]+positions[a+1]*n[1]+positions[a+2]*n[2]-off,db=positions[b]*n[0]+positions[b+1]*n[1]+positions[b+2]*n[2]-off,dc=positions[c]*n[0]+positions[c+1]*n[1]+positions[c+2]*n[2]-off;
  if((da>0&&db>0&&dc>0)||(da<0&&db<0&&dc<0))continue;
  // the two edges that cross the plane
  let mx=0,my=0,k=0;
  const edge=(p,q,dp,dq)=>{if((dp<0&&dq<0)||(dp>0&&dq>0)||dp===dq)return;const f=dp/(dp-dq),x=positions[p]+f*(positions[q]-positions[p])-o[0],y=positions[p+1]+f*(positions[q+1]-positions[p+1])-o[1],z=positions[p+2]+f*(positions[q+2]-positions[p+2])-o[2];mx+=x*u[0]+y*u[1]+z*u[2];my+=x*d[0]+y*d[1]+z*d[2];k++};
  edge(a,b,da,db);edge(b,c,db,dc);edge(c,a,dc,da);
  if(k>=2&&inSector(mx/k,my/k,pose))return true;
 }
 return false;
}
// bounding sphere of a mesh, to skip those the plane cannot reach
export function boundingSphere(positions){let lo=[1e9,1e9,1e9],hi=[-1e9,-1e9,-1e9];for(let i=0;i<positions.length;i+=3)for(let k=0;k<3;k++){const v=positions[i+k];if(v<lo[k])lo[k]=v;if(v>hi[k])hi[k]=v}
 const c=[(lo[0]+hi[0])/2,(lo[1]+hi[1])/2,(lo[2]+hi[2])/2];return {c,r:Math.hypot(hi[0]-c[0],hi[1]-c[1],hi[2]-c[2])}}
export function sphereReachable(s,pose){const q=[s.c[0]-pose.origin[0],s.c[1]-pose.origin[1],s.c[2]-pose.origin[2]];
 return Math.abs(q[0]*pose.n[0]+q[1]*pose.n[1]+q[2]*pose.n[2])<=s.r&&Math.hypot(...q)<=pose.depth+s.r}

// Steps tried for each maneuver, smallest first (degrees; slides in metres of skin, atlas units).
export const STEPS={tilt:[8,16,24],rock:[8,16,24],rotation:[15,30,45],x:[.006,.012,.018],z:[.006,.012,.018]};
export const MANEUVERS=['x','z','rotation','tilt','rock'];
// Candidate states around the present one: [{key, dir (−1|+1), step, value}], never beyond the limits of the control.
export function candidates(state,limits){
 const out=[];
 for(const key of MANEUVERS)for(const dir of [-1,1])for(const step of STEPS[key]){
  let v=state[key]+dir*step;if(key==='rotation')v=((v+540)%360)-180;else{const [lo,hi]=limits[key];if(v<lo-1e-9||v>hi+1e-9)continue}
  out.push({key,dir,step,value:v})}
 return out;
}
// base: Map key→{short, prio} of what the beam crosses now; results: [{key, dir, step, contents: Map}] for the candidates.
// For each maneuver and direction: the first step at which a structure worth naming (keep; by default chambers, valves
// and great vessels: prio ≤ 2) enters; failing that, the first at which one leaves. Returns {[key]: {'-1': hint|null, '1': hint|null}} with
// hint={step, value, plus:[short], minus:[short]}.
export function forecast(base,results,keep=e=>e.prio<=2){
 const out={};for(const key of MANEUVERS)out[key]={'-1':null,'1':null};
 const names=(from,not)=>[...from].filter(([k,e])=>!not.has(k)&&keep(e)).sort((a,b)=>a[1].prio-b[1].prio).map(([,e])=>e.short);
 for(const key of MANEUVERS)for(const dir of [-1,1]){
  const steps=results.filter(r=>r.key===key&&r.dir===dir).sort((a,b)=>a.step-b.step);let firstLoss=null;
  for(const r of steps){const plus=names(r.contents,base),minus=names(base,r.contents);
   if(plus.length){out[key][dir]={step:r.step,value:r.value,plus,minus};firstLoss=null;break}
   if(minus.length&&!firstLoss)firstLoss={step:r.step,value:r.value,plus:[],minus}}
  if(firstLoss)out[key][dir]=firstLoss;
 }
 return out;
}
