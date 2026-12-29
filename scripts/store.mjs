import fs from 'node:fs';
export const DATA = process.env.SPARKORB_DATA ? new URL('file://' + process.env.SPARKORB_DATA + '/') : new URL('../public/data/', import.meta.url);
export const STORES = ['Lidl', 'Aldi Süd', 'Edeka', 'Rewe'];
export const slug = s => ({ 'Aldi Süd': 'aldi' }[s] || s.toLowerCase());
export const read = (f, d) => { try { return JSON.parse(fs.readFileSync(new URL(f, DATA), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return d; throw e; } };
// One row per line keeps the files small and the Git history readable; empty fields are left out
const tidy = (k, v) => (v === null || v === undefined || v === '' ? undefined : v);
const row = v => JSON.stringify(v, tidy);
export const write = (f, v) => {
  const u = new URL(f, DATA); fs.mkdirSync(new URL('.', u), { recursive: true });
  const list = a => (a.length ? '[\n' + a.map(row).join(',\n') + '\n]' : '[]');
  fs.writeFileSync(u, (Array.isArray(v) ? list(v) : '{\n' + Object.entries(v).filter(([, x]) => tidy('', x) !== undefined).map(([k, x]) => JSON.stringify(k) + ': ' + (Array.isArray(x) ? list(x) : row(x))).join(',\n') + '\n}') + '\n');
};
export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
