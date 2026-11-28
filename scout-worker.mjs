// Second cutting worker: which heart meshes cross the sector of each candidate plane (scout.mjs). It never draws anything.
import {meshInSector,boundingSphere,sphereReachable} from './scout.mjs';
let meshes=[];
self.onmessage=event=>{
 const msg=event.data;
 if(msg.type==='init'){meshes=msg.meshes.map(m=>({...m,sphere:boundingSphere(m.positions)}));self.postMessage({type:'ready'});return}
 if(msg.type!=='scout')return;
 const start=performance.now(),results=msg.poses.map(pose=>{const ids=[];for(const m of meshes)if(sphereReachable(m.sphere,pose)&&meshInSector(m.positions,m.indices,pose))ids.push(m.id);return ids});
 self.postMessage({type:'scout',id:msg.id,results,ms:performance.now()-start});
};
