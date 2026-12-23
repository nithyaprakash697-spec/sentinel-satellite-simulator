import { clamp, round } from './math.js';

const IMPROVEMENT_SPECS = {
  'earth-orbit': [
    { metric: 'power.batterySocPct', label: 'Battery reserve', unit: '%', better: 'higher', minDelta: 0.4 },
    { metric: 'power.marginW', label: 'Power margin', unit: 'W', better: 'higher', minDelta: 5 },
    { metric: 'power.busVoltageV', label: 'Bus voltage', unit: 'V', better: 'higher', minDelta: 0.05 },
    { metric: 'thermal.payloadTempC', label: 'Payload temperature', unit: '°C', better: 'lower', minDelta: 0.25 },
    { metric: 'thermal.batteryTempC', label: 'Battery temperature', unit: '°C', better: 'lower', minDelta: 0.25 },
    { metric: 'adcs.pointingErrorMas', label: 'Pointing error', unit: 'mas', better: 'lower', minDelta: 5 },
    { metric: 'comm.linkMarginDb', label: 'Downlink margin', unit: 'dB', better: 'higher', minDelta: 0.2 },
    { metric: 'payload.capacityPct', label: 'Payload capacity', unit: '%', better: 'higher', minDelta: 0.5 },
    { metric: 'payload.qualityPct', label: 'Science data quality', unit: '%', better: 'higher', minDelta: 0.5 },
  ],
  'deep-space': [
    { metric: 'power.marginW', label: 'Power margin', unit: 'W', better: 'higher', minDelta: 3 },
    { metric: 'power.busVoltageV', label: 'Bus voltage', unit: 'V', better: 'higher', minDelta: 0.05 },
    { metric: 'thermal.payloadTempC', label: 'Science bay temperature', unit: '°C', better: 'lower', minDelta: 0.25 },
    { metric: 'thermal.rtgTempC', label: 'RTG temperature', unit: '°C', better: 'lower', minDelta: 0.5 },
    { metric: 'adcs.pointingErrorDeg', label: 'Attitude pointing error', unit: '°', better: 'lower', minDelta: 0.02 },
    { metric: 'comm.linkMarginDb', label: 'Downlink margin', unit: 'dB', better: 'higher', minDelta: 0.2 },
    { metric: 'payload.capacityPct', label: 'Science capacity', unit: '%', better: 'higher', minDelta: 0.5 },
    { metric: 'payload.qualityPct', label: 'Science data quality', unit: '%', better: 'higher', minDelta: 0.5 },
    { metric: 'orbit.deviationKm', label: 'Orbit deviation', unit: 'km', better: 'lower', minDelta: 0.1 },
    { metric: 'propulsion.propellantPressureKpa', label: 'Propellant pressure', unit: 'kPa', better: 'higher', minDelta: 8 },
    { metric: 'propulsion.propellantRemainingPct', label: 'Propellant remaining', unit: '%', better: 'higher', minDelta: 0.2 },
    { metric: 'propulsion.flowGps', label: 'Leak / jet flow', unit: 'g/s', better: 'lower', minDelta: 0.03 },
  ],
};

/**
 * Mission-aware scalar harm. It is used only to rank candidate reconfigurations
 * and is intentionally distinct from the Random Forest classifier features.
 */
