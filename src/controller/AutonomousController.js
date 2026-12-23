import { SimulationEngine } from '../engine/SimulationEngine.js';
import { generateCandidates } from '../engine/candidateGenerator.js';
import {
  buildImprovements,
  checkCurrentConstraints,
  computeHarm,
  evaluateCandidates,
} from '../engine/candidateEvaluator.js';
import { RollingTelemetryBuffer } from '../engine/telemetry.js';
import { analyzeWindow } from '../ai/features.js';
import { classifyWindow } from '../ai/classifier.js';
import { clamp, formatSimTime, round } from '../engine/math.js';

export const STAGE_DEFS = [
  { id: 'DETECT', label: 'DETECT', title: 'Detect anomaly', description: 'Injected fault event + rolling-window evidence' },
  { id: 'CLASSIFY', label: 'CLASSIFY', title: 'Classify telemetry pattern', description: 'Random Forest verdict on eight window statistics per channel' },
  { id: 'PROPAGATE', label: 'PROPAGATE', title: 'Propagate fault effects', description: 'JSON dependency graph for this spacecraft model' },
  { id: 'GENERATE', label: 'GENERATE CANDIDATES', title: 'Generate reconfiguration candidates', description: 'Mission-hardware-valid templates and declared redundancy' },
  { id: 'EVALUATE', label: 'SAFETY EVALUATION', title: 'Project & screen candidates', description: 'Forward simulation against hard / soft safety constraints' },
  { id: 'SELECT', label: 'SELECT BEST FEASIBLE', title: 'Choose ranked candidate', description: 'Highest-scoring candidate with zero hard violations' },
  { id: 'IMPLEMENT', label: 'IMPLEMENT', title: 'Apply reconfiguration', description: 'Write action effects into the simulated spacecraft state' },
  { id: 'VERIFY', label: 'VERIFY', title: 'Verify observed telemetry', description: 'Compare before-fault, after-fault and after-reconfiguration telemetry' },
];

const HUBBLE_METRICS = [
  'power.batterySocPct',
  'power.marginW',
  'power.busVoltageV',
  'thermal.payloadTempC',
  'thermal.batteryTempC',
  'adcs.pointingErrorMas',
  'comm.linkMarginDb',
  'payload.capacityPct',
  'payload.qualityPct',
];

const VOYAGER_METRICS = [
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
  'propulsion.flowGps',
];

export const METRIC_META = {
  'power.batterySocPct': { label: 'Battery reserve', unit: '%', precision: 1 },
  'power.marginW': { label: 'Power margin', unit: 'W', precision: 0 },
  'power.busVoltageV': { label: 'Bus voltage', unit: 'V', precision: 2 },
  'thermal.payloadTempC': { label: 'Payload temperature', unit: '°C', precision: 1 },
  'thermal.batteryTempC': { label: 'Battery temperature', unit: '°C', precision: 1 },
  'thermal.rtgTempC': { label: 'RTG casing temperature', unit: '°C', precision: 1 },
  'adcs.pointingErrorMas': { label: 'Pointing error', unit: 'mas', precision: 0 },
  'adcs.pointingErrorDeg': { label: 'Attitude pointing error', unit: '°', precision: 2 },
  'comm.linkMarginDb': { label: 'Downlink margin', unit: 'dB', precision: 1 },
  'payload.capacityPct': { label: 'Payload capacity', unit: '%', precision: 1 },
  'payload.qualityPct': { label: 'Data quality', unit: '%', precision: 1 },
  'orbit.deviationKm': { label: 'Cruise deviation (illustrative)', unit: 'km', precision: 2 },
  'propulsion.propellantPressureKpa': { label: 'Propellant pressure', unit: 'kPa', precision: 0 },
  'propulsion.propellantRemainingPct': { label: 'Propellant remaining', unit: '%', precision: 1 },
  'propulsion.flowGps': { label: 'Propellant flow', unit: 'g/s', precision: 3 },
};

function makeStage(def) {
  return {
    ...def,
    status: 'pending',
    detail: 'Waiting for an active fault.',
    tick: null,
    data: null,
  };
}

function makeIdlePipeline(mission) {
  return {
    id: null,
    phase: 'idle',
    status: 'idle',
    missionId: mission.id,
    startedTick: null,
    completedTick: null,
    verifyDueTick: null,
    faultIds: [],
    faultLabels: [],
    stages: STAGE_DEFS.map(makeStage),
    candidates: [],
    selected: null,
    implemented: false,
    actionIds: [],
    beforeFault: null,
    afterFault: null,
    verification: null,
    aiAtStart: null,
    notes: [],
  };
}

function metricPrecision(key) {
  return METRIC_META[key]?.precision ?? 2;
}

export function formatMetricValue(key, value) {
  const meta = METRIC_META[key];
  if (!meta) return String(value);
  return `${Number(value).toFixed(meta.precision)}${meta.unit ? ` ${meta.unit}` : ''}`;
}

/**
 * Autonomous reconfiguration orchestrator.
 *
 * The pure simulator (SimulationEngine) knows nothing about the AI model or the
 * staged controller. This class feeds the rolling telemetry buffer, runs the
 * exported Random Forest, then advances:
 *   DETECT → CLASSIFY → PROPAGATE → GENERATE → SAFETY EVALUATION → SELECT → IMPLEMENT → VERIFY
 * and maintains immutable-style UI snapshots for React.
 */
