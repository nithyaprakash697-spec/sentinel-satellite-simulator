import { clamp } from './math.js';
import { composeReconfigs, effectsToCandidateFields } from './reconfiguration.js';

function buildCandidate(actionList, baseActions, engine) {
  const flattened = actionList.map((a) => ({
    ...effectsToCandidateFields(a),
    tags: a.tags || [],
    actionIds: [a.id],
  }));
  const composed = composeReconfigs(flattened) || {};
  const isBundle = actionList.length > 1;
  const id = `cand-${actionList.map((a) => a.id).sort().join('+')}`;
  const riskSum = actionList.reduce((acc, a) => acc + (Number(a.risk) || 0.15), 0);
  const actionLabels = actionList.map((a) => a.shortLabel || a.label);
  return {
    id,
    label: isBundle ? actionLabels.join(' + ') : actionList[0].label,
    shortLabel: isBundle ? actionLabels.join(' + ') : actionList[0].shortLabel || actionList[0].label,
    description: actionList.map((a) => a.description || a.label).join(' '),
    actions: actionList.map((a) => ({
      id: a.id,
      label: a.label,
      shortLabel: a.shortLabel || a.label,
      kind: a.kind || 'mitigation',
      risk: Number(a.risk) || 0.15,
    })),
    actionIds: actionList.map((a) => a.id),
    isBundle,
    isHold: false,
    baseActions: baseActions ? baseActions.map((a) => a.id) : actionList.map((a) => a.id),
    mitigations: composed.mitigations || [],
    loadShedW: composed.loadShedW || 0,
    payloadCapacityPenaltyPct: composed.payloadCapacityPenaltyPct || 0,
    dataRatePenaltyPct: composed.dataRatePenaltyPct || 0,
    thermalMitigationFactor: composed.thermalMitigationFactor || 0,
    pointingMitigationFactor: composed.pointingMitigationFactor || 0,
    commMitigationFactor: composed.commMitigationFactor || 0,
    payloadMitigationFactor: composed.payloadMitigationFactor || 0,
    replanOrbit: Boolean(composed.replanOrbit),
    tags: composed.tags || [],
    risk: clamp(riskSum + (isBundle ? 0.05 * (actionList.length - 1) : 0), 0, 0.97),
    mission: engine.model,
  };
}

export function makeHoldCandidate(engine) {
  return {
    id: 'cand-hold-config',
    label: 'Maintain active configuration',
    shortLabel: 'Hold configuration',
    description:
      'The reconfiguration already implemented keeps every hard constraint inside limits for the new fault set. Hold it and continue monitoring; no additional actuator action is required.',
    actions: [{ id: 'hold-config', label: 'Hold active configuration', shortLabel: 'Hold', kind: 'hold', risk: 0 }],
    actionIds: ['hold-config'],
    isBundle: false,
    isHold: true,
    baseActions: [],
    mitigations: [],
    loadShedW: 0,
    payloadCapacityPenaltyPct: 0,
    dataRatePenaltyPct: 0,
    thermalMitigationFactor: 0,
    pointingMitigationFactor: 0,
    commMitigationFactor: 0,
    payloadMitigationFactor: 0,
    replanOrbit: false,
    tags: [],
    risk: 0,
    mission: engine.model,
  };
}

/**
 * GENERATE CANDIDATES
 * Only hardware-valid, mission-scoped actions are instantiated. Each is created
 * from the active fault set and the current stress signals, then optionally
 * bundled with the mission's load-shed rows so power-coupled faults can be
 * covered by one safe, feasible configuration.
 */
