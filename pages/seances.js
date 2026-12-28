import { currentUser }       from '../js/auth.js';
import { supabase }           from '../js/supabase.js';
import { showToast, formatDate, formatDuration, openModal, closeModal, emptyState, showLoading, hideLoading, confirmDialog, escapeHtml, localDateStr } from '../js/utils.js';
import { hasActiveSeance, startSeance, addExercicesFromRoutine, resumeActiveView, tryRestoreSeance, MAX_OVERHEAD_MIN } from './seance-active.js';
import { silhouetteHTML, miniCorpsHTML, poidsMuscles } from '../js/body-map.js';
import { SET_TYPES, setTypeOf, isWorkingRow, setTypeClass, setTypeLabel } from '../js/set-types.js';
import { formatDuree, metricFields, FIELD_DB_COLUMN } from '../js/metrics.js';
import { fetchAll, fmtNum, ago, barsHTML } from '../js/perf.js';
import { navigate } from '../js/router.js';
import { hasPending } from '../js/sync-queue.js';
import { openSeanceEdit, typeDepuisSeries } from './seance-edit.js';

// ── Chargement de la page ─────────────────────────────────────────────

export async function loadSeances(section) {
  if (!hasActiveSeance()) await tryRestoreSeance();
  if (hasActiveSeance()) { resumeActiveView(section); return; }

  const repaired = await _repairIncompleteSessions();
  if (repaired > 0) showToast(`${repaired} séance${repaired > 1 ? 's' : ''} récupérée${repaired > 1 ? 's' : ''} ✓`, 'success', 4000);

  const corrigees = await _repairAberrantSessions();
  if (corrigees > 0) showToast(`${corrigees} durée${corrigees > 1 ? 's' : ''} corrigée${corrigees > 1 ? 's' : ''} ✓`, 'success', 4000);

  section.innerHTML = `
    <h2 class="ecran-titre" id="seances-titre">&nbsp;</h2>
    <div class="page-section seances-actions">
      <button class="btn btn-primary btn-full btn-lg" id="btn-from-prog">
        <svg viewBox="0 0 24 24" fill="currentColor" style="width:18px;height:18px"><polygon points="7 4 20 12 7 20 7 4"/></svg>
        Lancer une séance
      </button>
      <div class="seances-actions-row">
        <button class="btn btn-secondary" id="btn-new-seance">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" style="width:16px;height:16px"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          Séance libre
        </button>
        <button class="btn btn-secondary" id="btn-new-prog">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" style="width:16px;height:16px"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          Programmes
        </button>
      </div>
    </div>

    <div class="tabs" id="seances-tabs">
      <button class="tab active" data-tab="recentes">Récentes</button>
      <button class="tab" data-tab="calendrier">Calendrier</button>
      <button class="tab" data-tab="volume">Volume</button>
    </div>
    <div id="seances-list-content">${_skeleton()}</div>`;

  section.querySelector('#btn-new-seance')?.addEventListener('click', () => _openNewSeanceModal(section));
  // Lancer depuis un programme, ou aller créer / gérer ses programmes —
  // jusque-là l'onglet Séances ne proposait que la séance libre.
  section.querySelector('#btn-from-prog')?.addEventListener('click', async () => {
    const { openQuickLaunchModal } = await import('../js/quick-launch.js');
    openQuickLaunchModal();
  });
  section.querySelector('#btn-new-prog')?.addEventListener('click', () => navigate('programmes'));

  section.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      section.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      const id = tab.dataset.tab;
      if (id === 'recentes')    _loadList(section, 'recentes');
      else if (id === 'calendrier') _renderCalendrier(section);
      else if (id === 'volume')     _renderVolume(section);
    });
  });

  await _loadList(section, 'recentes');
}

