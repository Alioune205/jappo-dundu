# Messages vocaux en wolof : textes enregistrés

Pour les donneurs qui ne lisent pas, un bouton 🔊 lit l'alerte ou l'aptitude en
wolof. L'application enchaîne de courts enregistrements :

- **alerte** : urgence → hôpital ou centre → groupe demandé → action ;
- **« Vous pouvez donner »** (écran d'accueil) : une phrase selon la situation,
  puis l'explication de cet encadré (texte long, un seul fichier) ;
- **assistant vocal** : voir la dernière partie.

Les 42 enregistrements de ce dossier ont été générés avec ElevenLabs le
16/12/2026 (voix « woof »), à partir des textes ci-dessous. Il n'en manque
aucun.

## Le style

Wolof de tous les jours, que tout Sénégalais comprend : on parle au donneur
comme en face à face, en phrases courtes. Les mots que tout le monde dit en
français restent en français (urgence, hôpital, groupe, bouton, application,
carte d'identité, santé). Les nombres sont écrits en wolof pour que la voix
les dise en wolof.

## Changer ou refaire un message

1. Collez dans ElevenLabs **seulement le texte** de la ligne voulue. Pour
   « Fann », écrivez « Faan » : sinon la voix dit un « a » trop court.
2. Téléchargez le MP3 et nommez-le comme dans la colonne « Fichier » (ex.
   `groupe_O_negatif.mp3`).
3. Remplacez le fichier dans ce dossier (`mobile/assets/audio/wo/`).
4. Dans `mobile/`, lancez `npm run audio:wolof`.

Format **MP3 ou M4A** (pas les notes vocales WhatsApp, en OGG/Opus, que
l'iPhone ne lit pas). Un hôpital sans enregistrement de son nom est sauté : le
message reste complet et le nom s'affiche toujours à l'écran.

## Alerte

Exemple d'alerte assemblée : « Salaam aleekum ! Urgence bu metti la. Ñu ngi
soxla deret léegi léegi. » + « Hôpital Fann moo ko soxla. » + « Ñu ngi wut
deret groupe A positif. » + « Su nga mënee joxe, bësal bouton bu xonq bi.
Jërëjëf ! »

| Fichier | Texte wolof | Sens en français | Quand il est lu |
|---|---|---|---|
| `critique` | Salaam aleekum ! Urgence bu metti la. Ñu ngi soxla deret léegi léegi. | Bonjour ! C'est une urgence grave. On a besoin de sang tout de suite. | Demande critique |
| `urgent` | Salaam aleekum ! Ñu ngi soxla deret, dafa jamp. | Bonjour ! On a besoin de sang, c'est pressé. | Demande urgente |
| `normal` | Salaam aleekum ! Ñu ngi soxla deret. | Bonjour ! On a besoin de sang. | Demande normale |
| `hopital_fann` | Hôpital Fann moo ko soxla. | C'est l'hôpital Fann qui en a besoin. | CHU de Fann |
| `hopital_principal` | Hôpital Principal bu Dakar moo ko soxla. | C'est l'Hôpital Principal de Dakar qui en a besoin. | Hôpital Principal de Dakar |
| `hopital_dalal_jamm` | Hôpital Dalal Jamm, ca Guédiawaye, moo ko soxla. | C'est l'hôpital Dalal Jamm, à Guédiawaye. | Hôpital Dalal Jamm |
| `hopital_idrissa_pouye` | Hôpital Idrissa Pouye, CTO bu Grand Yoff, moo ko soxla. | C'est l'hôpital Idrissa Pouye, le CTO de Grand Yoff. | Hôpital Général Idrissa Pouye |
| `hopital_pikine` | Hôpital Pikine moo ko soxla. | C'est l'hôpital de Pikine. | Centre Hospitalier National de Pikine |
| `cnts` | CNTS bi moo ko soxla. | C'est le CNTS qui en a besoin. | Centre National de Transfusion Sanguine |
| `groupe_A_positif` | Ñu ngi wut deret groupe A positif. | On cherche du sang du groupe A positif. | Groupe A+ |
| `groupe_A_negatif` | Ñu ngi wut deret groupe A négatif. | On cherche du sang du groupe A négatif. | Groupe A− |
| `groupe_B_positif` | Ñu ngi wut deret groupe B positif. | On cherche du sang du groupe B positif. | Groupe B+ |
| `groupe_B_negatif` | Ñu ngi wut deret groupe B négatif. | On cherche du sang du groupe B négatif. | Groupe B− |
| `groupe_AB_positif` | Ñu ngi wut deret groupe AB positif. | On cherche du sang du groupe AB positif. | Groupe AB+ |
| `groupe_AB_negatif` | Ñu ngi wut deret groupe AB négatif. | On cherche du sang du groupe AB négatif. | Groupe AB− |
| `groupe_O_positif` | Ñu ngi wut deret groupe O positif. | On cherche du sang du groupe O positif. | Groupe O+ |
| `groupe_O_negatif` | Ñu ngi wut deret groupe O négatif. | On cherche du sang du groupe O négatif. | Groupe O− |
| `action` | Su nga mënee joxe, bësal bouton bu xonq bi. Jërëjëf ! | Si vous pouvez donner, appuyez sur le bouton rouge. Merci ! | Fin de chaque alerte |

## Encadré « Vous pouvez donner »

| Fichier | Texte wolof | Sens en français | Quand il est lu |
|---|---|---|---|
| `peut_donner` | Mën nga joxe deret léegi ! Sa deret mën na dimbali ñetti nit ñu feebar. | Vous pouvez donner maintenant ! Votre sang peut aider trois malades. | Donneur apte |
| `recuperation` | Léegi, war nga xaar tuuti laata ngay joxaat. Sa yaram mu ngi noppalu. Bu waxtu wi jotee, application bi dina la ko wax. | Pour l'instant, attendez un peu avant de redonner. Votre corps se repose. Quand ce sera le moment, l'application vous le dira. | Délai depuis le dernier don |
| `indisponible` | Wax nga ne léegi mënuloo joxe. Su nga bëggee joxaat, demal ci sa profil, bësal « Disponible pour donner ». | Vous avez dit ne pas pouvoir donner en ce moment. Pour redonner, allez dans votre profil et appuyez sur « Disponible pour donner ». | Donneur indisponible |
| `age_min` | Danga ndaw ci joxe deret. War nga am fukk ak juróom ñetti at. Bu nga ko matee, mën nga joxe. | Vous êtes trop jeune pour donner. Il faut avoir 18 ans. Quand vous les aurez, vous pourrez donner. | Moins de 18 ans |
| `age_max` | Bu nga weesoo juróom benn fukki at, mënatoo joxe deret. Loolu ngir aar sa santé la. | Après 60 ans, on ne peut plus donner. C'est pour protéger votre santé. | Plus de 60 ans |
| `poids` | Ngir joxe deret, war nga diis juróom fukki kilo walla lu ko ëpp. | Pour donner, il faut peser 50 kilos ou plus. | Moins de 50 kg |
| `plafond_annuel` | Jërëjëf ! Ci at mii, joxe nga deret lu doy. Noppalul léegi. Bu nga mënee joxaat, application bi dina la ko wax. | Merci ! Cette année, vous avez assez donné. Reposez-vous. Quand vous pourrez redonner, l'application vous le dira. | Plafond de dons sur un an |

### Explication (`explication_don`, un seul fichier)

Lue après la phrase ci-dessus. Chacune des deux suffit au bouton : sans
l'explication, seule la phrase est lue ; sans la phrase, seule l'explication.
La phrase dit déjà si l'on peut donner : l'explication ne décrit donc pas
l'écran, seulement les règles et les conseils.

```
Salaam aleekum ! Maa ngi lay wax ni mu doxe.
Fii, application bi dafay wax ndax mën nga joxe deret léegi, walla déet.
Ngir joxe deret, war nga am fukk ak juróom ñetti at, ba juróom benn fukki at.
War nga tamit diis juróom fukki kilo, walla lu ko ëpp.
Bu nga joxee deret, sa yaram dafay soxla noppalu.
Góor ñi, ñetti weer lañuy xaar laata ñuy joxaat.
Jigéen ñi, ñeenti weer lañuy xaar.
Ci benn at, góor mën na joxe ba ñeenti yoon. Jigéen, ba ñetti yoon.
Bu waxtu wi jotee, application bi dina la ko wax.
Bés bi ngay joxe, lekkal bu baax, naanal ndox mu bari, te yóbbul sa carte d'identité.
Ca centre ba, doktoor dina la seet laata ngay joxe.
Benn joxe rekk mën na dimbali ñetti nit ñu feebar. Jërëjëf !
```

En français : je vous explique comment ça marche. Ici, l'application dit si
vous pouvez donner maintenant ou non. Il faut avoir de 18 à 60 ans et peser au
moins 50 kilos. Après un don, le corps a besoin de se reposer : les hommes
attendent 3 mois, les femmes 4 mois. En un an, un homme peut donner jusqu'à
4 fois, une femme jusqu'à 3 fois. L'application vous dira quand ce sera le
moment. Le jour du don : bien manger, boire beaucoup d'eau, prendre sa carte
d'identité. Au centre, un médecin vous examine avant le don. Un seul don peut
aider trois malades. Merci !

Les règles citées sont celles du CNTS appliquées par la plateforme
(`backend/sang/eligibility.py`). Si elles changent, changez aussi ces textes
et refaites les enregistrements concernés.

## Assistant vocal (« Laaj ma ci wolof »)

Écran ouvert par le bouton rond de l'accueil : quatre questions (Où donner ?
Puis-je donner ? Me préparer, Alertes), posées au micro ou en touchant une
image. « Puis-je donner ? » et « Alertes » réutilisent les phrases ci-dessus. Une question n'apparaît que si
sa réponse est enregistrée : « Où donner ? » attend `centre_proche_autre`,
« Me préparer » attend `assistant_preparation`.

| Fichier | Texte wolof | Sens en français | Quand il est lu |
|---|---|---|---|
| `assistant_accueil` | Salaam aleekum ! Lan nga bëgg xam ? Bësal benn ci image yi, ma tontu la ci wolof. | Bonjour ! Que voulez-vous savoir ? Touchez une image, je vous réponds en wolof. | Ouverture de l'assistant |
| `centre_proche_fann` | Centre bi la gën a jege, mooy hôpital Fann. | Le centre le plus proche, c'est l'hôpital Fann. | Où donner ? |
| `centre_proche_principal` | Centre bi la gën a jege, mooy hôpital Principal bu Dakar. | … l'Hôpital Principal de Dakar. | Où donner ? |
| `centre_proche_dalal_jamm` | Centre bi la gën a jege, mooy hôpital Dalal Jamm, ca Guédiawaye. | … l'hôpital Dalal Jamm, à Guédiawaye. | Où donner ? |
| `centre_proche_idrissa_pouye` | Centre bi la gën a jege, mooy hôpital Idrissa Pouye, ex CTO bu Grand Yoff. | … l'hôpital Idrissa Pouye, l'ancien CTO de Grand Yoff. | Où donner ? |
| `centre_proche_pikine` | Centre bi la gën a jege, mooy hôpital Pikine. | … l'hôpital de Pikine. | Où donner ? |
| `centre_proche_cnts` | Centre bi la gën a jege, mooy CNTS bi. | … le CNTS. | Où donner ? |
| `centre_proche_autre` | Centre bi la gën a jege, mu ngi ci écran bi. | Le centre le plus proche est affiché à l'écran. | Où donner ? (autre centre, ou nom pas encore enregistré) |
| `assistant_itineraire` | Bësal bouton bu xonq bi, application bi dina la won yoon wi. | Appuyez sur le bouton rouge, l'application vous montrera le chemin. | Après le nom du centre |
| `assistant_localisation` | Ngir ma won la centre yi la gën a jege, dama wara xam fi nga nekk. Bësal bouton bu xonq bi, te bësal « Autoriser ». | Pour vous montrer les centres proches, je dois savoir où vous êtes. Appuyez sur le bouton rouge, puis sur « Autoriser ». | Position inconnue |
| `assistant_preparation` | Laata ngay joxe deret, lekkal bu baax, naanal ndox mu bari, te yóbbul sa carte d'identité. Ca centre ba, doktoor dina la seet laata ngay joxe. | Avant de donner : mangez bien, buvez beaucoup d'eau, prenez votre carte d'identité. Au centre, un médecin vous examinera avant le don. | Me préparer |
| `assistant_aucune_alerte` | Léegi, amul benn alerte. Bu ñu soxlaa deret, dinañu la ko wax ci saa si. | Pas d'alerte pour l'instant. Si on a besoin de sang, on vous le dira tout de suite. | Alertes (aucune) |

Cinq textes parlent du rouge : « bouton bu xonq bi » (`action`,
`assistant_itineraire`, `assistant_localisation`, `assistant_consentement`) et
« micro bu xonq bi » (`assistant_accueil_micro`). Si la couleur des boutons
change, il faut les refaire.

### Micro

Le donneur maintient le micro rouge, pose sa question (wolof ou français) et
relâche. Sa voix est transcrite par ElevenLabs. Pour les quatre questions de
base posées en wolof, la réponse est l'enregistrement habituel ; pour les
questions fréquentes, c'est leur enregistrement (voir « Réponses fréquentes »
plus bas) ; les autres réponses sont rédigées par l'IA du serveur et dites par la voix « woof »
générée à la demande (`backend/assistant/speech.py`), sans fichier dans ce
dossier. Le micro n'apparaît que si `ELEVENLABS_API_KEY` est renseignée dans
`backend/.env`.

| Fichier | Texte wolof | Sens en français | Quand il est lu |
|---|---|---|---|
| `assistant_accueil_micro` | Salaam aleekum ! Lan nga bëgg xam ? Téyeel micro bu xonq bi, wax sa laaj, te bu nga noppee, bàyyi ko. Walla nga bësal benn ci image yi. | Bonjour ! Que voulez-vous savoir ? Maintenez le micro rouge, posez votre question, et quand vous avez fini, relâchez-le. Ou touchez une des images. | Ouverture de l'assistant quand le micro est là (à la place de `assistant_accueil`) |
| `assistant_consentement` | Mën nga ma laaj ci sa baat. Ngir ma dégg sa laaj, dinañu yónne sa baat, soppi ko mbind. Ngir ma tontu la, dinaa xool sa tur ak centre yi la jege. Jappo Dundu du téye sa baat. Mën naa fàttaliku centre bi nga bëgg walla bis yi nga am jot, waaye duma fàttaliku dara ci sa wérgu yaram. Bu la neexee, bësal bouton bu xonq bi. | Vous pouvez me poser votre question à voix haute. Pour comprendre votre question, votre voix sera envoyée et transformée en texte. Pour vous répondre, je regarderai votre prénom et les centres proches. Jappo Dundu ne garde pas votre voix. Je peux retenir le centre que vous préférez ou les jours où vous êtes libre, mais rien sur votre santé. Si vous êtes d'accord, appuyez sur le bouton rouge. | Premier appui sur le micro (bouton 🔊 de la demande d'accord) |
| `assistant_pas_compris` | Baal ma, dégguma la bu baax. Téyeel micro bi te waxaat, walla bësal benn ci image yi. | Pardon, je ne vous ai pas bien compris. Maintenez le micro et répétez, ou touchez une des images. | Question non reconnue |
| `assistant_indisponible` | Léegi, mënuma dégg sa baat. Bësal benn ci image yi. | Je ne peux pas entendre votre voix pour l'instant. Touchez une des images. | Pas de connexion, micro ou service en panne |

