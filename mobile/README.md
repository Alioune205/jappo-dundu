# Jappo Dundu — application mobile des donneurs

Application **Expo / React Native** des citoyens donneurs de sang : alertes des
hôpitaux proches compatibles avec leur groupe, réponse en un geste, historique
des dons.

Responsable du domaine : **Pape Alioune Sene** (application mobile).

| | |
|---|---|
| Expo SDK 57, React Native 0.86, React 19 | `expo-router` (routes typées, dossier `src/app`) |
| Reanimated 4 + Worklets | animations sur le thread UI |
| TanStack Query | cache, rafraîchissement, mises à jour optimistes |
| AsyncStorage | cache hors ligne, onboarding vu |
| SecureStore | jeton de rafraîchissement (Keychain / Keystore) |
| expo-location | position au premier plan uniquement |
| expo-notifications | push Expo → FCM (Android) / APNs (iOS) |

## Démarrer

```bash
cd mobile
npm ci                      # versions exactes du package-lock.json
cp .env.example .env        # puis renseigner EXPO_PUBLIC_API_URL
npx expo start              # QR code → Expo Go, ou touche « a » / « i » / « w »
```

Le fichier `.npmrc` active `legacy-peer-deps` : sans lui, npm 11 refuse
`npm ci`. Deux bibliothèques (react-native-worklets, react-native-drawer-layout)
déclarent des dépendances « pairs » que le projet n'utilise pas. Après une mise
à jour d'Expo, `npx expo install --check` doit répondre « Dependencies are up
to date ».

`EXPO_PUBLIC_API_URL` est l'adresse du backend **vue depuis le téléphone** :
l'IP locale du PC (`http://192.168.1.20:8000`), `http://10.0.2.2:8000` depuis
l'émulateur Android. Le backend doit alors écouter sur toutes les interfaces et
accepter cette adresse :

```bash
# backend/.env : ALLOWED_HOSTS=localhost,127.0.0.1,192.168.1.20
python manage.py runserver 0.0.0.0:8000
```

La variable est lue **à la compilation** : après l'avoir changée, relancer
`npx expo start --clear`.

Compte de démonstration (`seed_demo_data.py`) : `awa.ndiaye` / `Password123!`.

## Scripts

| Commande | Rôle |
|---|---|
| `npm test` | tests Jest (jest-expo + Testing Library) |
| `npm run typecheck` | TypeScript strict |
| `npm run lint` | ESLint (config Expo, règles React Compiler) |
| `npx expo export --platform web` | version web statique (prévisualisation) |
| `npm run audio:wolof` | prend en compte les enregistrements wolof de `assets/audio/wo/` |

## Parcours

1. **Splash → Onboarding** (premier lancement) : trois affiches, « L'APPEL »,
   « LE DON » et « LE MERCI » (visuels de l'équipe, voir
   `assets/onboarding/CREDITS.md`). La personne détourée passe devant le grand
   titre. « Commencer » mène à l'inscription.
