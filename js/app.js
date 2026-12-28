import { initAuth, signIn, signUp, signOut, resetPassword, updatePassword, getUserPrenom, currentUser } from './auth.js';
import { initRouter, registerPage, navigate } from './router.js';
import { showToast, lsGet, lsSet, lsRemove, openModal, closeModal, localDateStr } from './utils.js';
import { exportAllData as exportData, importAllData, isRecoveryLink, linkError } from './supabase.js';
import { getProfilSummary } from '../pages/profil.js';

import { loadHome }        from '../pages/home.js';
import { loadSeances }     from '../pages/seances.js';
import { loadProgrammes }  from '../pages/programmes.js';
import { loadStats }       from '../pages/stats.js';
import { loadNutrition }   from '../pages/nutrition.js';
import { loadExercices }   from '../pages/exercices.js';
import { loadProfil }      from '../pages/profil.js';
import { initTimer }       from '../components/timer.js';
import { initOnboarding, checkOnboardingDone, resetOnboardingDone } from '../pages/onboarding.js';
import { openQuickLaunchModal } from './quick-launch.js';
import { initActiveBar }        from './active-bar.js';
import { initSyncQueue }        from './sync-queue.js';
import { removePushSubscription } from './push.js';
import { initSyncFailures }     from './sync-failures.js';
import { initReminders }        from './reminders.js';
import { capturePendingCode, hasPendingCode } from './coaching.js';
import { hasActiveSeance }      from '../pages/seance-active.js';

// ── Thème ────────────────────────────────────────────────────────────

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const meta = document.getElementById('theme-meta');
  if (meta) meta.content = theme === 'dark' ? '#17121C' : '#FFFFFF';
  lsSet('theme', theme);
  // La couleur par défaut a une variante plus claire sur fond sombre.
  const accent = lsGet('accent');
  if (accent) applyAccent(accent);
}

// ── Couleur d'accent ────────────────────────────────────────────────
// Charte « Pulse » : des accents francs, lisibles sur le fond encre.
// Le texte posé sur l'accent (--color-primary-ink) est choisi selon la
// luminance de la couleur, pour que les boutons restent lisibles.

const ACCENT_PALETTES = [
  { id: 'carmin',  label: 'Carmin (défaut)',       hex: '#A3103C' },
  { id: 'signal',  label: 'Orange signal',          hex: '#FF4D29' },
  { id: 'bleu',    label: 'Bleu électrique',        hex: '#3D7BFF' },
  { id: 'violet',  label: 'Violet',                 hex: '#B18CFF' },
  { id: 'citron',  label: 'Citron',                 hex: '#C8FF4D' },
  { id: 'or',      label: 'Or',                     hex: '#C9A35C' },
  { id: 'menthe',  label: 'Menthe',                 hex: '#3DDCB4' },
];
const DEFAULT_ACCENT = ACCENT_PALETTES[0].hex;
const DEFAULT_ACCENT_SOMBRE = '#E5486F'; // le carmin est illisible en texte sur fond sombre

