import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF, Stars, QuadraticBezierLine, OrbitControls } from '@react-three/drei';
import { publicUrl } from '../data/publicUrl.js';
import { QUALITY_PRESETS, hubbleOrbitPoint, makeGlowTexture } from './paths.js';
import SpacecraftModel from './SpacecraftModel.jsx';

function firstTexture(gltf, preferEmissive = false) {
  let found = null;
  gltf.scene.traverse((o) => {
    if (found || !o.isMesh) return;
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!mat) return;
    found = (preferEmissive ? mat.emissiveMap || mat.map : mat.map) || null;
  });
  return found;
}

function useEarthTextures() {
  const earth = useGLTF(publicUrl('assets/models/earth/earth.glb'), false, false);
  const clouds = useGLTF(publicUrl('assets/models/earth/earth-clouds.glb'), false, false);
  const sun = useGLTF(publicUrl('assets/models/sun/sun.glb'), false, false);
  return useMemo(
    () => ({
      earthMap: firstTexture(earth),
      cloudsMap: firstTexture(clouds),
      sunMap: firstTexture(sun, true),
    }),
    [earth, clouds, sun],
  );
}

const ATMOSPHERE_VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vView = mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;
const ATMOSPHERE_FRAG = /* glsl */ `
  uniform vec3 glowColor;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(-vView))), 2.4);
    gl_FragColor = vec4(glowColor, rim * 0.9);
  }
`;

function Atmosphere({ radius, color = '#58b7ff' }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { glowColor: { value: new THREE.Color(color) } },
        vertexShader: ATMOSPHERE_VERT,
        fragmentShader: ATMOSPHERE_FRAG,
        transparent: true,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    [color],
  );
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh material={material} scale={1.055}>
      <sphereGeometry args={[radius, 48, 32]} />
    </mesh>
  );
}

