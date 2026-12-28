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

// Première plaque et écart entre deux plaques d'une machine.
export function getMachine(nom) {
  const m = getSalle().machines[nom] ?? {};
  return { min: Number(m.min) > 0 ? Number(m.min) : 5, pas: Number(m.pas) > 0 ? Number(m.pas) : 5 };
}
export function saveMachine(nom, m) {
  const salle = getSalle();
  salle.machines = { ...salle.machines, [nom]: m };
  saveSalle(salle);
}

const _v = n => String(Math.round(n * 100) / 100).replace('.', ',');

// ── Type de charge ─────────────────────────────────────────────────────
// Barre olympique uniquement (pas la barre EZ, ni la barre de traction ou
// les barres parallèles) ; pile de plaques pour les machines guidées et les
// poulies. Presse et hack squat se chargent aux disques : pas de goupille.

export function typeCharge(exo) {
  const m = (exo?.materiel || '').trim().toLowerCase();
  const n = (exo?.nom || '').toLowerCase();
  if (m === 'barre' || (!m && /\bbarre\b/.test(n) && !/(ez|traction|parallèle|fixe)/.test(n))) return 'barre';
  if (/presse|hack|smith/.test(n)) return null;
  if (['machine', 'câble', 'poulie'].includes(m)) return 'pile';
  return null;
}

// ── Pas des boutons − / + ──────────────────────────────────────────────

export function chargeSuivante(exo, poids, dir) {
  const type = typeCharge(exo);
  if (type === 'barre') {
    const { barre, disques } = getSalle();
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

export function disquesParCote(poids) {
  const { barre, disques } = getSalle();
  let reste = (Number(poids) - barre) / 2;
  const out = [];
  for (const d of disques) while (reste >= d - 1e-9) { out.push(d); reste -= d; }
  return { disques: out, reste: Math.max(0, reste) };
}

const _H = { 25: 140, 20: 136, 15: 118, 10: 100, 5: 82, 2.5: 64, 1.25: 50 };

function _barreHTML(poids) {
  const { barre } = getSalle();
  if (!(poids >= barre)) return '';
  const { disques, reste } = disquesParCote(poids);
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
  const txt = disques.length ? `${disques.map(_v).join(' + ')} de chaque côté` : 'Barre seule';
  return `<svg viewBox="0 0 350 150" class="charge-svg" aria-hidden="true">${s}</svg>
    <p class="charge-txt">${txt}${reste > 0.01 ? `, il manque ${_v(reste * 2)} kg` : ''}</p>`;
}

// ── Pile de plaques ────────────────────────────────────────────────────

function _pileHTML(poids, nom) {
  const { min, pas } = getMachine(nom);
  if (!(poids > 0)) return '';
  const rang  = Math.max(0, Math.floor((poids - min) / pas + 1e-6));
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
  const txt = poids < min ? `Moins que la première plaque (${_v(min)} kg)`
    : `Goupille sur ${_v(pile)}${plus > 0.01 ? `, plus ${_v(plus)} kg` : ''}`;
  return `<svg viewBox="0 0 350 150" class="charge-svg" aria-hidden="true">${s}</svg><p class="charge-txt">${txt}</p>`;
}

// `bouton` se range à côté de la légende.
export function chargeHTML(exo, poids, bouton = '') {
  const type = typeCharge(exo), p = Number(poids) || 0;
  const html = type === 'barre' ? _barreHTML(p) : type === 'pile' ? _pileHTML(p, exo.nom) : '';
  const i = html.indexOf('<p class');
  return `${html.slice(0, Math.max(0, i))}<div class="charge-pied">${i < 0 ? '' : html.slice(i)}${bouton}</div>`;
}
