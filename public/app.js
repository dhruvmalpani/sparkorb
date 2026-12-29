import { prompt, clean, askGemini } from './leaflet.js';
const $ = i => document.getElementById(i), ST = ['Lidl', 'Aldi Süd', 'Edeka', 'Rewe'], GR = ['Vegetables', 'Dairy', 'Pantry', 'Snacks and spreads', 'Other'];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const eur = n => '€' + Number(n).toFixed(2), per = (v, u) => eur(v) + (u === 'Stk' ? ' each' : '/' + u);
const iso = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
const mem = { get(k, d) { try { return JSON.parse(localStorage.getItem('sparkorb-' + k)) ?? d; } catch { return d; } }, set(k, v) { try { v == null ? localStorage.removeItem('sparkorb-' + k) : localStorage.setItem('sparkorb-' + k, JSON.stringify(v)); } catch {} } };
const today = iso(), say = t => $('msg').textContent = t;
let items = [], latest = null, prices = [], series = [], repo = '', trip = mem.get('trip', 4), ticks = mem.get('ticks', {}), queue = mem.get('queue', []), app = mem.get('app', false), days = [];

/* ---------- data ---------- */
const load = async (f, d) => { const r = await fetch(f, { cache: 'no-cache' }); if (r.status === 404) return d; if (!r.ok) throw new Error(r.status); return r.json(); };
async function loadAll() {
  const [c, i, l, p, s, h] = await Promise.all([load('config.json', {}), load('data/items.json', []), load('data/latest.json', null), load('data/prices.json', []), load('data/series.json', []), load('data/history/index.json', [])]);
  repo = /^[\w.-]+\/[\w.-]+$/.test(c.repo) ? c.repo : ''; items = i; latest = l; prices = p; series = s; days = h;
  // Changes made on this device show at once and are dropped here when the published data contains them
  queue = queue.filter(q => Date.now() - q.at < 30 * 864e5 && !(q.action === 'add-price' && prices.some(x => x.id === q.data.id)) && !(q.action === 'add-item' && items.some(x => x.id === q.data.id)) && !(q.action === 'delete-price' && !prices.some(x => x.id === q.data.id)) && !(q.action === 'remove-item' && !items.some(x => x.id === q.data.id)));
  mem.set('queue', queue);
  for (const q of queue) apply(q);
}
function apply({ action, data }) {
  if (action === 'add-price') prices = [...prices, data]; if (action === 'delete-price') prices = prices.filter(p => p.id !== data.id);
  if (action === 'add-item') items = [...items, { id: data.id, name: data.name, group: 'Other' }]; if (action === 'remove-item') items = items.filter(i => i.id !== data.id);
}
const token = () => mem.get('token', null);
async function send(action, data) { // starts the repository's workflow, which saves the change into the data files
  const r = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/sparkorb.yml/dispatches`, { method: 'POST', headers: { authorization: 'Bearer ' + token(), accept: 'application/vnd.github+json' }, body: JSON.stringify({ ref: 'main', inputs: { action, data: data ? JSON.stringify(data) : '' } }) });
  if (!r.ok) throw new Error(r.status === 401 ? 'GitHub did not accept the token. Create a new one and connect again.' : r.status === 403 || r.status === 404 ? 'The token cannot start the workflow. Check that it covers this repository and has Actions: read and write.' : 'GitHub answered with error ' + r.status + '. Try again later.');
}
async function change(action, data) {
  if (!repo || !token()) { say('Connect this device under My items first, so the change can be saved.'); location.hash = 'items'; $('ctoken').focus(); return false; }
  try { await send(action, data); } catch (e) { say(e instanceof TypeError ? 'No connection to GitHub. The change was not saved.' : e.message); return false; }
  const q = { action, data, at: Date.now() }; queue.push(q); mem.set('queue', queue); apply(q); say('Saved. It reaches your other devices in a few minutes.'); render(); return true;
}

/* ---------- comparison ---------- */
const eff = o => (app && o.app ? { ...o, price: o.app, unitPrice: o.unitPrice && Math.round(o.unitPrice * o.app / o.price * 100) / 100, viaApp: true } : o);
function offers() {
  const cut = iso(new Date(Date.now() - 60 * 864e5));
  return [...(latest?.offers || []).filter(o => o.to >= today && items.some(i => i.id === o.item)).map(eff), ...prices.filter(p => p.date >= cut).map(p => ({ ...p, name: 'Added by you', from: p.date, own: true }))];
}
const now = id => offers().filter(o => o.item === id && o.from <= today && o.unitPrice > 0);
// A better offer that starts within a week
const soon = (id, best) => offers().filter(o => o.item === id && o.from > today && o.from <= iso(new Date(Date.now() + 7 * 864e5)) && o.unit === best.unit && o.unitPrice < best.unitPrice * .97).sort((a, b) => a.unitPrice - b.unitPrice)[0];
const until = o => (o.own ? day(o.date) : o.kind === 'everyday' ? 'everyday price' : o.open ? 'while stocks last' : 'until ' + day(o.to));
const main = l => { const c = {}; l.forEach(o => c[o.unit] = (c[o.unit] || 0) + 1); return Object.keys(c).sort((a, b) => c[b] - c[a])[0]; }; // compare like with like
const ranked = id => { const l = now(id), k = main(l); return l.filter(o => o.unit === k).sort((a, b) => a.unitPrice - b.unitPrice); };
const known = id => new Set(ranked(id).map(o => o.store)).size;
function plan() {
  const r = Object.fromEntries(items.map(i => [i.id, ranked(i.id)])); let pick = ST;
  if (trip < 4) {
    let best = -1, cost = 0;
    for (const s of trip === 1 ? ST.map(s => [s]) : ST.flatMap((a, i) => ST.slice(i + 1).map(b => [a, b]))) {
      let n = 0, c = 0; for (const i of items) { const o = r[i.id].find(o => s.includes(o.store)); if (o) { n++; c += o.unitPrice / r[i.id][0].unitPrice; } }
      if (n > best || (n === best && c < cost)) { best = n; cost = c; pick = s; }
    }
  }
  const by = Object.fromEntries(pick.map(s => [s, []])), miss = [];
  for (const i of items) { const o = r[i.id].find(o => pick.includes(o.store)); o ? by[o.store].push([i, o, r[i.id][0]]) : miss.push([i, r[i.id][0]]); }
  return { by, miss };
}
function list() {
  const { by, miss } = plan(), used = Object.keys(by).filter(s => by[s].length).sort((a, b) => by[b].length - by[a].length), n = used.reduce((a, s) => a + by[s].length, 0);
  document.querySelectorAll('#trip button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.n === trip));
  $('head').textContent = n ? `${n} of your ${items.length} items have a price now` : "This week's shop";
  $('sub').textContent = latest?.stores?.some(s => s.date) ? `Prices from ${latest.stores.filter(s => s.count).map(s => s.store).join(', ')}, last checked ${day(latest.date)}.` : 'No prices yet. Run the first check.';
  $('app').checked = app;
  $('src').innerHTML = (latest?.stores || []).map(s => `<li><strong>${s.store}</strong> <span class="soft">${s.count ? `${s.count} prices, ${day(s.date)}` : 'no prices yet'}</span>${s.error ? `<br><span class="no">Last check failed: ${esc(s.error)}${s.count ? '. Showing the earlier prices.' : ''}</span>` : ''}${s.warning ? `<br><span class="soft">${esc(s.warning)}</span>` : ''}${s.store === 'Edeka' && (!s.date || Date.now() - Date.parse(s.date) > 6 * 864e5) ? '<br><a href="#leaflet" style="color:inherit;font-weight:700">Add this week’s leaflet</a>' : ''}</li>`).join('');
  $('stores').innerHTML = used.map(s => `<div><h3>${s}<span class="soft">${by[s].length}</span></h3><ul>${by[s].map(([i, o, b]) => {
    const t = ticks[i.id] === latest?.date, w = soon(i.id, b);
    return `<li class="${t ? 'done' : ''}"><label><input type="checkbox" id="t-${esc(i.id)}" data-tick="${esc(i.id)}" ${t ? 'checked' : ''}><span><strong>${esc(i.name)}</strong><br><span class="soft">${esc(o.name)}${o.note && !o.name.includes(o.note) ? ' ' + esc(o.note) : ''}, ${until(o)}</span>${o.viaApp ? '<br><span class="tip">Only with the store’s app</span>' : ''}${w ? `<br><span class="tip">${esc(w.store)} from ${day(w.from)}: ${per(w.unitPrice, w.unit)}</span>` : ''}${o.bonus ? `<br><span class="tip">${eur(o.bonus)} Rewe bonus</span>` : ''}${o.low30 && o.price > o.low30 ? `<br><span class="soft">Was ${eur(o.low30)} in the last 30 days</span>` : ''}${known(i.id) < 2 ? '<br><span class="soft">Only price known so far</span>' : b !== o ? `<br><span class="soft">${esc(b.store)} is cheaper: ${per(b.unitPrice, b.unit)}</span>` : ''}</span><span class="pr">${eur(o.price)}<small>${per(o.unitPrice, o.unit)}</small></span></label></li>`;
  }).join('')}</ul></div>`).join('');
  $('none').hidden = !miss.length;
  const other = miss.filter(x => x[1]), none = miss.filter(x => !x[1]);
  $('none').innerHTML = `<h3>No price ${trip < 4 ? 'at these stores' : 'yet'}</h3>` + other.map(([i, b]) => `<p><strong>${esc(i.name)}</strong>: ${latest.base?.[i.id] ? `not on offer, own brand is usually about ${eur(latest.base[i.id].price)} (${per(latest.base[i.id].unitPrice, latest.base[i.id].unit)})` : `not on offer; ${esc(b.store)} has it at ${eur(b.price)}`}</p>`).join('') + (none.length ? `<p>${none.map(x => esc(x[0].name)).join(', ')}. Add a price from a receipt or leaflet under <a href="#items" style="color:inherit">My items</a>.</p>` : '');
}
function compare() {
  $('cmp').innerHTML = GR.map(g => { const l = items.filter(i => (GR.includes(i.group) ? i.group : 'Other') === g); return l.length ? `<tr class="g"><th colspan="5">${g}</th></tr>` + l.map(i => { const r = ranked(i.id), many = known(i.id) > 1; return `<tr><th>${esc(i.name)}</th>${ST.map(s => { const o = r.find(o => o.store === s); return `<td data-l="${s}" class="${many && o && o === r[0] ? 'best' : ''}">${o ? `<span><b>${per(o.unitPrice, o.unit)}</b><small>${eur(o.price)}, ${esc(o.name)}</small></span>` : ''}</td>`; }).join('')}</tr>`; }).join('') : ''; }).join('');
}

/* ---------- vegetarian deals ---------- */
const FRESH = /kuehlung|obst|bedien|angebot/, SNACK = /suess/;
// How much cheaper than the best known yardstick: the 30-day low if the store prints it, otherwise Aldi's normal price
const gain = d => (d.low30 ? 1 - d.price / d.low30 : d.base && d.unitPrice ? 1 - d.unitPrice / d.base : null);
function deals() {
  const all = (latest?.deals || []).filter(d => d.to >= today).map(eff), k = $('dkind').value, shop = $('dstore').value, q = $('dq').value.trim().toLowerCase();
  const l = all.filter(d => (!shop || d.store === shop) && (k === 'all' || (k === 'low' && gain(d) > 0) || (k === 'plant' && d.veg === 'plant') || (k === 'fresh' && FRESH.test(d.cat)) || (k === 'snack' && SNACK.test(d.cat))) && (!q || (d.name + ' ' + (d.note || '')).toLowerCase().includes(q))).sort((a, b) => (gain(b) > 0 ? gain(b) : gain(b) === null ? -.001 : -1 + gain(b)) - (gain(a) > 0 ? gain(a) : gain(a) === null ? -.001 : -1 + gain(a)));
  $('dsum').textContent = all.length ? `${all.length} vegetarian offers from ${[...new Set(all.map(d => d.store))].join(', ')}. ${all.filter(d => gain(d) > 0).length} are real savings, and those come first: cheaper than the last 30 days, or cheaper than what the item normally costs at Aldi.` : 'No current offers. Run a new check.';
  $('dlist').innerHTML = l.map(d => { const g = gain(d), pc = Math.round(Math.abs(g) * 100); return `<li><span><strong>${esc(d.name)}</strong><br><span class="soft">${esc(d.store)}${d.note ? ', ' + esc(d.note) : ''}, ${d.from > today ? 'from ' + day(d.from) : until(d)}</span></span><span class="pr">${eur(d.price)}<small>${d.unitPrice ? per(d.unitPrice, d.unit) : ''}</small></span>${d.viaApp ? '<span class="tag soft">Only with the store’s app</span>' : d.app ? `<span class="tag soft">${eur(d.app)} with the app</span>` : ''}${g > 0 ? `<span class="tag low">${d.low30 ? `${pc}% below its 30-day low of ${eur(d.low30)}` : `${pc}% cheaper than Aldi’s normal ${per(d.base, d.unit)} (${esc(d.baseName)})`}</span>` : g === 0 ? `<span class="tag soft">${d.low30 ? 'Same as its 30-day low' : 'Same as Aldi’s normal price'}</span>` : g < 0 ? `<span class="tag no">${d.low30 ? `Not a real deal: it cost ${eur(d.low30)} in the last 30 days` : `Aldi is cheaper every day: ${per(d.base, d.unit)} (${esc(d.baseName)})`}</span>` : ''}${d.doubt ? '<span class="tag soft">Price per kg did not add up. Check it in the store</span>' : ''}${d.veg === 'check' ? '<span class="tag soft">Check the ingredients: may contain meat stock, gelatine or animal rennet</span>' : ''}</li>`; }).join('') || '<li>Nothing matches. Try another filter.</li>';
}

/* ---------- history ---------- */
function points(id) {
  const m = {}; for (const r of series) if (r.item === id) { const k = r.date + r.unit; if (!m[k] || r.unitPrice < m[k].v) m[k] = { d: r.date, v: r.unitPrice, s: r.store, u: r.unit }; }
  const p = [...Object.values(m), ...prices.filter(x => x.item === id).map(x => ({ d: x.date, v: x.unitPrice, s: x.store, u: x.unit }))].sort((a, b) => a.d < b.d ? -1 : 1), u = p.at(-1)?.u; return p.filter(x => x.u === u);
}
function history() {
  const sel = $('hitem'), keep = sel.value || 'pasta'; sel.innerHTML = items.map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join(''); sel.value = items.some(i => i.id === keep) ? keep : items[0]?.id || ''; draw();
  $('checks').innerHTML = [...days].reverse().map(d => `<li><span>${day(d)} ${d.slice(0, 4)}</span><a href="data/history/${d}.json" style="color:inherit">Every price read that day</a></li>`).join('') || '<li>No checks yet.</li>';
}
function draw() {
  const p = points($('hitem').value), el = $('chart'), W = el.clientWidth; if (!W) return;
  if (!p.length) { $('hsum').textContent = 'No price saved for this item yet.'; el.innerHTML = ''; return; }
  const lo = p.reduce((a, b) => b.v < a.v ? b : a); $('hsum').textContent = `Lowest so far: ${per(lo.v, lo.u)} at ${lo.s}, ${day(lo.d)}.` + (p.length < 2 ? ' The line starts with the next check.' : '');
  const T = s => new Date(s + 'T12:00').getTime(), a = T(p[0].d), z = T(p.at(-1).d), mx = Math.max(...p.map(x => x.v)) * 1.2, X = x => a === z ? W / 2 : 64 + (T(x.d) - a) / (z - a) * (W - 128), Y = v => 220 - v / mx * 190, step = Math.max(1, Math.ceil(p.length / (W / 90)));
  el.innerHTML = [0, mx / 2, mx].map(v => `<line x1="48" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="0" y="${Y(v) + 5}" font-size="13" fill="var(--soft)">${eur(v)}</text>`).join('') + `<polyline fill="none" stroke="light-dark(#0b7a4b,#6fd6a0)" stroke-width="3" points="${p.map(x => X(x) + ',' + Y(x.v)).join(' ')}"/>` + p.map((x, i) => `<circle cx="${X(x)}" cy="${Y(x.v)}" r="5" fill="light-dark(#0b7a4b,#6fd6a0)"><title>${esc(x.s)} ${eur(x.v)}</title></circle>${(p.length - 1 - i) % step === 0 ? `<text x="${X(x)}" y="${Y(x.v) - 12}" text-anchor="middle" font-size="14" font-weight="700" fill="var(--ink)">${eur(x.v)}</text><text x="${X(x)}" y="246" text-anchor="middle" font-size="13" fill="var(--soft)">${day(x.d)}</text>` : ''}`).join('');
}

/* ---------- my items ---------- */
function mine() {
  $('ilist').innerHTML = items.map(i => `<li><strong>${esc(i.name)}</strong><button data-off="${esc(i.id)}" aria-label="Remove ${esc(i.name)}">Remove</button></li>`).join('');
  const k = $('pitem').value; $('pitem').innerHTML = items.map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join(''); if (k) $('pitem').value = k;
  $('plist').innerHTML = [...prices].sort((a, b) => a.date < b.date ? 1 : -1).map(p => `<li><span>${esc(items.find(i => i.id === p.item)?.name || p.item)}, ${esc(p.store)}, ${eur(p.price)} <span class="soft">${day(p.date)}</span></span><button data-del="${esc(p.id)}" aria-label="Delete this price">Delete</button></li>`).join('');
  const on = !!token(); $('cout').hidden = !on;
  $('cstate').textContent = !repo ? 'Run the first check on GitHub. After that, this page knows its repository and you can connect here.' : on ? 'Connected. This device can check prices and save changes.' : 'Reading works without this. To check prices and save changes from here, paste a GitHub token that covers only this repository, with Actions: read and write. It is stored only in this browser, so use your own devices.';
}

/* ---------- views and events ---------- */
const VIEWS = { list, deals, compare, history, leaflet, items: mine };
function render() {
  const h = location.hash.slice(1), v = VIEWS[h] ? h : 'list';
  for (const s of document.querySelectorAll('main>section')) s.hidden = s.id !== 'v-' + v;
  document.querySelectorAll('nav a').forEach(a => a.hash === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const on = document.querySelector('nav a[aria-current]'), bar = on.closest('nav'); bar.scrollLeft = on.offsetLeft - bar.clientWidth / 2 + on.offsetWidth / 2;
  list(); if (v !== 'list') VIEWS[v]();
}
async function published(before, minutes) { // waits until the site has been published with new data
  for (let i = 0; i < minutes * 4; i++) { await new Promise(r => setTimeout(r, 15000)); try { await loadAll(); } catch { continue; } if (latest?.at !== before) { render(); return true; } }
  return false;
}
$('check').onclick = async () => {
  if (!repo) return say('Run the first check on GitHub, as the README shows. After that this button works.');
  if (!token()) { say('Connect this device below to check prices with one tap.'); location.hash = 'items'; return; }
  $('check').disabled = true; const before = latest?.at; say('Starting the check…');
  try { await send('refresh'); say('Reading the stores. This takes a few minutes, longer when Lidl has a new leaflet.'); say(await published(before, 20) ? 'Done. Prices are up to date.' : 'Not finished yet. Reload later, or look at the Actions tab of your repository for an error.'); }
  catch (e) { say(e instanceof TypeError ? 'No connection to GitHub. Try again later.' : e.message); } finally { $('check').disabled = false; }
};

/* ---------- add a leaflet ---------- */
let found = [];
const lsay = t => $('lmsg').textContent = t, gkey = () => mem.get('gkey', null);
function leaflet() {
  if (!$('lfrom').value) { const d = new Date(), m = new Date(d); m.setDate(d.getDate() - ((d.getDay() || 7) - 1) + (d.getDay() === 0 ? 7 : 0)); const s = new Date(m); s.setDate(m.getDate() + 5); $('lfrom').value = iso(m); $('lto').value = iso(s); }
  $('gout').hidden = !gkey(); $('gstate').textContent = gkey() ? 'A key is saved on this device.' : 'Create a key for free at aistudio.google.com/apikey and paste it here. It is stored only in this browser and sent only to Google.';
}
async function* pictures(files) { // every PDF page or photo as a JPEG
  const jpeg = c => c.toDataURL('image/jpeg', .85).split(',')[1];
  for (const f of files) {
    if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
      const pdf = await import('./vendor/pdf.min.mjs'); pdf.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.mjs', document.baseURI).href;
      const doc = await pdf.getDocument({ data: await f.arrayBuffer(), wasmUrl: new URL('vendor/wasm/', document.baseURI).href, isEvalSupported: false }).promise;
      for (let n = 1; n <= doc.numPages; n++) {
        const p = await doc.getPage(n), v = p.getViewport({ scale: 1 }), c = document.createElement('canvas'), view = p.getViewport({ scale: 1600 / v.width }); c.width = view.width; c.height = view.height;
        await p.render({ canvas: c, viewport: view }).promise; yield { data: jpeg(c), of: doc.numPages }; p.cleanup();
      }
    } else { const b = await createImageBitmap(f), k = Math.min(1, 2200 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = b.width * k; c.height = b.height * k; c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); yield { data: jpeg(c), of: files.length }; }
  }
}
$('fl').onsubmit = async e => {
  e.preventDefault(); const store = $('lstore').value, from = $('lfrom').value, to = $('lto').value;
  if (!gkey()) { lsay('Save your Google key below first.'); $('gkey').focus(); return; }
  if (to < from) return lsay('The end date is before the start date.');
  $('lgo').disabled = true; $('lrev').hidden = true; $('lbar').hidden = false; found = []; let n = 0, stop = '';
  try {
    for await (const pic of pictures([...$('lfile').files])) {
      $('lbar').max = pic.of; $('lbar').value = n; lsay(`Reading page ${n + 1} of ${pic.of}…`);
      try { const rows = await askGemini({ key: gkey(), images: [{ mime: 'image/jpeg', data: pic.data }], text: prompt(store, from, to) }); found.push(...rows.map(r => clean(r, { store, from, to })).filter(Boolean)); n++; } catch (e) { stop = e instanceof TypeError ? 'No connection to Google.' : e.message; break; }
    }
  } catch { stop = 'This file could not be opened. Try the PDF again or use screenshots.'; }
  $('lbar').hidden = true; $('lgo').disabled = false;
  lsay(`${n} page${n === 1 ? '' : 's'} read, ${found.length} possible offers found.${stop ? ' Stopped: ' + stop : ''}${found.length ? ' Untick anything that looks wrong, then save.' : ''}`);
  $('lrev').hidden = !found.length;
  $('llist').innerHTML = found.map((o, i) => `<li><label><input type="checkbox" data-i="${i}" ${o.doubt ? '' : 'checked'}><span><strong>${esc(o.name)}</strong><br><span class="soft">${esc(o.note)}${o.doubt ? '. The price per kg does not add up' : ''}</span></span><b>${eur(o.price)}</b></label></li>`).join('');
};
$('lsave').onclick = async () => {
  if (!repo || !token()) { say('Connect this device below first, then come back and save.'); location.hash = 'items'; return; }
  const pick = [...$('llist').querySelectorAll('input:checked')].map(x => found[x.dataset.i]), before = latest?.at; if (!pick.length) return lsay('Tick at least one offer.');
  $('lsave').disabled = true;
  try {
    for (let i = 0; i < pick.length; i += 250) await send('add-leaflet', { store: pick[0].store, offers: pick.slice(i, i + 250).map(o => [o.name, o.note, o.price, o.app, o.old, o.from, o.to, o.cat, o.veg]) });
    $('lrev').hidden = true; $('fl').reset(); leaflet(); lsay(`Saving ${pick.length} offers. This takes about two minutes.`);
    lsay(await published(before, 8) ? 'Saved. The offers are in your list and deals.' : 'Sent, but not published yet. Reload in a few minutes.');
  } catch (e) { lsay(e instanceof TypeError ? 'No connection to GitHub. Nothing was saved.' : e.message); } finally { $('lsave').disabled = false; }
};
$('fg').onsubmit = e => { e.preventDefault(); const k = $('gkey').value.trim(); if (k) { mem.set('gkey', k); $('gkey').value = ''; lsay('Key saved on this device.'); leaflet(); } };
$('gout').onclick = () => { mem.set('gkey', null); leaflet(); };
addEventListener('hashchange', render);
$('trip').onclick = e => { const n = e.target.dataset.n; if (n) { trip = +n; mem.set('trip', trip); list(); } };
$('hitem').onchange = draw; $('dkind').onchange = $('dstore').onchange = $('dq').oninput = deals;
$('app').onchange = e => { app = e.target.checked; mem.set('app', app); render(); };
$('stores').onchange = e => { const id = e.target.dataset.tick; if (id) { e.target.checked ? ticks[id] = latest?.date : delete ticks[id]; mem.set('ticks', ticks); e.target.closest('li').classList.toggle('done', e.target.checked); } };
$('ilist').onclick = e => { const id = e.target.dataset.off; if (id) change('remove-item', { id }); };
$('plist').onclick = e => { const id = e.target.dataset.del; if (id) change('delete-price', { id }); };
$('fi').onsubmit = async e => { e.preventDefault(); if (await change('add-item', { id: 'x' + Date.now().toString(36), name: $('iname').value.trim(), word: $('iq').value.trim() })) $('fi').reset(); };
$('fp').onsubmit = async e => {
  e.preventDefault(); const num = v => parseFloat(v.replace(',', '.')), p = num($('pprice').value), s = num($('psize').value);
  if (!(p > 0) || !(s > 0)) { $('perr').textContent = 'Enter the price and pack size as numbers, such as 0,89 and 500.'; return; } $('perr').textContent = '';
  const [f, unit] = { g: [1000, 'kg'], kg: [1, 'kg'], ml: [1000, 'l'], l: [1, 'l'], Stk: [1, 'Stk'] }[$('punit').value];
  if (await change('add-price', { id: 'p' + Date.now().toString(36), item: $('pitem').value, store: $('pstore').value, price: p, unitPrice: Math.round(p / s * f * 100) / 100, unit, date: iso() })) $('pprice').value = $('psize').value = '';
};
$('fc').onsubmit = e => { e.preventDefault(); const t = $('ctoken').value.trim(); if (t) { mem.set('token', t); $('ctoken').value = ''; say('This device is connected.'); mine(); } };
$('cout').onclick = () => { mem.set('token', null); say('Disconnected.'); mine(); };
$('csv').onclick = () => {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"', rows = [['date', 'item', 'store', 'product', 'price', 'unit_price', 'unit'], ...series.map(r => [r.date, r.item, r.store, r.name, r.price, r.unitPrice, r.unit]), ...prices.map(p => [p.date, p.item, p.store, 'added by you', p.price, p.unitPrice, p.unit])];
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(q).join(',')).join('\n')], { type: 'text/csv' })); a.download = 'sparkorb-history.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
const ro = new ResizeObserver(() => { if (!$('v-history').hidden) draw(); }); ro.observe($('chart'));
loadAll().then(render, () => { $('sub').textContent = 'The saved prices could not be loaded. Reload the page.'; });
