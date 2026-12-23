import { publicUrl } from './publicUrl.js';

const jsonCache = new Map();

async function fetchJson(relPath) {
  if (jsonCache.has(relPath)) return jsonCache.get(relPath);
  const url = publicUrl(relPath);
  const promise = fetch(url, { cache: 'no-cache' }).then(async (res) => {
    if (!res.ok) throw new Error(`Failed to load ${relPath} (${res.status})`);
    return res.json();
  });
  jsonCache.set(relPath, promise);
  try {
    return await promise;
  } catch (err) {
    jsonCache.delete(relPath);
    throw err;
  }
}

export async function loadStaticData() {
  const [missionsDoc, componentsDoc, telemetryProfiles, scenarios, dependencies, constraints, candidatesDoc] =
    await Promise.all([
      fetchJson('data/missions.json'),
      fetchJson('data/components.json'),
      fetchJson('data/telemetry-profiles.json'),
      fetchJson('data/fault-scenarios.json'),
      fetchJson('data/dependencies.json'),
      fetchJson('data/safety-constraints.json'),
      fetchJson('data/reconfiguration-candidates.json'),
    ]);
  return { missionsDoc, componentsDoc, telemetryProfiles, scenarios, dependencies, constraints, candidatesDoc };
}

let rfCache = null;
export async function loadRandomForest() {
  if (!rfCache) {
    rfCache = fetchJson('ml/fault-random-forest.json').catch((err) => {
      rfCache = null;
      throw err;
    });
  }
  return rfCache;
}

export function profileForMission(telemetryProfiles, mission) {
  return telemetryProfiles.profiles[mission.telemetryProfile];
}

export function buildStaticBundle(staticData, mission) {
  const profile = profileForMission(staticData.telemetryProfiles, mission);
  return {
    mission,
    profile,
    componentsDoc: staticData.componentsDoc,
    scenarios: staticData.scenarios,
    dependencies: staticData.dependencies,
    constraints: staticData.constraints,
    candidatesDoc: staticData.candidatesDoc,
  };
}
