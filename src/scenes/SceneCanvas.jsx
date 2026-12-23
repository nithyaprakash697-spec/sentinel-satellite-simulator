import React, { Component, Suspense, lazy } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { publicUrl } from '../data/publicUrl.js';
import { QUALITY_PRESETS } from './paths.js';

// Each mission world is its own chunk: Earth textures/models are never fetched
// when flying the Voyager mission, and vice versa.
const EarthWorld = lazy(() => import('./EarthWorld.jsx'));
const DeepSpaceWorld = lazy(() => import('./DeepSpaceWorld.jsx'));

export function webglAvailable() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')));
  } catch {
    return false;
  }
}

class SceneErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    this.props.onError?.(error);
  }

  render() {
    if (this.state.error) {
      return this.props.fallback(this.state.error);
    }
    return this.props.children;
  }
}

export function SceneFallback({ mission, reason }) {
  return (
    <div className="scene-fallback">
      <img src={publicUrl(mission.fallbackImage)} alt={`${mission.spacecraft} preview`} />
      <div className="scene-fallback__panel">
        <strong>3D view unavailable</strong>
        <span>
          {reason || 'WebGL could not be initialised in this browser.'} Telemetry, fault injection and the autonomous
          pipeline continue to run on the 2D fallback view.
        </span>
      </div>
    </div>
  );
}

export default function SceneCanvas({
  mission,
  snapshot,
  hotspots,
  selectedId,
  onSelect,
  quality = 'MEDIUM',
  autoRotate = true,
  cameraMode = 'earth',
  resetNonce = 0,
  showMarkers = true,
  onReady,
  onError,
}) {
  const isEarth = mission.id === 'earth-orbit';
  const preset = QUALITY_PRESETS[quality] || QUALITY_PRESETS.MEDIUM;

  if (typeof window !== 'undefined' && !webglAvailable()) {
    return <SceneFallback mission={mission} />;
  }

  return (
    <SceneErrorBoundary
      mission={mission}
      onError={onError}
      fallback={(error) => <SceneFallback mission={mission} reason={String(error?.message || error)} />}
    >
      <Canvas
        className="scene-canvas"
        dpr={preset.dpr}
        camera={
          isEarth
            ? { fov: 42, position: [0, 4.4, 16.0], near: 0.1, far: 420 }
            : { fov: 40, position: [0.4, 1.5, 7.6], near: 0.05, far: 520 }
        }
        gl={{
          antialias: quality !== 'LOW',
          alpha: false,
          powerPreference: 'high-performance',
          stencil: false,
        }}
        performance={{ min: 0.5 }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.05;
        }}
      >
        <Suspense fallback={null}>
          {isEarth ? (
            <EarthWorld
              mission={mission}
              snapshot={snapshot}
              hotspots={hotspots}
              selectedId={selectedId}
              onSelect={onSelect}
              quality={quality}
              autoRotate={autoRotate}
              cameraMode={cameraMode}
              resetNonce={resetNonce}
              showMarkers={showMarkers}
              onReady={onReady}
            />
          ) : (
            <DeepSpaceWorld
              mission={mission}
              snapshot={snapshot}
              hotspots={hotspots}
              selectedId={selectedId}
              onSelect={onSelect}
              quality={quality}
              autoRotate={autoRotate}
              cameraMode={cameraMode}
              resetNonce={resetNonce}
              showMarkers={showMarkers}
              onReady={onReady}
            />
          )}
        </Suspense>
      </Canvas>
    </SceneErrorBoundary>
  );
}
