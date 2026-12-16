---
title: Applications mobiles des donneurs et des ambulanciers
source: Application mobile Jappo Dundu (mobile/), notifications push (push/services.py)
audience: tous
domain: general
---

## Lien entre la plateforme web et l'application mobile
La plateforme web et l'application mobile partagent les mêmes données. Une demande de sang créée sur le web arrive immédiatement chez les donneurs compatibles ; une mission affectée sur le web arrive immédiatement chez l'ambulancier. Deux canaux : le flux en direct quand l'application est ouverte, et la notification push quand elle est fermée ou le téléphone verrouillé.

## Recevoir les notifications sur le téléphone
Les notifications push demandent que l'utilisateur ait autorisé les notifications au premier lancement. Sans autorisation, l'application affiche un rappel « Alertes de mission » ou « Alertes de don » pour les activer. Un donneur sans téléphone enregistré est prévenu par SMS.

## Espace ambulancier
L'ambulancier se connecte avec son compte. Hors mission, l'écran affiche « En attente de mission » et l'interrupteur En service / Hors service. Une ambulance hors service ne reçoit aucune mission. Pendant une mission, l'écran montre le lieu, l'itinéraire, le bouton d'appel et un seul grand bouton pour passer à l'étape suivante. La position de l'ambulance est partagée avec la régulation tant que l'application est ouverte.

## Espace donneur
Le donneur voit les demandes compatibles autour de lui, peut répondre « Je viens » ou « Pas disponible », signaler qu'il est en route, consulter son historique de dons, sa carte de donneur et la date de son prochain don possible. Il peut aussi déclencher une alerte SOS vers le SAMU.

## Si une notification n'arrive pas
Vérifier : que l'utilisateur est connecté avec le bon compte, que les notifications sont autorisées dans les réglages du téléphone, que le téléphone a une connexion, et, pour un ambulancier, que son véhicule est bien « En service » et qu'il en est le conducteur déclaré.
