/**
 * Rolling-window statistics and Random Forest feature construction.
 * Pure functions shared by the browser runtime, Node dataset generator and tests.
 */

export const STAT_NAMES = [
  'mean',
  'median',
  'standardDeviation',
  'variance',
  'min',
  'max',
  'medianAbsoluteDeviation',
  'rateOfChange',
];

export const FEATURE_STATS = [
  'meanDeviation',
  'medianDeviation',
  'normalizedStd',
  'normalizedVariance',
  'normalizedMin',
  'normalizedMax',
  'normalizedMAD',
  'normalizedRateOfChange',
];

const STAT_TO_FEATURE = {
  mean: 'meanDeviation',
  median: 'medianDeviation',
  standardDeviation: 'normalizedStd',
  variance: 'normalizedVariance',
  min: 'normalizedMin',
  max: 'normalizedMax',
  medianAbsoluteDeviation: 'normalizedMAD',
  rateOfChange: 'normalizedRateOfChange',
};

function medianSorted(sorted) {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = n >> 1;
  return n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function median(values) {
  if (!values.length) return 0;
  return medianSorted([...values].sort((a, b) => a - b));
}

/**
 * Computes all eight window statistics for a single channel and converts them
 * into scale-free Random Forest inputs using the telemetry profile nominal/scale.
 */
export function channelStats(samples, nominal = 0, scale = 1) {
  const n = samples.length;
  const safeScale = Math.abs(scale) > 1e-12 ? Math.abs(scale) : 1;
  if (n === 0) {
    return {
      mean: nominal,
      median: nominal,
      standardDeviation: 0,
      variance: 0,
      min: nominal,
      max: nominal,
      medianAbsoluteDeviation: 0,
      rateOfChange: 0,
      normalized: {
        meanDeviation: 0,
        medianDeviation: 0,
        normalizedStd: 0,
        normalizedVariance: 0,
        normalizedMin: 0,
        normalizedMax: 0,
        normalizedMAD: 0,
        normalizedRateOfChange: 0,
      },
    };
  }
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const v of samples) {
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const meanV = sum / n;
  let sq = 0;
  for (const v of samples) {
    const d = v - meanV;
    sq += d * d;
  }
  const variance = sq / n;
  const std = Math.sqrt(variance);
  const sorted = [...samples].sort((a, b) => a - b);
  const med = medianSorted(sorted);
  let absDevSum = 0;
  const absDevs = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const d = Math.abs(samples[i] - med);
    absDevs[i] = d;
    absDevSum += d;
  }
  const mad = medianSorted(absDevs.sort((a, b) => a - b));
  const roc = samples[n - 1] - samples[0];
  return {
    mean: meanV,
    median: med,
    standardDeviation: std,
    variance,
    min,
    max,
    medianAbsoluteDeviation: mad,
    rateOfChange: roc,
    meanAbsDeviation: absDevSum / n,
    normalized: {
      meanDeviation: (meanV - nominal) / safeScale,
      medianDeviation: (med - nominal) / safeScale,
      normalizedStd: std / safeScale,
      normalizedVariance: variance / (safeScale * safeScale),
      normalizedMin: (min - nominal) / safeScale,
      normalizedMax: (max - nominal) / safeScale,
      normalizedMAD: mad / safeScale,
      normalizedRateOfChange: roc / safeScale,
    },
  };
}

/**
 * Computes the full per-channel statistics table for the UI and feature vector.
 * `windowRows` is an array (oldest → newest) of arrays aligned to profile.channels.
 */
export function analyzeWindow(profile, windowRows) {
  const channels = profile.channels;
  const rows = windowRows || [];
  const perChannel = [];
  const samples = new Array(rows.length);
  for (let c = 0; c < channels.length; c += 1) {
    const ch = channels[c];
    for (let r = 0; r < rows.length; r += 1) samples[r] = rows[r][c];
    const stats = channelStats(samples, ch.nominal, ch.scale);
    perChannel.push({
      index: c,
      id: ch.id,
      label: ch.label,
      unit: ch.unit,
      subsystem: ch.subsystem,
      nominal: ch.nominal,
      scale: ch.scale,
      min: ch.min,
      max: ch.max,
      plot: Boolean(ch.plot),
      components: ch.components || [],
      stats,
      sampleCount: rows.length,
    });
  }
  const vector = new Float64Array(channels.length * STAT_NAMES.length);
  for (let c = 0; c < perChannel.length; c += 1) {
    const norm = perChannel[c].stats.normalized;
    for (let s = 0; s < STAT_NAMES.length; s += 1) {
      vector[c * STAT_NAMES.length + s] = norm[STAT_TO_FEATURE[STAT_NAMES[s]]];
    }
  }
  return { perChannel, vector, windowSize: rows.length, featureNames: getFeatureNames(profile) };
}

export function getFeatureNames(profile) {
  const names = [];
  for (const ch of profile.channels) {
    for (const stat of STAT_NAMES) {
      names.push(`${ch.id}.${STAT_TO_FEATURE[stat]}`);
    }
  }
  return names;
}

export function featureLabel(profile, featureIndex) {
  const channelIndex = Math.floor(featureIndex / STAT_NAMES.length);
  const statIndex = featureIndex % STAT_NAMES.length;
  const ch = profile.channels[channelIndex];
  if (!ch) return `feature_${featureIndex}`;
  return `${ch.label} · ${FEATURE_STATS[statIndex]}`;
}

/** Short raw statistic value currently feeding a normalized feature input. */
export function rawStatValue(analysis, featureIndex) {
  const channelIndex = Math.floor(featureIndex / STAT_NAMES.length);
  const statIndex = featureIndex % STAT_NAMES.length;
  const item = analysis.perChannel[channelIndex];
  if (!item) return null;
  return {
    channelId: item.id,
    channelLabel: item.label,
    unit: item.unit,
    stat: STAT_NAMES[statIndex],
    raw: item.stats[STAT_NAMES[statIndex]],
    nominal: item.nominal,
    featureName: FEATURE_STATS[statIndex],
  };
}

/** Ranks channels by how far their window mean moved from nominal, in scale units. */
export function topAnomalousChannels(profile, perChannel, limit = 6) {
  const baselineBand = 0.015;
  return perChannel
    .map((item) => {
      const s = item.stats;
      const norm = s.normalized;
      const meanDev = norm.meanDeviation;
      const extremeDev = Math.max(Math.abs(norm.normalizedMin), Math.abs(norm.normalizedMax));
      const excursion = Math.max(Math.abs(meanDev), extremeDev * 0.72);
      const delta = s.mean - item.nominal;
      const pct = Math.abs(item.nominal) > 1e-9 ? (delta / Math.abs(item.nominal)) * 100 : null;
      return {
        channelId: item.id,
        label: item.label,
        unit: item.unit,
        subsystem: item.subsystem,
        components: item.components,
        nominal: item.nominal,
        mean: s.mean,
        min: s.min,
        max: s.max,
        delta,
        pctChange: pct,
        normalizedDeviation: meanDev,
        score: excursion,
        anomalous: excursion > baselineBand,
        direction: delta >= 0 ? 'high' : 'low',
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export { STAT_TO_FEATURE };
