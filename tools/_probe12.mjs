import fs from 'node:fs';
const ins = JSON.parse(fs.readFileSync('C:/Users/Hp/OneDrive/Documents/Default Project/SENTINEL_ASSET_WORKSPACE/docs/glb-inspection.json','utf8'));
for (const k of Object.keys(ins)) { if (/Voyager|Sun|Earth_1|EarthClouds|Hubble Space Telescope \(A\)|antenna/i.test(k)) { const v=ins[k]; console.log(k, 'tris', v.triangles, 'nodes', v.nodes, 'meshes', v.meshes, 'bounds', JSON.stringify(v.local_position_bounds), 'ext', JSON.stringify(v.extensionsUsed), 'images', (v.images||[]).length, 'size', v.size_bytes); } }
