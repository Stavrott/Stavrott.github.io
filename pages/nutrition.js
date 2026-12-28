// Page Nutrition — calories, macros, micro-nutriments
import { currentUser }  from '../js/auth.js';
import { supabase }     from '../js/supabase.js';
import { showToast, todayStr, openModal, closeModal, confirmDialog, escapeHtml } from '../js/utils.js';
import { calcIMC, imcCategorie, calcMetabolismeBase, calcDepenseTotale, calcCaloriesRecommandees, calcMacrosRecommandees } from '../js/calories.js';
import { navigate } from '../js/router.js';
import { corpsRempliHTML } from '../js/body-map.js';
import { localKey, addDays } from '../js/pulse-ui.js';
import { chargerCiqual, chercherDans, chercherProduits, totalAliments, nomDuRepas } from '../js/aliments.js';

export async function loadNutrition(section) {
  section.innerHTML = `
    <div class="tabs" id="nutri-tabs">
      <button class="tab active" data-tab="journal">Ma journée</button>
      <button class="tab" data-tab="objectifs">Objectifs</button>
    </div>
    <div id="nutri-content">
      ${skeletonNutri()}
    </div>
`;
  _jour = todayStr();
  await renderJournal(section, _jour);

  section.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      section.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      if (tab.dataset.tab === 'journal') renderJournal(section, _jour);
      else renderObjectifs(section);
    });
  });
}

function skeletonNutri() {
  return `
    <div class="skeleton" style="height:100px;border-radius:var(--radius-lg);margin-bottom:var(--space-4)"></div>
    <div class="skeleton skeleton-card" style="margin-bottom:var(--space-3)"></div>
    <div class="skeleton skeleton-card"></div>`;
}

// ── Ma journée ─────────────────────────────────────────────────────────
// Chaque prise (repas, collation, café…) remplit une tranche du corps, des
// pieds à la tête, avec son assiette en face. Autant de prises qu'on veut.

let _jour = todayStr();
let _demande = 0; // un changement de jour rapide ne doit pas être écrasé par la réponse du précédent
let _heureAbsente = false; // vrai si la colonne `heure` n'existe pas encore en base

