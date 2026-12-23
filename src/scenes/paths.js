import * as THREE from 'three';

/** Quality presets tuned for rock-solid Intel Iris Xe stability (zero context loss). */
export const QUALITY_PRESETS = {
  LOW: { dpr: [0.85, 1], stars: 600, earthSegments: 32, shadows: false, beam: false },
  MEDIUM: { dpr: [1, 1], stars: 1000, earthSegments: 40, shadows: false, beam: true },
  HIGH: { dpr: [1, 1.25], stars: 1600, earthSegments: 48, shadows: false, beam: true },
};

export function orbitPhaseAt(orbit, simSec) {
  if (!orbit || !orbit.periodSimSec) return 0;
  return (orbit.phase0 || 0) + (simSec / orbit.periodSimSec) * Math.PI * 2;
}

/**
 * Position of Hubble on its circular illustrative orbit. The orbital plane is
 * tilted about the X axis by the mission inclination. Pure visual geometry.
 */
export function hubbleOrbitPoint(orbit, simSec, out = new THREE.Vector3()) {
  const a = orbitPhaseAt(orbit, simSec);
  const radius = orbit?.sceneRadius ?? 8.55;
  const incl = orbit?.sceneInclinationRad ?? 0.46;
  const x = Math.cos(a) * radius;
  const zPlane = Math.sin(a) * radius;
  out.set(x, -zPlane * Math.sin(incl), zPlane * Math.cos(incl));
  return out;
}

/** Sample points of Hubble's planned orbit ring in world space. */
export function hubbleOrbitSamples(orbit, segments = 180) {
  const pts = [];
  const v = new THREE.Vector3();
  for (let i = 0; i <= segments; i += 1) {
    const a = (i / segments) * Math.PI * 2;
    const radius = orbit?.sceneRadius ?? 8.55;
    const incl = orbit?.sceneInclinationRad ?? 0.46;
    const x = Math.cos(a) * radius;
    const zPlane = Math.sin(a) * radius;
    v.set(x, -zPlane * Math.sin(incl), zPlane * Math.cos(incl));
    pts.push([v.x, v.y, v.z]);
  }
  return pts;
}

/** Illustrative deep-space cruise curve in probe-local scene space. */
export function voyagerPlannedPath() {
  return [
    [-19, -4.6, -9],
    [-11, -2.6, -3.5],
    [-4.5, -0.8, 0.6],
    [0, 0, 2.2],
    [4.5, 0.8, 1.2],
    [9.5, 2.1, -3.6],
    [15, 3.7, -12],
    [21, 5.4, -24],
    [27, 7.4, -40],
  ];
}

/**
 * Red observed trajectory. Returns null unless a real simulated trajectory
 * deviation exists (engine.health.orbit.deviationKm above threshold). The
 * offset grows along the path so the split from the cyan planned path is
 * readable; it is illustrative, not ephemeris.
 */
export function voyagerActualPath(deviationKm) {
  if (!(deviationKm > 0.05)) return null;
  const planned = voyagerPlannedPath();
  const dev = Math.min(1.4, deviationKm / 26);
  const n = planned.length - 1;
  return planned.map((p, i) => {
    const u = i / n;
    const grow = Math.pow(Math.max(0, (u - 0.32) / 0.68), 1.8);
    return [p[0] + grow * dev * 5.2, p[1] + grow * dev * 7.4, p[2]];
  });
}

/** Soft radial glow sprite texture generated at runtime (no external files). */
export function makeGlowTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.35, inner.replace(/[\d.]+\)$/, '0.45)'));
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
