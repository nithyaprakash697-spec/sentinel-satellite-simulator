import { loadStaticDataNode } from '../src/data/nodeData.js';
import { SimulationEngine } from '../src/engine/SimulationEngine.js';
import { generateCandidates } from '../src/engine/candidateGenerator.js';
import { evaluateCandidates } from '../src/engine/candidateEvaluator.js';
const sd = loadStaticDataNode();
for (const m of ['earth-orbit','deep-space']) {
  console.log('\n###', m);
  const comps = sd.componentsDoc.components.filter(c=>c.mission===m);
  for (const c of comps) console.log(c.id, '|', c.role, '|', c.subsystem, '|', c.faults.map(f=>f.type).join(','), '| red:', c.redundancy ? c.redundancy.label : '-');
}
let total=0, feas=0, noFeas=[];
for (const m of ['earth-orbit','deep-space']) { const b = { mission: sd.missionsDoc.missions.find(x=>x.id===m), profile: sd.telemetryProfiles.profiles[sd.missionsDoc.missions.find(x=>x.id===m).telemetryProfile], componentsDoc: sd.componentsDoc, scenarios: sd.scenarios, dependencies: sd.dependencies, constraints: sd.constraints, candidatesDoc: sd.candidatesDoc };
 for (const c of b.componentsDoc.components.filter(c=>c.mission===m)) for (const f of c.faults) { total++; const e = new SimulationEngine({...b, seed: 42}); e.injectFault({componentId:c.id, faultType:f.type, severity:'severe'}); for(let i=0;i<6;i++) e.step();
  const r = evaluateCandidates(e, generateCandidates(e,b.candidatesDoc)); if (r.selected) feas++; else noFeas.push(`${m}:${c.id}:${f.type} mode=${e.mode} cands=${r.candidates.length}`); }
}
console.log('\ntotal', total, 'feasible', feas); console.log('no feasible:\n'+noFeas.join('\n'));
