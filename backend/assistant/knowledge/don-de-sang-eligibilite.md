---
title: Qui peut donner son sang
source: Règles du CNTS (cnts.gouv.sn, consulté le 6 octobre 2026), appliquées par Jappo Dundu (sang/eligibility.py)
audience: tous
domain: blood
---

## Conditions pour donner son sang
Pour donner son sang total, il faut :
- avoir entre 18 et 60 ans révolus (âge minimal 18 ans, âge maximal 60 ans) ;
- peser au moins 50 kg (poids minimal) ;
- s'être déclaré disponible dans l'application et avoir un compte actif.
L'entretien médical et le contrôle du taux d'hémoglobine se font au centre le jour du don. Ils restent hors de la plateforme : c'est le médecin du centre qui décide.

## Délai entre deux dons
Le délai minimal depuis le dernier don est de 3 mois (90 jours) pour un homme et de 4 mois (120 jours) pour une femme. Jappo Dundu calcule la prochaine date possible pour chaque donneur et n'alerte jamais un donneur qui n'est pas encore éligible.

## Nombre de dons par an
Un homme peut donner au plus 4 fois par an, une femme au plus 3 fois par an. Le plafond porte sur une année glissante : les dons enregistrés sur les 365 derniers jours. Un centre ne peut pas enregistrer un don trop proche d'un autre, même saisi après coup.

## Rappel « vous pouvez de nouveau donner »
Quand le délai de repos est écoulé, le donneur reçoit une notification sur son téléphone : « Vous pouvez de nouveau donner ». La commande planifiée remind_eligible_donors envoie ces rappels.

## Avant et après le don
Avant le don : bien manger et bien boire, ne pas venir à jeun. Après le don : se reposer quelques minutes, boire, éviter les efforts physiques intenses le jour même. En cas de malaise, prévenir le personnel du centre. Ces conseils sont généraux ; le personnel du centre donne les consignes adaptées.
