import React, { useCallback, useMemo, useState } from 'react';
import Icon from './Icon.jsx';
import { publicUrl } from '../data/publicUrl.js';
import SceneCanvas, { webglAvailable } from '../scenes/SceneCanvas.jsx';
import AttitudeHud from './AttitudeHud.jsx';
import { modeSlug } from './ui.jsx';

export default function SceneStage({
  mission,
  snapshot,
  components,
  selectedId,
  onSelect,
  quality,
  onReset,
  onOpenSystems,
  systemsOpen,
}) {
  const [sceneReady, setSceneReady] = useState(false);
  const [cameraMode, setCameraMode] = useState('earth'); // 'earth' | 'follow' | 'free'
  const [resetNonce, setResetNonce] = useState(0);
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
  const deviated = (orbit.deviationKm ?? 0) > 0.05;
  const slug = modeSlug(snapshot.mode);
  const activeFaultCount = snapshot.faults.filter((f) => f.activeNow).length;

  const handleResetView = () => {
    setCameraMode('earth');
    setResetNonce((n) => n + 1);
  };

  return (
    <section className={`scene-stage scene-stage--${slug}`} aria-label="3D spacecraft simulation">
      <SceneCanvas
        mission={mission}
        snapshot={snapshot}
        hotspots={hotspots}
        selectedId={selectedId}
        onSelect={onSelect}
        quality={quality}
        autoRotate={cameraMode === 'earth'}
        cameraMode={cameraMode}
        resetNonce={resetNonce}
        showMarkers
        onReady={handleReady}
        onError={handleReady}
      />

      {webgl && !sceneReady && (
        <div className="scene-loading">
          <img src={publicUrl(mission.previewImage)} alt="" />
          <div className="scene-loading__bar">
            <span className="spinner" />
            Loading {mission.spacecraft} 3D model…
          </div>
        </div>
      )}

      {/* Top-left: Systems drawer button + minimal orbit indicator */}
      <div className="scene-top scene-top--left">
        <button
          type="button"
          className={`systems-toggle ${systemsOpen ? 'is-active' : ''}`}
          onClick={onOpenSystems}
          aria-expanded={systemsOpen}
          title="Open subsystems and components drawer"
        >
          <Icon name="layers" size={15} />
          <span>Systems</span>
          {activeFaultCount > 0 && <em className="systems-toggle__badge">{activeFaultCount}</em>}
        </button>

        {deviated && (
          <span className="legend-chip legend-chip--alert">
            <i className="line-swatch line-swatch--red" /> Path deviation +{Number(orbit.deviationKm).toFixed(2)} km
          </span>
        )}
      </div>

      {/* Top-right: 4 understandable camera controls */}
      <div className="scene-top scene-top--right">
        <div className="scene-tools" role="toolbar" aria-label="Camera controls">
          <button
            type="button"
            className={`scene-tool ${cameraMode === 'follow' ? 'is-active' : ''}`}
            onClick={() => setCameraMode('follow')}
            title="Follow the moving satellite"
          >
            <Icon name="target" size={14} />
            <span>Follow Satellite</span>
          </button>
          <button
            type="button"
            className={`scene-tool ${cameraMode === 'earth' ? 'is-active' : ''}`}
            onClick={() => setCameraMode('earth')}
            title={isEarth ? 'Overview of Earth and orbit' : 'Overview of Voyager and cruise path'}
          >
            <Icon name={isEarth ? 'globe' : 'orbit'} size={14} />
            <span>{isEarth ? 'Earth View' : 'Probe View'}</span>
          </button>
          <button
            type="button"
            className={`scene-tool ${cameraMode === 'free' ? 'is-active' : ''}`}
            onClick={() => setCameraMode('free')}
            title="Free drag, zoom and right-click pan camera"
          >
            <Icon name="mouse" size={14} />
            <span>Free Camera</span>
          </button>
          <button
            type="button"
            className="scene-tool"
            onClick={handleResetView}
            title="Reset camera to default framing"
          >
            <Icon name="reset" size={14} />
            <span>Reset View</span>
          </button>
        </div>
      </div>

      {/* Bottom-left: concise cinematic scale & orbit legend */}
      <div className="scene-bottom scene-bottom--left">
        <div className="scene-legend">
          <div className="scene-legend__row">
            <span><i className="line-swatch line-swatch--cyan" /> {isEarth ? 'Planned orbit' : 'Illustrative cruise path'}</span>
            <span><i className="dot-swatch dot-swatch--normal" /> Nominal</span>
            <span><i className="dot-swatch dot-swatch--degraded" /> Degraded</span>
            <span><i className="dot-swatch dot-swatch--faulted" /> Faulted</span>
            <span><i className="dot-swatch dot-swatch--protected" /> Protected</span>
          </div>
          <div className="scene-legend__note">
            Drag to rotate · scroll to zoom · right-drag to pan · visual scale not physically to scale
          </div>
        </div>
      </div>

      {/* Bottom-right: attitude readout */}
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
              <Icon name="reset" size={15} /> Reset Mission
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
