# JAPPO DUNDU — GUIDE DE SOUTENANCE TECHNIQUE
## 22 questions probables du jury et réponses vérifiées dans le code

> **Format :** une question concrète, ce que le jury cherche à savoir, puis une réponse à prononcer et la preuve dans le code (chemin réel du fichier, à ouvrir si le jury le demande).
> **Périmètre :** deux modules, **Jappo Sang** et **Jappo Lits**. La coordination des ambulances a été retirée du prototype sur demande de l'encadreur : c'est une perspective (README, section « Perspectives »), pas une fonctionnalité.

---

### Chiffres clés à citer d'entrée de jeu

| Indicateur | Valeur | Preuve |
|---|---|---|
| **Tests automatisés** | **542 tests backend + 104 tests web + 65 tests mobile**, tous au vert | `python manage.py test`, `npx vitest run`, `npx jest` |
| **Base et calcul spatial** | **PostgreSQL 16 + PostGIS 3.5**, sans GeoDjango | `backend/geo/postgis.py`, index GiST et tri KNN `<->` |
| **Temps réel** | **Django Channels sur Daphne (ASGI) + Redis 7** | `/ws/alerts/` et `/ws/dashboard/`, pas de rafraîchissement périodique |
| **Prévision des pénuries** | **HistGradientBoostingRegressor** (scikit-learn), prévision + intervalle P10–P90, jusqu'à 30 jours | `backend/ml/services/trainer.py` |
| **Évaluation de référence** | pénuries détectées **94 %** contre 86 % pour la méthode naïve, alertes critiques fondées **94 %** contre 88 % | `python manage.py evaluate_model` |
| **Conformité** | Loi n° 2008-12 (CDP Sénégal) : contact du donneur masqué, journal d'audit, double authentification | `backend/sang/serializers.py`, `backend/security/` |

---

## SOMMAIRE DES MODULES

1. Module 1 : Vision, enjeux métier et architecture globale
2. Module 2 : Concurrence et lits d'urgence
3. Module 3 : Géolocalisation, PostGIS et alertes des donneurs
4. Module 4 : Apprentissage automatique et prévision des pénuries de sang
5. Module 5 : Temps réel, notifications et WebSockets
6. Module 6 : Sécurité, données de santé et contrôle d'accès
7. Module 7 : Application mobile et expérience terrain
8. Module 8 : Qualité, tests et validation
9. Module 9 : Déploiement, exploitation et limites du système
10. Checklist pour le jour de la soutenance

---

## MODULE 1 : VISION, ENJEUX MÉTIER ET ARCHITECTURE GLOBALE

### Question 1 : Expliquez simplement ce qu'est Jappo Dundu et quel problème il résout au Sénégal.
*👉 Ce que le jury cherche à savoir :* Comprenez-vous l'impact humain et opérationnel du projet, ou avez-vous seulement écrit du code ?

#### 💡 Réponse à prononcer :
- **Le problème sur le terrain :** aujourd'hui, un hôpital qui cherche un lit libre ou une poche de sang compatible appelle les autres établissements un par un. Un patient grave peut attendre pendant ce « tour des hôpitaux ». Pour le sang, une hémorragie de la délivrance ou un accident grave demande des poches compatibles dans l'heure.
- **La solution Jappo Dundu :** une plateforme qui met en commun, en temps réel, deux ressources vitales : **les lits hospitaliers** (Jappo Lits) et **le sang** (Jappo Sang : stocks des banques de sang, demandes urgentes, donneurs alertés sur leur téléphone). Elle relie trois publics : le personnel des hôpitaux, les centres de transfusion (CNTS et CTS régionaux) et les donneurs.
- **L'apport :** un tableau de bord partagé remplace les appels en série. Une demande de sang urgente alerte automatiquement les donneurs compatibles les plus proches, et la prévision signale une pénurie avant qu'elle n'arrive.
- ⚡ *Preuve :* trois applications dans le même dépôt : `backend/` (Django, API REST et WebSockets), `frontend/` (React 19, pour le personnel de santé) et `mobile/` (Expo / React Native, pour les donneurs).

---

### Question 2 : Pourquoi un monolithe modulaire Django plutôt que des microservices ?
*👉 Ce que le jury cherche à savoir :* Comprenez-vous les compromis d'ingénierie et le coût d'un système distribué ?

