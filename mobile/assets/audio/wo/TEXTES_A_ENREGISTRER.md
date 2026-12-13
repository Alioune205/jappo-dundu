# Messages vocaux en wolof : textes à enregistrer

Pour les donneurs qui ne lisent pas, un bouton 🔊 lit l'alerte ou l'aptitude en
wolof. L'application enchaîne de courts enregistrements :

- **alerte** : gravité → hôpital → groupe demandé → action ;
- **« Vous pouvez donner »** (écran d'accueil) : une phrase selon la situation.

> Les textes wolof ci-dessous sont une **proposition à faire relire** par un
> locuteur natif. Corrigez-les librement : seul le nom du fichier compte.

## Comment enregistrer

1. Faites lire chaque phrase par une IA qui parle wolof (Grok...) ou lisez-la
   vous-même, lentement et clairement.
2. Enregistrez **un fichier par phrase**. Le mieux : l'enregistrement d'écran
   avec le son interne, sur le téléphone qui parle (pas de bruit de pièce).
3. Format **MP3 ou M4A** (pas les notes vocales WhatsApp, en OGG/Opus, que
   l'iPhone ne lit pas).
4. Nommez chaque fichier comme dans la colonne « Fichier » (ex.
   `groupe_O_negatif.m4a`) et déposez-le dans ce dossier
   (`mobile/assets/audio/wo/`).
5. Dans `mobile/`, lancez `npm run audio:wolof` : les fichiers sont pris en
   compte et le bouton 🔊 apparaît dès que la gravité et le groupe d'une
   alerte sont enregistrés.

## Tout le texte d'un coup (à coller dans l'IA)

Lis à voix haute en wolof, lentement et clairement, chaque phrase numérotée,
en marquant une pause de deux secondes entre deux phrases, sans lire les
numéros :

1. Ndimbal ! Opitaal bi soxla na deret léegi léegi.
2. Opitaal bi soxla na deret ci lu gaaw.
3. Opitaal bi soxla na deret.
4. Opitaal bi mooy Fann.
5. Opitaal bi mooy Hôpital Principal.
6. Opitaal bi mooy Dalal Jamm.
7. Opitaal bi mooy Idrissa Pouye, ca Grand Yoff.
8. Opitaal bi mooy Pikine.
9. Mooy CNTS bi.
10. Deret bi ñu soxla, mooy A positif.
11. Deret bi ñu soxla, mooy A négatif.
12. Deret bi ñu soxla, mooy B positif.
13. Deret bi ñu soxla, mooy B négatif.
14. Deret bi ñu soxla, mooy AB positif.
15. Deret bi ñu soxla, mooy AB négatif.
16. Deret bi ñu soxla, mooy O positif.
17. Deret bi ñu soxla, mooy O négatif.
18. Su fekkee mën nga joxe, bësal ci butoŋ bu xonq bi.
19. Mën nga joxe deret léegi. Sa deret mën na dimbali ba ñetti jarag.
20. Sa yaram mu ngi noppalu, mënuloo joxe léegi. Dinañu la yëgal bu nga mënee joxaat.
21. Yaa wax ne amuloo jot léegi. Bu nga bëggee joxaat, soppil ko ci sa profil.
22. War nga am 18 at walla lu ko ëpp ngir joxe deret.
23. Ki ëpp 60 at mënul joxe deret.
24. War nga diis 50 kilo walla lu ko ëpp ngir joxe deret.
25. Joxe nga deret bu doy ci at mi. Dinañu la yëgal bu nga mënee joxaat.

Un seul long enregistrement de ces 25 phrases est possible : il faudra alors le
découper en 25 fichiers (outil `ffmpeg`, à installer sur le poste).

## Correspondance phrase → fichier

| N° | Fichier | Sens en français | Quand il est lu |
|---|---|---|---|
| 1 | `critique` | Au secours ! L'hôpital a besoin de sang tout de suite. | Alerte critique |
| 2 | `urgent` | L'hôpital a besoin de sang rapidement. | Alerte urgente |
| 3 | `normal` | L'hôpital a besoin de sang. | Alerte normale |
| 4 | `hopital_fann` | L'hôpital, c'est Fann. | CHU de Fann |
| 5 | `hopital_principal` | L'hôpital, c'est l'Hôpital Principal. | Hôpital Principal de Dakar |
| 6 | `hopital_dalal_jamm` | L'hôpital, c'est Dalal Jamm. | Hôpital Dalal Jamm |
| 7 | `hopital_idrissa_pouye` | L'hôpital, c'est Idrissa Pouye, à Grand Yoff. | Hôpital Général Idrissa Pouye |
| 8 | `hopital_pikine` | L'hôpital, c'est Pikine. | Centre Hospitalier National de Pikine |
| 9 | `cnts` | C'est le CNTS. | Centre National de Transfusion Sanguine |
| 10 | `groupe_A_positif` | Le sang demandé est A positif. | Groupe A+ |
| 11 | `groupe_A_negatif` | Le sang demandé est A négatif. | Groupe A− |
| 12 | `groupe_B_positif` | Le sang demandé est B positif. | Groupe B+ |
| 13 | `groupe_B_negatif` | Le sang demandé est B négatif. | Groupe B− |
| 14 | `groupe_AB_positif` | Le sang demandé est AB positif. | Groupe AB+ |
| 15 | `groupe_AB_negatif` | Le sang demandé est AB négatif. | Groupe AB− |
| 16 | `groupe_O_positif` | Le sang demandé est O positif. | Groupe O+ |
| 17 | `groupe_O_negatif` | Le sang demandé est O négatif. | Groupe O− |
| 18 | `action` | Si vous pouvez donner, appuyez sur le bouton rouge. | Fin de chaque alerte |
| 19 | `peut_donner` | Vous pouvez donner du sang maintenant. Votre don peut aider jusqu'à trois malades. | Donneur apte |
| 20 | `recuperation` | Votre corps se repose, vous ne pouvez pas donner maintenant. Nous vous préviendrons quand vous pourrez redonner. | Délai depuis le dernier don |
| 21 | `indisponible` | Vous avez dit que vous n'étiez pas disponible. Quand vous voudrez redonner, changez-le dans votre profil. | Donneur indisponible |
| 22 | `age_min` | Il faut avoir 18 ans ou plus pour donner du sang. | Moins de 18 ans |
| 23 | `age_max` | Après 60 ans, on ne peut plus donner du sang. | Plus de 60 ans |
| 24 | `poids` | Il faut peser 50 kilos ou plus pour donner du sang. | Moins de 50 kg |
| 25 | `plafond_annuel` | Vous avez assez donné cette année. Nous vous préviendrons quand vous pourrez redonner. | Plafond de dons sur un an |

Un hôpital sans enregistrement de son nom est simplement sauté : le message
reste complet, et le nom s'affiche toujours à l'écran.
