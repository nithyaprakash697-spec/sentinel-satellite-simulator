import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF, Stars, Line, OrbitControls } from '@react-three/drei';
import { publicUrl } from '../data/publicUrl.js';
import {
  QUALITY_PRESETS,
  voyagerPlannedPath,
  voyagerActualPath,
  makeGlowTexture,
} from './paths.js';
import SpacecraftModel from './SpacecraftModel.jsx';

const SUN_POS = [48, 22, -95];
const EARTH_POS = [-36, -16, -78];
const OVERVIEW_CAM = [0.4, 1.5, 7.6];
const FOCUS_CAM = [0.3, 0.9, 5.0];
const LOOK_AT = [0, 0.05, 0.1];

function useSunModel(targetRadius = 5.6) {
  const sun = useGLTF(publicUrl('assets/models/sun/sun.glb'), false, false);
  return useMemo(() => {
    const clone = sun.scene.clone(true);
    clone.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(clone);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const s = (targetRadius * 2) / maxDim;
    const wrapper = new THREE.Group();
    const inner = new THREE.Group();
    inner.scale.setScalar(s);
    clone.position.copy(center).multiplyScalar(-s);
    clone.traverse((obj) => {
      if (!obj.isMesh) return;
      const oldMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      const map = oldMat?.emissiveMap || oldMat?.map || null;
      if (map) {
        map.colorSpace = THREE.SRGBColorSpace;
        map.needsUpdate = true;
      }
      obj.material = new THREE.MeshBasicMaterial({ map, color: '#fff0c4', toneMapped: false });
    });
    inner.add(clone);
    wrapper.add(inner);
    return wrapper;
  }, [sun, targetRadius]);
}

