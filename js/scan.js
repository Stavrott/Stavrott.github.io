// ── Scanner un produit, lire une étiquette, estimer une assiette ───────
// Le code-barres est lu sur l'appareil ; seul son numéro part chez Open Food
// Facts. Une fiche absente ou incomplète n'est jamais devinée : on recopie
// l'étiquette (à la main, ou en photo si PHOTOS_ACTIVES), et le produit est
// retenu sur l'appareil pour la fois suivante.

import { supabase } from './supabase.js';
import { currentUser } from './auth.js';
import { PHOTOS_ACTIVES } from './config.js';
import { escapeHtml, lsGet, lsSet } from './utils.js';
import { chargerCiqual, chercherDans, produitParCode } from './aliments.js';

// ── Codes-barres ───────────────────────────────────────────────────────

// Le dernier chiffre d'un EAN/UPC contrôle les autres : un code mal lu est écarté.
export function codeValide(texte) {
  const c = String(texte).replace(/\D/g, '');
  if (![8, 12, 13].includes(c.length)) return null;
  const somme = [...c].reverse().reduce((t, x, i) => t + Number(x) * (i % 2 ? 3 : 1), 0);
  return somme % 10 ? null : c.length === 12 ? `0${c}` : c;
}

const _FORMATS = ['ean_13', 'ean_8', 'upc_a'];
const _SECOURS = 'https://cdn.jsdelivr.net/npm/barcode-detector@3.2.6/dist/iife/ponyfill.js';
const _SECOURS_SRI = 'sha384-SC+eeXw6D/wcY+7WXZ/FOrAewXC8KjstorLGl/wE/i/pnh5n3WzfaIuDyOHylAof';

// Chrome et Samsung Internet savent lire un code-barres. Ailleurs (iPhone,
// Firefox), un lecteur de 1 Mo est chargé au premier scan.
async function _lecteur() {
  try {
    const connus = await window.BarcodeDetector?.getSupportedFormats() ?? [];
    if (connus.includes('ean_13')) return new window.BarcodeDetector({ formats: _FORMATS.filter(f => connus.includes(f)) });
  } catch {}
  if (!window.BarcodeDetectionAPI) await new Promise((ok, ko) => {
    const s = Object.assign(document.createElement('script'), { src: _SECOURS, integrity: _SECOURS_SRI, crossOrigin: 'anonymous', onload: ok, onerror: ko });
    document.head.append(s);
  });
  return new window.BarcodeDetectionAPI.BarcodeDetector({ formats: _FORMATS });
}

// ── Produits recopiés d'une étiquette ──────────────────────────────────

const _cle = () => `forme_produits_${currentUser?.id ?? 'anon'}`;
const _mesProduits = () => lsGet(_cle()) ?? {};

// ── Photos ─────────────────────────────────────────────────────────────

