// ── Correction d'une séance terminée ──────────────────────────────────
// Ouvert depuis le détail d'une séance. Rien n'est écrit avant
// « Enregistrer » ; tout part ensuite par la file hors-ligne, et seulement
// ce qui a changé. Les records et le programme suivent dans une tâche, une
// fois les séries corrigées en base.

import { currentUser } from '../js/auth.js';
import { supabase } from '../js/supabase.js';
import { showToast, openModal, closeModal, escapeHtml, localDateStr, calc1RM } from '../js/utils.js';
import { metricFields, FIELD_DB_COLUMN, DEFAULT_METRIC_TYPE, formatFieldValue, fieldInputAttrs, parseFieldValue, isDureeField } from '../js/metrics.js';
import { SET_TYPES, setTypeOf, setTypeClass } from '../js/set-types.js';
import { estimateCaloriesSeance, musclesTravailles } from '../js/calories.js';
import { enqueueInsert, enqueueUpdate, enqueueDelete, enqueueTask, registerTask, flushQueue, hasPending, newRowId } from '../js/sync-queue.js';
import { fetchAll, sessionsOf } from '../js/perf.js';

const _DUREE_MAX_MIN = 300; // au-delà, la page Séances signale une durée incohérente
const _VALEUR_MAX = 9999;

let _ed = null; // { seance, exos, supprimees, biblio, onSaved }

const _num = v => (v == null || v === '' ? null : Number(v));

// ── Ouverture ─────────────────────────────────────────────────────────

export async function openSeanceEdit(seanceId, onSaved) {
  _ed = null;
  openModal({
    title: 'Modifier la séance',
    body: `<div style="padding:var(--space-4);text-align:center"><div class="spinner" style="margin:0 auto"></div></div>`,
    footer: `
      <button class="btn btn-secondary" id="btn-edit-cancel">Annuler</button>
      <button class="btn btn-primary" id="btn-edit-save" style="flex:1" disabled>Enregistrer</button>`,
  });
  // Un appui à côté de la fenêtre ne doit pas jeter les corrections.
  document.getElementById('modal-overlay').onclick = null;
  document.getElementById('btn-edit-cancel')?.addEventListener('click', closeModal);

  const body = document.getElementById('modal-body');
  try {
    await flushQueue(); // les écritures en attente d'abord : on corrige la dernière version
    const { getAllExercices } = await import('./exercices.js');
    const [resSeance, resSeries, biblio] = await Promise.all([
      supabase.from('seances').select('id, nom, date, duree_minutes, notes, calories_estimees').eq('id', seanceId).maybeSingle(),
      supabase.from('series')
        .select('id, exercice_nom, numero_serie, poids_kg, repetitions, duree_s, vitesse_kmh, inclinaison_pct, resistance, type_serie, created_at')
        .eq('seance_id', seanceId).order('created_at').order('numero_serie'),
      getAllExercices(),
    ]);
    if (resSeance.error || resSeries.error || !resSeance.data) throw resSeance.error ?? resSeries.error ?? new Error('introuvable');
    if (!document.getElementById('btn-edit-save')) return; // fenêtre remplacée entre-temps

    _ed = { seance: resSeance.data, exos: _grouper(resSeries.data ?? [], biblio), supprimees: [], biblio, onSaved };
    _ed.avant = _pourCalories(_ed.exos);
    _ed.nomsAvant = _ed.exos.map(e => e.nom).join('\n');
    _render(body);
    const btn = document.getElementById('btn-edit-save');
    btn.disabled = false;
    btn.addEventListener('click', _save);
  } catch {
    body.innerHTML = `<p style="color:var(--text-muted);text-align:center;padding:var(--space-6)">Chargement impossible. Vérifie ta connexion et réessaie.</p>`;
  }
}

