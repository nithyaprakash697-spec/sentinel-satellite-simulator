import fs from 'node:fs';
function glbJson(p){ const b=fs.readFileSync(p); const len=b.readUInt32LE(12); return JSON.parse(b.slice(20,20+len).toString('utf8')); }
for (const p of ['public/assets/models/earth/earth.glb','public/assets/models/earth/earth-clouds.glb','public/assets/models/sun/sun.glb','public/assets/models/satellites/hubble.glb','public/assets/models/satellites/voyager.glb']) {
  const j = glbJson(p);
  console.log('\n==', p);
  console.log('materials', j.materials?.map(m=>({name:m.name, base:m.pbrMetallicRoughness?.baseColorTexture?.index, emis:m.emissiveTexture?.index, alpha:m.alphaMode, ds:m.doubleSided, metal:m.pbrMetallicRoughness?.metallicFactor, rough:m.pbrMetallicRoughness?.roughnessFactor, ext:Object.keys(m.extensions||{})})));
  console.log('images', j.images?.map((im,i)=>({i, name:im.name, mime:im.mimeType, bv:im.bufferView})));
  console.log('textures', j.textures?.map((t,i)=>({i, src:t.source, ext:Object.keys(t.extensions||{})})));
  console.log('meshes', j.meshes?.map(m=>({name:m.name, prims:m.primitives.map(pr=>({mat:pr.material, attrs:Object.keys(pr.attributes), ext:Object.keys(pr.extensions||{})}))})).slice(0,4));
  console.log('nodes', j.nodes?.slice(0,6).map(n=>({name:n.name, mesh:n.mesh, t:n.translation, r:n.rotation, s:n.scale, kids:n.children})));
}
