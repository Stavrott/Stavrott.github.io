import { afficherSante } from '../js/sante.js';
import { currentUser, getUserPrenom } from '../js/auth.js';
import { supabase }  from '../js/supabase.js';
import { navigate }  from '../js/router.js';
import { showToast, todayStr, confirmDialog, escapeHtml, lsGet, lsSet, formatDate } from '../js/utils.js';
import { lineChartHTML, fmtNum } from '../js/perf.js';

const OBJECTIFS = [
  { value: 'hypertrophie', label: 'Prise de masse',    desc: 'Développer la masse musculaire' },
  { value: 'force',        label: 'Force',              desc: 'Augmenter les performances max' },
  { value: 'seche',        label: 'Sèche',              desc: 'Réduire la masse grasse' },
  { value: 'endurance',    label: 'Endurance',          desc: 'Améliorer le cardio et l\'endurance' },
  { value: 'maintenance',  label: 'Maintien',           desc: 'Maintenir la condition actuelle' },
];

const NIVEAUX = [
  { value: 'debutant',      label: 'Débutant',      desc: 'Moins d\'un an d\'entraînement' },
  { value: 'intermediaire', label: 'Intermédiaire', desc: 'Entre 1 et 3 ans d\'entraînement' },
  { value: 'avance',        label: 'Avancé',        desc: 'Plus de 3 ans d\'entraînement' },
];

const FREQUENCES = [
  { value: 2, label: '2× par semaine' },
  { value: 3, label: '3× par semaine' },
  { value: 4, label: '4× par semaine' },
  { value: 5, label: '5×+ par semaine' },
];

const LIEUX = [
  { value: 'salle',    label: 'Salle de sport' },
  { value: 'domicile', label: 'À domicile' },
  { value: 'mixte',    label: 'Les deux' },
];

const SEXES = [
  { value: 'homme', label: 'Homme' },
  { value: 'femme', label: 'Femme' },
  { value: 'autre', label: 'Non précisé' },
];

const EQUIPEMENTS_ALL = [
  { value: 'corps',      label: 'Poids du corps' },
  { value: 'halteres',   label: 'Haltères' },
  { value: 'barre',      label: 'Barre + disques' },
  { value: 'machines',   label: 'Machines guidées' },
  { value: 'cables',     label: 'Câbles / Poulies' },
  { value: 'elastiques', label: 'Élastiques' },
  { value: 'banc',       label: 'Banc' },
];

// ── Lookup helpers ─────────────────────────────────────────────────────

function labelOf(list, value) {
  return list.find(i => i.value === value)?.label ?? '—';
}

// ── Export pour le drawer ──────────────────────────────────────────────

// Dernier poids lu sur cet appareil, pour estimer les calories sans réseau.
const _poidsKey = () => `forme_poids_${currentUser?.id ?? 'anon'}`;
export const getPoidsConnu = () => lsGet(_poidsKey());

