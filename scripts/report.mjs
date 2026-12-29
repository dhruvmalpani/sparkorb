// Step 3: turns the run red when a store failed, so GitHub sends an email. The good stores are already saved.
import fs from 'node:fs';
let bad = 0;
for (const [store, r] of Object.entries(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')))) {
  if (r.error) { const key = /No Google key/.test(r.error); console.log(`::${key ? 'warning' : 'error'}::${store}: ${r.error}`); if (!key) bad++; }
  else if (r.warning) console.log(`::warning::${store}: ${r.warning}`);
}
process.exit(bad ? 1 : 0);
