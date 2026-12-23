import { loadStaticDataNode, missionBundleNode } from '../src/data/nodeData.js';
import { SimulationEngine } from '../src/engine/SimulationEngine.js';
import { generateCandidates } from '../src/engine/candidateGenerator.js';
import { evaluateCandidates } from '../src/engine/candidateEvaluator.js';
const sd = loadStaticDataNode(); const b = missionBundleNode(sd,'earth-orbit'); const e = new SimulationEngine({...b, seed: 42});
e.injectFault({componentId:'hst-thermal-ctrl', faultType:'overheat', severity:'critical'}); for(let i=0;i<6;i++) e.step();
console.log('start temp', e.health.thermal.payloadTempC, 'lossTicks', e.dyn.lossTicks);
const cands = generateCandidates(e, b.candidatesDoc);
const f = e.createFork([cands[0]]);
for(let i=0;i<72;i++){ f.step({projection:true}); if([0,1,4,9,19,39,71].includes(i)) console.log(i+1, 'temp', f.health.thermal.payloadTempC.toFixed(2), 'mode', f.mode, 'loss', f.missionLoss, 'mit', f.effectiveFaults[0].mitigation, 'heat', f.impacts.payloadHeat.toFixed(3), 'lossTicks', f.dyn.lossTicks); }
const r = evaluateCandidates(e,cands); console.log(r.candidates.map(c=>({l:c.shortLabel, fee:c.feasible, rej:c.rejections, imp:c.improvements, pf:c.projectedFinal})));
