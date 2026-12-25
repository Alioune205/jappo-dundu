# Jappo Dundu 🩸🏥

> **Sujet du projet de fin d'études :** Conception et développement d’une plateforme intégrée de coordination des ressources sanitaires : disponibilité des lits hospitaliers, dons de sang et prévision des pénuries.

**Jappo Dundu** (« Soigner ensemble » en wolof) est une plateforme qui réunit le sang et les lits des hôpitaux de la région de Dakar.
Ce projet de fin d'études vise à interconnecter les établissements de santé, les centres de transfusion sanguine et les citoyens donneurs de sang pour réduire les délais de prise en charge et optimiser les ressources.

> **Périmètre :** la version actuelle couvre deux modules, **Jappo Sang** et **Jappo Lits**. Sur demande de l'encadreur, la coordination des ambulances a été retirée du prototype et placée dans les perspectives (voir plus bas).

---

## 🏗️ Architecture du Projet

État du dépôt :
1. **`/backend`** : API **Django REST Framework**, **PostgreSQL/PostGIS**, temps réel **Django Channels** (Redis) et modèle de prévision des pénuries de sang.
2. **`/frontend`** : interface web **React** des hôpitaux, du CNTS et de l'administration générale.
3. **`/mobile`** : application **Expo / React Native** des citoyens donneurs (alertes
   des hôpitaux proches, réponse, historique, notifications push) — voir `mobile/README.md`.
4. **`/deploy`** : déploiement de production (Docker Compose, reverse proxy Caddy, tests de fumée).

---

## 🔐 Rôles d'administration

| Rôle | Gère | Périmètre |
|---|---|---|
| Administrateur général | comptes et établissements ; consulte le reste sans le modifier | région de Dakar |
| Administrateur des lits | capacités, entrées / sorties, réservations de lits | son hôpital |
| Administrateur du sang | demandes de sang, dons, prévisions de pénurie | son établissement (CNTS : sa région) |

> 📖 **Documentation complète des profils et autorisations** : Consultez la matrice détaillée [ROLES_ET_ACCES.md](ROLES_ET_ACCES.md) pour les fiches des profils, la matrice CRUD complète et les identifiants de démonstration.

Détail des règles techniques de sécurité : `backend/security/README.md`.
### Démonstration en une commande

```bash
cd backend
python manage.py setup_demo            # environ 5 minutes (historique et modèle ML compris)
python manage.py setup_demo --skip-ml  # relance rapide : garde l'historique et le modèle
```

La commande enchaîne :
- les migrations ;
- les comptes, les établissements du pilote de Dakar et les lits ;
- 90 jours d'activité : demandes, réponses de donneurs, dons, commandes de poches, réservations de lits ;
- 150 donneurs ;
- l'historique de stock simulé (2 ans) et l'entraînement du modèle ;
- le stock réel des banques de sang, aligné sur le dernier relevé ;
- les collectes passées et à venir ;
- les prévisions à 7 jours.

Elle est idempotente : la relancer remet la démonstration d'aplomb. Pour repartir d'une base vide en SQLite, supprimez le fichier `backend/jappo_db` (`DB_NAME`), puis relancez. `python seed_demo_data.py` ne crée que les comptes et les établissements.

Comptes de démonstration (mot de passe `Password123!`) :

| Compte | Rôle |
|---|---|
| `admin` | administrateur général (consultation et comptes) |
| `cnts.dakar` | administrateur du sang du CNTS |
| `banque.principal` | administrateur du sang de l'Hôpital Principal (demandes, commandes de poches au CNTS) |
| `dr.diop` | administrateur des lits de l'Hôpital Principal |
| `banque.fann`, `banque.dalaljamm`, `banque.idrissapouye`, `banque.pikine` | administrateurs du sang des autres hôpitaux |
| `lits.fann`, `lits.dalaljamm`, `lits.idrissapouye`, `lits.pikine` | administrateurs des lits des autres hôpitaux |
| `awa.ndiaye` | donneuse (application mobile) |

Le stock réel (page Banque de sang, commandes, SIH) fait foi. Chaque mouvement écrit le relevé du jour dans l'historique ML, et `predict_shortages` en prend un chaque matin : tableaux de bord et prévisions lisent les mêmes chiffres que la banque de sang.

## 👥 Équipe & Répartition des Tâches (Dispatching)

> Ce projet est réalisé par 4 étudiants de l'ISEP Amadou Trawaré (ISEPAT), filière Analyse de Performance Digitale.
> **La règle d'or (API First) :** Le Backend définit le format des réponses (JSON). Le Web et le Mobile peuvent avancer avec de fausses données (mocks) en attendant que l'API soit terminée.

