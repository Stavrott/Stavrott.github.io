// Recherche d'aliments. Deux sources :
// - la table Ciqual (Anses), embarquée : aliments bruts et plats courants, hors ligne ;
// - Open Food Facts : produits de marque. Le mot cherché part chez eux, donc
//   seulement sur un appui, jamais à la frappe (ils bloquent au-delà de 10 par minute).
// Un aliment : { nom, marque?, cal, p, g, l }, pour 100 g.

const OFF = 'https://search.openfoodfacts.org';

export const normalise = s => String(s).toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const _mots = s => normalise(s).split(/[^a-z0-9%]+/).filter(Boolean);
// « pâtes » garde son s, sinon la recherche tombe sur les pâtés.
const _singulier = m => m.length > 3 && m !== 'pates' ? m.replace(/[sx]$/, '') : m;
const _VIDES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'au', 'aux', 'et', 'en', 'un', 'une', 'd', 'l', 'a']);
// Précisions qui ne doivent pas faire reculer un aliment courant, et « cuit »
// juste après « cru » : on pèse l'un ou l'autre.
const _PRECISIONS = /, (sans sel ajoute|chair (sans|et) peau|viande(?= ))|\(aliment moyen\)/g;
const _poids = n => n.replace(_PRECISIONS, '').length / 100 + (_RARE.test(n) ? 3 : 0) - (/\b(cuit|grill|roti)/.test(n) ? 0.1 : 0);
const _RARE = /poudre|deshydrat|martinique|guadeloupe|reunion|infantile|bebe|preemballe|moulu|^the, feuille/;

// Quantités courantes, en grammes, pour qui ne pèse pas. La première est proposée
// d'office. Des ordres de grandeur : les grammes restent modifiables. La première
// ligne qui correspond au nom l'emporte ; null : rien à proposer.
const _TASSES = [['Tasse', 150], ['Mug', 250], ['Petite tasse', 50]];
const _VERRES = [['Verre', 200], ['Canette', 330], ['Petit verre', 100]];
const _PORTIONS = [
  [/farci|poudre|moulu|feuille|deshydrat|concentre|seche\b|infantile|bebe/, null],
  [/^cafe expresso/, [['Petite tasse', 50], ['Double', 100]]],
  [/^(cafe|chicoree|the|infusion|tisane)\b.*(pret|infuse)/, _TASSES],
  [/^sucre\b/, [['Morceau', 5], ['Cuillère à soupe', 15]]],
  [/^(miel|confiture)\b/, [['Cuillère à café', 10], ['Cuillère à soupe', 20]]],
  [/^huile\b/, [['Cuillère à soupe', 10], ['Cuillère à café', 5]]],
  [/^beurre\b/, [['Noisette', 5], ['Cuillère à soupe', 15]]],
  [/^lait (entier|ecreme|demi)/, [['Verre', 200], ['Bol', 250], ['Nuage', 20]]],
  [/^biere\b|^panache/, [['Demi', 250], ['Canette', 330], ['Pinte', 500]]],
  [/^vin (?!cuisine)/, [['Verre', 125]]],
  [/^(jus|nectar|cola|limonade|boisson)\b/, _VERRES],
  [/^oeuf, blanc/, [['Blanc', 33]]],
  [/^oeuf, jaune/, [['Jaune', 18]]],
  [/^oeuf (cru|dur|poche|a la coque|au plat|brouille)/, [['Œuf', 50]]],
  [/^banane, .*crue/, [['Banane', 120]]],
  [/^pomme\b(?! de terre).*cru/, [['Pomme', 150]]],
  [/^poire\b.*cru/, [['Poire', 150]]],
  [/^orange\b.*cru/, [['Orange', 150]]],
  [/^peche\b.*cru/, [['Pêche', 130]]],
  [/^clementine/, [['Clémentine', 60]]],
  [/^kiwi/, [['Kiwi', 75]]],
  [/^abricot, .*cru/, [['Abricot', 45]]],
  [/^avocat/, [['Demi', 75], ['Entier', 150]]],
  [/^tomate cerise/, [['Tomate cerise', 15]]],
  [/^tomate\b.*crue/, [['Tomate', 120]]],
  [/^carotte, crue/, [['Carotte', 100]]],
  [/^(amande|noix|cacahuete)\b/, [['Poignée', 30]]],
  [/^jambon (cuit|cru|sec)/, [['Tranche', 40]]],
  [/^boeuf, steak hache.* cuit/, [['Steak', 100]]],
  [/^boeuf, steak hache/, [['Steak', 125]]],
  [/^nuggets/, [['Nugget', 20]]],
  [/^merguez|^chipolata/, [['Pièce', 55]]],
  [/^biscotte/, [['Biscotte', 10]]],
  [/^madeleine/, [['Madeleine', 25]]],
  [/^(compote|creme dessert)\b/, [['Pot', 100]]],
  [/^pate a tartiner|^mayonnaise|^ketchup/, [['Cuillère à soupe', 15], ['Cuillère à café', 5]]],
  [/^croissant (?!au)|^croissant, |^pain (au chocolat|aux raisins|pour burger)/, [['Pièce', 60]]],
  [/^pain (?!perdu|pita|bagel|panini|au lait|d'epices)/, [['Tranche', 30], ['Demi-baguette', 125]]],
  [/^yaourt\b/, [['Pot', 125]]],
  [/^fromage blanc/, [['Pot', 100], ['Cuillère à soupe', 30]]],
  [/^fromage (?!de tete)/, [['Portion', 30]]],
  [/^chocolat\b.*tablette/, [['Carré', 5], ['Rangée', 20]]],
];
const _portions = n => _PORTIONS.find(([motif]) => motif.test(n))?.[1]?.map(([nom, g]) => ({ nom, g })) ?? [];

let _table = null;
export function chargerCiqual() {
  _table ??= fetch('/data/ciqual.json').then(r => {
    if (!r.ok) throw new Error('ciqual');
    return r.json();
  }).then(lignes => lignes.map(([nom, cal, p, g, l]) => ({ nom, cal, p, g, l, mots: _mots(nom), portions: _portions(normalise(nom)), poids: _poids(normalise(nom)) })))
    .catch(e => { _table = null; throw e; });
  return _table;
}

// Tous les mots cherchés doivent commencer un mot du nom. En tête : les noms
// qui commencent par la recherche, puis les plus courts.
export function chercherDans(table, texte, max = 12) {
  let cherches = _mots(texte).filter(m => !_VIDES.has(m)).map(_singulier);
  // On dit « blanc de poulet », la table dit « filet ».
  if (cherches.includes('poulet') || cherches.includes('dinde')) cherches = cherches.map(m => m === 'blanc' ? 'filet' : m);
  if (!cherches.length || cherches.join('').length < 2) return [];
  const trouves = [];
  for (const a of table) {
    let points = a.poids, ok = true;
    for (const c of cherches) {
      const i = a.mots.findIndex(m => m.startsWith(c));
      if (i < 0) { ok = false; break; }
      points += Math.min(i, 5) + (_singulier(a.mots[i]) === c ? 0 : 4);
    }
    if (ok) trouves.push([points, a]);
  }
  return trouves.sort((x, y) => x[0] - y[0]).slice(0, max).map(([, a]) => a);
}

const _positif = v => { const n = parseFloat(v); return n >= 0 ? n : null; };

// Ce sont des fiches remplies par des volontaires : sans énergie ni macros
// plausibles pour 100 g, la fiche est écartée.
export function lireProduit(h) {
  const n = h?.nutriments ?? {};
  const kj = _positif(n['energy-kj_100g']);
  const cal = _positif(n['energy-kcal_100g']) ?? (kj === null ? null : kj / 4.184);
  const p = _positif(n.proteins_100g), g = _positif(n.carbohydrates_100g), l = _positif(n.fat_100g);
  // Le poids du paquet en fin de nom (« 4x100g ») se confondrait avec la quantité mangée.
  const nom = [h?.product_name_fr, h?.product_name].find(x => typeof x === 'string' && x.trim())
    ?.trim().replace(/^(.*?\S)[\s,-]+(?:\d+\s?x\s?)?\d+(?:[.,]\d+)?\s?(?:g|gr|kg|ml|cl|l)$/i, '$1');
  if (!nom || [cal, p, g, l].includes(null) || cal > 950 || p + g + l > 105) return null;
  // Les marques arrivent sous la forme ["xx:Yoplait"].
  const marque = String([h.brands].flat()[0] ?? '').replace(/^[a-z]{2}:/, '').trim();
  return { nom, marque: normalise(nom).includes(normalise(marque)) ? '' : marque, cal, p, g, l };
}

const _lireOff = url => fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000) });

