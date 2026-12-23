import { buildEffectIndex, computeImpacts, getSeverity, getTrigger, triggerFactor } from './effects.js';
import { buildPropagation } from './propagation.js';
import { composeReconfigs } from './reconfiguration.js';
import { clamp, noise, round } from './math.js';

const HUBBLE = {
  missionId: 'earth-orbit',
  payloadBaseTempC: 18,
  batteryBaseTempC: 13.5,
  rtgBaseTempC: 310,
  sensorOffset: 2,
  solarW: 1240,
  rtgW: 0,
  nominalLoadW: 2340,
  minLoadW: 1140,
  essentialW: 1560,
  opsW: 780,
  scienceOpsW: 560,
  batteryWh: 1600,
  chargeSocNormalPct: 84,
  txNominalW: 18,
  signalNominalDbm: -82,
  linkMarginNominalDb: 12.5,
  uplinkNominalDb: 10.5,
  dataRateNominalKbps: 1200,
  baseCpuPct: 42,
  baseMemErr: 0,
  baseLatencyMs: 46,
  baseRecorderFreePct: 64,
  baseCapacityPct: 96,
  baseQualityPct: 97,
  baseVibrationMg: 2.5,
  baseRwa1Rpm: 4200,
  baseRwa2Rpm: 3850,
  baseFgsArcsec: 0.012,
  baseGyroDriftDegHr: 0.015,
};

const VOYAGER = {
  missionId: 'deep-space',
  payloadBaseTempC: 16,
  batteryBaseTempC: 13.5,
  rtgBaseTempC: 310,
  sensorOffset: 8,
  solarW: 0,
  rtgW: 82,
  nominalLoadW: 228,
  minLoadW: 116,
  essentialW: 116,
  opsW: 112,
  scienceOpsW: 64,
  batteryWh: 0,
  chargeSocNormalPct: 0,
  txNominalW: 20,
  signalNominalDbm: -152,
  linkMarginNominalDb: 6.5,
  uplinkNominalDb: 8.0,
  dataRateNominalKbps: 0.16,
  baseCpuPct: 44,
  baseMemErr: 0,
  baseLatencyMs: 0.8,
  baseRecorderFreePct: 0,
  baseCapacityPct: 96,
  baseQualityPct: 96,
  baseVibrationMg: 2.2,
  baseFgsArcsec: 0.0,
  baseGyroDriftDegHr: 0.02,
};

export class SimulationEngine {
  constructor({
    mission,
    componentsDoc,
    profile,
    scenarios,
    dependencies,
    constraints,
    candidatesDoc,
    simSecondsPerTick = 60,
    seed = 20261224,
  }) {
    if (!mission || !profile || !componentsDoc || !scenarios) {
      throw new Error('SimulationEngine requires mission, profile, components, scenarios documents');
    }
    this.mission = mission;
    this.model = mission.id;
    this.isHubble = this.model !== 'deep-space';
    this.constants = this.isHubble ? HUBBLE : VOYAGER;
    this.profile = profile;
    this.channels = profile.channels;
    this.channelMeta = new Map(this.channels.map((c) => [c.id, c]));
    this.componentsDoc = componentsDoc;
    this.subsystems = componentsDoc.subsystems;
    this.components = componentsDoc.components.filter((c) => c.mission === this.model);
    this.componentsById = new Map(this.components.map((c) => [c.id, c]));
    this.scenarios = scenarios;
    this.effectIndex = buildEffectIndex(scenarios);
    this.dependencies = dependencies;
    this.constraints = constraints;
    this.constraintSet = constraints.missions[this.model];
    this.candidatesDoc = candidatesDoc;
    this.simSecondsPerTick = simSecondsPerTick;
    this.seed = seed;
    this.reset();
  }

