import React, { Component, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { publicUrl } from '../data/publicUrl.js';
import { QUALITY_PRESETS } from './paths.js';

// Each mission world is its own chunk: Earth textures/models are never fetched
// when flying the Voyager mission, and vice versa.
const EarthWorld = lazy(() => import('./EarthWorld.jsx'));
const DeepSpaceWorld = lazy(() => import('./DeepSpaceWorld.jsx'));

const EARTH_CAMERA = { fov: 42, position: [0, 4.4, 16.5], near: 0.3, far: 260 };
const DEEP_CAMERA = { fov: 40, position: [0.4, 1.5, 7.6], near: 0.2, far: 300 };
const CANVAS_STYLE = { background: '#02040d' };
const RESIZE_OPTS = { scroll: false, debounce: { scroll: 50, resize: 100 } };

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
  const [contextLost, setContextLost] = useState(false);
  const cleanupRef = useRef(null);

  const glConfig = useMemo(
    () => ({
      antialias: quality === 'HIGH',
      alpha: false,
      powerPreference: 'low-power',
      stencil: false,
      depth: true,
      preserveDrawingBuffer: false,
      failIfMajorPerformanceCaveat: false,
    }),
    [quality],
  );

  const handleCreated = useCallback(({ gl }) => {
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.05;
    gl.outputColorSpace = THREE.SRGBColorSpace;

    if (cleanupRef.current) cleanupRef.current();
    const canvas = gl.domElement;
    const onLost = (e) => {
      e.preventDefault();
      console.warn('[SENTINEL] WebGL context lost — awaiting browser restore.');
      setContextLost(true);
    };
    const onRestored = () => {
      console.info('[SENTINEL] WebGL context restored.');
      setContextLost(false);
    };
    canvas.addEventListener('webglcontextlost', onLost, false);
    canvas.addEventListener('webglcontextrestored', onRestored, false);
    cleanupRef.current = () => {
      canvas.removeEventListener('webglcontextlost', onLost, false);
      canvas.removeEventListener('webglcontextrestored', onRestored, false);
    };
  }, []);

  useEffect(() => () => cleanupRef.current?.(), []);
  useEffect(() => {
    setContextLost(false);
  }, [mission.id]);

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
        camera={isEarth ? EARTH_CAMERA : DEEP_CAMERA}
        gl={glConfig}
        style={CANVAS_STYLE}
        resize={RESIZE_OPTS}
        onCreated={handleCreated}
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
      {contextLost && (
        <div className="scene-fallback" role="status">
          <div className="scene-fallback__panel">
            <strong>Graphics context interrupted</strong>
            <span>Restoring WebGL renderer automatically…</span>
          </div>
        </div>
      )}
    </SceneErrorBoundary>
  );
}
