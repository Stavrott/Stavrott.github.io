// Lit une photo pour « Manger » (voir js/scan.js) :
// - etiquette : recopie le tableau nutritionnel, sans jamais compléter un trou ;
// - assiette : nomme les aliments et estime leur poids. Les calories viennent
//   ensuite de la table Ciqual, dans l'appli, pas du modèle.
// La photo n'est pas enregistrée. Secret requis : ANTHROPIC_API_KEY.
import Anthropic from 'npm:@anthropic-ai/sdk@1.25.0';
import { betaZodOutputFormat } from 'npm:@anthropic-ai/sdk@1.25.0/helpers/beta/zod';
import { z } from 'npm:zod@4.6.7';
import { createClient } from 'jsr:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
// L'inscription est ouverte et chaque photo est payante : plafonds par personne et en tout.
const MAX_PAR_JOUR = 30;
const MAX_TOTAL_PAR_JOUR = 100;
const MAX_IMAGE = 3_000_000; // caractères base64 ; l'appli envoie environ 500 000

const rep = (corps: unknown, status = 200) =>
  new Response(JSON.stringify(corps), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const valeur = z.number().nullable();
const LECTURES = {
  etiquette: {
    schema: z.object({ nom: z.string().nullable(), cal: valeur, p: valeur, g: valeur, l: valeur }),
    consigne: `Recopie le tableau nutritionnel de cette étiquette, colonne « pour 100 g » ou « pour 100 ml ».
cal = énergie en kcal (jamais les kJ), p = protéines, g = glucides, l = matières grasses, en grammes.
Mets null pour toute valeur absente, coupée ou illisible, et pour toutes si seule une valeur par portion est donnée sans le poids de la portion : ne devine et ne calcule rien d'autre qu'une conversion depuis cette portion.
nom = nom du produit s'il est visible, sinon null.`,
  },
  assiette: {
    schema: z.object({ aliments: z.array(z.object({ nom: z.string(), grammes: z.number() })) }),
    consigne: `Liste les aliments visibles et estime le poids de chacun en grammes, tel qu'il est servi.
nom = un nom simple en français comme dans une table de composition, avec sa cuisson : « riz blanc cuit », « poulet filet grillé », « haricot vert cuit ». Pas de marque, pas d'adjectif décoratif.
Sers-toi des couverts et du diamètre de l'assiette pour l'échelle. Compte à part une sauce ou une matière grasse visible. Liste vide si la photo ne montre pas de nourriture.`,
  },
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return rep({ message: 'Méthode refusée' }, 405);

  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: { user } } = await admin.auth.getUser(jwt);
    if (!user) return rep({ message: 'Reconnecte-toi pour lire une photo.' }, 401);

    const corps = await req.json().catch(() => null);
    const lecture = corps && Object.hasOwn(LECTURES, corps.quoi) ? LECTURES[corps.quoi as keyof typeof LECTURES] : null;
    const image = corps?.image;
    if (!lecture || typeof image !== 'string' || !image || image.length > MAX_IMAGE || !/^[A-Za-z0-9+/]+=*$/.test(image)) {
      return rep({ message: 'Photo illisible.' }, 400);
    }

    // Compté avant l'appel : une rafale de photos ne passe pas sous le plafond.
    const { error: erreurCompte } = await admin.from('photos_lues').insert({ user_id: user.id });
    if (erreurCompte) throw erreurCompte;
    const hier = new Date(Date.now() - 864e5).toISOString();
    const compter = () => admin.from('photos_lues').select('id', { count: 'exact', head: true }).gte('created_at', hier);
    const [moi, tous] = await Promise.all([compter().eq('user_id', user.id), compter()]);
    if (moi.error || tous.error) throw moi.error ?? tous.error;
    if ((moi.count ?? 0) > MAX_PAR_JOUR || (tous.count ?? 0) > MAX_TOTAL_PAR_JOUR) {
      return rep({ message: 'Trop de photos aujourd’hui. Réessaie demain, ou recopie à la main.' }, 429);
    }

    const client = new Anthropic({ timeout: 60_000, maxRetries: 1 });
    const r = await client.beta.messages.parse({
      model: 'claude-opus-5-6',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: betaZodOutputFormat(lecture.schema) },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } },
          { type: 'text', text: lecture.consigne },
        ],
      }],
    });
    if (r.stop_reason !== 'end_turn' || !r.parsed_output) {
      console.error('[lire-photo] réponse inutilisable :', r.stop_reason);
      return rep({ message: 'La photo n’a pas pu être lue. Réessaie de plus près, bien à plat.' }, 422);
    }
    return rep(r.parsed_output);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) console.error('[lire-photo] clé ANTHROPIC_API_KEY refusée');
    else if (e instanceof Anthropic.RateLimitError) console.error('[lire-photo] limite de débit atteinte');
    else if (e instanceof Anthropic.APIError) console.error('[lire-photo] API', e.status, e.message);
    else console.error('[lire-photo]', e);
    return rep({ message: 'La lecture des photos est indisponible. Recopie à la main.' }, 502);
  }
});
