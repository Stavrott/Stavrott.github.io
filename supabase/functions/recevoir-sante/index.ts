// Reçoit les pas, le sommeil et le poids envoyés par l'appli Android HC Webhook,
// qui les lit dans Health Connect, où Samsung Health les dépose.
// Format : github.com/mcnaveen/health-connect-webhook, docs/webhook.md
//
// L'appli n'a pas de session Supabase : la fonction se déploie sans contrôle de
// jeton (verify_jwt = false) et reconnaît la personne à sa clé, dans l'en-tête
// x-forme-cle, comparée à l'empreinte gardée dans sante_cles.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const MAX_OCTETS = 2_000_000;
const rep = (corps: unknown, status = 200) =>
  new Response(JSON.stringify(corps), { status, headers: { 'Content-Type': 'application/json' } });

const _liste = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x : []).filter((o) => o && typeof o === 'object');
const _instant = (x: unknown) => {
  const t = typeof x === 'string' ? Date.parse(x) : NaN;
  return t > Date.UTC(2015, 0) && t < Date.now() + 2 * 864e5 ? new Date(t).toISOString() : null;
};
// « 2026-12-29T07:10:00+01:00 » porte déjà le jour local ; en UTC, on prend celui de Paris.
const _jour = (x: string) => /[+-]\d\d:\d\d$/.test(x) ? x.slice(0, 10)
  : new Date(x).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });

export function lire(corps: Record<string, unknown>) {
  const mesures = new Map<string, { type: string; quand: string; valeur: number }>();
  const garder = (type: string, quand: string | null, v: unknown, max: number) => {
    const valeur = Math.round(Number(v));
    if (quand && valeur >= 0 && valeur <= max) mesures.set(`${type}|${quand}`, { type, quand, valeur });
  };
  for (const s of _liste(corps.steps)) garder('pas', _instant(s.start_time), s.count, 200_000);
  for (const s of _liste(corps.sleep)) garder('sommeil', _instant(s.session_end_time), s.duration_seconds, 86_400);

  const poids = new Map<string, number>();
  for (const p of _liste(corps.weight)) {
    const kg = Number(p.kilograms);
    if (_instant(p.time) && kg >= 20 && kg <= 400) poids.set(_jour(p.time as string), Math.round(kg * 10) / 10);
  }
  return { mesures: [...mesures.values()], poids: [...poids].map(([date, poids_kg]) => ({ date, poids_kg })) };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return rep({ message: 'Méthode refusée' }, 405);
  try {
    const cle = req.headers.get('x-forme-cle') ?? '';
    if (cle.length < 32 || cle.length > 128) return rep({ message: 'Clé absente' }, 401);
    const hache = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cle));
    const empreinte = [...new Uint8Array(hache)].map((o) => o.toString(16).padStart(2, '0')).join('');

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: lien, error } = await admin.from('sante_cles').select('user_id').eq('empreinte', empreinte).maybeSingle();
    if (error) throw error;
    if (!lien) return rep({ message: 'Clé inconnue' }, 401);

    const texte = await req.text();
    if (texte.length > MAX_OCTETS) return rep({ message: 'Envoi trop gros' }, 413);
    let corps;
    try { corps = JSON.parse(texte); } catch { return rep({ message: 'JSON invalide' }, 400); }
    const { mesures, poids } = lire(corps ?? {});

    for (let i = 0; i < mesures.length; i += 1000) {
      const { error } = await admin.from('sante_mesures')
        .upsert(mesures.slice(i, i + 1000).map((m) => ({ ...m, user_id: lien.user_id })), { onConflict: 'user_id,type,quand' });
      if (error) throw error;
    }
    if (poids.length) {
      // Une pesée déjà notée ce jour-là, souvent à la main, n'est pas remplacée.
      const { error } = await admin.from('historique_poids')
        .upsert(poids.map((p) => ({ ...p, user_id: lien.user_id })), { onConflict: 'user_id,date', ignoreDuplicates: true });
      if (error) throw error;
    }
    await admin.from('sante_cles').update({ recu_le: new Date().toISOString() }).eq('user_id', lien.user_id);
    return rep({ ok: true, mesures: mesures.length, poids: poids.length });
  } catch (e) {
    console.error('[recevoir-sante]', e);
    return rep({ message: 'Erreur, réessayer plus tard' }, 500); // l'appli garde l'envoi et recommence
  }
});