// Produit d'un code-barres : { aliment, nom, portion }. `aliment` est null si la
// fiche n'existe pas ou n'a pas toutes ses valeurs ; `portion` en grammes, si connue.
export async function produitParCode(code) {
  const r = await _lireOff(`${OFF}/document/${encodeURIComponent(code)}`);
  if (r.status === 404) return { aliment: null, nom: '', portion: null };
  if (!r.ok) throw new Error(`Open Food Facts ${r.status}`);
  const d = await r.json();
  // Ici le nom est rangé par langue, alors que la recherche rend un texte.
  const n = d.product_name;
  const nom = (typeof n === 'string' ? n : n?.fr || n?.main || n?.en) || '';
  const portion = _positif(d.serving_quantity);
  return { aliment: lireProduit({ ...d, product_name_fr: null, product_name: nom }), nom, portion: portion > 0 && portion <= 1000 ? portion : null };
}

export async function chercherProduits(texte, max = 12) {
  // Seulement des lettres et des chiffres : le reste est de la syntaxe pour leur moteur.
  const q = texte.toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, ' ').trim();
  if (!q) return [];
  const url = `${OFF}/search?${new URLSearchParams({ q: `${q} countries:"en:france"`, langs: 'fr,en', page_size: 30, fields: 'product_name,product_name_fr,brands,nutriments' })}`;
  const r = await _lireOff(url);
  if (!r.ok) throw new Error(`Open Food Facts ${r.status}`);
  const vus = new Set();
  return ((await r.json()).hits ?? []).map(lireProduit).filter(a => {
    const cle = a && normalise(`${a.nom}|${a.marque}`);
    return a && !vus.has(cle) && vus.add(cle);
  }).slice(0, max);
}

// Total d'une liste de { aliment, grammes }.
export function totalAliments(choisis) {
  const t = { cal: 0, p: 0, g: 0, l: 0 };
  for (const { aliment, grammes } of choisis) for (const k in t) t[k] += aliment[k] * grammes / 100;
  return t;
}

// « Poulet, filet sans peau grillé » et « Riz blanc, cuit » → « Poulet, riz blanc »
export function nomDuRepas(choisis) {
  const noms = [...new Set(choisis.map(c => c.aliment.nom.split(/[,(]/)[0].trim() || c.aliment.nom))];
  return noms.map((n, i) => i ? n[0].toLowerCase() + n.slice(1) : n).join(', ').slice(0, 80);
}
