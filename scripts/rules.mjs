// Which offers belong to which of your items, and which offers suit a vegetarian kitchen.
const rx = {}, re = s => rx[s] ||= new RegExp(s, 'i');
export const belongs = (it, o) => re(it.inc).test(o.name) && !(it.exc && re(it.exc).test(o.name)) && !(it.note && !re(it.note).test(`${o.name} ${o.note || ''} ${o.cat || ''}`));
export function matchItems(items, offers) {
  const ok = offers.map(o => ({ ...o, veg: vegStatus(o) })).filter(o => o.veg);
  return items.flatMap(it => ok.filter(o => belongs(it, o)).map(o => ({ item: it.id, ...o })));
}
const PLANT = /vegan|veggie|vegetar|pflanzlich|plant[- ]?based|green force|tofu/i;
const MEAT = /salami|schinken|wurst|würst|wiener|mett\b|hähnchen|hühn|chicken|geflügel|pute|truthahn|ente\b|gans\b|garnele|shrimp|lachs|thunfisch|fisch|hering|forelle|matjes|sardine|sardelle|anchov|muschel|burger\b|patties|frikadell|gulasch|chorizo|aufschnitt|speck|bacon|rind(?!e\b)|schwein|kalb|lamm|wildschwein|steak|schnitzel|braten\b|hack|kassler|leber|kaviar|döner|cevapcici|roulade|bolognese|carbonara|carne|nduja|prosciutto|serrano|wilhelm brandenburg|meine metzgerei|metzgerfrisch|fruchtgummi|gummibär|gelatine|marshmallow/i;
const CHECK = /eintopf|suppe|ramen|gruy[eè]re|parmes|parmig|grana|pecorino|manchego|sauce|salat|lakritz|pizza|ravioli|tortell|girasoli|pesto/i;
const NOFOOD = /drogerie|tier|freizeit|haushalt|bier|wein|spirituosen|fleisch-fisch|kein-lebensmittel/;
const DRINK = /vol\.|wodka|whisk|sekt\b|wein\b|likör|bier\b|pils|beer\b|prosecco|champagner/i;
const HOME = /papier|duschgel|shampoo|gel\b|einlagen|waschmittel|reiniger|zahnpasta/i;
export function vegStatus(o) {
  const t = o.name + ' ' + (o.note || '');
  if (NOFOOD.test(o.cat || '') || HOME.test(o.name) || (DRINK.test(t) && !/alkoholfrei/i.test(t))) return null;
  if (o.veg === 'plant' || o.veg === 'ok') return o.veg; // the store itself labels it vegan or vegetarian
  if (PLANT.test(t)) return 'plant';
  if (MEAT.test(t)) return null;
  if (o.veg === 'check') return 'check';
  return CHECK.test(o.name) && !/obst-und-gemuese|angebot/.test(o.cat || '') ? 'check' : 'ok';
}
