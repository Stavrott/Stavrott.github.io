// ── Samsung Health ─────────────────────────────────────────────────────
// Un site web n'a pas accès à Samsung Health. Le chemin : Samsung Health →
// Health Connect → l'appli HC Webhook (APK gratuit sur GitHub) → la fonction recevoir-sante.
// Affiché dans le profil si SANTE_ACTIVE (js/config.js). Voir docs/SAMSUNG-HEALTH.md.

import { supabase } from './supabase.js';
import { currentUser } from './auth.js';
import { SANTE_ACTIVE, SUPABASE_URL } from './config.js';
import { openModal, showToast, confirmDialog } from './utils.js';
import { localKey } from './pulse-ui.js';

const _ADRESSE = `${SUPABASE_URL}/functions/v1/recevoir-sante`;
const _hex = octets => [...octets].map(o => o.toString(16).padStart(2, '0')).join('');

async function _creerCle() {
  const cle = _hex(crypto.getRandomValues(new Uint8Array(24)));
  const empreinte = _hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cle))));
  const { error } = await supabase.from('sante_cles')
    .upsert({ user_id: currentUser.id, empreinte, recu_le: null }, { onConflict: 'user_id' });
  if (error) throw error;
  return cle;
}

const _duree = s => `${Math.floor(s / 3600)} h ${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}`;

export function resumeSante(mesures, aujourdhui = localKey(new Date())) {
  const duJour = type => mesures.filter(m => m.type === type && localKey(new Date(m.quand)) === aujourdhui);
  const pas = duJour('pas').reduce((t, m) => t + m.valeur, 0);
  // Deux applis peuvent déposer la même nuit : on garde la plus longue.
  const nuit = Math.max(0, ...duJour('sommeil').map(m => m.valeur));
  return [pas ? `${pas.toLocaleString('fr-FR')} pas aujourd’hui` : '', nuit ? `nuit de ${_duree(nuit)}` : ''].filter(Boolean).join(', ');
}

// Pas d'une journée (AAAA-MM-JJ), 0 si rien n'est reçu ou lisible.
export async function lirePas(date) {
  if (!SANTE_ACTIVE) return 0;
  const debut = new Date(`${date}T00:00:00`), fin = new Date(debut);
  fin.setDate(fin.getDate() + 1);
  try {
    const { data } = await supabase.from('sante_mesures').select('valeur').eq('user_id', currentUser.id).eq('type', 'pas')
      .gte('quand', debut.toISOString()).lt('quand', fin.toISOString());
    return (data ?? []).reduce((t, m) => t + m.valeur, 0);
  } catch { return 0; }
}

function _montrerCle(cle) {
  const ligne = (id, label, v) => `<div class="form-group"><label class="form-label" for="${id}">${label}</label>
    <div class="scan-code"><input class="form-input" id="${id}" readonly value="${v}"><button type="button" class="btn btn-secondary" data-copier="${id}">Copier</button></div></div>`;
  openModal({
    title: 'Connecter Samsung Health',
    body: `<div class="prise-form">
      <ol class="sante-etapes">
        <li>Dans Samsung Health : Paramètres, Health Connect, et autorise l’écriture des pas, du sommeil et du poids.</li>
        <li>Installe <a href="https://github.com/mcnaveen/health-connect-webhook/releases/latest" target="_blank" rel="noopener">HC Webhook</a> (le fichier .apk, gratuit), puis, sur son accueil, « Sélectionnez les types de données » : active et autorise les pas, le sommeil et le poids. Pour les pas, choisis un total par jour.</li>
        <li>Dans HC Webhook, ajoute un webhook avec cette adresse et cet en-tête, puis lance une synchronisation.</li>
      </ol>
      ${ligne('sante-adresse', 'Adresse', _ADRESSE)}
      ${ligne('sante-entete', 'En-tête, case « Clé »', 'x-forme-cle')}
      ${ligne('sante-cle', 'En-tête, case « Valeur » (secret)', cle)}
      <p class="focus-hint">Ce secret n’est montré qu’une fois. Ne le donne à personne : il permet d’ajouter des mesures à ton compte.</p>
    </div>`,
  });
  document.querySelector('#modal-body .prise-form').addEventListener('click', async e => {
    const b = e.target.closest('[data-copier]');
    if (!b) return;
    const champ = document.getElementById(b.dataset.copier);
    try { await navigator.clipboard.writeText(champ.value); b.textContent = 'Copié'; } catch { champ.select(); }
  });
}

export async function afficherSante(zone) {
  if (!SANTE_ACTIVE || !zone) return;
  const depuis = new Date(); depuis.setHours(0, 0, 0, 0);
  const [cle, mesures] = await Promise.all([
    supabase.from('sante_cles').select('recu_le').eq('user_id', currentUser.id).maybeSingle(),
    supabase.from('sante_mesures').select('type, quand, valeur').eq('user_id', currentUser.id).gte('quand', depuis.toISOString()).limit(1000),
  ]);
  if (cle.error) return; // tables absentes ou hors ligne : rien plutôt qu'un bloc cassé
  const relie = !!cle.data, recu = cle.data?.recu_le;
  const texte = !relie ? 'Récupère tes pas, ton sommeil et ton poids.'
    : !recu ? 'Connecté, en attente du premier envoi de HC Webhook.'
    : `${resumeSante(mesures.data ?? []) || 'Rien reçu pour aujourd’hui'}. Dernier envoi le ${new Date(recu).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.`;
  zone.innerHTML = `
    <h3 class="section-title">Samsung Health</h3>
    <p class="profil-texte">${texte}</p>
    <div class="choix">
      <button type="button" data-sante="relier">${relie ? 'Nouvelle clé' : 'Connecter'}</button>
      ${relie ? '<button type="button" data-sante="couper">Déconnecter</button>' : ''}
    </div>`;
  zone.onclick = async e => {
    const quoi = e.target.closest('[data-sante]')?.dataset.sante;
    if (!quoi) return;
    try {
      if (quoi === 'relier') {
        if (relie && !await confirmDialog('L’ancienne clé ne marchera plus : il faudra mettre la nouvelle dans HC Webhook.', { title: 'Nouvelle clé', confirmLabel: 'Créer', danger: false })) return;
        _montrerCle(await _creerCle());
      } else {
        if (!await confirmDialog('Les envois seront refusés, et les pas et le sommeil reçus seront effacés. Tes pesées restent.', { title: 'Déconnecter Samsung Health', confirmLabel: 'Déconnecter' })) return;
        for (const table of ['sante_cles', 'sante_mesures']) {
          const { error } = await supabase.from(table).delete().eq('user_id', currentUser.id);
          if (error) throw error;
        }
      }
      afficherSante(zone);
    } catch { showToast('Ça n’a pas marché. Réessaie avec du réseau.', 'error'); }
  };
}
