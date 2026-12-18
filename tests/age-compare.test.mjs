// Comparación entre edades (age-compare.mjs): only what the model changes with age, one common scale, honest limits.
import test from 'node:test';import assert from 'node:assert/strict';
import {patientFacts,commonScale,whatChanges,AGE_LIMITS,DEFAULT_PAIR,PATIENTS,PATIENT_BY_ID} from '../age-compare.mjs';

test('facts follow the patient presets: scale, depth, heart rate and frequency',()=>{
 const n=patientFacts(PATIENT_BY_ID.neonate,.17),a=patientFacts(PATIENT_BY_ID.adult,.17);
 assert.equal(a.k,1);assert.ok(n.k>.3&&n.k<.4);assert.ok(Math.abs(n.depthCm-17*n.k)<1e-9);assert.equal(n.hr,140);assert.equal(n.freq,10);
 assert.equal(n.thymus,1);assert.equal(a.thymus,0);assert.ok(n.fit<a.fit,'newborn thorax closer to the heart');assert.ok(n.ctr>a.ctr);
 // older is never smaller, never slower to image (frequency), never faster heart
 for(let i=1;i<PATIENTS.length;i++){const p=patientFacts(PATIENTS[i-1]),q=patientFacts(PATIENTS[i]);assert.ok(q.k>=p.k);assert.ok(q.freq<=p.freq);assert.ok(q.hr<=p.hr)}
 assert.deepEqual(DEFAULT_PAIR.map(id=>!!PATIENT_BY_ID[id]),[true,true]);
});
test('one scale for both images: the deeper sector fills the height, the other keeps its true relative size',()=>{
 const s=commonScale([5.9,11.4],330,36);assert.ok(Math.abs(s*.114-(330-36))<1e-9);assert.ok(s*.059<s*.114);
});
test('differences listed are those of the model, and the limits are stated',()=>{
 const n=patientFacts(PATIENT_BY_ID.neonate,.17),c=patientFacts(PATIENT_BY_ID.child,.17),t=whatChanges(n,c).join(' | ');
 for(const w of ['Tamaño del corazón','Profundidad','Frecuencia del transductor','Frecuencia cardíaca','Tórax','Timo'])assert.match(t,new RegExp(w));
 assert.deepEqual(whatChanges(c,c),[]);
 const pre=whatChanges(patientFacts(PATIENT_BY_ID.preteen,.17),patientFacts(PATIENT_BY_ID.teen,.17)).join(' ');assert.doesNotMatch(pre,/Timo|Tórax/,'same thorax and thymus after six years');
 assert.match(AGE_LIMITS,/atlas adulto escalado/);assert.match(AGE_LIMITS,/No es anatomía pediátrica validada/);
});
