import React, { memo, useMemo } from 'react';
import * as THREE from 'three';
import { useGLTF, Html } from '@react-three/drei';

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

const STATUS_LABEL = {
  normal: 'Nominal',
  degraded: 'Degraded',
  affected: 'Affected',
  faulted: 'Faulted',
  protected: 'Protected',
};

/**
 * Memoized spacecraft renderer: mission GLB + clickable component hotspots.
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

  return (
    <group rotation={rotation} scale={scale}>
      <primitive object={model} />
      {showMarkers &&
        hotspots.map((h) => {
          const status = h.status || 'normal';
          return (
            <Html
              key={h.id}
              position={h.position}
              center
              zIndexRange={[8, 0]}
              style={{ pointerEvents: 'none' }}
            >
              <button
                type="button"
                className={`hotspot hotspot--${status}${selectedId === h.id ? ' is-selected' : ''}`}
                style={{ pointerEvents: 'auto' }}
                title={`${h.label} — ${STATUS_LABEL[status] || status}`}
                aria-label={`Select ${h.label}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect?.(h.id);
                }}
              >
                <span className="hotspot__dot" />
                <span className="hotspot__tag">{h.shortName || h.label}</span>
              </button>
            </Html>
          );
        })}
    </group>
  );
});

export default SpacecraftModel;