  reset(seed = this.seed) {
    this.seed = seed;
    this.tickCount = 0;
    this.simTimeSec = 0;
    this.faults = [];
    this.nextFaultSeq = 1;
    this.reconfigs = [];
    this.activeReconfig = null;
    this.propagation = null;
    this.telemetry = null;
    this.effectiveFaults = [];
    this.impacts = null;
    this.health = null;
    this.missionLoss = false;
    this.lossReason = null;
    this.mode = 'NOMINAL';
    this.modeReason = 'All subsystems within nominal band.';
    const c = this.constants;
    this.dyn = {
      batteryEnergyWh: c.batteryWh * (c.chargeSocNormalPct / 100),
      pointingNorm: 0,
      payloadTempC: c.payloadBaseTempC,
      batteryTempC: c.batteryBaseTempC,
      rtgTempC: c.rtgBaseTempC,
      propellantRemainingPct: 100,
      actualPressureKpa: 1500,
      orbitDeviationKm: 0,
      lossTicks: 0,
      orbitReplans: 0,
    };
    this.step();
    return this;
  }

  injectFault({ componentId, faultType, severity = 'moderate', trigger = 'immediate' }) {
    const comp = this.componentsById.get(componentId);
    if (!comp) throw new Error(`Component ${componentId} is not part of ${this.mission.shortName}`);
    const faultDef = comp.faults.find((f) => f.type === faultType);
    if (!faultDef) throw new Error(`Fault type ${faultType} is not valid for ${comp.name}`);
    const sev = getSeverity(this.scenarios, severity);
    const trig = getTrigger(this.scenarios, trigger);
    const fault = {
      id: `F${this.nextFaultSeq++}`,
      componentId,
      faultType,
      label: faultDef.label,
      severity: sev.id,
      trigger: trig.id,
      injectedTick: this.tickCount,
    };
    this.faults.push(fault);
    return fault;
  }

  clearFaults() {
    this.faults = [];
    this.reconfigs = [];
    this.activeReconfig = null;
    this.missionLoss = false;
    this.lossReason = null;
    this.dyn.lossTicks = 0;
    this.dyn.orbitDeviationKm = 0;
    this.dyn.orbitReplans = 0;
    return this;
  }

  applyReconfiguration(candidate) {
    if (!candidate || candidate.isHold) return false;
    this.reconfigs.push(candidate);
    if (candidate.replanOrbit) {
      this.dyn.orbitDeviationKm *= 0.2;
      this.dyn.orbitReplans += 1;
    }
    this.activeReconfig = composeReconfigs(this.reconfigs);
    return true;
  }

  step(opts = {}) {
    this.tickCount += 1;
    this.simTimeSec += this.simSecondsPerTick;
    this.activeReconfig = composeReconfigs(this.reconfigs);
    const { effective, impacts } = computeImpacts(this);
    this.effectiveFaults = effective;
    this.impacts = impacts;
    this._updatePhysical();
    this._updateMode();
    this._buildHealth();
    if (!opts.projection) {
      this._buildTelemetry();
      this.propagation = buildPropagation(this);
    }
    return this.telemetry;
  }

