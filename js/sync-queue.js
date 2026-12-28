// ── File d'attente hors-ligne ──────────────────────────────────────────
// En salle, le réseau coupe souvent (sous-sol, Wi-Fi captif). Une série
// validée ne doit jamais être perdue pour autant : si l'écriture échoue,
// elle part dans cette file (localStorage) et est rejouée dès que le
// réseau revient — à l'ouverture de l'app, toutes les 30 s et à chaque
// retour en ligne. L'ordre des opérations est respecté.
//
// Une opération que la base refuse (contrainte, colonne absente…) ne bloque
// pas les suivantes et n'est jamais jetée : elle passe dans une liste
// d'échecs, que l'utilisateur peut relancer (js/sync-failures.js).

import { supabase } from './supabase.js';
import { currentUser } from './auth.js';

const KEY = 'forme_sync_queue';
const KEY_FAILED = 'forme_sync_failed';
let _busy = false;
let _started = false;

function _read(key) {
  try { return JSON.parse(localStorage.getItem(key)) ?? []; } catch { return []; }
}
function _write(key, list) {
  try { localStorage.setItem(key, JSON.stringify(list)); } catch {}
}
const _load = () => _read(KEY);

// Une opération appartient au compte qui l'a créée : sur un téléphone
// partagé, elle attend que ce compte se reconnecte.
function _isMine(it) {
  const uid = it.uid ?? it.row?.user_id;
  return !uid || uid === currentUser?.id;
}

function _notifyChange() {
  window.dispatchEvent(new CustomEvent('forme-sync-change', {
    detail: { pending: pendingCount(), failed: failedItems().length },
  }));
}

function _save(q) {
  _write(KEY, q);
  _notifyChange();
}

const _newId = () => 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// Identifiant de ligne choisi par l'appareil : une insertion rejouée après
// une réponse perdue retombe sur la même ligne au lieu d'en créer une autre.
export function newRowId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function _push(op) {
  const it = { id: _newId(), uid: currentUser?.id ?? null, tries: 0, ...op };
  _save([..._load(), it]);
  return it.id;
}

export function pendingCount() { return _load().filter(_isMine).length; }

export function enqueueInsert(table, row) {
  return _push({ op: 'insert', table, row: { ...row, id: row.id ?? newRowId() } });
}

export function enqueueUpdate(table, matchId, changes) {
  // La ligne attend encore d'être créée : on corrige l'insertion elle-même.
  const waiting = [..._load(), ..._read(KEY_FAILED)]
    .find(x => x.op === 'insert' && x.table === table && x.row?.id === matchId);
  if (waiting && patchQueuedInsert(waiting.id, changes)) return;
  _push({ op: 'update', table, matchId, changes });
}

export function enqueueDelete(table, matchId) {
  _push({ op: 'delete', table, matchId });
}

// ── Tâches ────────────────────────────────────────────────────────────
// Pour une écriture qui dépend de l'état de la base au moment où elle part
// (lire, modifier, réécrire). `run(payload)` renvoie l'erreur, ou null.

const _tasks = new Map();
export function registerTask(name, run) { _tasks.set(name, run); }
export function enqueueTask(name, payload) { return _push({ op: 'task', name, payload }); }

// Une série encore en attente qu'on dé-valide : on la retire de la file.
// La première tentative a pu aboutir sans que la réponse nous parvienne,
// donc on demande aussi la suppression de la ligne (sans effet si absente).
export function cancelQueued(id) {
  const it = [..._load(), ..._read(KEY_FAILED)].find(x => x.id === id);
  if (!it) return;
  _write(KEY_FAILED, _read(KEY_FAILED).filter(x => x.id !== id));
  _save(_load().filter(x => x.id !== id));
  if (it.op === 'insert' && it.row?.id) enqueueDelete(it.table, it.row.id);
}

// Valeur corrigée sur une série encore en attente.
export function patchQueuedInsert(id, changes) {
  for (const key of [KEY, KEY_FAILED]) {
    const list = _read(key);
    const it = list.find(x => x.id === id && x.op === 'insert');
    if (!it) continue;
    Object.assign(it.row, changes);
    _write(key, list);
    _notifyChange();
    return true;
  }
  return false;
}

