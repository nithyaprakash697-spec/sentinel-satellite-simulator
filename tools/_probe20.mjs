import fs from 'node:fs';
import { loadStaticDataNode, missionBundleNode } from '../src/data/nodeData.js';
import { AutonomousController } from '../src/controller/AutonomousController.js';
const sd = loadStaticDataNode(); const rf = JSON.parse(fs.readFileSync('public/ml/fault-random-forest.json','utf8'));
const c = new AutonomousController({ bundle: missionBundleNode(sd,'earth-orbit'), rfBundle: rf, verifyTicks: 8 });
c.injectFault({componentId:'hst-battery',faultType:'power_loss',severity:'critical'});
let s; for(let i=0;i<4;i++) s=c.tick();
const p = s.pipeline;
console.log('status', p.status, 'phase', p.phase, 'selected', p.selected?.id, 'projectedBaseline keys', Object.keys(p.projectedBaseline||{}), 'projTicks', p.projectionTicks);
for (const cd of p.candidates) {
  console.log('\nCAND', cd.rank, cd.id, cd.feasible ? 'FEAS' : 'REJ', cd.shortLabel, 'score', cd.score, 'util', cd.utility, 'risk', cd.risk, 'harm', cd.harmBefore, '->', cd.harmAfter);
  console.log(' rejections', JSON.stringify(cd.rejections).slice(0,600));
  console.log(' warnings', JSON.stringify(cd.warnings).slice(0,300));
  console.log(' improvements', JSON.stringify(cd.improvements?.slice(0,2)).slice(0,500));
  console.log(' projectedFinal', JSON.stringify(cd.projectedFinal).slice(0,400));
}
console.log('baseline', JSON.stringify(p.projectedBaseline).slice(0,700));