  _updatePhysical() {
    const c = this.constants;
    const imp = this.impacts;
    const rec = this.activeReconfig || {};
    const dyn = this.dyn;
    const isH = this.isHubble;

    // ---------- Power generation ----------
    const genLoss = imp.genLossByComponent;
    const solarA_W = isH ? c.solarW * (1 - clamp(genLoss['hst-sa-a'] || 0, 0, 1)) : 0;
    const solarB_W = isH ? c.solarW * (1 - clamp(genLoss['hst-sa-b'] || 0, 0, 1)) : 0;
    const rtg1_W = !isH ? c.rtgW * (1 - clamp(genLoss['vg-rtg-1'] || 0, 0, 1)) : 0;
    const rtg2_W = !isH ? c.rtgW * (1 - clamp(genLoss['vg-rtg-2'] || 0, 0, 1)) : 0;
    const rtg3_W = !isH ? c.rtgW * (1 - clamp(genLoss['vg-rtg-3'] || 0, 0, 1)) : 0;
    const rawGenerationW = isH ? solarA_W + solarB_W : rtg1_W + rtg2_W + rtg3_W;
    const busEff = clamp(1 - imp.busEffLoss, 0.32, 1);
    const generationW = rawGenerationW * busEff;

    // ---------- Thermal accumulators ----------
    const heatTotal = imp.payloadHeat + imp.thermalControlLoss * 0.8;
    const payloadTargetC = c.payloadBaseTempC + heatTotal * 32;
    dyn.payloadTempC += (payloadTargetC - dyn.payloadTempC) * 0.17;
    const batteryTargetC = c.batteryBaseTempC + (isH ? imp.batteryHeat * 40 : 0);
    dyn.batteryTempC += (batteryTargetC - dyn.batteryTempC) * 0.14;
    const rtgTargetC = c.rtgBaseTempC + imp.rtgHeat * 90;
    dyn.rtgTempC += (rtgTargetC - dyn.rtgTempC) * 0.16;

    // ---------- Attitude (decoupled from trajectory) ----------
    const pointingRaw = clamp(
      imp.rwaTorqueLoss * 0.58 + imp.gyroDriftAdd * 0.72 + imp.fgsErrorAdd * 0.68 + imp.pointingAdd * 0.82,
      0,
      1.35,
    );
    const pointingTarget = pointingRaw * (1 - clamp(rec.pointingMitigationFactor || 0, 0, 0.95));
    dyn.pointingNorm += (pointingTarget - dyn.pointingNorm) * 0.24;
    if (Math.abs(dyn.pointingNorm) < 0.0001) dyn.pointingNorm = 0;

    // ---------- Loads ----------
    const faultCapLoss = clamp(imp.payloadCapacityLoss, 0, 1.2);
    const faultQualLoss = clamp(imp.payloadQualityLoss, 0, 1.2);
    let loadW;
    if (isH) {
      const autoScienceSaving = Math.min(c.scienceOpsW, faultCapLoss * c.scienceOpsW);
      const opsLoad = Math.max(0, c.opsW - autoScienceSaving);
      loadW = clamp(c.essentialW + opsLoad - (rec.loadShedW || 0), c.minLoadW, c.nominalLoadW);
    } else {
      const autoScienceSaving = Math.min(c.scienceOpsW, faultCapLoss * c.scienceOpsW);
      const opsLoad = Math.max(0, c.opsW - autoScienceSaving);
      loadW = clamp(c.essentialW + opsLoad - (rec.loadShedW || 0), c.minLoadW, c.nominalLoadW);
    }
    const marginW = generationW - loadW;

    // ---------- Battery (Hubble only; Voyager has none) ----------
    let batterySocPct = null;
    let batteryEnergyWh = null;
    let batteryUsableWh = null;
    if (isH) {
      const capLoss = clamp(imp.capacityLoss, 0, 1);
      batteryUsableWh = c.batteryWh * (1 - capLoss);
      dyn.batteryEnergyWh = Math.min(dyn.batteryEnergyWh, batteryUsableWh);
      const hasContingency = this.faults.length > 0 || this.reconfigs.length > 0;
      const chargeCeilingWh = Math.min(
        batteryUsableWh,
        c.batteryWh * ((hasContingency ? 99.5 : c.chargeSocNormalPct) / 100),
      );
      if (marginW > 0) {
        if (dyn.batteryEnergyWh < chargeCeilingWh) {
          const addWh = (marginW * this.simSecondsPerTick * 0.97) / 3600;
          dyn.batteryEnergyWh = Math.min(chargeCeilingWh, dyn.batteryEnergyWh + addWh);
        }
      } else if (marginW < 0) {
        const drawWh = (-marginW * this.simSecondsPerTick) / 3600;
        dyn.batteryEnergyWh = Math.max(0, dyn.batteryEnergyWh - drawWh);
      }
      batterySocPct = clamp((dyn.batteryEnergyWh / c.batteryWh) * 100, 0, 100);
      batteryEnergyWh = dyn.batteryEnergyWh;
    }
    const lowBatteryPenalty =
      isH && marginW < 0 && batterySocPct !== null
        ? ((Math.max(0, 18 - batterySocPct) / 18) * 2.2 + (dyn.batteryEnergyWh <= 0.5 ? 1.5 : 0))
        : 0;
    const busVoltageV = isH
      ? clamp(28.0 - imp.busVoltageDrop * 3.0 - lowBatteryPenalty, 16, 33)
      : clamp(28.5 - imp.busVoltageDrop * 2.6 - (marginW < 0 ? clamp(-marginW / 35, 0, 5.5) : 0), 16, 33);
    const busCurrentA = loadW / Math.max(busVoltageV, 16);

    // ---------- Telecom ----------
    const txPowerLoss = clamp(imp.txPowerLossFrac, 0, 0.95);
    const txLossDb = -10 * Math.log10(Math.max(0.06, 1 - txPowerLoss));
    const explicitGainLossDb = imp.commGainLossDb * 15;
    const antennaPointLossDb = imp.antennaPointAdd * 12;
    const attitudeLossDb = dyn.pointingNorm * 7.2;
    const totalLossDb = explicitGainLossDb + antennaPointLossDb + attitudeLossDb + txLossDb;
    const txPowerW = c.txNominalW * (1 - txPowerLoss);
    const linkMarginDb = clamp(c.linkMarginNominalDb - totalLossDb, -30, c.linkMarginNominalDb + 1.5);
    const signalStrengthDbm = clamp(c.signalNominalDbm - totalLossDb * 0.92, -205, -60);
    const uplinkLossDb = imp.uplinkLossDb * 12.2 + attitudeLossDb * 0.22 + antennaPointLossDb * 0.15;
    const uplinkMarginDb = clamp(c.uplinkNominalDb - uplinkLossDb, -30, c.uplinkNominalDb + 1);
    const hgaPointingErrorDeg = (isH ? 0.022 : 0.045) + imp.antennaPointAdd * 2.5 + dyn.pointingNorm * 0.82;

    // ---------- Payload performance ----------
    const thermalPenalty = Math.max(0, dyn.payloadTempC - 30) * 4.2;
    const pointingPenalty = Math.max(0, dyn.pointingNorm - 0.18) * (isH ? 25 : 12);
    const reconfigPenalty = rec.payloadCapacityPenaltyPct || 0;
    const capacityPct = clamp(
      c.baseCapacityPct - faultCapLoss * 92 - reconfigPenalty - thermalPenalty - pointingPenalty,
      0,
      100,
    );
    const qualityPct = clamp(
      c.baseQualityPct - faultQualLoss * 88 - reconfigPenalty * 0.25 - thermalPenalty * 1.25 - pointingPenalty * 1.35
        - imp.recorderLoss * 18 - imp.memErrAdd * 6,
      0,
      100,
    );
    const dataRateBase =
      c.dataRateNominalKbps *
      (1 - clamp(imp.dataRateLoss, 0, 0.94)) *
      (1 - clamp((rec.dataRatePenaltyPct || 0) / 100, 0, 0.95));
    const linkFactor = linkMarginDb < 0 ? clamp(1 + linkMarginDb / 10, 0.05, 1) : 1;
    const capacityFactor = 0.45 + 0.55 * Math.min(1, capacityPct / Math.max(1, c.baseCapacityPct));
    const dataRateKbps = Math.max(0, dataRateBase * linkFactor * capacityFactor);

    // ---------- OBC ----------
    const cpuLoadPct = clamp(
      c.baseCpuPct + imp.cpuLoadAdd * 54 + Math.max(0, dyn.payloadTempC - 34) * 0.6,
      3,
      122,
    );
    const memErrRate = Math.max(0, imp.memErrAdd * 22 + imp.recorderLoss * 2);
    const latencyAddFactor = c.baseLatencyMs * (isH ? 19.5 : 10);
    const latencyValue = c.baseLatencyMs + imp.latencyAdd * latencyAddFactor + imp.cpuLoadAdd * (isH ? 120 : 1.2);

    // ---------- Hubble ADCS telemetry ----------
    const rwa1Loss = clamp(imp.rwaSpeedLossByComponent['hst-rwa-1'] || 0, 0, 0.99);
    const rwa2Loss = clamp(imp.rwaSpeedLossByComponent['hst-rwa-2'] || 0, 0, 0.99);
    const rwa1Rpm = c.baseRwa1Rpm * (1 - rwa1Loss);
    const rwa2Rpm = c.baseRwa2Rpm * (1 - rwa2Loss);
    const rwaCurrentA = 0.72 + imp.rwaTorqueLoss * 1.5 + imp.payloadHeat * 0.25;
    const pointingErrorMas = 8 + dyn.pointingNorm * 1150;
    const pointingErrorDeg = 0.04 + dyn.pointingNorm * 3.6;
    const gyroDriftDegHr = c.baseGyroDriftDegHr + imp.gyroDriftAdd * 3.4;
    const fgsErrorArcsec = isH ? c.baseFgsArcsec + imp.fgsErrorAdd * 2.4 : 0;
    const thrusterPulseRate = clamp(3.2 + imp.pointingAdd * 26 + imp.flowAdd * 0.4, 0, 120);

    // ---------- Thermal telemetry ----------
    const sensorReadingC = dyn.payloadTempC + c.sensorOffset + imp.sensorBias * 18;
    const heaterDutyPct = clamp(38 + (18 - dyn.payloadTempC) * 1.1 + imp.thermalControlLoss * 10, 0, 100);
    const louverPct = clamp(62 + (dyn.payloadTempC - 16) * 2.0 - imp.thermalControlLoss * 60, 0, 100);

    // ---------- Voyager propulsion & trajectory ----------
    let propulsion = null;
    let orbit = { deviationKm: 0 };
    if (!isH) {
      const flowGps = 0.02 + imp.flowAdd * 1.16;
      const tcmThrustN = Math.max(0, imp.orbitThrustFrac * 45);
      const depletionPerTick =
        imp.flowAdd * 0.12 + imp.pressureDrop * 0.025 + imp.orbitThrustFrac * 0.018;
      dyn.propellantRemainingPct = clamp(dyn.propellantRemainingPct - depletionPerTick, 0, 100);
      const pressureTarget = clamp(
        1500 - (100 - dyn.propellantRemainingPct) * 3.0 - imp.pressureDrop * 900,
        40,
        1800,
      );
      dyn.actualPressureKpa += (pressureTarget - dyn.actualPressureKpa) * 0.25;
      const reportedPressure = clamp(dyn.actualPressureKpa - imp.pressureSensorBias * 620, 0, 1800);
      propulsion = {
        propellantPressureKpa: reportedPressure,
        actualPressureKpa: dyn.actualPressureKpa,
        flowGps,
        tcmThrustN,
        propellantRemainingPct: dyn.propellantRemainingPct,
      };
      // Trajectory changes ONLY from Voyager propulsion faults — no ADCS term here.
      if (imp.orbitThrustFrac > 0 || imp.pressureDrop > 0) {
        dyn.orbitDeviationKm = clamp(
          dyn.orbitDeviationKm + imp.orbitThrustFrac * 0.62 + imp.pressureDrop * 0.1,
          0,
          120,
        );
      }
      orbit = { deviationKm: dyn.orbitDeviationKm, replans: dyn.orbitReplans };
    }

    // ---------- Assemble health state ----------
    const obc = isH
      ? {
          cpuLoadPct,
          memErrRate,
          cmdLatencyMs: latencyValue,
          recorderFreePct: clamp(64 - imp.recorderLoss * 44 - faultQualLoss * 12, 1, 100),
        }
      : {
          ccsCpuLoadPct: cpuLoadPct,
          ccsMemErrRate: memErrRate,
          ccsCmdLatencyS: latencyValue,
          fdsLoadPct: clamp(48 + imp.recorderLoss * 34 + imp.cpuLoadAdd * 22 + faultCapLoss * 8, 5, 118),
          fdsDataIntegrityPct: clamp(
            99 - imp.recorderLoss * 58 - imp.cpuLoadAdd * 12 - imp.memErrAdd * 16 - faultQualLoss * 18,
            0,
            100,
          ),
        };

    this.health = {
      power: {
        solarA_W,
        solarB_W,
        rtg1_W,
        rtg2_W,
        rtg3_W,
        rawGenerationW,
        generationW,
        loadW,
        marginW,
        busEff,
        busVoltageV,
        busCurrentA,
        batterySocPct,
        batteryEnergyWh,
        batteryUsableWh,
        loadShedW: rec.loadShedW || 0,
      },
      adcs: {
        rwa1Rpm,
        rwa2Rpm,
        rwaCurrentA,
        pointingErrorMas,
        pointingErrorDeg,
        pointingNorm: dyn.pointingNorm,
        gyroDriftDegHr,
        fgsErrorArcsec,
        thrusterPulseRate,
      },
      comm: {
        hgaPointingErrorDeg,
        signalStrengthDbm,
        linkMarginDb,
        uplinkMarginDb,
        txPowerW,
        dataRateKbps,
        totalLossDb,
      },
      obc,
      thermal: {
        sensorReadingC,
        payloadTempC: dyn.payloadTempC,
        payloadTargetC,
        batteryTempC: dyn.batteryTempC,
        rtgTempC: isH ? dyn.batteryTempC : dyn.rtgTempC,
        heaterDutyPct,
        louverPct,
      },
      payload: { capacityPct, qualityPct },
      structure: { vibrationMg: c.baseVibrationMg + imp.vibrationAdd * 26 },
      propulsion,
      orbit,
    };
  }

