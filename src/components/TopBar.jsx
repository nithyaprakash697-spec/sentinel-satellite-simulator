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
        <div className="topbar__brand">
          <span className="brand__mark brand__mark--sm">
            <Icon name="satellite" size={16} />
          </span>
          <strong>SENTINEL</strong>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm topbar__back"
          onClick={onExit}
          title="Back to Missions"
        >
          <Icon name="arrowLeft" size={14} />
          <span>Missions</span>
        </button>
        <div className="topbar__mission">
          <Icon name={isEarth ? 'globe' : 'orbit'} size={15} />
          <strong>{mission.name}</strong>
          <span className="topbar__craft">{mission.spacecraft}</span>
        </div>
      </div>

      <div className="topbar__status">
        <ModeBadge mode={snapshot.mode} size="md" reason={snapshot.modeReason} />
        <div className="clock" title="Simulated mission clock (accelerated for real-time visibility).">
          <span className="clock__value">T+ {snapshot.simTime}</span>
        </div>
      </div>

      <div className="topbar__controls">
        <button
          type="button"
          className={`btn btn-sm ${paused ? 'btn-primary' : 'btn-ghost'}`}
          onClick={onTogglePause}
          title={paused ? 'Resume simulation (Space)' : 'Pause simulation (Space)'}
        >
          <Icon name={paused ? 'play' : 'pause'} size={14} />
          <span>{paused ? 'Resume' : 'Pause'}</span>
        </button>
        <div className="segmented" role="group" aria-label="Simulation speed">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              className={`segmented__btn ${speed === s ? 'is-active' : ''}`}
              onClick={() => onSpeedChange(s)}
              title={`${s}× simulation speed`}
            >
              {s}×
            </button>
          ))}
        </div>
        <label className="quality-select" title="Render quality">
          <select value={quality} onChange={(e) => onQualityChange(e.target.value)} aria-label="Render quality">
            {QUALITIES.map((q) => (
              <option key={q} value={q}>
                {q}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onReset} title="Reset mission to nominal baseline">
          <Icon name="reset" size={14} />
          <span>Reset</span>
        </button>
      </div>
    </header>
  );
}