Questions reconnues (exemples) : « Fan laa mën a joxe deret ? », « Ana
centre bi gën a jege ? » (où donner) ; « Ndax mën naa joxe tey ? », « Kañ laa
mën a joxaat ? » (puis-je donner) ; « Naka laay waajalu ? », « Lan laa wara
def laata may joxe ? » (me préparer) ; « Am na ku soxla deret ? », « Ana
alerte yi ? » (alertes). Pour essayer de vrais vocaux sans l'application :
`python manage.py tester_assistant_vocal dossier/des/vocaux/` (dans `backend/`).

### Réponses fréquentes (réponse rapide)

Les questions que les donneurs posent le plus souvent ont une réponse relue
par l'équipe et enregistrée : quand le serveur reconnaît la question par
mots-clés, l'application lit l'enregistrement aussitôt, sans attendre l'IA ni
une voix générée. Les textes wolof et français, et les mots-clés, sont dans
`backend/assistant/faq.py` (un seul endroit : le texte s'affiche pendant que
la voix le dit). Pour changer une réponse, changer son texte dans `faq.py`
puis refaire son MP3 avec le même texte.

Fichiers : `assistant_duree`, `assistant_douleur`, `assistant_manger_avant`,
`assistant_apres_don`, `assistant_fatigue`, `assistant_quantite`,
`assistant_utilite`, `assistant_paiement`, `assistant_maladie_don`,
`assistant_frequence`, `assistant_delai`, `assistant_conditions`,
`assistant_groupe_inconnu`, `assistant_accompagnant`, `assistant_cnts`,
`assistant_palu`, `assistant_medicaments`, `assistant_enceinte`,
`assistant_regles`, `assistant_tatouage`, `assistant_tension`,
`assistant_malaise`, `assistant_docteur`, `assistant_alerte`,
`assistant_appeler`, `assistant_merci`, `assistant_salut`,
`assistant_allaitement`, `assistant_jeune`, `assistant_peur_aiguille`.