const _n = v => Math.round(Number(v) || 0);
const _heureDe = r => r.heure ? String(r.heure).slice(0, 5)
  : new Date(r.created_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

function _teinte(i, total) {
  const force = total < 2 ? 70 : Math.round(38 + (62 * i) / (total - 1));
  return `color-mix(in srgb, var(--color-primary) ${force}%, var(--background))`;
}

function _assietteHTML(r) {
  const parts = [['p', _n(r.proteines) * 4], ['g', _n(r.glucides) * 4], ['l', _n(r.lipides) * 9]];
  const total = parts.reduce((t, [, v]) => t + v, 0);
  let a = -Math.PI / 2, s = '';
  const pt = x => `${(50 + 36 * Math.cos(x)).toFixed(1)} ${(50 + 36 * Math.sin(x)).toFixed(1)}`;
  for (const [k, v] of parts) {
    if (!v) continue;
    if (v === total) { s += `<circle cx="50" cy="50" r="36" class="macro-${k}"/>`; break; }
    const b = a + (v / total) * 2 * Math.PI;
    s += `<path d="M50 50L${pt(a)}A36 36 0 ${v / total > 0.5 ? 1 : 0} 1 ${pt(b)}z" class="macro-${k}"/>`;
    a = b;
  }
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="47" class="assiette-bord"/>${s}</svg>`;
}

async function renderJournal(section, date) {
  const content = section.querySelector('#nutri-content');
  const demande = ++_demande;
  if (!content.querySelector('.manger')) content.innerHTML = skeletonNutri();

  try {
    const { getProfilPhysique } = await import('./profil.js');
    const [{ data: repas, error }, { data: objectifs }, { data: seancesJour }, physique] = await Promise.all([
      supabase.from('nutrition').select('*').eq('user_id', currentUser.id).eq('date', date).order('created_at'),
      supabase.from('objectifs_nutrition').select('*').eq('user_id', currentUser.id).maybeSingle(),
      supabase.from('seances').select('calories_estimees').eq('user_id', currentUser.id).eq('date', date),
      getProfilPhysique().catch(() => null),
    ]);
    if (error) throw error;
    if (demande !== _demande || !section.querySelector('.tab.active[data-tab="journal"]')) return;

    const obj = objectifs || { calories: 2000, proteines: 150, glucides: 200, lipides: 70 };
    const prises = (repas ?? []).sort((a, b) => _heureDe(a).localeCompare(_heureDe(b)));
    const tot = k => prises.reduce((t, r) => t + (Number(r[k]) || 0), 0);
    const calories = _n(tot('calories')), but = _n(obj.calories) || 2000;
    const reste = but - calories;
    // Au-delà de l'objectif, le corps est plein et les tranches se tassent.
    const echelle = Math.max(but, calories);
    const estAuj = date === todayStr();

    // Dépense : le corps au repos et les gestes du quotidien (× 1,2), plus
    // les séances du jour. Sans profil complet, pas de bilan approximatif.
    const bmr = calcMetabolismeBase(physique?.poids_kg, physique?.taille_cm, physique?.age, physique?.sexe);
    const seances = (seancesJour ?? []).reduce((t, x) => t + (x.calories_estimees || 0), 0);
    const depense = bmr ? Math.round(bmr * 1.2) + seances : null;
    const ecart = depense ? calories - depense : 0;

    const kcal = n => n.toLocaleString('fr-FR');
    const titre = !prises.length ? (estAuj ? 'Rien pour l’instant' : 'Rien ce jour-là')
      : reste > 0 ? `Encore ${kcal(reste)} kcal` : reste === 0 ? 'Le plein est fait' : `${kcal(-reste)} kcal au-dessus`;

    content.innerHTML = `
      <div class="jour-nav">
        <button class="icon-btn" data-jour="-1" aria-label="Jour précédent"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg></button>
        <strong>${estAuj ? 'Aujourd’hui' : new Date(`${date}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</strong>
        <button class="icon-btn" data-jour="1" aria-label="Jour suivant" ${estAuj ? 'disabled' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></button>
      </div>
      <div class="manger-tete"><h2>${titre}</h2><p>${kcal(calories)} kcal sur ${kcal(but)}</p></div>

      <div class="manger">
        ${corpsRempliHTML(prises.map((r, i) => ({ part: (Number(r.calories) || 0) / echelle, couleur: _teinte(i, prises.length) })))}
        <div class="prises">
          <button class="prise prise-ajout" data-ajout style="flex:${Math.max(reste, 0)} 0 auto">
            <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" fill="none" stroke="var(--color-primary)" stroke-width="4" stroke-dasharray="9 7"/><path d="M50 32v36M32 50h36" stroke="var(--color-primary)" stroke-width="6" stroke-linecap="round"/></svg>
            <span class="prise-corps"><b>Ajouter</b><span>repas, collation, boisson…</span></span>
          </button>
          ${prises.map((r, i) => `
            <button class="prise" data-prise="${r.id}" style="--prise:${_teinte(i, prises.length)};flex:${_n(r.calories)} 0 auto">
              ${_assietteHTML(r)}
              <span class="prise-corps"><time>${_heureDe(r)}</time><b>${escapeHtml(r.nom || 'Repas')}</b>
                <span>${kcal(_n(r.calories))} kcal${_n(r.proteines) ? `, ${_n(r.proteines)} g de protéines` : ''}</span></span>
            </button>`).reverse().join('')}
        </div>
      </div>

      <div class="macros-lignes">
        ${[['p', 'Protéines', 'proteines'], ['g', 'Glucides', 'glucides'], ['l', 'Lipides', 'lipides']].map(([k, l, c]) => `
          <div><div><span><i style="background:var(--macro-${k})"></i><b>${l}</b></span><span>${_n(tot(c))} g sur ${_n(obj[c])}</span></div>
          <p><s style="background:var(--macro-${k});width:${Math.min(100, (tot(c) / (Number(obj[c]) || 1)) * 100)}%"></s></p></div>`).join('')}
      </div>

      <p class="manger-bilan">${depense
        ? `Dépense estimée : <strong>${kcal(depense)} kcal</strong>${seances ? `, dont ${kcal(seances)} à la séance` : ''}. ${!prises.length ? '' : estAuj
          ? `Pour l’instant, tu as mangé ${kcal(Math.abs(ecart))} kcal ${ecart > 0 ? 'de plus' : 'de moins'}.`
          : `Tu as mangé ${kcal(Math.abs(ecart))} kcal ${ecart > 0 ? 'de plus' : 'de moins'}.`}`
        : 'Complète ton <a href="#" data-profil>profil</a> (poids, taille, âge, sexe) pour voir ce que tu dépenses.'}</p>`;

    content.querySelectorAll('[data-jour]').forEach(b => b.addEventListener('click', () => {
      _jour = localKey(addDays(new Date(`${date}T12:00:00`), Number(b.dataset.jour)));
      renderJournal(section, _jour);
    }));
    content.querySelector('[data-ajout]').addEventListener('click', () => ouvrirPrise(section, date));
    content.querySelectorAll('[data-prise]').forEach(b => b.addEventListener('click', () =>
      ouvrirPrise(section, date, prises.find(r => String(r.id) === b.dataset.prise))));
    content.querySelector('[data-profil]')?.addEventListener('click', e => { e.preventDefault(); navigate('profil'); });
  } catch {
    if (demande !== _demande) return;
    content.innerHTML = `<p style="color:var(--text-muted);text-align:center;padding:var(--space-6)">Erreur de chargement</p>`;
  }
}

// ── Ajouter ou corriger une prise ──────────────────────────────────────

const _NOMS = ['Petit-déjeuner', 'Déjeuner', 'Collation', 'Dîner', 'Boisson', 'Grignotage'];

// Dernières prises, sans doublon, pour remettre la même en un geste.
async function _recentes() {
  try {
    const { data } = await supabase.from('nutrition').select('nom, calories, proteines, glucides, lipides, created_at')
      .eq('user_id', currentUser.id).order('created_at', { ascending: false }).limit(60);
    const vues = new Map();
    for (const r of data ?? []) {
      const cle = `${r.nom}|${r.calories}`;
      if (r.nom && !vues.has(cle)) vues.set(cle, r);
    }
    return [...vues.values()].slice(0, 6);
  } catch { return []; }
}

// La colonne `heure` peut manquer tant que la migration n'est pas passée :
// la prise est alors enregistrée sans elle plutôt que perdue.
async function _enregistrerPrise(id, ligne) {
  const envoyer = l => id
    ? supabase.from('nutrition').update(l).eq('id', id)
    : supabase.from('nutrition').insert({ user_id: currentUser.id, ...l });
  const { heure, ...sansHeure } = ligne;
  let { error } = await envoyer(_heureAbsente ? sansHeure : ligne);
  if (error && ['PGRST204', '42703'].includes(error.code)) {
    _heureAbsente = true;
    ({ error } = await envoyer(sansHeure));
  }
  if (error) throw error;
}

function ouvrirPrise(section, date, prise = null) {
  const maintenant = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const v = k => prise ? _nombre(prise[k]) : '';
  const champ = (id, label, k, ph) => `
    <div class="form-group"><label class="form-label" for="${id}">${label}</label>
      <input class="form-input" id="${id}" type="number" inputmode="decimal" min="0" step="any" value="${v(k)}" placeholder="${ph}"></div>`;

  openModal({
    title: prise ? 'Corriger' : 'Ajouter ce que tu as mangé',
    body: `
      <div class="prise-form">
        <div class="form-group"><label class="form-label" for="alim-q">Chercher un aliment</label>
          <input class="form-input" id="alim-q" type="search" maxlength="60" autocomplete="off" enterkeyhint="search" placeholder="Poulet, riz, skyr…">
          <div id="alim-resultats" aria-live="polite"></div>
          <div id="alim-choisis"></div></div>
        ${prise ? '' : '<div class="form-group" id="prise-recentes" hidden><p class="form-label">Remettre la même chose</p><div class="choix"></div></div>'}
        <div class="form-group"><label class="form-label" for="prise-nom">Quoi</label>
          <input class="form-input" id="prise-nom" type="text" maxlength="80" value="${escapeHtml(prise?.nom ?? '')}" placeholder="Poulet riz, café, barre…">
          <div class="choix" id="prise-noms">${_NOMS.map(n => `<button type="button" data-nom="${n}">${n}</button>`).join('')}</div></div>
        <div class="grid-2">
          <div class="form-group"><label class="form-label" for="prise-heure">Heure</label>
            <input class="form-input" id="prise-heure" type="time" value="${prise ? _heureDe(prise) : maintenant}"></div>
          ${champ('prise-cal', 'Calories', 'calories', '500')}
        </div>
        <div class="grid-3">
          ${champ('prise-prot', 'Protéines (g)', 'proteines', '40')}
          ${champ('prise-gluc', 'Glucides (g)', 'glucides', '60')}
          ${champ('prise-lip', 'Lipides (g)', 'lipides', '15')}
        </div>
        <p class="focus-hint">Calories laissées vides : elles sont calculées avec les protéines, glucides et lipides.</p>
      </div>`,
    footer: `
      ${prise ? '<button class="btn btn-secondary" id="prise-suppr">Supprimer</button>' : ''}
      <button class="btn btn-primary" id="prise-ok" style="flex:1">${prise ? 'Enregistrer' : 'Ajouter'}</button>`,
  });

  const el = id => document.getElementById(id);
  el('prise-noms').addEventListener('click', e => {
    const b = e.target.closest('[data-nom]');
    if (b) el('prise-nom').value = b.dataset.nom;
  });

  const recherche = _brancherRecherche(el);

  if (!prise) _recentes().then(liste => {
    const bloc = el('prise-recentes');
    if (!bloc || !liste.length) return;
    bloc.hidden = false;
    bloc.querySelector('.choix').innerHTML = liste.map((r, i) =>
      `<button type="button" data-i="${i}">${escapeHtml(r.nom)}, ${_n(r.calories)} kcal</button>`).join('');
    bloc.addEventListener('click', e => {
      const r = liste[e.target.closest('[data-i]')?.dataset.i];
      if (!r) return;
      recherche.vider(); // la prise remise remplace ce qui était choisi
      el('prise-nom').value = r.nom;
      for (const [id, k] of [['prise-cal', 'calories'], ['prise-prot', 'proteines'], ['prise-gluc', 'glucides'], ['prise-lip', 'lipides']]) el(id).value = _nombre(r[k]);
    });
  });

  el('prise-ok').addEventListener('click', async () => {
    const num = id => Math.max(0, parseFloat(el(id).value) || 0);
    const nom = el('prise-nom').value.trim();
    const proteines = num('prise-prot'), glucides = num('prise-gluc'), lipides = num('prise-lip');
    const calories = el('prise-cal').value.trim() === '' ? Math.round(proteines * 4 + glucides * 4 + lipides * 9) : num('prise-cal');
    if (!nom) { showToast('Dis ce que tu as mangé', 'warning'); return; }

    const btn = el('prise-ok');
    btn.disabled = true; // pas de doublon sur un double appui
    try {
      await _enregistrerPrise(prise?.id, { ...(prise ? {} : { date }), nom, calories, proteines, glucides, lipides, heure: el('prise-heure').value || null });
      closeModal();
      showToast(prise ? 'Corrigé' : 'Ajouté', 'success');
      await renderJournal(section, date);
    } catch {
      btn.disabled = false;
      showToast('Erreur lors de l’enregistrement', 'error');
    }
  });

  el('prise-suppr')?.addEventListener('click', async () => {
    if (!await confirmDialog(`Supprimer « ${prise.nom || 'Repas'} » ?`)) return;
    try {
      const { error } = await supabase.from('nutrition').delete().eq('id', prise.id);
      if (error) throw error;
      closeModal();
      showToast('Supprimé', 'success');
      await renderJournal(section, date);
    } catch {
      showToast('Erreur lors de la suppression', 'error');
    }
  });
}

// Recherche d'aliments : chaque aliment choisi a sa quantité, et les totaux
// du formulaire suivent. On n'ajoute que la différence, pour garder ce qui a
// été saisi à la main ou ce que contenait déjà la prise corrigée.
function _brancherRecherche(el) {
  const champ = el('alim-q'), zone = el('alim-resultats'), liste = el('alim-choisis');
  const CHAMPS = { cal: 'prise-cal', p: 'prise-prot', g: 'prise-gluc', l: 'prise-lip' };
  let choisis = [], proposes = [], compte = totalAliments([]), nomAuto = '', demande = 0;

  const reporter = () => {
    const total = totalAliments(choisis);
    const ligneTotal = liste.querySelector('.alim-total');
    if (ligneTotal) ligneTotal.textContent = `En tout : ${_n(total.cal)} kcal, ${_n(total.p)} g de protéines`;
    const lu = k => parseFloat(el(CHAMPS[k]).value) || 0;
    // Calories vides : elles valent celles des macros, comme à l'enregistrement.
    const avant = { cal: el('prise-cal').value.trim() === '' ? lu('p') * 4 + lu('g') * 4 + lu('l') * 9 : lu('cal'), p: lu('p'), g: lu('g'), l: lu('l') };
    for (const k in CHAMPS) {
      const v = Math.max(0, avant[k] - compte[k] + total[k]);
      // Le compte garde l'arrondi affiché, sinon l'écart grossit à chaque chiffre tapé.
      const affiche = k === 'cal' ? Math.round(v) : Math.round(v * 10) / 10;
      el(CHAMPS[k]).value = affiche;
      compte[k] = total[k] + affiche - v;
    }
    const nom = el('prise-nom');
    if (!nom.value.trim() || nom.value === nomAuto) nom.value = nomAuto = nomDuRepas(choisis);
  };

  const kcal = c => `${_n(c.aliment.cal * c.grammes / 100)} kcal`;
  const dessiner = () => {
    liste.innerHTML = choisis.map((c, i) => `
      <div class="alim-choisi" data-i="${i}">
        <span>${escapeHtml(c.aliment.nom)}<small>${kcal(c)}</small></span>
        <label><input class="form-input" type="number" inputmode="decimal" min="0" max="5000" step="any" value="${c.grammes}" aria-label="Quantité en grammes, ${escapeHtml(c.aliment.nom)}"> g</label>
        <button type="button" data-retirer aria-label="Retirer ${escapeHtml(c.aliment.nom)}">×</button>
      </div>`).join('') + (choisis.length > 1 ? '<p class="alim-total"></p>' : '');
  };

  const montrer = (aliments, texte, { enLigne = false, message = '' } = {}) => {
    proposes = aliments;
    zone.innerHTML = `
      ${enLigne ? '' : `<button type="button" class="lien" data-marques>Chercher « ${escapeHtml(texte)} » dans les marques</button>`}
      <p class="focus-hint">${message || (enLigne ? 'Calories pour 100 g.' : 'Calories pour 100 g. Cru ou cuit : prends ce que tu pèses.')}</p>
      ${aliments.map((a, i) => `
        <button type="button" class="alim-ligne" data-i="${i}">
          <span>${escapeHtml(a.nom)}${a.marque ? `<small>${escapeHtml(a.marque)}</small>` : ''}</span>
          <b>${_n(a.cal)} kcal</b></button>`).join('')}
      <p class="focus-hint">${enLigne ? 'Source : Open Food Facts, fiches remplies par des volontaires.'
        : 'Source : Ciqual 2025, Anses. La recherche dans les marques envoie le mot à Open Food Facts.'}</p>`;
  };

  const chercher = async () => {
    const moi = ++demande, texte = champ.value.trim();
    if (texte.length < 2) { zone.innerHTML = ''; return; }
    try {
      const trouves = chercherDans(await chargerCiqual(), texte);
      if (moi === demande) montrer(trouves, texte, { message: trouves.length ? '' : 'Rien dans les aliments courants. Essaie un mot plus simple ou les marques.' });
    } catch {
      if (moi === demande) montrer([], texte, { message: 'La liste des aliments n’a pas pu être chargée.' });
    }
  };
  champ.addEventListener('input', chercher);
  champ.addEventListener('keydown', e => { if (e.key === 'Enter') champ.blur(); });

  zone.addEventListener('click', async e => {
    if (e.target.closest('[data-marques]')) {
      const moi = ++demande, texte = champ.value.trim();
      e.target.closest('button').disabled = true;
      e.target.closest('button').textContent = 'Recherche en cours…';
      try {
        const trouves = await chercherProduits(texte);
        if (moi === demande) montrer(trouves, texte, { enLigne: true, message: trouves.length ? '' : 'Aucun produit avec ses valeurs complètes.' });
      } catch {
        if (moi === demande) montrer([], texte, { message: navigator.onLine ? 'Open Food Facts ne répond pas. Réessaie dans une minute.' : 'Tu es hors ligne : seuls les aliments courants sont disponibles.' });
      }
      return;
    }
    const aliment = proposes[e.target.closest('[data-i]')?.dataset.i];
    if (!aliment) return;
    demande++;
    choisis.push({ aliment, grammes: 100 });
    champ.value = ''; zone.innerHTML = '';
    dessiner(); reporter();
    const quantite = liste.querySelector('.alim-choisi:last-of-type input');
    quantite.focus(); quantite.select();
  });

  liste.addEventListener('input', e => {
    const ligne = e.target.closest('[data-i]'), c = choisis[ligne.dataset.i];
    c.grammes = Math.min(5000, Math.max(0, parseFloat(e.target.value) || 0));
    ligne.querySelector('small').textContent = kcal(c);
    reporter();
  });
  liste.addEventListener('click', e => {
    if (!e.target.closest('[data-retirer]')) return;
    choisis.splice(e.target.closest('[data-i]').dataset.i, 1);
    dessiner(); reporter();
  });

  return { vider() { choisis = []; compte = totalAliments([]); nomAuto = ''; dessiner(); } };
}

const _nombre = x => x == null ? '' : String(Number(x));

async function renderObjectifs(section) {
  const content = section.querySelector('#nutri-content');
  content.innerHTML = skeletonNutri();

  try {
    const { getProfilPhysique } = await import('./profil.js');
    const [{ data: objectifs }, physique] = await Promise.all([
      supabase.from('objectifs_nutrition').select('*').eq('user_id', currentUser.id).maybeSingle(),
      getProfilPhysique(),
    ]);

    const obj = objectifs || { calories: 2000, proteines: 150, glucides: 200, lipides: 70 };

    const imc  = calcIMC(physique?.poids_kg, physique?.taille_cm);
    const bmr  = calcMetabolismeBase(physique?.poids_kg, physique?.taille_cm, physique?.age, physique?.sexe);
    const tdee   = calcDepenseTotale(bmr, physique?.frequence);
    const reco   = calcCaloriesRecommandees(tdee, physique?.objectif);
    const macros = calcMacrosRecommandees(reco, physique?.poids_kg, physique?.objectif);

    content.innerHTML = `
      <div class="page-section">
        <h3 class="section-title" style="margin-bottom:var(--space-3)">Bilan métabolique</h3>
        ${imc && bmr && tdee ? `
        <div class="card">
          <div style="display:flex;justify-content:space-around;text-align:center;gap:var(--space-2)">
            <div>
              <p class="card-value" style="font-size:var(--font-size-xl)">${imc.toFixed(1)}</p>
              <p class="card-label">IMC</p>
              <p style="font-size:10px;color:var(--text-muted);margin-top:2px">${imcCategorie(imc)}</p>
            </div>
            <div>
              <p class="card-value" style="font-size:var(--font-size-xl)">${bmr}</p>
              <p class="card-label">Métabolisme de base</p>
              <p style="font-size:10px;color:var(--text-muted);margin-top:2px">kcal/j au repos</p>
            </div>
            <div>
              <p class="card-value" style="font-size:var(--font-size-xl)">${tdee}</p>
              <p class="card-label">Dépense totale</p>
              <p style="font-size:10px;color:var(--text-muted);margin-top:2px">kcal/j estimés</p>
            </div>
          </div>
          ${reco ? `
          <div style="margin-top:var(--space-4);padding-top:var(--space-4);border-top:1px solid var(--border);
            display:flex;justify-content:space-between;align-items:center;gap:var(--space-3)">
            <div>
              <p class="card-label">Recommandé pour ton objectif</p>
              <p class="card-value" style="color:var(--color-primary)">${reco}<span class="card-unit"> kcal/j</span></p>
              ${macros ? `<p style="font-size:11px;color:var(--text-muted);margin-top:2px">
                P ${macros.proteines}g · G ${macros.glucides}g · L ${macros.lipides}g</p>` : ''}
            </div>
            <button class="btn btn-secondary btn-sm" id="btn-apply-reco">Utiliser</button>
          </div>` : ''}
        </div>` : `
        <div class="card">
          <p style="color:var(--text-muted);font-size:var(--font-size-sm)">
            Renseigne ton âge, ta taille, ton sexe, ton poids et ton objectif dans ton
            <a href="#" id="link-profil-metabo" style="color:var(--color-primary);font-weight:700">profil</a>
            pour estimer tes besoins caloriques.
          </p>
        </div>`}
      </div>

      <div class="page-section">
        <h3 class="section-title" style="margin-bottom:var(--space-3)">Objectifs quotidiens</h3>
        <div class="card" style="display:flex;flex-direction:column;gap:var(--space-4)">
          <div class="form-group">
            <label class="form-label">Calories (kcal)</label>
            <input class="form-input" id="obj-cal" type="number" min="0" value="${obj.calories}">
          </div>
          <div class="grid-2">
            <div class="form-group">
              <label class="form-label">Protéines (g)</label>
              <input class="form-input" id="obj-prot" type="number" min="0" value="${obj.proteines}">
            </div>
            <div class="form-group">
              <label class="form-label">Glucides (g)</label>
              <input class="form-input" id="obj-gluc" type="number" min="0" value="${obj.glucides}">
            </div>
            <div class="form-group">
              <label class="form-label">Lipides (g)</label>
              <input class="form-input" id="obj-lip" type="number" min="0" value="${obj.lipides}">
            </div>
          </div>
          <button class="btn btn-primary btn-full" id="btn-save-objectifs">Enregistrer</button>
        </div>
      </div>`;

    content.querySelector('#btn-apply-reco')?.addEventListener('click', () => {
      const calInp = content.querySelector('#obj-cal');
      if (calInp) calInp.value = reco;
      if (macros) {
        const protInp = content.querySelector('#obj-prot');
        const glucInp = content.querySelector('#obj-gluc');
        const lipInp  = content.querySelector('#obj-lip');
        if (protInp) protInp.value = macros.proteines;
        if (glucInp) glucInp.value = macros.glucides;
        if (lipInp)  lipInp.value  = macros.lipides;
      }
      showToast('Valeurs appliquées — n\'oublie pas d\'enregistrer', 'info');
    });
    content.querySelector('#link-profil-metabo')?.addEventListener('click', e => {
      e.preventDefault();
      navigate('profil');
    });

    content.querySelector('#btn-save-objectifs')?.addEventListener('click', async () => {
      const calories  = parseFloat(content.querySelector('#obj-cal')?.value)  || 0;
      const proteines = parseFloat(content.querySelector('#obj-prot')?.value) || 0;
      const glucides  = parseFloat(content.querySelector('#obj-gluc')?.value) || 0;
      const lipides   = parseFloat(content.querySelector('#obj-lip')?.value)  || 0;

      try {
        const { error } = await supabase.from('objectifs_nutrition').upsert({
          user_id: currentUser.id,
          calories, proteines, glucides, lipides,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id' });
        if (error) throw error;
        showToast('Objectifs enregistrés !', 'success');
      } catch {
        showToast('Erreur lors de l\'enregistrement', 'error');
      }
    });
  } catch {
    content.innerHTML = `<p style="color:var(--text-muted);text-align:center;padding:var(--space-6)">Erreur de chargement</p>`;
  }
}
