import { clamp } from './math.js';

/**
 * Each telemetry effect rule contributes to a physical zone. These weights route
 * component heat into the payload bay, battery or RTG casing models.
 */
export const HEAT_SINK_WEIGHT = {
  battery: 0,
  rtg: 0,
  payload_optics: 1,
  payload_instruments: 0.9,
  science_payload: 0.9,
  scan_platform: 0.6,
  thermal_control: 0.85,
  pdu: 0.62,
  transmitter: 0.55,
  computer: 0.5,
  recorder: 0.45,
  reaction_wheel: 0.4,
  gyro: 0.4,
  attitude_sensor: 0.32,
  star_tracker: 0.32,
  attitude_thrusters: 0.5,
  tcm_thruster: 0.55,
  propellant_system: 0.35,
  mechanism: 0.2,
  structure: 0.15,
  antenna: 0.25,
  receiver: 0.3,
  solar_array: 0.1,
  thermal_sensor: 0.1,
};

export function buildEffectIndex(scenarios) {
  const index = new Map();
  for (const rule of scenarios.effectRules) {
    for (const role of rule.match.roles || []) {
      for (const faultType of rule.match.faultTypes || []) {
        index.set(`${role}::${faultType}`, rule.effects);
      }
    }
  }
  return index;
}

export function getSeverity(scenarios, id) {
  return scenarios.severities.find((s) => s.id === id) || scenarios.severities[0];
}

export function getTrigger(scenarios, id) {
  return scenarios.triggers.find((t) => t.id === id) || scenarios.triggers[0];
}

/** 0 = not yet effective, 1 = fully active. Implements immediate/delayed/intermittent triggers. */
export function triggerFactor(fault, tickCount, scenarios) {
  const trigger = getTrigger(scenarios, fault.trigger);
  const elapsed = Math.max(0, tickCount - fault.injectedTick);
  if (trigger.id === 'delayed') {
    return elapsed >= (trigger.delayTicks || 6) ? 1 : 0;
  }
  if (trigger.id === 'intermittent') {
    const period = trigger.periodTicks || 8;
    const active = trigger.activeTicks || 4;
    // One tick of grace so an injected intermittent fault is observable immediately.
    if (elapsed === 0) return 1;
    return elapsed % period < active ? 1 : 0;
  }
  return 1;
}

export function mitigationForFault(compositeReconfig, component, faultType) {
  if (!compositeReconfig || !compositeReconfig.mitigations?.length) return 0;
  let total = 0;
  for (const m of compositeReconfig.mitigations) {
    if (m.componentId && m.componentId !== component.id) continue;
    if (m.roles && !m.roles.includes(component.role)) continue;
    if (m.faultTypes && !m.faultTypes.includes(faultType)) continue;
    total += Number(m.factor) || 0;
  }
  return clamp(total, 0, 0.96);
}

/**
 * Converts active fault records into physical impacts, after severity scaling,
 * trigger gating and the incremental mitigation of implemented candidates.
 */
export function computeEffectiveFaults(engine) {
  const { faults, scenarios, componentsById, effectIndex, activeReconfig, tickCount } = engine;
  const fallback = scenarios.fallbackRules || {};
  const effective = [];
  for (const fault of faults) {
    const component = componentsById.get(fault.componentId);
    if (!component) continue;
    const triggerActive = triggerFactor(fault, tickCount, scenarios);
    const severity = getSeverity(scenarios, fault.severity);
    const effects = effectIndex.get(`${component.role}::${fault.faultType}`) || fallback[fault.faultType] || {};
    const mitigation = mitigationForFault(activeReconfig, component, fault.faultType);
    const magnitude = severity.scale * triggerActive * (1 - mitigation);
    effective.push({
      fault,
      component,
      effects,
      triggerActive,
      severityScale: severity.scale,
      mitigation,
      magnitude,
      activeNow: triggerActive > 0,
    });
  }
  return effective;
}

