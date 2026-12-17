# Prédiction des pénuries de sang — guide

Responsable : El Hadji Massogui Diop

## Ce que fait le modèle

Pour chaque centre de transfusion et chaque groupe sanguin, il prévoit le stock
des 1 à 30 prochains jours. Chaque prévision comprend :
- un intervalle P10–P90 (la valeur réelle a 80 % de chances d'y tomber) ;
- le nombre de **jours de stock** : stock prévu / consommation moyenne des 30 derniers jours ;
- un niveau de risque, calculé en jours de stock pour s'adapter à la taille de
  chaque banque : `CRITICAL` sous 2 jours, `WARNING` sous 5 jours (seuils
  réglables par `ML_SHORTAGE_CRITICAL_DAYS` et `ML_SHORTAGE_WARNING_DAYS`, à
  valider avec le CNTS) ;
- une confiance : la probabilité estimée que ce niveau de risque soit le bon.

## Méthode

- **Prévision directe multi-horizon.** À une date t, avec uniquement
  l'information connue à t, le modèle prédit la variation du stock entre t et t + h.
  Un test garantit que modifier des données futures ne change aucune donnée d'entrée.
- **Variables d'entrée** : niveau et tendance du stock, dons et utilisations
  moyens sur 7 et 30 jours, jours de stock, calendrier de la date cible, part de
  Ramadan et de grands événements (Tabaski, Grand Magal) dans la fenêtre, région
  et groupe sanguin.
- **Normalisation** : la variation est divisée par √(échelle × h), ce qui
  stabilise la variance de flux de type Poisson ; un même modèle convient ainsi
  à O+ à Dakar comme à AB- à Kédougou.
- **Trois modèles `HistGradientBoostingRegressor`** : la prévision centrale et
  les quantiles 10 % et 90 %.
- **Persistance à très court terme** : jusqu'à 3 jours
  (`PERSISTENCE_HORIZON`), la prévision centrale est le stock actuel, car un
  stock bouge peu en 1 à 3 jours et le modèle n'y fait pas mieux. L'intervalle
  reste celui des modèles quantiles. Au-delà de 3 jours, le modèle est utilisé.
- **Niveau de risque prudent** : le niveau (normal, vigilance, critique) est
  fixé sur une prévision prudente, un quart du chemin entre la prévision
  centrale et P10 (`ML_RISK_PRUDENCE = 0.25`, réglable de 0 à 1). Rater une
  pénurie coûte plus cher qu'une vigilance de trop.
- **Calibration conformelle** de l'intervalle (régression quantile
  conformalisée, CQR) : sur une période intermédiaire jamais vue à
  l'entraînement, on mesure la marge qui garantit que 80 % des valeurs réelles
  tombent dans l'intervalle.
- **Évaluation honnête**, dans l'ordre chronologique : entraînement, puis
  calibration (10 %), puis test (les 20 % les plus récents), sans chevauchement.
  Le modèle est comparé à la baseline « le stock ne change pas » (persistance),
  puis ré-entraîné sur tout l'historique.

## Performances de référence

`python manage.py evaluate_model` refait l'évaluation à l'identique, sans rien
écrire en base : simulation arrêtée au 1er décembre 2026, graine 42, 730 jours,
152 séries (19 centres × 8 groupes), test à partir du 09/07/2026
(119 317 exemples). `--end-date`, `--days`, `--seed` et `--from-db` changent
les données évaluées.

| Mesure | Modèle | Baseline persistance |
|---|---|---|
| Erreur absolue moyenne (poches) | **2,75** | 3,75 (−26,7 %) |
| … à 1–3 jours (persistance utilisée) | 1,29 | 1,29 |
| … à 4–7 jours | **2,04** | 2,26 |
| … à 8–14 jours | **2,64** | 3,24 |
| … à 15–30 jours | **3,33** | 4,95 |
| R² | 0,93 | — |
| Couverture de l'intervalle P10–P90 (cible 80 %) | **80,7 %** (75,2 % avant calibration) | — |
| Pénuries réelles signalées (rappel) | **94,0 %** | 86,0 % |
| Alertes critiques fondées (précision) | **94,0 %** | 87,9 % |
| Niveau de risque exact | 57,7 % | **61,1 %** |
| … à 1–3 jours | 72,2 % | **83,2 %** |
| … à 4–7 jours | 62,8 % | **70,9 %** |
| … à 8–14 jours | 58,8 % | **62,7 %** |
| … à 15–30 jours | 52,6 % | 52,7 % |

