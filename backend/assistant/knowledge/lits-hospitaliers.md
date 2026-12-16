---
title: Lits hospitaliers, tension et réservations
source: Fonctionnement du module Lits de Jappo Dundu (lits/models.py, lits/services.py)
audience: beds, fleet, admin
domain: beds
---

## Déclarer ses lits
Chaque établissement déclare, service par service, ses lits installés et ses lits occupés, ainsi que les sorties prévues dans les prochaines heures. Les lits disponibles sont les lits ni occupés ni réservés.

## Fraîcheur des chiffres
Un chiffre de lits n'a de valeur que s'il est récent :
- confirmé depuis moins de 4 heures : à jour ;
- entre 4 et 12 heures : à reconfirmer ;
- plus de 12 heures : périmé, un lit « libre » n'est plus une information sûre.
Les services dont les chiffres vieillissent reçoivent un rappel.

## Services vitaux
Les urgences, la réanimation et la néonatologie sont des services vitaux : leur saturation déclenche une alerte en temps réel pour la régulation.

## Niveaux de tension d'un établissement
- Niveau 1, normal : activité habituelle.
- Niveau 2, tension modérée (un service vital à 90 %, ou 80 % d'occupation) : anticiper les sorties du jour, confirmer les chiffres toutes les 2 heures.
- Niveau 3, tension forte (un service vital plein, ou 90 % d'occupation) : accélérer les sorties, prévenir la régulation, reporter les admissions programmées.
- Niveau 4, saturation (un service vital plein et 95 % d'occupation ou plus) : plan blanc à envisager, la régulation oriente les patients vers d'autres hôpitaux.

## Réserver un lit
La régulation ou un établissement peut réserver un lit pour un patient attendu. La réservation tient 45 minutes par défaut, 4 heures au plus ; au-delà, le lit est libéré automatiquement. À l'arrivée du patient, la réservation est confirmée et le lit compté occupé.

## Transfert entre établissements
Un établissement peut demander le transfert d'un patient vers un autre hôpital : un lit est réservé à destination et une mission de transfert est créée pour la régulation.
