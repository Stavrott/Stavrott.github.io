// Page Nutrition — calories, macros, micro-nutriments
import { currentUser }  from '../js/auth.js';
import { supabase }     from '../js/supabase.js';
import { showToast, todayStr, openModal, closeModal, confirmDialog, escapeHtml } from '../js/utils.js';
import { calcIMC, imcCategorie, calcMetabolismeBase, calcDepenseJour, calcDepenseTotale, calcCaloriesRecommandees, calcMacrosRecommandees } from '../js/calories.js';
import { navigate } from '../js/router.js';
import { corpsRempliHTML } from '../js/body-map.js';
import { localKey, addDays } from '../js/pulse-ui.js';
import { depenseReelle, FENETRE_JOURS } from '../js/adaptatif.js';
import { fmtNum } from '../js/perf.js';
import { chargerCiqual, chercherDans, lirePhrase, chercherProduits, totalAliments, nomDuRepas } from '../js/aliments.js';
import { lirePas } from '../js/sante.js';
import { lireEau, noterEau, objectifEau, saveObjectifEau, MAX_ML } from '../js/eau.js';
import { boutonsScanHTML, brancherScan } from '../js/scan.js';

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
    const [{ data: repas, error }, { data: objectifs }, { data: seancesJour }, physique, eau, pas] = await Promise.all([
      supabase.from('nutrition').select('*').eq('user_id', currentUser.id).eq('date', date).order('created_at'),
      supabase.from('objectifs_nutrition').select('*').eq('user_id', currentUser.id).maybeSingle(),
      supabase.from('seances').select('calories_estimees').eq('user_id', currentUser.id).eq('date', date),
      getProfilPhysique().catch(() => null),
      lireEau(date),
      lirePas(date),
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

    // Sans profil complet, pas de bilan approximatif.
    const bmr = calcMetabolismeBase(physique?.poids_kg, physique?.taille_cm, physique?.age, physique?.sexe);
    const seances = (seancesJour ?? []).reduce((t, x) => t + (x.calories_estimees || 0), 0);
    const jour = { bmr, pas, seances, poidsKg: physique?.poids_kg, tailleCm: physique?.taille_cm };
    const depense = calcDepenseJour(jour)?.total ?? null;
    const brule = calcDepenseJour({ ...jour, part: estAuj ? (Date.now() - new Date().setHours(0, 0, 0, 0)) / 864e5 : 1 });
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

      <section class="brule" aria-label="Calories brûlées">
        ${brule ? `<h3>${estAuj ? 'Déjà brûlé' : 'Brûlé'} : environ ${kcal(brule.total)} kcal</h3>
        <ul><li><span>Ton corps au quotidien</span><b>${kcal(brule.base)} kcal</b></li>
          ${pas ? `<li><span>Marche, ${kcal(pas)} pas</span><b>${kcal(brule.marche)} kcal</b></li>` : ''}
          ${seances ? `<li><span>Séance</span><b>${kcal(seances)} kcal</b></li>` : ''}</ul>` : ''}
        <p class="manger-bilan">${depense
        ? `${estAuj ? `Sur la journée entière : environ <strong>${kcal(depense)} kcal</strong>. ` : ''}${!prises.length ? '' : estAuj
          ? `Pour l’instant, tu as mangé ${kcal(Math.abs(ecart))} kcal ${ecart > 0 ? 'de plus' : 'de moins'}.`
          : `Tu as mangé ${kcal(Math.abs(ecart))} kcal ${ecart > 0 ? 'de plus' : 'de moins'}.`}`
        : 'Complète ton <a href="#" data-profil>profil</a> (poids, taille, âge, sexe) pour voir ce que tu dépenses.'}</p>
      </section>

      <section class="eau" aria-label="Eau"></section>
      <p class="manger-conseil" hidden></p>`;

    content.querySelectorAll('[data-jour]').forEach(b => b.addEventListener('click', () => {
      _jour = localKey(addDays(new Date(`${date}T12:00:00`), Number(b.dataset.jour)));
      renderJournal(section, _jour);
    }));
    content.querySelector('[data-ajout]').addEventListener('click', () => ouvrirPrise(section, date));
    content.querySelectorAll('[data-prise]').forEach(b => b.addEventListener('click', () =>
      ouvrirPrise(section, date, prises.find(r => String(r.id) === b.dataset.prise))));
    content.querySelector('[data-profil]')?.addEventListener('click', e => { e.preventDefault(); navigate('profil'); });
    _brancherEau(content.querySelector('.eau'), date, eau, physique?.sexe);
    if (estAuj) _signalerObjectif(section, content.querySelector('.manger-conseil'), objectifs, physique);
  } catch {
    if (demande !== _demande) return;
    content.innerHTML = `<p style="color:var(--text-muted);text-align:center;padding:var(--space-6)">Erreur de chargement</p>`;
  }
}

// ── Eau ────────────────────────────────────────────────────────────────

const _litres = ml => `${(ml / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} L`;

function _brancherEau(zone, date, ml, sexe) {
  const dessiner = () => {
    const but = objectifEau(sexe), reste = but - ml;
    zone.innerHTML = `
      <div class="eau-tete"><h3>${!ml ? 'Pas encore d’eau notée' : reste > 0 ? `Encore ${_litres(reste)} d’eau` : 'Assez bu pour la journée'}</h3>
        <button type="button" class="lien" data-eau-but aria-label="Modifier l’objectif d’eau, ${_litres(but)}">${_litres(ml)} sur ${_litres(but)}</button></div>
      <p class="eau-jauge"><s style="width:${Math.min(100, ml / but * 100)}%"></s></p>
      <div class="choix">
        <button type="button" data-eau="250">Verre, 25 cl</button>
        <button type="button" data-eau="500">Gourde, 50 cl</button>
        <button type="button" data-eau="-250" aria-label="Retirer 25 cl" ${ml ? '' : 'disabled'}>− 25 cl</button>
      </div>`;
  };
  zone.addEventListener('click', e => {
    const b = e.target.closest('[data-eau]');
    if (b) {
      ml = noterEau(date, ml + Number(b.dataset.eau));
      dessiner();
      const suite = zone.querySelector(`[data-eau="${b.dataset.eau}"]`);
      (suite.disabled ? zone.querySelector('[data-eau]') : suite).focus();
    }
    if (e.target.closest('[data-eau-but]')) {
      openModal({
        title: 'Objectif d’eau',
        body: `<div class="form-group"><label class="form-label" for="eau-but">Par jour, en litres</label>
          <input class="form-input" id="eau-but" type="number" inputmode="decimal" min="0.5" max="${MAX_ML / 1000}" step="0.1" value="${objectifEau(sexe) / 1000}">
          <p class="focus-hint">Repère : 2 L de boissons pour un homme, 1,6 L pour une femme, plus quand tu transpires. Gardé sur cet appareil.</p></div>`,
        footer: '<button class="btn btn-primary" id="eau-ok" style="flex:1">Enregistrer</button>',
      });
      document.getElementById('eau-ok').addEventListener('click', () => {
        const v = Math.round(parseFloat(document.getElementById('eau-but').value) * 1000);
        if (!(v >= 500 && v <= MAX_ML)) { showToast('Indique entre 0,5 et 10 litres', 'warning'); return; }
        saveObjectifEau(v);
        closeModal();
        dessiner();
      });
    }
  });
  dessiner();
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
        <div class="form-group"><label class="form-label" for="alim-q">Dis ce que tu as mangé</label>
          <input class="form-input" id="alim-q" type="search" maxlength="120" autocomplete="off" enterkeyhint="search" placeholder="Tartine de brioche avec confiture">
          <div id="alim-resultats" aria-live="polite"></div>
          ${boutonsScanHTML()}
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
  const scan = brancherScan(document.querySelector('#modal-body .prise-form'), recherche.ajouter);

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
      scan.arreter();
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
  let choisis = [], proposes = [], phrase = [], compte = totalAliments([]), nomAuto = '', demande = 0;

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

  // Une quantité se compte en `unite` (tasse, œuf…) quand l'aliment en a une,
  // sinon en grammes. `grammes` suit toujours : c'est lui qui fait les calories.
  const regler = (c, n, unite = c.unite) => {
    c.unite = unite;
    c.grammes = Math.min(5000, Math.max(0, n * (unite?.g ?? 1)));
    c.n = c.grammes / (unite?.g ?? 1);
  };
  const kcal = c => `${_n(c.aliment.cal * c.grammes / 100)} kcal${c.unite ? `, environ ${_n(c.grammes)} g` : ''}`;
  const champN = c => `<input class="form-input" type="number" inputmode="decimal" min="0" step="any" value="${Math.round(c.n * 100) / 100}" aria-label="Quantité, ${c.unite?.nom ?? 'grammes'}, ${escapeHtml(c.aliment.nom)}">`;
  const dessiner = () => {
    liste.innerHTML = choisis.map((c, i) => {
      const unites = c.aliment.portions ?? [];
      return `
      <div class="alim-choisi" data-i="${i}">
        <span>${escapeHtml(c.aliment.nom)}<small>${kcal(c)}</small></span>
        ${unites.length ? '' : `<label>${champN(c)} g</label>`}
        <button type="button" data-retirer aria-label="Retirer ${escapeHtml(c.aliment.nom)}">×</button>
        ${unites.length ? `<div class="alim-compte">
          <div class="alim-pas"><button type="button" data-pas="-1" aria-label="Moins">−</button>${champN(c)}<button type="button" data-pas="1" aria-label="Plus">+</button></div>
          <div class="choix">${[...unites, null].map((u, j) =>
            `<button type="button" data-unite="${j}" aria-pressed="${c.unite === (u ?? undefined)}">${u?.nom ?? 'Grammes'}</button>`).join('')}</div>
        </div>` : ''}
      </div>`;
    }).join('') + (choisis.length > 1 ? '<p class="alim-total"></p>' : '');
  };

  const boutonMarques = texte => `<button type="button" class="lien" data-marques>Chercher « ${escapeHtml(texte)} » dans les marques</button>`;
  const montrer = (aliments, texte, { enLigne = false, message = '' } = {}) => {
    proposes = aliments;
    zone.innerHTML = `
      ${enLigne ? '' : boutonMarques(texte)}
      <p class="focus-hint">${message || (enLigne ? 'Calories pour 100 g.' : 'Calories pour la quantité indiquée, sinon pour 100 g.')}</p>
      ${aliments.map((a, i) => `
        <button type="button" class="alim-ligne" data-i="${i}">
          <span>${escapeHtml(a.nom)}${a.marque ? `<small>${escapeHtml(a.marque)}</small>` : ''}${a.portions?.length ? `<small>${a.portions[0].nom}, ${a.portions[0].g} g</small>` : ''}</span>
          <b>${_n(a.cal * (a.portions?.[0]?.g ?? 100) / 100)} kcal</b></button>`).join('')}
      <p class="focus-hint">${enLigne ? 'Source : Open Food Facts, fiches remplies par des volontaires.'
        : 'Source : Ciqual 2025, Anses. La recherche dans les marques envoie le mot à Open Food Facts.'}</p>`;
  };

  const montrerPhrase = ({ lus, inconnus }, texte) => {
    phrase = lus.map(({ aliment, n, unite }) => { const c = { aliment }; regler(c, n, unite); return c; });
    const quantite = c => c.unite ? `${_nombre(Math.round(c.n * 100) / 100)} × ${c.unite.nom.toLowerCase()}, environ ${_n(c.grammes)} g` : `${_n(c.grammes)} g`;
    zone.innerHTML = `
      ${phrase.map(c => `<div class="alim-ligne"><span>${escapeHtml(c.aliment.nom)}<small>${quantite(c)}</small></span>
        <b>${_n(c.aliment.cal * c.grammes / 100)} kcal</b></div>`).join('')}
      ${inconnus.length ? `<p class="focus-hint">Pas trouvé : ${escapeHtml(inconnus.join(', '))}. Cherche-le à part.</p>` : ''}
      <button type="button" class="btn btn-secondary" data-phrase>${phrase.length > 1 ? `Prendre les ${phrase.length}` : 'Prendre'}</button>
      ${boutonMarques(texte)}
      <p class="focus-hint">Poids moyens. Tu pourras changer la quantité juste après. Source : Ciqual 2025, Anses.</p>`;
  };

  const chercher = async () => {
    const moi = ++demande, texte = champ.value.trim();
    if (texte.length < 2) { zone.innerHTML = ''; return; }
    try {
      const table = await chargerCiqual(), trouves = chercherDans(table, texte);
      if (moi !== demande) return;
      const lue = trouves.length ? null : lirePhrase(table, texte);
      if (lue?.lus.length) montrerPhrase(lue, texte);
      else montrer(trouves, texte, { message: trouves.length ? '' : 'Rien dans les aliments courants. Essaie un mot plus simple ou les marques.' });
    } catch {
      if (moi === demande) montrer([], texte, { message: 'La liste des aliments n’a pas pu être chargée.' });
    }
  };
  const prendre = nouveaux => {
    demande++;
    choisis.push(...nouveaux);
    champ.value = ''; zone.innerHTML = '';
    dessiner(); reporter();
  };
  const ajouter = (aliment, grammes) => {
    const c = { aliment }, unite = grammes === undefined ? aliment.portions?.[0] : undefined;
    regler(c, unite ? 1 : grammes ?? 100, unite);
    prendre([c]);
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
    if (e.target.closest('[data-phrase]')) {
      const premier = choisis.length;
      prendre(phrase);
      liste.querySelector(`[data-i="${premier}"] input`).focus({ preventScroll: true });
      return;
    }
    const aliment = proposes[e.target.closest('[data-i]')?.dataset.i];
    if (!aliment) return;
    ajouter(aliment);
    if (aliment.portions?.length) { liste.querySelector('.alim-choisi:last-of-type [data-pas="1"]').focus(); return; }
    const quantite = liste.querySelector('.alim-choisi:last-of-type input');
    quantite.focus(); quantite.select();
  });

  liste.addEventListener('input', e => {
    const ligne = e.target.closest('[data-i]'), c = choisis[ligne.dataset.i];
    regler(c, parseFloat(e.target.value) || 0);
    ligne.querySelector('small').textContent = kcal(c);
    reporter();
  });
  liste.addEventListener('click', e => {
    const b = e.target.closest('[data-pas], [data-unite]');
    if (b) {
      const i = b.closest('[data-i]').dataset.i, c = choisis[i];
      if (b.dataset.pas) {
        // Une moitié reste possible : demi-tasse, demi-avocat.
        const sens = Number(b.dataset.pas), pas = c.unite ? 1 : 10;
        regler(c, sens < 0 && c.n <= pas ? pas / 2 : c.n === pas / 2 ? pas : c.n + sens * pas);
      } else {
        const u = c.aliment.portions[b.dataset.unite];
        // Passer aux grammes garde la quantité ; changer de portion repart de 1,
        // sauf dans la même famille : 2 couches normales deviennent 2 couches fines.
        const mots = x => x.nom.toLowerCase().split(' ').filter(m => m.length > 1);
        const famille = u && c.unite && mots(u).some(m => mots(c.unite).includes(m));
        if (u) regler(c, famille ? c.n : 1, u); else regler(c, c.grammes, null);
        c.unite ??= undefined;
      }
      dessiner(); reporter();
      liste.querySelector(`[data-i="${i}"] ${b.dataset.pas ? `[data-pas="${b.dataset.pas}"]` : `[data-unite="${b.dataset.unite}"]`}`).focus();
      return;
    }
    if (!e.target.closest('[data-retirer]')) return;
    choisis.splice(e.target.closest('[data-i]').dataset.i, 1);
    dessiner(); reporter();
  });

  return { ajouter, vider() { choisis = []; compte = totalAliments([]); nomAuto = ''; dessiner(); } };
}

const _nombre = x => x == null ? '' : String(Number(x));

// ── Objectifs ──────────────────────────────────────────────────────────
// L'objectif conseillé suit le poids réel dès qu'il y a assez de pesées et de
// repas notés ; avant, il vient de la formule. Il n'est jamais changé tout seul.

const _kcal = n => _n(n).toLocaleString('fr-FR');
const _pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;

async function _conseil(physique) {
  const poids = physique?.poids_kg;
  const bmr = calcMetabolismeBase(poids, physique?.taille_cm, physique?.age, physique?.sexe);
  if (!bmr) return null;
  const formule = calcDepenseTotale(bmr, physique.frequence);
  const imc = calcIMC(poids, physique.taille_cm);

  const aujourdhui = todayStr();
  const depuis = localKey(addDays(new Date(`${aujourdhui}T12:00:00`), -FENETRE_JOURS));
  const [pesees, prises] = await Promise.all([
    supabase.from('historique_poids').select('date, poids_kg').eq('user_id', currentUser.id).gte('date', depuis),
    supabase.from('nutrition').select('date, calories').eq('user_id', currentUser.id).gte('date', depuis),
  ]);
  if (pesees.error || prises.error) throw pesees.error || prises.error;

  const reel = depenseReelle({ pesees: pesees.data, prises: prises.data, aujourdhui, bmr, formule });
  const depense = reel.etat === 'ok' ? reel.depense : formule;
  const calories = calcCaloriesRecommandees(depense, physique.objectif, { bmr, imc });
  return { reel, depense, bmr, imc, calories, ...calcMacrosRecommandees(calories, poids, physique.objectif) };
}

// Sous 100 kcal d'écart, changer d'objectif n'apporterait rien.
const _aChanger = (conseil, objectifs) => !objectifs || Math.abs(conseil.calories - Number(objectifs.calories)) >= 100;

async function _signalerObjectif(section, ligne, objectifs, physique) {
  try {
    const c = await _conseil(physique);
    if (c?.reel.etat !== 'ok' || !_aChanger(c, objectifs) || !ligne.isConnected) return;
    ligne.innerHTML = `D’après ton poids des dernières semaines, vise plutôt <strong>${_kcal(c.calories)} kcal</strong> par jour. <button class="lien">Voir pourquoi</button>`;
    ligne.hidden = false;
    ligne.querySelector('button').addEventListener('click', () => section.querySelector('.tab[data-tab="objectifs"]').click());
  } catch { /* un conseil absent ne gêne pas la journée */ }
}

function _explication({ reel }) {
  if (reel.etat === 'ok') {
    const s = Math.abs(reel.parSemaine);
    const poids = s < 0.1 ? 'ton poids est resté stable' : `ton poids a ${reel.parSemaine > 0 ? 'monté' : 'baissé'} de ${fmtNum(s)} kg par semaine`;
    return `Calculé sur tes ${FENETRE_JOURS} derniers jours : tu as mangé environ ${_kcal(reel.mange)} kcal par jour (${reel.jours} jours bien notés) et ${poids}.`;
  }
  if (reel.etat === 'incoherent') return 'Estimation d’après ton profil. Tes repas notés ne collent pas avec ton poids : il en manque sans doute. Note tout pendant deux semaines pour un calcul plus juste.';
  const manque = [
    reel.pesees && _pluriel(reel.pesees, 'pesée'),
    reel.jours && `${_pluriel(reel.jours, 'jour')} de repas complets`,
  ].filter(Boolean);
  const recul = reel.etendue ? `${manque.length ? ', avec' : ''} au moins deux semaines entre la première et la dernière pesée` : '';
  return `Estimation d’après ton profil. Pour la caler sur ton poids réel, il faut encore ${manque.join(' et ')}${recul}.`;
}

async function renderObjectifs(section) {
  const content = section.querySelector('#nutri-content');
  const demande = ++_demande;
  content.innerHTML = skeletonNutri();

  try {
    const { getProfilPhysique } = await import('./profil.js');
    const [{ data: objectifs, error }, physique] = await Promise.all([
      supabase.from('objectifs_nutrition').select('*').eq('user_id', currentUser.id).maybeSingle(),
      getProfilPhysique(),
    ]);
    if (error) throw error;
    const c = await _conseil(physique);
    if (demande !== _demande) return;

    const obj = objectifs || { calories: 2000, proteines: 150, glucides: 200, lipides: 70 };
    const changer = c && _aChanger(c, objectifs);
    const champ = (id, label, v) => `
      <div class="form-group"><label class="form-label" for="${id}">${label}</label>
        <input class="form-input" id="${id}" type="number" inputmode="numeric" min="0" value="${_n(v)}"></div>`;

    content.innerHTML = `
      <div class="page-section">
        ${c ? `
        <h2 class="ecran-titre">Tu dépenses environ ${_kcal(c.depense)} kcal par jour.</h2>
        <p class="profil-texte" id="conseil-texte">${_explication(c)}</p>
        <dl class="lignes conseil-lignes">
          <div><dt>Conseillé pour ton objectif</dt><dd>${_kcal(c.calories)} <span>kcal</span></dd></div>
          <div><dt>Protéines, glucides, lipides</dt><dd>${c.proteines}, ${c.glucides}, ${c.lipides}&nbsp;<span>g</span></dd></div>
          <div><dt>Au repos</dt><dd>${_kcal(c.bmr)} <span>kcal</span></dd></div>
          <div><dt>IMC</dt><dd>${fmtNum(c.imc)} <span>${imcCategorie(c.imc).toLowerCase()}</span></dd></div>
        </dl>
        ${changer ? `<button class="btn btn-primary btn-full" id="btn-apply-reco">Passer à ${_kcal(c.calories)} kcal</button>`
          : '<p class="profil-texte">Ton objectif actuel convient, garde-le.</p>'}` : `
        <h2 class="ecran-titre">Combien manger ?</h2>
        <p class="profil-texte">Indique ton âge, ta taille, ton sexe et ton poids dans ton <a href="#" id="link-profil-metabo" class="lien">profil</a> pour le savoir.</p>`}
      </div>

      <div class="page-section">
        <h3 class="section-title">Ton objectif par jour</h3>
        <div class="prise-form">
          ${champ('obj-cal', 'Calories', obj.calories)}
          <div class="grid-3">
            ${champ('obj-prot', 'Protéines (g)', obj.proteines)}
            ${champ('obj-gluc', 'Glucides (g)', obj.glucides)}
            ${champ('obj-lip', 'Lipides (g)', obj.lipides)}
          </div>
          <button class="btn ${changer ? 'btn-secondary' : 'btn-primary'} btn-full" id="btn-save-objectifs">Enregistrer</button>
        </div>
      </div>`;

    const enregistrer = async (btn, valeurs) => {
      btn.disabled = true;
      try {
        const { error: refus } = await supabase.from('objectifs_nutrition').upsert({
          user_id: currentUser.id, ...valeurs, updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id' });
        if (refus) throw refus;
        showToast('Objectif enregistré', 'success');
        if (content.contains(btn)) await renderObjectifs(section);
      } catch {
        btn.disabled = false;
        showToast('Erreur lors de l’enregistrement', 'error');
      }
    };
    const lu = id => Math.max(0, parseFloat(content.querySelector(id).value) || 0);
    content.querySelector('#btn-apply-reco')?.addEventListener('click', e =>
      enregistrer(e.currentTarget, { calories: c.calories, proteines: c.proteines, glucides: c.glucides, lipides: c.lipides }));
    content.querySelector('#btn-save-objectifs').addEventListener('click', e =>
      enregistrer(e.currentTarget, { calories: lu('#obj-cal'), proteines: lu('#obj-prot'), glucides: lu('#obj-gluc'), lipides: lu('#obj-lip') }));
    content.querySelector('#link-profil-metabo')?.addEventListener('click', e => { e.preventDefault(); navigate('profil'); });
  } catch {
    if (demande !== _demande) return;
    content.innerHTML = `<p style="color:var(--text-muted);text-align:center;padding:var(--space-6)">Erreur de chargement</p>`;
  }
}
