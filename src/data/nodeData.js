import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const WEBSITE_ROOT = path.resolve(here, '..', '..');
export const PUBLIC_DIR = path.join(WEBSITE_ROOT, 'public');

export function readPublicJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, relPath), 'utf8'));
}

/** Loads the same JSON documents the browser uses, for Node tools and tests. */
export function loadStaticDataNode() {
  return {
    missionsDoc: readPublicJson('data/missions.json'),
    componentsDoc: readPublicJson('data/components.json'),
    telemetryProfiles: readPublicJson('data/telemetry-profiles.json'),
    scenarios: readPublicJson('data/fault-scenarios.json'),
    dependencies: readPublicJson('data/dependencies.json'),
    constraints: readPublicJson('data/safety-constraints.json'),
    candidatesDoc: readPublicJson('data/reconfiguration-candidates.json'),
  };
}

export function missionBundleNode(staticData, missionId) {
  const mission = staticData.missionsDoc.missions.find((m) => m.id === missionId);
  if (!mission) throw new Error(`Unknown mission ${missionId}`);
  return {
    mission,
    profile: staticData.telemetryProfiles.profiles[mission.telemetryProfile],
    componentsDoc: staticData.componentsDoc,
    scenarios: staticData.scenarios,
    dependencies: staticData.dependencies,
    constraints: staticData.constraints,
    candidatesDoc: staticData.candidatesDoc,
    simSecondsPerTick: staticData.missionsDoc.simSecondsPerTickAt1x || 60,
  };
}
