import { currentUser, getUserPrenom } from '../js/auth.js';
import { getPlanning, getPlanningCached, savePlanning, JOURS_COURTS, JOURS_LONGS } from '../js/reminders.js';
import { supabase }                   from '../js/supabase.js';
import { navigate }                   from '../js/router.js';
import { formatDate, todayStr, formatDuration, showToast, confirmDialog, escapeHtml, openModal, closeModal, localDateStr } from '../js/utils.js';
import { fetchAll }                   from '../js/perf.js';
import { openQuickLaunchModal }       from '../js/quick-launch.js';
import { silhouetteHTML, groupsFromMuscleNames } from '../js/body-map.js';
import {
  goalOf, goalRingHTML, goalLabel, weekDoneCount, weekStripHTML, goalStreakWeeks, GOAL_LEVELS,
  formatKg, localKey, mondayOf, addDays,
} from '../js/pulse-ui.js';

// ── Données du tableau de bord ────────────────────────────────────────

async function fetchDashboard(userId) {
  const today = todayStr();
  const dow = new Date().getDay();
  const weekStart = localDateStr(new Date(Date.now() - (dow === 0 ? 6 : dow - 1) * 86400000));

  // Douze semaines de dates suffisent pour la série « objectif tenu ».
  const since = localKey(addDays(mondayOf(), -7 * 11));
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const [{ data: seancesWeek }, { data: seanceToday }, { data: lastSeance },
         { data: recent }, { data: profil }, seriesMonth] = await Promise.all([
    supabase.from('seances')
      .select('id, date, duree_minutes, nom, calories_estimees, muscles_travailles')
      .eq('user_id', userId)
      .gte('date', weekStart)
      .order('date', { ascending: false }),

    supabase.from('seances')
      .select('id, nom, date')
      .eq('user_id', userId)
      .eq('date', today)
      .maybeSingle(),

    supabase.from('seances')
      .select('id, nom, date, duree_minutes, calories_estimees')
      .eq('user_id', userId)
      .order('date', { ascending: false })
      .limit(3),

    supabase.from('seances')
      .select('date, muscles_travailles')
      .eq('user_id', userId)
      .gte('date', since),

    supabase.from('profils')
      .select('frequence')
      .eq('user_id', userId)
      .maybeSingle(),

    // Paginé (plafond de 1 000 lignes) et sans l'échauffement, comme dans
    // les statistiques.
    fetchAll(() => supabase.from('series')
      .select('poids_kg, repetitions')
      .eq('user_id', userId)
      .neq('type_serie', 'echauffement')
      .gte('created_at', monthStart.toISOString())
      .order('created_at').order('id')).catch(() => []),
  ]);

  return {
    seancesWeek: seancesWeek ?? [],
    seanceToday: seanceToday ?? null,
    lastSeances: lastSeance ?? [],
    recent:      recent ?? [],
    frequence:   profil?.frequence ?? null,
    seriesMonth,
  };
}

