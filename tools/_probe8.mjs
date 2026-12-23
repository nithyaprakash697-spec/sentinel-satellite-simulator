import fs from 'node:fs';
import { predictForest } from '../src/ai/randomForest.js';
const bundle = JSON.parse(fs.readFileSync('public/ml/fault-random-forest.json','utf8'));
const fixture = JSON.parse(fs.readFileSync('tools/.generated/random-forest-selfcheck.json','utf8'));
for (const m of ['earth-orbit','deep-space']) {
  const model = bundle.models[m]; const checks = fixture.missions[m].checks; let maxDiff=0, mism=0;
  for (const c of checks) {
    const r = predictForest(model, c.vector);
    if (r.predictedClass !== c.expectedClass) mism++;
    for (const p of r.probabilities) { const exp = c.expectedProbabilities[p.class] ?? 0; maxDiff = Math.max(maxDiff, Math.abs(p.probability - exp)); }
  }
  console.log(m, 'checks', checks.length, 'mismatch', mism, 'maxProbDiff', maxDiff.toFixed(6), 'trees', model.trees.length, 'classes', model.classes.join(','));
}