export function generateCandidates(engine, candidatesDoc) {
  const activeNow = engine.effectiveFaults.filter((item) => item.activeNow);
  if (activeNow.length === 0) return [];

  const signals = {
    powerStress: activeNow.some(
      (f) => f.effects.genLoss || f.effects.capacityLoss || f.effects.busEffLoss,
    ),
    thermalStress: activeNow.some(
      (f) => f.effects.heatAdd || f.effects.thermalControlLoss || f.effects.rtgHeatAdd,
    ),
    pointingStress: activeNow.some(
      (f) => f.effects.rwaTorqueLoss || f.effects.gyroDriftAdd || f.effects.fgsErrorAdd || f.effects.pointingAdd,
    ),
    commStress: activeNow.some(
      (f) => f.effects.commGainLossDb || f.effects.txPowerLoss || f.effects.antennaPointAdd || f.effects.uplinkLossDb,
    ),
    payloadStress: activeNow.some((f) => f.effects.payloadCapacityLoss || f.effects.payloadQualityLoss),
    orbitStress: activeNow.some((f) => f.effects.orbitThrustFrac),
  };

  const existingActionIds = new Set(engine.activeReconfig?.actionIds || []);
  const existingLoadShedW = engine.activeReconfig?.loadShedW || 0;

  // 1. Per-fault redundancy switch candidates — only where JSON declares a valid backup
  const baseCandidates = [];
  for (const item of activeNow) {
    const comp = item.component;
    const red = comp.redundancy;
    if (!red) continue;
    if ((red.excludeFaultTypes || []).includes(item.fault.faultType)) continue;
    if (!(Number(red.capacity) > 0)) continue;
    const action = {
      id: `redundancy-${item.fault.id}`,
      label: `Switch ${comp.shortName} to ${red.label}`,
      shortLabel: `Switch to ${red.label}`,
      description: `Activate the declared backup path on ${comp.name} and transfer ${Math.round(red.capacity * 100)}% of its function away from the faulted unit.`,
      kind: 'redundancy',
      risk: 0.13 + (1 - Number(red.capacity)) * 0.25,
      tags: [comp.subsystem],
      effects: {
        mitigations: [
          {
            componentId: comp.id,
            faultTypes: [item.fault.faultType],
            factor: Number(red.capacity),
          },
        ],
      },
      matchesFault: item.fault.id,
    };
    baseCandidates.push(makeSingleCandidate(action, engine, item));
  }

  // 2. Mission-scoped, predicate-gated action templates
  const loadActions = [];
  for (const action of candidatesDoc.actions || []) {
    if (action.missions && !action.missions.includes(engine.model)) continue;
    if (existingActionIds.has(action.id)) continue;
    const when = action.when || {};
    if (when.signals && !when.signals.some((sig) => signals[sig])) continue;
    const matching = activeNow.filter((f) => {
      if (when.roles && !when.roles.includes(f.component.role)) return false;
      if (when.faultTypes && !when.faultTypes.includes(f.fault.faultType)) return false;
      if (when.componentIds && !when.componentIds.includes(f.component.id)) return false;
      return true;
    });
    if (matching.length === 0) continue;

    const candidate = buildCandidate([action], [action], engine);
    if (action.kind === 'load_shed') {
      if (candidate.loadShedW <= existingLoadShedW) continue;
      candidate.matchedFaults = matching.map((f) => f.fault.id);
      loadActions.push({ candidate, action });
    } else {
      // Ensure at least one matching fault would actually be changed by the action.
      const touchesMatch = candidate.mitigations.length > 0
        ? matching.some((f) =>
            candidate.mitigations.some(
              (m) =>
                (!m.componentId || m.componentId === f.component.id) &&
                (!m.roles || m.roles.includes(f.component.role)) &&
                (!m.faultTypes || m.faultTypes.includes(f.fault.faultType)),
            ),
          )
        : true;
      if (!touchesMatch) continue;
      baseCandidates.push(candidate);
    }
  }

  // 3. Standalone load-shed rows, plus bundles coupling each mitigation with load shedding
  const all = [];
  const seen = new Set();
  const push = (cand) => {
    if (seen.has(cand.id)) return;
    seen.add(cand.id);
    all.push(cand);
  };
  for (const c of baseCandidates) push(c);
  for (const { candidate } of loadActions) push(candidate);
  if (signals.powerStress) {
    for (const c of baseCandidates) {
      if (c.loadShedW > 0) continue;
      for (const { action } of loadActions) {
        const bundle = buildCandidate(
          [
            ...c.actions.map((a) => findActionDef(a, baseCandidates, candidatesDoc, engine)),
            action,
          ].filter(Boolean),
          [action],
          engine,
        );
        push(bundle);
      }
    }
  }

  // 4. Hold option when a configuration is already active
  if (engine.reconfigs.length > 0) all.push(makeHoldCandidate(engine));

  return all;
}

function findActionDef(actionSummary, baseCandidates, candidatesDoc, engine) {
  const existing = baseCandidates.find((c) => !c.isBundle && c.actionIds.length === 1 && c.actionIds[0] === actionSummary.id);
  if (existing) {
    // Rebuild an action-like descriptor from the generated candidate so bundles can compose it.
    return {
      id: existing.actionIds[0],
      label: existing.actions[0].label,
      shortLabel: existing.actions[0].shortLabel,
      description: existing.description,
      kind: existing.actions[0].kind,
      risk: existing.risk,
      tags: existing.tags,
      effects: {
        mitigations: existing.mitigations,
        payloadCapacityPenaltyPct: existing.payloadCapacityPenaltyPct,
        dataRatePenaltyPct: existing.dataRatePenaltyPct,
        thermalMitigationFactor: existing.thermalMitigationFactor,
        pointingMitigationFactor: existing.pointingMitigationFactor,
        commMitigationFactor: existing.commMitigationFactor,
        payloadMitigationFactor: existing.payloadMitigationFactor,
        replanOrbit: existing.replanOrbit,
      },
      _dynamic: true,
    };
  }
  return (candidatesDoc.actions || []).find((a) => a.id === actionSummary.id);
}

function makeSingleCandidate(action, engine, item) {
  const cand = buildCandidate([action], [action], engine);
  cand.matchedFaults = [item.fault.id];
  return cand;
}