export class AutonomousController {
  constructor({ bundle, rfBundle, seed = 20261224, verifyTicks = 8, historyMax = 150, autoPipeline = true }) {
    this.bundle = bundle;
    this.mission = bundle.mission;
    this.profile = bundle.profile;
    this.model = {
      ...rfBundle.models[this.bundle.mission.id],
      syntheticTrainingData: Boolean(rfBundle.syntheticTrainingData),
      disclaimer: rfBundle.disclaimer || null,
    };
    if (!this.model) throw new Error(`No Random Forest model for mission ${this.bundle.mission.id}`);
    if (!this.model) throw new Error(`No Random Forest model for mission ${bundle.mission.id}`);
    this.windowSize = this.profile.rollingWindow?.size || 12;
    this.verifyTicks = verifyTicks;
    this.historyMax = historyMax;
    this.autoPipeline = autoPipeline;
    this.seed = seed;

    this.engine = new SimulationEngine({
      mission: bundle.mission,
      profile: this.profile,
      componentsDoc: bundle.componentsDoc,
      scenarios: bundle.scenarios,
      dependencies: bundle.dependencies,
      constraints: bundle.constraints,
      candidatesDoc: bundle.candidatesDoc,
      simSecondsPerTick: bundle.simSecondsPerTick || 60,
      seed,
    });
    this.componentsById = this.engine.componentsById;
    this.buffer = new RollingTelemetryBuffer(this.profile, this.windowSize);
    this.listeners = new Set();
    this.snapshot = null;
    this.activity = [];
    this.activitySeq = 0;
    this.subscribe = (fn) => {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    };
    this.getSnapshot = () => this.snapshot;
    this._resetInternal();
  }

  _resetInternal() {
    this.engine.reset(this.seed);
    this.buffer.clear();
    this.history = {
      maxSamples: this.historyMax,
      ticks: [],
      simSec: [],
      modes: [],
      series: Object.fromEntries(this.profile.channels.map((ch) => [ch.id, []])),
    };
    this.pipelines = [];
    this.activePipeline = null;
    this.handledFaultIds = new Set();
    this.pendingBefore = null;
    this.pipelineSeq = 0;
    this.lastAi = null;
    this.analysis = null;
    this.ai = null;
    this.activity = [];
    this.activitySeq = 0;

    // Warm start: accumulate a full rolling window of genuine nominal telemetry
    // so that the Random Forest gets real baseline statistics, not zeros.
    this._recordTick();
    while (this.buffer.length < this.windowSize) {
      this.engine.step();
      this._recordTick();
    }
    this._refreshAnalysis();
    this.baseline = this._metricSnapshot('baseline');
    this._log(
      'system',
      `Nominal baseline captured at tick ${this.engine.tickCount}: rolling ${this.windowSize}-sample window filled, Random Forest reads ${this.ai.predictedClass} (${(this.ai.confidence * 100).toFixed(1)}%).`,
    );
    this._publish(false);
  }

  _log(kind, text) {
    this.activity.push({
      id: ++this.activitySeq,
      tick: this.engine.tickCount,
      simTime: formatSimTime(this.engine.simTimeSec),
      kind,
      text,
    });
    if (this.activity.length > 140) this.activity.shift();
  }

  reset(seed = this.seed) {
    this.seed = seed;
    this._resetInternal();
    this._notify();
    return this.snapshot;
  }

  _recordTick() {
    const tel = this.engine.telemetry;
    this.buffer.push(tel.values, tel.tick);
    const h = this.history;
    h.ticks.push(tel.tick);
    h.simSec.push(tel.simSec);
    h.modes.push(tel.mode);
    for (const ch of this.profile.channels) {
      h.series[ch.id].push(tel.values[ch.id]);
    }
    if (h.ticks.length > h.maxSamples) {
      h.ticks.shift();
      h.simSec.shift();
      h.modes.shift();
      for (const ch of this.profile.channels) h.series[ch.id].shift();
    }
  }

  _refreshAnalysis() {
    this.analysis = analyzeWindow(this.profile, this.buffer.snapshot());
    this.ai = classifyWindow(this.profile, this.model, this.analysis);
    this.lastAi = this.ai;
  }

  _keyTelemetry() {
    const out = {};
    for (const ch of this.profile.channels) {
      if (ch.plot) out[ch.id] = { label: ch.label, unit: ch.unit, value: this.engine.telemetry.values[ch.id] };
    }
    return out;
  }

  _metricSnapshot(tag = '') {
    const engine = this.engine;
    const metrics = engine.getHealthMetrics();
    return {
      tag,
      tick: engine.tickCount,
      simSec: engine.simTimeSec,
      simTime: formatSimTime(engine.simTimeSec),
      mode: engine.mode,
      modeReason: engine.modeReason,
      missionLoss: engine.missionLoss,
      lossReason: engine.lossReason,
      harm: round(computeHarm(engine, metrics), 2),
      metrics: { ...metrics },
      keyTelemetry: this._keyTelemetry(),
    };
  }

  /**
   * Injects a fault through the test harness. The controller remembers the
   * spacecraft's condition immediately before the fault so VERIFY can compare
   * before-fault, after-fault and after-reconfiguration telemetry.
   */
  injectFault({ componentId, faultType, severity = 'moderate', trigger = 'immediate' }) {
    // If a previous response is still inside its observation window, close that
    // verification against the state before the new fault is introduced.
    if (this.activePipeline && this.activePipeline.phase === 'verifying') {
      this._completeVerification(this.activePipeline, {
        truncated: `Verification ended early when a new fault was injected on tick ${this.engine.tickCount}.`,
      });
    }
    if (!this.pendingBefore) {
      this.pendingBefore = this._metricSnapshot('before-fault');
    }
    const fault = this.engine.injectFault({ componentId, faultType, severity, trigger });
    const comp = this.componentsById.get(componentId);
    this._log(
      'fault',
      `Injected ${fault.id}: ${comp?.shortName || componentId} — ${fault.label} (${severity} severity, ${trigger} trigger).`,
    );
    // Refresh fault views in the snapshot immediately; effects begin on next step.
    this._publish(true);
    return fault;
  }