#### 💡 Réponse à prononcer :
- **Des transactions fiables :** réserver un lit ou expédier des poches doit être « tout ou rien ». Dans un monolithe, une seule transaction PostgreSQL couvre la mise à jour du stock, la commande et l'historique. Avec des microservices, il faudrait gérer des transactions distribuées.
- **Le coût d'exploitation :** plusieurs services indépendants demandent un orchestrateur, du traçage distribué et une équipe d'exploitation. Un hôpital public sénégalais n'a pas ces moyens. Notre production tient en quatre conteneurs : base, Redis, application, Caddy.
- **La modularité sans le réseau :** le code est découpé en applications Django étanches : `users`, `sang`, `lits`, `geo`, `ml`, `realtime`, `security`, `sih`, `identity`, `assistant`. Chacune a ses modèles, ses services et ses tests ; on pourra en extraire une plus tard si la charge l'exige.
- **HTTP et WebSockets ensemble :** Daphne (serveur ASGI) sert l'API REST et les WebSockets de Django Channels sur le même port.
- ⚡ *Preuve :* `backend/core/asgi.py`, `backend/realtime/routing.py`, et la commande de démarrage `daphne … core.asgi:application` dans `deploy/docker-compose.prod.yml`.

---

### Question 3 : Pourquoi deux interfaces (web pour le personnel, mobile pour les donneurs) plutôt qu'un seul site responsive ?
*👉 Ce que le jury cherche à savoir :* Pourquoi développer deux applications complètes ?