export async function getPoidsActuel() {
  try {
    const [{ data: hist, error: e1 }, { data: profil, error: e2 }] = await Promise.all([
      supabase.from('historique_poids').select('poids_kg').eq('user_id', currentUser.id)
        .order('date', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('profils').select('poids_kg').eq('user_id', currentUser.id).maybeSingle(),
    ]);
    if (e1 || e2) return getPoidsConnu();
    const poids = hist?.poids_kg ?? profil?.poids_kg ?? null;
    lsSet(_poidsKey(), poids);
    return poids;
  } catch { return getPoidsConnu(); }
}

// Données nécessaires au calcul IMC / métabolisme (page Nutrition).
export async function getProfilPhysique() {
  try {
    const [{ data: profil }, poids] = await Promise.all([
      supabase.from('profils').select('age, sexe, taille_cm, objectif, frequence').eq('user_id', currentUser.id).maybeSingle(),
      getPoidsActuel(),
    ]);
    return { ...(profil ?? {}), poids_kg: poids };
  } catch { return null; }
}

export async function getProfilSummary() {
  try {
    const { data } = await supabase
      .from('profils')
      .select('objectif, niveau')
      .eq('user_id', currentUser.id)
      .maybeSingle();
    if (!data) return null;
    return {
      objectifLabel: labelOf(OBJECTIFS, data.objectif),
      niveauLabel:   labelOf(NIVEAUX,   data.niveau),
    };
  } catch { return null; }
}

// ── Point d'entrée ────────────────────────────────────────────────────

export async function loadProfil(section) {
  section.innerHTML = `<div style="text-align:center;padding:var(--space-8)"><div class="spinner" style="margin:0 auto"></div></div>`;

  const [profil, histPoids] = await Promise.all([
    _fetchProfil(),
    _fetchHistPoids(),
  ]);

  _render(section, profil, histPoids);
}

// ── Données ───────────────────────────────────────────────────────────

async function _fetchProfil() {
  try {
    const { data } = await supabase
      .from('profils')
      .select('*')
      .eq('user_id', currentUser.id)
      .maybeSingle();
    return data ?? {};
  } catch { return {}; }
}

async function _fetchHistPoids() {
  try {
    const { data } = await supabase
      .from('historique_poids')
      .select('date, poids_kg')
      .eq('user_id', currentUser.id)
      .order('date', { ascending: false })
      .limit(60);
    return data ?? [];
  } catch { return []; }
}

// ── Rendu principal ───────────────────────────────────────────────────

function _render(section, profil, histPoids) {
  const prenom       = getUserPrenom() || 'Utilisateur';
  const poidsActuel  = histPoids[0]?.poids_kg ?? profil.poids_kg ?? null;
  const today        = todayStr();
  const hasToday     = histPoids[0]?.date === today;

  const objectif     = OBJECTIFS.find(o => o.value === profil.objectif);
  const niveau       = NIVEAUX.find(n => n.value === profil.niveau);
  // L'objectif hebdo se règle désormais de 1 à 7 depuis l'accueil.
  const frequenceLabel = FREQUENCES.find(f => f.value === profil.frequence)?.label
    ?? (profil.frequence ? `${profil.frequence}× par semaine` : null);
  const lieuLabel    = labelOf(LIEUX, profil.lieu);
  const sexeLabel    = labelOf(SEXES, profil.sexe);
  const equipements  = Array.isArray(profil.equipements) ? profil.equipements : [];

  const jour = d => formatDate(`${d}T12:00`, { year: true });
  // Écart avec la mesure la plus ancienne des 30 derniers jours.
  const limite = Date.now() - 30 * 86400000;
  const repere = histPoids.filter(p => new Date(p.date).getTime() >= limite).at(-1);
  const ecart  = repere && repere !== histPoids[0] ? Math.round((histPoids[0].poids_kg - repere.poids_kg) * 10) / 10 : null;
  const tendance = ecart == null ? '' : ecart === 0
    ? ` Stable depuis le ${formatDate(`${repere.date}T12:00`)}.`
    : ` ${ecart > 0 ? '+' : '−'}${fmtNum(Math.abs(ecart))} kg depuis le ${formatDate(`${repere.date}T12:00`)}.`;

  const entete = (titre, id) => `
      <div class="section-header">
        <h3 class="section-title">${titre}</h3>
        <button class="lien" id="${id}" aria-label="Modifier : ${titre}">Modifier</button>
      </div>`;

  section.innerHTML = `
    <div class="page-section">
      <h2 class="ecran-titre">${escapeHtml(prenom)}</h2>
      <p class="profil-texte" style="overflow-wrap:anywhere">${escapeHtml(currentUser.email)}</p>
    </div>

    <div class="page-section">
      <h3 class="section-title">Poids</h3>
      ${poidsActuel
        ? `<p class="grand-chiffre">${fmtNum(poidsActuel)} <span>kg</span></p>
           <p class="profil-texte">${hasToday ? 'Mesuré aujourd’hui.' : histPoids[0] ? `Mesuré le ${jour(histPoids[0].date)}.` : 'Indiqué dans ton profil.'}${tendance}</p>`
        : `<p class="profil-texte">Ajoute une première mesure pour suivre ton poids.</p>`}
      ${histPoids.length >= 2 ? `<div class="profil-courbe">${
        lineChartHTML([...histPoids].reverse().map(p => ({ t: new Date(p.date).getTime(), y: Number(p.poids_kg) })), { fmt: y => `${fmtNum(y)} kg`, bestLabel: 'maximum' })}</div>` : ''}
      ${hasToday
        ? `<button class="btn btn-secondary btn-full" id="btn-update-poids">Corriger la mesure du jour</button>`
        : `<button class="btn btn-primary btn-full" id="btn-log-poids">Ajouter mon poids du jour</button>`}
      ${histPoids.length ? `
        <details class="profil-mesures">
          <summary>${histPoids.length > 1 ? 'Voir les dernières mesures' : 'Voir la mesure'}</summary>
          <div class="item-list">
            ${histPoids.slice(0, 10).map(p => `
              <div class="list-item">
                <div class="item-body">
                  <p class="item-title">${fmtNum(p.poids_kg)} kg</p>
                  <p class="item-subtitle">${jour(p.date)}</p>
                </div>
                <button class="icon-btn" data-del-poids="${p.date}" aria-label="Supprimer la mesure du ${jour(p.date)}">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                    <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/>
                  </svg>
                </button>
              </div>`).join('')}
          </div>
        </details>` : ''}
    </div>

    <div class="page-section">
      ${entete('Mon entraînement', 'btn-edit-programme')}
      <dl class="lignes">
        ${_row('Objectif',  objectif?.label ?? '—')}
        ${_row('Niveau',    niveau?.label ?? '—')}
        ${_row('Fréquence', frequenceLabel ?? '—')}
        ${_row('Lieu',      profil.lieu ? lieuLabel : '—')}
      </dl>
    </div>

    <div class="page-section">
      ${entete('Mon matériel', 'btn-edit-equip')}
      <p class="profil-texte">${equipements.map(v => EQUIPEMENTS_ALL.find(e => e.value === v)?.label).filter(Boolean).join(', ') || 'Rien d’indiqué pour l’instant.'}</p>
    </div>

    <div class="page-section">
      ${entete('Sur moi', 'btn-edit-identite')}
      <dl class="lignes">
        ${_row('Âge',    profil.age       ? `${profil.age} ans`      : '—')}
        ${_row('Sexe',   profil.sexe      ? sexeLabel                : '—')}
        ${_row('Taille', profil.taille_cm ? `${profil.taille_cm} cm` : '—')}
      </dl>
    </div>

    <div class="page-section" id="profil-sante"></div>

    <div class="page-section">
      <button class="list-item clickable" id="btn-coaching" style="width:100%;text-align:left">
        <span class="item-body">
          <span class="item-title" style="display:block">Mon coach et mes membres</span>
          <span class="item-subtitle" style="display:block;white-space:normal">Rejoindre un coach, ou inviter des membres et leur donner tes programmes</span>
        </span>
        <span class="item-arrow"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg></span>
      </button>
    </div>`;

  afficherSante(section.querySelector('#profil-sante')).catch(() => {});
  section.querySelector('#btn-log-poids')?.addEventListener('click',    () => _openPoidsModal(false, section));
  section.querySelector('#btn-update-poids')?.addEventListener('click', () => _openPoidsModal(true,  section));
  section.querySelector('#btn-edit-identite')?.addEventListener('click',  () => _openIdentiteModal(profil,  section));
  section.querySelector('#btn-edit-programme')?.addEventListener('click', () => _openProgrammeModal(profil, section));
  section.querySelector('#btn-edit-equip')?.addEventListener('click',     () => _openEquipModal(profil, section));
  section.querySelector('#btn-coaching')?.addEventListener('click', () => navigate('programmes', { tab: 'coach' }));

  section.querySelectorAll('[data-del-poids]').forEach(btn => {
    btn.addEventListener('click', () => _deletePoids(btn.dataset.delPoids, section));
  });
}

// ── Helper ligne de données ────────────────────────────────────────────

const _row = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;

// ── Reload helper ─────────────────────────────────────────────────────

async function _reload(section) {
  const [p, h] = await Promise.all([_fetchProfil(), _fetchHistPoids()]);
  _render(section, p, h);
}

// ── Modal identité ────────────────────────────────────────────────────

function _openIdentiteModal(profil, section) {
  const overlay = _createOverlay(`
    <h3 style="font-weight:800;margin-bottom:var(--space-5)">Profil personnel</h3>
    <div style="display:flex;flex-direction:column;gap:var(--space-4);margin-bottom:var(--space-5)">
      <div class="form-group">
        <label class="form-label">Âge</label>
        <input class="form-input" id="m-age" type="number" min="10" max="100"
          value="${profil.age ?? ''}" placeholder="25" inputmode="numeric">
      </div>
      <div class="form-group">
        <label class="form-label">Sexe</label>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${SEXES.map(s => `
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;padding:8px 14px;
              border-radius:var(--radius-md);border:2px solid ${profil.sexe === s.value ? 'var(--color-primary)' : 'var(--border)'};
              background:${profil.sexe === s.value ? 'var(--color-primary-light)' : ''};flex:1;min-width:80px;justify-content:center">
              <input type="radio" name="m-sexe" value="${s.value}" ${profil.sexe === s.value ? 'checked' : ''} style="display:none">
              <span style="font-size:var(--font-size-sm);font-weight:600;color:${profil.sexe === s.value ? 'var(--color-primary)' : ''}">${s.label}</span>
            </label>`).join('')}
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Taille (cm)</label>
        <input class="form-input" id="m-taille" type="number" min="100" max="250"
          value="${profil.taille_cm ?? ''}" placeholder="178" inputmode="numeric">
      </div>
    </div>
    <div style="display:flex;gap:var(--space-3)">
      <button class="btn btn-secondary" id="m-cancel" style="flex:1">Annuler</button>
      <button class="btn btn-primary" id="m-save" style="flex:2">Enregistrer</button>
    </div>`);

  // Highlight radio on click
  overlay.querySelectorAll('input[name="m-sexe"]').forEach(r => {
    r.addEventListener('change', () => {
      overlay.querySelectorAll('label').forEach(l => {
        const inp = l.querySelector('input[name="m-sexe"]');
        if (!inp) return;
        l.style.borderColor = inp.checked ? 'var(--color-primary)' : 'var(--border)';
        l.style.background  = inp.checked ? 'var(--color-primary-light)' : '';
        l.querySelector('span').style.color = inp.checked ? 'var(--color-primary)' : '';
      });
    });
  });

  overlay.querySelector('#m-cancel').addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });

  overlay.querySelector('#m-save').addEventListener('click', async () => {
    const age    = parseInt(overlay.querySelector('#m-age').value)    || null;
    const taille = parseInt(overlay.querySelector('#m-taille').value) || null;
    const sexe   = overlay.querySelector('input[name="m-sexe"]:checked')?.value || null;
    try {
      const { error } = await supabase.from('profils').upsert({ user_id: currentUser.id, age, taille_cm: taille, sexe }, { onConflict: 'user_id' });
      if (error) throw error;
      showToast('Profil mis à jour', 'success');
      overlay.remove();
      await _reload(section);
    } catch { showToast('Erreur lors de l\'enregistrement', 'error'); }
  });
}