  /** Advances the simulation by exactly one tick (60 simulated seconds at 1×). */
  tick() {
    if (this.engine.missionLoss) {
      // Preserve the end state once mission loss has been declared; UI offers reset.
      this._notify();
      return this.snapshot;
    }
    const previousMode = this.engine.mode;
    this.engine.step();
    this._recordTick();
    this._refreshAnalysis();
    if (this.engine.mode !== previousMode) {
      this._log('mode', `Mode ${previousMode} → ${this.engine.mode}: ${this.engine.modeReason}`);
    }

    let verificationCompleted = false;
    if (
      this.activePipeline &&
      this.activePipeline.phase === 'verifying' &&
      this.activePipeline.verifyDueTick !== null &&
      this.engine.tickCount >= this.activePipeline.verifyDueTick
    ) {
      this._completeVerification(this.activePipeline);
      verificationCompleted = true;
    }

    const activeNow = this.engine.effectiveFaults.filter((f) => f.activeNow && f.magnitude > 0.0005);
    const unhandled = activeNow.filter((f) => !this.handledFaultIds.has(f.fault.id));
    if (this.autoPipeline && unhandled.length > 0) {
      this._runPipeline(unhandled, { applyNow: true });
    } else if (!verificationCompleted && !this.activePipeline && activeNow.length === 0 && this.pendingBefore) {
      // A delayed fault that was not yet effective when injected, or was removed.
      // pendingBefore is kept until a pipeline actually starts.
    }

    this._publish(true);
    return this.snapshot;
  }

  /**
   * Manual step 1: run DETECT → CLASSIFY → PROPAGATE → GENERATE → SAFETY
   * EVALUATION → SELECT and pause before actuating the spacecraft so the user
   * can review feasible and rejected candidates.
   */
  runReconfigurationAnalysis() {
    if (this.engine.missionLoss) return this.snapshot;
    const activeNow = this.engine.effectiveFaults.filter((f) => f.activeNow && f.magnitude > 0.0005);
    if (activeNow.length === 0) {
      const pending = this.engine.effectiveFaults.length > 0;
      if (!pending) return this.snapshot;
      this.engine.step();
      this._recordTick();
      this._refreshAnalysis();
    }
    const effective = this.engine.effectiveFaults.filter((f) => f.activeNow && f.magnitude > 0.0005);
    if (effective.length === 0) {
      this._publish(true);
      return this.snapshot;
    }
    const unhandled = effective.filter((f) => !this.handledFaultIds.has(f.fault.id));
    this._runPipeline(unhandled.length ? unhandled : effective, { applyNow: false });
    this._publish(true);
    return this.snapshot;
  }

  /**
   * Manual step 2: apply the selected candidate from the awaiting pipeline and
   * begin the post-reconfiguration VERIFY observation window.
   */
  implementSelectedReconfiguration() {
    const pipeline = this.activePipeline;
    if (!pipeline || pipeline.phase !== 'awaiting_implementation') return this.snapshot;
    this._applyPipelineImplementation(pipeline);
    this._publish(true);
    return this.snapshot;
  }

