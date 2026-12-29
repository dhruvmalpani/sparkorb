// Step 2: put new readings or a change from the page into public/data, then rebuild what the page shows.
import fs from 'node:fs';
import { edit } from './edit.mjs';
import { build } from './build.mjs';
import { read, write, today, slug } from './store.mjs';
const action = process.env.ACTION || 'refresh', file = process.argv[2] || 'collected.json';
if (action !== 'refresh') edit(action, JSON.parse(process.env.DATA || '{}'));
else if (fs.existsSync(file)) {
  const got = JSON.parse(fs.readFileSync(file, 'utf8')), day = [];
  for (const [store, r] of Object.entries(got)) {
    const f = `stores/${slug(store)}.json`, old = read(f, { store, offers: [] });
    if (r.error) write(f, { ...old, error: r.error, tried: today() }); // keep the last good prices
    else { write(f, { store, ...r }); day.push(...r.offers); }
  }
  if (day.length) write(`history/${today()}.json`, { date: today(), offers: day });
}
build();
if (process.env.GITHUB_REPOSITORY) fs.writeFileSync(new URL('../config.json', new URL('../public/data/', import.meta.url)), JSON.stringify({ repo: process.env.GITHUB_REPOSITORY }) + '\n');