// Une série du détail : charge × répétitions, ou durée (gainage, cardio,
// sport) avec vitesse, inclinaison ou résistance quand il y en a.
function _setLabel(s) {
  if (s.poids_kg == null && s.repetitions == null && s.duree_s != null) {
    return [
      formatDuree(s.duree_s),
      s.vitesse_kmh != null ? `${String(s.vitesse_kmh).replace('.', ',')} km/h` : null,
      s.inclinaison_pct != null ? `${String(s.inclinaison_pct).replace('.', ',')} %` : null,
      s.resistance != null ? `niv. ${String(s.resistance).replace('.', ',')}` : null,
    ].filter(Boolean).join(' · ');
  }
  return `${s.poids_kg ?? '—'} kg × ${s.repetitions ?? '—'}`;
}

// ── Réparation des séances incomplètes ───────────────────────────────
// Séances dont duree_minutes est NULL parce que le SW a rechargé la page
// en cours de séance. On recalcule durée / calories / muscles depuis les
// séries déjà sauvegardées en DB, comme le ferait _doFinish normalement.

// Au-delà de 5 h, ce n'est plus une séance mais un chrono resté en route.
const _ABERRANT_DUREE_MIN = 300;

// Contexte partagé (bibliothèque d'exercices + poids de corps), chargé une
// seule fois pour les deux réparations.
async function _repairContext() {
  const [{ getAllExercices }, { getPoidsActuel }, { estimateCaloriesSeance }] = await Promise.all([
    import('./exercices.js'),
    import('./profil.js'),
    import('../js/calories.js'),
  ]);
  const [EXERCICES, poidsKg] = await Promise.all([getAllExercices(), getPoidsActuel()]);
  return { EXERCICES, poidsKg, estimateCaloriesSeance };
}

// Recalcule durée / calories / muscles d'une séance à partir de ses séries,
// seule trace horodatée fiable de l'effort. Renvoie null si rien à en tirer.
async function _recomputeFromSeries(id, { EXERCICES, poidsKg, estimateCaloriesSeance }) {
  const { data: series } = await supabase
    .from('series')
    .select('exercice_nom, poids_kg, repetitions, duree_s, vitesse_kmh, created_at')
    .eq('seance_id', id)
    .order('created_at', { ascending: true });

  if (!series?.length) return null; // séance sans série → rien à récupérer

  // Durée : intervalle entre la première et la dernière série
  const firstMs = new Date(series[0].created_at).getTime();
  const lastMs  = new Date(series.at(-1).created_at).getTime();
  // Un sport (tennis, ski…) saisi en durée compte pour sa durée réelle,
  // même s'il a été enregistré en quelques secondes.
  const isSport = nom => EXERCICES.find(e => e.nom === nom)?.type_metrique === 'sport';
  const sportMin = series.filter(s => isSport(s.exercice_nom)).reduce((m, s) => m + (s.duree_s || 0) / 60, 0);
  const dureeMinutes = Math.max(1, Math.round((lastMs - firstMs) / 60000), Math.round(sportMin));

  // Muscles : depuis la bibliothèque d'exercices
  const seenNoms     = [...new Set(series.map(s => s.exercice_nom))];
  const muscleCounts = new Map();
  for (const nom of seenNoms) {
    const exo = EXERCICES.find(e => e.nom === nom);
    for (const m of exo?.muscles ?? []) muscleCounts.set(m, (muscleCounts.get(m) ?? 0) + 1);
  }
  const muscles = [...muscleCounts.entries()].sort((a, b) => b[1] - a[1]).map(([m]) => m);

  // Calories : même formule que estimateCaloriesSeance
  const exercices = seenNoms.map(nom => {
    const exo = EXERCICES.find(e => e.nom === nom);
    return {
      nom,
      type_metrique: exo?.type_metrique ?? 'kg_reps',
      sets: series.filter(s => s.exercice_nom === nom).map(s => ({ done: true, duree: s.duree_s })),
    };
  });
  const calories = estimateCaloriesSeance(exercices, dureeMinutes, poidsKg);

  return { dureeMinutes, calories, muscles };
}