function _hexToRgb(hex) {
  const v = hex.replace('#', '');
  return [0, 2, 4].map(i => parseInt(v.substr(i, 2), 16));
}
function _mixHex(hex, withHex, amount) {
  const [r1, g1, b1] = _hexToRgb(hex);
  const [r2, g2, b2] = _hexToRgb(withHex);
  const m = (a, b) => Math.round(a * (1 - amount) + b * amount);
  return `rgb(${m(r1, r2)}, ${m(g1, g2)}, ${m(b1, b2)})`;
}
function _rgba(hex, a) {
  const [r, g, b] = _hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
// Luminance relative (WCAG) : au-dessus de 0,18, un texte encre sur
// l'accent contraste mieux qu'un texte blanc.
function _inkFor(hex) {
  const L = _hexToRgb(hex)
    .map(c => c / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  const lum = 0.2126 * L[0] + 0.7152 * L[1] + 0.0722 * L[2];
  return lum > 0.18 ? '#121212' : '#FFFFFF';
}

// L'accent est appliqué en aplat : ni dégradé, ni halo coloré. Les jetons
// de lueur et d'ombre accent ne sont volontairement plus écrits ici — ils
// gardent la valeur neutre définie dans css/variables.css. Les écraser
// avec des valeurs teintées annulerait la refonte à chaque changement de
// couleur, puisque les styles en ligne l'emportent sur la feuille.
function applyAccent(choix) {
  const sombre = document.documentElement.getAttribute('data-theme') === 'dark';
  const hex = sombre && choix.toLowerCase() === DEFAULT_ACCENT.toLowerCase() ? DEFAULT_ACCENT_SOMBRE : choix;
  const root  = document.documentElement.style;
  const hover = _mixHex(hex, '#000000', 0.18);

  root.setProperty('--color-primary',       hex);
  root.setProperty('--color-primary-hover', hover);
  root.setProperty('--color-primary-light', _rgba(hex, 0.14));
  root.setProperty('--color-primary-ink',   _inkFor(hex));
  root.setProperty('--color-primary-grad',  hex);
  root.setProperty('--color-primary-grad-v',hex);
  root.setProperty('--border-focus',        _rgba(hex, 0.58));
  root.setProperty('--border-ember',        _rgba(hex, 0.26));
  root.setProperty('--chart-line',          hex);

  lsSet('accent', choix);
}

function initTheme() {
  const saved = lsGet('theme');
  const preferred = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  applyTheme(saved || preferred);
  // Passage à la charte Pulse : l'ancien or par défaut (enregistré pour
  // tout le monde au premier lancement) bascule une seule fois sur le
  // nouvel accent. Un accent choisi volontairement est conservé.
  let accent = lsGet('accent');
  if (!lsGet('pulse_migrated')) {
    if (!accent || accent.toLowerCase() === '#c9a35c') accent = DEFAULT_ACCENT;
    lsSet('pulse_migrated', '1');
  }
  // Passage à la charte « Le corps » : l'orange, ancien défaut enregistré
  // pour tout le monde, laisse la place au carmin une seule fois. Il reste
  // proposé dans Apparence.
  if (!lsGet('corps_migrated')) {
    if (!accent || accent.toLowerCase() === '#ff4d29') accent = DEFAULT_ACCENT;
    lsSet('corps_migrated', '1');
  }
  applyAccent(accent || DEFAULT_ACCENT);

  document.getElementById('appearance-btn')?.addEventListener('click', _openAppearanceModal);
}

function _appearanceModalBody() {
  const theme  = document.documentElement.getAttribute('data-theme');
  const accent = lsGet('accent') || DEFAULT_ACCENT;
  return `
    <div style="display:flex;flex-direction:column;gap:var(--space-5)">
      <div>
        <p class="form-label" style="margin-bottom:var(--space-3)">Mode</p>
        <div style="display:flex;gap:var(--space-2)">
          <button class="btn ${theme === 'dark' ? 'btn-primary' : 'btn-secondary'} appearance-mode-btn" data-mode="dark" style="flex:1">🌙 Sombre</button>
          <button class="btn ${theme === 'light' ? 'btn-primary' : 'btn-secondary'} appearance-mode-btn" data-mode="light" style="flex:1">☀️ Clair</button>
        </div>
      </div>
      <div>
        <p class="form-label" style="margin-bottom:var(--space-3)">Couleur d'accent</p>
        <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:var(--space-3)">
          ${ACCENT_PALETTES.map(p => `
            <button class="appearance-swatch" data-color="${p.hex}" title="${p.label}" aria-label="${p.label}"
              style="aspect-ratio:1;border-radius:50%;background:${p.hex};cursor:pointer;
                border:2px solid var(--surface);
                box-shadow:${p.hex.toLowerCase() === accent.toLowerCase() ? '0 0 0 2px var(--text-primary)' : 'none'};
                display:flex;align-items:center;justify-content:center">
              ${p.hex.toLowerCase() === accent.toLowerCase() ? `
                <svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="width:16px;height:16px">
                  <polyline points="20 6 9 17 4 12"/>
                </svg>` : ''}
            </button>`).join('')}
        </div>
      </div>
    </div>`;
}

function _openAppearanceModal() {
  openModal({ title: 'Apparence', body: _appearanceModalBody() });
  _bindAppearanceModal();
}

function _bindAppearanceModal() {
  document.querySelectorAll('.appearance-mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      applyTheme(btn.dataset.mode);
      document.getElementById('modal-body').innerHTML = _appearanceModalBody();
      _bindAppearanceModal();
    });
  });
  document.querySelectorAll('.appearance-swatch').forEach(btn => {
    btn.addEventListener('click', () => {
      applyAccent(btn.dataset.color);
      document.getElementById('modal-body').innerHTML = _appearanceModalBody();
      _bindAppearanceModal();
    });
  });
}