function _grouper(rows, biblio) {
  const parNom = new Map();
  for (const r of rows) {
    if (!parNom.has(r.exercice_nom)) parNom.set(r.exercice_nom, []);
    parNom.get(r.exercice_nom).push(r);
  }
  return [...parNom].map(([nom, lignes]) => {
    const type = typeDepuisSeries(biblio.find(e => e.nom === nom)?.type_metrique, lignes);
    return {
      nom, type_metrique: type,
      sets: lignes.map(row => ({
        row, id: row.id, created_at: row.created_at, type: setTypeOf(row.type_serie),
        raw: Object.fromEntries(metricFields(type).map(f => [f.key, String(formatFieldValue(f, _num(row[FIELD_DB_COLUMN[f.key]])))])),
      })),
    };
  });
}

// Type de l'exercice d'après la bibliothèque, sauf si les séries
// enregistrées disent autre chose (exercice supprimé ou modifié depuis).
export function typeDepuisSeries(connu, lignes) {
  const enDuree = lignes.some(r => r.duree_s != null && r.poids_kg == null && r.repetitions == null);
  if (connu && (connu !== 'kg_reps') === enDuree) return connu;
  if (!enDuree) return DEFAULT_METRIC_TYPE;
  if (lignes.some(r => r.resistance != null)) return 'cardio_machine';
  if (lignes.some(r => r.vitesse_kmh != null || r.inclinaison_pct != null)) return 'cardio_basique';
  return 'isometrique';
}

// ── Affichage ─────────────────────────────────────────────────────────

function _render(body) {
  const s = _ed.seance;
  body.innerHTML = `
    <div class="sedit">
      <div class="form-group">
        <label class="form-label" for="sedit-nom">Nom</label>
        <input class="form-input" id="sedit-nom" type="text" value="${escapeHtml(s.nom)}">
      </div>
      <div class="sedit-duo">
        <div class="form-group">
          <label class="form-label" for="sedit-date">Date</label>
          <input class="form-input" id="sedit-date" type="date" value="${escapeHtml(s.date)}" max="${localDateStr()}">
        </div>
        <div class="form-group">
          <label class="form-label" for="sedit-duree">Durée (min)</label>
          <input class="form-input" id="sedit-duree" type="number" inputmode="numeric" min="1" value="${s.duree_minutes ?? ''}">
        </div>
      </div>
      <div id="sedit-exos"></div>
      <div class="form-group">
        <label class="form-label" for="sedit-ajout">Ajouter un exercice oublié</label>
        <div class="sedit-ajout">
          <input class="form-input" id="sedit-ajout" type="text" list="sedit-biblio" placeholder="Nom de l'exercice" autocomplete="off">
          <button class="btn btn-secondary" id="btn-sedit-ajout">Ajouter</button>
        </div>
        <datalist id="sedit-biblio">${_ed.biblio.map(e => `<option value="${escapeHtml(e.nom)}"></option>`).join('')}</datalist>
      </div>
      <div class="form-group">
        <label class="form-label" for="sedit-notes">Notes</label>
        <textarea class="form-input" id="sedit-notes" rows="3">${escapeHtml(s.notes ?? '')}</textarea>
      </div>
    </div>`;

  const zone = body.querySelector('#sedit-exos');
  _renderExos(zone);
  zone.addEventListener('input', _onInput);
  zone.addEventListener('change', _onInput);
  zone.addEventListener('click', e => {
    const b = e.target.closest('[data-sedit]');
    if (!b) return;
    const ei = Number(b.dataset.exo);
    if (b.dataset.sedit === 'del') _retirer(ei, Number(b.dataset.set));
    else _ajouterSerie(_ed.exos[ei]);
    _renderExos(zone);
  });
  body.querySelector('#btn-sedit-ajout').addEventListener('click', () => {
    const champ = body.querySelector('#sedit-ajout');
    const nom = champ.value.trim().toLowerCase();
    const exo = _ed.biblio.find(e => e.nom.toLowerCase() === nom);
    if (!exo) { showToast('Choisis un exercice de la liste', 'warning'); return; }
    let cible = _ed.exos.find(e => e.nom === exo.nom);
    if (!cible) {
      cible = { nom: exo.nom, type_metrique: exo.type_metrique ?? DEFAULT_METRIC_TYPE, sets: [] };
      _ed.exos.push(cible);
    }
    _ajouterSerie(cible);
    champ.value = '';
    _renderExos(zone);
  });
}

