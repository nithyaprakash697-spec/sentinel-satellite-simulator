import { loadStaticDataNode, missionBundleNode } from '../src/data/nodeData.js';
import { SimulationEngine } from '../src/engine/SimulationEngine.js';
import { generateCandidates } from '../src/engine/candidateGenerator.js';
import { evaluateCandidates } from '../src/engine/candidateEvaluator.js';
const sd = loadStaticDataNode();
function test(missionId, comp, faultType, sev='critical', trigger='immediate') {
  const b = missionBundleNode(sd, missionId);
  const eng = new SimulationEngine({ ...b, seed: 42 });
  console.log('\n==', missionId, comp, faultType, sev, 'nominal mode', eng.mode, 'margin', eng.health.power.marginW.toFixed(1), 'soc', eng.health.power.batterySocPct);
  eng.injectFault({ componentId: comp, faultType, severity: sev, trigger });
  for (let i=0;i<6;i++) eng.step();
  console.log('after 6 ticks:', eng.mode, eng.modeReason, 'margin', eng.health.power.marginW.toFixed(1), 'soc', eng.health.power.batterySocPct?.toFixed(1), 'temp', eng.health.thermal.payloadTempC.toFixed(1), 'pt', eng.health.adcs.pointingErrorMas?.toFixed(0) ?? eng.health.adcs.pointingErrorDeg.toFixed(2), 'pointNorm', eng.health.adcs.pointingNorm.toFixed(2), 'link', eng.health.comm.linkMarginDb.toFixed(1), 'orbit', eng.health.orbit.deviationKm.toFixed(2));
  console.log('propagation:', eng.propagation.layers, eng.propagation.summary);
  const cands = generateCandidates(eng, b.candidatesDoc);
  const res = evaluateCandidates(eng, cands);
  console.log('candidates:', res.candidates.map(c=>`${c.feasible?'OK':'NO'} ${c.score} ${c.shortLabel} ${c.feasible?'':c.rejections.map(r=>r.label+':'+r.actual).join('|')}`).join('\n            '));
  console.log('selected:', res.selected?.shortLabel, res.selected?.utility, 'selectedImprovements', res.selected?.improvements?.slice(0,3));
  if (res.selected) {
    eng.applyReconfiguration(res.selected);
    for (let i=0;i<20;i++) eng.step();
    console.log('after reconfig 20 ticks:', eng.mode, 'margin', eng.health.power.marginW.toFixed(1), 'soc', eng.health.power.batterySocPct?.toFixed(1), 'temp', eng.health.thermal.payloadTempC.toFixed(1), 'ptnorm', eng.health.adcs.pointingNorm.toFixed(2), 'link', eng.health.comm.linkMarginDb.toFixed(1), 'orbit', eng.health.orbit.deviationKm.toFixed(2), 'cap', eng.health.payload.capacityPct.toFixed(0), 'q', eng.health.payload.qualityPct.toFixed(0));
  }
  // long run without or with
  for (let i=0;i<70;i++) eng.step();
  console.log('after +70 ticks:', eng.mode, eng.modeReason, 'margin', eng.health.power.marginW.toFixed(1), 'soc', eng.health.power.batterySocPct?.toFixed(1), 'temp', eng.health.thermal.payloadTempC.toFixed(1), 'orbit', eng.health.orbit.deviationKm.toFixed(2));
}
test('earth-orbit','hst-sa-a','power_loss','critical');
test('earth-orbit','hst-rwa-1','actuator_stuck','critical');
test('earth-orbit','hst-thermal-ctrl','overheat','critical');
test('earth-orbit','hst-hga','comm_degradation','moderate');
test('earth-orbit','hst-battery','power_loss','critical');
test('deep-space','vg-rtg-1','power_loss','critical');
test('deep-space','vg-rtg-1','power_loss','critical'); 
test('deep-space','vg-rtg-1','power_loss','critical'); 
test('deep-space','vg-tcm','thruster_stuck','severe');
test('deep-space','vg-star-tracker','sensor_drift','critical');
test('deep-space','vg-hga','structural_fault','critical');
test('deep-space','vg-gyro','sensor_drift','moderate');
