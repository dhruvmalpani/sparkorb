// Reads Rewe's public offer page (allowed by rewe.de/robots.txt) and returns plain offer rows.
import { load } from 'cheerio';
export const REWE_URL = 'https://www.rewe.de/angebote/nationale-angebote/';
const num = s => (s == null ? null : parseFloat(String(s).replace(/\./g, '').replace(',', '.')));
const pad = n => String(n).padStart(2, '0');

// "2026/53" -> Monday and Saturday of that ISO week
export function weekRange(w) {
  const [y, n] = w.split('/').map(Number), jan4 = new Date(Date.UTC(y, 0, 4));
  const mon = new Date(jan4); mon.setUTCDate(4 - ((jan4.getUTCDay() || 7) - 1) + (n - 1) * 7);
  const sat = new Date(mon); sat.setUTCDate(mon.getUTCDate() + 5);
  const f = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  return [f(mon), f(sat)];
}

// Price per kg, litre or piece: printed on the page if possible, otherwise worked out from the pack size
export function unitPrice(price, text) {
  const p = text.match(/\(1 (kg|l) = ([\d.,]+) €/);
  if (p) return { unitPrice: num(p[2]), unit: p[1] };
  const m = text.match(/je (?:(\d+) x )?([\d.,]+)[\s-]*(kg|g|ml|l)\b/i);
  if (m) {
    const kg = { kg: 1, g: .001, l: 1, ml: .001 }[m[3].toLowerCase()], size = (m[1] ? +m[1] : 1) * num(m[2]) * kg;
    return { unitPrice: Math.round(price / size * 100) / 100, unit: /l$/i.test(m[3]) ? 'l' : 'kg' };
  }
  const st = text.match(/je (?:(\d+) )?St\b/);
  return st ? { unitPrice: Math.round(price / (+st[1] || 1) * 100) / 100, unit: 'Stk' } : { unitPrice: null, unit: '' };
}

export function parseRewe(html) {
  const $ = load(html), seen = new Map();
  $('.sos-offer').each((_, el) => {
    const e = $(el), name = e.find('.cor-offer-information__title').text().replace(/\s+/g, ' ').trim();
    const old = e.find('s').first().text().match(/([\d.,]+) ?€/);
    const cur = e.find('.cor-offer-price-arrow__new, .cor-offer-price__tag-price').first().text().match(/([\d.]*,\d\d|\d+) ?€/), week = e.attr('data-offer-week');
    if (!name || !cur || !week) return;
    const note = e.find('.cor-offer-information__additional').text().replace(/\s+/g, ' ').trim(), price = num(cur[1]);
    const low = e.find('.cor-offer-information__cross-out-legal-text').text().match(/30 Tage: ([\d.,]+) ?€/);
    const bonus = e.find('.cor-loyalty-badge').text().match(/([\d.,]+) ?€/), [from, to] = weekRange(week);
    const key = (e.attr('data-offer-nan') || name) + name, cat = e.attr('data-category');
    const prev = seen.get(key);
    if (prev) { if (/bonus|top|thema/.test(prev.cat)) prev.cat = cat; return; } // the same offer appears in several sections
    seen.set(key, { store: 'Rewe', name, note, cat, price, old: old ? num(old[1]) : null, low30: low ? num(low[1]) : null, bonus: bonus ? num(bonus[1]) : null, ...unitPrice(price, note), from, to });
  });
  return [...seen.values()];
}
