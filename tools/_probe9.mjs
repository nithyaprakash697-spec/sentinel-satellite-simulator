import fs from 'node:fs';
import { loadStaticDataNode, missionBundleNode } from '../src/data/nodeData.js';
import { SimulationEngine } from '../src/engine/SimulationEngine.js';
import { RollingTelemetryBuffer } from '../src/engine/telemetry.js';
import { analyzeWindow } from '../src/ai/features.js';
import { predictForest } from '../src/ai/randomForest.js';
const sd = loadStaticDataNode(); const bundleMl = JSON.parse(fs.readFileSync('public/ml/fault-random-forest.json','utf8'));
for (const missionId of ['earth-orbit','deep-space']) {
  const b = missionBundleNode(sd, missionId); const model = bundleMl.models[missionId];
  for (const severity of ['minor','moderate','severe','critical']) {
    let total=0, correct=0, lowConf=0; const wrong=[];
    for (const comp of b.componentsDoc.components.filter(c=>c.mission===missionId)) for (const f of comp.faults) {
      const e = new SimulationEngine({...b, seed: 42}); const buf = new RollingTelemetryBuffer(b.profile, 12);
      buf.push(e.telemetry.values, e.telemetry.tick); for (let i=0;i<11;i++){ e.step(); buf.push(e.telemetry.values, e.telemetry.tick); }
      e.injectFault({componentId: comp.id, faultType: f.type, severity, trigger:'immediate'});
      for (let i=0;i<6;i++){ e.step(); buf.push(e.telemetry.values, e.telemetry.tick); }
      const a = analyzeWindow(b.profile, buf.snapshot()); const r = predictForest(model, a.vector);
      total++; if (r.predictedClass===f.type) correct++; else wrong.push(`${comp.id}:${f.type}->${r.predictedClass}(${(r.confidence*100).toFixed(0)}%)`);
      if (r.confidence<0.5) lowConf++;
    }
    console.log(missionId, severity, `${correct}/${total}`, 'lowConf', lowConf, wrong.slice(0,8).join(' | '));
  }
}
