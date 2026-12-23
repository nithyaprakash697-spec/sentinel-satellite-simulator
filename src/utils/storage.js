import { publicUrl } from '../data/publicUrl.js';

const HISTORY_KEY = 'sentinel:v1:history';
const PREFS_KEY = 'sentinel:v1:prefs';
const LAST_KEY = 'sentinel:v1:last-mission';

function read(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage may be disabled; the simulator still works in-memory */
  }
}

export function detectQuality() {
  if (typeof navigator === 'undefined') return 'MEDIUM';
  const cores = navigator.hardwareConcurrency || 4;
  const memory = navigator.deviceMemory || 4;
  if (cores <= 4 || memory <= 4) return 'LOW';
  return 'MEDIUM';
}

export function loadPrefs() {
  const stored = read(PREFS_KEY, null) || {};
  const quality = ['LOW', 'MEDIUM', 'HIGH'].includes(stored.quality) ? stored.quality : detectQuality();
  const speed = [1, 2, 4, 8].includes(stored.speed) ? stored.speed : 1;
  const autoRotate = typeof stored.autoRotate === 'boolean' ? stored.autoRotate : true;
  return { quality, speed, autoRotate };
}

export function savePrefs(prefs) {
  write(PREFS_KEY, prefs);
}

export function loadHistory() {
  const list = read(HISTORY_KEY, []);
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => item && typeof item.missionId === 'string' && item.id)
    .slice(0, 6);
}

export function saveHistory(list) {
  write(HISTORY_KEY, list.slice(0, 6));
}

export function clearStoredHistory() {
  try {
    window.localStorage.removeItem(HISTORY_KEY);
  } catch {
    /* ignore */
  }
}

export function loadLastMission() {
  try {
    const v = window.localStorage.getItem(LAST_KEY);
    return v || null;
  } catch {
    return null;
  }
}

export function saveLastMission(missionId) {
  try {
    window.localStorage.setItem(LAST_KEY, missionId);
  } catch {
    /* ignore */
  }
}

export function previewSrc(relPath) {
  return publicUrl(relPath);
}

export { HISTORY_KEY, PREFS_KEY, LAST_KEY };