export function computeHarm(engine, m) {
  const weights = engine.constraintSet.scoringWeights || {};
  let powerRaw;
  if (engine.isHubble) {
    const soc = m['power.batterySocPct'];
    powerRaw =
      Math.max(0, 84 - soc) * 0.9 +
      Math.max(0, 50 - soc) * 2.6 +
      Math.max(0, 26.8 - m['power.busVoltageV']) * 6;
  } else {
    const margin = m['power.marginW'];
    powerRaw =
      Math.max(0, -margin) * 2.4 +
      Math.max(0, 6 - margin) * 0.25 +
      Math.max(0, 26.5 - m['power.busVoltageV']) * 6;
  }
  const baseTemp = engine.isHubble ? 18 : 16;
  const thermalRaw =
    Math.max(0, m['thermal.payloadTempC'] - (baseTemp + 3)) * 0.35 +
    Math.max(0, m['thermal.payloadTempC'] - 30) * 1.5 +
    Math.max(0, m['thermal.batteryTempC'] - 36) * 2.4 +
    Math.max(0, m['thermal.rtgTempC'] - 415) * 0.8;
  const pointingRaw = m['adcs.pointingNorm'] * 4.5;
  const nominalMargin = engine.isHubble ? 12.5 : 6.5;
  const nominalUplink = engine.isHubble ? 10.5 : 8.0;
  const commRaw =
    Math.max(0, nominalMargin - m['comm.linkMarginDb']) * 0.35 +
    Math.max(0, -m['comm.linkMarginDb']) * 1.6 +
    Math.max(0, nominalUplink - m['comm.uplinkMarginDb']) * 0.22;
  // Measured against each spacecraft's nominal payload capacity / quality so
  // a healthy baseline contributes zero harm.
  const baseCapacity = engine.constants.baseCapacityPct;
  const baseQuality = engine.constants.baseQualityPct;
  const payloadRaw =
    Math.max(0, baseCapacity - m['payload.capacityPct']) * 0.32 +
    Math.max(0, baseQuality - m['payload.qualityPct']) * 0.42;
  const baseCpu = engine.isHubble ? 42 : 44;
  const obcRaw =
    Math.max(0, m['obc.cpuLoadPct'] - (baseCpu + 8)) * 0.25 +
    Math.max(0, m['obc.cpuLoadPct'] - 75) * 0.35;
  const structureRaw = Math.max(0, m['structure.vibrationMg'] - 4) * 0.15;
  const orbitRaw = (m['orbit.deviationKm'] || 0) * 0.8;
  const propulsionRaw = engine.isHubble
    ? 0
    : Math.max(0, m['propulsion.flowGps'] - 0.1) * 2.0 +
      Math.max(0, 20 - m['propulsion.propellantRemainingPct']) * 0.2 +
      Math.max(0, 1500 - m['propulsion.propellantPressureKpa']) * 0.004 +
      Math.max(0, 300 - m['propulsion.propellantPressureKpa']) * 0.02;

  return (
    powerRaw * (weights.power ?? 1) +
    thermalRaw * (weights.thermal ?? 1) +
    pointingRaw * (weights.pointing ?? 1) +
    commRaw * (weights.comm ?? 1) +
    payloadRaw * (weights.payload ?? 1) +
    obcRaw * (weights.obc ?? 1) +
    structureRaw * (weights.structure ?? 1) +
    orbitRaw * (weights.orbit ?? 1) +
    propulsionRaw * (weights.propulsion ?? 1)
  );
}

function compare(value, op, limit) {
  if (op === '>=') return value >= limit;
  if (op === '<=') return value <= limit;
  if (op === '>') return value > limit;
  if (op === '<') return value < limit;
  return true;
}

function conditionApplies(condition, metrics) {
  if (!condition) return true;
  const match = String(condition).match(/^\s*([\w.]+)\s*(<=|>=|<|>)\s*(-?[\d.]+)\s*$/);
  if (!match) return true;
  const [, metric, op, value] = match;
  return compare(Number(metrics[metric]), op, Number(value));
}

/** Evaluates JSON constraints against the current (non-projected) state. */
export function checkCurrentConstraints(engine) {
  const m = engine.getHealthMetrics();
  const violations = [];
  const warnings = [];
  if (engine.missionLoss) {
    violations.push({
      id: 'mission-loss',
      label: 'Mission loss active',
      reason: engine.lossReason || 'Terminal mission-loss state.',
      actual: null,
      limit: null,
      unit: '',
      hard: true,
    });
  }
  for (const c of engine.constraintSet.constraints) {
    if (!conditionApplies(c.when, m)) continue;
    const value = m[c.metric];
    if (!compare(value, c.op, c.value)) {
      const item = {
        id: c.id,
        label: c.label,
        metric: c.metric,
        op: c.op,
        limit: c.value,
        actual: round(value, 2),
        unit: c.unit,
        reason: c.reason,
        hard: Boolean(c.hard),
      };
      if (c.hard) violations.push(item);
      else warnings.push(item);
    }
  }
  return { violations, warnings };
}