  _runPipeline(unhandled, { applyNow = true } = {}) {
    const engine = this.engine;
    if (this.activePipeline && this.activePipeline.phase === 'verifying') {
      this._completeVerification(this.activePipeline, {
        truncated: `Verification ended early when a new fault required a fresh response on tick ${engine.tickCount}.`,
      });
    }

    const pipeline = makeIdlePipeline(this.mission);
    pipeline.id = `PLAN-${++this.pipelineSeq}`;
    pipeline.phase = 'verifying';
    pipeline.status = 'verifying';
    pipeline.startedTick = engine.tickCount;
    pipeline.startedSimSec = engine.simTimeSec;

    const activeNow = engine.effectiveFaults.filter((f) => f.activeNow && f.magnitude > 0.0005);
    const faultIds = unhandled.map((f) => f.fault.id);
    pipeline.faultIds = activeNow.map((f) => f.fault.id);
    pipeline.faultLabels = activeNow.map((f) => ({
      faultId: f.fault.id,
      componentId: f.component.id,
      componentName: f.component.name,
      componentShort: f.component.shortName,
      faultType: f.fault.faultType,
      label: f.fault.label,
      severity: f.fault.severity,
    }));
    pipeline.beforeFault = this.pendingBefore || this._metricSnapshot('before-fault');
    this.pendingBefore = null;
    this._log(
      'pipeline',
      `${pipeline.id} started at tick ${pipeline.startedTick}: active fault${activeNow.length === 1 ? '' : 's'} ${activeNow.map((f) => `${f.fault.id} ${f.component.shortName}/${f.fault.faultType}`).join(', ')}.`,
    );
    pipeline.aiAtStart = {
      predictedClass: this.ai.predictedClass,
      predictedLabel: this.ai.predictedLabel,
      confidence: this.ai.confidence,
      voteShare: this.ai.voteShare,
      isNominal: this.ai.isNominal,
      votes: this.ai.votes,
      nTrees: this.ai.nTrees,
      topChannels: this.ai.topChannels.slice(0, 3).map((c) => ({ label: c.label, delta: c.delta, unit: c.unit })),
    };

    const setStage = (id, patch) => {
      const stage = pipeline.stages.find((s) => s.id === id);
      Object.assign(stage, { tick: engine.tickCount }, patch);
      return stage;
    };

    // ── 01 DETECT ────────────────────────────────────────────────────────────
    const primaryLabels = activeNow
      .map((f) => `${f.fault.id} ${f.component.shortName} · ${f.fault.label}`)
      .join('; ');
    const aiAtStart = this.ai;
    const agrees = activeNow.some((f) => f.fault.faultType === aiAtStart.predictedClass);
    const detectionBits = [
      `Active fault event${activeNow.length > 1 ? 's' : ''}: ${primaryLabels} (${activeNow.map((f) => f.fault.severity).join(', ')}).`,
      aiAtStart.isNominal
        ? `Rolling ${aiAtStart.windowSize}-tick telemetry window still classifies as nominal (${(aiAtStart.confidence * 100).toFixed(1)}% confidence).`
        : `Rolling ${aiAtStart.windowSize}-tick telemetry window flags ${aiAtStart.predictedClass} at ${(aiAtStart.confidence * 100).toFixed(1)}% confidence${agrees ? ' — consistent with the fault type' : ` (fault record says ${activeNow.map((f) => f.fault.faultType).join('/')})`}.`,
      `${aiAtStart.anomalousChannelCount} channel${aiAtStart.anomalousChannelCount === 1 ? '' : 's'} outside the nominal noise band; max normalized excursion ${aiAtStart.maxAbsDeviation.toFixed(2)}σ.`,
    ];
    setStage('DETECT', {
      status: 'done',
      detail: detectionBits.join(' '),
      data: {
        unhandledFaultIds: faultIds,
        activeFaultIds: pipeline.faultIds,
        rfAnomaly: !aiAtStart.isNominal,
        rfAgreesWithFaultRecord: agrees,
        maxAbsDeviation: aiAtStart.maxAbsDeviation,
        anomalousChannelCount: aiAtStart.anomalousChannelCount,
      },
    });

    // ── 02 CLASSIFY ──────────────────────────────────────────────────────────
    setStage('CLASSIFY', {
      status: aiAtStart.isNominal ? 'warning' : 'done',
      detail:
        aiAtStart.isNominal
          ? `Random Forest returns NOMINAL (${aiAtStart.votes.nominal || 0}/${aiAtStart.nTrees} tree votes, confidence ${(aiAtStart.confidence * 100).toFixed(1)}%). The controller still responds to the recorded fault event.`
          : `Random Forest classifies ${aiAtStart.predictedClass} — ${aiAtStart.votes[aiAtStart.predictedClass] || 0}/${aiAtStart.nTrees} tree votes, mean leaf confidence ${(aiAtStart.confidence * 100).toFixed(1)}%.`,
      data: {
        predictedClass: aiAtStart.predictedClass,
        predictedLabel: aiAtStart.predictedLabel,
        confidence: round(aiAtStart.confidence, 4),
        votes: aiAtStart.votes,
        voteShare: round(aiAtStart.voteShare, 4),
        topFeatures: aiAtStart.topFeatures.slice(0, 4),
        topChannels: aiAtStart.topChannels.slice(0, 4),
        caveat: 'Synthetic-data demonstration model; not flight-certified.',
      },
    });
    this._log(
      'ai',
      `${pipeline.id} AI verdict: ${aiAtStart.predictedClass} at ${(aiAtStart.confidence * 100).toFixed(1)}% forest confidence (${aiAtStart.votes[aiAtStart.predictedClass] || 0}/${aiAtStart.nTrees} votes).`,
    );

    // ── 03 PROPAGATE ─────────────────────────────────────────────────────────
    const prop = engine.propagation;
    const layers = prop?.layers || { primary: 0, direct: 0, secondary: 0, mission: 0 };
    setStage('PROPAGATE', {
      status: 'done',
      detail:
        `${prop?.summary || 'No propagation data.'} Doors and consumers marked ` +
        `faulted → affected → degraded → protected follow the JSON graph for ${this.mission.shortName}; ` +
        `hardware outside this spacecraft model is never instantiated.`,
      data: {
        layers,
        primary: prop?.primary || [],
        direct: prop?.direct || [],
        secondary: prop?.secondary || [],
        mission: prop?.mission || [],
        subsystemStatus: prop?.subsystemStatus || {},
      },
    });
    this._log(
      'propagate',
      `${pipeline.id} propagation: ${layers.primary} primary → ${layers.direct} direct → ${layers.secondary} subsystem → ${layers.mission} mission consequence nodes.`,
    );

    // ── 04 GENERATE CANDIDATES ───────────────────────────────────────────────
    const candidates = generateCandidates(engine, this.bundle.candidatesDoc);
    setStage('GENERATE', {
      status: candidates.length > 0 ? 'done' : 'warning',
      detail:
        candidates.length > 0
          ? `${candidates.length} mission-hardware-valid candidate${candidates.length === 1 ? '' : 's'} generated for ${this.mission.shortName} from declared redundancy and JSON action templates. No other-mission hardware is offered.`
          : 'No hardware-valid candidate matches the active fault set for this spacecraft.',
      data: {
        count: candidates.length,
        candidates: candidates.map((c) => ({
          id: c.id,
          label: c.label,
          shortLabel: c.shortLabel,
          actions: c.actions,
          risk: c.risk,
          tags: c.tags,
          isHold: c.isHold,
        })),
      },
    });

    if (candidates.length === 0) {
      setStage('EVALUATE', { status: 'skipped', detail: 'No candidates to project.' });
      setStage('SELECT', { status: 'skipped', detail: 'No candidates to select.' });
      setStage('IMPLEMENT', { status: 'skipped', detail: 'No actuator command issued.' });
      pipeline.afterFault = this._metricSnapshot('after-fault');
      pipeline.phase = 'verifying';
      pipeline.verifyDueTick = engine.tickCount + this.verifyTicks;
      setStage('VERIFY', {
        status: 'active',
        detail: `No candidate available. Monitoring for ${this.verifyTicks} ticks before recording the no-action outcome.`,
        data: { awaitTicks: this.verifyTicks, dueTick: pipeline.verifyDueTick },
      });
      this._log('generate', `${pipeline.id}: no hardware-valid candidate exists for the active fault set; no command will be issued.`);
      this._registerPipeline(pipeline, activeNow);
      return;
    }

    // ── 05 SAFETY EVALUATION ─────────────────────────────────────────────────
    const evaluation = evaluateCandidates(engine, candidates);
    const rejectedReasons = evaluation.candidates
      .filter((c) => !c.feasible)
      .map((c) => `${c.shortLabel}: ${c.rejections.map((r) => r.label).join(', ')}`);
    setStage('EVALUATE', {
      status: 'done',
      detail:
        `Each candidate simulated ${evaluation.projectionTicks} ticks ahead (illustrative horizon). ` +
        `${evaluation.feasibleCount} feasible, ${evaluation.rejectedCount} rejected by hard constraints.` +
        (rejectedReasons.length ? ` Rejections — ${rejectedReasons.slice(0, 3).join(' | ')}${rejectedReasons.length > 3 ? ` | +${rejectedReasons.length - 3} more` : ''}.` : ''),
      data: {
        projectionTicks: evaluation.projectionTicks,
        feasibleCount: evaluation.feasibleCount,
        rejectedCount: evaluation.rejectedCount,
        baseline: evaluation.baseline,
        candidates: evaluation.candidates,
      },
    });
    pipeline.projectedBaseline = evaluation.baseline;
    pipeline.projectionTicks = evaluation.projectionTicks;
    pipeline.candidates = evaluation.candidates;
    this._log(
      'generate',
      `${pipeline.id} generated ${candidates.length} candidate${candidates.length === 1 ? '' : 's'}; safety screening kept ${evaluation.feasibleCount}, rejected ${evaluation.rejectedCount}.`,
    );

    // ── 06 SELECT ────────────────────────────────────────────────────────────
    const selected = evaluation.selected;
    pipeline.selected = selected;
    if (selected && !selected.isHold) {
      setStage('SELECT', {
        status: 'done',
        detail:
          `Selected “${selected.label}” — rank #1 of ${evaluation.feasibleCount} feasible candidate${evaluation.feasibleCount === 1 ? '' : 's'}. ` +
          `Projected harm ${selected.harmBefore} → ${selected.harmAfter} (utility ${selected.utility}), risk ${selected.risk.toFixed(2)}, score ${selected.score}.`,
        data: {
          id: selected.id,
          label: selected.label,
          shortLabel: selected.shortLabel,
          score: selected.score,
          utility: selected.utility,
          risk: selected.risk,
          harmBefore: selected.harmBefore,
          harmAfter: selected.harmAfter,
          actionIds: selected.actionIds,
          projectedFinal: selected.projectedFinal,
          improvements: selected.improvements,
        },
      });
    } else if (selected && selected.isHold) {
      setStage('SELECT', {
        status: 'done',
        detail:
          `Selected “${selected.label}” — the already-active configuration meets every hard constraint across the ${evaluation.projectionTicks}-tick horizon (projected harm ${selected.harmAfter}); alternatives scored lower after risk.`,
        data: {
          id: selected.id,
          label: selected.label,
          isHold: true,
          score: selected.score,
          harmAfter: selected.harmAfter,
        },
      });
    } else {
      const baseViolations = evaluation.baseline.violations.map((v) => v.label).slice(0, 3);
      setStage('SELECT', {
        status: 'warning',
        detail:
          `No feasible candidate. Every option violated at least one hard constraint or failed to improve projected health` +
          `${baseViolations.length ? `; baseline projection also fails: ${baseViolations.join(', ')}` : ''}. No actuator command will be issued.`,
        data: null,
      });
    }

    // ── 07 IMPLEMENT / 08 VERIFY ─────────────────────────────────────────────
    this._log('select', `${pipeline.id} ${pipeline.stages.find((s) => s.id === 'SELECT').detail}`);
    pipeline.afterFault = this._metricSnapshot('after-fault');
    this._registerPipeline(pipeline, activeNow);

    if (applyNow) {
      this._applyPipelineImplementation(pipeline);
    } else {
      pipeline.phase = 'awaiting_implementation';
      pipeline.status = 'awaiting_implementation';
      pipeline.verifyDueTick = null;
      setStage('IMPLEMENT', {
        status: 'pending',
        detail: selected && !selected.isHold
          ? `Ready to implement “${selected.label}”. Review candidates and click Implement Reconfiguration.`
          : 'Review candidate evaluation before continuing to verification.',
        data: { applied: false, awaiting: true },
      });
      setStage('VERIFY', {
        status: 'pending',
        detail: 'Waiting for reconfiguration implementation.',
        data: null,
      });
    }
  }

