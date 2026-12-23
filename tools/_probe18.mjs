import fs from 'node:fs';
const f = JSON.parse(fs.readFileSync('tests/fixtures/rf-selfcheck.json','utf8'));
console.log(Object.keys(f));
for (const [k,v] of Object.entries(f)) { console.log(k, Array.isArray(v) ? 'array '+v.length : typeof v, JSON.stringify(v).slice(0, 420)); }
