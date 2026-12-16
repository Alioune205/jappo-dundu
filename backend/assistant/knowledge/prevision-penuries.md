---
title: Prévision des pénuries de sang
source: Module de prévision de Jappo Dundu (ml/services/risk.py, ml/services/forecasting.py)
audience: blood, admin
domain: blood
---

## Ce que prévoit le modèle
Le modèle prévoit, pour chaque centre de transfusion et chaque groupe sanguin, le stock des jours à venir à partir de l'historique des stocks et de la consommation. Il fournit une valeur centrale et un intervalle (80 % des cas attendus dans la fourchette).

## Niveaux de risque
Le risque se mesure en jours de stock : le stock prévu divisé par la consommation quotidienne.
- Critique, pénurie imminente : moins de 2 jours de stock.
- Attention, stock bas : moins de 5 jours de stock.
- Normal : 5 jours ou plus.
Ces seuils sont réglables par l'administrateur (ML_SHORTAGE_CRITICAL_DAYS, ML_SHORTAGE_WARNING_DAYS).

## Que faire face à un risque critique
Vérifier d'abord que le stock du centre est à jour. Puis, selon la situation : demander un réapprovisionnement à un centre voisin, organiser une collecte ciblée sur le groupe concerné, ou lancer une campagne d'appel aux donneurs du groupe dans la région.

## Limites de la prévision
La prévision suppose que la consommation suit les tendances passées. Un événement exceptionnel (accident grave, épidémie) peut la rendre caduque. Le modèle a besoin d'au moins 14 jours d'historique pour un centre et un groupe ; sans cela, aucune prévision n'est faite. Une prévision aide à anticiper, elle ne remplace pas l'inventaire réel.