  _updateMode() {
    const h = this.health;
    const dyn = this.dyn;
    const isH = this.isHubble;
    let safeReason = null;
    let degradedReason = null;
    let lossCandidate = null;

    if (isH) {
      if (h.power.batterySocPct < 25) safeReason = `Battery reserve low (${h.power.batterySocPct.toFixed(1)}%).`;
      if (h.power.busVoltageV < 26.2) safeReason = `Bus voltage low (${h.power.busVoltageV.toFixed(1)} V).`;
      if (h.thermal.batteryTempC > 42) safeReason = `Battery temperature high (${h.thermal.batteryTempC.toFixed(1)} °C).`;
      if (h.thermal.payloadTempC > 36) safeReason = `Payload bay temperature high (${h.thermal.payloadTempC.toFixed(1)} °C).`;
      if (h.adcs.pointingErrorMas > 700) degradedReason = `Pointing error high (${h.adcs.pointingErrorMas.toFixed(0)} mas).`;
      if (h.comm.linkMarginDb < 0) degradedReason = `Downlink margin negative (${h.comm.linkMarginDb.toFixed(1)} dB).`;
      if (h.power.marginW < 0 && h.power.batterySocPct >= 25) {
        degradedReason = `Battery carrying a ${Math.abs(h.power.marginW).toFixed(0)} W deficit.`;
      }
      const batteryEmpty = dyn.batteryEnergyWh <= 0.5 || h.power.batteryUsableWh <= 0.5;
      if (batteryEmpty && h.power.marginW < -2) lossCandidate = 'Battery exhausted while bus load exceeds generation';
      else if (h.power.busVoltageV < 21.5) lossCandidate = 'Bus undervoltage beyond recovery';
      else if (h.thermal.batteryTempC > 55) lossCandidate = 'Battery thermal runaway';
      else if (h.thermal.payloadTempC > 55) lossCandidate = 'Unrecoverable payload bay overheating';
    } else {
      if (h.power.marginW < 0) safeReason = `RTG generation deficit (${h.power.marginW.toFixed(1)} W); no battery is carried.`;
      if (h.power.busVoltageV < 26.5) safeReason = `Bus voltage low (${h.power.busVoltageV.toFixed(1)} V).`;
      if (h.thermal.payloadTempC > 36) safeReason = `Science bay temperature high (${h.thermal.payloadTempC.toFixed(1)} °C).`;
      if (h.thermal.rtgTempC > 430) safeReason = `RTG casing temperature high (${h.thermal.rtgTempC.toFixed(0)} °C).`;
      if (h.adcs.pointingErrorDeg > 3.2) degradedReason = `Attitude error high (${h.adcs.pointingErrorDeg.toFixed(2)}°); HGA off beam.`;
      if (h.comm.linkMarginDb < 0) degradedReason = `X-band link margin negative (${h.comm.linkMarginDb.toFixed(1)} dB).`;
      if (h.orbit.deviationKm > 0.5) degradedReason = `Cruise path off plan by ${h.orbit.deviationKm.toFixed(1)} km (illustrative).`;
      if (h.propulsion.propellantPressureKpa < 300) degradedReason = `Propellant pressure low (${h.propulsion.propellantPressureKpa.toFixed(0)} kPa).`;
      if (h.power.marginW <= -95) lossCandidate = 'Generation deficit exceeds the survival load floor';
      else if (h.power.busVoltageV < 21.5) lossCandidate = 'Bus undervoltage beyond recovery';
      else if (h.thermal.payloadTempC > 55) lossCandidate = 'Unrecoverable science bay overheating';
      else if (h.orbit.deviationKm > 30) lossCandidate = 'Cruise trajectory departed beyond correction limit';
      else if (h.propulsion.propellantRemainingPct <= 1) lossCandidate = 'Propellant exhausted';
    }

    if (lossCandidate) dyn.lossTicks += 1;
    else dyn.lossTicks = Math.max(0, dyn.lossTicks - 1);
    const threshold = lossCandidate && lossCandidate.includes('Generation deficit') ? 10 : 8;
    if (!this.missionLoss && lossCandidate && dyn.lossTicks >= threshold) {
      this.missionLoss = true;
      this.lossReason = lossCandidate;
    }
    if (!this.missionLoss) this.lossReason = null;

    if (this.missionLoss) {
      this.mode = 'MISSION LOSS';
      this.modeReason = this.lossReason || 'Mission loss sustained.';
    } else if (safeReason) {
      this.mode = 'SAFE MODE';
      this.modeReason = safeReason;
    } else {
      const activeFaultNow = this.effectiveFaults.some((f) => f.activeNow);
      if (activeFaultNow || this.reconfigs.length > 0 || degradedReason) {
        const primaryLabels = this.effectiveFaults
          .filter((f) => f.activeNow)
          .map((f) => `${f.component.shortName} ${f.fault.label}`)
          .join('; ');
        this.mode = 'DEGRADED';
        this.modeReason = degradedReason || `${primaryLabels || 'Residual fault'} — active reconfiguration or residual fault remains.`;
      } else {
        this.mode = 'NOMINAL';
        this.modeReason = 'All subsystems within nominal band.';
      }
    }
  }

