// Finds Lidl's current leaflets, then reads each food page once with Gemini. Pages already read are remembered.
import { askGemini, clean, prompt } from '../public/leaflet.js';
export const LIST = 'https://www.lidl.de/c/online-prospekte/s10005610';
export const findLeaflets = html => [...new Set(html.match(/aktionsprospekt-\d\d-\d\d-\d{4}-\d\d-\d\d-\d{4}-[0-9a-f]+/g) || [])];
const FOOD = /obst|gemüse|salat|kräuter|käse|butter|joghurt|milch|frische|lebensmittel|kühltheke|kühlregal|zutaten|snack|knabber|nudel|pasta|pizza|brot|backwaren|dessert|süß|öl\b|äpfel|tomaten|margarine|gnocchi|reis\b|marken-angebote|marmelade|sauce/i;
const OTHER = /reise|kreuzfahrt|fernreise|kleidung|bekleidung|matratze|möbel|heimtextil|werkzeug|onlineshop|karriere|mobilfunk|fotoprodukt|kinderbuch|kochgeschirr/i;
// Skip pages Lidl itself describes as something other than food; read a page when in doubt
export const isFood = p => p.pageType !== 'cover' && !!p.zoom && (FOOD.test(p.altText || '') || !(p.altText || '').trim()) && !OTHER.test(p.altText || '');
const pageId = p => p.zoom.split('/').pop();

export async function readLidl({ text, image, key, model, today, cache = {}, log = console.log, ask = askGemini }) {
  if (!key) throw new Error('No Google key yet, so the leaflet can’t be read');
  const slugs = findLeaflets(await text(LIST)); if (!slugs.length) throw new Error('No leaflet was found on the Lidl page');
  const next = {}, offers = [], todo = []; let warning = '', read = 0, total = 0;
  const soon = new Date(Date.parse(today) + 7 * 864e5).toISOString().slice(0, 10);
  for (const slug of slugs) {
    const f = JSON.parse(await text('https://endpoints.leaflets.schwarz/v4/flyer?flyer_identifier=' + slug)).flyer, ctx = { store: 'Lidl', from: f.offerStartDate, to: f.offerEndDate };
    if (!(ctx.to >= today && ctx.from <= soon)) continue;
    for (const p of f.pages.filter(isFood)) { total++; todo.push({ p, ctx, id: pageId(p) }); }
  }
  for (const ctx of [...new Set(todo.map(t => t.ctx))]) {
    const mine = todo.filter(t => t.ctx === ctx), fresh = mine.filter(t => !cache[t.id]);
    for (const t of mine) if (cache[t.id]) { next[t.id] = cache[t.id]; read++; }
    // One page per question keeps each answer tied to its page
    for (const t of fresh) {
      if (warning) break;
      try {
        const rows = await ask({ key, model, images: [{ mime: 'image/jpeg', data: await image(t.p.zoom) }], text: prompt('Lidl', ctx.from, ctx.to) });
        next[t.id] = rows.map(r => clean(r, ctx)).filter(Boolean); read++; log(`Lidl page ${t.p.number}: ${next[t.id].length} offers`);
      } catch (e) { warning = `${read} of ${total} leaflet pages read. ${e.message}`; }
    }
  }
  const seen = new Set();
  for (const o of Object.values(next).flat()) { const k = o.name + o.price + o.from; if (!seen.has(k)) { seen.add(k); offers.push(o); } }
  if (!offers.length) throw new Error(warning || 'No offers were found in the leaflet');
  return { offers, warning, cache: next };
}
