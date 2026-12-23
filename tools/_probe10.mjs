import fs from 'node:fs';
import { loadStaticDataNode, missionBundleNode } from '../src/data/nodeData.js';
import { AutonomousController } from '../src/controller/AutonomousController.js';
const sd = loadStaticDataNode(); const rf = JSON.parse(fs.readFileSync('public/ml/fault-random-forest.json','utf8'));
function run(missionId, comp, ft, sev, trig='immediate', steps=24) {
  const bundle = missionBundleNode(sd, missionId);
  const c = new AutonomousController({ bundle, rfBundle: rf, verifyTicks: 8 });
  console.log('\n====', missionId, comp, ft, sev, trig, 'baseline', c.getSnapshot().tick, c.getSnapshot().mode, 'ai', c.getSnapshot().ai.predictedClass, (c.getSnapshot().ai.confidence*100).toFixed(1), 'harm', c.getSnapshot().baseline.harm);
  c.injectFault({componentId: comp, faultType: ft, severity: sev, trigger: trig});
  let sawVerify = false;
  for (let i=1;i<=steps;i++) {
    const s = c.tick();
    if (s.pipeline.id && s.pipeline.phase === 'verifying' && !sawVerify) {
      sawVerify = true;
      console.log(' tick', s.tick, 'mode', s.mode, 'AI', s.ai.predictedClass, (s.ai.confidence*100).toFixed(1)+'%', 'pipeline', s.pipeline.id, s.pipeline.status);
      for (const st of s.pipeline.stages) console.log('   ', st.label, '['+st.status+']', st.detail.slice(0,180));
      console.log('    candidates:', s.pipeline.candidates.map(x=>`${x.feasible?'FEAS':'REJ '} ${x.score} ${x.shortLabel}${x.feasible?'':' :: '+x.rejections.map(r=>r.label).join(';')}`).join('\n                '));
    }
    if (s.pipeline.id && s.pipeline.phase === 'complete' && s.pipeline.verification && !sawVerify) {}
    if (s.pipeline.id && s.pipeline.phase === 'complete') {
      const v = s.pipeline.verification;
      if (!sawVerify) { sawVerify = true; console.log(' tick', s.tick, 'mode', s.mode, 'AI', s.ai.predictedClass, (s.ai.confidence*100).toFixed(1)+'%', 'pipeline', s.pipeline.id, s.pipeline.status); for (const st of s.pipeline.stages) console.log('   ', st.label, '['+st.status+']', st.detail.slice(0,150)); }
      if (!v._printed) { v._printed = true; console.log(' VERIFY', v.status, v.summary.slice(0,400)); console.log('  harm', v.harmBeforeFault, '->', v.harmAfterFault, '->', v.harmAfterReconfig, 'improved', v.improvedCount, 'flags', v.constraintsNow.violations.map(x=>x.label+':'+x.actual)); }
    }
  }
  const s = c.getSnapshot(); console.log(' final tick', s.tick, 'mode', s.mode, s.modeReason, 'ai', s.ai.predictedClass, (s.ai.confidence*100).toFixed(1));
}
run('earth-orbit','hst-sa-a','power_loss','critical');
run('earth-orbit','hst-battery','power_loss','critical');
run('earth-orbit','hst-thermal-ctrl','overheat','severe');
run('deep-space','vg-rtg-1','power_loss','severe');
run('deep-space','vg-tcm','thruster_stuck','severe');
run('deep-space','vg-star-tracker','sensor_drift','severe');