function _renderExos(zone) {
  zone.innerHTML = _ed.exos.map((exo, ei) => {
    if (!exo.sets.length) return '';
    const fields = metricFields(exo.type_metrique);
    return `
      <div class="sedit-exo">
        <p class="sedit-exo-nom">${escapeHtml(exo.nom)}</p>
        ${exo.sets.map((set, si) => `
          <div class="sedit-row">
            <span class="sedit-type">
              <span class="set-num ${setTypeClass(set.type)}" aria-hidden="true">${SET_TYPES[set.type].court || si + 1}</span>
              <select data-exo="${ei}" data-set="${si}" data-type aria-label="Type de la série ${si + 1}">
                ${Object.entries(SET_TYPES).map(([k, t]) => `<option value="${k}" ${k === set.type ? 'selected' : ''}>${escapeHtml(t.label)}</option>`).join('')}
              </select>
            </span>
            ${fields.map(f => `
              <label class="sedit-champ">
                <input class="set-input" ${fieldInputAttrs(f)} data-exo="${ei}" data-set="${si}" data-field="${f.key}"
                  value="${escapeHtml(set.raw[f.key] ?? '')}" aria-label="${escapeHtml(f.header)}, série ${si + 1}">
                ${isDureeField(f) ? '' : `<span>${escapeHtml(f.short)}</span>`}
              </label>`).join('')}
            <button class="icon-btn sedit-del" data-sedit="del" data-exo="${ei}" data-set="${si}" aria-label="Supprimer la série ${si + 1}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>
            </button>
          </div>`).join('')}
        <button class="btn btn-ghost btn-sm" data-sedit="add" data-exo="${ei}">+ Ajouter une série</button>
      </div>`;
  }).join('');
}

function _onInput(e) {
  const { exo, set, field } = e.target.dataset;
  const s = _ed.exos[Number(exo)]?.sets[Number(set)];
  if (!s) return;
  if (field) {
    s.raw[field] = e.target.value;
    e.target.classList.remove('sedit-erreur');
  } else if ('type' in e.target.dataset && e.type === 'change') {
    s.type = setTypeOf(e.target.value);
    _renderExos(document.getElementById('sedit-exos'));
  }
}

function _retirer(ei, si) {
  const [set] = _ed.exos[ei].sets.splice(si, 1);
  if (set?.row) _ed.supprimees.push({ id: set.id, nom: _ed.exos[ei].nom });
}

function _ajouterSerie(exo) {
  const modele = exo.sets.at(-1);
  // Datée juste après la série qui précède, pour garder l'ordre de la séance.
  const base = modele?.created_at
    ?? _ed.exos.flatMap(e => e.sets.map(s => s.created_at)).sort((a, b) => new Date(a) - new Date(b)).at(-1)
    ?? new Date(`${_ed.seance.date}T12:00:00`).toISOString();
  exo.sets.push({
    row: null, id: newRowId(), created_at: new Date(new Date(base).getTime() + 1000).toISOString(),
    type: modele?.type ?? setTypeOf(),
    raw: Object.fromEntries(metricFields(exo.type_metrique).map(f => [f.key, modele?.raw[f.key] ?? String(formatFieldValue(f, f.default ?? null))])),
  });
}

// ── Enregistrement ────────────────────────────────────────────────────

const _pourCalories = exos => exos.map(e => ({
  nom: e.nom, type_metrique: e.type_metrique,
  sets: e.sets.map(s => ({ done: true, duree: 'duree' in s.raw ? parseFieldValue(metricFields(e.type_metrique).find(f => f.key === 'duree'), s.raw.duree) : null })),
}));

