import fs from 'node:fs';
const c = JSON.parse(fs.readFileSync('public/data/components.json','utf8'));
console.log(Object.keys(c)); console.log(c.subsystems);
console.log(JSON.stringify(c.components[0], null, 2));
console.log(JSON.stringify(c.components.find(x=>x.role==='rtg'), null, 2));
const d = JSON.parse(fs.readFileSync('public/data/dependencies.json','utf8'));
console.log(Object.keys(d)); for (const [m,v] of Object.entries(d.missions)) { console.log(m, Object.keys(v), 'compEdges', v.componentEdges?.length, 'subEdges', v.subsystemEdges?.length, 'missionEdges', v.missionEdges?.length, 'missionNodes', Object.keys(v.missionNodes||{})); console.log('sample compEdge', v.componentEdges?.[0]); console.log('sample subEdge', v.subsystemEdges?.[0]); console.log('sample missionEdge', v.missionEdges?.[0]); }
