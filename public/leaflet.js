// Reads leaflet pages (pictures) with Google's Gemini API. Used by the GitHub job for Lidl and by the page for Edeka.
export const MODEL = 'gemini-3.5-flash-lite';
export const CATS = ['obst-und-gemuese', 'kuehlung', 'tiefkuehl', 'brot', 'kochen-und-backen', 'suesses-und-salziges', 'getraenke', 'fleisch-fisch', 'kein-lebensmittel'];
const round = n => Math.round(n * 100) / 100;

// "500 g", "3 x 0,25 l", "4 Stück", "Gouda 1 kg" -> price per kg, litre or piece
export function packPrice(price, text) {
  const s = String(text || ''), m = s.match(/(?:(\d+)\s*x\s*)?(\d+(?:[.,]\d+)?)(?:\/[\d.,/]+)?\s*-?(kg|g|ml|cl|l)(?![a-zäöü])/i);
  if (m) { const u = m[3].toLowerCase(), size = (m[1] ? +m[1] : 1) * parseFloat(m[2].replace(',', '.')) * { kg: 1, g: .001, l: 1, cl: .01, ml: .001 }[u]; if (size > 0) return { unitPrice: round(price / size), unit: /l$/.test(u) ? 'l' : 'kg' }; }
  const st = s.match(/(?:(\d+)\s*(?:er[- ]?pack\w*|x)?\s*)?-?(?:Stück|Stk|St\.|Bund|Kopf)/i);
  return st ? { unitPrice: round(price / (+st[1] || 1)), unit: 'Stk' } : { unitPrice: null, unit: '' };
}

export const prompt = (store, from, to) => `These are pages of a ${store} supermarket leaflet in Germany. The leaflet is valid from ${from} to ${to}.
List every food or drink offer that has a printed price. Copy only what is printed; never guess or work out a price. Leave out meat, fish, alcohol, plants, household goods and anything without its own price.
For each offer:
- name: brand and product as printed, in German
- pack: the pack size the price is for, such as "400 g", "3 x 0,25 l", "4 Stück". If the price is marked kg-Preis write "1 kg"; for 100-g-Preis write "100 g". If several sizes are printed, use the first.
- price: the price anyone pays, in euros. If only a price with the store's app or card is printed, use the printed Normalpreis here.
- app_price: the price with the app or card (Lidl Plus, Edeka App), if printed, else null
- old_price: the crossed-out price or UVP, if printed, else null
- per_unit: the printed price per kg or litre that belongs to price, else null
- from, to: YYYY-MM-DD, only if the page or the offer prints other days than the leaflet, else null
- category: one of ${CATS.join(', ')}
- vegetarian: "yes", "no", or "check" when it may contain gelatine, meat stock or animal rennet`;

const N = { type: 'NUMBER', nullable: true }, S = { type: 'STRING' }, SN = { type: 'STRING', nullable: true };
export const SCHEMA = { type: 'ARRAY', items: { type: 'OBJECT', required: ['name', 'pack', 'price', 'category', 'vegetarian'], properties: { name: S, pack: S, price: { type: 'NUMBER' }, app_price: N, old_price: N, per_unit: N, from: SN, to: SN, category: { type: 'STRING', enum: CATS }, vegetarian: { type: 'STRING', enum: ['yes', 'no', 'check'] } } } };

// Checks one row from the reader and turns it into an offer; returns null when it can't be right
export function clean(r, { store, from, to }) {
  const n = v => (typeof v === 'number' && v >= .05 && v < 200 ? round(v) : null), price = n(r?.price), name = String(r?.name || '').replace(/\s+/g, ' ').trim().slice(0, 90), pack = String(r?.pack || '').trim().slice(0, 40);
  if (!price || !name || r.vegetarian === 'no' || ['fleisch-fisch', 'kein-lebensmittel'].includes(r.category)) return null;
  const d = (v, x) => (/^\d{4}-\d\d-\d\d$/.test(v || '') && v >= from && v <= to ? v : x), app = n(r.app_price), old = n(r.old_price), u = packPrice(price, pack), said = n(r.per_unit);
  // The printed price per kg or litre must fit the price and pack, otherwise one of the three was misread
  const doubt = !!(said && u.unitPrice && u.unit !== 'Stk' && Math.abs(said / u.unitPrice - 1) > .1);
  return { store, name, note: pack, cat: CATS.includes(r.category) ? r.category : 'kochen-und-backen', price, app: app && app < price ? app : null, old: old && old > price ? old : null, low30: null, bonus: null, ...u, from: d(r.from, from), to: d(r.to, to), kind: 'offer', veg: r.vegetarian === 'check' ? 'check' : null, ...(doubt ? { doubt: true } : {}) };
}

// images: [{ mime, data }] with data in base64. Returns the raw rows.
export async function askGemini({ key, images, text, model = MODEL, tries = 4, wait = ms => new Promise(r => setTimeout(r, ms)), get = fetch }) {
  const body = JSON.stringify({ contents: [{ parts: [...images.map(i => ({ inline_data: { mime_type: i.mime, data: i.data } })), { text }] }], generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA } });
  for (let n = 1; ; n++) {
    const r = await get(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body });
    const j = await r.json().catch(() => ({}));
    if (r.ok) {
      const c = j.candidates?.[0], t = (c?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
      if (c?.finishReason && c.finishReason !== 'STOP') throw new Error(`Google stopped reading early (${c.finishReason})`);
      const rows = JSON.parse(t); if (!Array.isArray(rows)) throw new Error('Google sent an unexpected answer'); return rows;
    }
    const msg = j.error?.message || '';
    if ((r.status === 429 || r.status >= 500) && n < tries && !/per ?day/i.test(JSON.stringify(j))) { const s = JSON.stringify(j).match(/"retryDelay":"(\d+)/); await wait((s ? +s[1] + 1 : 15 * n) * 1000); continue; }
    if (r.status === 429) throw new Error("Google's free limit is used up for now. Try again tomorrow.");
    if (r.status === 400 && /api key/i.test(msg) || r.status === 401 || r.status === 403) throw new Error('Google did not accept the key.');
    throw new Error(`Google answered ${r.status}${msg ? ': ' + msg.slice(0, 140) : ''}`);
  }
}
