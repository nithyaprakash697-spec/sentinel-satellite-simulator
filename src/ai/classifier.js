import { analyzeWindow, featureLabel, rawStatValue, topAnomalousChannels, STAT_NAMES } from './features.js';
import { predictForest } from './randomForest.js';

const SUBSYSTEM_NAMES = {
  EPS: 'Electrical Power',
  ADCS: 'Attitude & Pointing',
  COMM: 'Communications',
  OBC: 'Onboard Computing',
  THERMAL: 'Thermal Control',
  PROPULSION: 'Propulsion',
  PAYLOAD: 'Science Payload',
  STRUCTURE: 'Structure & Mechanisms',
};

function buildGlobalImportanceMap(model) {
  const map = new Map();
  for (const item of model.topFeatureImportance || []) map.set(item.featureIndex, item.importance);
  return map;
}

/**
 * Enriches a raw forest prediction with the exact inputs it consumed and a
 * structured, explicitly non-flight diagnosis derived from telemetry only.
 */
export function buildDiagnosis(profile, model, analysis, prediction, globalImportanceMap) {
  const chCount = profile.channels.length;
  const perChannel = analysis.perChannel;
  const topChannels = topAnomalousChannels(profile, perChannel, 6);
  const anomalousChannels = topChannels.filter((c) => c.anomalous);
  const anomalousChannelCount = perChannel.filter((item) => {
    const s = item.stats;
    const excursion = Math.max(
      Math.abs(s.normalized.meanDeviation),
      Math.abs(s.normalized.normalizedMin) * 0.72,
      Math.abs(s.normalized.normalizedMax) * 0.72,
    );
    return excursion > 0.015;
  }).length;

  const featureTreeUsage = new Map(prediction.pathFeatures.map((f) => [f.index, f.treesUsed]));
  const pathFeatures = [...prediction.pathFeatures]
    .sort(
      (a, b) =>
        (globalImportanceMap.get(b.index) || 0) * b.treesUsed -
        (globalImportanceMap.get(a.index) || 0) * a.treesUsed,
    )
    .slice(0, 8)
    .map((f) => {
      const channelIndex = Math.floor(f.index / STAT_NAMES.length);
      const statIndex = f.index % STAT_NAMES.length;
      const ch = profile.channels[channelIndex];
      const item = perChannel[channelIndex];
      const raw = rawStatValue(analysis, f.index);
      return {
        index: f.index,
        featureLabel: featureLabel(profile, f.index),
        channelId: ch?.id,
        channelLabel: ch?.label || ch?.id,
        unit: ch?.unit,
        stat: STAT_NAMES[statIndex],
        normalizedValue: analysis.vector[f.index],
        rawValue: raw?.raw ?? null,
        nominal: ch?.nominal ?? null,
        treesUsed: f.treesUsed,
        globalImportance: globalImportanceMap.get(f.index) || 0,
        featureName: `${ch?.id}.${ch?.source || ''}`.replace(/\.$/, ''),
      };
    });

  // Aggregate where the strongest window deviations live, without looking at
  // the injected fault records. Used for structured telemetry attribution.
  const subsystemScores = new Map();
  const componentScores = new Map();
  for (let c = 0; c < perChannel.length; c += 1) {
    const item = perChannel[c];
    const s = item.stats;
    const score = Math.max(Math.abs(s.normalized.meanDeviation), Math.abs(s.normalized.normalizedMax) * 0.72, Math.abs(s.normalized.normalizedMin) * 0.72);
    subsystemScores.set(item.subsystem, (subsystemScores.get(item.subsystem) || 0) + score);
    for (const compId of item.components || []) {
      componentScores.set(compId, (componentScores.get(compId) || 0) + score);
    }
  }
  const suspectedSubsystems = [...subsystemScores.entries()]
    .map(([id, score]) => ({ id, name: SUBSYSTEM_NAMES[id] || id, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((s) => ({ ...s, score: Number(s.score.toFixed(3)) }));
  const suspectedComponents = [...componentScores.entries()]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((s) => ({ ...s, score: Number(s.score.toFixed(3)) }));

  const isNominal = prediction.predictedClass === 'nominal';
  const top = topChannels[0];
  const topNames = anomalousChannels.slice(0, 3).map((c) => c.label);
  const suspectedSubsystemNames = suspectedSubsystems.slice(0, 2).map((s) => s.name);

  let summary;
  if (isNominal) {
    summary =
      `Rolling ${analysis.windowSize}-sample window is consistent with nominal operations ` +
      `(confidence ${(prediction.confidence * 100).toFixed(1)}%, ${prediction.voteShare * 100 >= 99.5 ? 'unanimous' : `${(prediction.voteShare * 100).toFixed(0)}%`} tree vote share). ` +
      (top ? `Largest channel excursion: ${top.label} (${top.direction === 'high' ? '+' : ''}${top.delta.toFixed(2)} ${top.unit}).` : '');
  } else {
    summary =
      `Telemetry window classifies as ${prediction.predictedLabel.toLowerCase()} with ` +
      `${(prediction.confidence * 100).toFixed(1)}% forest confidence ` +
      `(${prediction.votes[prediction.predictedClass] || 0}/${prediction.nTrees} tree votes for this class). ` +
      (topNames.length
        ? `Largest deviation is ${topNames.join(', ')}. `
        : 'No single channel dominates the window. ') +
      (suspectedSubsystemNames.length
        ? `Deviation mass concentrates in ${suspectedSubsystemNames.join(' and ')}.`
        : '');
  }

  const structured = {
    status: isNominal ? 'nominal' : 'anomaly',
    title: prediction.predictedLabel,
    classCode: prediction.predictedClass,
    confidence: prediction.confidence,
    voteShare: prediction.voteShare,
    evidenceChannels: anomalousChannels.slice(0, 4).map((c) => ({
      label: c.label,
      delta: Number(c.delta.toFixed(3)),
      unit: c.unit,
      normalizedDeviation: Number(c.normalizedDeviation.toFixed(4)),
      direction: c.direction,
    })),
    suspectedSubsystems: suspectedSubsystems.map((s) => s.name),
    suspectedComponents: suspectedComponents.map((s) => s.id),
    summary,
    scopeNotes: [
      'Verdict is produced by walking the exported scikit-learn Random Forest in JavaScript on live simulated telemetry statistics.',
      'Component attribution is computed from per-channel window deviations and telemetry-to-component mappings, separately from the forest verdict.',
      'Trained on synthetic simulator rows; this is a demonstration classifier, not flight software or a certified fault detector.',
    ],
  };

  return {
    predictedClass: prediction.predictedClass,
    predictedLabel: prediction.predictedLabel,
    confidence: prediction.confidence,
    voteShare: prediction.voteShare,
    votes: prediction.votes,
    voteRanking: prediction.voteRanking,
    probabilities: prediction.probabilities,
    anomalyProbability: prediction.anomalyProbability,
    isNominal,
    nTrees: prediction.nTrees,
    nFeatures: prediction.nFeatures,
    windowSize: analysis.windowSize,
    windowChannelCount: chCount,
    topFeatures: pathFeatures,
    topChannels,
    anomalousChannels,
    anomalousChannelCount,
    maxAbsDeviation: topChannels[0]?.score ?? 0,
    suspectedSubsystems,
    suspectedComponents,
    structured,
    modelMeta: {
      syntheticTrainingData: Boolean(model.syntheticTrainingData),
      accuracy: model.evaluation?.accuracy ?? null,
      macroF1: model.evaluation?.macroF1 ?? null,
      trainedAt: model.trainedAt,
      trainingRows: model.training?.totalRows,
    },
  };
}

const importMapCache = new WeakMap();

/** Runs the exported Random Forest over an already computed window analysis. */
export function classifyWindow(profile, model, analysis) {
  let globalImportanceMap = importMapCache.get(model);
  if (!globalImportanceMap) {
    globalImportanceMap = buildGlobalImportanceMap(model);
    importMapCache.set(model, globalImportanceMap);
  }
  const prediction = predictForest(model, analysis.vector);
  return buildDiagnosis(profile, model, analysis, prediction, globalImportanceMap);
}

/** Convenience path: raw rolling rows → stats → forest → diagnosis. */
export function classifyTelemetryWindow(profile, model, windowRows) {
  const analysis = analyzeWindow(profile, windowRows);
  return { analysis, ai: classifyWindow(profile, model, analysis) };
}
