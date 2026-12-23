import fs from 'node:fs';
const c = JSON.parse(fs.readFileSync('public/data/reconfiguration-candidates.json','utf8'));
console.log(Object.keys(c));
for (const k of Object.keys(c)) { const v=c[k]; console.log(k, Array.isArray(v)? 'array '+v.length : typeof v === 'object' ? JSON.stringify(v).slice(0,400) : String(v).slice(0,200)); }
const s = JSON.parse(fs.readFileSync('public/data/safety-constraints.json','utf8'));
console.log('constraints', Object.keys(s), JSON.stringify(s).slice(0,600));
