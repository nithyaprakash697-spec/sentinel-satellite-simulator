import { loadStaticDataNode, missionBundleNode } from '../src/data/nodeData.js';
import { SimulationEngine } from '../src/engine/SimulationEngine.js';
import { generateCandidates } from '../src/engine/candidateGenerator.js';
import { evaluateCandidates } from '../src/engine/candidateEvaluator.js';
const sd = loadStaticDataNode(); for (const [m,c,f,s] of [['earth-orbit','hst-thermal-ctrl','overheat','critical'],['deep-space','vg-star-tracker','sensor_drift','critical']]) {
const b = missionBundleNode(sd,m); const e = new SimulationEngine({...b, seed: 42});
e.injectFault({componentId:c, faultType:f, severity:s}); for(let i=0;i<6;i++) e.step();
const r = evaluateCandidates(e, generateCandidates(e,b.candidatesDoc));
for(const x of r.candidates) console.log(m, x.shortLabel, 'feas', x.feasible, 'utility', x.utility, 'harm', x.harmBefore, x.harmAfter, 'rejections', JSON.stringify(x.rejections));
console.log('baseline', r.baseline.harm, r.baseline.violations);
}