export function projectFork(fork, extraTicks) {
  const constraints = fork.constraintSet.constraints;
  const metricsTracked = new Set(constraints.map((c) => c.metric));
  const worst = {};
  const finals = {};
  let lossTick = -1;

  for (let i = 0; i < extraTicks; i += 1) {
    fork.step({ projection: true });
    const m = fork.getHealthMetrics();
    for (const metric of metricsTracked) {
      const v = m[metric];
      if (!Number.isFinite(v)) continue;
      if (worst[metric] === undefined) {
        worst[metric] = { min: v, max: v };
      } else {
        worst[metric].min = Math.min(worst[metric].min, v);
        worst[metric].max = Math.max(worst[metric].max, v);
      }
      finals[metric] = v;
    }
    if (fork.missionLoss && lossTick < 0) {
      lossTick = i + 1;
      break;
    }
  }

  const allMetrics = fork.getHealthMetrics();
  for (const [k, v] of Object.entries(allMetrics)) {
    if (typeof v === 'number' && worst[k] === undefined) {
      worst[k] = { min: v, max: v };
      finals[k] = v;
    }
  }

  const violations = [];
  const warnings = [];
  if (fork.missionLoss) {
    violations.push({
      id: 'mission-loss',
      label: 'Mission loss projected',
      reason: fork.lossReason || 'Projected state crosses a terminal mission-loss threshold.',
      actual: null,
      limit: null,
      unit: '',
    });
  }

  for (const c of constraints) {
    if (!conditionApplies(c.when, finals)) continue;
    // Constraints are evaluated at the end of the planning horizon so a
    // configuration gets credit for cooling / recharging / slewing back inside
    // limits after implementation. (Mission loss during projection is a
    // separate, immediate hard violation.)
    const value = finals[c.metric] ?? 0;
    const pass = compare(value, c.op, c.value);
    if (!pass) {
      const item = {
        id: c.id,
        label: c.label,
        metric: c.metric,
        op: c.op,
        limit: c.value,
        actual: round(value, 2),
        unit: c.unit,
        reason: c.reason,
        hard: Boolean(c.hard),
      };
      if (c.hard) violations.push(item);
      else warnings.push(item);
    }
  }

  return {
    feasible: violations.length === 0,
    violations,
    warnings,
    finals,
    worst,
    lossTick,
    ticksRun: extraTicks,
    missionLoss: fork.missionLoss,
    lossReason: fork.lossReason,
  };
}

export function buildImprovements(engine, before, after) {
  const specs = IMPROVEMENT_SPECS[engine.model] || [];
  const out = [];
  for (const spec of specs) {
    const b = before[spec.metric];
    const a = after[spec.metric];
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    const delta = a - b;
    const improved = spec.better === 'higher' ? delta > 0 : delta < 0;
    if (Math.abs(delta) < spec.minDelta) continue;
    out.push({
      metric: spec.metric,
      label: spec.label,
      unit: spec.unit,
      better: spec.better,
      before: round(b, 2),
      after: round(a, 2),
      delta: round(delta, 2),
      improved,
    });
  }
  return out
    .sort((x, y) => Math.abs(y.delta) / Math.max(1, Math.abs(y.before)) - Math.abs(x.delta) / Math.max(1, Math.abs(x.before)))
    .slice(0, 7);
}

/**
 * SAFETY EVALUATION
 * Projects the current trajectory with the candidate added to the active
 * configuration and checks every hard/soft JSON constraint across the horizon.
 * Utility is the reduction in mission harm versus keeping the current setup.
 */
