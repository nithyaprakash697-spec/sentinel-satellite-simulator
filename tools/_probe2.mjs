import { loadStaticDataNode, missionBundleNode } from '../src/data/nodeData.js';
import { SimulationEngine } from '../src/engine/SimulationEngine.js';
import { generateCandidates } from '../src/engine/candidateGenerator.js';
import { composeReconfigs } from '../src/engine/reconfiguration.js';
const sd = loadStaticDataNode();
for (const [missionId, comp, ft, sev] of [['earth-orbit','hst-thermal-ctrl','overheat','critical'],['deep-space','vg-star-tracker','sensor_drift','critical']]) {
 const b = missionBundleNode(sd, missionId); const e = new SimulationEngine({...b, seed: 1});
 e.injectFault({componentId: comp, faultType: ft, severity: sev}); for(let i=0;i<6;i++) e.step();
 const cands = generateCandidates(e, b.candidatesDoc);
 console.log('\n', missionId, cands.map(c=>({id:c.id, mit:c.mitigations, load:c.loadShedW, thermal:c.thermalMitigationFactor, pointing:c.pointingMitigationFactor})));
 const red = cands[0];
 e.applyReconfiguration(red); e.activeReconfig = composeReconfigs(e.reconfigs);
 console.log('active reconfig', JSON.stringify(e.activeReconfig));
 for(let i=0;i<15;i++) e.step();
 console.log('after 15:', e.mode, 'temp', e.health.thermal.payloadTempC.toFixed(2), 'ptnorm', e.health.adcs.pointingNorm.toFixed(2), 'eff', e.effectiveFaults.map(f=>({m:f.magnitude, mit:f.mitigation, comp:f.component.id, ft:f.fault.faultType, trig:f.triggerActive})));
}