async function _repairIncompleteSessions() {
  try {
    const { data: incomplete } = await supabase
      .from('seances')
      .select('id')
      .eq('user_id', currentUser.id)
      .is('duree_minutes', null);

    if (!incomplete?.length) return 0;

    const ctx = await _repairContext();
    let count = 0;

    for (const { id } of incomplete) {
      // Terminée, mais pas encore synchronisée : ses vraies valeurs arrivent.
      if (hasPending('seances', id)) continue;
      const fixed = await _recomputeFromSeries(id, ctx);
      if (!fixed) continue;

      await supabase.from('seances').update({
        duree_minutes:      fixed.dureeMinutes,
        calories_estimees:  fixed.calories,
        muscles_travailles: fixed.muscles.length ? fixed.muscles : null,
      }).eq('id', id);

      count++;
    }

    return count;
  } catch {
    return 0;
  }
}

// ── Séances aux durées aberrantes ────────────────────────────────────
// Avant le bornage de la durée à la clôture, une séance reprise après une
// coupure de l'appli enregistrait le chrono mural complet (parfois plusieurs
// jours) — et des calories proportionnelles tout aussi absurdes. On les
// recalcule depuis les séries, mais jamais en silence : c'est de
// l'historique d'entraînement, l'utilisateur valide avant écrasement.

async function _repairAberrantSessions() {
  try {
    const { data: suspectes } = await supabase
      .from('seances')
      .select('id, nom, date, duree_minutes, calories_estimees')
      .eq('user_id', currentUser.id)
      .gt('duree_minutes', _ABERRANT_DUREE_MIN)
      .order('date', { ascending: false });

    if (!suspectes?.length) return 0;

    const ctx = await _repairContext();
    const corrections = [];

    for (const s of suspectes) {
      const fixed = await _recomputeFromSeries(s.id, ctx);
      if (!fixed) continue;
      // Une séance réellement longue (les séries s'étalent vraiment sur cette
      // durée) reste intacte : on ne corrige que l'écart inexplicable.
      if (s.duree_minutes <= fixed.dureeMinutes + MAX_OVERHEAD_MIN) continue;
      corrections.push({ seance: s, fixed });
    }

    if (!corrections.length) return 0;

    const pluriel = corrections.length > 1;
    const ok = await confirmDialog(
      `${corrections.length} séance${pluriel ? 's ont' : ' a'} une durée incohérente, probablement à cause d'une coupure de l'appli en cours de séance. Recalculer depuis l'horodatage réel des séries ?`,
      {
        title: 'Durées incohérentes', confirmLabel: 'Corriger', cancelLabel: 'Laisser tel quel', danger: false,
        items: corrections.map(({ seance, fixed }) =>
          `${seance.nom || 'Séance'} — ${formatDate(seance.date)} : ${formatDuration(seance.duree_minutes)} → ${formatDuration(fixed.dureeMinutes)}`),
      }
    );
    if (!ok) return 0;

    for (const { seance, fixed } of corrections) {
      await supabase.from('seances').update({
        duree_minutes:      fixed.dureeMinutes,
        calories_estimees:  fixed.calories,
        muscles_travailles: fixed.muscles.length ? fixed.muscles : null,
      }).eq('id', seance.id);
    }

    return corrections.length;
  } catch {
    return 0;
  }
}

// ── Onglet Récentes ───────────────────────────────────────────────────

async function _loadList(section, filter) {
  const content = section.querySelector('#seances-list-content');
  content.innerHTML = _skeleton();

  try {
    let query = supabase
      .from('seances')
      .select('id, nom, date, duree_minutes, muscles_travailles')
      .eq('user_id', currentUser.id)
      .order('date', { ascending: false });

    if (filter === 'recentes') query = query.limit(20);
    else if (filter === 'mois') {
      const d = new Date(); d.setDate(1);
      query = query.gte('date', localDateStr(d));
    }

    const { data, error } = await query;
    if (error) throw error;

    const titre = section.querySelector('#seances-titre');
    if (titre) titre.textContent = data?.length ? `Dernière séance ${ago(data[0].date).replace(/ j$/, ' jours').replace('sem.', 'semaines')}.` : 'Ta première séance t’attend.';

    if (!data?.length) {
      content.innerHTML = emptyState(
        `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="8.5 12.5 11 15 16 9"/></svg>`,
        'Aucune séance',
        'Chaque séance apparaîtra ici avec les muscles qu’elle a travaillés.',
        null, null
      );
      return;
    }

    content.innerHTML = _parMois(data).map(([mois, liste]) => `
      <h3 class="mois-titre">${mois}</h3>
      <div class="item-list">${liste.map(_seanceItem).join('')}</div>`).join('');

    content.querySelectorAll('[data-seance-id]').forEach(item => {
      item.addEventListener('click', () => _openSeanceDetail(item.dataset.seanceId, item.dataset.seanceNom, section));
    });
    content.querySelectorAll('[data-del-seance]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        _deleteSeance(btn.dataset.delSeance, btn.dataset.delNom, () => _loadList(section, filter));
      });
    });
  } catch {
    content.innerHTML = `<p style="color:var(--text-muted);text-align:center;padding:var(--space-6)">Erreur de chargement</p>`;
  }
}