// ── Auth UI ───────────────────────────────────────────────────────────

// Traduction des messages d'erreur Supabase
function _authErrFr(msg = '') {
  if (msg.includes('Invalid login credentials'))     return 'Email ou mot de passe incorrect.';
  if (msg.includes('Email not confirmed'))           return 'Email non confirmé. Vérifiez votre boîte mail.';
  if (msg.includes('User already registered'))       return 'Un compte existe déjà avec cet email.';
  if (msg.includes('Password should be at least'))  return 'Le mot de passe doit contenir au moins 6 caractères.';
  if (msg.includes('Unable to validate email'))     return 'Adresse e-mail invalide.';
  if (msg.includes('signup is disabled'))           return 'Les inscriptions sont désactivées.';
  if (msg.includes('should be different'))          return 'Choisissez un mot de passe différent de l\'ancien.';
  if (msg.includes('rate limit'))                   return 'Trop de tentatives. Réessayez dans quelques minutes.';
  return msg;
}

// Lien « mot de passe oublié » : on demande le nouveau mot de passe avant
// d'ouvrir l'appli.
// Mémorisé jusqu'au bout : le lien ne sert qu'une fois, un rechargement de
// la page ne doit pas faire sauter cette étape.
let _recovering = isRecoveryLink || lsGet('recuperation') === true;
if (isRecoveryLink) lsSet('recuperation', true);
function _endRecovery() { _recovering = false; lsRemove('recuperation'); }
let _showNewPassword = () => {};

