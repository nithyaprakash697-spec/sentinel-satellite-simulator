import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { componentsFor, makeController, runFaultToVerification } from './helpers.js';

describe('autonomous reconfiguration pipeline', () => {
  it('runs DETECT → ... → VERIFY on a Hubble ADCS fault and evaluates candidates', () => {
    const controller = makeController('earth-orbit', { seed: 20261224, verifyTicks: 8 });
    const rw = componentsFor('earth-orbit').find((c) => c.subsystem === 'ADCS' && c.faults?.some((f) => f.type === 'actuator_stuck'));
    assert.ok(rw);

    const { after } = runFaultToVerification(controller, {
      componentId: rw.id,
      faultType: 'actuator_stuck',
      severity: 'moderate',
      trigger: 'immediate',
    });

    assert.ok(after.pipeline, 'expected an autonomous response pipeline');
    assert.ok(after.pipeline.candidates.length >= 2, 'expected multiple reconfiguration candidates');
    const feasible = after.pipeline.candidates.filter((c) => c.feasible);
    assert.ok(feasible.length >= 1, 'expected at least one feasible candidate');
    assert.ok(after.pipeline.verification, 'expected verification stage output');
    assert.ok(
      ['verified', 'recovered', 'partial', 'safe_mode', 'failed', 'degraded'].includes(after.pipeline.verification.status),
      `unexpected verification status: ${after.pipeline.verification.status}`,
    );
    assert.ok(after.reconfigs.length >= 1, 'expected an applied reconfiguration record');
  });

  it('runs the same pipeline on a Voyager propulsion fault and tracks trajectory deviation', () => {
    const controller = makeController('deep-space', { seed: 20261224, verifyTicks: 8 });
    const thruster = componentsFor('deep-space').find(
      (c) => c.subsystem === 'PROPULSION' && c.faults?.some((f) => f.type === 'thruster_stuck'),
    );
    assert.ok(thruster, 'expected a propulsion thruster_stuck component on Voyager');

    const { after } = runFaultToVerification(controller, {
      componentId: thruster.id,
      faultType: 'thruster_stuck',
      severity: 'moderate',
      trigger: 'immediate',
    });

    assert.ok(after.pipeline, 'expected a response pipeline on Voyager');
    assert.ok(after.pipeline.candidates.length >= 1, 'expected candidate strategies on Voyager');
    assert.ok(after.pipeline.verification, 'expected verification output on Voyager');
    assert.ok(
      (after.health?.orbit?.deviationKm ?? 0) > 0,
      'Voyager thruster_stuck fault should produce a non-zero trajectory deviation',
    );
  });

  it('resets cleanly back to nominal baseline state', () => {
    const controller = makeController('earth-orbit', { seed: 7, verifyTicks: 6 });
    const target = componentsFor('earth-orbit').find((c) => c.faults?.length > 0);
    runFaultToVerification(controller, {
      componentId: target.id,
      faultType: target.faults[0].type,
      severity: 'moderate',
      trigger: 'immediate',
    });
    assert.ok(controller.getSnapshot().faults.length >= 1);

    controller.reset();
    const fresh = controller.getSnapshot();
    assert.equal(fresh.faults.length, 0);
    assert.equal(fresh.reconfigs.length, 0);
    assert.equal(fresh.mode, 'NOMINAL');
  });
});
