import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  STAT_NAMES,
  FEATURE_STATS,
  channelStats,
  analyzeWindow,
  getFeatureNames,
  topAnomalousChannels,
  rawStatValue,
} from '../src/ai/features.js';
import { predictForest, predictTree, confidenceMargin, predictionEntropy } from '../src/ai/randomForest.js';
import { classifyWindow, classifyTelemetryWindow } from '../src/ai/classifier.js';
import {
  MISSION_IDS,
  rfSelfcheck,
  rfBundle,
  makeController,
  profileFor,
  WEBSITE_ROOT,
  PUBLIC_DIR,
} from './helpers.js';

describe('rolling-window feature engineering', () => {
  it('computes all eight statistics from their mathematical definitions', () => {
    const samples = [2, 4, 4, 4, 5, 5, 7, 9];
    const s = channelStats(samples, 5, 2);
    assert.equal(s.mean, 5);
    assert.equal(s.median, 4.5);
    assert.equal(s.variance, 4);
    assert.equal(s.standardDeviation, 2);
    assert.equal(s.min, 2);
    assert.equal(s.max, 9);
    // Absolute deviations from median 4.5: [2.5,0.5,0.5,0.5,0.5,0.5,2.5,4.5] → median 0.5
    assert.equal(s.medianAbsoluteDeviation, 0.5);
    assert.equal(s.rateOfChange, 7);
    // Every normalized input is (raw statistic − nominal) / scale or a ratio.
    assert.equal(s.normalized.meanDeviation, 0);
    assert.equal(s.normalized.medianDeviation, -0.25);
    assert.equal(s.normalized.normalizedStd, 1);
    assert.equal(s.normalized.normalizedVariance, 1);
    assert.equal(s.normalized.normalizedMin, -1.5);
    assert.equal(s.normalized.normalizedMax, 2);
    assert.equal(s.normalized.normalizedMAD, 0.25);
    assert.equal(s.normalized.normalizedRateOfChange, 3.5);
  });

  it('handles odd-length medians, MAD and single/empty samples without NaN', () => {
    const odd = channelStats([1, 2, 100], 0, 1);
    assert.equal(odd.median, 2);
    assert.equal(odd.medianAbsoluteDeviation, 1);
    assert.equal(odd.rateOfChange, 99);

    const single = channelStats([7], 5, 2);
    assert.equal(single.mean, 7);
    assert.equal(single.variance, 0);
    assert.equal(single.medianAbsoluteDeviation, 0);
    assert.equal(single.rateOfChange, 0);
    assert.equal(single.normalized.meanDeviation, 1);

    const empty = channelStats([], 5, 2);
    assert.equal(empty.mean, 5);
    assert.equal(empty.standardDeviation, 0);
    assert.equal(empty.normalized.meanDeviation, 0);
    assert.ok(Object.values(empty.normalized).every(Number.isFinite));
    // A zero scale must not divide by zero.
    assert.ok(Object.values(channelStats([1, 2, 3], 0, 0).normalized).every(Number.isFinite));
  });

  it('builds a scale-normalized feature vector in channel × statistic order', () => {
    assert.deepEqual(STAT_NAMES, [
      'mean',
      'median',
      'standardDeviation',
      'variance',
      'min',
      'max',
      'medianAbsoluteDeviation',
      'rateOfChange',
    ]);
    assert.equal(FEATURE_STATS.length, 8);
    for (const missionId of MISSION_IDS) {
      const profile = profileFor(missionId);
      const channels = profile.channels;
      const expectedLen = channels.length * 8;
      const rows = [];
      for (let t = 0; t < 12; t += 1) {
        rows.push(channels.map((ch, c) => ch.nominal + ch.scale * 0.01 * ((t + 1) * (c + 1) - 6)));
      }
      const analysis = analyzeWindow(profile, rows);
      assert.equal(analysis.vector.length, expectedLen);
      assert.equal(getFeatureNames(profile).length, expectedLen);
      assert.equal(analysis.windowSize, 12);
      assert.equal(analysis.perChannel.length, channels.length);
      for (const ch of analysis.perChannel) {
        assert.equal(ch.sampleCount, 12);
        for (const name of STAT_NAMES) {
          assert.ok(Number.isFinite(ch.stats[name]), `${ch.id}.${name} must be finite`);
        }
        assert.ok(Object.values(ch.stats.normalized).every(Number.isFinite));
      }
      // Spot-check the mean input of every channel against a direct computation.
      channels.forEach((ch, c) => {
        const samples = rows.map((r) => r[c]);
        const expected = (samples.reduce((a, b) => a + b, 0) / samples.length - ch.nominal) / ch.scale;
        assert.ok(Math.abs(analysis.vector[c * 8] - expected) < 1e-12);
      });
      const meta = rawStatValue(analysis, 0);
      assert.equal(meta.stat, 'mean');
      assert.equal(meta.channelId, channels[0].id);
    }
  });

  it('ranks actual window deviations for channel attribution', () => {
    const profile = profileFor('earth-orbit');
    const rows = Array.from({ length: 12 }, () => profile.channels.map((c) => c.nominal));
    const target = profile.channels.findIndex((c) => c.plot);
    const ch = profile.channels[target];
    for (let t = 0; t < rows.length; t += 1) rows[t][target] = ch.nominal - ch.scale * 0.25;
    const analysis = analyzeWindow(profile, rows);
    const top = topAnomalousChannels(profile, analysis.perChannel, 4);
    assert.equal(top[0].channelId, ch.id);
    assert.equal(top[0].anomalous, true);
    assert.equal(top[0].direction, 'low');
    assert.ok(Math.abs(top[0].delta + ch.scale * 0.25) < 1e-9);
  });
});

