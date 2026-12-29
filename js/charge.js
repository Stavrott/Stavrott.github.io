// ── Dessin de la charge : disques sur la barre, goupille sur la pile ────
// Le dessin suit la charge saisie. La salle (barre, disques, crans des
// machines) se règle une fois, sur l'appareil.

import { currentUser } from './auth.js';
import { lsGet, lsSet } from './utils.js';

export const DISQUES = [25, 20, 15, 10, 5, 2.5, 1.25];
const DEFAUT = { barre: 20, disques: DISQUES, machines: {} };

const _cle = () => `forme_salle_${currentUser?.id ?? 'anon'}`;

export function getSalle() {
  let s = {};
  try { s = JSON.parse(lsGet(_cle())) ?? {}; } catch {}
  const barre   = Number(s.barre) > 0 ? Number(s.barre) : DEFAUT.barre;
  const disques = DISQUES.filter(d => (Array.isArray(s.disques) ? s.disques : DISQUES).includes(d));
  return { barre, disques: disques.length ? disques : DISQUES, machines: s.machines ?? {} };
}
export function saveSalle(salle) { lsSet(_cle(), JSON.stringify(salle)); }

// Réglages propres à un exercice : `type` (choisi à la main), première plaque
// et écart d'une machine, poids à vide d'une barre ou d'un chariot.
const _EZ = /\bez\b/;
export function getMachine(nom) {
  const m = getSalle().machines[nom] ?? {};
  const nombre = (v, defaut) => Number(v) > 0 ? Number(v) : defaut;
  return { type: m.type ?? null, min: nombre(m.min, 5), pas: nombre(m.pas, 5), vide: Number(m.vide) >= 0 && m.vide != null ? Number(m.vide) : null };
}
export function saveMachine(nom, m) {
  const salle = getSalle();
  salle.machines = { ...salle.machines, [nom]: m };
  saveSalle(salle);
}

const _v = n => String(Math.round(n * 100) / 100).replace('.', ',');

// ── Type de charge ─────────────────────────────────────────────────────
// Le choix fait à la main passe d'abord, puis le matériel, puis le nom : un
// exercice perso est souvent enregistré avec « Aucun » matériel.

export const TYPES_CHARGE = [
  ['barre', 'Barre et disques'], ['disques', 'Machine à disques'],
  ['pile', 'Pile de plaques'], ['haltere', 'Haltères'], ['simple', 'Poids seul'],
];

export function typeCharge(exo) {
  const nom = exo?.nom || '', n = nom.toLowerCase();
  const choisi = getMachine(nom).type;
  if (TYPES_CHARGE.some(([t]) => t === choisi)) return choisi;
  const m = (exo?.materiel || '').trim().toLowerCase().replace(/^aucun$/, '');
  if (/hack|smith|presse à cuisses|presse inclinée/.test(n)) return 'disques';
  if (/haltère|kettlebell/.test(m)) return 'haltere';
  if (m === 'barre' || m === 'barre ez') return 'barre';
  if (/machine|câble|poulie/.test(m)) return 'pile';
  if (!m) {
    if (/haltère|kettlebell/.test(n)) return 'haltere';
    if (/machine|câble|poulie|\bpresse\b/.test(n)) return 'pile';
    if (/\bbarre\b/.test(n) && !/traction|parallèle|fixe/.test(n)) return 'barre';
  }
  return 'simple';
}

// Poids sans aucun disque : la barre de la salle, ou celui réglé pour l'exercice.
export function poidsAVide(exo) {
  const { vide } = getMachine(exo.nom);
  if (vide !== null) return vide;
  if (typeCharge(exo) === 'disques') return 0;
  return _EZ.test(`${exo.materiel ?? ''} ${exo.nom ?? ''}`.toLowerCase()) ? 10 : getSalle().barre;
}

// ── Pas des boutons − / + ──────────────────────────────────────────────

export function chargeSuivante(exo, poids, dir) {
  const type = typeCharge(exo);
  if (type === 'barre' || type === 'disques') {
    const { disques } = getSalle(), barre = poidsAVide(exo);
    if (poids < barre) return dir > 0 ? barre : 0;
    const pas = 2 * Math.min(...disques);
    const rang = (poids - barre) / pas;
    const suivant = dir > 0 ? Math.floor(rang + 1e-6) + 1 : Math.ceil(rang - 1e-6) - 1;
    return suivant < 0 ? barre : Math.round((barre + suivant * pas) * 100) / 100;
  }
  if (type === 'pile') {
    const { min, pas } = getMachine(exo.nom);
    if (poids < min) return dir > 0 ? min : 0;
    const rang = (poids - min) / pas;
    const suivant = dir > 0 ? Math.floor(rang + 1e-6) + 1 : Math.ceil(rang - 1e-6) - 1;
    return Math.round((min + Math.max(0, suivant) * pas) * 100) / 100;
  }
  return null;
}

// ── Disques par côté ───────────────────────────────────────────────────

export function disquesParCote(poids, barre = getSalle().barre) {
  const { disques } = getSalle();
  let reste = (Number(poids) - barre) / 2;
  const out = [];
  for (const d of disques) while (reste >= d - 1e-9) { out.push(d); reste -= d; }
  return { disques: out, reste: Math.max(0, reste) };
}

const _H = { 25: 140, 20: 136, 15: 118, 10: 100, 5: 82, 2.5: 64, 1.25: 50 };