function _muscleCounts(seances) {
  const counts = new Map();
  for (const s of seances) {
    // Rangés du plus au moins travaillé dans la séance.
    (s.muscles_travailles ?? []).forEach((m, i) => {
      counts.set(m, (counts.get(m) ?? 0) + (i === 0 ? 3 : i < 3 ? 2 : 1));
    });
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

function _buildCtx(prenom, dash) {
  const seancesCount = dash.seancesWeek.length;
  const totalMin     = dash.seancesWeek.reduce((s, x) => s + (x.duree_minutes || 0), 0);
  const weekCalories = dash.seancesWeek.reduce((s, x) => s + (x.calories_estimees || 0), 0);

  const goal        = goalOf(dash.frequence);
  const recent      = dash.recent ?? [];
  const limite7     = localKey(addDays(new Date(), -6));
  const muscles7    = _muscleCounts(recent.filter(s => String(s.date) >= limite7));
  const weekDone    = weekDoneCount(recent);
  const streak      = goalStreakWeeks(recent, goal);
  const monthKey    = localKey(new Date()).slice(0, 7);
  const monthCount  = new Set(recent.map(s => String(s.date)).filter(d => d.startsWith(monthKey))).size;
  const monthVolume = (dash.seriesMonth ?? []).reduce((t, x) => t + (Number(x.poids_kg) || 0) * (Number(x.repetitions) || 0), 0);

  return { prenom, dash, seancesCount, totalMin, weekCalories,
           goal, recent, muscles7, weekDone, streak, monthCount, monthVolume };
}

// ── Widgets de l'accueil ────────────────────────────────────────────────
// Chaque widget rend son propre wrapper complet (avec data-widget="id") afin
// que le mode personnalisation puisse réordonner/masquer sans connaître les
// détails de mise en page de chacun.

const WIDGETS = {
  corps:          { label: 'Ton corps',               render: _renderCorps },
  goal:           { label: 'Objectif de la semaine',  render: _renderGoal },
  highlights:     { label: 'Chiffres clés',           render: _renderHighlights },
  'start-button': { label: 'Bouton démarrer',         render: _renderStartButton },
  'last-seances': { label: 'Dernières séances',       render: _renderLastSeancesWidget },
};

// Le corps en tête, puis l'action, puis l'objectif et le détail. Les anciens blocs restent disponibles dans Personnaliser.
const DEFAULT_LAYOUT = [
  { id: 'corps',         hidden: false },
  { id: 'start-button',  hidden: false },
  { id: 'goal',          hidden: false },
  { id: 'highlights',    hidden: false },
  { id: 'last-seances',  hidden: false },
];
// « Activité de la semaine » (doublon de la bande de jours de l'objectif)
// et « Raccourcis » (doublon de la navigation du bas) ont été retirés :
// une disposition enregistrée qui les contient les ignore simplement.
// « Salutation » et « Muscles travaillés » sont réunis dans « Ton corps ».
// « Stats de la semaine » est fusionné dans « Chiffres clés ».

// Quel grand groupe attend son tour : parmi ceux déjà travaillés ces douze
// dernières semaines, celui dont la dernière séance est la plus ancienne.
const _ATTENTE = {
  Jambes:   ['Tes jambes t’attendent.', 'Tes jambes'],
  Dos:      ['Ton dos t’attend.',       'Ton dos'],
  Poitrine: ['Tes pectoraux t’attendent.', 'Tes pectoraux'],
};

function _conseil(ctx) {
  if (!ctx.recent.length) return { titre: `Bonjour ${ctx.prenom}.`, texte: 'Fais ta première séance : les muscles travaillés se coloreront ici.' };
  const dernier = new Map();
  for (const s of ctx.recent) for (const g of groupsFromMuscleNames(s.muscles_travailles)) {
    if (_ATTENTE[g] && (dernier.get(g) ?? '') < String(s.date)) dernier.set(g, String(s.date));
  }
  const auj = localKey(new Date());
  const fait = ctx.recent.some(s => String(s.date) === auj);
  const [groupe, date] = [...dernier].sort((a, b) => a[1].localeCompare(b[1]))[0] ?? [];
  const jours = date ? Math.round((new Date(`${auj}T12:00`) - new Date(`${date}T12:00`)) / 86400000) : 0;
  if (fait) return { titre: 'Séance faite, récupère.', texte: ctx.weekDone >= ctx.goal ? 'Ton objectif de la semaine est atteint.' : `${ctx.weekDone} sur ${ctx.goal} cette semaine.` };
  if (ctx.weekDone >= ctx.goal) return { titre: 'Semaine faite.', texte: 'Ton objectif est atteint. Une séance de plus, ou du repos.' };
  if (!groupe || jours < 2) return { titre: 'Laisse récupérer.', texte: 'Tout a travaillé récemment. Écoute ton corps avant de repartir.' };
  return { titre: _ATTENTE[groupe][0], texte: `${_ATTENTE[groupe][1]} : dernière séance il y a ${jours} jours.` };
}

const LEGENDE_EFFORT = `
  <p class="effort-legende">
    ${[['var(--surface-3)', 'repos'], ['var(--effort-1)', 'un peu'], ['var(--effort-2)', 'bien'], ['var(--effort-3)', 'le plus']]
      .map(([c, l]) => `<span><i style="background:${c}"></i>${l}</span>`).join('')}
  </p>`;

function _renderCorps(ctx) {
  const { titre, texte } = _conseil(ctx);
  return `
    <div class="page-section corps-accueil" data-widget="corps">
      <p class="corps-date">${new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <h2 class="corps-titre">${escapeHtml(titre)}</h2>
      ${silhouetteHTML(ctx.muscles7)}
      ${LEGENDE_EFFORT}
      <p class="corps-texte">${escapeHtml(texte)} Le corps montre tes 7 derniers jours.</p>
    </div>`;
}

const _SVG_PENCIL = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>`;
const _SVG_FLAME  = `<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:var(--color-primary)"><path d="M12 2c-1.5 3-5 5.5-5 10a5 5 0 0010 0c0-1-.3-2-.8-2.8.3 1.8-.5 3-1.7 3-1.5 0-2-1.3-1.5-2.7C13.8 8 12 5 12 2z"/></svg>`;

function _renderGoal(ctx) {
  return `
    <div class="page-section goal-card" data-widget="goal">
      <div class="goal-head">
        ${goalRingHTML(ctx.weekDone, ctx.goal)}
        <div class="goal-text">
          <p class="goal-eyebrow">Cette semaine</p>
          <p class="goal-title">${goalLabel(ctx.weekDone, ctx.goal)}</p>
          <button class="goal-edit" id="btn-edit-goal">${_SVG_PENCIL}Objectif : ${ctx.goal} / semaine</button>
        </div>
      </div>
      ${weekStripHTML(ctx.recent, ctx.jours ?? getPlanningCached().jours)}
    </div>`;
}

// Chiffres clés : un seul bloc pour le mois et la semaine. Le nombre de
// séances de la semaine est déjà dans l'anneau d'objectif.
function _renderHighlights(ctx) {
  const m = ctx.totalMin;
  const temps = m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m}<span> min</span>`;
  const vol = formatKg(ctx.monthVolume).replace(/\s?kg$/, '');
  return `
    <div class="page-section kpi-card" data-widget="highlights">
      <div class="kpi">
        <p class="kpi-value">${vol}<span> kg</span></p>
        <p class="kpi-label">soulevés ce mois · ${ctx.monthCount} séance${ctx.monthCount > 1 ? 's' : ''}</p>
      </div>
      <div class="kpi">
        <p class="kpi-value">${_SVG_FLAME}${ctx.streak}<span> sem.</span></p>
        <p class="kpi-label">objectif tenu d’affilée</p>
      </div>
      <div class="kpi">
        <p class="kpi-value">${temps}</p>
        <p class="kpi-label">d’entraînement cette semaine</p>
      </div>
      <div class="kpi">
        <p class="kpi-value">${ctx.weekCalories ? ctx.weekCalories.toLocaleString('fr-FR') : '—'}${ctx.weekCalories ? '<span> kcal</span>' : ''}</p>
        <p class="kpi-label">dépensées cette semaine</p>
      </div>
    </div>`;
}

// ── Objectif hebdo : réglage ─────────────────────────────────────────
// L'objectif est la « fréquence » du profil (déjà demandée à l'onboarding),
// désormais réglable de 1 à 7 séances par semaine.

async function _openGoalModal() {
  let n = _dashCtx.goal;
  let plan = { jours: [], heure: null };
  try { plan = await getPlanning(); } catch {}
  let jours = [...plan.jours];
  let rappel = !!plan.heure;
  let heure  = plan.heure || '08:30';

  const body = () => `
    <div class="goal-editor">
      <p class="goal-editor-label">Séances par semaine</p>
      <div class="goal-editor-row">
        <button class="goal-editor-btn" data-goal-step="-1" aria-label="Une séance de moins" ${n <= 1 ? 'disabled' : ''}>−</button>
        <span class="goal-editor-value" aria-live="polite">${n}</span>
        <button class="goal-editor-btn" data-goal-step="1" aria-label="Une séance de plus" ${n >= 7 ? 'disabled' : ''}>+</button>
      </div>
      <p class="goal-editor-level">${GOAL_LEVELS[n][0]}</p>
      <p class="goal-editor-desc">${GOAL_LEVELS[n][1]}</p>
    </div>

    <div class="goal-plan">
      <p class="goal-editor-label">Mes jours d’entraînement <span>(facultatif)</span></p>
      <div class="day-chips" role="group" aria-label="Jours d’entraînement">
        ${JOURS_COURTS.map((j, d) => `
          <button type="button" class="day-chip ${jours.includes(d) ? 'is-on' : ''}" data-day="${d}"
            aria-pressed="${jours.includes(d)}" aria-label="${JOURS_LONGS[d]}">${j}</button>`).join('')}
      </div>
      <label class="goal-remind">
        <input type="checkbox" id="goal-remind" ${rappel ? 'checked' : ''} ${jours.length ? '' : 'disabled'}>
        <span>Me rappeler ces jours-là à</span>
        <input type="time" class="form-input goal-remind-time" id="goal-remind-time" value="${heure}" ${rappel && jours.length ? '' : 'disabled'}>
      </label>
      <p class="goal-plan-hint">${jours.length
        ? 'Le rappel arrive même appli fermée, sauf si tu as déjà fait ta séance ce jour-là.'
        : 'Choisis tes jours pour recevoir un rappel ces jours-là.'}</p>
    </div>`;

  openModal({
    title: 'Mon objectif hebdo',
    body: body(),
    footer: `
      <button class="btn btn-secondary" id="btn-goal-cancel">Annuler</button>
      <button class="btn btn-primary" id="btn-goal-save" style="flex:1">Enregistrer</button>`,
  });

  const mb = document.getElementById('modal-body');
  // Affectation (et non addEventListener) : #modal-body est réutilisé par
  // toutes les modales, un écouteur ajouté à chaque ouverture s'empilerait.
  mb.onclick = (e) => {
    const b = e.target.closest('[data-goal-step]');
    const d = e.target.closest('[data-day]');
    if (b) n = Math.max(1, Math.min(7, n + parseInt(b.dataset.goalStep, 10)));
    else if (d) {
      const k = parseInt(d.dataset.day, 10);
      jours = jours.includes(k) ? jours.filter(x => x !== k) : [...jours, k].sort();
      // L'objectif suit le nombre de jours choisis (modifiable ensuite).
      if (jours.length) n = jours.length;
    } else return;
    mb.innerHTML = body();
  };
  mb.onchange = (e) => {
    if (e.target.id === 'goal-remind') { rappel = e.target.checked; mb.innerHTML = body(); }
    if (e.target.id === 'goal-remind-time') heure = e.target.value || '08:30';
  };
  const done = () => { mb.onclick = null; mb.onchange = null; closeModal(); };

  document.getElementById('btn-goal-cancel')?.addEventListener('click', done);
  document.getElementById('btn-goal-save')?.addEventListener('click', async () => {
    heure = document.getElementById('goal-remind-time')?.value || heure;
    try {
      const { error } = await supabase.from('profils')
        .upsert({ user_id: currentUser.id, frequence: n }, { onConflict: 'user_id' });
      if (error) throw error;
      const wantRemind = rappel && jours.length > 0;
      if (wantRemind && 'Notification' in window && Notification.permission === 'default') {
        try { await Notification.requestPermission(); } catch {}
      }
      done();
      const changed = JSON.stringify(plan.jours) !== JSON.stringify(jours) || (plan.heure || null) !== (wantRemind ? heure : null);
      if (changed) {
        const ok = await savePlanning({ jours, heure: wantRemind ? heure : null });
        if (wantRemind && !ok) showToast('Objectif enregistré. Active les notifications pour recevoir les rappels.', 'warning', 5000);
        else showToast('Objectif enregistré', 'success');
      } else {
        showToast('Objectif enregistré', 'success');
      }
      _dashCtx.goal   = n;
      _dashCtx.jours  = jours;
      _dashCtx.streak = goalStreakWeeks(_dashCtx.recent, n);
      _render();
    } catch {
      showToast('L\'objectif n\'a pas pu être enregistré', 'error');
    }
  });
}

function _renderStartButton() {
  return `
    <div class="page-section" data-widget="start-button">
      <button id="btn-start-seance" class="btn btn-primary btn-full btn-lg" style="gap:var(--space-3)">
        <svg viewBox="0 0 24 24" fill="currentColor" style="width:18px;height:18px">
          <polygon points="6 4 20 12 6 20"/>
        </svg>
        Lancer une séance
      </button>
    </div>`;
}

function _renderLastSeancesWidget(ctx) {
  return `
    <div class="page-section" data-widget="last-seances">
      <div class="section-header">
        <h3 class="section-title">Dernières séances</h3>
        <button class="section-link" data-nav="seances">Voir tout</button>
      </div>
      <div class="item-list">
        ${renderLastSeances(ctx.dash.lastSeances)}
      </div>
    </div>`;
}

function renderLastSeances(seances) {
  if (!seances.length) {
    return `<p style="color:var(--text-muted);font-size:var(--font-size-sm);text-align:center;padding:var(--space-4) 0">Aucune séance pour le moment</p>`;
  }
  return seances.map((s) => `
    <div class="list-item clickable" data-id="${s.id}">
      <div class="item-icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="9"/><polyline points="8.5 12.5 11 15 16 9"/>
        </svg>
      </div>
      <div class="item-body">
        <p class="item-title">${escapeHtml(s.nom) || 'Séance'}</p>
        <p class="item-subtitle">${formatDate(s.date, { weekday: 'long', year: true })}</p>
      </div>
      <div class="item-meta">
        ${s.duree_minutes ? `<p class="item-meta-primary">${formatDuration(s.duree_minutes)}</p>` : ''}
        ${s.calories_estimees != null ? `<p class="item-meta-secondary">${s.calories_estimees} kcal</p>` : ''}
      </div>
      <button class="icon-btn" data-del-seance="${s.id}" data-del-nom="${escapeHtml(s.nom) || 'Séance'}"
        aria-label="Supprimer" style="color:var(--color-error);flex-shrink:0">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>
        </svg>
      </button>
    </div>`).join('');
}

async function deleteLastSeance(id, nom, section) {
  if (!await confirmDialog(`Supprimer "${nom}" ? Cette action est définitive.`)) return;
  try {
    const { error } = await supabase.from('seances').delete().eq('id', id);
    if (error) throw error;
    showToast('Séance supprimée', 'success');
    loadHome(section);
  } catch {
    showToast('Erreur lors de la suppression', 'error');
  }
}

// ── Disposition personnalisée (mode édition) ────────────────────────────

async function _fetchLayout() {
  try {
    const { data } = await supabase.from('profils').select('home_layout').eq('user_id', currentUser.id).maybeSingle();
    const saved = data?.home_layout;
    if (!Array.isArray(saved) || !saved.length) return DEFAULT_LAYOUT.map(w => ({ ...w }));

    const merged = saved.filter(w => WIDGETS[w?.id]).map(w => ({ id: w.id, hidden: !!w.hidden }));
    // Un bloc ajouté depuis la dernière personnalisation (ex. l'objectif
    // hebdo) prend sa place par défaut au lieu d'atterrir tout en bas.
    DEFAULT_LAYOUT.forEach((w, i) => {
      if (!merged.some(m => m.id === w.id)) merged.splice(Math.min(i, merged.length), 0, { ...w });
    });
    return merged;
  } catch {
    return DEFAULT_LAYOUT.map(w => ({ ...w }));
  }
}

async function _saveLayout(layout) {
  try {
    const { error } = await supabase.from('profils').upsert({ user_id: currentUser.id, home_layout: layout }, { onConflict: 'user_id' });
    if (error) throw error;
  } catch {
    // Le cas le plus probable est l'absence de la colonne home_layout côté
    // Supabase (migration non exécutée) — on le signale plutôt que de
    // laisser l'utilisateur croire que la personnalisation est enregistrée.
    showToast('La disposition n\'a pas pu être enregistrée (vérifiez la base Supabase)', 'error', 5000);
  }
}

function _customizeButtonHTML() {
  return `
    <div class="accueil-regler">
      <button id="btn-customize-home" class="icon-btn" aria-label="Personnaliser l'accueil">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:20px;height:20px">
          <circle cx="12" cy="12" r="3"/>
          <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z"/>
        </svg>
      </button>
    </div>`;
}

function _editListHTML() {
  return `
    <div class="page-section">
      <h3 class="section-title" style="margin-bottom:var(--space-3)">Personnaliser l'accueil</h3>
      <p style="font-size:var(--font-size-xs);color:var(--text-muted);margin-bottom:var(--space-3)">
        Maintenez la poignée pour glisser un bloc à un autre endroit.
      </p>
      <div style="display:flex;flex-direction:column;gap:6px" id="edit-widget-list">
        ${_layout.map((w) => `
          <div class="list-item edit-widget-row" data-widget-row="${w.id}" style="opacity:${w.hidden ? 0.5 : 1}">
            <button class="icon-btn edit-drag-handle" data-drag-handle aria-label="Réorganiser ${WIDGETS[w.id]?.label ?? w.id}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:18px;height:18px"><line x1="4" y1="8" x2="20" y2="8"/><line x1="4" y1="16" x2="20" y2="16"/></svg>
            </button>
            <div class="item-body">
              <p class="item-title">${WIDGETS[w.id]?.label ?? w.id}</p>
            </div>
            <button class="icon-btn" data-action="toggle" data-id="${w.id}" aria-label="${w.hidden ? 'Afficher' : 'Masquer'}">
              ${w.hidden
                ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:16px;height:16px"><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`
                : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:16px;height:16px"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`}
            </button>
          </div>`).join('')}
      </div>
      <button class="btn btn-primary btn-full" id="btn-done-customize" style="margin-top:var(--space-4)">Terminé</button>
      <button class="btn btn-ghost btn-full" id="btn-reset-customize" style="margin-top:var(--space-2);color:var(--text-muted)">Réinitialiser l'ordre</button>
    </div>`;
}

// ── État + rendu ──────────────────────────────────────────────────────

let _section  = null;
let _dashCtx  = null;
let _layout   = null;
let _editMode = false;

function _render() {
  if (!_section || !_dashCtx) return;

  if (_editMode) {
    _section.innerHTML = _customizeButtonHTML() + _editListHTML();
    _bindEditEvents();
    return;
  }

  const widgetsHtml = _layout
    .filter(w => !w.hidden)
    .map(w => WIDGETS[w.id]?.render(_dashCtx) ?? '')
    .join('');

  _section.innerHTML = _customizeButtonHTML() + widgetsHtml;

  _bindNormalEvents();
}

function _bindNormalEvents() {
  _section.querySelector('#btn-customize-home')?.addEventListener('click', () => { _editMode = true; _render(); });
  _section.querySelector('#btn-start-seance')?.addEventListener('click', () => openQuickLaunchModal());
  _section.querySelector('#btn-edit-goal')?.addEventListener('click', _openGoalModal);

  _section.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.nav));
  });

  _section.querySelectorAll('.item-list [data-id]').forEach((item) => {
    item.addEventListener('click', () => navigate('seances'));
  });
  _section.querySelectorAll('[data-del-seance]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteLastSeance(btn.dataset.delSeance, btn.dataset.delNom, _section);
    });
  });
}

