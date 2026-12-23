import React from 'react';
import { clamp } from '../engine/math.js';
import { fmt } from './ui.jsx';

/**
 * Separate attitude and trajectory readouts. The reticle visualises pointing /
 * attitude error only; trajectory is shown as its own numeric block so the two
 * concepts are never conflated (an ADCS fault moves the reticle, not the orbit).
 */
export default function AttitudeHud({ mission, snapshot }) {
  const isEarth = mission.id === 'earth-orbit';
  const adcs = snapshot.health?.adcs || {};
  const orbit = snapshot.health?.orbit || {};
  const pointingDeg = isEarth ? (adcs.pointingErrorMas ?? 0) / 3600 : adcs.pointingErrorDeg ?? 0.04;
  const pointingLabel = isEarth ? `${fmt(adcs.pointingErrorMas, 0)} mas` : `${fmt(adcs.pointingErrorDeg, 2)}°`;
  const roll = clamp(pointingDeg * (isEarth ? 520 : 4.2), -34, 34);
  const deviation = orbit.deviationKm ?? 0;
  const offPlan = deviation > 0.05;
  const safe = snapshot.mode === 'SAFE MODE' || snapshot.mode === 'MISSION LOSS';

  return (
    <div className={`attitude-hud ${offPlan ? 'is-off-plan' : ''} ${safe ? 'is-safe' : ''}`}>
      <div className="attitude-hud__row">
        <span className="mini-label">ATTITUDE</span>
        <span className={`chip ${safe ? 'chip--red' : pointingDeg > 0.03 ? 'chip--amber' : 'chip--green'}`}>
          {safe ? 'SAFE / STOWED' : pointingDeg > 0.03 ? 'OFF TARGET' : 'ON TARGET'}
        </span>
      </div>
      <div className="attitude-hud__body">
        <svg viewBox="0 0 132 96" className="attitude-hud__svg" role="img" aria-label="Attitude indicator">
          <defs>
            <clipPath id="hudClip">
              <circle cx="66" cy="48" r="36" />
            </clipPath>
          </defs>
          <circle cx="66" cy="48" r="40" className="hud-ring" />
          <circle cx="66" cy="48" r="36" className="hud-face" />
          <g clipPath="url(#hudClip)" transform={`rotate(${roll.toFixed(1)} 66 48)`}>
            <rect x="20" y="12" width="92" height="36" className="hud-sky" />
            <rect x="20" y="48" width="92" height="40" className="hud-ground" />
            <line x1="22" y1="48" x2="110" y2="48" className="hud-horizon" />
            {[-24, -12, 12, 24].map((dy) => (
              <line key={dy} x1={dy % 24 === 0 ? 54 : 60} y1={48 + dy} x2={dy % 24 === 0 ? 78 : 72} y2={48 + dy} className="hud-tick" />
            ))}
          </g>
          <path d="M50 48h10l4 5 4-5h10" className="hud-reticle" />
          <circle cx="66" cy="48" r="1.8" className="hud-dot" />
          <path d="M66 4v6M66 86v6M22 48h6M104 48h6" className="hud-marks" />
        </svg>
        <div className="attitude-hud__nums">
          <div>
            <span>Pointing error</span>
            <strong>{pointingLabel}</strong>
          </div>
          <div>
            <span>Control state</span>
            <strong>{safe ? 'Safe hold' : snapshot.mode === 'DEGRADED' ? 'Degraded' : 'Fine lock'}</strong>
          </div>
          <div>
            <span>{isEarth ? 'Reaction wheels' : 'Attitude jets'}</span>
            <strong>{isEarth ? `${fmt(adcs.rwa1Rpm, 0)} rpm` : `${fmt(adcs.thrusterPulseRate, 1)} pps`}</strong>
          </div>
        </div>
      </div>

      <div className="attitude-hud__traj">
        <div className="attitude-hud__row">
          <span className="mini-label">TRAJECTORY</span>
          {isEarth ? (
            <span className="chip chip--cyan">ORBIT UNAFFECTED BY ADCS</span>
          ) : (
            <span className={`chip ${offPlan ? 'chip--red' : 'chip--cyan'}`}>{offPlan ? 'OFF PLAN' : 'ON PLAN'}</span>
          )}
        </div>
        <div className="attitude-hud__trajline">
          {isEarth ? (
            <>
              <span>540 km LEO</span>
              <span>incl. 28.5°</span>
              <span>no propulsion</span>
            </>
          ) : (
            <>
              <span>
                deviation <b>{fmt(deviation, 2)} km</b>
              </span>
              <span>illustrative path</span>
              <span>replans {orbit.replans ?? 0}</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