2. **Auth** : connexion par **numéro de téléphone** (ou identifiant), par Google ou
   Apple (iOS) ; **mot de passe oublié** par code SMS à 6 chiffres ;
   inscription en trois étapes, au même style que la connexion : coordonnées,
   groupe sanguin (« Je ne sais pas » accepté : le compte existe, mais aucune
   demande n'arrive avant que le groupe soit renseigné), puis mot de passe
   (`POST /api/users/register/`, l'identifiant technique est le numéro, région
   Dakar), conditions et confidentialité expliquées en clair. Après une
   première connexion sociale, le téléphone est demandé (`/complete-profile`).
3. **Profil donneur** (`/donor-setup`, étape 2 sur 2) : groupe sanguin, sexe, dates, disponibilité ;
   position et alertes push demandées en contexte. Obligatoire avant l'espace
   donneur, modifiable ensuite depuis Profil.
4. **Onglets** (Accueil, Ma carte, Alertes, Centres, avec au milieu de la
   barre le bouton surélevé « Jappo IA » de l'assistant) :
   - **Ma carte** : nom, numéro de carte, groupe sanguin et QR code à présenter au centre ;
     « Agrandir le code » l'affiche en plein écran sur fond blanc, le « ? » explique la carte ;
   - **Alertes** : demandes compatibles autour du donneur (`GET /api/sang/requests/nearby/`),
     en temps réel. La plus pressante est en tête (photo, « Besoin de sang », groupe et
     échéance, distance) avec « Je peux venir » / « Pas cette fois »
     (`POST /api/sang/requests/<id>/respond/`) ; les autres suivent dans « Autres appels ».
     Une fois engagé : itinéraire, appel et désistement dans le détail. L'interrupteur
     en haut à droite rend le donneur disponible ou non ;
   - **Centres** : carte plein écran (MapLibre GL JS et tuiles OpenFreeMap, sans clé,
     dans une WebView sur le téléphone et un iframe dans le navigateur) avec les
     banques de sang en rouge, les hôpitaux en bleu nuit, les collectes (filtre
     « Tous ») et le point bleu de la position du téléphone. La fiche du bas montre le
     centre choisi : appel et itinéraire. La recherche cherche par nom ou quartier ;
     l'icône liste ouvre la liste avec les filtres, qui remplace aussi la carte hors ligne ;
   - **Historique** (ligne « Mes dons » de l'accueil) : nombre de dons depuis le premier,
     puis dons et réponses aux appels par année, filtrables. Toucher une ligne montre le
     centre, l'itinéraire et l'appel ;
   - **Profil** (avatar de l'accueil) : disponibilité, position, alertes push, déconnexion.

## Temps réel, push et hors ligne

- **Flux WebSocket** `/ws/alerts/` ouvert avec un ticket à usage unique
  (`POST /api/realtime/ticket/`, le JWT ne passe jamais dans l'URL). Une alerte
  relance la lecture de la liste. Reconnexion 1 s → 30 s, coupure en arrière-plan,
  sondage d'une minute tant que le flux est coupé.
- **Push** : à la création d'une demande, le backend notifie les donneurs
  compatibles à portée (`backend/push/`). Le téléphone enregistre son jeton
  Expo (`POST /api/push/devices/`) et le désactive à la déconnexion. Toucher la
  notification ouvre la demande.
- **Hors ligne** : profil, alertes et historique sont gardés dans AsyncStorage
  (7 jours au plus, effacés à la déconnexion ou au changement de compte). Sans
  réseau au démarrage, une session valide ouvre l'application sur ces données.

## Messages vocaux en wolof

Pour les donneurs qui ne lisent pas, un bouton 🔊 (« Écouter en wolof ») lit :

- **une alerte** (bandeau rouge de l'alerte plein écran et chaque demande de
  l'écran Alertes) : gravité, hôpital, groupe demandé, puis « appuyez sur le
  bouton rouge » ;
- **l'aptitude** (ligne « Votre corps récupère » de l'accueil, affichée quand le
  donneur ne peut pas encore donner) : une phrase
  selon la situation (apte, délai en cours, indisponible, âge, poids, plafond
  annuel), la raison principale dans l'ordre du serveur, puis l'explication de
  l'encadré (règles du don, préparation, carte, centres) si elle est enregistrée.

Les messages sont des enregistrements intégrés à l'application : ils
marchent hors ligne, sans clé d'API (les téléphones n'ont pas de voix wolof).
Les 25 phrases courtes, le texte d'explication, leur nom de fichier et la marche à suivre sont dans
`assets/audio/wo/TEXTES_A_ENREGISTRER.md` ; après avoir déposé les fichiers
(MP3 ou M4A), `npm run audio:wolof` les référence dans
`src/features/voice/clips.ts`. Un morceau absent est sauté (nom d'un hôpital,
phrase d'aptitude, explication) ; une alerte sans la gravité ou le groupe n'a
pas de bouton, l'encadré d'aptitude en a un dès que sa phrase ou l'explication
est enregistrée.

Lecture : `expo-audio` (un seul lecteur, morceaux enchaînés, un message à la
fois ; plugin configuré avec le micro de l'assistant, sans lecture en
arrière-plan).

### Assistant vocal

Le bouton « Jappo IA », au centre de la barre d'onglets, ouvre `/assistant` :
une conversation avec l'assistant. Le donneur pose sa question au micro (wolof
ou français), touche une des quatre images ou une suggestion ; la réponse est
dite dans sa langue et l'action utile s'affiche (itinéraire, alerte…).

Quatre questions de base répondent sans IA, avec les enregistrements wolof :

| Question | Données | Réponse lue | À l'écran |
|---|---|---|---|
| Où donner ? | centre le plus proche (`/api/facilities/nearest/`, même origine que Centres) | nom du centre, puis « bouton rouge = chemin » | Itinéraire, Appeler, tous les centres |
| Puis-je donner ? | aptitude du profil (règles CNTS du serveur) | phrase d'aptitude | état, prochaine date ; « Où donner ? » si apte |
| Me préparer | aucune | conseils avant le don | la liste des conseils |
| Alertes | demandes proches, la plus grave d'abord (hors déclinées) | l'alerte, ou « aucune alerte » | Voir l'alerte |

Ces réponses ne sont jamais inventées : données de l'application et phrases
enregistrées seulement (`src/features/assistant/answers.ts`). Une question
n'apparaît que si sa voix est enregistrée, et le bouton de la barre dès
qu'une question est disponible. La réponse est relue seulement quand elle
change (autre centre, nouvelle alerte), pas à chaque rafraîchissement.

Les questions fréquentes posées en wolof (durée du don, douleur, tatouage…)
ont une réponse rapide, enregistrée (voir plus bas). Toute autre question
(« jusqu'à quelle heure c'est ouvert ? », « et demain ? ») part à l'IA du serveur, Gemini (Grok en
secours, `backend/assistant/donor_assistant.py`). Elle répond avec les données
du donneur (aptitude, prochain don, centres et alertes proches, règles du
CNTS), sans rien inventer ; pour sa santé, elle renvoie au docteur du centre.
Sa réponse :

- est écrite en wolof et en français, et dite dans la langue du donneur avec
  la voix « woof » des enregistrements (ElevenLabs, si `ELEVENLABS_VOICE_ID`
  est renseignée ; sinon elle s'affiche sans voix). La voix commence en une
  seconde environ : le serveur la relaie pendant qu'ElevenLabs la produit
  (`ELEVENLABS_TTS_STREAM`), puis la garde pour une réécoute. Si Gemini tarde
  plus de trois secondes, le modèle de secours part aussi et la première
  réponse l'emporte (`ASSISTANT_DONOR_HEDGE_SECONDS`) ;
- montre la carte utile (centre, aptitude, préparation, alerte) ; la carte
  du centre montre celui dont parle la réponse (le centre préféré du
  donneur, par exemple), choisi parmi les centres proches, sinon le plus proche ;
- propose deux ou trois questions à poser ensuite (« Vous pouvez demander ») :
  les toucher les envoie à l'IA.

Une question de base posée en wolof garde son enregistrement : l'IA le
signale, et l'application lit la voix relue par l'équipe. Sans clé IA, la
question parlée est reconnue par mots-clés parmi les quatre questions.

Réponse rapide : 27 questions fréquentes posées en wolof (durée du don,
douleur, manger avant, fatigue, paiement, délai entre deux dons, palu,
grossesse, tatouage, tension, salut, merci…) sont reconnues par mots-clés sur
le serveur (`backend/assistant/faq.py`), sans appeler l'IA. Le serveur renvoie
le texte relu par l'équipe et le nom de son enregistrement (`reponse.clip`,
par exemple `assistant_douleur`) ; l'application lit
`assets/audio/wo/<clip>.mp3` au lieu d'attendre une voix générée : la réponse
arrive en un peu plus d'une seconde au lieu de sept à dix. En cas de doute
(aucun mot-clé, ou deux réponses possibles), la question part à l'IA. Les
mots-clés suivent ce qu'ElevenLabs Scribe écrit vraiment (« dereet »,
« xose » pour joxe, « cmts ») ; pour les essayer :
`python manage.py tester_assistant_vocal --texte "…"` ou un dossier de vocaux.

Les quatre questions de base dites simplement en wolof (« Fan laa mën a joxe
deret ? », « Kañ laa mën a joxaat ? »…) reçoivent aussi tout de suite la
réponse enregistrée de l'application, sans l'IA. Un mot de plus (un jour, un
lieu, un centre, « lu tax ») et la question part à l'IA ; de même pour « où
donner ? » quand l'assistant connaît le centre préféré du donneur, et pour
« puis-je donner ? » au milieu d'une conversation. L'IA ne rédige plus ni
refus ni demande de répéter : hors du don de sang, l'application lit
`assistant_hors_sujet` ; question incompréhensible, `assistant_pas_compris`.
Chaque modèle d'IA a six secondes au plus pour répondre
(`ASSISTANT_DONOR_TIMEOUT_SECONDS`). IA en panne : seule une question de base
dite simplement (en wolof ou en français) reçoit sa carte, les autres
reçoivent « pas compris » (un seul mot-clé ne suffit plus : « Qui sera le
prochain président ? » n'est pas « Quand puis-je redonner ? »).

La conversation reste sur le téléphone (`src/features/assistant/conversation.ts`)
et s'efface en quittant l'écran ou avec « Nouvelle » ; ses six derniers
échanges partent avec chaque question, pour que l'IA suive (« et demain ? »).

Mémoire de l'assistant : quand le donneur dit une préférence durable (« je
préfère le CNTS », « je suis libre le samedi », « je viens en bus »), l'IA la
résume en une phrase et le serveur la garde (dix au plus, `backend/assistant/memory.py`) ;
elle repart avec les questions suivantes, même après « Nouvelle ». Rien sur la
santé, les autres personnes ou ce que l'application sait déjà. Sous la
réponse, une ligne « Retenu : … » le signale. Le bouton ✦ en haut de
l'assistant ouvre `/assistant-memoire` (« Ce que l'assistant retient ») : la
liste, avec effacement d'une préférence ou de toutes, et un interrupteur pour
couper la mémoire (ce qui efface tout). API : `GET|PATCH|DELETE
/api/assistant/voix/memoire/` et `DELETE /api/assistant/voix/memoire/<id>/`.

À l'ouverture, une des images porte « Pour vous » selon la situation du
donneur (`featuredQuestion`) : alerte grave proche s'il est apte, sinon « Où
donner ? » ; « Puis-je donner ? » s'il ne l'est pas encore.

L'écran se lit comme une messagerie : la question du donneur dans une bulle
sombre à droite, la réponse de l'assistant dans une bulle blanche à gauche
(phrase dans la langue du donneur, traduction, bouton 🔊 et barres de son
pendant la lecture), puis les suggestions et les autres questions.

Micro (`src/features/assistant/VoiceAsk.tsx`), fixé en bas de l'écran :

- maintenir le bouton rouge enregistre, le relâcher envoie (un simple toucher
  écoute jusqu'au toucher suivant ; arrêt automatique à 15 s, avec une jauge) ;
- l'enregistrement part à `POST /api/assistant/voix/` avec la conversation et
  la position du téléphone ; le serveur le fait transcrire par ElevenLabs
  Scribe (wolof et français), puis répond (IA, ou mots-clés sans IA) ; il ne
  garde pas l'audio ;
- au premier appui, le donneur donne son accord (sa voix part chez
  ElevenLabs, sa question chez l'IA avec son prénom, son aptitude et les
  centres proches ; l'assistant peut retenir ses préférences), puis le
  téléphone demande l'autorisation du micro ;
  l'accord est oublié à la déconnexion ;
- la phrase entendue s'affiche avec la question comprise ; question non
  reconnue ou panne : message et voix « pas compris » ou « indisponible »,
  les images restent là ;
- le micro n'apparaît que si le serveur a une clé (`GET /api/assistant/voix/`
  renvoie `enabled`, avec `ia` et `voix`) : `ELEVENLABS_API_KEY` dans
  `backend/.env` ; l'IA demande `GEMINI_API_KEY` (ou `GROK_API_KEY`), la voix
  des réponses `ELEVENLABS_VOICE_ID` (voir `backend/.env.example`).

L'autorisation du micro est déclarée dans `app.json` (plugin `expo-audio`) :
Expo Go l'a déjà, mais un build installé (APK, build de développement) doit
être refait pour l'obtenir.

## Mot de passe oublié

Le code part par SMS (`backend/identity/README.md`). En développement, le
backend écrit le SMS dans sa console (`manage.py runserver`) : on y lit le code.
En production : `SMS_BACKEND=orange` et les identifiants de l'API SMS d'Orange Sénégal.

## Connexion Google et Apple : mise en place

Le téléphone obtient un jeton auprès du fournisseur ; le backend le vérifie
(`backend/identity/social.py`). Il faut créer les identifiants chez chaque
fournisseur, puis les renseigner des deux côtés :

| Fournisseur | Console | Mobile (`mobile/.env`) | Backend (`backend/.env`) |
|---|---|---|---|
| Google | Google Cloud → API et services → Identifiants : un client OAuth **Android** (package `sn.jappodundu.donneurs` + empreinte SHA-1 du build), **iOS** (bundle `sn.jappodundu.donneurs`) et **Web** | `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID`, `…_IOS_…`, `…_WEB_…` | `GOOGLE_CLIENT_IDS` = les trois, séparés par des virgules |
| Apple (iOS) | Apple Developer → identifiant `sn.jappodundu.donneurs` avec « Sign in with Apple » | rien (`usesAppleSignIn` déjà dans `app.json`) | `APPLE_AUDIENCES` (défaut : le bundle ; ajouter `host.exp.Exponent` pour Expo Go) |

Comme les push, Google exige un *development build* sur
téléphone (`expo-dev-client` et `eas.json` sont en place) :

1. `eas login`, puis `eas build --profile development --platform android`
   (installer l'APK obtenu sur le téléphone) ;
2. `eas credentials -p android` donne l'empreinte **SHA-1** à déclarer dans
   le client OAuth Android de Google (cocher aussi « Activer le schéma d'URI
   personnalisé » dans ses paramètres avancés) ;
3. `npx expo start --dev-client` sur le PC, puis ouvrir le projet depuis l'app.

`.easignore` envoie `mobile/.env` au build EAS (valeurs publiques seulement :
adresse de l'API, identifiants OAuth clients). Pour qu'un téléphone du même Wi-Fi
joigne l'API de développement : `WEB_BIND=0.0.0.0` et l'IP du PC dans
`ALLOWED_HOSTS` (`backend/.env`), cette même IP dans `EXPO_PUBLIC_API_URL`,
et les ports 8000 et 8081 autorisés par le pare-feu (réseau privé). Sans identifiants, les boutons
ne s'affichent pas : un bouton visible est un bouton qui fonctionne.

Pour la version web, le client OAuth **Web** suffit. Dans la console, l'adresse exacte
de l'application, **sans barre finale**, va à la fois dans « Origines JavaScript
autorisées » et dans « URI de redirection autorisés » : `https://jappo-dundu.….workers.dev`
et `http://localhost:8081` pour le développement (sinon Google répond
`redirect_uri_mismatch`).

## Notifications push (FCM) : mise en place

Les push ne fonctionnent ni sur le web ni dans **Expo Go sur Android** : il faut
un *development build*.

1. Compte Expo et projet EAS : `npm i -g eas-cli && eas login && eas init`
   (ajoute `extra.eas.projectId` dans `app.json`, requis pour obtenir un jeton).
2. Firebase : créer un projet, une application Android `sn.jappodundu.donneurs`,
   télécharger `google-services.json` dans `mobile/` (ignoré par git) et ajouter
   dans `app.json` → `android.googleServicesFile: "./google-services.json"`.
3. Clé FCM v1 : Firebase → Paramètres → Comptes de service → nouvelle clé
   privée, puis `eas credentials` → Android → *Google Service Account Key for
   FCM V1* (la clé reste chez Expo, jamais dans le dépôt).
4. iOS : `eas credentials` génère la clé APNs (compte Apple Developer requis).
5. Build : `eas build --profile development --platform android`, ou
   `npx expo run:android` avec le SDK Android installé.

Côté backend : variables `PUSH_*` dans `backend/.env.example`.

## Organisation du code

```
src/
  app/                 routes expo-router
    (auth)/            connexion, inscription
    (app)/             espace connecté : donor-setup, (tabs)/alerts|history|profile
  components/          AuthShell, ScreenHeader, TabBar, SplashHandoff, ui/ (Button, Text, Sheet…)
  context/             AuthContext (session, cache), OnboardingContext
  features/            onboarding/, donor/, alerts/, history/
  lib/                 api, session, queries (QK), persist, location, push, realtime, dates, validation
  theme/               jetons (couleurs, typographie, espacements, mouvement)
  __tests__/           tests Jest
```

Conventions :

- couleurs et typographie : uniquement via `src/theme` (mêmes valeurs que le web) ;
- clés TanStack Query : uniquement via `QK` (`src/lib/queries.ts`) ;
- valeurs partagées Reanimated : écriture JS par `.set()`, lecture de `.value`
  directement dans le worklet de style ;
- animations d'entrée web : prédéfinies uniquement (voir `enter()` dans
  `AuthShell.tsx`, Reanimated web gère mal les valeurs initiales personnalisées) ;
- confidentialité : position arrondie à ~100 m avant tout envoi, jamais montrée
  aux hôpitaux ; jeton de rafraîchissement dans SecureStore, jamais dans AsyncStorage.
