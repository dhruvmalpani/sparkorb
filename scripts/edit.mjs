// Handles the changes sent by the page. Everything is checked before it is written.
import { read, write, today, STORES, slug } from './store.mjs';
import { CATS, packPrice } from '../public/leaflet.js';
const text = (v, max) => { const s = String(v ?? '').trim(); if (!s || s.length > max) throw new Error('A text field is empty or too long'); return s; };
const pos = v => { const n = Number(v); if (!(n > 0 && n < 10000)) throw new Error('A number is missing or out of range'); return n; };
const id = v => { const s = String(v); if (!/^[a-z0-9-]{1,40}$/.test(s)) throw new Error('Bad id'); return s; };
const day = v => { if (!/^\d{4}-\d\d-\d\d$/.test(v || '') || isNaN(Date.parse(v))) throw new Error('Bad date'); return v; };
const shop = v => { if (!STORES.includes(v)) throw new Error('Unknown store'); return v; };
export function edit(action, d) {
  const items = read('items.json', []), prices = read('prices.json', []);
  if (action === 'add-price') {
    if (!['kg', 'l', 'Stk'].includes(d.unit) || !items.some(i => i.id === d.item)) throw new Error('Unknown item or unit');
    if (!prices.some(p => p.id === d.id)) prices.push({ id: id(d.id), item: d.item, store: shop(d.store), price: pos(d.price), unitPrice: pos(d.unitPrice), unit: d.unit, date: day(d.date) });
    write('prices.json', prices);
  } else if (action === 'delete-price') write('prices.json', prices.filter(p => p.id !== d.id));
  else if (action === 'add-item') {
    const q = text(d.word, 40).toLowerCase();
    if (!items.some(i => i.id === d.id)) items.push({ id: id(d.id), name: text(d.name, 40), group: 'Other', inc: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), exc: '', note: '' });
    write('items.json', items);
  } else if (action === 'remove-item') write('items.json', items.filter(i => i.id !== d.id));
  else if (action === 'add-leaflet') {
    const store = shop(d.store), f = `stores/${slug(store)}-leaflet.json`, old = read(f, { offers: [] }), key = o => o.name + '|' + o.price + '|' + o.from;
    if (!Array.isArray(d.offers) || !d.offers.length || d.offers.length > 400) throw new Error('The leaflet has no offers or too many');
    // Rows arrive as short lists: [name, pack, price, app price, old price, from, to, category, veg]
    const rows = d.offers.map(([name, pack, price, app, was, from, to, cat, veg]) => ({ store, name: text(name, 90), note: String(pack || '').slice(0, 40), cat: CATS.includes(cat) ? cat : 'kochen-und-backen', price: pos(price), app: app ? pos(app) : null, old: was ? pos(was) : null, ...packPrice(price, pack), from: day(from), to: day(to), kind: 'offer', veg: veg === 'check' ? 'check' : null }));
    const all = new Map([...old.offers.filter(o => o.to >= today()), ...rows].map(o => [key(o), o]));
    write(f, { store, date: today(), at: new Date().toISOString(), offers: [...all.values()] });
    const h = `history/${today()}.json`, prev = read(h, { date: today(), offers: [] }), had = new Set(prev.offers.map(o => o.store + key(o)));
    write(h, { date: today(), offers: [...prev.offers, ...rows.filter(o => !had.has(o.store + key(o)))] });
  } else throw new Error('Unknown action');
  console.log('Done:', action);
}