export function evaluateCandidates(engine, candidates) {
  const ticks = engine.constraintSet.projectionTicks || 48;
  const baselineFork = engine.createFork([]);
  const baselineProjection = projectFork(baselineFork, ticks);
  const baselineHarm = computeHarm(engine, baselineFork.getHealthMetrics());

  const evaluated = candidates.map((candidate) => {
    if (candidate.isHold) {
      const feasible = baselineProjection.feasible && !baselineProjection.missionLoss;
      return {
        ...candidate,
        feasible,
        utility: 0,
        score: feasible ? 0 : -100,
        harmBefore: round(baselineHarm, 2),
        harmAfter: round(baselineHarm, 2),
        rejections: feasible
          ? []
          : baselineProjection.violations.map((v) => ({ ...v })),
        warnings: baselineProjection.warnings,
        improvements: [],
        projectedFinal: subsetFinal(engine, baselineProjection.finals),
        projectedLossTick: baselineProjection.lossTick,
      };
    }

    const fork = engine.createFork([candidate]);
    const projection = projectFork(fork, ticks);
    const afterMetrics = fork.getHealthMetrics();
    const harmAfter = computeHarm(engine, afterMetrics);
    const utility = baselineHarm - harmAfter;
    const rejections = projection.violations.map((v) => ({ ...v }));
    if (utility <= 0.25) {
      rejections.push({
        id: 'no-incremental-benefit',
        label: 'No measurable benefit',
        reason:
          'Projected mission health with this candidate is not meaningfully better than the active configuration.',
        actual: round(utility, 2),
        limit: 0.25,
        unit: 'utility',
        hard: true,
      });
    }
    const feasible = rejections.length === 0;
    const score = utility - candidate.risk * 4.5 - 0.18 * Math.max(0, candidate.actions.length - 1);
    return {
      ...candidate,
      feasible,
      utility: round(utility, 2),
      score: round(score, 2),
      harmBefore: round(baselineHarm, 2),
      harmAfter: round(harmAfter, 2),
      rejections,
      warnings: projection.warnings,
      improvements: buildImprovements(engine, baselineProjection.finals, projection.finals),
      projectedFinal: subsetFinal(engine, projection.finals),
      projectedLossTick: projection.lossTick,
    };
  });

  const feasible = evaluated.filter((c) => c.feasible).sort((a, b) => b.score - a.score || b.utility - a.utility);
  const rejected = evaluated.filter((c) => !c.feasible).sort((a, b) => b.score - a.score);
  const ranked = [...feasible, ...rejected].map((c, idx) => ({ ...c, rank: idx + 1 }));

  return {
    candidates: ranked,
    selected: ranked.find((c) => c.feasible) || null,
    feasibleCount: feasible.length,
    rejectedCount: rejected.length,
    baseline: {
      harm: round(baselineHarm, 2),
      feasible: baselineProjection.feasible,
      violations: baselineProjection.violations,
      warnings: baselineProjection.warnings,
      finalMetrics: subsetFinal(engine, baselineProjection.finals),
    },
    projectionTicks: ticks,
    simulated: true,
  };
}

function subsetFinal(engine, finals) {
  const keys = engine.isHubble
    ? [
        'power.batterySocPct',
        'power.marginW',
        'power.busVoltageV',
        'thermal.payloadTempC',
        'thermal.batteryTempC',
        'adcs.pointingErrorMas',
        'comm.linkMarginDb',
        'payload.capacityPct',
        'payload.qualityPct',
      ]
    : [
        'power.marginW',
        'power.busVoltageV',
        'thermal.payloadTempC',
        'thermal.rtgTempC',
        'adcs.pointingErrorDeg',
        'comm.linkMarginDb',
        'payload.capacityPct',
        'payload.qualityPct',
        'orbit.deviationKm',
        'propulsion.propellantPressureKpa',
        'propulsion.propellantRemainingPct',
      ];
  const out = {};
  for (const k of keys) out[k] = round(finals[k] ?? 0, 2);
  return out;
}
