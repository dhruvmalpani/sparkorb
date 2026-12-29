// Works out latest.json (what the page shows) and series.json (price history) from the stored readings.
import fs from 'node:fs';
import { matchItems, vegStatus, belongs } from './rules.mjs';
import { read, write, today, DATA, STORES, slug } from './store.mjs';
export function build(date = today()) {
  const items = read('items.json', []), stores = [], all = [];
  for (const store of STORES) {
    const s = read(`stores/${slug(store)}.json`, { offers: [] }), l = read(`stores/${slug(store)}-leaflet.json`, { offers: [] });
    const offers = [...s.offers, ...l.offers].filter(o => !o.to || o.to >= date);
    stores.push({ store, date: [s.date, l.date].filter(Boolean).sort().pop() || null, count: offers.length, error: s.error || '', warning: s.warning || '' });
    // Everyday prices have no end date: they count for 14 days after they were last seen
    const end = s.date ? new Date(Date.parse(s.date) + 14 * 864e5).toISOString().slice(0, 10) : date;
    all.push(...offers.map(o => ({ ...o, to: o.to || end, open: !o.to || undefined, from: o.from || s.date || date })).filter(o => o.to >= date));
  }
  const offers = matchItems(items, all.filter(o => !o.doubt)), base = {};
  // Aldi's cheapest everyday price for an item stands in for what an own brand normally costs
  for (const o of offers) if (o.store === 'Aldi Süd' && o.unitPrice && (o.kind === 'everyday' || o.old)) {
    const price = o.old || o.price, unitPrice = Math.round(o.unitPrice * price / o.price * 100) / 100; // before any reduction
    if (!(base[o.item]?.unitPrice <= unitPrice)) base[o.item] = { unitPrice, unit: o.unit, price, name: o.name };
  }
  const deals = all.filter(o => o.kind !== 'everyday').map(o => ({ ...o, veg: vegStatus(o) })).filter(o => o.veg).map(o => {
    const it = items.find(i => belongs(i, o)), b = it && base[it.id];
    return { ...o, ...(it ? { item: it.id } : {}), ...(b && b.unit === o.unit ? { base: b.unitPrice, baseName: b.name } : {}) };
  });
  write('latest.json', { date, at: new Date().toISOString(), stores, base, offers, deals });
  // One line per item, store and day: the cheapest price that was valid
  const best = {}; for (const o of offers) if (o.unitPrice && o.from <= date) { const k = o.item + o.store + o.unit; if (!(best[k]?.unitPrice <= o.unitPrice)) best[k] = { date, item: o.item, store: o.store, name: o.name, price: o.price, unitPrice: o.unitPrice, unit: o.unit }; }
  write('series.json', [...read('series.json', []).filter(r => r.date !== date), ...Object.values(best)]);
  write('history/index.json', fs.readdirSync(new URL('history/', DATA)).filter(f => /^\d{4}-/.test(f)).map(f => f.slice(0, 10)).sort());
  return { offers, deals, stores, base };
}