Lecture : le modèle prévoit mieux le stock dès 4 jours, avec un gain qui
grandit avec l'horizon. La règle prudente détecte 94 % des pénuries (86 % pour
la persistance), avec plus d'alertes fondées. La contrepartie : des cas
limites passent en vigilance, d'où une exactitude plus faible sur les trois
niveaux. Avec la prévision centrale seule (`ML_RISK_PRUDENCE=0`), le rappel
tombe à 86,2 % pour 96,7 % de précision. Ces chiffres portent sur des données
simulées : il faut les recalculer sur l'historique réel du CNTS dès qu'il est
disponible (`evaluate_model --from-db`).

## Données

Faute d'historique réel, `generate_training_data` simule deux ans de stocks
pour les 19 centres du catalogue (14 régions). Ses hypothèses sont documentées dans
`services/data_generator.py` :
- comptabilité cohérente : stock(j) = stock(j−1) + dons − utilisations − péremptions ;
- hivernage, vacances scolaires et paludisme ;
- Ramadan, Tabaski et Grand Magal, datés par le calendrier hégirien ;
- campagnes d'appel au don quand le stock est bas ;
- péremption des poches.

Chaque ligne indique sa source : `synthetic` (simulation), `import` (fichier),
`manual` (saisie directe), `sih` (logiciel hospitalier) ou `inventory`
(stock réel de la banque de sang).

**Le stock réel fait foi.** Chaque saisie ou expédition de globules rouges
dans la banque de sang (`sang.BloodStock`) écrit le relevé du jour, et
`predict_shortages` relève tout l'inventaire avant de prédire
(`services/inventory.py`). Un relevé simulé du même jour est remplacé ; pour
les autres sources, seul le stock disponible est recalé sur l'inventaire.

Pour importer l'historique réel, utilisez un CSV UTF-8 (export Excel accepté) :

```
center_name;region;blood_group;date;units_available;units_donated;units_used;units_expired
CNTS Dakar;Dakar;O+;2026-09-01;84;12;10;0
CTS Thiès;Thiès;AB-;02/09/2026;3;;;
```

- Séparateur `;`, `,` ou tabulation ; dates au format AAAA-MM-JJ ou JJ/MM/AAAA.
- Les régions sont acceptées avec ou sans accents.
- Les colonnes de flux sont facultatives.
- L'import est tout ou rien : la moindre erreur l'annule et les erreurs sont
  listées avec leur numéro de ligne. Une ligne déjà présente est mise à jour.

## Commandes

```bash
python manage.py generate_training_data [--days 730] [--clear]   # --clear ne supprime que le simulé
python manage.py import_stock_data stocks.csv [--dry-run]
python manage.py train_model [--source import] [--model-version 1.0.0]
python manage.py predict_shortages [--days-ahead 7] [--region dakar]
python manage.py evaluate_model [--end-date 2026-12-01] [--seed 42] [--from-db]
```

`train_model` affiche les métriques et active le nouveau modèle ; l'ancien reste
dans le registre (admin Django) et peut être réactivé. `predict_shortages` est
à planifier chaque jour (par exemple à 6 h), après la mise à jour des stocks.

## Accès

Les prévisions et les stocks sont des données d'approvisionnement internes :
- **administrateur du sang** (`blood_manager`, ou `hospital_staff`, rôle
  historique) : rattaché à un centre de transfusion (CNTS, CTS), il voit
  **toute sa région** ; sinon, son établissement seulement. Il lance les
  calculs à la demande, pour sa région uniquement ;