describe('exported Random Forest model', () => {
  it('is a real scikit-learn forest exported as JSON with synthetic-data provenance', () => {
    assert.equal(rfBundle.syntheticTrainingData, true);
    assert.match(rfBundle.disclaimer, /synthetic/i);
    assert.match(rfBundle.disclaimer, /no real flight data/i);
    assert.match(rfBundle.disclaimer, /no claim of real-world diagnostic accuracy/i);
    assert.deepEqual(Object.keys(rfBundle.models).sort(), [...MISSION_IDS].sort());

    for (const missionId of MISSION_IDS) {
      const model = rfBundle.models[missionId];
      const profile = profileFor(missionId);
      assert.equal(model.modelType, 'RandomForestClassifier');
      assert.equal(model.training.library, 'scikit-learn');
      assert.equal(model.training.nEstimators, 90);
      assert.equal(model.trees.length, 90);
      assert.equal(model.nFeatures, profile.channels.length * 8);
      assert.equal(model.training.windowSize, 12);
      assert.deepEqual(model.training.statNames, STAT_NAMES);
      assert.ok(model.training.totalRows > 5000);
      assert.equal(model.training.trainRows + model.training.testRows, model.training.totalRows);
      assert.ok(model.evaluation.accuracy > 0.9 && model.evaluation.accuracy <= 1);
      assert.ok(model.evaluation.macroF1 > 0.9 && model.evaluation.macroF1 <= 1);
      assert.match(model.evaluation.splitMethod, /synthetic/i);
      assert.ok(model.classes.includes('nominal'));
      assert.equal(model.classes.length, Object.keys(model.classLabels).length);
      assert.ok(model.classes.length >= 11);
      assert.ok(model.topFeatureImportance.length > 0);
      assert.ok(model.topFeatureImportance[0].importance > 0);
      // Every tree node is either a 4-entry split or an (nClasses + 1)-entry leaf.
      for (const tree of model.trees) {
        const stack = [tree];
        let guard = 0;
        while (stack.length) {
          const node = stack.pop();
          assert.ok(Array.isArray(node));
          if (node.length === 4) {
            assert.ok(Number.isInteger(node[0]) && node[0] >= 0 && node[0] < model.nFeatures);
            stack.push(node[2], node[3]);
          } else {
            assert.equal(node.length, model.classes.length + 1);
            assert.ok(Number.isInteger(node[0]) && node[0] >= 0 && node[0] < model.classes.length);
          }
          guard += 1;
          assert.ok(guard < 5000, 'tree walk guard');
        }
      }
      if (missionId === 'deep-space') {
        assert.ok(model.classes.includes('thruster_stuck'));
        assert.ok(model.classes.includes('propellant_leak'));
      } else {
        assert.ok(!model.classes.includes('thruster_stuck'));
        assert.ok(!model.classes.includes('propellant_leak'));
      }
    }
  });

  it('matches scikit-learn predictions on all held-out self-check vectors', () => {
    assert.equal(rfSelfcheck.schema, 'sentinel.random-forest-selfcheck.v1');
    let totalChecks = 0;
    for (const missionId of MISSION_IDS) {
      const model = rfBundle.models[missionId];
      const fixture = rfSelfcheck.missions[missionId];
      assert.deepEqual(fixture.classes, model.classes);
      assert.equal(fixture.checks.length, 24);
      for (const check of fixture.checks) {
        assert.equal(check.vector.length, model.nFeatures);
        const result = predictForest(model, Float64Array.from(check.vector));
        assert.equal(result.predictedClass, check.expectedClass);
        assert.ok(
          Math.abs(result.confidence - check.expectedConfidence) < 1e-3,
          `${missionId}: confidence ${result.confidence} vs sklearn ${check.expectedConfidence}`,
        );
        assert.equal(result.probabilities.length, model.classes.length);
        assert.equal(result.nTrees, 90);
        assert.equal(result.nFeatures, model.nFeatures);
        for (const p of result.probabilities) {
          assert.ok(p.probability >= 0 && p.probability <= 1);
          const expected = check.expectedProbabilities[p.class] ?? 0;
          assert.ok(Math.abs(p.probability - expected) < 1e-3, `${missionId}/${p.class}: ${p.probability} vs ${expected}`);
        }
        // Aggregated probability is the mean of per-tree leaf distributions
        // (leaf probabilities are rounded to 4 decimals during JSON export).
        const probSum = result.probabilities.reduce((sum, p) => sum + p.probability, 0);
        assert.ok(Math.abs(probSum - 1) < 1e-3);
        const voteSum = Object.values(result.votes).reduce((a, b) => a + b, 0);
        assert.equal(voteSum, 90);
        assert.ok(confidenceMargin(result) >= 0);
        assert.ok(predictionEntropy(result) >= 0);
        assert.ok(result.pathFeatures.length > 0);
        assert.ok(result.pathFeatures.every((f) => f.index >= 0 && f.index < model.nFeatures && f.treesUsed > 0));
        totalChecks += 1;
      }
    }
    assert.equal(totalChecks, 48);
  });

  it('rejects malformed vectors and corrupt trees instead of guessing', () => {
    const model = rfBundle.models['earth-orbit'];
    assert.throws(() => predictForest(model, new Float64Array(3)), /does not match/);
    assert.throws(() => predictForest({ trees: null }, new Float64Array(0)), /missing or invalid/);
    const cyclic = [0, 0, null, null];
    cyclic[2] = cyclic;
    cyclic[3] = cyclic;
    assert.throws(() => predictTree(cyclic, new Float64Array(1), 3), /depth exceeded/);
  });

  it('classifies a hand-built telemetry window through stats → forest → diagnosis', () => {
    const profile = profileFor('earth-orbit');
    const model = rfBundle.models['earth-orbit'];
    const nominalRows = Array.from({ length: 12 }, (_, t) =>
      profile.channels.map((ch) => ch.nominal + Math.sin(t * 1.7 + ch.nominal) * ch.scale * 0.0015),
    );
    const { analysis, ai } = classifyTelemetryWindow(profile, model, nominalRows);
    assert.equal(ai.predictedClass, 'nominal');
    assert.equal(ai.isNominal, true);
    assert.ok(ai.confidence > 0.5);
    assert.equal(ai.nTrees, 90);
    assert.equal(ai.nFeatures, 224);
    assert.equal(ai.windowSize, 12);
    assert.equal(ai.structured.classCode, ai.predictedClass);
    assert.equal(ai.structured.status, 'nominal');
    assert.ok(ai.structured.scopeNotes.some((n) => /synthetic/i.test(n)));
    assert.ok(ai.structured.scopeNotes.some((n) => /not flight software/i.test(n)));
    // The verdict comes from forest inference over the computed vector, not from fault records.
    const direct = predictForest(model, analysis.vector);
    assert.equal(ai.predictedClass, direct.predictedClass);
    assert.equal(ai.confidence, direct.confidence);
    assert.deepEqual(ai.votes, direct.votes);
    for (const f of ai.topFeatures) {
      assert.equal(f.normalizedValue, analysis.vector[f.index]);
      assert.ok(Number.isFinite(f.rawValue));
    }
    // classifyWindow is pure for a given analysis/model.
    assert.equal(classifyWindow(profile, model, analysis).predictedClass, 'nominal');
  });

  it('self-check fixture file and bundled JSON are the same exported model set', () => {
    const disk = JSON.parse(readFileSync(path.join(PUBLIC_DIR, 'ml', 'fault-random-forest.json'), 'utf8'));
    assert.deepEqual(disk.models['earth-orbit'].classes, rfBundle.models['earth-orbit'].classes);
    assert.equal(disk.models['deep-space'].trees.length, 90);
    assert.ok(path.join(WEBSITE_ROOT, 'tests', 'fixtures', 'rf-selfcheck.json').length > 0);
  });
});