### 👑 & 📱 Pape Alioune Sene — Chef d'équipe & Mobile
*Initialisation de l'architecture et développement de l'interface citoyenne.*
- [x] Initialiser le dépôt GitHub, la structure des dossiers et poser les bases du Backend (Django).
- [x] Configurer le projet React Native (dans `/mobile`) avec Expo.
- [x] Développer les 4 écrans (Auth, Profil, Alertes, Historique).
- [x] Gérer la géolocalisation native et les notifications push (service push d'Expo, relayé vers FCM et APNs).
- [x] Mettre en place le stockage local (AsyncStorage ; jeton de session dans SecureStore) et consommer l'API du backend.

### ⚙️ & 🗄️ Ibrahima Khalilou Diallo — Core Backend & BDD
*Le moteur de l'application et la structuration des données.*
- [x] Créer et configurer la base de données PostgreSQL/PostGIS locale.
- [x] Développer la logique métier de l'API (dossier `/backend`) pour les modules `sang`, `lits`, `users`.
- [x] Implémenter l'algorithme complexe de recherche géographique (PostGIS) pour trouver les donneurs les plus proches.
- [x] Structurer la sérialisation des données pour le web et le mobile.

Guides d'intégration de l'API : `backend/users/README.md`, `backend/sang/README.md`,
`backend/lits/README.md`, `backend/geo/README.md`.

### 💻 Serigne Mbacké Faye — Frontend Web
*L'interface institutionnelle pour les hôpitaux.*
- [x] Mettre en place le projet React (dans `/frontend`) et le routing.
- [x] Créer les composants UI partagés (tableaux, boutons, formulaires avec Tailwind).
- [x] Développer les modules web de gestion.
- [x] Développer le tableau de bord décisionnel (KPI, graphiques) et connecter les WebSockets.

### 🤖 El Hadji Massogui Diop — ML, DevOps & Sécurité
*L'intelligence artificielle, l'infrastructure serveur et la sécurité.*
- [x] Configurer la sécurité des routes API (JWT, CORS, gestion des rôles).
- [x] Mettre en place l'infrastructure des WebSockets (Django Channels / Redis).
- [x] Entraîner le modèle ML de prédiction des pénuries — **sur données simulées** : la collecte de l'historique réel du CNTS reste à faire (voir `backend/ml/README.md`).
- [x] Préparer le déploiement (API/Base) et l'hébergement du Frontend web : configuration de production dans `deploy/`.
- [ ] Vérifier le système global avant présentation (MVP) via les scénarios de test (scénarios et `smoke_test.py` prêts dans `deploy/`).

---

## 🔭 Perspectives

Évolutions identifiées pour la suite du projet.

### 🚑 Coordination des ambulances
Retirée du prototype sur demande de l'encadreur, elle est la prochaine étape :
- **gestion de la flotte** : véhicules, statut (disponible, en mission, hors service) et position ;
- **missions** créées par la régulation du SAMU, avec affectation de l'ambulance disponible la plus proche (recherche géographique PostGIS, déjà utilisée pour les donneurs et les lits) ;
- **suivi en temps réel** des véhicules et de l'avancement des missions (même infrastructure WebSocket que les lits et le sang) ;
- **lien avec Jappo Lits** : proposer à l'équipage les hôpitaux proches qui ont un lit libre, et réserver ce lit si la régulation le demande ;
- **application de l'ambulancier** et **alerte SOS** du citoyen dans l'application mobile.

### 🏥 Gestion des lits
- **Ajouter un service hospitalier depuis l'interface web** : aujourd'hui, l'écran *Lits* permet les admissions, les sorties et l'ajustement des capacités, mais pas l'ouverture d'un nouveau service (par exemple une néonatologie). L'API le permet déjà (`POST /api/lits/capacities/`) : il reste à ajouter le formulaire dans le tableau de bord.
- **Brancher les logiciels hospitaliers (SIH)** : l'API d'interopérabilité existe (`/api/sih/`, voir `backend/sih/README.md`). Elle permet de mettre à jour les lits et les stocks de sang automatiquement, sans saisie manuelle, à l'aide d'une clé API par établissement. Il reste à ajouter dans le tableau de bord un écran de gestion des clés et à mener un pilote avec un vrai SIH (OpenMRS, GNU Health, DHIS2…).

---

## 🚀 Guide de démarrage rapide : Backend

**Ibrahima**, voici les commandes pour démarrer et travailler sur le backend.

### 1. Prérequis
- Avoir installé **Python 3.12+** (exigé par Django 6).
- Avoir installé **PostgreSQL** (et l'extension **PostGIS**), ou lancer la base fournie avec Docker : `cd backend && docker compose up -d db redis`.

### 2. Installation de l'environnement
Ouvre un terminal à la racine du projet et tape les commandes suivantes :

```bash
# Se déplacer dans le dossier backend
cd backend

# Créer un environnement virtuel (à ne faire qu'une seule fois)
python -m venv venv

# Activer l'environnement (sous Windows)
.\venv\Scripts\activate

# (Si sous Mac/Linux, utiliser : source venv/bin/activate)

# Installer les dépendances
pip install -r requirements.txt
```

### 3. Configuration locale
1. Copier le fichier `backend/.env.example` et le renommer en `backend/.env`.
2. Ouvrir le fichier `.env` et remplir les informations de connexion à ta base de données locale (PostgreSQL).

### 4. Lancer le serveur
Toujours dans le dossier `backend` avec l'environnement virtuel activé :

```bash
# Appliquer les migrations de la base de données
# (active aussi l'extension PostGIS et crée les index géographiques)
python manage.py migrate

# Lancer le serveur de développement
python manage.py runserver
```
L'API sera accessible sur `http://127.0.0.1:8000/`.
