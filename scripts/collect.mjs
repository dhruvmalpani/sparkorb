// Step 1: read every store. A store that fails never affects the others. Writes collected.json for apply.mjs.
import fs from 'node:fs';
import { REWE_URL, parseRewe } from './rewe.mjs';
import { readAldi } from './aldi.mjs';
import { readLidl } from './lidl.mjs';
import { read, today } from './store.mjs';
const UA = { 'user-agent': 'Sparkorb/2.0 (private household price list)', 'accept-language': 'de-DE' }, pause = ms => new Promise(r => setTimeout(r, ms));
async function get(url) {
  for (let n = 1; ; n++) {
    let r; try { r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60000) }); } catch (e) { if (n < 3) { await pause(5000); continue; } throw new Error(`${new URL(url).host} did not answer`); }
    if (r.ok) { await pause(700); return r; }
    if (r.status >= 500 && n < 3) { await pause(5000 * n); continue; }
    throw new Error(`${new URL(url).host} answered ${r.status}`); // a refusal is reported, never worked around
  }
}
const text = async u => (await get(u)).text(), image = async u => Buffer.from(await (await get(u)).arrayBuffer()).toString('base64');
const jobs = {
  Rewe: async () => { const offers = parseRewe(await text(REWE_URL)).map(o => ({ ...o, kind: 'offer' })); if (offers.length < 30) throw new Error(`Only ${offers.length} offers were found, so the page has probably changed`); return { offers }; },
  'Aldi Süd': () => readAldi(text),
  Lidl: () => readLidl({ text, image, key: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || undefined, today: today(), cache: read('stores/lidl.json', {}).cache })
};
const out = Object.fromEntries(await Promise.all(Object.entries(jobs).map(async ([store, job]) => {
  try { const r = await job(); console.log(`${store}: ${r.offers.length} offers${r.warning ? '. ' + r.warning : ''}`); return [store, { at: new Date().toISOString(), date: today(), ...r }]; }
  catch (e) { console.log(`${store}: FAILED. ${e.message}`); return [store, { error: e.message }]; }
})));
fs.writeFileSync(process.argv[2] || 'collected.json', JSON.stringify(out));