// ── Échecs ────────────────────────────────────────────────────────────

export function failedItems() { return _read(KEY_FAILED).filter(_isMine); }

export function retryFailed() {
  const mine = failedItems().map(({ error, ...it }) => ({ ...it, tries: 0 }));
  _write(KEY_FAILED, _read(KEY_FAILED).filter(x => !_isMine(x)));
  // En tête de file : ces opérations sont antérieures à celles en attente.
  _save([...mine, ..._load()]);
  return flushQueue();
}

export function discardFailed() {
  _write(KEY_FAILED, _read(KEY_FAILED).filter(x => !_isMine(x)));
  _notifyChange();
}

// Refus de la base qu'un nouvel essai ne changera pas : donnée invalide
// (22), contrainte (23), droits ou structure (42), requête refusée par
// l'API (PGRST1, PGRST2). Le reste — réseau, session expirée, base
// surchargée — est passager : on réessaiera.
export function isPermanentError(error) {
  return /^(22|23|42)[0-9A-Z]{3}$|^PGRST[12]\d\d$/.test(String(error?.code ?? ''));
}

async function _run(it) {
  if (it.op === 'insert') {
    const { error } = await supabase.from(it.table).upsert(it.row, { onConflict: 'id' });
    return error ?? null;
  }
  if (it.op === 'update') {
    const { error } = await supabase.from(it.table).update(it.changes).eq('id', it.matchId);
    return error ?? null;
  }
  if (it.op === 'delete') {
    const { error } = await supabase.from(it.table).delete().eq('id', it.matchId);
    return error ?? null;
  }
  if (it.op === 'task') {
    const run = _tasks.get(it.name);
    return run ? await run(it.payload) : null;
  }
  return null;
}

function _onDone(it, cur, q) {
  const reste = q.filter(x => x.id !== it.id);
  // Valeur corrigée pendant l'envoi : la correction repart en mise à jour.
  if (it.op === 'insert' && JSON.stringify(cur.row) !== JSON.stringify(it.row)) {
    const { id, ...changes } = cur.row;
    reste.unshift({ id: _newId(), uid: it.uid, op: 'update', table: it.table, matchId: id, changes, tries: 0 });
  }
  _save(reste);
  if (it.op === 'insert') {
    window.dispatchEvent(new CustomEvent('forme-sync-inserted', { detail: { localId: it.id, id: it.row.id, table: it.table } }));
  }
}

export async function flushQueue() {
  if (_busy || !navigator.onLine || !currentUser) return;
  _busy = true;
  let echecs = 0;
  try {
    // Opérations mises en file par une version antérieure, sans identifiant
    // de ligne : on le fixe avant le premier envoi.
    if (_load().some(x => x.op === 'insert' && !x.row.id)) {
      _save(_load().map(x => (x.op === 'insert' && !x.row.id ? { ...x, row: { ...x.row, id: newRowId() } } : x)));
    }

    for (const { id } of _load().filter(_isMine)) {
      const it = _load().find(x => x.id === id);
      if (!it) continue; // annulée entre-temps
      let error = null;
      try { error = await _run(it); } catch (e) { error = { message: String(e) }; }
      const q = _load();
      const cur = q.find(x => x.id === id);
      if (!cur) continue;
      if (!error) { _onDone(it, cur, q); continue; }
      if (isPermanentError(error)) {
        console.warn('[sync] opération refusée par la base', cur, error);
        _write(KEY_FAILED, [..._read(KEY_FAILED), { ...cur, error: { code: error.code, message: error.message } }]);
        _save(q.filter(x => x.id !== id));
        echecs++;
        continue;
      }
      cur.tries = (cur.tries || 0) + 1;
      _save(q);
      break; // réseau indisponible : on garde l'ordre et on réessaiera
    }
  } finally {
    _busy = false;
    if (echecs) window.dispatchEvent(new CustomEvent('forme-sync-failed', { detail: { count: echecs } }));
  }
}

export function initSyncQueue() {
  if (_started) return;
  _started = true;
  window.addEventListener('online', () => flushQueue());
  setInterval(() => flushQueue(), 30000);
  flushQueue();
}
