import fs from 'node:fs';
const c = JSON.parse(fs.readFileSync('public/data/components.json','utf8'));
console.log('subsystems', JSON.stringify(c.subsystems).slice(0,800));
for (const x of c.components) console.log(x.mission.padEnd(11), x.id.padEnd(22), x.shortName.padEnd(9), x.subsystem.padEnd(10), x.role.padEnd(18), x.criticality.padEnd(9), 'faults=' + x.faults.map(f=>f.type).join(','), 'hot=' + JSON.stringify(x.hotspot), 'red=' + JSON.stringify(x.redundancy));
const s = JSON.parse(fs.readFileSync('public/data/fault-scenarios.json','utf8'));
console.log('scenarios keys', Object.keys(s));
console.log(JSON.stringify(s).slice(0, 1500));
