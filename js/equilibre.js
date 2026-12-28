// ── Équilibre du corps ─────────────────────────────────────────────────
// Compte le travail par muscle (une série de travail vaut 1 pour le muscle
// principal, 0,5 pour les autres), puis compare des côtés opposés.
import { groupsFromMuscleNames } from './body-map.js';

const _HORS_SUJET = new Set(['Cardio', 'Sports', 'Échauffement']);

// `lignes` : [{ nom, series }] · `biblio` : bibliothèque d'exercices.
// Renvoie [[muscle, séries], …], du plus au moins travaillé.
export function comptesParMuscle(lignes, biblio) {
  const parNom = new Map(biblio.map(e => [e.nom, e]));
  const comptes = new Map();
  for (const { nom, series } of lignes) {
    const exo = parNom.get(nom);
    if (!exo || _HORS_SUJET.has(exo.groupe)) continue;
    (exo.muscles ?? []).forEach((m, i) => comptes.set(m, (comptes.get(m) ?? 0) + series * (i === 0 ? 1 : 0.5)));
  }
  return [...comptes].sort((a, b) => b[1] - a[1]);
}

const _groupe = m => groupsFromMuscleNames([m])[0];
const _dans = (...groupes) => m => groupes.includes(_groupe(m));

// `min` et `max` bornent la part du premier côté jugée équilibrée. Le haut
// du corps compte plus de muscles : sa part normale est plus grande.
const _PAIRES = [
  {
    a: 'Haut du corps', b: 'Jambes', min: 45, max: 75,
    estA: _dans('Poitrine', 'Dos', 'Épaules', 'Biceps', 'Triceps'), estB: _dans('Jambes'),
    tropA: ['Le haut prend de l’avance.', 'Ajoute une séance de jambes.'],
    tropB: ['Tes jambes prennent de l’avance.', 'Ajoute du travail pour le haut du corps.'],
  },
  {
    a: 'Pousser', b: 'Tirer', min: 38, max: 62,
    estA: m => m !== 'Deltoïdes postérieurs' && _dans('Poitrine', 'Épaules', 'Triceps')(m),
    estB: m => m === 'Deltoïdes postérieurs' || (m !== 'Érecteurs spinaux' && _dans('Dos', 'Biceps')(m)),
    tropA: ['Tu pousses plus que tu ne tires.', 'Ajoute des tirages ou du rowing.'],
    tropB: ['Tu tires plus que tu ne pousses.', 'Ajoute des développés ou des dips.'],
  },
  {
    a: 'Avant des cuisses', b: 'Arrière', min: 35, max: 65,
    estA: m => m === 'Quadriceps', estB: m => m === 'Ischio-jambiers' || m === 'Fessiers',
    tropA: ['L’avant des cuisses domine.', 'Ajoute des ischios ou des fessiers.'],
    tropB: ['L’arrière des cuisses domine.', 'Ajoute du squat ou de la presse.'],
  },
];

// Une entrée par paire réellement travaillée ; `ecart` vaut 0 dans la zone
// d'équilibre, sinon le nombre de points qui en séparent.
export function equilibres(comptes) {
  return _PAIRES.map(p => {
    let a = 0, b = 0;
    for (const [m, c] of comptes) { if (p.estA(m)) a += c; else if (p.estB(m)) b += c; }
    if (!a && !b) return null;
    const part = Math.round((a * 100) / (a + b));
    return {
      a: p.a, b: p.b, part, min: p.min, max: p.max,
      ecart: Math.max(0, part - p.max, p.min - part),
      message: part > p.max ? p.tropA : part < p.min ? p.tropB : null,
    };
  }).filter(Boolean);
}
