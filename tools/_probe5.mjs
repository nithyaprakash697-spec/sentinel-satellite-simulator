import { loadStaticDataNode, missionBundleNode } from '../src/data/nodeData.js';
import { SimulationEngine } from '../src/engine/SimulationEngine.js';
import { generateCandidates } from '../src/engine/candidateGenerator.js';
const sd = loadStaticDataNode(); const b = missionBundleNode(sd,'earth-orbit'); const e = new SimulationEngine({...b, seed:42});
e.injectFault({componentId:'hst-thermal-ctrl', faultType:'overheat', severity:'critical'}); for(let i=0;i<6;i++) e.step();
const c = generateCandidates(e,b.candidatesDoc).find(x=>x.id.includes('thermal'));
console.log('cand', {tm:c.thermalMitigationFactor, capPen:c.payloadCapacityPenaltyPct, actions:c.actions, mit:c.mitigations, risk:c.risk});
const f = e.createFork([c]); console.log('fork active', f.activeReconfig?.thermalMitigationFactor, 'heat', f.impacts?.payloadHeat);
for(let i=0;i<72;i++){ f.step({projection:true}); if([0,1,9,19,39,71].includes(i)) console.log(i+1, 'heat', f.impacts.payloadHeat.toFixed(4), 'ctrl', f.impacts.thermalControlLoss.toFixed(4), 'target', f.health.thermal.payloadTargetC.toFixed(2), 'temp', f.health.thermal.payloadTempC.toFixed(2), 'lossTicks', f.dyn.lossTicks, 'loss', f.missionLoss, 'tf', f.activeReconfig?.thermalMitigationFactor); }