#### 💡 Réponse à prononcer :
- **Deux publics, deux usages :** le personnel (gestionnaire des lits, gestionnaire du sang, CNTS, administrateur général) travaille sur un poste fixe, avec des tableaux de bord et beaucoup de données. Le donneur, lui, reçoit une alerte sur son téléphone et doit répondre en deux gestes.
- **Ce que seul un téléphone sait faire :** recevoir une notification push même application fermée, lire la position pour trouver les donneurs proches, présenter une carte donneur avec QR code. L'application utilise `expo-notifications` et `expo-location`, et garde le jeton de session dans `expo-secure-store`.
- **Une séparation voulue des droits :** le site web refuse les comptes donneurs (« utilisez l'application mobile Jappo Dundu »), et l'application mobile est faite pour eux.
- ⚡ *Preuve :* `frontend/` (React 19, TypeScript, Vite, Tailwind) et `mobile/` (Expo SDK 58, React Native 0.88, expo-router) ; message de refus dans `frontend/src/context/AuthContext.tsx`.

---

## MODULE 2 : CONCURRENCE ET LITS D'URGENCE

### Question 4 : Deux soignants réservent en même temps le dernier lit de réanimation libre. Comment évite-t-on le doublon ?
*👉 Ce que le jury cherche à savoir :* Maîtrisez-vous les accès concurrents à la base de données ?

#### 💡 Réponse à prononcer :
- **Le piège du code naïf :** lire `available_beds`, vérifier qu'il vaut au moins 1, puis enregistrer. Deux requêtes simultanées lisent toutes deux « 1 lit libre » et réservent deux fois le même lit.
- **Notre solution :** une mise à jour **conditionnelle** exécutée par PostgreSQL en une seule instruction, avec des expressions `F()` :
  ```python
  BedCapacity.objects.filter(pk=capacity.pk, <il reste un lit libre>).update(
      reserved_beds=F('reserved_beds') + 1
  )
  ```
  La base vérifie la condition et incrémente le compteur atomiquement. La seconde requête trouve la condition fausse et ne modifie aucune ligne.
- **L'échec est explicite :** aucune ligne modifiée → exception `Conflict` → réponse **HTTP 409** (« Aucun lit libre dans ce service »). L'admission suit la même règle (`occupied_beds < total_beds - reserved_beds`).
- **Un filet de sécurité en base :** des contraintes `CheckConstraint` interdisent d'enregistrer plus de lits occupés ou réservés que de lits installés, même si un autre chemin de code se trompait.
- ⚡ *Preuve :* fonctions `reserve()`, `admit()` et `_shift_occupancy()` dans `backend/lits/services.py` ; contraintes dans `backend/lits/models.py` ; `Conflict` (409) dans `backend/users/exceptions.py`.

---

### Question 5 : Un lit est réservé pour un patient qui n'arrive jamais. Comment évite-t-on qu'il reste bloqué ?
*👉 Ce que le jury cherche à savoir :* Avez-vous prévu les imprévus du monde réel ?

#### 💡 Réponse à prononcer :
- **Une réservation a une durée de vie :** 45 minutes par défaut (`DEFAULT_HOLD_MINUTES`), 4 heures au plus (`MAX_HOLD_MINUTES`).
- **Libération automatique :** la commande `expire_bed_reservations` tourne chaque minute (planificateur `run_scheduled_tasks`). Elle clôt les réservations expirées et rend le lit (`reserved_beds - 1`). Chaque admission commence aussi par libérer les réservations expirées du service.
- **Tout le monde est prévenu :** la mise à jour part en temps réel sur les tableaux de bord : le lit redevient disponible pour un autre patient.
- ⚡ *Preuve :* `backend/lits/management/commands/expire_bed_reservations.py`, `release_expired()` et `DEFAULT_HOLD_MINUTES = 45` dans `backend/lits/services.py`, liste `EVERY_MINUTE` dans `backend/realtime/management/commands/run_scheduled_tasks.py`.

---

### Question 6 : Pourquoi distinguer trois états pour un lit : « libre », « réservé » et « occupé » ?
*👉 Ce que le jury cherche à savoir :* Votre modèle de données colle-t-il au fonctionnement réel d'un hôpital ?

#### 💡 Réponse à prononcer :
- **L'équation :** `lits libres = lits installés − lits occupés − lits réservés`.
- **Libre :** le lit est vide et personne n'est attendu.
- **Réservé :** un patient est attendu (transfert depuis un autre hôpital, par exemple). Le lit est vide, mais il ne doit pas être donné à quelqu'un d'autre.
- **Occupé :** le patient est arrivé et a été admis. À l'admission d'un patient attendu, la réservation est soldée (`reserved_beds − 1`, `occupied_beds + 1`). À la sortie, `occupied_beds − 1`.
- **Un quatrième chiffre utile :** les **sorties prévues** (`expected_discharges`) annoncent les lits qui vont se libérer dans la journée.
- ⚡ *Preuve :* modèle `BedCapacity` et ses contraintes dans `backend/lits/models.py` ; `fulfill_reservation()` dans `backend/lits/services.py`.

---

## MODULE 3 : GÉOLOCALISATION, POSTGIS ET ALERTES DES DONNEURS

### Question 7 : Pourquoi ne pas avoir installé GeoDjango et ses bibliothèques GDAL / GEOS ?
*👉 Ce que le jury cherche à savoir :* Pourquoi s'écarter de la voie recommandée par Django ?

#### 💡 Réponse à prononcer :
- **Le poids des dépendances natives :** GDAL, GEOS et PROJ sont des bibliothèques C/C++ lourdes, sources fréquentes d'erreurs d'installation selon le système (Windows, Alpine…).
- **Ce dont nous avions besoin :** trouver les plus proches dans un rayon. PostGIS sait déjà le faire. Nous avons écrit un petit module qui envoie ses fonctions (`ST_DWithin`, distance sphérique, opérateur KNN `<->`) à travers l'ORM standard, avec des expressions `Func` de Django.
- **Résultat :** aucune bibliothèque système en plus, une image Docker légère, et le même code fonctionne sur SQLite en développement (voir question 10).
- ⚡ *Preuve :* classes `GeographyPoint`, `DWithin`, `SphereDistance` et `KNNDistance` dans `backend/geo/postgis.py` ; opérations de migration `EnablePostGIS` et `AddGeographyIndex` dans `backend/geo/operations.py`.

---

### Question 8 : Comment PostgreSQL trouve-t-il en quelques millisecondes les donneurs ou les hôpitaux les plus proches ?
*👉 Ce que le jury cherche à savoir :* Connaissez-vous les index spatiaux ?

#### 💡 Réponse à prononcer :
- **L'erreur à éviter :** charger tous les donneurs en Python et calculer la distance dans une boucle. C'est lent et cela ne tient pas quand plusieurs demandes arrivent en même temps.
- **L'index GiST :** une migration crée un index spatial sur l'expression géographique des coordonnées (latitude, longitude). Il range les points dans un arbre de rectangles englobants.
- **Le tri KNN :** `ORDER BY point <-> cible LIMIT n` parcourt directement cet arbre et sort les n plus proches sans lire toute la table ; `ST_DWithin` limite au rayon demandé.
- **Ce que l'on cherche ainsi :** les donneurs compatibles autour d'un établissement qui émet une demande de sang, et les lits libres les plus proches pour orienter un patient.
- ⚡ *Preuve :* `AddGeographyIndex` dans `backend/geo/operations.py`, `postgis_nearest()` dans `backend/geo/search.py`.

---

### Question 9 : Que se passe-t-il si aucun donneur compatible ne répond dans le rayon de recherche ?
*👉 Ce que le jury cherche à savoir :* Comment le système réagit-il en zone rurale ou quand les donneurs proches ne suffisent pas ?

#### 💡 Réponse à prononcer :
- **Des alertes par vagues :** une demande n'alerte pas tout le monde d'un coup, ce qui ferait venir trop de donneurs et lasserait le réseau. La première vague prévient les plus proches : 30 donneurs pour une urgence vitale, 20 pour une urgence, 10 sinon.
- **Escalade automatique :** si les engagements ne couvrent pas les poches restantes après un délai (5 min en urgence vitale, 10 min en urgence, 30 min sinon), la vague suivante part. S'il n'y a plus personne à portée, **le rayon double**, jusqu'à 200 km, et au plus 5 vagues.
- **Respect des donneurs :** un donneur n'est jamais alerté deux fois pour la même demande, ni trop souvent dans la semaine (sauf urgence vitale). Les demandes « normales » attendent le matin entre 22 h et 7 h.
- **Sans Internet :** le donneur sans téléphone enregistré pour les notifications reçoit un SMS.
- ⚡ *Preuve :* `backend/sang/alerts.py` (tailles, délais, doublement du rayon, `MAX_SEARCH_RADIUS_KM = 200` dans `backend/sang/models.py`), commande `escalate_blood_alerts` lancée chaque minute.

---

### Question 10 : Comment la recherche géographique fonctionne-t-elle sous SQLite, en développement et dans les tests ?
*👉 Ce que le jury cherche à savoir :* Vos tests tournent-ils sans PostgreSQL ?

#### 💡 Réponse à prononcer :
- **Deux moteurs derrière la même fonction :** `nearest()` regarde le moteur de base. Sous PostgreSQL, elle utilise PostGIS (`postgis_nearest`) ; sinon, une version portable (`portable_nearest`).
- **La version portable :** un filtre SQL sur une « boîte » de latitudes et longitudes élimine d'abord les points éloignés. Python calcule ensuite la distance exacte (formule de Haversine) sur les candidats restants et garde les plus proches avec `heapq.nsmallest`, sans trier toute la liste.
- **Pourquoi c'est important :** toute l'équipe développe et teste sur SQLite, sans installer PostGIS ; la production utilise PostGIS. Les tests propres à PostGIS sont signalés et ignorés sans PostgreSQL.
- ⚡ *Preuve :* `nearest()`, `postgis_nearest()` et `portable_nearest()` dans `backend/geo/search.py` ; `bounding_box()` et `haversine_m()` dans `backend/geo/distance.py`.

---

## MODULE 4 : APPRENTISSAGE AUTOMATIQUE ET PRÉVISION DES PÉNURIES DE SANG

### Question 11 : Pourquoi un modèle d'apprentissage automatique plutôt qu'une règle « si stock < 10 poches, alors alerte » ?
*👉 Ce que le jury cherche à savoir :* Le ML apporte-t-il une vraie valeur, ou est-ce un gadget ?

#### 💡 Réponse à prononcer :
- **Une règle sur le stock du jour arrive trop tard :** organiser une collecte, qualifier les poches et les acheminer prend plusieurs jours. Il faut savoir **à l'avance** quel groupe va manquer, et quand.
- **Un seuil en poches ne veut rien dire seul :** 10 poches, c'est une pénurie pour O+ au CNTS de Dakar, mais un stock confortable pour AB− dans un petit CTS. Nous raisonnons donc en **jours de stock** : stock prévu ÷ consommation moyenne. Critique sous 2 jours, vigilance sous 5 jours (réglables).
- **Ce que la règle ne voit pas :** la consommation varie selon le jour de la semaine, la saison et les grands événements : baisse des dons pendant le Ramadan, hausse des besoins autour de la Tabaski et du Grand Magal de Touba. Le modèle apprend ces variations.
- **Une comparaison honnête :** nous comparons le modèle à la méthode naïve « le stock reste celui d'aujourd'hui » (persistance). Il la bat sur l'erreur moyenne et sur la détection des pénuries (question 12).
- ⚡ *Preuve :* `backend/ml/services/trainer.py`, `backend/ml/services/risk.py`, calendrier sénégalais dans `backend/ml/services/senegal_calendar.py`.

---

### Question 12 : Quelles variables utilise le modèle, et comment évaluez-vous sa performance ?
*👉 Ce que le jury cherche à savoir :* Votre méthode est-elle rigoureuse ?

#### 💡 Réponse à prononcer :
- **Le modèle :** trois `HistGradientBoostingRegressor` (scikit-learn) : une prévision centrale et deux quantiles, **P10 et P90**, qui donnent un intervalle de prédiction à 80 %. Horizon : 1 à 30 jours. Jusqu'à 3 jours, la prévision centrale est le stock actuel, plus fiable à si court terme.
- **Les variables :** centre, région et groupe sanguin ; horizon ; stock actuel, il y a 7 et 14 jours ; moyennes et variations sur 7 jours ; dons, sorties et péremptions moyens sur 7 et 30 jours ; jours de stock actuels ; jour de la semaine, week-end, mois et saison ; part de jours de Ramadan et de grands événements (Tabaski, Magal) dans la période prévue.
- **Une évaluation sans fuite :** découpage **chronologique** en trois périodes (entraînement, calibration, test). Aucune donnée du futur ne sert à l'entraînement. L'intervalle P10–P90 est **calibré** sur la période intermédiaire pour couvrir réellement 80 % des cas.
- **Les résultats de référence** (`python manage.py evaluate_model`, données simulées arrêtées au 1er décembre 2026 avec la graine 42, donc reproductibles) : voir le Tableau 6 du mémoire. Les chiffres à retenir : erreur moyenne de 2,75 poches contre 3,75 pour la persistance (−27 %), R² de 0,93, intervalle P10–P90 couvrant 80,7 % des cas, **94 % des pénuries détectées contre 86 %**, et **94 % d'alertes critiques fondées contre 88 %**.
- **Un choix assumé :** le niveau de risque est fixé sur une prévision **prudente**, un quart du chemin entre la prévision centrale et P10 (`ML_RISK_PRUDENCE = 0.25`). Rater une pénurie coûte plus cher qu'une vigilance de trop. Contrepartie : l'exactitude sur les trois niveaux (normal, vigilance, critique) est de 57,7 % contre 61,1 % pour la persistance, car des cas limites passent en vigilance.
- ⚡ *Preuve :* `FEATURE_COLUMNS` dans `backend/ml/services/forecasting.py`, découpage et métriques dans `backend/ml/services/trainer.py`, `decision_units()` dans `backend/ml/services/risk.py`, commande `backend/ml/management/commands/evaluate_model.py`.

---

### Question 13 : Le modèle est entraîné sur des données simulées. Que valent alors vos résultats, et que se passe-t-il s'il n'y a pas de modèle ?
*👉 Ce que le jury cherche à savoir :* Êtes-vous lucides sur les limites de vos données ?

#### 💡 Réponse à prononcer :
- **Pourquoi simuler :** l'historique réel des stocks du CNTS n'était pas accessible pendant le projet. Le générateur simule deux ans pour 19 centres (les 6 de Dakar et les 13 CTS régionaux) et 8 groupes : dons, consommation selon la taille du centre et la part de chaque groupe, péremptions, calendrier sénégalais.
- **Ce que cela prouve, et ce que cela ne prouve pas :** la chaîne complète fonctionne (features, entraînement, calibration, évaluation, prévisions quotidiennes, alertes). Les chiffres mesurent la capacité du modèle sur un monde simulé ; ils devront être refaits sur l'historique réel.
- **Le passage au réel est prévu :** `import_stock_data` importe un fichier CSV du CNTS, et `train_model --source import` entraîne sur ces seules données. Le stock réel saisi dans la banque de sang alimente déjà l'historique, chaque jour.
- **Sans modèle entraîné :** l'API de prévision répond **503** avec un message explicite (« modèle non disponible »), au lieu d'inventer des chiffres. Le modèle s'entraîne avec `python manage.py train_model` ; en démonstration, `setup_demo` fait tout.
- ⚡ *Preuve :* `backend/ml/services/data_generator.py`, `backend/ml/management/commands/import_stock_data.py`, `ModelNotAvailableError` dans `backend/ml/services/registry.py` et `ServiceUnavailable` (503) dans `backend/ml/views.py`.

---

## MODULE 5 : TEMPS RÉEL, NOTIFICATIONS ET WEBSOCKETS

### Question 14 : Comment les lits et les alertes s'affichent-ils instantanément sans recharger la page ?
*👉 Ce que le jury cherche à savoir :* Connaissez-vous l'architecture temps réel ?

#### 💡 Réponse à prononcer :
- **Pas d'interrogation périodique :** demander au serveur toutes les quelques secondes chargerait inutilement la base et arriverait toujours en retard.
- **WebSockets avec Django Channels :**
  1. *Daphne (ASGI)* garde ouvertes les connexions des navigateurs et des téléphones.
  2. *Redis* sert de bus de messages entre les processus.
  3. *Deux flux :* `/ws/dashboard/` (indicateurs, prévisions) et `/ws/alerts/` (alertes sang et lits), découpés en groupes par région et par établissement.
  4. Quand un service change une donnée (admission, stock, demande de sang), il appelle `broadcast_alert()` ou `broadcast_dashboard()`, et le message part vers tous les écrans concernés.
- **Le filtrage se fait côté serveur :** un donneur ne reçoit jamais les alertes des lits ni les niveaux de stock internes des banques de sang ; un gestionnaire des lits ne reçoit que les alertes de sa région.
- **Connexion sûre :** le jeton JWT ne passe jamais dans l'URL. Le client l'échange contre un **ticket à usage unique valable 30 secondes** (`POST /api/realtime/ticket/`).
- ⚡ *Preuve :* `backend/realtime/consumers.py`, `backend/realtime/broadcast.py`, `backend/realtime/tickets.py`, et côté web `frontend/src/context/RealtimeContext.tsx`.

---

### Question 15 : Que se passe-t-il si la connexion du navigateur ou du téléphone coupe ?
*👉 Ce que le jury cherche à savoir :* L'application survit-elle à un réseau instable ?

#### 💡 Réponse à prononcer :
- **Reconnexion automatique :** le client WebSocket se reconnecte avec une attente croissante (1 s, puis jusqu'à 30 s) pour ne pas saturer le serveur ni vider la batterie, et s'arrête définitivement si l'accès est refusé.
- **L'utilisateur le voit :** l'en-tête du site affiche « Flux interrompu depuis HH:MM » ; pendant la coupure, les données affichées sont relues toutes les 30 s par l'API REST.
- **Les droits restent à jour :** si un administrateur change le rôle ou l'établissement d'un compte, ses connexions ouvertes sont fermées (code 4401) et rouvertes avec les nouveaux droits.
- **Côté donneur :** l'alerte importante arrive aussi par notification push, même application fermée, et par SMS si le donneur n'a pas de téléphone enregistré pour les notifications.
- ⚡ *Preuve :* `frontend/README.md` (section sécurité), `frontend/src/context/RealtimeContext.tsx`, `close_user_sessions()` dans `backend/realtime/broadcast.py`.

---

## MODULE 6 : SÉCURITÉ, DONNÉES DE SANTÉ ET CONTRÔLE D'ACCÈS

### Question 16 : Comment protégez-vous la vie privée des donneurs (Loi n° 2008-12, CDP Sénégal) ?
*👉 Ce que le jury cherche à savoir :* Respectez-vous le cadre légal des données de santé ?

#### 💡 Réponse à prononcer :
- **Le contact n'est donné qu'après engagement :** l'établissement voit d'abord seulement le groupe sanguin du donneur qui répond. Le nom et le téléphone ne lui sont montrés qu'une fois que le donneur s'est engagé à venir (« j'y vais »).
- **Le moins de données possible :** les alertes partent sur le téléphone du donneur ; l'établissement ne parcourt pas une liste de donneurs.
- **Mots de passe :** hachés avec **Argon2** (algorithme recommandé par l'OWASP). Échanges chiffrés en HTTPS (Caddy) et cookies `Secure` en production.
- **Journal d'audit :** les actions sensibles sont enregistrées avec l'auteur, l'objet, l'établissement, l'adresse IP et l'heure : consultation de la fiche d'un donneur (par sa carte ou son téléphone), ouverture d'un accès d'urgence, activation ou désactivation de la double authentification.
- **Accès d'urgence encadré :** un soignant peut ouvrir l'accès à un autre établissement en indiquant un motif ; l'accès expire seul et il est tracé.
- ⚡ *Preuve :* `DonorResponseSerializer.get_donor()` dans `backend/sang/serializers.py`, `PASSWORD_HASHERS` dans `backend/core/settings.py`, modèles `AuditEvent` et `EmergencyAccess` dans `backend/security/models.py`.

---

### Question 17 : Comment fonctionne le contrôle d'accès, et pourquoi un donneur ne peut-il pas utiliser le site web ?
*👉 Ce que le jury cherche à savoir :* Les privilèges sont-ils vraiment cloisonnés ?

#### 💡 Réponse à prononcer :
- **Des rôles par domaine :** `admin` (administrateur général), `bed_manager` (gestionnaire des lits), `blood_manager` (gestionnaire du sang), `donor` (donneur). Chaque compte du personnel est rattaché à un établissement : il ne voit que son établissement, sauf le gestionnaire du sang d'un centre de transfusion, qui suit sa région.
- **L'administrateur général supervise sans opérer :** il voit tout le pays, mais ses tentatives d'écriture dans les domaines sang et lits sont refusées (403, « lecture seule »).
- **Jetons JWT :** jeton d'accès de 30 minutes, jeton de rafraîchissement de 7 jours, renouvelé à chaque usage et invalidé après rotation. **Double authentification** (code TOTP) possible pour le personnel.
- **Le donneur et le web :** le site affiche « utilisez l'application mobile ». Surtout, **côté API**, chaque vue vérifie le rôle (`permission_classes`) : même une requête forgée à la main est refusée.
- ⚡ *Preuve :* `backend/security/roles.py`, `backend/security/permissions.py` (`ManagesBeds`, `ManagesBlood`, `IsAdmin`), `SIMPLE_JWT` dans `backend/core/settings.py`, et le tableau des droits dans `ROLES_ET_ACCES.md`.

---

## MODULE 7 : APPLICATION MOBILE ET EXPÉRIENCE TERRAIN

### Question 18 : Racontez un bug concret de l'application mobile et sa correction.
*👉 Ce que le jury cherche à savoir :* Savez-vous diagnostiquer un vrai problème ?

#### 💡 Réponse à prononcer :
- **Le symptôme :** en version web de l'application (navigateur, serveur Metro sur le port 8081), un utilisateur aux identifiants valides était renvoyé en boucle vers l'écran « Plus qu'une étape » (téléphone, région).
- **La cause :** dans un navigateur, l'application prenait par défaut `window.location.origin` comme adresse de l'API. Les appels partaient donc vers Metro (port 8081) au lieu du backend Django. Metro répondait sa page HTML ; le profil lu était vide, et l'application concluait qu'il était incomplet.
- **La correction :** l'adresse `EXPO_PUBLIC_API_URL` passe en priorité, et l'origine de la page n'est plus utilisée quand elle est le port 8081 de Metro.
- ⚡ *Preuve :* `mobile/src/lib/config.ts`.

---

### Question 19 : Pourquoi React Native avec Expo plutôt que Flutter ou du natif Kotlin / Swift ?
*👉 Ce que le jury cherche à savoir :* Votre choix repose-t-il sur des arguments solides ?

#### 💡 Réponse à prononcer :
- **Une seule pile pour l'équipe :** TypeScript et React côté web comme côté mobile. Les mêmes formats d'API, la même logique de validation et les mêmes habitudes de test.
- **Expo simplifie le natif :** notifications push, géolocalisation, stockage sécurisé, connexion Google / Facebook / Apple, sans écrire de Java ni de Swift.
- **Android et iOS avec une seule base de code :** Android domine largement au Sénégal, mais l'application fonctionne aussi sur iPhone.
- ⚡ *Preuve :* `mobile/package.json` (Expo SDK 58, React Native 0.88, expo-router) et les tests Jest de `mobile/`.

---

## MODULE 8 : QUALITÉ, TESTS ET VALIDATION

### Question 20 : Quelles preuves avez-vous que le système est fiable ?
*👉 Ce que le jury cherche à savoir :* Avez-vous testé sérieusement, ou est-ce un prototype fragile ?

#### 💡 Réponse à prononcer :
- **Tests automatisés :**
  - *Backend :* 542 tests (Django) : concurrence sur les lits, recherche géographique, vagues d'alertes, rôles et périmètres, WebSockets (qui reçoit quoi), modèle ML, API d'interopérabilité SIH.
  - *Web :* 104 tests (Vitest, Testing Library) : tableaux de bord, formulaires, droits d'affichage, temps réel.
  - *Mobile :* 65 tests (Jest).
- **Vérification statique :** zéro erreur TypeScript (`tsc`) et ESLint côté web et mobile ; schéma OpenAPI (Swagger) généré sans erreur ni avertissement.
- **Parcours réels :** le parcours complet d'une commande de sang (hôpital → CNTS : création, acceptation, expédition, livraison) a été rejoué de bout en bout par l'API, puis vérifié dans le navigateur : le stock baisse du même nombre de poches dans la banque de sang, dans l'historique ML et sur le tableau de bord régional.
- **Démonstration reproductible :** `python manage.py setup_demo` reconstruit toute la base de démonstration en une commande.
- ⚡ *Preuve :* dossiers `tests/` de chaque application backend, fichiers `*.test.tsx` du web, intégration continue dans `.github/workflows/ci.yml`.

---

## MODULE 9 : DÉPLOIEMENT, EXPLOITATION ET LIMITES DU SYSTÈME

### Question 21 : Quelles tâches automatiques font tourner le système au quotidien ?
*👉 Ce que le jury cherche à savoir :* Avez-vous pensé à l'exploitation dans la durée ?

#### 💡 Réponse à prononcer :
- **Un planificateur unique :** `run_scheduled_tasks`, appelé chaque minute par le cron du serveur, lance les tâches dues.
- **Chaque minute :** `expire_bed_reservations` (lits réservés jamais occupés), `escalate_blood_alerts` (vague suivante des alertes donneurs), `escalate_critical_alerts` (alerte critique sans accusé de réception : SMS à la ligne de garde de l'établissement après 2 minutes, puis aux administrateurs généraux).
- **Chaque heure :** `remind_stale_beds` signale les services dont les lits n'ont pas été confirmés depuis longtemps : un chiffre ancien est un chiffre faux.
- **Chaque jour :** `remind_eligible_donors` (9 h) rappelle aux donneurs qu'ils peuvent de nouveau donner. Un second cron lance `predict_shortages` à 6 h : il relève le stock réel puis recalcule les prévisions.
- **Ré-entraînement :** `train_model`, à relancer quand l'historique s'est enrichi.
- ⚡ *Preuve :* `backend/realtime/management/commands/run_scheduled_tasks.py`, `backend/realtime/escalation.py`, et le tableau « Exploitation » de `deploy/README.md` (lignes cron).

---

### Question 22 : Quelles sont les trois principales limites actuelles, et comment les surmonter ?
*👉 Ce que le jury cherche à savoir :* Avez-vous la maturité de reconnaître vos limites ?

#### 💡 Réponse à prononcer :
- **1. Un modèle ML entraîné sur données simulées.** *Suite :* importer l'historique réel du CNTS (`import_stock_data`), refaire l'évaluation et ajuster les seuils avec les biologistes.
- **2. L'intégration aux logiciels hospitaliers existe mais n'a pas été pilotée.** L'API SIH (clés par établissement, synchronisation des lits et des stocks, export FHIR et DHIS2, webhooks signés) est en place, mais n'a été testée qu'avec des données de démonstration. *Suite :* un pilote avec un vrai SIH (OpenMRS, GNU Health) et le DHIS2 du ministère.
- **3. La coordination des ambulances.** Retirée du prototype sur demande de l'encadreur, c'est la prochaine étape : flotte, missions de la régulation, suivi en temps réel, et réservation d'un lit par l'équipage. Elle réutilisera la recherche géographique, le temps réel et les réservations de lits déjà en place.
- *À citer aussi si le temps le permet :* les durées de trajet utilisent un serveur OSRM s'il est configuré, sinon une estimation ; un serveur OSRM sur la carte du Sénégal reste à déployer.
- ⚡ *Preuve :* `backend/ml/README.md`, `backend/sih/README.md`, `backend/geo/routing.py` et la section « Perspectives » du `README.md`.

---

## CHECKLIST POUR LE JOUR DE LA SOUTENANCE

| À FAIRE | À ÉVITER |
|---|---|
| ✔ Parler de patients, de minutes gagnées, de poches trouvées | ✖ Parler uniquement de syntaxe ou de lignes de code |
| ✔ Citer les fichiers exacts (`lits/services.py`, `geo/postgis.py`, `ml/services/risk.py`) | ✖ Dire « on a fait un truc qui vérifie dans la base » |
| ✔ Expliquer les compromis (pas de GeoDjango, monolithe modulaire, prévision prudente) | ✖ Prétendre que la solution est parfaite |
| ✔ Dire clairement que le ML est entraîné sur données simulées | ✖ Présenter les chiffres du ML comme des résultats terrain |
| ✔ Lancer `setup_demo` la veille et rejouer la démonstration | ✖ Faire une démonstration sans avoir vérifié les données |
| ✔ Présenter les ambulances comme une perspective | ✖ Annoncer une fonctionnalité ambulance dans la démonstration |
| ✔ Remercier pour chaque question difficile | ✖ Couper la parole ou se mettre sur la défensive |
| ✔ Admettre une limite en proposant tout de suite la suite | ✖ Inventer une réponse quand on ne sait pas |