// Valeurs saisies d'une série, en colonnes de la base. `erreur` : champ à revoir.
function _valeurs(exo, set) {
  const cols = {};
  for (const f of metricFields(exo.type_metrique)) {
    const v = parseFieldValue(f, String(set.raw[f.key] ?? '').trim());
    const requis = f.key === 'reps' || f.key === 'duree';
    const max = isDureeField(f) ? 86400 : _VALEUR_MAX;
    const illisible = v == null && String(set.raw[f.key] ?? '').trim() !== '';
    if (illisible || (requis && !(v > 0)) || v < 0 || v > max) return { erreur: f.key };
    cols[FIELD_DB_COLUMN[f.key]] = v;
  }
  return { cols };
}

const _inchangee = (exo, set) => set.row && set.type === setTypeOf(set.row.type_serie)
  && metricFields(exo.type_metrique).every(f => String(set.raw[f.key]) === String(formatFieldValue(f, _num(set.row[FIELD_DB_COLUMN[f.key]]))));

async function _save() {
  const { seance, exos, supprimees, biblio, onSaved } = _ed;
  const val = id => document.getElementById(id).value.trim();

  const nom = val('sedit-nom');
  const date = val('sedit-date');
  const duree = Number(val('sedit-duree'));
  const dureeMax = Math.max(_DUREE_MAX_MIN, seance.duree_minutes ?? 0);
  if (!nom) { showToast('Indique un nom de séance', 'warning'); return; }
  if (!date || date > localDateStr()) { showToast('La date ne peut pas être vide ou dans le futur', 'warning'); return; }
  if (!Number.isInteger(duree) || duree < 1 || duree > dureeMax) { showToast(`La durée doit être entre 1 et ${dureeMax} minutes`, 'warning'); return; }
  if (supprimees.length && !exos.some(e => e.sets.length)) {
    showToast('Il ne reste aucune série : supprime plutôt la séance', 'warning'); return;
  }

  // 1. Tout vérifier avant d'écrire quoi que ce soit.
  const ecritures = [];
  const touches = new Set(supprimees.map(s => s.nom));
  const corrections = []; // charges corrigées, à reporter dans le programme
  const jours = date === seance.date ? 0 : _ecartJours(exos, date);
  const instants = exos.flatMap(e => e.sets.map(s => s.created_at));
  for (const [ei, exo] of exos.entries()) {
    for (const [si, set] of exo.sets.entries()) {
      const numero = si + 1;
      const created_at = _decaler(set.created_at, jours);
      instants.push(created_at);
      if (_inchangee(exo, set)) {
        const ch = {};
        if (set.row.numero_serie !== numero && supprimees.some(s => s.nom === exo.nom)) ch.numero_serie = numero;
        if (jours) { ch.created_at = created_at; touches.add(exo.nom); }
        if (Object.keys(ch).length) ecritures.push(() => enqueueUpdate('series', set.id, ch));
        continue;
      }
      const { cols, erreur } = _valeurs(exo, set);
      if (erreur) {
        const champ = document.querySelector(`#sedit-exos [data-exo="${ei}"][data-set="${si}"][data-field="${erreur}"]`);
        champ?.classList.add('sedit-erreur');
        champ?.focus();
        showToast(`Valeur à revoir : ${exo.nom}, série ${numero}`, 'warning');
        return;
      }
      touches.add(exo.nom);
      if (!set.row) {
        ecritures.push(() => enqueueInsert('series', {
          id: set.id, user_id: currentUser.id, seance_id: seance.id, exercice_nom: exo.nom,
          numero_serie: numero, type_serie: set.type, created_at, ...cols,
        }));
        continue;
      }
      const ch = { type_serie: set.type, numero_serie: numero, ...cols };
      if (jours) ch.created_at = created_at;
      ecritures.push(() => enqueueUpdate('series', set.id, ch));
      for (const f of metricFields(exo.type_metrique)) {
        const avant = _num(set.row[FIELD_DB_COLUMN[f.key]]), apres = cols[FIELD_DB_COLUMN[f.key]];
        if (avant !== apres) corrections.push({ exo: exo.nom, index: set.row.numero_serie - 1, champ: f.key, avant, apres });
      }
    }
  }

  const changes = {};
  if (nom !== seance.nom) changes.nom = nom;
  if (date !== seance.date) changes.date = date;
  if (duree !== seance.duree_minutes) changes.duree_minutes = duree;
  const notes = val('sedit-notes') || null;
  if (notes !== (seance.notes || null)) changes.notes = notes;

  // Calories : la valeur d'origine est ajustée en proportion, pour garder le
  // poids de corps du jour de la séance.
  const reste = exos.filter(e => e.sets.length);
  if (seance.calories_estimees && seance.duree_minutes && (changes.duree_minutes || touches.size)) {
    const avant = estimateCaloriesSeance(_ed.avant, seance.duree_minutes, 80);
    const apres = estimateCaloriesSeance(_pourCalories(reste), duree, 80);
    const kcal = avant && apres ? Math.round(seance.calories_estimees * apres / avant) : seance.calories_estimees;
    if (kcal !== seance.calories_estimees) changes.calories_estimees = kcal;
  }
  if (reste.map(e => e.nom).join('\n') !== _ed.nomsAvant) {
    const muscles = musclesTravailles(reste.map(e => ({ sets: [{ done: true }], muscles: biblio.find(b => b.nom === e.nom)?.muscles })));
    changes.muscles_travailles = muscles.length ? muscles : null;
  }

  if (!ecritures.length && !supprimees.length && !Object.keys(changes).length) { closeModal(); return; }

  // 2. Écrire, dans l'ordre : suppressions, séries, séance, puis ce qui en dépend.
  document.getElementById('btn-edit-save').disabled = true;
  supprimees.forEach(s => enqueueDelete('series', s.id));
  ecritures.forEach(f => f());
  if (Object.keys(changes).length) enqueueUpdate('seances', seance.id, changes);
  if (touches.size) {
    enqueueTask('seance-corrigee', {
      seanceId: seance.id, seanceNom: seance.nom, exercices: [...touches], corrections,
      depuis: new Date(Math.min(...instants.map(t => new Date(t).getTime()))).toISOString(),
    });
  }
  _ed = null;
  closeModal();
  await Promise.race([flushQueue(), new Promise(r => setTimeout(r, 4000))]);
  const attente = hasPending('seances', seance.id) || exos.some(e => e.sets.some(s => hasPending('series', s.id)))
    || supprimees.some(s => hasPending('series', s.id));
  if (attente) showToast('Modifications gardées. Envoi dès que le réseau revient.', 'info', 5000);
  else { showToast('Séance modifiée', 'success'); onSaved?.(); }
}