// ── Modal programme ───────────────────────────────────────────────────

function _openProgrammeModal(profil, section) {
  const overlay = _createOverlay(`
    <h3 style="font-weight:800;margin-bottom:var(--space-5)">Mon programme</h3>
    <div style="display:flex;flex-direction:column;gap:var(--space-5);margin-bottom:var(--space-5)">

      <div>
        <p class="form-label" style="margin-bottom:8px">Objectif</p>
        <div style="display:flex;flex-direction:column;gap:6px">
          ${OBJECTIFS.map(o => `
            <button class="list-item clickable prog-opt" data-field="objectif" data-value="${o.value}"
              style="width:100%;text-align:left;border:2px solid ${profil.objectif === o.value ? 'var(--color-primary)' : 'var(--border)'};
                background:${profil.objectif === o.value ? 'var(--color-primary-light)' : ''}">
              <div class="item-body">
                <p class="item-title" style="color:${profil.objectif === o.value ? 'var(--color-primary)' : ''}">${o.label}</p>
                <p class="item-subtitle">${o.desc}</p>
              </div>
            </button>`).join('')}
        </div>
      </div>

      <div>
        <p class="form-label" style="margin-bottom:8px">Niveau</p>
        <div style="display:flex;flex-direction:column;gap:6px">
          ${NIVEAUX.map(n => `
            <button class="list-item clickable prog-opt" data-field="niveau" data-value="${n.value}"
              style="width:100%;text-align:left;border:2px solid ${profil.niveau === n.value ? 'var(--color-primary)' : 'var(--border)'};
                background:${profil.niveau === n.value ? 'var(--color-primary-light)' : ''}">
              <div class="item-body">
                <p class="item-title" style="color:${profil.niveau === n.value ? 'var(--color-primary)' : ''}">${n.label}</p>
                <p class="item-subtitle">${n.desc}</p>
              </div>
            </button>`).join('')}
        </div>
      </div>

      <div>
        <p class="form-label" style="margin-bottom:8px">Fréquence</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${FREQUENCES.map(f => `
            <button class="prog-opt chip ${profil.frequence === f.value ? 'active' : ''}"
              data-field="frequence" data-value="${f.value}" data-type="int"
              style="flex:1;min-width:100px">${f.label}</button>`).join('')}
        </div>
      </div>

      <div>
        <p class="form-label" style="margin-bottom:8px">Lieu</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${LIEUX.map(l => `
            <button class="prog-opt chip ${profil.lieu === l.value ? 'active' : ''}"
              data-field="lieu" data-value="${l.value}"
              style="flex:1">${l.label}</button>`).join('')}
        </div>
      </div>

    </div>
    <div style="display:flex;gap:var(--space-3)">
      <button class="btn btn-secondary" id="prog-cancel" style="flex:1">Annuler</button>
      <button class="btn btn-primary" id="prog-save" style="flex:2">Enregistrer</button>
    </div>`);

  // State
  const sel = {
    objectif:  profil.objectif  || null,
    niveau:    profil.niveau    || null,
    frequence: profil.frequence || null,
    lieu:      profil.lieu      || null,
  };

  overlay.querySelectorAll('.prog-opt').forEach(btn => {
    btn.addEventListener('click', () => {
      const field = btn.dataset.field;
      const val   = btn.dataset.type === 'int' ? parseInt(btn.dataset.value) : btn.dataset.value;
      sel[field]  = val;

      overlay.querySelectorAll(`.prog-opt[data-field="${field}"]`).forEach(b => {
        const isSelected = (btn.dataset.type === 'int' ? parseInt(b.dataset.value) : b.dataset.value) === val;
        // list-item style
        if (b.classList.contains('list-item')) {
          b.style.borderColor = isSelected ? 'var(--color-primary)' : 'var(--border)';
          b.style.background  = isSelected ? 'var(--color-primary-light)' : '';
          const title = b.querySelector('.item-title');
          if (title) title.style.color = isSelected ? 'var(--color-primary)' : '';
        }
        // chip style
        if (b.classList.contains('chip')) {
          b.classList.toggle('active', isSelected);
        }
      });
    });
  });

  overlay.querySelector('#prog-cancel').addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });

  overlay.querySelector('#prog-save').addEventListener('click', async () => {
    try {
      const { error } = await supabase.from('profils').upsert({
        user_id:   currentUser.id,
        objectif:  sel.objectif,
        niveau:    sel.niveau,
        frequence: sel.frequence,
        lieu:      sel.lieu,
      }, { onConflict: 'user_id' });
      if (error) throw error;
      showToast('Programme mis à jour', 'success');
      overlay.remove();
      await _reload(section);
    } catch { showToast('Erreur lors de l\'enregistrement', 'error'); }
  });
}

