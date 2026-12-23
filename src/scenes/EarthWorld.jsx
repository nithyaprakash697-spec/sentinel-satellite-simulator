import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF, Stars, OrbitControls } from '@react-three/drei';
import { publicUrl } from '../data/publicUrl.js';
import { QUALITY_PRESETS, hubbleOrbitPoint, makeGlowTexture } from './paths.js';
import SpacecraftModel from './SpacecraftModel.jsx';

/**
 * Normalizes a NASA GLB mesh (preserving its exact cubemap-cross UVs,
 * geometry, and normalMap!) to a sphere of radius `targetRadius` centred on (0,0,0).
 */
function usePlanetModel(url, targetRadius, { emissiveOnly = false } = {}) {
  const gltf = useGLTF(url, false, false);
  return useMemo(() => {
    const clone = gltf.scene.clone(true);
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
      if (obj.geometry) {
        obj.geometry.computeBoundingBox();
        obj.geometry.computeBoundingSphere();
      }
      const oldMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (!oldMat) return;
      const map = (emissiveOnly ? oldMat.emissiveMap || oldMat.map : oldMat.map) || null;
      if (map) {
        map.colorSpace = THREE.SRGBColorSpace;
        map.needsUpdate = true;
      }
      if (emissiveOnly) {
        obj.material = new THREE.MeshBasicMaterial({
          map,
          color: '#fff0c8',
          toneMapped: false,
        });
      } else {
        obj.material = new THREE.MeshStandardMaterial({
          map,
          normalMap: oldMat.normalMap || null,
          normalScale: EARTH_NORMAL_SCALE,
          roughness: 0.85,
          metalness: 0.04,
        });
      }
    });

    inner.add(clone);
    wrapper.add(inner);
    return wrapper;
  }, [gltf, targetRadius, emissiveOnly]);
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
    float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(-vView))), 2.6);
    gl_FragColor = vec4(glowColor, rim * 0.85);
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

