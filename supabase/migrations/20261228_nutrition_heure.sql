-- Heure de chaque prise (repas, collation, boisson…), pour ranger la
-- journée dans l'ordre même quand la saisie est faite après coup.
-- Sans cette colonne, l'application se rabat sur l'heure de saisie.
alter table nutrition add column if not exists heure time;