async function _reduire(fichier, cote = 1568) {
  const img = await createImageBitmap(fichier);
  const k = Math.min(1, cote / Math.max(img.width, img.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
}

async function _lirePhoto(quoi, fichier) {
  const { data, error } = await supabase.functions.invoke('lire-photo', { body: { quoi, image: await _reduire(fichier) } });
  if (!error) return data;
  let message = '';
  try { message = (await error.context.json()).message; } catch {}
  throw new Error(message || (navigator.onLine ? 'La photo n’a pas pu être lue. Réessaie, ou recopie à la main.' : 'Tu es hors ligne : recopie à la main.'));
}

const _boutonPhoto = (id, texte) => `<label class="btn btn-secondary btn-full" for="${id}">${texte}</label>
  <input type="file" id="${id}" class="hors-ecran" accept="image/*" capture="environment">`;

// ── Dans le formulaire d'ajout ─────────────────────────────────────────

export const boutonsScanHTML = () => `
  <div class="choix">
    <button type="button" data-scan="code">Scanner un code-barres</button>
    <button type="button" data-scan="etiquette">${PHOTOS_ACTIVES ? 'Lire' : 'Recopier'} une étiquette</button>
    ${PHOTOS_ACTIVES ? '<button type="button" data-scan="assiette">Photo de l’assiette</button>' : ''}
  </div>
  <div id="scan-zone" aria-live="polite"></div>`;

// `ajouter(aliment, grammes)` met l'aliment dans la liste du repas.
export function brancherScan(racine, ajouter) {
  const zone = racine.querySelector('#scan-zone');
  const q = s => zone.querySelector(s);
  let flux = null, tour = 0;

  const arreter = () => { tour++; flux?.getTracks().forEach(t => t.stop()); flux = null; };
  const fermer  = () => { arreter(); zone.innerHTML = ''; };
  const dire = (texte, dans = '#scan-etat') => { const e = q(dans); if (e) e.textContent = texte; };

  // ── Code-barres
  const saisieCode = () => `
    <div class="scan-code"><input class="form-input" id="scan-num" type="text" inputmode="numeric" maxlength="14" placeholder="Ou tape les chiffres" aria-label="Chiffres du code-barres">
      <button type="button" class="btn btn-secondary" data-code-ok>Chercher</button></div>`;

  async function scanner() {
    arreter();
    const moi = tour;
    zone.innerHTML = `<video class="scan-video" muted playsinline></video><p class="focus-hint" id="scan-etat">Ouverture de l’appareil photo…</p>${saisieCode()}`;
    const video = q('video');
    try {
      const f = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (moi !== tour || !video.isConnected) { f.getTracks().forEach(t => t.stop()); return; }
      flux = f;
      video.srcObject = f;
      await video.play();
    } catch (e) {
      if (moi !== tour) return;
      video.remove();
      dire(e?.name === 'NotAllowedError' ? 'L’appareil photo est refusé pour ce site. Autorise-le dans les réglages du navigateur, ou tape les chiffres.'
        : 'Pas d’appareil photo disponible. Tape les chiffres sous le code-barres.');
      return;
    }
    let lecteur;
    try { lecteur = await _lecteur(); } catch {
      if (moi !== tour) return;
      arreter(); video.remove();
      dire('Le lecteur n’a pas pu être chargé. Tape les chiffres sous le code-barres.');
      return;
    }
    dire('Place le code-barres dans l’image.');
    while (moi === tour) {
      // Formulaire fermé pendant le scan : l'appareil photo est rendu.
      if (!video.isConnected || !video.offsetParent) { arreter(); return; }
      const lus = await lecteur.detect(video).catch(() => []);
      const code = lus.map(x => codeValide(x.rawValue)).find(Boolean);
      if (moi !== tour) return;
      if (code) { navigator.vibrate?.(60); chercher(code); return; }
      await new Promise(r => setTimeout(r, 150));
    }
  }

  async function chercher(code) {
    arreter();
    const moi = tour;
    const connu = _mesProduits()[code];
    if (connu) { fermer(); ajouter(connu, 100); return; }
    zone.innerHTML = '<p class="focus-hint" id="scan-etat">Recherche du produit…</p>';
    try {
      const r = await produitParCode(code);
      if (moi !== tour) return;
      if (r.aliment) { fermer(); ajouter(r.aliment, r.portion ?? 100); return; }
      etiquette({ code, nom: r.nom, intro: r.nom
        ? `${r.nom} est connu, mais ses valeurs sont incomplètes. Recopie celles de l’étiquette.`
        : 'Ce produit n’est pas dans Open Food Facts. Recopie les valeurs de l’étiquette.' });
    } catch {
      if (moi !== tour) return;
      etiquette({ code, intro: navigator.onLine ? 'Open Food Facts ne répond pas. Tu peux recopier l’étiquette.' : 'Tu es hors ligne. Tu peux recopier l’étiquette.' });
    }
  }

  // ── Étiquette
  function etiquette({ code = null, nom = '', intro = 'Recopie la colonne « pour 100 g » (ou 100 ml).' } = {}) {
    arreter();
    const champ = (id, label) => `<div class="form-group"><label class="form-label" for="${id}">${label}</label>
      <input class="form-input" id="${id}" type="number" inputmode="decimal" min="0" step="any"></div>`;
    zone.innerHTML = `
      <div class="prise-form scan-etiquette">
        <p>${escapeHtml(intro)}</p>
        ${PHOTOS_ACTIVES ? _boutonPhoto('etq-photo', 'Photographier l’étiquette') : ''}
        <p class="focus-hint" id="scan-etat" hidden></p>
        <div class="form-group"><label class="form-label" for="etq-nom">Produit</label>
          <input class="form-input" id="etq-nom" type="text" maxlength="80" value="${escapeHtml(nom)}"></div>
        <div class="grid-2">${champ('etq-cal', 'Calories (kcal)')}${champ('etq-l', 'Matières grasses (g)')}
          ${champ('etq-g', 'Glucides (g)')}${champ('etq-p', 'Protéines (g)')}</div>
        <p class="focus-hint" id="etq-alerte" role="status"></p>
        <button type="button" class="btn btn-secondary btn-full" data-etq-ok>Utiliser ces valeurs</button>
      </div>`;
    const lu = k => { const n = parseFloat(q(`#etq-${k}`).value); return n >= 0 ? n : null; };
    const etat = t => { q('#scan-etat').hidden = !t; dire(t); };
    let averti = '';

    q('#etq-photo')?.addEventListener('change', async e => {
      const fichier = e.target.files[0], moi = tour;
      if (!fichier) return;
      e.target.value = '';
      etat('Lecture de l’étiquette…');
      try {
        const r = await _lirePhoto('etiquette', fichier);
        if (moi !== tour) return;
        if (r.nom && !q('#etq-nom').value.trim()) q('#etq-nom').value = r.nom;
        for (const k of ['cal', 'p', 'g', 'l']) q(`#etq-${k}`).value = r[k] ?? '';
        const manque = ['cal', 'p', 'g', 'l'].some(k => r[k] == null);
        etat(manque ? 'Certaines valeurs ne sont pas lisibles : elles sont laissées vides.' : 'Compare avec l’étiquette avant de continuer.');
      } catch (err) { if (moi === tour) etat(err.message); }
    });

    q('[data-etq-ok]').addEventListener('click', () => {
      const a = { nom: q('#etq-nom').value.trim(), cal: lu('cal'), p: lu('p'), g: lu('g'), l: lu('l') };
      const alerte = t => { q('#etq-alerte').textContent = t; };
      if (!a.nom) return alerte('Donne un nom au produit.');
      if ([a.cal, a.p, a.g, a.l].includes(null)) return alerte('Remplis les quatre valeurs. Mets 0 si l’étiquette dit 0.');
      if (a.cal > 950 || a.p + a.g + a.l > 105) return alerte('Ces valeurs sont impossibles pour 100 g. Vérifie la colonne et l’unité (kcal, pas kJ).');
      // Fibres, polyols et alcool expliquent un petit écart ; au-delà, on fait relire une fois.
      const calcul = a.p * 4 + a.g * 4 + a.l * 9, empreinte = JSON.stringify(a);
      if (Math.abs(calcul - a.cal) > Math.max(40, a.cal * 0.25) && averti !== empreinte) {
        averti = empreinte;
        return alerte(`Avec ces macros, on attendrait environ ${Math.round(calcul)} kcal. Vérifie, puis appuie encore si c’est bien ce qui est écrit.`);
      }
      if (code) lsSet(_cle(), { ..._mesProduits(), [code]: a });
      fermer();
      ajouter(a, 100);
    });
  }

  // ── Assiette : l'IA nomme et estime, les valeurs viennent de Ciqual.
  function assiette() {
    arreter();
    zone.innerHTML = `
      <p class="focus-hint" id="scan-etat">Prends l’assiette de trois quarts, couverts à côté pour l’échelle. Les quantités sont une estimation : corrige-les.</p>
      ${_boutonPhoto('assiette-photo', 'Prendre la photo')}`;
    const montrerBouton = oui => { q('label').style.display = oui ? '' : 'none'; };
    q('#assiette-photo').addEventListener('change', async e => {
      const fichier = e.target.files[0], moi = tour;
      if (!fichier) return;
      montrerBouton(false);
      dire('Analyse de l’assiette…');
      try {
        const [{ aliments = [] }, table] = await Promise.all([_lirePhoto('assiette', fichier), chargerCiqual()]);
        if (moi !== tour) return;
        const perdus = [];
        for (const { nom, grammes } of aliments) {
          const a = chercherDans(table, nom, 1)[0];
          if (a) ajouter(a, Math.round(grammes)); else perdus.push(nom);
        }
        const trouves = aliments.length - perdus.length;
        dire(`${trouves ? 'Quantités estimées à l’œil : vérifie chaque aliment et ses grammes.' : 'Aucun aliment reconnu sur cette photo.'}${perdus.length ? ` À ajouter à la main : ${perdus.join(', ')}.` : ''}`);
        montrerBouton(!trouves);
      } catch (err) {
        if (moi !== tour) return;
        dire(err.message);
        montrerBouton(true);
      }
      e.target.value = '';
    });
  }

  racine.addEventListener('click', e => {
    const b = e.target.closest('[data-scan]');
    if (b) ({ code: scanner, etiquette: () => etiquette(), assiette })[b.dataset.scan]();
    if (e.target.closest('[data-code-ok]')) {
      const code = codeValide(q('#scan-num').value);
      if (code) chercher(code);
      else dire('Ces chiffres ne forment pas un code-barres. Vérifie-les un par un.');
    }
  });
  return { arreter };
}