export default function EarthWorld({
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
  const orbit = mission.orbit;
  const earthRadius = orbit.earthSceneRadius ?? 4.55;
  const textures = useEarthTextures();
  const glowTex = useMemo(() => makeGlowTexture('rgba(255,238,196,0.95)', 'rgba(255,170,80,0)'), []);
  useEffect(() => () => glowTex.dispose(), [glowTex]);

  const earthGroup = useRef(null);
  const cloudRef = useRef(null);
  const outerRef = useRef(null);
  const dirMarkerRef = useRef(null);
  const satPos = useRef(new THREE.Vector3());
  const prevSatPos = useRef(new THREE.Vector3());
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const tmpAhead = useMemo(() => new THREE.Vector3(), []);
  const tmpDelta = useMemo(() => new THREE.Vector3(), []);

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

  // Seed the satellite position on mount before the camera effect runs.
  useEffect(() => {
    hubbleOrbitPoint(orbit, snapshot.simTimeSec, satPos.current);
    prevSatPos.current.copy(satPos.current);
    if (outerRef.current) outerRef.current.position.copy(satPos.current);
    onReady?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Camera transition whenever focus mode or reset is requested.
  useEffect(() => {
    if (!controls || !outerRef.current) return;
    const a = anim.current;
    a.camFrom.copy(camera.position);
    a.tgtFrom.copy(controls.target);
    if (focus) {
      const outward = satPos.current.clone().normalize();
      a.tgtTo.copy(satPos.current);
      a.camTo.copy(satPos.current).addScaledVector(outward, 4.4).add(new THREE.Vector3(0, 1.0, 0));
    } else {
      a.tgtTo.set(0, 0, 0);
      a.camTo.set(0, 4.4, 16.0);
    }
    a.t = 0;
    a.active = cameraMode !== 'free' || resetNonce > 0;
  }, [focus, cameraMode, resetNonce, controls, camera]);

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const el = state.clock.elapsedTime;
    if (earthGroup.current) earthGroup.current.rotation.y += dt * 0.035;
    if (cloudRef.current) cloudRef.current.rotation.y += dt * 0.047;

    // Satellite orbital motion driven by simulated mission time, smoothed to
    // avoid visible 4 Hz stepping of the telemetry clock.
    hubbleOrbitPoint(orbit, snapshot.simTimeSec, tmp);
    satPos.current.lerp(tmp, 1 - Math.exp(-dt * 9));
    if (outerRef.current) {
      outerRef.current.position.copy(satPos.current);
      const angle = orbitPhaseAtSafe(orbit, snapshot.simTimeSec);
      outerRef.current.rotation.y = -angle + Math.PI * 0.55;
      const pointing = snapshot.health?.adcs?.pointingErrorMas ?? 0;
      const wobble = Math.min(0.32, pointing / 900);
      outerRef.current.rotation.x = Math.sin(el * 8.3) * wobble * 0.55;
      outerRef.current.rotation.z = Math.sin(el * 11.7 + 0.8) * wobble * 0.7 + Math.min(0.25, pointing / 2600);
    }
    // Leading direction chevron/marker showing orbital direction clearly.
    if (dirMarkerRef.current) {
      hubbleOrbitPoint(orbit, snapshot.simTimeSec + (orbit.periodSimSec || 5724) * 0.04, tmp);
      hubbleOrbitPoint(orbit, snapshot.simTimeSec + (orbit.periodSimSec || 5724) * 0.055, tmpAhead);
      dirMarkerRef.current.position.copy(tmp);
      dirMarkerRef.current.lookAt(tmpAhead);
    }
    prevSatPos.current.copy(satPos.current);

    const a = anim.current;
    if (controls) {
      if (a.active) {
        a.t = Math.min(1, a.t + dt / 0.95);
        const e = a.t < 0.5 ? 4 * a.t ** 3 : 1 - (-2 * a.t + 2) ** 3 / 2;
        camera.position.lerpVectors(a.camFrom, a.camTo, e);
        controls.target.lerpVectors(a.tgtFrom, a.tgtTo, e);
        if (a.t >= 1) a.active = false;
      } else if (focus) {
        tmpDelta.subVectors(satPos.current, prevSatPos.current);
        controls.target.add(tmpDelta);
        camera.position.add(tmpDelta);
      }
      controls.update();
    }
  });

  const comm = snapshot.health?.comm || {};
  const linkMarginDb = comm.linkMarginDb ?? 8;
  const orbitDeviation = snapshot.health?.orbit?.deviationKm ?? 0;
  const beamPos = hubbleOrbitPoint(orbit, snapshot.simTimeSec, new THREE.Vector3());
  const beamEnd = new THREE.Vector3(0, 0, 0);
  const beamMid = beamPos.clone().multiplyScalar(0.56).add(new THREE.Vector3(0, 1.6, 0));
  const beamColor = linkMarginDb < 2 ? '#ff6774' : '#79e9ff';
  const beamOpacity = Math.max(0.1, Math.min(0.72, 0.16 + linkMarginDb / 26));

  return (
    <>
      <color attach="background" args={['#02040d']} />
      <ambientLight intensity={0.28} color="#93b4ff" />
      <hemisphereLight args={['#9dc4ff', '#08102a', 0.45]} />
      <directionalLight position={[14, 7, 12]} intensity={2.7} color="#fff3df" />

      <Stars radius={140} depth={70} count={preset.stars} factor={5.5} saturation={0.25} fade speed={0.35} />

      {/* Sun disc + halo, placed far in the background for composition */}
      <group position={[-30, 15, -52]}>
        <mesh>
          <sphereGeometry args={[2.5, 32, 24]} />
          <meshBasicMaterial map={textures.sunMap} color="#fff0c8" toneMapped={false} />
        </mesh>
        <sprite scale={[30, 30, 1]}>
          <spriteMaterial
            map={glowTex}
            color="#ffd28a"
            transparent
            opacity={0.85}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </sprite>
      </group>

      {/* Earth, clouds and atmosphere */}
      <group rotation={[0, 0, 0.3]}>
        <group ref={earthGroup} rotation={[0, -1.1, 0]}>
          <mesh>
            <sphereGeometry args={[earthRadius, preset.earthSegments, preset.earthSegments / 2 + 4]} />
            <meshStandardMaterial map={textures.earthMap} roughness={0.86} metalness={0.04} />
          </mesh>
        </group>
        <group ref={cloudRef} rotation={[0, -1.1, 0]}>
          <mesh>
            <sphereGeometry args={[earthRadius * 1.008, preset.earthSegments, preset.earthSegments / 2 + 4]} />
            <meshBasicMaterial
              map={textures.cloudsMap}
              transparent
              opacity={0.62}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </group>
        <Atmosphere radius={earthRadius} />
      </group>

      {/* Planned orbit — crisp cyan ring in the inclined orbital plane */}
      <group rotation={[orbit.sceneInclinationRad ?? 0.46, 0, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[orbit.sceneRadius - 0.045, orbit.sceneRadius + 0.045, 220]} />
          <meshBasicMaterial color="#5cecff" transparent opacity={0.78} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[orbit.sceneRadius - 0.16, orbit.sceneRadius + 0.16, 220]} />
          <meshBasicMaterial color="#5cecff" transparent opacity={0.14} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
        {/* Red actual track only if a real simulated orbital deviation exists */}
        {orbitDeviation > 0.05 && (
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[orbit.sceneRadius - 0.06, orbit.sceneRadius + 0.06, 220]} />
            <meshBasicMaterial color="#ff5566" transparent opacity={0.95} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
        )}
      </group>

      {/* Leading orbital direction indicator */}
      <group ref={dirMarkerRef}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.14, 0.38, 12]} />
          <meshBasicMaterial color="#5cecff" transparent opacity={0.95} toneMapped={false} />
        </mesh>
      </group>

      {/* Downlink beam (evidence of comm state, purely illustrative) */}
      {preset.beam && (
        <QuadraticBezierLine
          start={beamPos.toArray()}
          mid={beamMid.toArray()}
          end={beamEnd.toArray()}
          color={beamColor}
          lineWidth={1.1}
          transparent
          opacity={beamOpacity}
          dashed
          dashScale={2.2}
          dashSize={0.55}
          gapSize={0.45}
        />
      )}

      {/* Hubble on its orbit */}
      <group ref={outerRef}>
        <SpacecraftModel
          modelUrl={publicUrl(mission.model)}
          dracoPath={publicUrl('assets/draco/')}
          scale={mission.modelScale ?? 1.65}
          rotation={mission.modelRotation ?? [0, 0, 0]}
          hotspots={hotspots}
          selectedId={selectedId}
          onSelect={onSelect}
          showMarkers={showMarkers}
        />
      </group>

      <OrbitControls
        makeDefault
        enablePan
        enableDamping
        dampingFactor={0.08}
        rotateSpeed={0.55}
        zoomSpeed={0.75}
        minDistance={4.2}
        maxDistance={34}
        autoRotate={autoRotate && cameraMode === 'earth'}
        autoRotateSpeed={0.28}
      />
    </>
  );
}

function orbitPhaseAtSafe(orbit, simSec) {
  if (!orbit?.periodSimSec) return 0;
  return (orbit.phase0 || 0) + (simSec / orbit.periodSimSec) * Math.PI * 2;
}