// Changer la date de la séance déplace ses séries d'autant : les courbes et
// les volumes se calculent sur l'heure des séries.
function _ecartJours(exos, date) {
  const t = exos.flatMap(e => e.sets.map(s => new Date(s.created_at).getTime()));
  if (!t.length) return 0;
  return Math.round((new Date(`${date}T12:00:00`) - new Date(`${localDateStr(new Date(Math.min(...t)))}T12:00:00`)) / 86400000);
}
function _decaler(iso, jours) {
  if (!jours) return iso;
  const d = new Date(iso);
  d.setDate(d.getDate() + jours);
  return d.toISOString();
}

// ── Records et programme (tâche de la file) ───────────────────────────

// Records d'un exercice, séance par séance, avec la règle appliquée pendant
// l'effort (charge maximale, sinon 1RM estimé ; pas de record la première fois).
function _recordsParSeance(nom, sessions) {
  const out = new Map();
  let ref = null;
  for (const g of sessions) {
    let max = ref ?? { poids: Infinity, e1rm: Infinity }, vu = null, meilleur = null;
    for (const x of g.sets) {
      const poids = Number(x.poids_kg), reps = Number(x.repetitions);
      if (!(poids > 0 && reps > 0)) continue;
      const e1rm = calc1RM(poids, reps);
      const type = poids > max.poids ? 'charge' : e1rm > max.e1rm ? '1rm' : null;
      if (type) {
        max = { poids: Math.max(max.poids, poids), e1rm: Math.max(max.e1rm, e1rm) };
        if (!meilleur || e1rm > meilleur.e1rm) meilleur = { e1rm, record: { exercice: nom, poids, reps, type } };
      }
      vu = { poids: Math.max(vu?.poids ?? 0, poids), e1rm: Math.max(vu?.e1rm ?? 0, e1rm) };
    }
    if (meilleur) out.set(g.id, meilleur.record);
    if (vu) ref = { poids: Math.max(ref?.poids ?? 0, vu.poids), e1rm: Math.max(ref?.e1rm ?? 0, vu.e1rm) };
  }
  return out;
}

