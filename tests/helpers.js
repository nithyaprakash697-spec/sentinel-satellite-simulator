import fs from 'node:fs';
import path from 'node:path';
import { loadStaticDataNode, missionBundleNode, WEBSITE_ROOT, PUBLIC_DIR } from '../src/data/nodeData.js';
import { AutonomousController } from '../src/controller/AutonomousController.js';

export { WEBSITE_ROOT, PUBLIC_DIR };

export const staticData = loadStaticDataNode();
export const rfSelfcheck = JSON.parse(fs.readFileSync(path.join(WEBSITE_ROOT, 'tests', 'fixtures', 'rf-selfcheck.json'), 'utf8'));
export const rfBundle = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'ml', 'fault-random-forest.json'), 'utf8'));

export const MISSION_IDS = ['earth-orbit', 'deep-space'];

export function makeController(missionId, options = {}) {
  return new AutonomousController({
    bundle: missionBundleNode(staticData, missionId),
    rfBundle,
    ...options,
  });
}

export function advance(controller, ticks) {
  for (let i = 0; i < ticks; i += 1) controller.tick();
  return controller.snapshot;
}

/** Runs one tick, expects PLAN-1 to start, then completes its verification window. */
export function runFaultToVerification(controller, fault, verifyTicks = 8) {
  controller.injectFault(fault);
  const atStart = controller.tick();
  const after = advance(controller, verifyTicks);
  return { atStart, after };
}

export function componentsFor(missionId) {
  return staticData.componentsDoc.components.filter((c) => c.mission === missionId);
}

export function profileFor(missionId) {
  const mission = staticData.missionsDoc.missions.find((m) => m.id === missionId);
  return staticData.telemetryProfiles.profiles[mission.telemetryProfile];
}