function _parMois(seances) {
  const mois = new Map();
  for (const s of seances) {
    const cle = new Date(`${s.date}T12:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
    if (!mois.has(cle)) mois.set(cle, []);
    mois.get(cle).push(s);
  }
  return [...mois];
}

function _seanceItem(s) {
  return `
    <div class="list-item clickable" data-seance-id="${s.id}" data-seance-nom="${escapeHtml(s.nom)}">
      ${miniCorpsHTML(poidsMuscles([s]))}
      <div class="item-body">
        <p class="item-title">${escapeHtml(s.nom)}</p>
        <p class="item-subtitle">${formatDate(s.date, { weekday: 'long' })}</p>
      </div>
      <div class="item-meta">
        ${s.duree_minutes
          ? `<p class="item-meta-primary">${formatDuration(s.duree_minutes)}</p>`
          : `<p class="item-meta-secondary">—</p>`}
      </div>
      <button class="icon-btn" data-del-seance="${s.id}" data-del-nom="${escapeHtml(s.nom)}"
        aria-label="Supprimer ${escapeHtml(s.nom)}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>
        </svg>
      </button>
    </div>`;
}

// ── Suppression d'une séance ──────────────────────────────────────────

async function _deleteSeance(id, nom, onDone) {
  if (!await confirmDialog(`Supprimer "${nom}" ? Cette action est définitive.`)) return;
  try {
    const { error } = await supabase.from('seances').delete().eq('id', id);
    if (error) throw error;
    showToast('Séance supprimée', 'success');
    onDone?.();
  } catch {
    showToast('Erreur lors de la suppression', 'error');
  }
}

// ── Onglet Calendrier ─────────────────────────────────────────────────

async function _renderCalendrier(section) {
  const content = section.querySelector('#seances-list-content');
  content.innerHTML = `<div style="text-align:center;padding:var(--space-8)"><div class="spinner" style="margin:0 auto"></div></div>`;

  try {
    const { data } = await supabase
      .from('seances')
      .select('date, nom, id, duree_minutes')
      .eq('user_id', currentUser.id)
      .order('date', { ascending: false });

    const seances = data ?? [];
    let viewDate  = new Date();

    const render = () => {
      content.innerHTML = _calendarHTML(viewDate, seances);

      content.querySelector('#cal-prev')?.addEventListener('click', () => {
        viewDate = new Date(viewDate.getFullYear(), viewDate.getMonth() - 1, 1);
        render();
      });
      content.querySelector('#cal-next')?.addEventListener('click', () => {
        viewDate = new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1);
        render();
      });

      // Clic sur un jour avec séance
      content.querySelectorAll('[data-cal-date]').forEach(day => {
        day.addEventListener('click', () => {
          const dateStr = day.dataset.calDate;
          const daySessions = seances.filter(s => s.date === dateStr);
          if (!daySessions.length) return;
          if (daySessions.length === 1) {
            _openSeanceDetail(daySessions[0].id, daySessions[0].nom, section);
          } else {
            _openDaySessionsPicker(dateStr, daySessions, section);
          }
        });
      });
    };

    render();
  } catch {
    content.innerHTML = `<p style="color:var(--text-muted);text-align:center;padding:var(--space-6)">Erreur de chargement</p>`;
  }
}

function _calendarHTML(viewDate, seances) {
  const year  = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const today = localDateStr();

  const monthName = new Date(year, month, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  const firstDay  = new Date(year, month, 1).getDay();
  const offset    = (firstDay + 6) % 7; // 0=lundi
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const seanceDates = new Set(seances.filter(s => {
    const d = new Date(s.date);
    return d.getFullYear() === year && d.getMonth() === month;
  }).map(s => s.date));

  const dayLabels = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

  let cells = '';
  for (let i = 0; i < offset; i++) cells += `<div></div>`;

  for (let d = 1; d <= daysInMonth; d++) {
    const iso    = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const isDone = seanceDates.has(iso);
    const isToday = iso === today;
    cells += `
      <div data-cal-date="${iso}" style="
        aspect-ratio:1;display:flex;align-items:center;justify-content:center;
        border-radius:var(--radius-md);font-size:var(--font-size-sm);font-weight:${isToday ? 800 : 500};
        background:${isDone ? 'var(--color-primary)' : isToday ? 'var(--surface-2)' : 'transparent'};
        color:${isDone ? 'var(--color-primary-ink)' : isToday ? 'var(--color-primary)' : 'var(--text-primary)'};
        border:${isToday && !isDone ? '2px solid var(--color-primary)' : '2px solid transparent'};
        cursor:${isDone ? 'pointer' : 'default'};
        transition:opacity var(--transition-fast);
      " ${isDone ? `title="Séance enregistrée"` : ''}>
        ${d}
      </div>`;
  }

  // Stat du mois
  const monthSessions = seances.filter(s => {
    const d = new Date(s.date);
    return d.getFullYear() === year && d.getMonth() === month;
  });
  const totalMin = monthSessions.reduce((n, s) => n + (s.duree_minutes || 0), 0);

  return `
    <div style="display:flex;flex-direction:column;gap:var(--space-4)">

      <!-- En-tête navigation -->
      <div style="display:flex;align-items:center;justify-content:space-between">
        <button id="cal-prev" class="icon-btn" aria-label="Mois précédent">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><polyline points="15 18 9 12 15 6"/></svg>
        </button>
        <span style="font-weight:800;font-size:var(--font-size-md);text-transform:capitalize">${monthName}</span>
        <button id="cal-next" class="icon-btn" aria-label="Mois suivant">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><polyline points="9 18 15 12 9 6"/></svg>
        </button>
      </div>

      <!-- Labels jours -->
      <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;text-align:center">
        ${dayLabels.map(l => `<div style="font-size:12px;font-weight:700;color:var(--text-secondary);padding:4px 0">${l}</div>`).join('')}
        ${cells}
      </div>

      <!-- Stats du mois -->
      <dl class="lignes">
        <div><dt>Séances</dt><dd>${monthSessions.length}</dd></div>
        <div><dt>Temps total</dt><dd>${totalMin ? formatDuration(totalMin) : '—'}</dd></div>
      </dl>
    </div>`;
}

function _openDaySessionsPicker(dateStr, sessions, section) {
  const dateLabel = formatDate(dateStr, { weekday: 'long', year: true });
  openModal({
    title: dateLabel,
    body: `<div style="display:flex;flex-direction:column;gap:var(--space-2)">
      ${sessions.map(s => `
        <button class="list-item clickable" data-pick-id="${s.id}" data-pick-nom="${escapeHtml(s.nom)}" style="width:100%;text-align:left">
          <div class="item-body">
            <p class="item-title">${escapeHtml(s.nom)}</p>
            ${s.duree_minutes ? `<p class="item-subtitle">${formatDuration(s.duree_minutes)}</p>` : ''}
          </div>
          <span class="item-arrow"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="9 18 15 12 9 6"/></svg></span>
        </button>`).join('')}
    </div>`,
  });
  document.querySelectorAll('[data-pick-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      closeModal();
      _openSeanceDetail(btn.dataset.pickId, btn.dataset.pickNom, section);
    });
  });
}

// ── Onglet Volume ─────────────────────────────────────────────────────

async function _renderVolume(section) {
  const content = section.querySelector('#seances-list-content');
  content.innerHTML = `<div style="text-align:center;padding:var(--space-8)"><div class="spinner" style="margin:0 auto"></div></div>`;

  try {
    // Récupère les séries des 8 dernières semaines
    const since = localDateStr(new Date(Date.now() - 8 * 7 * 86400000));
    // Minuit local (et non UTC) du premier jour ; paginé, car 8 semaines
    // de séries peuvent dépasser le plafond de 1 000 lignes par réponse.
    const series = await fetchAll(() => supabase
      .from('series')
      .select('seance_id, poids_kg, repetitions, created_at')
      .eq('user_id', currentUser.id)
      // Le tonnage mesure le travail produit : l'échauffement en est exclu.
      .neq('type_serie', 'echauffement')
      .gte('created_at', new Date(`${since}T00:00:00`).toISOString())
      .order('created_at'));

    const { data: seances } = await supabase
      .from('seances')
      .select('id, date')
      .eq('user_id', currentUser.id)
      .gte('date', since);

    const seanceDateMap = Object.fromEntries((seances ?? []).map(s => [s.id, s.date]));

    // Construire les 8 semaines
    const weeks = [];
    for (let w = 7; w >= 0; w--) {
      const end   = new Date(Date.now() - w * 7 * 86400000);
      const start = new Date(end - 6 * 86400000);
      const startStr = localDateStr(start);
      const endStr   = localDateStr(end);
      const weekSeries = (series ?? []).filter(s => {
        const date = seanceDateMap[s.seance_id];
        return date && date >= startStr && date <= endStr;
      });
      const volume = weekSeries.reduce((n, s) => n + (s.poids_kg ?? 0) * (s.repetitions ?? 0), 0);
      weeks.push({ label: _shortWeekLabel(start), volume: Math.round(volume) });
    }

    const kg = v => (v >= 1000 ? `${fmtNum(v / 1000)} t` : `${v} kg`);
    const mois = weeks.slice(-4).reduce((n, w) => n + w.volume, 0);
    content.innerHTML = `
      <div class="page-section">
        <h3 class="section-title" style="margin-bottom:var(--space-3)">Poids soulevé, semaine par semaine</h3>
        ${barsHTML(weeks.map((w, i) => ({ label: w.label, value: w.volume, current: i === weeks.length - 1 })), { fmt: kg })}
      </div>
      <dl class="lignes">
        <div><dt>7 derniers jours</dt><dd>${kg(weeks.at(-1).volume)}</dd></div>
        <div><dt>4 dernières semaines</dt><dd>${kg(mois)}</dd></div>
      </dl>`;
  } catch {
    content.innerHTML = `<p style="color:var(--text-muted);text-align:center;padding:var(--space-6)">Erreur de chargement</p>`;
  }
}

function _shortWeekLabel(startDate) {
  return startDate.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
    .replace('.', '').replace(' ', ' ');
}

// ── Modal nouvelle séance ─────────────────────────────────────────────

function _openNewSeanceModal(section) {
  const today     = new Date();
  const jourFr    = today.toLocaleDateString('fr-FR', { weekday: 'long' });
  const defaultNom = `Séance du ${jourFr.charAt(0).toUpperCase() + jourFr.slice(1)}`;

  openModal({
    title: 'Nouvelle séance',
    body: `
      <div style="display:flex;flex-direction:column;gap:var(--space-4)">
        <div class="form-group">
          <label class="form-label">Nom de la séance</label>
          <input class="form-input" id="new-seance-nom" type="text"
            value="${defaultNom}" placeholder="ex: Push, Full Body A…">
        </div>
        <div class="form-group">
          <label class="form-label">Date</label>
          <input class="form-input" id="new-seance-date" type="date"
            value="${localDateStr(today)}" max="${localDateStr(today)}">
        </div>
      </div>`,
    footer: `
      <button class="btn btn-secondary" id="btn-cancel-new">Annuler</button>
      <button class="btn btn-primary" id="btn-start-new" style="flex:1">
        <svg viewBox="0 0 24 24" fill="currentColor" style="width:16px;height:16px"><polygon points="5 3 19 12 5 21 5 3"/></svg>
        Démarrer
      </button>`,
  });

  setTimeout(() => { const i = document.getElementById('new-seance-nom'); if (i) { i.focus(); i.select(); } }, 100);

  document.getElementById('btn-cancel-new')?.addEventListener('click', closeModal);
  document.getElementById('btn-start-new')?.addEventListener('click', async () => {
    const nom = document.getElementById('new-seance-nom')?.value.trim();
    if (!nom) { showToast('Donne un nom à ta séance', 'warning'); return; }
    const date = document.getElementById('new-seance-date')?.value || localDateStr();
    if (date > localDateStr()) { showToast('La date ne peut pas être dans le futur', 'warning'); return; }
    closeModal();
    showLoading();
    try {
      await startSeance(nom, section, () => loadSeances(section), date);
    } catch {
      showToast('Erreur lors du démarrage de la séance', 'error');
    } finally {
      hideLoading();
    }
  });

  document.getElementById('new-seance-nom')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') document.getElementById('btn-start-new')?.click();
  });
}

// ── Détail d'une séance ───────────────────────────────────────────────

async function _openSeanceDetail(seanceId, seanceNom, section) {
  openModal({
    title: seanceNom || 'Détail',
    body: `<div style="padding:var(--space-4);text-align:center"><div class="spinner" style="margin:0 auto"></div></div>`,
    footer: `
      <button class="btn btn-ghost" id="btn-del-seance-detail">Supprimer</button>
      <button class="btn btn-secondary" id="btn-edit-seance-detail">Modifier</button>
      <button class="btn btn-primary" id="btn-refaire" style="flex:1" disabled>Refaire</button>`,
  });

  document.getElementById('btn-edit-seance-detail')?.addEventListener('click', () => {
    openSeanceEdit(seanceId, () => { if (section?.isConnected) loadSeances(section); });
  });

  document.getElementById('btn-del-seance-detail')?.addEventListener('click', () => {
    _deleteSeance(seanceId, seanceNom, () => { closeModal(); if (section) loadSeances(section); });
  });

  try {
    const [{ data: series, error }, { data: seance }] = await Promise.all([
      supabase
        .from('series')
        .select('exercice_nom, numero_serie, poids_kg, repetitions, duree_s, vitesse_kmh, inclinaison_pct, resistance, temps_repos_s, notes, type_serie')
        .eq('seance_id', seanceId)
        .order('created_at')
        .order('numero_serie'),
      supabase
        .from('seances')
        .select('calories_estimees, muscles_travailles, notes')
        .eq('id', seanceId)
        .maybeSingle(),
    ]);

    if (error) throw error;
    if (!series?.length) {
      document.getElementById('modal-body').innerHTML = `<p style="color:var(--text-muted);text-align:center;padding:var(--space-6)">Aucune série enregistrée.</p>`;
      return;
    }

    const body = document.getElementById('modal-body');
    body.innerHTML = seanceDetailHTML(series, seance);
    const refaire = document.getElementById('btn-refaire');
    if (refaire) {
      refaire.disabled = false;
      refaire.addEventListener('click', () => _refaire(seanceNom, series));
    }
  } catch {
    document.getElementById('modal-body').innerHTML = `<p style="color:var(--color-error);text-align:center">Erreur de chargement</p>`;
  }
}

// ── Refaire une séance ────────────────────────────────────────────────
// Repart des mêmes exercices, dans le même ordre, avec les mêmes séries.

async function _refaire(nom, series) {
  if (hasActiveSeance()) {
    showToast('Termine d’abord ta séance en cours', 'warning');
    return;
  }
  closeModal();
  showLoading();
  try {
    const { getAllExercices } = await import('./exercices.js');
    const biblio = await getAllExercices();
    const parNom = new Map();
    for (const s of series) {
      if (!parNom.has(s.exercice_nom)) parNom.set(s.exercice_nom, []);
      parNom.get(s.exercice_nom).push(s);
    }
    const exercices = [...parNom].map(([nomExo, lignes]) => {
      const type_metrique = typeDepuisSeries(biblio.find(e => e.nom === nomExo)?.type_metrique, lignes);
      return {
        nom: nomExo, type_metrique, repos_inter: 90,
        series: lignes.map(l => ({
          type: l.type_serie, repos: l.temps_repos_s ?? 90,
          ...Object.fromEntries(metricFields(type_metrique).map(f => [f.key, l[FIELD_DB_COLUMN[f.key]]])),
        })),
      };
    });
    await startSeance(nom || 'Séance', document.getElementById('page-seances'), () => navigate('seances'));
    await addExercicesFromRoutine({ id: null, exercices });
    navigate('seances');
  } catch {
    showToast('La séance n’a pas pu être lancée. Vérifie ta connexion.', 'error');
  } finally {
    hideLoading();
  }
}

// Détail d'une séance (bilan, muscles, séries par exercice). Partagé
// avec l'espace coach, qui lit les mêmes lignes via seance_membre().
export function seanceDetailHTML(series, seance) {
  const byExo = series.reduce((acc, s) => {
    if (!acc[s.exercice_nom]) acc[s.exercice_nom] = [];
    acc[s.exercice_nom].push(s);
    return acc;
  }, Object.create(null));

  // Les compteurs ne retiennent que le travail effectif ; l'échauffement
  // reste visible dans le détail, simplement il ne gonfle pas le bilan.
  const travail  = series.filter(isWorkingRow);
  const nEchauf  = series.length - travail.length;
  const totalVol = travail.reduce((n, s) => n + (s.poids_kg ?? 0) * (s.repetitions ?? 0), 0);
  const calories = seance?.calories_estimees ?? null;
  const muscles  = seance?.muscles_travailles ?? [];

  return `
    ${muscles.length ? `
      <div class="detail-corps">${silhouetteHTML(poidsMuscles([seance]))}</div>
      <p class="detail-muscles">${muscles.map(escapeHtml).join(', ')}</p>` : ''}
    <dl class="lignes">
      <div><dt>Exercices</dt><dd>${Object.keys(byExo).length}</dd></div>
      <div><dt>Séries</dt><dd>${travail.length}${nEchauf ? ` <span>+ ${nEchauf} d’échauffement</span>` : ''}</dd></div>
      <div><dt>Poids soulevé</dt><dd>${Math.round(totalVol).toLocaleString('fr-FR')} kg</dd></div>
      ${calories != null ? `<div><dt>Calories</dt><dd>${calories} kcal</dd></div>` : ''}
    </dl>
    ${seance?.notes ? `<p style="margin-bottom:var(--space-5);font-size:var(--font-size-sm);color:var(--text-secondary);line-height:1.6;white-space:pre-line">${escapeHtml(seance.notes)}</p>` : ''}
    ${Object.entries(byExo).map(([nom, sets]) => `
      <div style="margin-bottom:var(--space-5)">
        <p style="font-weight:800;font-size:var(--font-size-sm);margin-bottom:var(--space-2)">${escapeHtml(nom)}</p>
        <div style="display:flex;flex-direction:column;gap:var(--space-2)">
          ${sets.map(s => `
            <div style="display:flex;align-items:center;gap:var(--space-3);padding:var(--space-2) var(--space-3);background:var(--surface-2);border-radius:var(--radius-sm)">
              <div class="set-num set-num-done ${setTypeClass(s.type_serie)}" style="flex-shrink:0"
                title="${escapeHtml(setTypeLabel(s.type_serie))}">${SET_TYPES[setTypeOf(s.type_serie)].court || s.numero_serie}</div>
              <span style="flex:1;font-size:var(--font-size-sm);font-weight:700">${_setLabel(s)}</span>
              ${s.notes ? `<span style="font-size:var(--font-size-xs);color:var(--text-muted)">${escapeHtml(s.notes)}</span>` : ''}
            </div>`).join('')}
        </div>
      </div>`).join('')}`;
}

// ── Helpers ───────────────────────────────────────────────────────────

function _skeleton() {
  return `
    <div class="skeleton skeleton-card" style="margin-bottom:var(--space-3)"></div>
    <div class="skeleton skeleton-card" style="margin-bottom:var(--space-3)"></div>
    <div class="skeleton skeleton-card"></div>`;
}