  _applyPipelineImplementation(pipeline) {
    const engine = this.engine;
    const selected = pipeline.selected;
    const setStage = (id, patch) => {
      const stage = pipeline.stages.find((s) => s.id === id);
      Object.assign(stage, { tick: engine.tickCount }, patch);
      return stage;
    };

    if (selected && !selected.isHold) {
      engine.applyReconfiguration(selected);
      pipeline.implemented = true;
      pipeline.actionIds = selected.actionIds;
      const perFaultMits = selected.mitigations
        .map((m) => `${m.componentId || m.roles?.join('/') || 'fault'} ×${Math.round((m.factor || 0) * 100)}%`)
        .join(', ');
      setStage('IMPLEMENT', {
        status: 'done',
        detail:
          `Applied “${selected.label}” to the live simulation (actions: ${selected.actionIds.join(', ')}). ` +
          (selected.loadShedW > 0 ? `Load shed ${Math.round(selected.loadShedW)} W. ` : '') +
          (selected.thermalMitigationFactor > 0 ? `Thermal mitigation ${Math.round(selected.thermalMitigationFactor * 100)}%. ` : '') +
          (selected.pointingMitigationFactor > 0 ? `Pointing mitigation ${Math.round(selected.pointingMitigationFactor * 100)}% (attitude only). ` : '') +
          (selected.commMitigationFactor > 0 ? `Comms mitigation ${Math.round(selected.commMitigationFactor * 100)}%. ` : '') +
          (selected.payloadMitigationFactor > 0 ? `Payload mitigation ${Math.round(selected.payloadMitigationFactor * 100)}%. ` : '') +
          (perFaultMits ? `Per-fault mitigation: ${perFaultMits}. ` : '') +
          (selected.replanOrbit ? 'Cruise burn replanned/reference deviation reduced. ' : '') +
          'Effects begin on the next tick; physical fault records are preserved.',
        data: {
          applied: true,
          candidateId: selected.id,
          actionIds: selected.actionIds,
          loadShedW: selected.loadShedW,
          thermalMitigationFactor: selected.thermalMitigationFactor,
          pointingMitigationFactor: selected.pointingMitigationFactor,
          commMitigationFactor: selected.commMitigationFactor,
          payloadMitigationFactor: selected.payloadMitigationFactor,
          replanOrbit: selected.replanOrbit,
        },
      });
    } else if (selected && selected.isHold) {
      setStage('IMPLEMENT', {
        status: 'skipped',
        detail: 'No new actuator command — holding the active reconfiguration. Fault records remain in place.',
        data: { applied: false, hold: true },
      });
    } else {
      setStage('IMPLEMENT', {
        status: 'skipped',
        detail: `No command issued. The simulated spacecraft stays in ${engine.mode}; fault records remain active.`,
        data: { applied: false, hold: false },
      });
    }

    // ── 08 VERIFY (deferred) ─────────────────────────────────────────────────
    this._log('implement', `${pipeline.id} ${pipeline.stages.find((s) => s.id === 'IMPLEMENT').detail}`);
    pipeline.phase = 'verifying';
    pipeline.status = 'verifying';
    pipeline.verifyDueTick = engine.tickCount + this.verifyTicks;
    setStage('VERIFY', {
      status: 'active',
      detail:
        `Observing ${this.verifyTicks} more ticks with the reconfiguration ${pipeline.implemented ? 'active' : 'held'} ` +
        `before comparing before-fault (#${pipeline.beforeFault.tick}), after-fault (#${pipeline.afterFault.tick}) and post-reconfiguration telemetry.`,
      data: { awaitTicks: this.verifyTicks, dueTick: pipeline.verifyDueTick },
    });
  }