const BEAM_SEGMENTS = 24;
const EARTH_VIEW_CAM = new THREE.Vector3(0, 4.4, 16.5);
const EARTH_NORMAL_SCALE = new THREE.Vector2(0.4, 0.4);
const ORIGIN = new THREE.Vector3(0, 0, 0);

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

  // Render the ACTUAL NASA GLB meshes directly so cubemap-cross UVs map
  // seamlessly across the entire sphere with zero white cutouts or seams!
  const earthModel = usePlanetModel(publicUrl('assets/models/earth/earth-clouds.glb'), earthRadius);
  const sunModel = usePlanetModel(publicUrl('assets/models/sun/sun.glb'), 2.3, { emissiveOnly: true });

  const glowTex = useMemo(() => makeGlowTexture('rgba(255,238,196,0.95)', 'rgba(255,170,80,0)'), []);
  useEffect(() => () => glowTex.dispose(), [glowTex]);

  const earthGroup = useRef(null);
  const outerRef = useRef(null);
  const dirMarkerRef = useRef(null);

  // Persistent refs for zero-allocation useFrame updates.
  const simTimeRef = useRef(snapshot.simTimeSec);
  const pointingRef = useRef(snapshot.health?.adcs?.pointingErrorMas ?? 0);
  const linkMarginRef = useRef(snapshot.health?.comm?.linkMarginDb ?? 8);
  simTimeRef.current = snapshot.simTimeSec;
  pointingRef.current = snapshot.health?.adcs?.pointingErrorMas ?? 0;
  linkMarginRef.current = snapshot.health?.comm?.linkMarginDb ?? 8;

  const satPos = useRef(new THREE.Vector3());
  const prevSatPos = useRef(new THREE.Vector3());
  const tmpTarget = useRef(new THREE.Vector3());
  const tmpAhead = useRef(new THREE.Vector3());
  const tmpDelta = useRef(new THREE.Vector3());
  const tmpWorld = useRef(new THREE.Vector3());
  const tmpOutward = useRef(new THREE.Vector3());
  const tmpMid = useRef(new THREE.Vector3());

  // Persistent downlink beam geometry (updated in-place, zero geometry rebuilds).
  const beamObj = useMemo(() => {
    const positions = new Float32Array((BEAM_SEGMENTS + 1) * 3);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: '#79e9ff',
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const line = new THREE.Line(geom, mat);
    line.frustumCulled = false;
    return line;
  }, []);
  useEffect(
    () => () => {
      beamObj.geometry.dispose();
      beamObj.material.dispose();
    },
    [beamObj],
  );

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

  // Seed satellite position on mount.
  useEffect(() => {
    hubbleOrbitPoint(orbit, simTimeRef.current, satPos.current);
    prevSatPos.current.copy(satPos.current);
    if (outerRef.current) outerRef.current.position.copy(satPos.current);
    onReady?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cancel any smooth camera transition the moment the user drags or zooms.
  useEffect(() => {
    if (!controls) return undefined;
    const cancel = () => {
      anim.current.active = false;
    };
    controls.addEventListener('start', cancel);
    return () => controls.removeEventListener('start', cancel);
  }, [controls]);

  // Smooth camera transition on explicit mode switch or reset.
  useEffect(() => {
    if (!controls || !outerRef.current) return;
    if (cameraMode === 'free' && resetNonce === 0) {
      anim.current.active = false;
      return;
    }
    const a = anim.current;
    a.camFrom.copy(camera.position);
    a.tgtFrom.copy(controls.target);
    if (focus) {
      outerRef.current.getWorldPosition(tmpWorld.current);
      satPos.current.copy(tmpWorld.current);
      prevSatPos.current.copy(tmpWorld.current);
      tmpOutward.current.copy(tmpWorld.current).normalize();
      a.tgtTo.copy(tmpWorld.current);
      a.camTo.copy(tmpWorld.current).addScaledVector(tmpOutward.current, 4.6);
      a.camTo.y += 1.1;
    } else {
      a.tgtTo.copy(ORIGIN);
      a.camTo.copy(EARTH_VIEW_CAM);
    }
    a.t = 0;
    a.active = true;
  }, [focus, cameraMode, resetNonce, controls, camera]);

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const el = state.clock.elapsedTime;
    const simSec = simTimeRef.current;

    if (earthGroup.current) earthGroup.current.rotation.y += dt * 0.032;

    // 1. Save previous satellite position BEFORE advancing it.
    prevSatPos.current.copy(satPos.current);

    // 2. Smoothly advance Hubble along its orbit.
    hubbleOrbitPoint(orbit, simSec, tmpTarget.current);
    satPos.current.lerp(tmpTarget.current, 1 - Math.exp(-dt * 9));

    if (outerRef.current) {
      outerRef.current.position.copy(satPos.current);
      const angle = orbitPhaseAtSafe(orbit, simSec);
      outerRef.current.rotation.y = -angle + Math.PI * 0.55;
      const pointing = pointingRef.current;
      const wobble = Math.min(0.32, pointing / 900);
      outerRef.current.rotation.x = Math.sin(el * 8.3) * wobble * 0.55;
      outerRef.current.rotation.z = Math.sin(el * 11.7 + 0.8) * wobble * 0.7 + Math.min(0.25, pointing / 2600);
    }

    // 3. Leading direction cone showing orbital motion direction.
    if (dirMarkerRef.current) {
      const period = orbit.periodSimSec || 5724;
      hubbleOrbitPoint(orbit, simSec + period * 0.04, tmpTarget.current);
      hubbleOrbitPoint(orbit, simSec + period * 0.055, tmpAhead.current);
      dirMarkerRef.current.position.copy(tmpTarget.current);
      dirMarkerRef.current.lookAt(tmpAhead.current);
    }

    // 4. Update downlink beam in-place (zero allocations).
    if (preset.beam) {
      const attr = beamObj.geometry.attributes.position;
      const arr = attr.array;
      const sx = satPos.current.x;
      const sy = satPos.current.y;
      const sz = satPos.current.z;
      tmpMid.current.set(sx * 0.56, sy * 0.56 + 1.5, sz * 0.56);
      const mx = tmpMid.current.x;
      const my = tmpMid.current.y;
      const mz = tmpMid.current.z;
      for (let i = 0; i <= BEAM_SEGMENTS; i += 1) {
        const u = i / BEAM_SEGMENTS;
        const inv = 1 - u;
        const o = i * 3;
        arr[o] = inv * inv * sx + 2 * inv * u * mx;
        arr[o + 1] = inv * inv * sy + 2 * inv * u * my;
        arr[o + 2] = inv * inv * sz + 2 * inv * u * mz;
      }
      attr.needsUpdate = true;
      const margin = linkMarginRef.current;
      beamObj.material.color.set(margin < 2 ? '#ff6774' : '#79e9ff');
      beamObj.material.opacity = Math.max(0.14, Math.min(0.7, 0.2 + margin / 26));
    }

    // 5. Single camera authority: transition OR delta-tracking follow.
    if (controls) {
      const a = anim.current;
      if (focus) {
        tmpDelta.subVectors(satPos.current, prevSatPos.current);
        if (a.active) {
          a.tgtTo.add(tmpDelta);
          a.camTo.add(tmpDelta);
          a.tgtFrom.add(tmpDelta);
          a.camFrom.add(tmpDelta);
          a.t = Math.min(1, a.t + dt / 0.8);
          const e = a.t < 0.5 ? 4 * a.t ** 3 : 1 - (-2 * a.t + 2) ** 3 / 2;
          camera.position.lerpVectors(a.camFrom, a.camTo, e);
          controls.target.lerpVectors(a.tgtFrom, a.tgtTo, e);
          if (a.t >= 1) a.active = false;
        } else {
          controls.target.add(tmpDelta);
          camera.position.add(tmpDelta);
        }
      } else if (a.active) {
        a.t = Math.min(1, a.t + dt / 0.85);
        const e = a.t < 0.5 ? 4 * a.t ** 3 : 1 - (-2 * a.t + 2) ** 3 / 2;
        camera.position.lerpVectors(a.camFrom, a.camTo, e);
        controls.target.lerpVectors(a.tgtFrom, a.tgtTo, e);
        if (a.t >= 1) a.active = false;
      }
      // Guard against NaN camera coordinates ever blanking the frame.
      if (!Number.isFinite(camera.position.x) || !Number.isFinite(camera.position.y) || !Number.isFinite(camera.position.z)) {
        camera.position.copy(EARTH_VIEW_CAM);
        controls.target.copy(ORIGIN);
      }
      controls.update();
    }
  });

  const orbitDeviation = snapshot.health?.orbit?.deviationKm ?? 0;

  return (
    <>
      <color attach="background" args={['#02040d']} />
      <ambientLight intensity={0.42} color="#9ec0ff" />
      <hemisphereLight args={['#a8cbff', '#0f1f48', 0.6]} />
      <directionalLight position={[14, 7, 12]} intensity={2.5} color="#fff4e2" />

      <Stars radius={120} depth={60} count={preset.stars} factor={5} saturation={0.2} fade speed={0.25} />

      {/* Distant Sun (actual NASA cubemap-cross GLB mesh) */}
      <group position={[-28, 14, -48]}>
        <primitive object={sunModel} />
        <sprite scale={[14, 14, 1]}>
          <spriteMaterial
            map={glowTex}
            color="#ffd28a"
            transparent
            opacity={0.78}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </sprite>
      </group>

      {/* Complete 3D Earth with clouds (actual NASA cubemap-cross GLB mesh) + atmosphere */}
      <group rotation={[0, 0, 0.28]}>
        <group ref={earthGroup} rotation={[0, -1.1, 0]}>
          <primitive object={earthModel} />
        </group>
        <Atmosphere radius={earthRadius} />
      </group>

      {/* Planned orbit — crisp cyan ring */}
      <group rotation={[orbit.sceneInclinationRad ?? 0.46, 0, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[orbit.sceneRadius - 0.045, orbit.sceneRadius + 0.045, 192]} />
          <meshBasicMaterial color="#5cecff" transparent opacity={0.82} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[orbit.sceneRadius - 0.16, orbit.sceneRadius + 0.16, 192]} />
          <meshBasicMaterial color="#5cecff" transparent opacity={0.14} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
        </mesh>
        {orbitDeviation > 0.05 && (
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[orbit.sceneRadius - 0.06, orbit.sceneRadius + 0.06, 192]} />
            <meshBasicMaterial color="#ff5566" transparent opacity={0.95} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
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

      {/* Persistent downlink beam */}
      {preset.beam && <primitive object={beamObj} />}

      {/* Hubble spacecraft on its orbit */}
      <group ref={outerRef}>
        <SpacecraftModel
          modelUrl={publicUrl(mission.model)}
          dracoPath={publicUrl('assets/draco/')}
          scale={mission.modelScale ?? 2.55}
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
        minDistance={focus ? 2.8 : 6.2}
        maxDistance={34}
        autoRotate={autoRotate && cameraMode === 'earth'}
        autoRotateSpeed={0.26}
      />
    </>
  );
}

function orbitPhaseAtSafe(orbit, simSec) {
  if (!orbit?.periodSimSec) return 0;
  return (orbit.phase0 || 0) + (simSec / orbit.periodSimSec) * Math.PI * 2;
}