// ── Modal équipements ─────────────────────────────────────────────────

function _openEquipModal(profil, section) {
  const equip = Array.isArray(profil.equipements) ? [...profil.equipements] : [];

  const overlay = _createOverlay(`
    <h3 style="font-weight:800;margin-bottom:var(--space-5)">Mes équipements</h3>
    <p style="color:var(--text-muted);font-size:var(--font-size-sm);margin-bottom:var(--space-4)">Sélectionnez tout ce dont vous disposez</p>
    <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:var(--space-6)">
      ${EQUIPEMENTS_ALL.map(e => `
        <button class="chip equip-chip ${equip.includes(e.value) ? 'active' : ''}"
          data-value="${e.value}">${e.label}</button>`).join('')}
    </div>
    <div style="display:flex;gap:var(--space-3)">
      <button class="btn btn-secondary" id="eq-cancel" style="flex:1">Annuler</button>
      <button class="btn btn-primary" id="eq-save" style="flex:2">Enregistrer</button>
    </div>`);

  overlay.querySelectorAll('.equip-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const val = chip.dataset.value;
      if (equip.includes(val)) {
        equip.splice(equip.indexOf(val), 1);
        chip.classList.remove('active');
      } else {
        equip.push(val);
        chip.classList.add('active');
      }
    });
  });

  overlay.querySelector('#eq-cancel').addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });

  overlay.querySelector('#eq-save').addEventListener('click', async () => {
    try {
      const { error } = await supabase.from('profils').upsert({ user_id: currentUser.id, equipements: equip }, { onConflict: 'user_id' });
      if (error) throw error;
      showToast('Équipements mis à jour', 'success');
      overlay.remove();
      await _reload(section);
    } catch { showToast('Erreur lors de l\'enregistrement', 'error'); }
  });
}

