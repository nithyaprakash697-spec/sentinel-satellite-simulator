# ASSET_MANIFEST.md

This document tracks every runtime 3D model, decoder, and preview image bundled inside `public/assets/`, along with its source, original size, optimized runtime size, and selection notes.

> Original unmodified downloads are stored separately in the development asset workspace (`SENTINEL_ASSET_WORKSPACE/original_downloads/`) and are **not** required at runtime. All paths used by the website are relative (`./assets/...`).

## Runtime 3D Models

| Asset | Source URL | Original Filename | Original Size | Runtime Path | Runtime Size | Notes |
| --- | --- | --- | ---: | --- | ---: | --- |
| **Hubble Space Telescope** | https://science.nasa.gov/3d-resources/hubble-space-telescope-a/ | `Hubble Space Telescope (A).glb` | 1,694,988 B (~1.62 MB) | `public/assets/models/satellites/hubble.glb` | 1,694,988 B (~1.62 MB) | Selected over variant B (~4.90 MB) for lighter browser load with complete geometry and solar arrays. Components use clickable 3D hotspots mapped in `public/data/components.json`. |
| **Voyager 1 Probe** | https://science.nasa.gov/3d-resources/voyager-probe-b/ | `Voyager Probe (B).glb` | 1,720,864 B (~1.64 MB) | `public/assets/models/satellites/voyager.glb` | 1,720,864 B (~1.64 MB) | Complete probe geometry including high-gain antenna, RTG units, and instrument booms. No solar arrays are rendered or listed on Voyager. Components use clickable 3D hotspots. |
| **Earth** | https://science.nasa.gov/learn/heat/resource/earth-3d-model/ | `Earth_1_12756.glb` | 12,916,400 B (~12.32 MB) | `public/assets/models/earth/earth.glb` | 289,316 B (~283 KB) | Resized/optimized in workspace stage pipeline to keep texture memory and download size low on integrated graphics. |
| **Earth Clouds** | https://science.nasa.gov/resource/earth-with-clouds-3d-model/ | `EarthClouds_1_12756.glb` | 18,928,336 B (~18.05 MB) | `public/assets/models/earth/earth-clouds.glb` | 498,472 B (~487 KB) | Resized/optimized cloud layer textured over a rotating translucent shell with additive blending. |
| **Sun** | https://science.nasa.gov/learn/heat/resource/sun-3d-model/ | `Sun_1_1391000.glb` | 4,343,656 B (~4.14 MB) | `public/assets/models/sun/sun.glb` | 185,372 B (~181 KB) | Resized/optimized solar emissive map used in both the Earth orbit and deep-space scenes. |

## Bundled Draco Decoder

To avoid external CDN dependencies when deployed on GitHub Pages or run offline, the Three.js Draco decoder files are served locally from `public/assets/draco/`:

- `draco_decoder.js` (512,465 B)
- `draco_decoder.wasm` (192,420 B)
- `draco_wasm_wrapper.js` (58,456 B)

## Preview & Fallback Images

- `public/assets/backgrounds/preview-hubble.png` / `fallback-hubble.png` (439,129 B) — NASA Hubble preview render used while streaming and as a WebGL-unavailable fallback.
- `public/assets/backgrounds/preview-voyager.png` / `fallback-voyager.png` (209,240 B) — NASA Voyager preview render used while streaming and as a WebGL-unavailable fallback.

## Licensing & Usage

NASA 3D resources are generally provided for non-commercial educational and informational use under NASA's media usage guidelines. Verify attribution requirements before commercial redistribution: https://www.nasa.gov/multimedia/guidelines/index.html

All component hotspots are **interactive overlays** aligned to the NASA GLB geometry; individual internal sub-parts (e.g., reaction wheels inside the bus) are not claimed to be independently rigged meshes.