  _buildHealth() {
    // health already holds this tick's state; method kept for a clear lifecycle hook.
  }

  _channelValue(source) {
    if (source === 'batteryTempC') return this.health.thermal.batteryTempC;
    const parts = source.split('.');
    let v = this.health;
    for (const p of parts) {
      if (v == null) return 0;
      v = v[p];
    }
    return typeof v === 'number' ? v : 0;
  }

  _buildTelemetry() {
    const values = {};
    for (let i = 0; i < this.channels.length; i += 1) {
      const ch = this.channels[i];
      let raw = this._channelValue(ch.source);
      if (raw == null || Number.isNaN(raw)) raw = ch.nominal;
      const nominalZero = Math.abs(ch.nominal) < 1e-9;
      const amp = nominalZero ? Math.max(Math.abs(ch.scale) * 0.001, 0.002) : Math.abs(ch.scale) * 0.0045;
      const phase = (this.tickCount + (this.seed % 89)) * 0.071 + i * 1.73;
      const jitter = noise(this.seed, this.tickCount, i) * amp;
      const wave = Math.sin(phase) * amp * 0.35;
      let val = raw + jitter + wave;
      if (ch.source === 'payload.qualityPct' || ch.source === 'payload.capacityPct' || ch.source === 'obc.fdsDataIntegrityPct') {
        val = clamp(val, 0, 100);
      }
      if (typeof ch.min === 'number') val = Math.max(ch.min, val);
      if (typeof ch.max === 'number') val = Math.min(ch.max, val);
      values[ch.id] = round(val, ch.precision ?? 1);
    }
    this.telemetry = {
      tick: this.tickCount,
      simSec: this.simTimeSec,
      missionId: this.model,
      mode: this.mode,
      values,
    };
  }