- **administrateur général** (`admin`) : tout le pays, en lecture seule. Il
  consulte les prévisions (celles du calcul planifié comprises) mais ne lance
  pas de calcul et ne saisit pas de stock (403) ;
- **donneurs** : aucun accès, ni aux prévisions ni aux alertes de stock.

## API

| Route | Description |
|---|---|
| `GET /api/ml/predictions/` | Prédictions à venir du périmètre. Filtres : `region`, `blood_group`, `risk_level`, `center`, `include_past=true` (400 si une valeur est invalide) |
| `GET /api/ml/predictions/summary/` | Nombre de risques par région, la plus critique en premier |
| `GET /api/ml/recommendations/` | Actions proposées pour les risques des 14 prochains jours : raison (consommation et dons sur 30 jours), appel préventif aux donneurs (`POST /api/sang/campaigns/`), collecte, transfert depuis la région la mieux pourvue (`ml/actions.py`) |
| `POST /api/ml/predict/` | Administrateur du sang : `{"region", "blood_group", "days_ahead"}` (tous facultatifs ; la région est toujours la sienne, 403 pour une autre) ; limité à 30 appels par heure ; 503 si aucun modèle n'est actif. Répond **202** avec `job_id` et `status_url` : le calcul (plusieurs secondes) tourne en arrière-plan |
| `GET /api/ml/predict/<job_id>/` | État de la tâche : `pending`, `running`, `succeeded` (avec `predictions_count`, `risk_summary`, `model_version`) ou `failed` (avec `message`). Visible par son auteur et l'administrateur général ; conservé 1 h |
| `GET /api/ml/model-info/` | Modèle actif et métriques détaillées |
| `GET /api/ml/stocks/` | Historique des stocks du périmètre (`days` de 1 à 365, `region`, `blood_group`, `center`) ; `latest=true` : dernier relevé de chaque centre et groupe sur la période (les centres ne relèvent pas tous le même jour) |
| `GET /api/ml/stocks/current/` | Synthèse instantanée par groupe pour un centre (`center`) : total, groupes critiques et en vigilance |
| `POST /api/ml/stocks/` | Saisie directe d'un relevé (source `manual`) : `blood_group`, `units_available`, `units_donated`, `units_used`, `units_expired`, `date`, `center_name` (son établissement, ou un établissement de sa région pour un CNTS) |
| `POST /api/ml/stocks/batch/` | Même saisie pour plusieurs groupes à une date (`items`) |
| `POST /api/ml/stocks/adjust/` | Ajustement du relevé du jour : `adjustment_type` (`add_donated`, `use`, `expire`, `set`), `units` |

Les trois routes de saisie directe alimentent seulement l'historique ML ; le
site web ne les utilise pas. Elles servent aux centres qui ne tiennent pas
encore leur stock dans la plateforme. Un centre qui tient son stock de
globules rouges dans la banque de sang (`sang.BloodStock`) reçoit un **409** :
son historique découle de cet inventaire, et une saisie directe serait recalée
sans avertissement au prochain relevé. Il saisit son stock dans la page Banque
de sang (`POST /api/sang/stocks/`).

Pourquoi en arrière-plan : sous Daphne, les vues synchrones partagent un seul
thread ; un calcul dans la requête gelait toute l'API (lits, sang). Les
calculs sont sérialisés (un worker) et une demande identique déjà en cours est
réutilisée. `ML_PREDICT_ASYNC=False` exécute le calcul dans la requête (tests).

Chaque prédiction enregistrée remplace la précédente pour le même périmètre, puis :
- le tableau de bord reçoit un `prediction_update` ;
- chaque région menacée reçoit une alerte listant, par centre et groupe, la
  première date critique. Elle part sur le canal interne `blood_staff` (reçue
  comme `blood_alert`) et n'atteint que le personnel du sang et
  l'administrateur général, jamais les donneurs (voir `realtime/README.md`).
