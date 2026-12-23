import React from 'react';
import Icon from './Icon.jsx';
import { ModeBadge } from './ui.jsx';

const SPEEDS = [1, 2, 4, 8];
const QUALITIES = ['LOW', 'MEDIUM', 'HIGH'];

export default function TopBar({
  mission,
  snapshot,
  paused,
  onTogglePause,
  speed,
  onSpeedChange,
  onReset,
  quality,
  onQualityChange,
  onExit,
}) {
  const isEarth = mission.id === 'earth-orbit';
  return (
    <header className="topbar">
      <div className="topbar__left">
        <button type="button" className="btn btn-ghost btn-sm topbar__back" onClick={onExit} title="Back to mission selection">
          <Icon name="arrowLeft" size={15} />
          Missions
        </button>
        <div className="topbar__brand">
          <span className="brand__mark brand__mark--sm">
            <Icon name="satellite" size={16} />
          </span>
          <strong>SENTINEL</strong>
        </div>
        <div className="topbar__mission">
          <span className="eyebrow">{mission.scenario}</span>
          <div className="topbar__mission-title">
            <Icon name={isEarth ? 'globe' : 'orbit'} size={15} />
            <strong>{mission.name}</strong>
            <span className="topbar__craft">· {mission.spacecraft}</span>
          </div>
        </div>
      </div>

      <div className="topbar__status">
        <ModeBadge mode={snapshot.mode} size="lg" reason={snapshot.modeReason} />
        <div className="clock" title="Simulated mission clock. Time is accelerated for real-time legibility.">
          <span className="clock__label">SIM TIME</span>
          <span className="clock__value">T+ {snapshot.simTime}</span>
          <span className="clock__tick">tick {snapshot.tick}</span>
        </div>
        {paused && (
          <span className="paused-pill">
            <Icon name="pause" size={12} /> PAUSED
          </span>
        )}
      </div>

      <div className="topbar__controls">
        <button
          type="button"
          className={`btn btn-sm ${paused ? 'btn-primary' : 'btn-ghost'}`}
          onClick={onTogglePause}
          title={paused ? 'Resume simulation (Space)' : 'Pause simulation (Space)'}
        >
          <Icon name={paused ? 'play' : 'pause'} size={14} />
          {paused ? 'Run' : 'Pause'}
        </button>
        <div className="segmented" role="group" aria-label="Simulation speed">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              className={`segmented__btn ${speed === s ? 'is-active' : ''}`}
              onClick={() => onSpeedChange(s)}
              title={`${s}× speed — 60 simulated seconds per tick`}
            >
              {s}×
            </button>
          ))}
        </div>
        <label className="quality-select" title="Render quality. Lower presets reduce GPU load on integrated graphics.">
          <span>GFX</span>
          <select value={quality} onChange={(e) => onQualityChange(e.target.value)} aria-label="Render quality">
            {QUALITIES.map((q) => (
              <option key={q} value={q}>
                {q}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onReset} title="Reset the simulation to nominal baseline">
          <Icon name="reset" size={14} />
          Reset
        </button>
      </div>
    </header>
  );
}
