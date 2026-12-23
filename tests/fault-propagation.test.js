import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MISSION_IDS, componentsFor, makeController, advance } from './helpers.js';

describe('fault propagation engine', () => {
  it('starts nominal with empty propagation layers on both missions', () => {
    for (const missionId of MISSION_IDS) {
      const controller = makeController(missionId, { seed: 42, verifyTicks: 8 });
      const snap = controller.getSnapshot();
      assert.equal(snap.mode, 'NOMINAL');
      assert.equal(snap.propagation.primary.length, 0);
      assert.equal(snap.propagation.direct.length, 0);
      assert.equal(snap.propagation.secondary.length, 0);
      assert.equal(snap.propagation.mission.length, 0);
    }
  });

  it('propagates Hubble reaction wheel fault without changing orbit', () => {
    const controller = makeController('earth-orbit', { seed: 42, verifyTicks: 8 });
    const comps = componentsFor('earth-orbit');
    const rw = comps.find((c) => c.subsystem === 'ADCS' && c.faults?.some((f) => f.type === 'actuator_stuck'));
    assert.ok(rw, 'expected an ADCS actuator_stuck component on Hubble');

    const beforeOrbit = controller.getSnapshot().health?.orbit?.deviationKm ?? 0;
    controller.injectFault({ componentId: rw.id, faultType: 'actuator_stuck', severity: 'moderate', trigger: 'immediate' });
    const snap = advance(controller, 1);

    assert.ok(snap.propagation.primary.length >= 1);
    assert.equal(snap.propagation.primary[0].componentId, rw.id);
    assert.equal(snap.propagation.primary[0].status, 'faulted');
    assert.ok(
      snap.propagation.direct.length + snap.propagation.secondary.length + snap.propagation.mission.length >= 1,
      'expected downstream propagation nodes',
    );
    const afterOrbit = snap.health?.orbit?.deviationKm ?? 0;
    assert.equal(afterOrbit, beforeOrbit, 'ADCS fault must not automatically alter Hubble orbital trajectory');
  });

  it('keeps mission-specific hardware separated in propagation targets', () => {
    for (const missionId of MISSION_IDS) {
      const validIds = new Set(componentsFor(missionId).map((c) => c.id));
      const controller = makeController(missionId, { seed: 99, verifyTicks: 8 });
      const target = componentsFor(missionId).find((c) => c.faults?.length > 0);
      controller.injectFault({
        componentId: target.id,
        faultType: target.faults[0].type,
        severity: 'severe',
        trigger: 'immediate',
      });
      const snap = advance(controller, 1);
      for (const layer of ['primary', 'direct', 'secondary', 'mission']) {
        for (const node of snap.propagation[layer]) {
          if (node.componentId) {
            assert.ok(validIds.has(node.componentId), `${missionId}: foreign component ${node.componentId} in ${layer}`);
          }
        }
      }
    }
  });
});
