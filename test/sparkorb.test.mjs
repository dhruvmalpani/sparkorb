import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spark-')); process.env.SPARKORB_DATA = dir;
const { weekRange, unitPrice, parseRewe } = await import('../scripts/rewe.mjs'), { parseAldi } = await import('../scripts/aldi.mjs'), { findLeaflets, isFood, readLidl } = await import('../scripts/lidl.mjs');
const { vegStatus, matchItems } = await import('../scripts/rules.mjs'), { packPrice, clean, askGemini } = await import('../public/leaflet.js'), { build } = await import('../scripts/build.mjs'), { edit } = await import('../scripts/edit.mjs'), { read, write, today } = await import('../scripts/store.mjs');
const ctx = { store: 'Lidl', from: '2026-12-28', to: '2027-01-02' }, plus = n => new Date(Date.parse(today()) + n * 864e5).toISOString().slice(0, 10);

test('Rewe: week, unit price and one offer listed twice', () => {
  assert.deepEqual(weekRange('2026/53'), ['2026-12-28', '2027-01-02']); assert.deepEqual(unitPrice(1.99, 'je 100 g'), { unitPrice: 19.9, unit: 'kg' });
  const card = `<div class="sos-offer" data-offer-week="2026/53" data-offer-nan="1" data-category="kochen-und-backen"><s>1,89 €</s><div class="cor-offer-price-arrow__new">0,75 €</div><h3 class="cor-offer-information__title">Delverde Pasta</h3><span class="cor-offer-information__additional">je 500-g-Pckg., (1 kg = 1,50 €)</span><p class="cor-offer-information__cross-out-legal-text">*Niedrigster Preis der letzten 30 Tage: 1,89 €</p></div>`;
  const [o, ...rest] = parseRewe(card + card); assert.equal(rest.length, 0); assert.equal(o.price, .75); assert.equal(o.low30, 1.89);
});
test('Aldi: everyday price, offer, reduced price and loose fruit from saved pages', () => {
  const { rows, last } = parseAldi(fs.readFileSync(new URL('pages/aldi.html', import.meta.url), 'utf8'), 'kuehlung'), [gouda, pizza, bio, mandarin] = rows;
  assert.equal(last, 2); assert.equal(rows.length, 4);
  assert.deepEqual([gouda.price, gouda.unitPrice, gouda.unit, gouda.kind, gouda.veg], [1.79, 7.16, 'kg', 'everyday', 'ok']);
  assert.deepEqual([pizza.kind, pizza.from], ['offer', '2026-12-21']); assert.deepEqual([bio.price, bio.old, bio.kind], [1.29, 1.59, 'offer']); assert.deepEqual([mandarin.unitPrice, mandarin.unit], [2.49, 'kg']);
});
test('pack sizes as printed in leaflets', () => {
  for (const [p, t, v, u] of [[1.95, '400 g', 4.88, 'kg'], [5, '3 x 0,25 l', 6.67, 'l'], [1.49, '4 Stück', .37, 'Stk'], [9, '12 x 1 l', .75, 'l'], [.49, '100 g', 4.9, 'kg'], [1.29, 'Stück', 1.29, 'Stk'], [1.29, '1,5 kg', .86, 'kg'], [2.22, '240/200 g', 9.25, 'kg']]) assert.deepEqual(packPrice(p, t), { unitPrice: v, unit: u }, t);
  assert.equal(packPrice(1, 'versch. Sorten').unitPrice, null);
});
test('leaflet rows are checked', () => {
  const base = { name: 'Kerrygold extra XXL', pack: '400 g', price: 1.95, category: 'kuehlung', vegetarian: 'yes' };
  const o = clean({ ...base, app_price: 1.85, per_unit: 4.88 }, ctx); assert.equal(o.app, 1.85); assert.equal(o.doubt, undefined); assert.equal(o.to, '2027-01-02');
  assert.equal(clean({ ...base, per_unit: 7.8 }, ctx).doubt, true); assert.equal(clean({ ...base, vegetarian: 'no' }, ctx), null); assert.equal(clean({ ...base, price: 0 }, ctx), null);
  assert.equal(clean({ ...base, from: '2026-12-30' }, ctx).from, '2026-12-30'); assert.equal(clean({ ...base, from: '2025-01-01' }, ctx).from, ctx.from);
});
test('Lidl: reads food pages once, keeps what it has when Google stops', async () => {
  assert.deepEqual(findLeaflets('x/aktionsprospekt-28-12-2026-02-01-2027-831cf5/ar aktionsprospekt-28-12-2026-02-01-2027-831cf5'), ['aktionsprospekt-28-12-2026-02-01-2027-831cf5']);
  const pg = (n, altText) => ({ number: n, altText, pageType: 'page', zoom: 'https://i/' + n + '.jpg' }), pages = [pg(1, '[Käse und Butter]'), pg(2, '[Reiseangebote]'), pg(3, '[Frisches Gemüse]')]; assert.equal(isFood(pages[1]), false);
  const text = async u => (u.includes('flyer') ? JSON.stringify({ flyer: { offerStartDate: ctx.from, offerEndDate: ctx.to, pages } }) : 'aktionsprospekt-28-12-2026-02-01-2027-831cf5'), image = async () => 'aa', o = { text, image, key: 'k', today: '2026-12-29', log() {} };
  let n = 0; const ask = async () => { if (++n === 2) throw new Error('limit'); return [{ name: 'Butter ' + n, pack: '250 g', price: 1, category: 'kuehlung', vegetarian: 'yes' }]; };
  const a = await readLidl({ ...o, ask }); assert.equal(a.offers.length, 1); assert.match(a.warning, /1 of 2/);
  const b = await readLidl({ ...o, ask, cache: a.cache }); assert.equal(n, 3); assert.equal(b.offers.length, 2); assert.equal(b.warning, '');
  await assert.rejects(readLidl({ ...o, key: '' }), /No Google key/);
});
test('Gemini: retries when busy, explains a bad key', async () => {
  const rep = (status, j) => ({ ok: status === 200, status, json: async () => j }), good = rep(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '[]' }] } }] }), q = [rep(503, {}), rep(429, {}), good]; let waits = 0;
  assert.deepEqual(await askGemini({ key: 'k', images: [], text: '', wait: async () => waits++, get: async () => q.shift() }), []); assert.equal(waits, 2);
  await assert.rejects(askGemini({ key: 'k', images: [], text: '', get: async () => rep(400, { error: { message: 'API key not valid' } }) }), /did not accept the key/);
});
const v = (name, note = '', cat = 'kuehlung', veg) => vegStatus({ name, note, cat, veg });
test('vegetarian filter', () => {
  for (const n of ['Wiltmann Salami', 'Haribo Fruchtgummi oder Lakritz', 'Followfood Thunfisch Filets', 'MEINE METZGEREI Hähnchen-Flügel', 'WONNEMEYER Brotaufstrich 150 g, Ei-Bacon']) assert.equal(v(n), null, n);
  assert.equal(v('Gutfried Veggie Fleischwurst'), 'plant'); assert.equal(v('Le Rustique Raclette ohne Rinde'), 'ok'); assert.equal(v('Le Gruyère AOP'), 'check'); assert.equal(v('Gouda', '', 'kuehlung', 'ok'), 'ok');
});
test('your items match the right products', () => {
  const items = JSON.parse(fs.readFileSync(new URL('../public/data/items.json', import.meta.url))), hit = (name, cat = 'kuehlung') => matchItems(items, [{ name, note: '', cat }]).map(o => o.item);
  assert.deepEqual(hit('MILSANI Deutsche Markenbutter 250 g'), ['butter']); assert.deepEqual(hit('GOLDEN TOAST Toastbrot 500 g, Butter'), ['bread']); assert.deepEqual(hit('Ravioloni 250 g, Kirschtomaten und Burrata'), []);
  assert.deepEqual(hit('ALL SEASONS Gemüsesortiment 1 kg, Erbsen', 'tiefkuehl'), ['peas']); assert.deepEqual(hit('Bio-Hülsenfrüchte 500 g, Rote Linsen'), ['lentils']); assert.deepEqual(hit('Dattelcherrytomaten', 'obst-und-gemuese'), ['tomatoes']); assert.deepEqual(hit('Nutella'), ['choco-spread']);
});
test('saving a leaflet twice, comparing with Aldi, and keeping prices when a store fails', () => {
  write('items.json', [{ id: 'butter', name: 'Butter', inc: 'butter', exc: '', note: '' }]);
  write('stores/aldi.json', { store: 'Aldi Süd', date: today(), error: 'www.aldi-sued.de answered 403', offers: [{ store: 'Aldi Süd', name: 'Markenbutter', note: '250 g', cat: 'kuehlung', price: .99, unitPrice: 3.96, unit: 'kg', kind: 'everyday' }] });
  const offers = [['Butter', '250 g', 1.11, null, null, today(), plus(3), 'kuehlung', null], ['Alte Butter', '250 g', 1, null, null, plus(-9), plus(-3), 'kuehlung', null]];
  edit('add-leaflet', { store: 'Edeka', offers }); edit('add-leaflet', { store: 'Edeka', offers }); const r = build();
  assert.equal(r.deals.length, 1); assert.equal(r.deals[0].base, 3.96); assert.equal(r.offers.length, 2); assert.match(r.stores[1].error, /403/); assert.equal(read(`history/${today()}.json`).offers.length, 2);
  for (const bad of [{ store: 'X', offers }, { store: 'Edeka', offers: [] }, { store: 'Edeka', offers: [['a', '', 'x']] }]) assert.throws(() => edit('add-leaflet', bad));
  assert.throws(() => edit('add-item', { id: '../x', name: 'a', word: 'b' }));
});