  getTelemetrySnapshot() {
    return this.telemetry;
  }

  getHealthMetrics() {
    const h = this.health;
    const metrics = {
      'power.marginW': h.power.marginW,
      'power.generationW': h.power.generationW,
      'power.loadW': h.power.loadW,
      'power.busVoltageV': h.power.busVoltageV,
      'power.batterySocPct': h.power.batterySocPct ?? 84,
      'thermal.payloadTempC': h.thermal.payloadTempC,
      'thermal.batteryTempC': h.thermal.batteryTempC,
      'thermal.rtgTempC': h.thermal.rtgTempC,
      'thermal.payloadTargetC': h.thermal.payloadTargetC,
      'adcs.pointingNorm': h.adcs.pointingNorm,
      'adcs.pointingErrorMas': h.adcs.pointingErrorMas,
      'adcs.pointingErrorDeg': h.adcs.pointingErrorDeg,
      'comm.linkMarginDb': h.comm.linkMarginDb,
      'comm.uplinkMarginDb': h.comm.uplinkMarginDb,
      'comm.dataRateKbps': h.comm.dataRateKbps,
      'payload.capacityPct': h.payload.capacityPct,
      'payload.qualityPct': h.payload.qualityPct,
      'structure.vibrationMg': h.structure.vibrationMg,
      'orbit.deviationKm': h.orbit?.deviationKm ?? 0,
      'propulsion.propellantPressureKpa': h.propulsion?.propellantPressureKpa ?? 1500,
      'propulsion.propellantRemainingPct': h.propulsion?.propellantRemainingPct ?? 100,
      'propulsion.flowGps': h.propulsion?.flowGps ?? 0.02,
      'propulsion.tcmThrustN': h.propulsion?.tcmThrustN ?? 0,
      'obc.cpuLoadPct': this.isHubble ? h.obc.cpuLoadPct : h.obc.ccsCpuLoadPct,
      'obc.level': this.isHubble ? h.obc.cpuLoadPct / 100 : h.obc.ccsCpuLoadPct / 100,
    };
    if (!this.isHubble) metrics['thermal.rtgTempC'] = h.thermal.rtgTempC;
    return metrics;
  }

