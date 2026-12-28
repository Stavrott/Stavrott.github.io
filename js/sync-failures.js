// ── Enregistrements refusés par la base ───────────────────────────────
// Prévient l'utilisateur quand une opération de la file hors-ligne est
// refusée, et lui permet de la relancer depuis le menu utilisateur.

import { failedItems, retryFailed, discardFailed } from './sync-queue.js';
import { showToast, openModal, closeModal, confirmDialog, escapeHtml } from './utils.js';
import { fieldByKey, FIELD_DB_COLUMN, formatFieldDisplay } from './metrics.js';

const _TABLES = { series: 'Série', seances: 'Séance' };

function _label(it) {
  if (it.op === 'task') return 'Charges du programme';
  const nom = _TABLES[it.table] ?? it.table;
  if (it.op === 'delete') return `${nom} : suppression`;
  if (it.op === 'update') return `${nom} : modification`;
  const valeurs = Object.entries(FIELD_DB_COLUMN)
    .filter(([, col]) => it.row?.[col] != null)
    .map(([key, col]) => formatFieldDisplay(fieldByKey(key), it.row[col]))
    .join(' × ');
  return [it.row?.exercice_nom ?? nom, valeurs].filter(Boolean).join(' · ');
}

const _phrase = n => `${n} enregistrement${n > 1 ? 's' : ''} refusé${n > 1 ? 's' : ''}`;

function _paintMenu() {
  const btn = document.getElementById('btn-sync-failed');
  if (!btn) return;
  const n = failedItems().length;
  btn.classList.toggle('hidden', n === 0);
  btn.querySelector('span').textContent = _phrase(n);
}

function _open() {
  const items = failedItems();
  openModal({
    title: 'Enregistrements refusés',
    body: `
      <p style="font-size:var(--font-size-sm);color:var(--text-secondary);margin-bottom:var(--space-4)">
        La base a refusé ces données. Elles sont gardées sur cet appareil : tu peux réessayer.
      </p>
      <div class="item-list">
        ${items.map(it => `
          <div class="list-item">
            <div class="item-body">
              <p class="item-title">${escapeHtml(_label(it))}</p>
              <p class="item-subtitle">${escapeHtml(it.error?.message ?? 'Erreur inconnue')}</p>
            </div>
          </div>`).join('')}
      </div>`,
    footer: `
      <button class="btn btn-secondary" id="sf-discard" style="color:var(--color-error)">Supprimer</button>
      <button class="btn btn-primary" id="sf-retry" style="flex:1">Réessayer</button>`,
  });

  document.getElementById('sf-discard')?.addEventListener('click', async () => {
    if (!await confirmDialog('Supprimer ces données ? Elles seront perdues définitivement.')) return;
    discardFailed();
    showToast('Données supprimées', 'success');
  });
  document.getElementById('sf-retry')?.addEventListener('click', async () => {
    closeModal();
    if (!navigator.onLine) { showToast('Pas de réseau : réessaie une fois connecté', 'warning'); return; }
    if (await retryFailed()) showToast('Données renvoyées', 'success');
    else if (!failedItems().length) showToast('Envoi dès que le réseau revient', 'info');
  });
}

export function initSyncFailures() {
  window.addEventListener('forme-sync-change', _paintMenu);
  window.addEventListener('forme-sync-failed', (e) => {
    showToast(`${_phrase(e.detail.count)} par la base. Ouvre le menu utilisateur pour réessayer.`, 'error', 8000);
  });
  document.getElementById('btn-sync-failed')?.addEventListener('click', () => {
    document.getElementById('user-drawer')?.classList.add('hidden');
    _open();
  });
  _paintMenu();
}
