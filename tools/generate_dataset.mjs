#!/usr/bin/env node
/**
 * Synthetic telemetry dataset generator for SENTINEL's Random Forest classifier.
 *
 * This is NOT flight data. It steps the same SimulationEngine the browser runs,
 * captures the same 12-sample rolling window and computes the exact same eight
 * window statistics per channel that runtime inference feeds to the forest.
 *
 * Usage: node tools/generate_dataset.mjs [--out <dir>] [--quick]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadStaticDataNode, missionBundleNode } from '../src/data/nodeData.js';
import { SimulationEngine } from '../src/engine/SimulationEngine.js';
import { RollingTelemetryBuffer } from '../src/engine/telemetry.js';
import { analyzeWindow, STAT_NAMES, getFeatureNames } from '../src/ai/features.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const OUT_DIR = outIdx >= 0 ? path.resolve(args[outIdx + 1]) : path.join(here, '.generated');
const QUICK = args.includes('--quick');
const WINDOW_SIZE = 12;
const TRIGGERS = ['immediate', 'delayed', 'intermittent'];
const SEVERITIES = ['minor', 'moderate', 'severe', 'critical'];

function roundVector(vec) {
  // Six significant digits keep the JSON compact without changing tree routing.
  return Array.from(vec, (v) => Number(v.toPrecision(6)));
}

function warmEngine(bundle, seed) {
  const engine = new SimulationEngine({ ...bundle, seed });
  const buffer = new RollingTelemetryBuffer(bundle.profile, WINDOW_SIZE);
  buffer.push(engine.telemetry.values, engine.telemetry.tick);
  while (buffer.length < WINDOW_SIZE) {
    engine.step();
    buffer.push(engine.telemetry.values, engine.telemetry.tick);
  }
  return { engine, buffer };
}

function labelFor(engine) {
  const active = engine.effectiveFaults.filter((f) => f.activeNow && f.magnitude > 0.0005);
  if (active.length === 0) return 'nominal';
  return active[0].fault.faultType;
}

function nominalRuns(bundle, profile, rows, y, meta) {
  const runs = QUICK ? 3 : 14;
  for (let r = 0; r < runs; r += 1) {
    const seed = 7800 + r * 137 + (bundle.mission.id === 'deep-space' ? 5000 : 0);
    const { engine, buffer } = warmEngine(bundle, seed);
    for (let t = 0; t < 70; t += 1) {
      if (t > 0) {
        engine.step();
        buffer.push(engine.telemetry.values, engine.telemetry.tick);
      }
      const analysis = analyzeWindow(profile, buffer.snapshot());
      rows.push(roundVector(analysis.vector));
      y.push('nominal');
      meta.push({ scenario: 'nominal', tickAfterInject: t, severity: null, trigger: null });
    }
  }
}

function simulateFaultScenario(bundle, profile, comp, faultDef, severity, trigger, seed, rows, y, meta) {
  const { engine, buffer } = warmEngine(bundle, seed);
  engine.injectFault({ componentId: comp.id, faultType: faultDef.type, severity, trigger });
  // Immediate faults are active on the next tick. Delayed faults need 6 ticks,
  // intermittent faults cycle 4 on / 4 off. Run long enough to sample all phases.
  const maxTicks = trigger === 'delayed' ? 30 : 28;
  for (let t = 1; t <= maxTicks; t += 1) {
    engine.step();
    buffer.push(engine.telemetry.values, engine.telemetry.tick);
    const label = labelFor(engine);
    // Only keep rows for ticks where a fault effect is active. Nominal rows are
    // generated separately so off-phases of intermittent faults are not mislabelled.
    if (label === 'nominal') continue;
    const analysis = analyzeWindow(profile, buffer.snapshot());
    rows.push(roundVector(analysis.vector));
    y.push(label);
    meta.push({
      scenario: `${comp.id}:${faultDef.type}`,
      componentId: comp.id,
      faultType: faultDef.type,
      severity,
      trigger,
      tickAfterInject: t,
    });
  }
}

function runMission(staticData, missionId, generatedAt) {
  const bundle = missionBundleNode(staticData, missionId);
  const profile = bundle.profile;
  const components = bundle.componentsDoc.components.filter((c) => c.mission === missionId);
  const rows = [];
  const y = [];
  const meta = [];

  nominalRuns(bundle, profile, rows, y, meta);
  const nominalCount = rows.length;

  let scenarioCount = 0;
  let faultIndex = 0;
  for (const comp of components) {
    for (const faultDef of comp.faults) {
      faultIndex += 1;
      for (const severity of SEVERITIES) {
        for (const trigger of TRIGGERS) {
          if (QUICK && (severity === 'minor' || trigger === 'intermittent')) continue;
          if (!QUICK && trigger === 'delayed' && severity !== 'moderate' && severity !== 'critical') continue;
          if (!QUICK && trigger === 'intermittent' && severity !== 'moderate' && severity !== 'severe') continue;
          const seed =
            20261224 +
            (missionId === 'deep-space' ? 90000 : 0) +
            faultIndex * 101 +
            SEVERITIES.indexOf(severity) * 17 +
            TRIGGERS.indexOf(trigger) * 7;
          simulateFaultScenario(
            bundle,
            profile,
            comp,
            faultDef,
            severity,
            trigger,
            seed,
            rows,
            y,
            meta,
          );
          scenarioCount += 1;
        }
      }
    }
  }

  const featureNames = getFeatureNames(profile);
  const classCounts = {};
  for (const label of y) classCounts[label] = (classCounts[label] || 0) + 1;

  const dataset = {
    schema: 'sentinel.synthetic-dataset.v1',
    synthetic: true,
    caveat:
      'Synthetic demonstration data produced by stepping SENTINEL\'s simplified simulator. It is not real Hubble or Voyager telemetry and model accuracy here does not represent flight performance.',
    generatedAt,
    missionId,
    windowSize: WINDOW_SIZE,
    statNames: STAT_NAMES,
    featureNames,
    nFeatures: featureNames.length,
    classCounts,
    scenarioCount,
    nominalCount,
    totalRows: rows.length,
    X: rows,
    y,
  };
  fs.writeFileSync(path.join(OUT_DIR, `${missionId}-dataset.json`), JSON.stringify(dataset));
  return dataset;
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const staticData = loadStaticDataNode();
  const generatedAt = new Date().toISOString();
  const summary = [];
  for (const mission of staticData.missionsDoc.missions) {
    const t0 = Date.now();
    const ds = runMission(staticData, mission.id, generatedAt);
    summary.push({
      missionId: mission.id,
      rows: ds.totalRows,
      features: ds.nFeatures,
      scenarios: ds.scenarioCount,
      classes: Object.keys(ds.classCounts).length,
      ms: Date.now() - t0,
      classCounts: ds.classCounts,
    });
    console.log(
      `[dataset] ${mission.id}: ${ds.totalRows} rows, ${ds.nFeatures} features, ${ds.scenarioCount} fault scenarios (${Date.now() - t0} ms)`,
    );
  }
  fs.writeFileSync(
    path.join(OUT_DIR, 'dataset-summary.json'),
    JSON.stringify({ generatedAt, quick: QUICK, synthetic: true, missions: summary }, null, 2),
  );
  console.log(`[dataset] wrote files to ${OUT_DIR}`);
}

main();