  /** Lightweight copy used by safety projections; shares immutable documents. */
  createFork(extraReconfigs = []) {
    const fork = Object.create(SimulationEngine.prototype);
    fork.mission = this.mission;
    fork.model = this.model;
    fork.isHubble = this.isHubble;
    fork.constants = this.constants;
    fork.profile = this.profile;
    fork.channels = this.channels;
    fork.channelMeta = this.channelMeta;
    fork.componentsDoc = this.componentsDoc;
    fork.subsystems = this.subsystems;
    fork.components = this.components;
    fork.componentsById = this.componentsById;
    fork.scenarios = this.scenarios;
    fork.effectIndex = this.effectIndex;
    fork.dependencies = this.dependencies;
    fork.constraints = this.constraints;
    fork.constraintSet = this.constraintSet;
    fork.candidatesDoc = this.candidatesDoc;
    fork.simSecondsPerTick = this.simSecondsPerTick;
    fork.seed = this.seed;
    fork.tickCount = this.tickCount;
    fork.simTimeSec = this.simTimeSec;
    fork.faults = this.faults.map((f) => ({ ...f }));
    fork.nextFaultSeq = this.nextFaultSeq;
    fork.reconfigs = [...this.reconfigs];
    fork.activeReconfig = composeReconfigs(fork.reconfigs);
    fork._projection = true;
    fork.propagation = null;
    fork.telemetry = this.telemetry;
    fork.effectiveFaults = this.effectiveFaults;
    fork.impacts = this.impacts;
    fork.dyn = { ...this.dyn };
    fork.health = this.health;
    fork.missionLoss = this.missionLoss;
    fork.lossReason = this.lossReason;
    fork.mode = this.mode;
    fork.modeReason = this.modeReason;
    for (const rec of extraReconfigs) {
      if (!rec || rec.isHold) continue;
      fork.reconfigs.push(rec);
      if (rec.replanOrbit) fork.dyn.orbitDeviationKm *= 0.2;
    }
    fork.activeReconfig = composeReconfigs(fork.reconfigs);
    return fork;
  }

  getComponentHealth(componentId) {
    const comp = this.componentsById.get(componentId);
    if (!comp) return null;
    const prop = this.propagation;
    const status = prop?.componentStatus?.[componentId] || 'normal';
    const subStatus = prop?.subsystemStatus?.[comp.subsystem] || 'normal';
    return {
      status,
      subsystemStatus: subStatus,
      activeFaults: this.effectiveFaults
        .filter((f) => f.fault.componentId === componentId)
        .map((f) => ({
          id: f.fault.id,
          label: f.fault.label,
          faultType: f.fault.faultType,
          severity: f.fault.severity,
          trigger: f.fault.trigger,
          activeNow: f.activeNow,
          mitigationPct: Math.round(f.mitigation * 100),
          residualPct: round(clamp(f.magnitude, 0, 1.5) * 100, 1),
        })),
    };
  }
}
