import React, { useCallback, useMemo, useState } from 'react';
import Icon from './Icon.jsx';
import { publicUrl } from '../data/publicUrl.js';
import SceneCanvas, { webglAvailable } from '../scenes/SceneCanvas.jsx';
import AttitudeHud from './AttitudeHud.jsx';
import { ModeBadge, modeSlug } from './ui.jsx';

export default function SceneStage({
  mission,
  snapshot,
  components,
  selectedId,
  onSelect,
  quality,
  autoRotate,
  onAutoRotateChange,
  onReset,
}) {
  const [sceneReady, setSceneReady] = useState(false);
  const [focus, setFocus] = useState(false);
  const [resetNonce, setResetNonce] = useState(0);
  const [showMarkers, setShowMarkers] = useState(true);
  const webgl = useMemo(() => webglAvailable(), []);

  const hotspots = useMemo(
    () =>
      components.map((c) => ({
        id: c.id,
        label: c.name,
        shortName: c.shortName,
        subsystem: c.subsystem,
        position: [(c.hotspot?.[0] ?? 0) * 1.1, (c.hotspot?.[1] ?? 0) * 1.1, (c.hotspot?.[2] ?? 0) * 1.1],
        status: snapshot.componentHealth[c.id]?.status || 'normal',
      })),
    [components, snapshot.componentHealth],
  );

  const handleReady = useCallback(() => setSceneReady(true), []);
  const isEarth = mission.id === 'earth-orbit';
  const orbit = snapshot.health?.orbit || {};
  const deviated = !isEarth && (orbit.deviationKm ?? 0) > 0.05;
  const slug = modeSlug(snapshot.mode);
  const activeFaultCount = snapshot.faults.filter((f) => f.activeNow).length;

  return (
    <section className={`scene-stage scene-stage--${slug}`} aria-label="3D spacecraft view">
      <SceneCanvas
        mission={mission}
        snapshot={snapshot}
        hotspots={hotspots}
        selectedId={selectedId}
        onSelect={onSelect}
        quality={quality}
        autoRotate={autoRotate}
        focus={focus}
        resetNonce={resetNonce}
        showMarkers={showMarkers}
        onReady={handleReady}
        onError={handleReady}
      />

      {webgl && !sceneReady && (
        <div className="scene-loading">
          <img src={publicUrl(mission.previewImage)} alt="" />
          <div className="scene-loading__bar">
            <span className="spinner" />
            Loading {mission.spacecraft} 3D model &amp; local Draco decoder…
          </div>
        </div>
      )}

      <div className="scene-top scene-top--left">
        <div className="scene-chip scene-chip--mission">
          <span className="eyebrow">{mission.eyebrow}</span>
          <strong>{mission.spacecraft}</strong>
        </div>
        <div className="scene-chips">
          {isEarth ? (
            <>
              <span className="legend-chip"><i className="line-swatch line-swatch--cyan" /> Planned orbit (540 km)</span>
              <span className="legend-chip"><i className="dot-swatch dot-swatch--cyan" /> Attitude simulated separately</span>
            </>
          ) : (
            <>
              <span className="legend-chip"><i className="line-swatch line-swatch--cyan" /> Planned cruise path</span>
              <span className="legend-chip legend-chip--note">Illustrative deep-space path · simplified dynamics · not ephemeris</span>
            </>
          )}
          {deviated && (
            <span className="legend-chip legend-chip--alert">
              <i className="line-swatch line-swatch--red" /> Actual path off plan: +{Number(orbit.deviationKm).toFixed(2)} km
            </span>
          )}
        </div>
      </div>

      <div className="scene-top scene-top--right">
        <div className="scene-tools" role="toolbar" aria-label="Scene controls">
          <button
            type="button"
            className={`scene-tool ${focus ? 'is-active' : ''}`}
            onClick={() => setFocus((v) => !v)}
            title={focus ? 'Return to overview camera' : 'Track the spacecraft'}
          >
            <Icon name="target" size={15} />
            <span>{focus ? 'Tracking' : 'Track craft'}</span>
          </button>
          <button
            type="button"
            className="scene-tool"
            onClick={() => setResetNonce((n) => n + 1)}
            title="Reset camera view"
          >
            <Icon name="reset" size={15} />
            <span>Reset view</span>
          </button>
          <button
            type="button"
            className={`scene-tool ${autoRotate ? 'is-active' : ''}`}
            onClick={() => onAutoRotateChange(!autoRotate)}
            title="Toggle slow camera auto-orbit"
          >
            <Icon name="orbit" size={15} />
            <span>Auto-orbit</span>
          </button>
          <button
            type="button"
            className={`scene-tool ${showMarkers ? 'is-active' : ''}`}
            onClick={() => setShowMarkers((v) => !v)}
            title="Toggle clickable component hotspots"
          >
            <Icon name="layers" size={15} />
            <span>Hotspots</span>
          </button>
        </div>
      </div>

      <div className="scene-bottom scene-bottom--left">
        <div className="scene-legend">
          <div className="scene-legend__row">
            <span><i className="dot-swatch dot-swatch--normal" /> nominal</span>
            <span><i className="dot-swatch dot-swatch--degraded" /> degraded</span>
            <span><i className="dot-swatch dot-swatch--faulted" /> faulted</span>
            <span><i className="dot-swatch dot-swatch--protected" /> protected</span>
          </div>
          <div className="scene-legend__note">
            <Icon name="mouse" size={12} /> Drag to orbit · scroll to zoom · click a hotspot or list row
          </div>
          {activeFaultCount > 0 && (
            <div className="scene-legend__faults">
              <span className="dot dot--red" /> {activeFaultCount} active fault record{activeFaultCount === 1 ? '' : 's'} in the simulation
            </div>
          )}
        </div>
      </div>

      <div className="scene-bottom scene-bottom--right">
        <AttitudeHud mission={mission} snapshot={snapshot} />
      </div>

      {snapshot.mode === 'SAFE MODE' && (
        <div className="scene-mode-flag scene-mode-flag--safe">
          <Icon name="shield" size={14} /> SAFE MODE · {snapshot.modeReason}
        </div>
      )}

      {snapshot.missionLoss && (
        <div className="scene-loss" role="alert">
          <div className="scene-loss__card">
            <span className="scene-loss__icon"><Icon name="alert" size={26} /></span>
            <p className="eyebrow">HARD MISSION LIMIT CROSSED</p>
            <h2>MISSION LOSS</h2>
            <p>{snapshot.lossReason || snapshot.modeReason}</p>
            <p className="scene-loss__note">
              The simulation has stopped advancing. Fault records and the propagation trace are preserved for review.
            </p>
            <button type="button" className="btn btn-primary" onClick={onReset}>
              <Icon name="reset" size={15} /> Reset simulation
            </button>
          </div>
        </div>
      )}

      {!snapshot.missionLoss && snapshot.mode !== 'NOMINAL' && (
        <div className="scene-mode-ribbon">
          <ModeBadge mode={snapshot.mode} size="sm" />
        </div>
      )}
    </section>
  );
}