function _barreHTML(poids, exo) {
  const barre = poidsAVide(exo), chariot = typeCharge(exo) === 'disques';
  const { disques, reste } = disquesParCote(poids, barre);
  // Barre très chargée : les disques s'affinent pour rester sur le dessin.
  const l = Math.min(30, 118 / Math.max(1, disques.length));
  let s = `<rect x="2" y="71" width="346" height="8" rx="2" class="ch-tige"/>`;
  for (const sens of [-1, 1]) {
    let x = 175 + sens * 46;
    s += `<rect x="${sens < 0 ? x - 8 : x}" y="60" width="8" height="30" class="ch-tige"/>`;
    x += sens * 9;
    disques.forEach(d => {
      const px = sens < 0 ? x - l + 2 : x, h = _H[d];
      s += `<rect x="${px}" y="${75 - h / 2}" width="${l - 2}" height="${h}" rx="4" class="ch-plein"/>`;
      if (l >= 18) s += `<text x="${px + (l - 2) / 2}" y="81" class="ch-num" font-size="${String(d).length > 3 ? 12 : 16}">${_v(d)}</text>`;
      x += sens * l;
    });
  }
  const txt = poids < barre ? `Moins que ${chariot ? 'le chariot' : 'la barre'} (${_v(barre)} kg)`
    : disques.length ? `${disques.map(_v).join(' + ')} de chaque côté` : chariot ? 'Aucun disque' : 'Barre seule';
  return `<svg viewBox="0 0 350 150" class="charge-svg" aria-hidden="true">${s}</svg>
    <p class="charge-txt">${txt}${reste > 0.01 ? `, il manque ${_v(reste * 2)} kg` : ''}</p>`;
}

// ── Pile de plaques ────────────────────────────────────────────────────

function _pileHTML(poids, nom) {
  const { min, pas } = getMachine(nom);
  const rang  = Math.max(poids > 0 ? 0 : -1, Math.floor((poids - min) / pas + 1e-6));
  const pile  = min + rang * pas;
  const debut = Math.max(0, rang - 3);
  let s = '';
  for (let i = 0; i < 6; i++) {
    const r = debut + i, y = i * 24 + 3, pris = r <= rang;
    s += `<rect x="75" y="${y}" width="200" height="21" rx="2" class="${pris ? 'ch-plein' : 'ch-vide'}"/>
      <text x="175" y="${y + 16}" class="${pris ? 'ch-num' : 'ch-num-vide'}" font-size="16">${_v(min + r * pas)}</text>`;
    if (r === rang) s += `<rect x="252" y="${y + 7}" width="54" height="7" rx="3" class="ch-goupille"/><circle cx="314" cy="${y + 10.5}" r="11" class="ch-goupille"/>`;
  }
  const plus = Math.round((poids - pile) * 100) / 100;
  const txt = !(poids > 0) ? 'Indique la charge pour placer la goupille'
    : poids < min ? `Moins que la première plaque (${_v(min)} kg)`
    : `Goupille sur ${_v(pile)}${plus > 0.01 ? `, plus ${_v(plus)} kg` : ''}`;
  return `<svg viewBox="0 0 350 150" class="charge-svg" aria-hidden="true">${s}</svg><p class="charge-txt">${txt}</p>`;
}

// ── Haltères et poids seul ─────────────────────────────────────────────

// Une main à la fois, ou un seul haltère tenu à deux mains.
const _UN_SEUL = /haltère(?!s)|unilatéral|gobelet|goblet|kettlebell/;

function _haltereHTML(poids, exo) {
  const seul = _UN_SEUL.test(`${exo.nom} ${exo.materiel ?? ''}`.toLowerCase());
  // La taille suit le poids, sans devenir illisible aux deux bouts.
  const h = Math.min(104, 50 + poids * 1.6), w = 30;
  const un = cx => `<rect x="${cx - 26}" y="70" width="52" height="10" class="ch-tige"/>
    ${[-1, 1].map(c => `<rect x="${c < 0 ? cx - 26 - w : cx + 26}" y="${75 - h / 2}" width="${w}" height="${h}" rx="6" class="ch-plein"/>
      <text x="${cx + c * (26 + w / 2)}" y="80" class="ch-num" font-size="${_v(poids).length > 3 ? 11 : 15}">${_v(poids)}</text>`).join('')}`;
  const txt = !(poids > 0) ? 'Indique la charge' : seul ? `Un poids de ${_v(poids)} kg` : `${_v(poids)} kg dans chaque main`;
  return `<svg viewBox="0 0 350 150" class="charge-svg" aria-hidden="true">${seul ? un(175) : un(95) + un(255)}</svg><p class="charge-txt">${txt}</p>`;
}

function _simpleHTML(poids) {
  if (!(poids > 0)) return ''; // au poids du corps : rien à dessiner
  return `<svg viewBox="0 0 350 150" class="charge-svg" aria-hidden="true">
      <circle cx="175" cy="75" r="62" class="ch-plein"/><circle cx="175" cy="40" r="7" class="ch-creux"/>
      <text x="175" y="94" class="ch-num" font-size="34">${_v(poids)}</text></svg>
    <p class="charge-txt">Un poids de ${_v(poids)} kg</p>`;
}

// `bouton` se range à côté de la légende.
export function chargeHTML(exo, poids, bouton = '') {
  const type = typeCharge(exo), p = Number(poids) || 0;
  const html = type === 'pile' ? _pileHTML(p, exo.nom) : type === 'haltere' ? _haltereHTML(p, exo)
    : type === 'simple' ? _simpleHTML(p) : _barreHTML(p, exo);
  if (!html) return '';
  const i = html.indexOf('<p class');
  return `${html.slice(0, Math.max(0, i))}<div class="charge-pied">${i < 0 ? '' : html.slice(i)}${bouton}</div>`;
}
