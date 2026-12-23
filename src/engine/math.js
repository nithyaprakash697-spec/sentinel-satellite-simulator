export function clamp(value, lo, hi) {
  return Math.min(hi, Math.max(lo, value));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function round(value, precision = 1) {
  const p = 10 ** precision;
  return Math.round((value + Number.EPSILON) * p) / p;
}

export function sum(values) {
  return values.reduce((acc, v) => acc + v, 0);
}

export function mean(values) {
  return values.length ? sum(values) / values.length : 0;
}

/** Stable 32-bit mix used for repeatable synthetic telemetry noise. */
export function hash32(a, b, c) {
  let h = (a | 0) ^ Math.imul(b | 0, 374761393) ^ Math.imul(c | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return h >>> 0;
}

export function hash01(a, b, c) {
  return hash32(a, b, c) / 4294967296;
}

/** Signed deterministic noise in [-1, 1]. */
export function noise(seed, tick, channelIndex) {
  return hash01(seed, tick, channelIndex * 7919 + 17) * 2 - 1;
}

export function noiseAt(seed, tick, channelIndex, salt = 0) {
  return hash01(seed + salt * 131, tick, channelIndex * 7919 + 17) * 2 - 1;
}

export function formatNumber(value, precision = 1) {
  if (!Number.isFinite(value)) return '—';
  return Number(value).toFixed(precision);
}

export function formatSimTime(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return `${d > 0 ? `${d}d ` : ''}${pad(h)}:${pad(m)}:${pad(sec)}`;
}