function _bindEditEvents() {
  _section.querySelector('#btn-customize-home')?.addEventListener('click', () => { _editMode = false; _render(); });
  _section.querySelector('#btn-done-customize')?.addEventListener('click', () => { _editMode = false; _render(); });

  _section.querySelector('#btn-reset-customize')?.addEventListener('click', () => {
    _layout = DEFAULT_LAYOUT.map(w => ({ ...w }));
    _saveLayout(_layout);
    _render();
  });

  _section.querySelector('#edit-widget-list')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="toggle"]');
    if (!btn) return;
    const idx = _layout.findIndex(w => w.id === btn.dataset.id);
    if (idx === -1) return;
    _layout[idx].hidden = !_layout[idx].hidden;
    _saveLayout(_layout);
    _render();
  });

  _bindDragReorder(_section.querySelector('#edit-widget-list'));
}

// ── Glisser-déposer pour réordonner (mode édition) ──────────────────────
// Drag "shadow" classique : l'élément saisi suit le pointeur en position
// fixe, un espace réservé (placeholder) marque sa future place dans la
// liste et se déplace au fil du survol des autres lignes.

function _bindDragReorder(listEl) {
  if (!listEl) return;
  let dragEl = null, placeholder = null, startY = 0, startTop = 0;

  const onMove = (e) => {
    if (!dragEl) return;
    const dy = e.clientY - startY;
    dragEl.style.top = `${startTop + dy}px`;

    const dragMid = startTop + dy + dragEl.offsetHeight / 2;
    const rows = [...listEl.querySelectorAll('[data-widget-row]')].filter(r => r !== dragEl);

    let target = null;
    for (const r of rows) {
      const rect = r.getBoundingClientRect();
      if (dragMid < rect.top + rect.height / 2) { target = r; break; }
    }
    if (target) listEl.insertBefore(placeholder, target);
    else listEl.appendChild(placeholder);
  };

  const onUp = () => {
    if (!dragEl) return;
    listEl.insertBefore(dragEl, placeholder);
    placeholder.remove();
    dragEl.classList.remove('dragging');
    dragEl.style.position = dragEl.style.left = dragEl.style.top = dragEl.style.width = '';
    dragEl.style.zIndex = dragEl.style.pointerEvents = '';
    document.body.style.userSelect = '';

    const newOrder = [...listEl.querySelectorAll('[data-widget-row]')].map(r => r.dataset.widgetRow);
    _layout = newOrder.map(id => _layout.find(w => w.id === id)).filter(Boolean);
    _saveLayout(_layout);

    dragEl = null; placeholder = null;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
  };

  listEl.querySelectorAll('[data-drag-handle]').forEach(handle => {
    handle.addEventListener('pointerdown', (e) => {
      const row = handle.closest('[data-widget-row]');
      if (!row) return;
      e.preventDefault();

      dragEl = row;
      startY = e.clientY;
      const rect = row.getBoundingClientRect();
      startTop = rect.top;

      placeholder = document.createElement('div');
      placeholder.className = 'edit-row-placeholder';
      placeholder.style.height = `${rect.height}px`;
      row.after(placeholder);

      row.style.position = 'fixed';
      row.style.left = `${rect.left}px`;
      row.style.top = `${rect.top}px`;
      row.style.width = `${rect.width}px`;
      row.style.zIndex = '1000';
      row.style.pointerEvents = 'none';
      row.classList.add('dragging');
      document.body.style.userSelect = 'none';

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  });
}

// ── Export de la page ─────────────────────────────────────────────────

export async function loadHome(section) {
  _section  = section;
  _editMode = false;
  const prenom = getUserPrenom();

  section.innerHTML = `
    <div class="page-section">
      <div class="skeleton skeleton-title" style="width:55%;margin-bottom:6px"></div>
      <div class="skeleton skeleton-text" style="width:35%"></div>
    </div>
    <div class="grid-2" style="margin-bottom:var(--space-6)">
      <div class="skeleton skeleton-card"></div>
      <div class="skeleton skeleton-card"></div>
    </div>`;

  const [dash, layout] = await Promise.all([
    fetchDashboard(currentUser.id).catch(() => ({ seancesWeek: [], seanceToday: null, lastSeances: [], recent: [], frequence: null, seriesMonth: [] })),
    _fetchLayout(),
  ]);

  _dashCtx = _buildCtx(prenom, dash);
  _layout  = layout;
  _render();
}
