import React, { memo, useMemo, useState } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';

// Shared geometry and colors across all hotspots (zero per-component allocations,
// zero heavy <Html> DOM compositing layers that cause WebGL context loss on Intel Iris Xe!).
const HOTSPOT_GEO = new THREE.SphereGeometry(0.055, 10, 8);
const RING_GEO = new THREE.RingGeometry(0.075, 0.098, 16);

const STATUS_COLOR = {
  normal: '#5cecff',
  degraded: '#f8c35a',
  affected: '#ff9f43',
  faulted: '#ff4d63',
  protected: '#9b8cff',
};

/**
 * Load a GLB with the local Draco decoder only when required and normalize it
 * into a 2-unit bounding box centred on the origin. Geometry/materials come
 * from the shared useGLTF cache; nothing is duplicated or disposed per render.
 */
export function useNormalizedModel(modelUrl, dracoPath) {
  const gltf = useGLTF(modelUrl, dracoPath || false, false);
  return useMemo(() => {
    const source = gltf.scene;
    source.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(source);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const s = 2 / maxDim;

    const normalized = new THREE.Group();
    const inner = new THREE.Group();
    inner.scale.setScalar(s);
    const clone = source.clone(true);
    clone.position.copy(center).multiplyScalar(-s);
    clone.traverse((obj) => {
      if (!obj.isMesh) return;
      if (obj.geometry && !obj.geometry.boundingSphere) {
        obj.geometry.computeBoundingSphere();
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m?.map && m.map.colorSpace !== THREE.SRGBColorSpace) {
          m.map.colorSpace = THREE.SRGBColorSpace;
          m.map.needsUpdate = true;
        }
      }
    });
    inner.add(clone);
    normalized.add(inner);
    return normalized;
  }, [gltf]);
}

/**
 * Memoized spacecraft renderer: mission GLB + native WebGL clickable component hotspots.
 * Renders cleanly inside a single WebGL pass with zero DOM overlay compositing stalls.
 */
const SpacecraftModel = memo(function SpacecraftModel({
  modelUrl,
  dracoPath,
  scale = 1,
  rotation = [0, 0, 0],
  hotspots = [],
  selectedId = null,
  onSelect,
  showMarkers = true,
}) {
  const model = useNormalizedModel(modelUrl, dracoPath);
  const [hoveredId, setHoveredId] = useState(null);

  return (
    <group rotation={rotation} scale={scale}>
      <primitive object={model} />
      {showMarkers &&
        hotspots.map((h) => {
          const status = h.status || 'normal';
          const color = STATUS_COLOR[status] || STATUS_COLOR.normal;
          const isSelected = selectedId === h.id;
          const isHovered = hoveredId === h.id;
          const dotScale = isSelected ? 1.45 : isHovered ? 1.25 : status === 'faulted' ? 1.3 : 1;
          return (
            <group key={h.id} position={h.position}>
              <mesh
                geometry={HOTSPOT_GEO}
                scale={dotScale}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect?.(h.id);
                }}
                onPointerOver={(e) => {
                  e.stopPropagation();
                  setHoveredId(h.id);
                  document.body.style.cursor = 'pointer';
                }}
                onPointerOut={() => {
                  setHoveredId((prev) => (prev === h.id ? null : prev));
                  document.body.style.cursor = 'auto';
                }}
              >
                <meshBasicMaterial color={color} toneMapped={false} />
              </mesh>
              {(isSelected || isHovered || status === 'faulted') && (
                <mesh geometry={RING_GEO} scale={isSelected ? 1.35 : 1.15}>
                  <meshBasicMaterial color={color} side={THREE.DoubleSide} transparent opacity={0.85} toneMapped={false} />
                </mesh>
              )}
            </group>
          );
        })}
    </group>
  );
});

export default SpacecraftModel;
