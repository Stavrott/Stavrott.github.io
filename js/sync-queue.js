// ── File d'attente hors-ligne ──────────────────────────────────────────
// En salle, le réseau coupe souvent (sous-sol, Wi-Fi captif). Une série
// validée ne doit jamais être perdue pour autant : chaque écriture d'une
// séance entre d'abord dans cette file (localStorage), qui est envoyée
// aussitôt, puis rejouée si besoin — à l'ouverture de l'app, toutes les
// 30 s et à chaque retour en ligne. L'ordre des opérations est respecté.
// Un seul chemin d'écriture : une valeur ancienne en attente ne peut pas
// écraser une valeur plus récente envoyée en direct.
//
// Une opération que la base refuse (contrainte, colonne absente…) ne bloque
// pas les suivantes et n'est jamais jetée : elle passe dans une liste
// d'échecs, que l'utilisateur peut relancer (js/sync-failures.js).

import { supabase } from './supabase.js';
import { currentUser } from './auth.js';

const KEY = 'forme_sync_queue';
const KEY_FAILED = 'forme_sync_failed';
let _envoi = null; // envoi en cours, partagé par tous les appelants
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

// Une opération n'est « en attente » pour l'utilisateur qu'une fois passé
// le temps d'un envoi normal, sinon l'indicateur clignoterait à chaque série.
const _DELAI_NORMAL_MS = 3000;

function _push(op) {
  const it = { id: _newId(), uid: currentUser?.id ?? null, at: Date.now(), tries: 0, ...op };
  _save([..._load(), it]);
  setTimeout(_notifyChange, _DELAI_NORMAL_MS + 100);
  return it.id;
}

export function pendingCount() {
  return _load().filter(it => _isMine(it)
    && (!navigator.onLine || !it.at || Date.now() - it.at > _DELAI_NORMAL_MS)).length;
}

const _rowIdOf = it => (it.op === 'insert' ? it.row?.id : it.matchId);

// Une ligne a-t-elle encore des écritures à envoyer ?
export function hasPending(table, rowId) {
  return [..._load(), ..._read(KEY_FAILED)].some(x => x.table === table && _rowIdOf(x) === rowId);
}

export function enqueueInsert(table, row) {
  return _push({ op: 'insert', table, row: { ...row, id: row.id ?? newRowId() } });
}

// Une ligne n'a jamais deux corrections en file : la nouvelle complète
// l'insertion ou la modification qui attend déjà.
export function enqueueUpdate(table, matchId, changes) {
  for (const key of [KEY, KEY_FAILED]) {
    const list = _read(key);
    const it = list.find(x => x.table === table && x.op !== 'delete' && _rowIdOf(x) === matchId);
    if (!it) continue;
    Object.assign(it.op === 'insert' ? it.row : it.changes, changes);
    _write(key, list);
    _notifyChange();
    return;
  }
  _push({ op: 'update', table, matchId, changes });
}

// La suppression remplace tout ce qui attendait pour cette ligne. Elle part
// même si l'insertion n'a pas été confirmée : la réponse a pu se perdre.
export function enqueueDelete(table, matchId) {
  const garde = x => !(x.table === table && _rowIdOf(x) === matchId);
  _write(KEY_FAILED, _read(KEY_FAILED).filter(garde));
  _write(KEY, _load().filter(garde));
  _push({ op: 'delete', table, matchId });
}

// Séance ouverte avec une version antérieure : identifiant de ligne d'une
// série connue seulement par son numéro dans la file.
export function rowIdOfQueued(id) {
  _fixerIdentifiants();
  return [..._load(), ..._read(KEY_FAILED)].find(x => x.id === id)?.row?.id ?? null;
}

function _fixerIdentifiants() {
  if (!_load().some(x => x.op === 'insert' && !x.row.id)) return;
  _write(KEY, _load().map(x => (x.op === 'insert' && !x.row.id ? { ...x, row: { ...x.row, id: newRowId() } } : x)));
}

// ── Tâches ────────────────────────────────────────────────────────────
// Pour une écriture qui dépend de l'état de la base au moment où elle part
// (lire, modifier, réécrire). `run(payload)` renvoie l'erreur, ou null.

const _tasks = new Map();
export function registerTask(name, run) { _tasks.set(name, run); }
export function enqueueTask(name, payload) { return _push({ op: 'task', name, payload }); }

// ── Échecs ────────────────────────────────────────────────────────────

export function failedItems() { return _read(KEY_FAILED).filter(_isMine); }

// Renvoie true si toutes les opérations relancées sont bien parties.
export async function retryFailed() {
  const mine = failedItems().map(({ error, ...it }) => ({ ...it, tries: 0 }));
  _write(KEY_FAILED, _read(KEY_FAILED).filter(x => !_isMine(x)));
  // En tête de file : ces opérations sont antérieures à celles en attente.
  _save([...mine, ..._load()]);
  await flushQueue();
  const ids = new Set(mine.map(x => x.id));
  return ![..._load(), ..._read(KEY_FAILED)].some(x => ids.has(x.id));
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

// Sans session valide (jeton expiré que le réseau n'a pas permis de
// renouveler), les requêtes partent en anonyme : une modification ne touche
// alors aucune ligne, sans erreur. On attend plutôt.
export async function sessionValide() {
  try {
    const { data } = await supabase.auth.getSession();
    return !!currentUser && data?.session?.user?.id === currentUser.id;
  } catch {
    return false;
  }
}

const _contenu = it => JSON.stringify(it.op === 'insert' ? it.row : it.changes ?? null);

async function _flush() {
  let echecs = 0;
  const vus = new Set();
  _fixerIdentifiants();
  while (navigator.onLine && await sessionValide()) {
    // Relue à chaque tour : ce qui arrive pendant l'envoi part dans la foulée.
    const it = _load().find(x => _isMine(x) && !vus.has(x.id));
    if (!it) break;
    let error = null;
    try { error = await _run(it); } catch (e) { error = { message: String(e) }; }
    const q = _load();
    const cur = q.find(x => x.id === it.id);
    if (!cur) continue; // annulée entre-temps
    if (!error) {
      // Corrigée pendant l'envoi : elle reste en file et repart aussitôt,
      // la même ligne est réécrite.
      if (_contenu(cur) === _contenu(it)) _save(q.filter(x => x.id !== it.id));
      continue;
    }
    vus.add(it.id);
    if (isPermanentError(error)) {
      console.warn('[sync] opération refusée par la base', cur, error);
      _write(KEY_FAILED, [..._read(KEY_FAILED), { ...cur, error: { code: error.code, message: error.message } }]);
      _save(q.filter(x => x.id !== it.id));
      echecs++;
      continue;
    }
    cur.tries = (cur.tries || 0) + 1;
    _save(q);
    break; // réseau indisponible : on garde l'ordre et on réessaiera
  }
  if (echecs) window.dispatchEvent(new CustomEvent('forme-sync-failed', { detail: { count: echecs } }));
}

// Résolue quand la file a été envoyée, ou que l'envoi s'est interrompu.
export function flushQueue() {
  if (!currentUser) return Promise.resolve();
  _envoi ??= _flush().finally(() => { _envoi = null; });
  return _envoi;
}

export function initSyncQueue() {
  if (_started) return;
  _started = true;
  window.addEventListener('online', () => flushQueue());
  setInterval(() => flushQueue(), 30000);
  flushQueue();
}
