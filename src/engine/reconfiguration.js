import { clamp } from './math.js';

/**
 * Aggregates every implemented reconfiguration into one effective modifier set.
 * Compounding semantics match the physical actuators: load-shed rows are floors
 * (the largest cut wins), while independent mitigation modes compound.
 */
export function composeReconfigs(reconfigs) {
  if (!reconfigs || reconfigs.length === 0) return null;

  const composite = {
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
    actionIds: [],
    candidateIds: [],
  };
  const tags = new Set();
  const remaining = { thermal: 1, pointing: 1, comm: 1, payload: 1 };

  for (const rec of reconfigs) {
    if (!rec || rec.isHold) continue;
    for (const m of rec.mitigations || []) composite.mitigations.push(m);
    composite.loadShedW = Math.max(composite.loadShedW, Number(rec.loadShedW) || 0);
    composite.payloadCapacityPenaltyPct = Math.max(
      composite.payloadCapacityPenaltyPct,
      Number(rec.payloadCapacityPenaltyPct) || 0,
    );
    composite.dataRatePenaltyPct = Math.max(
      composite.dataRatePenaltyPct,
      Number(rec.dataRatePenaltyPct) || 0,
    );
    remaining.thermal *= 1 - clamp(Number(rec.thermalMitigationFactor) || 0, 0, 0.95);
    remaining.pointing *= 1 - clamp(Number(rec.pointingMitigationFactor) || 0, 0, 0.95);
    remaining.comm *= 1 - clamp(Number(rec.commMitigationFactor) || 0, 0, 0.95);
    remaining.payload *= 1 - clamp(Number(rec.payloadMitigationFactor) || 0, 0, 0.95);
    composite.replanOrbit = composite.replanOrbit || Boolean(rec.replanOrbit);
    for (const t of rec.tags || []) tags.add(t);
    for (const a of rec.actionIds || []) composite.actionIds.push(a);
    if (rec.id) composite.candidateIds.push(rec.id);
  }

  composite.thermalMitigationFactor = 1 - remaining.thermal;
  composite.pointingMitigationFactor = 1 - remaining.pointing;
  composite.commMitigationFactor = 1 - remaining.comm;
  composite.payloadMitigationFactor = 1 - remaining.payload;
  composite.tags = [...tags];
  return composite;
}

/** Flattens an action's nested `effects` object into candidate-shaped fields. */
export function effectsToCandidateFields(action) {
  const e = action.effects || {};
  return {
    mitigations: e.mitigations || [],
    loadShedW: Number(e.loadShedW) || 0,
    payloadCapacityPenaltyPct: Number(e.payloadCapacityPenaltyPct) || 0,
    dataRatePenaltyPct: Number(e.dataRatePenaltyPct) || 0,
    thermalMitigationFactor: Number(e.thermalMitigationFactor) || 0,
    pointingMitigationFactor: Number(e.pointingMitigationFactor) || 0,
    commMitigationFactor: Number(e.commMitigationFactor) || 0,
    payloadMitigationFactor: Number(e.payloadMitigationFactor) || 0,
    replanOrbit: Boolean(e.replanOrbit),
  };
}