export default function DeepSpaceWorld({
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
}) {
  const focus = cameraMode === 'follow';
  const preset = QUALITY_PRESETS[quality] || QUALITY_PRESETS.MEDIUM;
  const sunModel = useSunModel(5.6);
  const sunGlow = useMemo(() => makeGlowTexture('rgba(255,238,196,0.95)', 'rgba(255,150,70,0)'), []);
  const earthGlow = useMemo(() => makeGlowTexture('rgba(120,190,255,0.95)', 'rgba(40,90,255,0)'), []);
  const nebulaA = useMemo(() => makeGlowTexture('rgba(128,104,255,0.5)', 'rgba(20,10,60,0)'), []);
  const nebulaB = useMemo(() => makeGlowTexture('rgba(64,150,255,0.42)', 'rgba(6,20,60,0)'), []);
  useEffect(
    () => () => {
      sunGlow.dispose();
      earthGlow.dispose();
      nebulaA.dispose();
      nebulaB.dispose();
    },
    [sunGlow, earthGlow, nebulaA, nebulaB],
  );

  const planned = useMemo(() => voyagerPlannedPath(), []);
  const pathDots = useMemo(
    () => planned.filter((_, i) => i > 0 && i < planned.length - 1).map((p) => p),
    [planned],
  );
  const deviationKm = snapshot.health?.orbit?.deviationKm ?? 0;
  const actual = useMemo(() => voyagerActualPath(deviationKm), [deviationKm]);
  const thrusting = deviationKm > 0.05;

  const probeRef = useRef(null);
  const plumeRef = useRef(null);
  const pointingRef = useRef(snapshot.health?.adcs?.pointingErrorDeg ?? 0.04);
  const thrustingRef = useRef(thrusting);
  const deviationRef = useRef(deviationKm);
  pointingRef.current = snapshot.health?.adcs?.pointingErrorDeg ?? 0.04;
  thrustingRef.current = thrusting;
  deviationRef.current = deviationKm;
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls);
  const anim = useRef({
    active: false,
    t: 0,
    camFrom: new THREE.Vector3(),
    camTo: new THREE.Vector3(),
    tgtFrom: new THREE.Vector3(),
    tgtTo: new THREE.Vector3(),
  });

  useEffect(() => {
    onReady?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cancel any camera transition the moment the user drags or zooms.
  useEffect(() => {
    if (!controls) return undefined;
    const cancel = () => {
      anim.current.active = false;
    };
    controls.addEventListener('start', cancel);
    return () => controls.removeEventListener('start', cancel);
  }, [controls]);

  useEffect(() => {
    if (!controls) return;
    if (cameraMode === 'free' && resetNonce === 0) {
      anim.current.active = false;
      return;
    }
    const a = anim.current;
    a.camFrom.copy(camera.position);
    a.tgtFrom.copy(controls.target);
    const cam = focus ? FOCUS_CAM : OVERVIEW_CAM;
    a.camTo.set(cam[0], cam[1], cam[2]);
    a.tgtTo.set(LOOK_AT[0], LOOK_AT[1], LOOK_AT[2]);
    a.t = 0;
    a.active = true;
  }, [focus, cameraMode, resetNonce, controls, camera]);

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const el = state.clock.elapsedTime;
    const pointing = pointingRef.current;
    const wobble = Math.max(0.035, Math.min(0.34, pointing / 14));
    if (probeRef.current) {
      probeRef.current.position.y = Math.sin(el * 0.55) * 0.07;
      probeRef.current.rotation.x = Math.sin(el * 7.1 + 0.4) * wobble * 0.4;
      probeRef.current.rotation.z = Math.sin(el * 0.33) * 0.06 + Math.sin(el * 9.3) * wobble * 0.5;
    }
    if (plumeRef.current) {
      plumeRef.current.visible = thrustingRef.current;
      if (thrustingRef.current) {
        const flick = 0.65 + 0.35 * Math.sin(el * 42) * Math.sin(el * 17);
        plumeRef.current.scale.setScalar(
          Math.min(1.4, 0.65 + Math.min(0.9, deviationRef.current / 30)) * (0.8 + flick * 0.4),
        );
      }
    }

    const a = anim.current;
    if (controls) {
      if (a.active) {
        a.t = Math.min(1, a.t + dt / 0.95);
        const e = a.t < 0.5 ? 4 * a.t ** 3 : 1 - (-2 * a.t + 2) ** 3 / 2;
        camera.position.lerpVectors(a.camFrom, a.camTo, e);
        controls.target.lerpVectors(a.tgtFrom, a.tgtTo, e);
        if (a.t >= 1) a.active = false;
      }
      if (!Number.isFinite(camera.position.x) || !Number.isFinite(camera.position.y) || !Number.isFinite(camera.position.z)) {
        camera.position.set(OVERVIEW_CAM[0], OVERVIEW_CAM[1], OVERVIEW_CAM[2]);
        controls.target.set(LOOK_AT[0], LOOK_AT[1], LOOK_AT[2]);
      }
      controls.update();
    }
  });

  const linkMarginDb = snapshot.health?.comm?.linkMarginDb ?? 6.5;
  const beamOpacity = Math.max(0.08, Math.min(0.7, 0.14 + linkMarginDb / 26));
  const beamColor = linkMarginDb < 1.5 ? '#ff6774' : '#8fb6ff';
  const earthDir = useMemo(() => new THREE.Vector3(...EARTH_POS).normalize(), []);
  const beamEnd = useMemo(() => {
    const v = earthDir.clone().multiplyScalar(30);
    return [v.x, v.y, v.z];
  }, [earthDir]);

  return (
    <>
      <color attach="background" args={['#02030a']} />
      <ambientLight intensity={0.34} color="#7284ff" />
      <directionalLight position={[14, 7, -24]} intensity={2.5} color="#fff0d8" />
      <directionalLight position={[4, 3, 8]} intensity={0.6} color="#8ea8ff" />

      <Stars radius={150} depth={80} count={Math.round(preset.stars * 1.3)} factor={6} saturation={0.2} fade speed={0.3} />

      {/* Distant nebula-like depth washes (restrained scale to avoid Iris Xe overdraw) */}
      <sprite position={[34, 12, -78]} scale={[38, 38, 1]}>
        <spriteMaterial map={nebulaA} transparent opacity={0.42} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </sprite>
      <sprite position={[-46, -14, -60]} scale={[30, 30, 1]}>
        <spriteMaterial map={nebulaB} transparent opacity={0.35} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
      </sprite>

      {/* Distant Sun (actual NASA cubemap-cross GLB mesh) */}
      <group position={SUN_POS}>
        <primitive object={sunModel} />
        <sprite scale={[26, 26, 1]}>
          <spriteMaterial map={sunGlow} color="#ffd08a" transparent opacity={0.8} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
        </sprite>
      </group>

      {/* Distant Earth marker (illustrative scale, not to scale) */}
      <group position={EARTH_POS}>
        <mesh>
          <sphereGeometry args={[0.7, 20, 14]} />
          <meshBasicMaterial color="#57b0ff" toneMapped={false} />
        </mesh>
        <sprite scale={[6.4, 6.4, 1]}>
          <spriteMaterial map={earthGlow} transparent opacity={0.75} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
        </sprite>
      </group>

      {/* Illustrative planned cruise path (cyan) */}
      <Line points={planned} color="#5cecff" lineWidth={1.6} transparent opacity={0.5} dashed dashSize={0.6} gapSize={0.4} />
      {pathDots.map((p, i) => (
        <mesh key={i} position={p}>
          <sphereGeometry args={[0.055, 8, 8]} />
          <meshBasicMaterial color="#5cecff" transparent opacity={0.72} toneMapped={false} />
        </mesh>
      ))}

      {/* Red observed path ONLY when the simulation has a real deviation */}
      {actual && (
        <>
          <Line points={actual} color="#ff5566" lineWidth={2.6} transparent opacity={0.96} />
          <mesh position={actual[actual.length - 1]}>
            <sphereGeometry args={[0.14, 12, 12]} />
            <meshBasicMaterial color="#ff5566" toneMapped={false} />
          </mesh>
        </>
      )}

      {/* Probe-to-Earth downlink beam */}
      {preset.beam && (
        <Line
          points={[
            [0, 0, 0],
            beamEnd,
          ]}
          color={beamColor}
          lineWidth={1.1}
          transparent
          opacity={beamOpacity}
          dashed
          dashSize={0.7}
          gapSize={0.5}
        />
      )}

      {/* Voyager 1 probe */}
      <group ref={probeRef}>
        <SpacecraftModel
          modelUrl={publicUrl(mission.model)}
          dracoPath={publicUrl('assets/draco/')}
          scale={mission.modelScale ?? 1.9}
          rotation={mission.modelRotation ?? [0, 0, 0]}
          hotspots={hotspots}
          selectedId={selectedId}
          onSelect={onSelect}
          showMarkers={showMarkers}
        />
        {/* Unplanned TCM plume, shown only while a real trajectory deviation exists */}
        <group rotation={mission.modelRotation ?? [0, 0, 0]} scale={mission.modelScale ?? 1.9}>
          <mesh ref={plumeRef} position={[0.27, -0.7, 0.1]} rotation={[Math.PI, 0, -0.55]} visible={false}>
            <coneGeometry args={[0.055, 0.52, 10, 1, true]} />
            <meshBasicMaterial
              color="#ffb066"
              transparent
              opacity={0.85}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
              side={THREE.DoubleSide}
            />
          </mesh>
        </group>
      </group>

      <OrbitControls
        makeDefault
        enablePan
        enableDamping
        dampingFactor={0.08}
        rotateSpeed={0.5}
        zoomSpeed={0.7}
        minDistance={3.0}
        maxDistance={17}
        autoRotate={autoRotate && cameraMode === 'earth'}
        autoRotateSpeed={0.25}
      />
    </>
  );
}
