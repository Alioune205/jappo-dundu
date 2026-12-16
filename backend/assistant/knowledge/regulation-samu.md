---
title: Régulation SAMU et missions d'ambulance
source: Fonctionnement du module Ambulances de Jappo Dundu (ambulances/services.py, realtime/escalation.py)
audience: fleet, admin
domain: fleet
---

## Créer une mission
Dans la page Flotte SAMU, bouton « Nouvelle mission » : niveau de priorité, description courte, adresse et position du lieu d'intervention, région, téléphone de l'appelant et, si elle est connue, la destination. La mission apparaît « En attente d'une ambulance ».

## Priorités
- Critique : pronostic vital engagé.
- Urgente : prise en charge rapide nécessaire.
- Normale : sans détresse vitale.
Une mission critique, ou une alerte SOS d'un citoyen, sans ambulance déclenche une alerte critique pour la régulation.

## Affecter une ambulance
« Affecter la plus proche » choisit, parmi les ambulances disponibles dans un rayon de 50 km par défaut, celle qui arrive le plus vite (temps de trajet, pas seulement la distance). Seules les ambulances dont l'ambulancier a un compte sont retenues : il reçoit la mission sur son téléphone. On peut aussi choisir un véhicule précis ; s'il n'a pas d'ambulancier inscrit, il faut le prévenir par radio ou téléphone.

## Ce que reçoit l'ambulancier
Dès l'affectation, l'ambulancier reçoit une notification (même téléphone verrouillé) puis, dans l'application, l'adresse, l'itinéraire et le numéro à appeler. Pour la confidentialité, la notification elle-même ne contient ni l'adresse ni l'état du patient.

## Étapes d'une mission
Une mission passe par : En attente d'une ambulance → Ambulance en route → Ambulance sur place → Transport du patient → Terminée. Elle peut être annulée tant qu'elle n'est pas en transport. Sur place, l'équipage peut terminer sans transport. L'ambulancier fait avancer les étapes depuis l'application ; l'annulation relève de la régulation.

## Pré-alerte de l'hôpital de destination
Quand une destination est choisie, l'hôpital reçoit une pré-alerte et doit accepter ou refuser le patient. En cas de refus, l'équipage est prévenu et la régulation indique une autre destination.

## Alertes critiques et relances
Une alerte critique non prise en compte est relancée : au bout de 2 minutes sans accusé de réception, un SMS part vers la ligne de garde de l'établissement ; au bout de 4 minutes, vers les administrateurs généraux. Les SMS ne contiennent ni nom de patient ni précision clinique.

## Temps de réponse
Le temps de réponse d'une mission est le délai entre le signalement et l'arrivée de l'ambulance sur place. Il est suivi dans les statistiques de la flotte.

## Vérification de début de service
Avant une garde, l'ambulancier fait une vérification du véhicule (oxygène, matériel, carburant, équipage). Elle est valable 12 heures.
