import fs from 'node:fs';
const ins = JSON.parse(fs.readFileSync('C:/Users/Hp/OneDrive/Documents/Default Project/SENTINEL_ASSET_WORKSPACE/docs/glb-inspection.json','utf8'));
console.log(JSON.stringify(ins, null, 1).slice(0, 5000));
const c = JSON.parse(fs.readFileSync('public/data/components.json','utf8'));
for (const m of ['earth-orbit','deep-space']) { const arr = c.components.filter(x=>x.mission===m); const hs = arr.flatMap(x=>x.hotspot); console.log(m, 'count', arr.length, 'hotspot ranges', [0,1,2].map(i=>[Math.min(...hs.map(h=>h[i])), Math.max(...hs.map(h=>h[i]))])); console.log(arr.map(x=>`${x.shortName} [${x.hotspot.join(',')}]`).join('\n')); }
