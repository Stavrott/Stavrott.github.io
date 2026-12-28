// Dépense réelle, déduite de ce qui a été mangé et de l'évolution du poids :
//   dépense = calories mangées par jour − kg pris par jour × 7 700
// Une formule (taille, âge, séances) se trompe facilement de 300 kcal ; le
// poids, lui, finit toujours par dire la vérité. Mais il varie aussi d'un
// jour à l'autre (eau, sel) : avec peu de pesées, on reste près de la formule.

export const FENETRE_JOURS = 28;
const KCAL_PAR_KG = 7700;
const MIN_PESEES = 4, MIN_ETENDUE = 14, MIN_JOURS = 10;
const BRUIT_KG = 0.5;        // variation normale d'une pesée à l'autre
const ERREUR_FORMULE = 300;  // kcal

const _jour = date => Math.round(Date.parse(`${String(date).slice(0, 10)}T00:00:00Z`) / 86400000);

// Droite passant au mieux par les pesées : pente en kg par jour, et son erreur.
function _pente(points) {
  const n = points.length;
  const mx = points.reduce((s, p) => s + p.x, 0) / n, my = points.reduce((s, p) => s + p.y, 0) / n;
  const sxx = points.reduce((s, p) => s + (p.x - mx) ** 2, 0);
  const pente = points.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0) / sxx;
  const reste = points.reduce((s, p) => s + (p.y - my - pente * (p.x - mx)) ** 2, 0);
  return { pente, erreur: Math.max(BRUIT_KG, Math.sqrt(reste / (n - 2))) / Math.sqrt(sxx) };
}

// pesees : [{date, poids_kg}], prises : [{date, calories}], aujourdhui : 'AAAA-MM-JJ',
// bmr et formule : métabolisme de base et dépense calculés depuis le profil.
// Rend { etat: 'manque', pesees, etendue, jours }  (ce qu'il reste à noter)
//   ou { etat: 'incoherent' }                      (repas oubliés, sans doute)
//   ou { etat: 'ok', depense, mange, parSemaine, jours }
export function depenseReelle({ pesees, prises, aujourdhui, bmr, formule }) {
  const fin = _jour(aujourdhui), debut = fin - FENETRE_JOURS;
  const points = pesees.map(p => ({ x: _jour(p.date), y: Number(p.poids_kg) }))
    .filter(p => p.y > 0 && p.x >= debut && p.x <= fin).sort((a, b) => a.x - b.x);
  const premier = points[0]?.x ?? debut, dernier = points.at(-1)?.x ?? debut;

  // Seuls comptent les jours entre deux pesées, et assez remplis pour être
  // complets : un jour où seul le café est noté ferait croire à un jeûne.
  const parJour = new Map();
  for (const p of prises) parJour.set(_jour(p.date), (parJour.get(_jour(p.date)) ?? 0) + (Number(p.calories) || 0));
  const complets = [...parJour].filter(([x, cal]) => x >= debut && x < fin && cal >= bmr * 0.6);
  const utiles = complets.filter(([x]) => x >= premier && x < dernier);
  const etendue = dernier - premier;

  const joursVoulus = Math.max(MIN_JOURS, Math.ceil(etendue / 2));
  if (points.length < MIN_PESEES || etendue < MIN_ETENDUE || utiles.length < joursVoulus) {
    // Avant la deuxième pesée, tous les jours complets notés comptent dans l'avancement.
    const notes = etendue ? utiles.length : complets.length;
    return { etat: 'manque', pesees: Math.max(0, MIN_PESEES - points.length), etendue: Math.max(0, MIN_ETENDUE - etendue), jours: Math.max(0, joursVoulus - notes) };
  }

  const mange = utiles.reduce((s, [, cal]) => s + cal, 0) / utiles.length;
  const { pente, erreur } = _pente(points);
  const mesuree = mange - pente * KCAL_PAR_KG;
  // Personne ne vit durablement sous son métabolisme de base : il manque des repas.
  // En tirer un objectif pousserait à manger trop peu.
  if (mesuree < bmr * 1.05 || mesuree > bmr * 2.8) return { etat: 'incoherent' };

  const confiance = ERREUR_FORMULE ** 2 / (ERREUR_FORMULE ** 2 + (erreur * KCAL_PAR_KG) ** 2);
  return {
    etat: 'ok',
    depense: Math.round((confiance * mesuree + (1 - confiance) * formule) / 10) * 10,
    mange: Math.round(mange / 10) * 10,
    parSemaine: Math.round(pente * 70) / 10,
    jours: utiles.length,
  };
}