async function _apresCorrection({ seanceId, seanceNom, exercices, corrections, depuis }) {
  try {
    const uid = currentUser.id;
    const concernees = new Set([seanceId]);
    const records = new Map();
    const derniere = new Map();
    for (const nom of exercices) {
      const rows = await fetchAll(() => supabase.from('series')
        .select('id, seance_id, poids_kg, repetitions, duree_s, type_serie, created_at')
        .eq('user_id', uid).eq('exercice_nom', nom).order('created_at').order('id'));
      const sessions = sessionsOf(rows);
      derniere.set(nom, sessions.at(-1)?.id);
      records.set(nom, _recordsParSeance(nom, sessions));
      // Une correction peut créer ou effacer un record dans les séances suivantes.
      for (const g of sessions) if (g.t >= new Date(depuis).getTime()) concernees.add(g.id);
    }

    const seances = await fetchAll(() => supabase.from('seances').select('id, records').eq('user_id', uid).order('id'));
    const cle = r => JSON.stringify([r.exercice, Number(r.poids), Number(r.reps), r.type]);
    for (const s of seances) {
      if (!concernees.has(s.id)) continue;
      const anciens = Array.isArray(s.records) ? s.records : [];
      const suite = [...anciens.filter(r => !exercices.includes(r?.exercice)),
        ...exercices.map(n => records.get(n).get(s.id)).filter(Boolean)];
      if (suite.length === anciens.length && suite.map(cle).sort().join() === anciens.map(cle).sort().join()) continue;
      const { error } = await supabase.from('seances').update({ records: suite.length ? suite : null }).eq('id', s.id);
      if (error) return error;
    }

    // Une séance de programme y a reporté ses charges. Une valeur fausse
    // reviendrait à la prochaine séance : on la remplace, si elle y est
    // encore telle quelle et que l'exercice n'a pas été refait depuis.
    const aReporter = (corrections ?? []).filter(c => derniere.get(c.exo) === seanceId);
    if (!aReporter.length) return null;
    const { data: programmes, error } = await supabase.from('programmes').select('id, structure').eq('user_id', uid);
    if (error) return error;
    for (const p of programmes ?? []) {
      if (!Array.isArray(p.structure)) continue;
      let change = false;
      for (const jour of p.structure) {
        if (jour?.nom !== seanceNom || !Array.isArray(jour.exercices)) continue;
        for (const c of aReporter) {
          const serie = jour.exercices.find(e => e?.nom === c.exo)?.series?.[c.index];
          if (!serie || c.avant == null || _num(serie[c.champ]) !== c.avant) continue;
          serie[c.champ] = c.apres;
          change = true;
        }
      }
      if (!change) continue;
      const { error: err } = await supabase.from('programmes').update({ structure: p.structure }).eq('id', p.id);
      if (err) return err;
    }
    return null;
  } catch (e) {
    return e;
  }
}
registerTask('seance-corrigee', _apresCorrection);
