---
title: Demande de sang et alerte des donneurs
source: Fonctionnement du module Sang de Jappo Dundu (sang/alerts.py, sang/stocks.py)
audience: blood, admin
domain: blood
---

## Créer une demande de sang
Dans la page Banque de sang, bouton « Nouvelle demande » : choisir le groupe sanguin, le produit (globules rouges, plasma, plaquettes, sang total), le nombre de poches, le niveau d'urgence et, si besoin, l'heure limite. La demande est visible tout de suite par les donneurs compatibles à portée, sur l'application mobile.

## Niveaux d'urgence
- Critique : pronostic vital engagé, alerte immédiate à toute heure.
- Urgente : besoin rapide, alerte à toute heure.
- Normale : besoin programmé ; pendant les heures calmes (22 h – 7 h) l'alerte attend le matin.

## Alertes par vagues
Prévenir tous les donneurs d'un coup épuise le réseau. Une demande alerte d'abord les donneurs les plus proches, puis la vague suivante si les engagements ne couvrent pas les poches restantes :
- taille d'une vague : 30 donneurs (critique), 20 (urgente), 10 (normale) ;
- délai avant la vague suivante : 5 minutes (critique), 10 minutes (urgente), 30 minutes (normale) ;
- au plus 5 vagues par demande, avec élargissement du rayon de recherche quand il n'y a plus personne à portée ;
- un donneur n'est jamais alerté deux fois pour la même demande, et au plus 3 fois par semaine, sauf urgence critique.
Le canal est la notification push si le donneur a un téléphone enregistré, le SMS sinon (solution sans Internet).

## Suivre les réponses des donneurs
Chaque donneur alerté peut accepter ou refuser. Celui qui accepte peut signaler « Je suis en route » ; l'établissement voit son heure d'arrivée estimée puis son arrivée. À l'arrivée, l'établissement confirme le don (la poche est comptée) ou marque l'absence. La demande se clôt quand toutes les poches sont collectées.

## Chercher des poches dans les stocks voisins
Avant de solliciter les donneurs, on peut chercher des poches compatibles dans les centres de transfusion proches (CNTS et centres régionaux) et passer une commande. Le centre accepte, expédie, puis la commande est livrée ; le stock du centre est décrémenté à l'expédition.

## Stocks et poches qui périment
Chaque centre tient à jour ses poches par groupe et par produit. Les poches qui périment sous 72 heures sont signalées pour être utilisées ou transférées en priorité. Un stock non mis à jour depuis longtemps doit être reconfirmé avant de servir à une décision.