export function computeImpacts(engine) {
  const effective = computeEffectiveFaults(engine);
  const { activeReconfig, model } = engine;
  const rec = activeReconfig || {};
  const r = (key) => Number(rec[key]) || 0;

  const impacts = {
    genLossByComponent: {},
    capacityLoss: 0,
    busEffLoss: 0,
    busVoltageDrop: 0,
    payloadHeat: 0,
    batteryHeat: 0,
    rtgHeat: 0,
    thermalControlLoss: 0,
    sensorBias: 0,
    gyroDriftAdd: 0,
    fgsErrorAdd: 0,
    rwaTorqueLoss: 0,
    rwaSpeedLossByComponent: {},
    pointingAdd: 0,
    antennaPointAdd: 0,
    commGainLossDb: 0,
    txPowerLossFrac: 0,
    uplinkLossDb: 0,
    cpuLoadAdd: 0,
    memErrAdd: 0,
    latencyAdd: 0,
    recorderLoss: 0,
    dataRateLoss: 0,
    payloadCapacityLoss: 0,
    payloadQualityLoss: 0,
    orbitThrustFrac: 0,
    vibrationAdd: 0,
    flowAdd: 0,
    pressureDrop: 0,
    pressureSensorBias: 0,
  };

  for (const item of effective) {
    if (item.magnitude <= 0) continue;
    const { component, effects, magnitude: m } = item;
    const add = (key, amount = 0) => {
      if (!amount) return;
      const k = key.toLowerCase();
      const target = Object.keys(impacts).find((name) => name.toLowerCase() === k);
      if (target && typeof impacts[target] === 'number') impacts[target] += amount;
    };

    // Power
    if (effects.genLoss) {
      impacts.genLossByComponent[component.id] =
        (impacts.genLossByComponent[component.id] || 0) + effects.genLoss * m;
    }
    add('capacityLoss', (effects.capacityLoss || 0) * m);
    add('busEffLoss', (effects.busEffLoss || 0) * m);
    add('busVoltageDrop', (effects.busVoltageDrop || 0) * m);

    // Heat routing
    const heat = (effects.heatAdd || 0) * m;
    if (component.role === 'battery') {
      impacts.batteryHeat += heat;
    } else if (component.role === 'rtg') {
      impacts.rtgHeat += (effects.rtgHeatAdd || 0) * m;
    } else {
      impacts.payloadHeat += heat * (HEAT_SINK_WEIGHT[component.role] ?? 0.5);
    }
    add('thermalControlLoss', (effects.thermalControlLoss || 0) * m);

    // Attitude (never writes to orbit)
    add('gyroDriftAdd', (effects.gyroDriftAdd || 0) * m);
    add('fgsErrorAdd', (effects.fgsErrorAdd || 0) * m);
    add('rwaTorqueLoss', (effects.rwaTorqueLoss || 0) * m);
    add('pointingAdd', (effects.pointingAdd || 0) * m);
    if (effects.rwaSpeedLoss) {
      impacts.rwaSpeedLossByComponent[component.id] =
        (impacts.rwaSpeedLossByComponent[component.id] || 0) + effects.rwaSpeedLoss * m;
    }

    // Communications
    add('antennaPointAdd', (effects.antennaPointAdd || 0) * m);
    add('commGainLossDb', (effects.commGainLossDb || 0) * m);
    add('txPowerLossFrac', (effects.txPowerLoss || 0) * m);
    add('uplinkLossDb', (effects.uplinkLossDb || 0) * m);
    add('dataRateLoss', (effects.dataRateLoss || 0) * m);

    // Computing
    add('cpuLoadAdd', (effects.cpuLoadAdd || 0) * m);
    add('memErrAdd', (effects.memErrAdd || 0) * m);
    add('latencyAdd', (effects.latencyAdd || 0) * m);
    add('recorderLoss', (effects.recorderLoss || 0) * m);
    add('sensorBias', (effects.sensorBias || 0) * m);

    // Payload
    add('payloadCapacityLoss', (effects.payloadCapacityLoss || 0) * m);
    add('payloadQualityLoss', (effects.payloadQualityLoss || 0) * m);

    // Structure & Voyager-only propulsion
    add('vibrationAdd', (effects.vibrationAdd || 0) * m);
    if (model === 'deep-space') {
      add('flowAdd', (effects.flowAdd || 0) * m);
      add('pressureDrop', (effects.pressureDrop || 0) * m);
      add('pressureSensorBias', (effects.pressureSensorBias || 0) * m);
      add('orbitThrustFrac', (effects.orbitThrustFrac || 0) * m);
    }
  }

  // A biased thermal sensor misleads the thermostat loop: telemetry bias has a
  // small real thermal-control consequence as well as corrupting the reading.
  impacts.thermalControlLoss += impacts.sensorBias * 0.22;

  // Global candidate modifiers (applied after per-fault mitigation)
  const thermalFactor = 1 - r('thermalMitigationFactor');
  impacts.payloadHeat *= thermalFactor;
  impacts.batteryHeat *= thermalFactor;
  impacts.rtgHeat *= thermalFactor;
  impacts.thermalControlLoss *= thermalFactor;

  const payloadFactor = 1 - r('payloadMitigationFactor');
  impacts.payloadCapacityLoss *= payloadFactor;
  impacts.payloadQualityLoss *= payloadFactor;

  const commFactor = 1 - r('commMitigationFactor');
  impacts.commGainLossDb *= commFactor;
  impacts.txPowerLossFrac *= commFactor;
  impacts.antennaPointAdd *= commFactor;

  impacts.rwaTorqueLoss = clamp(impacts.rwaTorqueLoss, 0, 1.5);
  impacts.capacityLoss = clamp(impacts.capacityLoss, 0, 1);
  impacts.genLossByComponent = Object.fromEntries(
    Object.entries(impacts.genLossByComponent).map(([id, v]) => [id, clamp(v, 0, 1)]),
  );
  impacts.busEffLoss = clamp(impacts.busEffLoss, 0, 0.72);
  impacts.txPowerLossFrac = clamp(impacts.txPowerLossFrac, 0, 0.95);
  impacts.dataRateLoss = clamp(impacts.dataRateLoss, 0, 0.94);

  return { effective, impacts };
}
