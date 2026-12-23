import fs from 'node:fs';
const t = JSON.parse(fs.readFileSync('public/data/telemetry-profiles.json','utf8'));
for (const [k,p] of Object.entries(t.profiles)) {
  console.log('PROFILE', k, Object.keys(p));
  console.log(' channels', p.channels.length, 'plot', p.channels.filter(ch=>ch.plot).map(ch=>ch.id+'|'+ch.label+'|'+ch.unit).join(' ; '));
  console.log(' sample', JSON.stringify(p.channels[0]));
  console.log(' other', JSON.stringify(Object.fromEntries(Object.entries(p).filter(([kk])=>kk!=='channels'))).slice(0,900));
}
const rf = JSON.parse(fs.readFileSync('public/ml/fault-random-forest.json','utf8'));
console.log('rf keys', Object.keys(rf), Object.keys(rf.models));
for (const k of Object.keys(rf.models)) { const m = rf.models[k]; console.log(k, Object.keys(m), '\n eval', JSON.stringify(m.evaluation).slice(0,900), '\n training', JSON.stringify(m.training).slice(0,500), '\n classes', JSON.stringify(m.classes||m.labels).slice(0,500)); }
