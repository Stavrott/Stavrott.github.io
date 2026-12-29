// ── Eau bue dans la journée ────────────────────────────────────────────
// Un total par jour. Il est d'abord gardé sur l'appareil, puis envoyé : un
// verre noté sans réseau (ou avant la création de la table) part plus tard.

import { supabase } from './supabase.js';
import { currentUser } from './auth.js';
import { lsGet, lsSet } from './utils.js';

const _cle = () => `forme_eau_${currentUser?.id ?? 'anon'}`;
const _local = () => ({ objectif: null, attente: {}, ...lsGet(_cle()) });

export const MAX_ML = 10000;

// Boissons conseillées par jour : l'Autorité européenne de sécurité des aliments
// donne 2,5 L d'eau (homme) et 2 L (femme), dont environ 80 % par les boissons.
export const objectifEau = sexe => _local().objectif ?? (sexe === 'femme' ? 1600 : 2000);
export function saveObjectifEau(ml) { lsSet(_cle(), { ..._local(), objectif: ml }); }

async function _envoyer(date) {
  const ml = _local().attente[date];
  if (ml === undefined) return;
  const { error } = await supabase.from('eau').upsert({ user_id: currentUser.id, date, ml }, { onConflict: 'user_id,date' });
  if (error) return; // reste en attente
  const l = _local();
  if (l.attente[date] === ml) { delete l.attente[date]; lsSet(_cle(), l); }
}

// Un envoi à la fois : deux appuis rapides ne doivent pas arriver dans le désordre.
let _file = Promise.resolve();
const _synchroniser = date => (_file = _file.then(() => _envoyer(date)).catch(() => {}));

export async function lireEau(date) {
  const enAttente = _local().attente;
  Object.keys(enAttente).forEach(_synchroniser);
  if (enAttente[date] !== undefined) return enAttente[date];
  try {
    const { data } = await supabase.from('eau').select('ml').eq('user_id', currentUser.id).eq('date', date).maybeSingle();
    return Number(data?.ml) || 0;
  } catch { return 0; }
}

export function noterEau(date, ml) {
  const l = _local();
  l.attente[date] = Math.min(MAX_ML, Math.max(0, Math.round(ml)));
  lsSet(_cle(), l);
  _synchroniser(date);
  return l.attente[date];
}