Les trois derniers (25/12/2026) ont été générés par l'API ElevenLabs avec la
clé du backend : voix `ELEVENLABS_VOICE_ID`, mêmes réglages que ci-dessous.

Nouvelle réponse dont le MP3 n'est pas encore prêt : l'ajouter à
`A_ENREGISTRER` (`backend/assistant/test_faq.py`) ; la voix générée par le
serveur la dit en attendant. Une fois le MP3 ajouté, lancer
`npm run audio:wolof` et retirer son nom de `A_ENREGISTRER`.

Hors sujet : quand l'IA juge que la question ne parle pas du don de sang,
l'assistant dit cette phrase enregistrée (texte dans `faq.py`, `OFF_TOPIC`)
au lieu d'un refus rédigé par l'IA.

| Fichier | Wolof | Français |
|---|---|---|
| `assistant_hors_sujet` | Jéggalu, ci mbirum maye deret rekk laa lay mën a dimbali. | Désolé, je peux vous aider seulement pour le don de sang. |

Voix « woof », modèle Eleven v4, stabilité 50 %, similarité 75 %, MP3
44,1 kHz 128 kbps. « Le don » se dit « maye » (« benn maye », « sa maye bu
jëkk ») ; le verbe reste « joxe ». Après avoir ajouté un fichier :
`npm run audio:wolof`. Une nouvelle réponse fréquente s'ajoute aussi dans
`faq.py` et dans `FREQUENT_CLIPS` (`src/features/voice/keys.ts`).
