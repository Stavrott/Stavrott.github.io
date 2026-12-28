"""Fabrique data/ciqual.json à partir de la table Ciqual (Anses, Licence Ouverte Etalab 2.0).

    python3 outils/ciqual.py ciqual_2025_complete.json

Entrée : la liste des aliments avec leur `composition` (export JSON de la table 2025).
Sortie : [[nom, kcal, protéines, glucides, lipides], …] pour 100 g.
Les aliments dont une de ces quatre valeurs est inconnue sont laissés de côté :
un zéro à la place fausserait les totaux.
"""
import json, re, sys
from pathlib import Path

CLES = ['Energie, Règlement UE N° 1169/2011 (kcal/100 g)', 'Protéines, N x facteur de Jones (g/100 g)',
        'Glucides (g/100 g)', 'Lipides (g/100 g)']


def nombre(v):
    v = v.strip()
    if v in ('', '-'):
        return None
    if v == 'traces' or v.startswith('<'):
        return 0
    n = round(float(v.replace(',', '.')), 1)
    return int(n) if n == int(n) else n


def nom(n):
    n = re.sub(r'\s+', ' ', n).strip()
    return re.sub(r'\bO[eE]uf', 'Œuf', re.sub(r'oeuf', 'œuf', n))


lignes = []
for a in json.loads(Path(sys.argv[1]).read_text('utf-8')):
    valeurs = [nombre(a['composition'][c]['valeur']) for c in CLES]
    if None not in valeurs:
        lignes.append([nom(a['alim_nom_fr']), *valeurs])
lignes.sort()
sortie = Path(__file__).parent.parent / 'data' / 'ciqual.json'
sortie.write_text('[\n' + ',\n'.join(json.dumps(l, ensure_ascii=False, separators=(',', ':')) for l in lignes) + '\n]\n', 'utf-8')
print(len(lignes), 'aliments,', sortie.stat().st_size // 1024, 'Ko')