  _registerPipeline(pipeline, activeNow) {
    this.activePipeline = pipeline;
    this.pipelines.push(pipeline);
    for (const f of activeNow) this.handledFaultIds.add(f.fault.id);
  }

  _completeVerification(pipeline, opts = {}) {
    const engine = this.engine;
    const afterReconfig = this._metricSnapshot('after-reconfig');
    const afterFault = pipeline.afterFault;
    const beforeFault = pipeline.beforeFault;
    const selected = pipeline.selected;
    const improvements = buildImprovements(engine, afterFault.metrics, afterReconfig.metrics);
    const improvedList = improvements.filter((i) => i.improved);
    const tradeoffs = improvements.filter((i) => !i.improved);
    const harmDelta = round(afterFault.harm - afterReconfig.harm, 2);
    const constraintsNow = checkCurrentConstraints(engine);

    // Compare the observed post-reconfiguration readings with the projected
    // no-reconfiguration state at the end of the planning horizon. This catches
    // slow dynamics (e.g. attitude error still building right after a fault)
    // that would look worse when compared only to the onset snapshot.
    const projectedBaseline = pipeline.projectedBaseline;
    const comparisonVsProjection = projectedBaseline?.finalMetrics
      ? buildImprovements(engine, projectedBaseline.finalMetrics, afterReconfig.metrics).map((imp) => ({
          metric: imp.metric,
          label: imp.label,
          unit: imp.unit,
          projected: imp.before,
          observed: imp.after,
          delta: imp.delta,
          observedBetter: imp.improved,
        }))
      : [];
    const betterThanProjected = comparisonVsProjection.filter((c) => c.observedBetter);

    const residualFaults = engine.effectiveFaults.map((f) => ({
      faultId: f.fault.id,
      componentId: f.component.id,
      componentName: f.component.name,
      componentShort: f.component.shortName,
      faultType: f.fault.faultType,
      label: f.fault.label,
      activeNow: f.activeNow,
      mitigationPct: Math.round(f.mitigation * 100),
      residualPct: round(clamp(f.magnitude, 0, 1.5) * 100, 1),
    }));
    const ticksObserved = engine.tickCount - (afterFault?.tick ?? engine.tickCount);
    const actionTaken = pipeline.implemented;
    const residualText = residualFaults.length
      ? residualFaults
          .map(
            (f) =>
              `${f.componentShort} ${f.faultType} remains ${f.activeNow ? 'active' : 'cycling/off'} at ${f.residualPct}% effective magnitude` +
              `${f.mitigationPct > 0 ? ` (${f.mitigationPct}% mitigated)` : ''}.`,
          )
          .join(' ')
      : 'No fault records present.';
    const configuredCosts = [];
    if (selected && !selected.isHold) {
      if (selected.loadShedW > 0) configuredCosts.push(`${Math.round(selected.loadShedW)} W load shed`);
      if (selected.payloadCapacityPenaltyPct > 0) configuredCosts.push(`${Math.round(selected.payloadCapacityPenaltyPct)}% payload-capacity penalty`);
      if (selected.dataRatePenaltyPct > 0) configuredCosts.push(`${Math.round(selected.dataRatePenaltyPct)}% data-rate penalty`);
    }
    const costText = configuredCosts.length ? ` Configured offsets: ${configuredCosts.join(', ')}.` : '';
    const onsetText = tradeoffs.length
      ? ` Signals above the fault-onset snapshot (lagging fault dynamics and/or configured offsets): ${tradeoffs
          .slice(0, 2)
          .map((t) => `${t.label} ${formatMetricValue(t.metric, t.before)} → ${formatMetricValue(t.metric, t.after)}`)
          .join('; ')}.`
      : '';
    const flagText = constraintsNow.violations.length
      ? ` Current hard-constraint flags: ${constraintsNow.violations.map((v) => `${v.label} ${v.actual}${v.unit || ''}`).join(', ')}.`
      : '';

    let status;
    let summary;
    let verified = false;
    if (actionTaken) {
      verified =
        !engine.missionLoss &&
        Boolean(selected?.feasible) &&
        (improvedList.length > 0 || betterThanProjected.length > 0);
      status = verified ? 'verified' : 'partial';
      const observedTop = improvedList[0];
      const projectedTop = betterThanProjected.find((c) => c.metric !== observedTop?.metric) || betterThanProjected[0];
      const signalParts = [];
      if (observedTop) {
        signalParts.push(
          `Observed improvement: ${observedTop.label} ${formatMetricValue(observedTop.metric, observedTop.before)} → ${formatMetricValue(observedTop.metric, observedTop.after)}.`,
        );
      }
      if (projectedTop && projectedTop.metric !== observedTop?.metric) {
        signalParts.push(
          `Against the no-reconfiguration projection, ${projectedTop.label} is ${formatMetricValue(projectedTop.metric, projectedTop.observed)} observed vs ${formatMetricValue(projectedTop.metric, projectedTop.projected)} projected.`,
        );
      }
      const projectedText = selected
        ? ` Safety projection at selection: feasible over ${pipeline.projectionTicks || '—'} ticks, projected harm ${selected.harmBefore} → ${selected.harmAfter} (utility ${selected.utility}).`
        : '';
      const harmText =
        harmDelta > 0.25
          ? ` Instant harm index ${afterFault.harm} → ${afterReconfig.harm} (Δ ${harmDelta}).`
          : harmDelta < -0.25
            ? ` Instant harm index ${afterFault.harm} → ${afterReconfig.harm} rises because of the configured offsets above and/or fault dynamics still settling.`
            : ` Instant harm index unchanged at ${afterReconfig.harm}.`;
      if (verified) {
        summary =
          `Reconfiguration verified after ${ticksObserved} ticks. ${signalParts.join(' ')}${costText}${onsetText}${projectedText}${harmText}${flagText} ${residualText}`;
      } else {
        summary =
          `After ${ticksObserved} ticks the observed telemetry does not yet confirm improvement` +
          `${engine.missionLoss ? ` (mission loss: ${engine.lossReason})` : ''}.${costText}${onsetText}${projectedText}${harmText}${flagText} ${residualText}`;
      }
    } else if (selected && selected.isHold) {
      status = constraintsNow.violations.length === 0 && !engine.missionLoss ? 'held' : 'partial';
      verified = status === 'held';
      summary =
        `Held configuration rechecked after ${ticksObserved} ticks: mode ${engine.mode}, harm ${afterFault.harm} → ${afterReconfig.harm}, ` +
        `${constraintsNow.violations.length} hard constraint flag${constraintsNow.violations.length === 1 ? '' : 's'} right now.${flagText} No new actuator action was taken. ${residualText}`;
    } else {
      status = 'blocked';
      summary =
        `No feasible reconfiguration was implemented. After ${ticksObserved} ticks the spacecraft remains in ${engine.mode} ` +
        `(harm ${afterFault.harm} → ${afterReconfig.harm}); the hazard cannot be safely cleared by available actuators.${flagText} ${residualText}`;
    }
    if (opts.truncated) summary = `${summary} ${opts.truncated}`;

    const verification = {
      status,
      verified,
      ticksObserved,
      completedTick: engine.tickCount,
      beforeFault,
      afterFault,
      afterReconfig,
      harmBeforeFault: beforeFault.harm,
      harmAfterFault: afterFault.harm,
      harmAfterReconfig: afterReconfig.harm,
      harmDelta,
      improvements,
      improvedCount: improvedList.length,
      tradeoffs,
      configuredCosts,
      comparisonVsProjection,
      betterThanProjectedCount: betterThanProjected.length,
      projected: selected
        ? {
            candidateId: selected.id,
            feasible: selected.feasible,
            harmBefore: selected.harmBefore,
            harmAfter: selected.harmAfter,
            utility: selected.utility,
            score: selected.score,
            projectionTicks: pipeline.projectionTicks || null,
          }
        : null,
      constraintsNow,
      residualFaults,
      actionTaken,
      actionIds: pipeline.actionIds,
      truncated: Boolean(opts.truncated),
      notes: [
        'Verification compares snapshots taken from the live simulator (before fault, at fault onset, and after the observation window), plus the no-reconfiguration projection computed during SAFETY EVALUATION.',
        'Reconfiguration reduces consequences only; injected fault records are never erased and failed hardware is not claimed to be repaired.',
        'Observations are from an accelerated, illustrative engineering simulation — not flight data.',
      ],
      summary,
    };

    pipeline.verification = verification;
    pipeline.phase = 'complete';
    pipeline.status = status;
    pipeline.completedTick = engine.tickCount;
    pipeline.afterReconfig = afterReconfig;
    this._log(
      'verify',
      `${pipeline.id} ${status.toUpperCase()} after ${ticksObserved} ticks: ${summary}`.slice(0, 420),
    );
    const verifyStage = pipeline.stages.find((s) => s.id === 'VERIFY');
    Object.assign(verifyStage, {
      status: status === 'verified' || status === 'held' ? 'done' : 'warning',
      tick: engine.tickCount,
      detail: summary,
      data: verification,
    });
    if (this.activePipeline === pipeline) this.activePipeline = null;
  }

