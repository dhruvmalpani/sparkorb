// Reads Aldi Süd's public product pages (allowed by aldi-sued.de/robots.txt): everyday prices and offers.
import { load } from 'cheerio';
import { packPrice } from '../public/leaflet.js';
const BASE = 'https://www.aldi-sued.de/produkte/';
// [page, category used by the filters]. Add a line here to read another category.
export const PAGES = [
  ['milchprodukte-eier/butter-margarine/k/1588161425467099', 'kuehlung'], ['milchprodukte-eier/naturjoghurt-skyr/k/1588161425467097', 'kuehlung'],
  ['milchprodukte-eier/sahne-schmand-creme-fraiche/k/1588161425467098', 'kuehlung'], ['kaese/schnittkaese/k/1588161425467084', 'kuehlung'],
  ['kaese/weichkaese/k/1588161425467085', 'kuehlung'], ['kaese/frischkaese/k/1588161425467086', 'kuehlung'], ['kaese/feta-hirtenkaese/k/1588161425467087', 'kuehlung'],
  ['kaese/hartkaese-stueckkaese/k/1588161425467088', 'kuehlung'], ['kaese/mozzarella/k/1588161425467089', 'kuehlung'], ['kaese/reibekaese/k/1588161425467091', 'kuehlung'],
  ['vegetarisch-vegan/tofu-falafel-gemuesebaellchen/k/1588161425467046', 'kuehlung'], ['vegetarisch-vegan/aufstriche/k/1588161425467044', 'kochen-und-backen'],
  ['nudeln-reis-huelsenfruechte/nudeln-pasta/k/1588161425467116', 'kochen-und-backen'], ['nudeln-reis-huelsenfruechte/huelsenfruechte-getreide/k/1588161425467120', 'kochen-und-backen'],
  ['saucen-oele-gewuerze/saucen-fertigsaucen/k/1588161425467122', 'kochen-und-backen'], ['saucen-oele-gewuerze/mayonnaise-ketchup-remoulade/k/1588161425467130', 'kochen-und-backen'],
  ['saucen-oele-gewuerze/essig-oel/k/1588161425467129', 'kochen-und-backen'], ['konserven-fertiggerichte/gemuesekonserven/k/1588161425467137', 'kochen-und-backen'],
  ['tiefkuehlung/tk-gemuese/k/1588161425467150', 'tiefkuehl'], ['backwaren-aufstriche-cerealien/toastbrot/k/1588161425467103', 'brot'],
  ['backwaren-aufstriche-cerealien/herzhafter-brotaufstrich/k/1588161425467110', 'kochen-und-backen'], ['backwaren-aufstriche-cerealien/nuss-schokocreme/k/1588161425467113', 'fruehstueck'],
  ['suessigkeiten-salzige-snacks/chips-knabbereien/k/1588161425467172', 'suesses-und-salziges'],
  ['wochenangebote/frischeprodukte-im-angebot/k/1588161427299187', 'angebot'], ['wochenangebote/markenprodukte-im-angebot/k/1588161427299189', 'angebot'], ['wochenangebote/eigenmarken-im-angebot/k/1588161427299188', 'angebot']
];
const num = s => { const m = String(s || '').match(/(\d[\d.]*,\d\d|\d+)\s*€/); return m ? parseFloat(m[1].replace(/\./g, '').replace(',', '.')) : null; };

export function parseAldi(html, cat) {
  const $ = load(html), rows = [], t = (e, s) => e.find(s).first().text().replace(/\s+/g, ' ').trim();
  $('.product-grid [data-test="product-tile"]').each((_, el) => {
    const e = $(el), price = num(t(e, '.base-price__regular')), brand = t(e, '[data-test="product-tile__brandname"]'), title = t(e, '[data-test="product-tile__name"]');
    if (!price || !title) return;
    const badges = e.find('[data-test="product-tile__badges"] .base-label').map((_, b) => $(b).text().trim()).get();
    const cmp = t(e, '[data-test="product-tile__comparison-price"]').match(/([\d.,]+)\s*€\s*\/\s*([\d.,]*)\s*(kg|g|l|ml|St[a-zü]*)/i), old = num(t(e, '.base-price__was-price'));
    const since = t(e, '[data-test="product-tile__on-sale-label"]').match(/(\d\d)\.(\d\d)\.(\d{4})/);
    let unitPrice = null, unit = '';
    if (cmp) { const per = parseFloat((cmp[2] || '1').replace(',', '.')), u = cmp[3].toLowerCase(), f = { kg: 1, l: 1, g: 1000, ml: 1000 }[u] || 1; unitPrice = Math.round(num(cmp[1] + ' €') * f / per * 100) / 100; unit = /^(kg|g)$/.test(u) ? 'kg' : /^(l|ml)$/.test(u) ? 'l' : 'Stk'; }
    const loose = t(e, '.base-price__interval').match(/1 (kg|l)/);
    if (!unitPrice && loose) { unitPrice = price; unit = loose[1]; }
    if (!unitPrice) ({ unitPrice, unit } = packPrice(price, title));
    const own = brand && !title.toLowerCase().includes(brand.toLowerCase()) ? brand + ' ' : '';
    rows.push({ store: 'Aldi Süd', name: own + title, note: t(e, '[data-test="product-tile__unit-of-measurement"]'), cat, price, old, low30: null, bonus: null, unitPrice, unit,
      from: since ? `${since[3]}-${since[2]}-${since[1]}` : null, to: null, kind: since || old ? 'offer' : 'everyday', ...(badges.includes('Vegan') ? { veg: 'plant' } : badges.includes('Vegetarisch') ? { veg: 'ok' } : {}), key: (e.find('a').attr('href') || '').match(/(\d{10,})$/)?.[1] });
  });
  const last = Math.max(1, ...$('a[href*="page="]').map((_, a) => +($(a).attr('href').match(/[?&]page=(\d+)/)?.[1] || 1)).get());
  return { rows, last };
}

export async function readAldi(get) {
  const seen = new Map(), failed = [];
  for (const [path, cat] of PAGES) try {
    for (let p = 1, last = 1; p <= Math.min(last, 12); p++) {
      const r = parseAldi(await get(BASE + path + (p > 1 ? '?page=' + p : '')), cat); last = Math.max(last, r.last);
      for (const o of r.rows) { const k = o.key || o.name; if (!seen.has(k)) seen.set(k, o); }
    }
  } catch (e) { if (!seen.size && failed.length > 2) throw e; failed.push(path.split('/k/')[0]); }
  if (seen.size < 100) throw new Error(`Only ${seen.size} products were found, so the pages have probably changed`);
  return { offers: [...seen.values()].map(({ key, ...o }) => o), warning: failed.length ? 'Not read this time: ' + failed.join(', ') : '' };
}