function initAuthUI() {
  const authScreen = document.getElementById('auth-screen');
  const tabBtns    = authScreen.querySelectorAll('.tab-btn');
  const loginForm  = document.getElementById('login-form');
  const regForm    = document.getElementById('register-form');
  const resetForm  = document.getElementById('reset-form');
  const newForm    = document.getElementById('newpass-form');
  const errorEl    = document.getElementById('auth-error');
  const successEl  = document.getElementById('auth-success');

  const showError   = (msg) => { errorEl.textContent = _authErrFr(msg); errorEl.classList.remove('hidden'); successEl?.classList.add('hidden'); };
  const showSuccess = (msg) => { if (successEl) { successEl.textContent = msg; successEl.classList.remove('hidden'); } errorEl.classList.add('hidden'); };
  const clearMsgs   = () => { errorEl.classList.add('hidden'); successEl?.classList.add('hidden'); };

  function showView(view) {
    loginForm.classList.toggle('hidden', view !== 'login');
    regForm.classList.toggle('hidden',   view !== 'register');
    resetForm?.classList.toggle('hidden', view !== 'reset');
    newForm?.classList.toggle('hidden', view !== 'newpass');
    authScreen.querySelector('.auth-tabs')?.classList.toggle('hidden', view === 'newpass');
    // Mettre à jour les onglets
    tabBtns.forEach(b => b.classList.toggle('active', b.dataset.tab === view));
    clearMsgs();
  }

  // Onglets connexion / inscription
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => showView(btn.dataset.tab));
  });

  // Connexion
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearMsgs();
    const email    = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const btn      = loginForm.querySelector('button[type=submit]');
    btn.disabled   = true;
    btn.textContent = 'Connexion…';
    try {
      await signIn(email, password);
    } catch (err) {
      showError(err.message);
    } finally {
      btn.disabled   = false;
      btn.textContent = 'Se connecter';
    }
  });

  // Inscription
  regForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearMsgs();
    const prenom   = document.getElementById('register-name').value.trim();
    const email    = document.getElementById('register-email').value.trim();
    const password = document.getElementById('register-password').value;
    const btn      = regForm.querySelector('button[type=submit]');
    btn.disabled   = true;
    btn.textContent = 'Création…';
    try {
      await signUp(email, password, prenom);
      showView('login');
      showSuccess(`Compte créé ! Un e-mail de confirmation a été envoyé à ${email}. Cliquez sur le lien pour activer votre compte.`);
    } catch (err) {
      showError(err.message);
    } finally {
      btn.disabled   = false;
      btn.textContent = 'Créer mon compte';
    }
  });

  // Mot de passe oublié — lien
  document.getElementById('btn-forgot-password')?.addEventListener('click', () => showView('reset'));
  document.getElementById('btn-back-login')?.addEventListener('click',  () => showView('login'));

  // Formulaire reset
  resetForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearMsgs();
    const email = document.getElementById('reset-email').value.trim();
    const btn   = resetForm.querySelector('button[type=submit]');
    btn.disabled = true;
    btn.textContent = 'Envoi…';
    try {
      await resetPassword(email);
      showView('login');
      showSuccess(`Lien de réinitialisation envoyé à ${email}. Vérifiez votre boîte mail.`);
    } catch (err) {
      showError(err.message);
    } finally {
      btn.disabled    = false;
      btn.textContent = 'Envoyer le lien';
    }
  });

  // Nouveau mot de passe — affiché à l'arrivée par le lien reçu par e-mail
  newForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearMsgs();
    const password = document.getElementById('newpass-password').value;
    if (password !== document.getElementById('newpass-confirm').value) {
      showError('Les deux mots de passe sont différents.');
      return;
    }
    const btn = newForm.querySelector('button[type=submit]');
    btn.disabled = true;
    btn.textContent = 'Enregistrement…';
    try {
      await updatePassword(password);
      _endRecovery();
      showToast('Mot de passe modifié', 'success');
      _onLoggedIn(currentUser);
    } catch (err) {
      showError(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Enregistrer';
    }
  });

  document.getElementById('btn-newpass-later')?.addEventListener('click', () => {
    _endRecovery();
    _onLoggedIn(currentUser);
  });

  _showNewPassword = () => {
    // Appelé à chaque évènement de session : ne pas vider le formulaire.
    authScreen.classList.remove('hidden');
    if (newForm?.classList.contains('hidden')) showView('newpass');
  };

  if (linkError) showError('Ce lien est invalide ou a expiré. Demandez-en un nouveau.');
}

// ── Drawer utilisateur ────────────────────────────────────────────────