  _publish(notify = true) {
    this.snapshot = this._buildSnapshot();
    if (notify) this._notify();
    return this.snapshot;
  }

  _notify() {
    for (const fn of this.listeners) fn();
  }

  _buildSnapshot() {
    const engine = this.engine;
    const effById = new Map(engine.effectiveFaults.map((f) => [f.fault.id, f]));
    const faults = engine.faults.map((f) => {
      const comp = this.componentsById.get(f.componentId);
      const e = effById.get(f.id);
      return {
        ...f,
        componentName: comp?.name || f.componentId,
        componentShort: comp?.shortName || f.componentId,
        subsystem: comp?.subsystem || null,
        activeNow: Boolean(e?.activeNow),
        triggerActive: e?.triggerActive ?? 0,
        mitigationPct: Math.round((e?.mitigation || 0) * 100),
        residualPct: round(clamp(e?.magnitude || 0, 0, 1.5) * 100, 1),
        effectiveSeverityScale: e?.severityScale ?? null,
      };
    });

    const componentHealth = {};
    for (const comp of engine.components) {
      const status = engine.propagation?.componentStatus?.[comp.id] || 'normal';
      const compFaults = faults.filter((f) => f.componentId === comp.id);
      componentHealth[comp.id] = {
        status,
        subsystem: comp.subsystem,
        activeFaultCount: compFaults.filter((f) => f.activeNow).length,
        faultCount: compFaults.length,
      };
    }

    const latestPipeline = this.activePipeline || this.pipelines[this.pipelines.length - 1] || null;
    const pipeline = latestPipeline || makeIdlePipeline(this.mission);

    const plotChannels = this.profile.channels.filter((c) => c.plot);

    return {
      tick: engine.tickCount,
      simTimeSec: engine.simTimeSec,
      simTime: formatSimTime(engine.simTimeSec),
      missionId: this.mission.id,
      mode: engine.mode,
      modeReason: engine.modeReason,
      missionLoss: engine.missionLoss,
      lossReason: engine.lossReason,
      health: { ...engine.health },
      telemetry: engine.telemetry,
      faults,
      effectiveFaults: engine.effectiveFaults.map((f) => ({
        faultId: f.fault.id,
        componentId: f.component.id,
        componentShort: f.component.shortName,
        faultType: f.fault.faultType,
        label: f.fault.label,
        severity: f.fault.severity,
        trigger: f.fault.trigger,
        activeNow: f.activeNow,
        mitigationPct: Math.round(f.mitigation * 100),
        residualPct: round(clamp(f.magnitude, 0, 1.5) * 100, 1),
      })),
      propagation: engine.propagation,
      componentHealth,
      activeReconfig: engine.activeReconfig,
      reconfigs: engine.reconfigs,
      history: this.history,
      plotChannels,
      analysis: this.analysis,
      ai: this.ai,
      pipeline,
      pipelines: this.pipelines,
      activity: [...this.activity].reverse(),
      activePipelineId: this.activePipeline?.id || null,
      baseline: this.baseline,
      modelMeta: {
        missionId: this.mission.id,
        syntheticTrainingData: Boolean(this.model.syntheticTrainingData),
        accuracy: this.model.evaluation?.accuracy ?? null,
        macroF1: this.model.evaluation?.macroF1 ?? null,
        trainingRows: this.model.training?.totalRows ?? null,
        nTrees: this.model.training?.nEstimators ?? this.model.trees?.length,
        nFeatures: this.model.nFeatures,
        trainedAt: this.model.trainedAt,
        windowSize: this.model.training?.windowSize,
      },
      metricCatalog: (engine.isHubble ? HUBBLE_METRICS : VOYAGER_METRICS).map((key) => ({
        key,
        ...METRIC_META[key],
      })),
    };
  }
}