// ── Modal log poids ───────────────────────────────────────────────────

function _openPoidsModal(isUpdate, section) {
  const overlay = _createOverlay(`
    <h3 style="font-weight:800;margin-bottom:var(--space-5)">${isUpdate ? 'Modifier le poids' : 'Enregistrer le poids'}</h3>
    <div class="form-group" style="margin-bottom:var(--space-5)">
      <label class="form-label">Poids (kg)</label>
      <!-- type="text" et non "number" : sur un clavier français la touche
           décimale est une virgule, qu'un champ number refuse — la valeur lue
           est alors vide, et l'enregistrement échouait sans qu'on voie pourquoi.
           inputmode="decimal" garde le pavé numérique sur mobile. -->
      <input class="form-input" id="poids-input" type="text" inputmode="decimal"
        placeholder="ex: 75,5" style="font-size:var(--font-size-2xl);font-weight:900;text-align:center">
    </div>
    <div style="display:flex;gap:var(--space-3)">
      <button class="btn btn-secondary" id="poids-cancel" style="flex:1">Annuler</button>
      <button class="btn btn-primary" id="poids-save" style="flex:2">Enregistrer</button>
    </div>`);

  setTimeout(() => overlay.querySelector('#poids-input')?.focus(), 80);

  overlay.querySelector('#poids-cancel').addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });

  overlay.querySelector('#poids-save').addEventListener('click', async () => {
    const brut = overlay.querySelector('#poids-input').value.trim().replace(',', '.');
    const val = parseFloat(brut);
    if (!Number.isFinite(val) || val < 20 || val > 300) {
      showToast('Entrez un poids entre 20 et 300 kg', 'warning'); return;
    }
    try {
      const { error } = await supabase.from('historique_poids').upsert({
        user_id: currentUser.id, date: todayStr(), poids_kg: val,
      }, { onConflict: 'user_id,date' });
      if (error) throw error;
      showToast('Poids enregistré', 'success');
      overlay.remove();
      await _reload(section);
    } catch (e) {
      // Le message de la base plutôt qu'un échec générique : sans lui, une
      // contrainte manquante et une coupure réseau se ressemblent à l'écran.
      console.error('[poids] enregistrement', e);
      showToast(`Enregistrement impossible : ${e?.message ?? e}`, 'error', 8000);
    }
  });
}

// ── Supprimer une entrée de poids ─────────────────────────────────────

async function _deletePoids(date, section) {
  if (!await confirmDialog('Supprimer cette mesure ?')) return;
  try {
    const { error } = await supabase.from('historique_poids').delete()
      .eq('user_id', currentUser.id).eq('date', date);
    if (error) throw error;
    showToast('Mesure supprimée', 'success');
    await _reload(section);
  } catch { showToast('Erreur', 'error'); }
}

// ── Overlay générique bottom-sheet ────────────────────────────────────

function _createOverlay(innerHTML) {
  const overlay = document.createElement('div');
  overlay.style.cssText = `position:fixed;inset:0;background:rgba(0,0,0,.6);backdrop-filter:blur(4px);
    display:flex;align-items:flex-end;justify-content:center;z-index:300`;
  overlay.innerHTML = `
    <div style="background:var(--surface);border-radius:var(--radius-xl) var(--radius-xl) 0 0;
      width:100%;max-width:560px;padding:var(--space-6);max-height:90vh;overflow-y:auto">
      ${innerHTML}
    </div>`;
  document.body.appendChild(overlay);
  return overlay;
}