function initUserDrawer() {
  const drawer  = document.getElementById('user-drawer');
  const overlay = drawer.querySelector('.drawer-overlay');

  document.getElementById('user-menu-btn')?.addEventListener('click', async () => {
    const user   = currentUser;
    const prenom = getUserPrenom();
    document.getElementById('drawer-avatar').textContent = prenom.charAt(0).toUpperCase();
    document.getElementById('drawer-name').textContent   = prenom;
    document.getElementById('drawer-email').textContent  = user?.email || '';
    drawer.classList.remove('hidden');

    // Afficher le résumé du profil (objectif + niveau)
    const badgesEl = document.getElementById('drawer-profile-badges');
    if (badgesEl) {
      badgesEl.innerHTML = '';
      const summary = await getProfilSummary();
      if (summary) {
        [summary.objectifLabel, summary.niveauLabel].filter(Boolean).forEach(label => {
          const span = document.createElement('span');
          span.style.cssText = 'font-size:11px;padding:3px 10px;border-radius:999px;background:var(--color-primary-light);color:var(--color-primary);font-weight:700;white-space:nowrap';
          span.textContent = label;
          badgesEl.appendChild(span);
        });
      }
    }
  });

  overlay.addEventListener('click', () => drawer.classList.add('hidden'));

  // Profil
  document.getElementById('btn-profil')?.addEventListener('click', () => {
    drawer.classList.add('hidden');
    import('../js/router.js').then(({ navigate }) => navigate('profil'));
  });

  // Déconnexion
  document.getElementById('btn-logout')?.addEventListener('click', async () => {
    drawer.classList.add('hidden');
    await removePushSubscription();
    await signOut();
  });

  // Export JSON
  document.getElementById('btn-export')?.addEventListener('click', async () => {
    drawer.classList.add('hidden');
    try {
      const data = await exportData(currentUser.id);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href     = url;
      a.download = `forme-export-${localDateStr()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Export réussi !', 'success');
    } catch {
      showToast('Erreur lors de l\'export', 'error');
    }
  });

  // Import JSON
  document.getElementById('btn-import')?.addEventListener('click', () => {
    drawer.classList.add('hidden');
    document.getElementById('import-file-input').click();
  });

  document.getElementById('import-file-input')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      await importAllData(currentUser.id, json);
      showToast('Import réussi !', 'success');
      navigate('home');
    } catch {
      showToast('Fichier invalide ou erreur d\'import', 'error');
    }
    e.target.value = '';
  });
}

// ── Enregistrement des pages ──────────────────────────────────────────

function registerPages() {
  registerPage('home',        loadHome,       'Forme');
  registerPage('seances',     loadSeances,    'Séances');
  registerPage('programmes',  loadProgrammes, 'Programmes');
  registerPage('stats',       loadStats,      'Progrès');
  registerPage('nutrition',   loadNutrition,  'Manger');
  registerPage('exercices',   loadExercices,  'Exercices');
  registerPage('profil',      loadProfil,     'Mon profil');
}

// ── Boot ──────────────────────────────────────────────────────────────

let _appInitialized = false;

function showAuth() {
  // Déconnexion avec l'appli lancée : on repart d'une page neuve plutôt que
  // de réafficher l'écran de connexion par-dessus l'état du compte
  // précédent (bouton resté sur « Connexion… », appli déjà initialisée qui
  // ne se réaffichait plus à la connexion suivante).
  if (_appInitialized) { location.reload(); return; }
  _endRecovery();
  document.getElementById('auth-screen').classList.remove('hidden');
  document.getElementById('onboarding-screen').classList.add('hidden');
  document.getElementById('main-app').classList.add('hidden');
}

function _launchApp() {
  _appInitialized = true;
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('onboarding-screen').classList.add('hidden');
  document.getElementById('main-app').classList.remove('hidden');
  initTimer();
  initUserDrawer();
  registerPages();
  initRouter();
  initQuickLaunchLongPress();
  initActiveBar();
  initSyncFailures();
  initSyncQueue();
  initReminders();
  // Arrivée par un lien d'invitation coach : l'onglet Coaching propose
  // de rejoindre avec le code déjà rempli.
  if (hasPendingCode()) navigate('programmes', { tab: 'coach' });
}

// ── Appui long sur l'onglet "Séances" → lancement rapide d'une routine ─

function initQuickLaunchLongPress() {
  const btn = document.querySelector('.nav-item[data-page="seances"]');
  if (!btn) return;

  const LONG_PRESS_MS = 500;
  let timer = null;
  let triggered = false;

  const start = () => {
    triggered = false;
    timer = setTimeout(() => {
      triggered = true;
      navigator.vibrate?.(10);
      openQuickLaunchModal();
    }, LONG_PRESS_MS);
  };
  const cancel = () => clearTimeout(timer);

  btn.addEventListener('pointerdown', start);
  btn.addEventListener('pointerup', cancel);
  btn.addEventListener('pointerleave', cancel);
  btn.addEventListener('pointercancel', cancel);

  // Empêche la navigation normale si l'appui long a déjà déclenché la modale
  btn.addEventListener('click', (e) => {
    if (triggered) {
      e.stopPropagation();
      e.preventDefault();
      triggered = false;
    }
  });
}

function _onLoggedIn(user) {
  if (_appInitialized) {
    // Rafraîchissement de token — l'app tourne déjà
    document.getElementById('auth-screen').classList.add('hidden');
    return;
  }
  if (_recovering) { _showNewPassword(); return; }

  if (sessionStorage.getItem('force_onboarding') === '1') {
    sessionStorage.removeItem('force_onboarding');
    resetOnboardingDone(user.id);
  }

  if (!checkOnboardingDone(user.id)) {
    document.getElementById('auth-screen').classList.add('hidden');
    const screen = document.getElementById('onboarding-screen');
    screen.classList.remove('hidden');
    initOnboarding(screen, () => _launchApp());
  } else {
    _launchApp();
  }
}

// Nouvelle version de l'appli installée : on recharge pour l'utiliser,
// mais jamais en pleine séance ni sur une fenêtre ouverte (récap de fin,
// saisie en cours) ni pendant le choix d'un nouveau mot de passe (le lien
// reçu ne sert qu'une fois) — on attend que l'utilisateur ait fini.
function _reloadWhenIdle() {
  const idle = () => !hasActiveSeance() && !_recovering
    && document.getElementById('modal-overlay')?.classList.contains('hidden') !== false;
  if (idle()) { window.location.reload(); return; }
  const id = setInterval(() => {
    if (idle()) { clearInterval(id); window.location.reload(); }
  }, 2000);
}

async function boot() {
  capturePendingCode();
  initTheme();
  initAuthUI();
  _initDemoButton();

  await initAuth(_onLoggedIn, showAuth);

  if ('serviceWorker' in navigator) {
    // updateViaCache: 'none' — GitHub Pages ne permet pas de configurer les
    // en-têtes de cache HTTP ; sans ça, le navigateur peut continuer à
    // vérifier les mises à jour du service worker sur une copie de
    // service-worker.js mise en cache par le HTTP normal, et ne jamais
    // détecter qu'il a changé. Ça force toujours une vraie requête réseau
    // pour CE fichier précis (les autres restent gérés par le SW lui-même).
    navigator.serviceWorker.register('/service-worker.js', { updateViaCache: 'none' })
      .then((reg) => reg.update().catch(() => {}))
      .catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', _reloadWhenIdle);
  }
}

// ── Bouton Mode démo (localhost uniquement) ───────────────────────────

function _initDemoButton() {
  const isLocalhost = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  if (!isLocalhost) return;

  const section = document.getElementById('auth-demo-section');
  const btn     = document.getElementById('btn-demo');
  if (!section || !btn) return;

  section.classList.remove('hidden');

  btn.addEventListener('click', () => {
    sessionStorage.setItem('force_onboarding', '1');
    document.querySelector('.tab-btn[data-tab="login"]')?.click();
    const emailEl = document.getElementById('login-email');
    const pwdEl   = document.getElementById('login-password');
    if (emailEl) emailEl.value = 'demo@musclapp.fr';
    if (pwdEl)   pwdEl.value   = 'Demo1234!';
    document.getElementById('login-form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}

boot();
