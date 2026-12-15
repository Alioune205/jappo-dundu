# Messages vocaux en wolof : textes enregistrés

Pour les donneurs qui ne lisent pas, un bouton 🔊 lit l'alerte ou l'aptitude en
wolof. L'application enchaîne de courts enregistrements :

- **alerte** : urgence → hôpital ou centre → groupe demandé → action ;
- **« Vous pouvez donner »** (écran d'accueil) : une phrase selon la situation,
  puis l'explication de cet encadré (texte long, un seul fichier).

Les 26 enregistrements de ce dossier ont été générés avec ElevenLabs le
15/12/2026, à partir des textes ci-dessous.

## Le style

Wolof de tous les jours, que tout Sénégalais comprend : on parle au donneur
comme en face à face. Les mots que tout le monde dit en français restent en
français (urgence, hôpital, groupe, bouton, application, carte d'identité).
Les nombres sont écrits en wolof pour que la voix les dise en wolof.

## Changer ou refaire un message

1. Collez dans ElevenLabs **seulement le texte** de la ligne voulue.
2. Téléchargez le MP3 et nommez-le comme dans la colonne « Fichier » (ex.
   `groupe_O_negatif.mp3`).
3. Remplacez le fichier dans ce dossier (`mobile/assets/audio/wo/`).
4. Dans `mobile/`, lancez `npm run audio:wolof`.

Format **MP3 ou M4A** (pas les notes vocales WhatsApp, en OGG/Opus, que
l'iPhone ne lit pas). Un hôpital sans enregistrement de son nom est sauté : le
message reste complet et le nom s'affiche toujours à l'écran.

## Alerte

Exemple d'alerte assemblée : « Salaam aleekum ! Urgence bu metti la : ñu ngi
soxla deret léegi léegi. » + « Ca hôpital Fann lañu ko soxla. » + « Ñu ngi wut
deret groupe A positif. » + « Su fekkee mën nga joxe, bësal bouton bu xonq bi.
Jërëjëf ! »

| Fichier | Texte wolof | Sens en français | Quand il est lu |
|---|---|---|---|
| `critique` | Salaam aleekum ! Urgence bu metti la : ñu ngi soxla deret léegi léegi. | Bonjour ! C'est une urgence grave : on a besoin de sang tout de suite. | Demande critique |
| `urgent` | Salaam aleekum ! Ñu ngi soxla deret ci lu gaaw. | Bonjour ! On a besoin de sang rapidement. | Demande urgente |
| `normal` | Salaam aleekum ! Ñu ngi soxla deret. | Bonjour ! On a besoin de sang. | Demande normale |
| `hopital_fann` | Ca hôpital Fann lañu ko soxla. | C'est à l'hôpital Fann qu'on en a besoin. | CHU de Fann |
| `hopital_principal` | Ca hôpital Principal bu Dakar lañu ko soxla. | C'est à l'Hôpital Principal de Dakar. | Hôpital Principal de Dakar |
| `hopital_dalal_jamm` | Ca hôpital Dalal Jamm, ca Guédiawaye, lañu ko soxla. | C'est à l'hôpital Dalal Jamm, à Guédiawaye. | Hôpital Dalal Jamm |
| `hopital_idrissa_pouye` | Ca hôpital Idrissa Pouye lañu ko soxla, mooy CTO bu Grand Yoff. | C'est à l'hôpital Idrissa Pouye, l'ex-CTO de Grand Yoff. | Hôpital Général Idrissa Pouye |
| `hopital_pikine` | Ca hôpital Pikine lañu ko soxla. | C'est à l'hôpital de Pikine. | Centre Hospitalier National de Pikine |
| `cnts` | Ca CNTS bi lañu ko soxla, fa ñuy denc deret. | C'est au CNTS, là où l'on conserve le sang. | Centre National de Transfusion Sanguine |
| `groupe_A_positif` | Ñu ngi wut deret groupe A positif. | On cherche du sang du groupe A positif. | Groupe A+ |
| `groupe_A_negatif` | Ñu ngi wut deret groupe A négatif. | On cherche du sang du groupe A négatif. | Groupe A− |
| `groupe_B_positif` | Ñu ngi wut deret groupe B positif. | On cherche du sang du groupe B positif. | Groupe B+ |
| `groupe_B_negatif` | Ñu ngi wut deret groupe B négatif. | On cherche du sang du groupe B négatif. | Groupe B− |
| `groupe_AB_positif` | Ñu ngi wut deret groupe AB positif. | On cherche du sang du groupe AB positif. | Groupe AB+ |
| `groupe_AB_negatif` | Ñu ngi wut deret groupe AB négatif. | On cherche du sang du groupe AB négatif. | Groupe AB− |
| `groupe_O_positif` | Ñu ngi wut deret groupe O positif. | On cherche du sang du groupe O positif. | Groupe O+ |
| `groupe_O_negatif` | Ñu ngi wut deret groupe O négatif. | On cherche du sang du groupe O négatif. | Groupe O− |
| `action` | Su fekkee mën nga joxe, bësal bouton bu xonq bi. Jërëjëf ! | Si vous pouvez donner, appuyez sur le bouton rouge. Merci ! | Fin de chaque alerte |

## Encadré « Vous pouvez donner »

| Fichier | Texte wolof | Sens en français | Quand il est lu |
|---|---|---|---|
| `peut_donner` | Mën nga joxe deret léegi. Sa deret mën na dimbali ba ñetti nit ñu feebar. | Vous pouvez donner du sang maintenant. Votre sang peut aider jusqu'à trois malades. | Donneur apte |
| `recuperation` | Léegi, mënuloo joxe deret : sa yaram mu ngi noppalu. Bu waxtu wi agsee, dinañu la ko wax. | Pour l'instant, vous ne pouvez pas donner : votre corps se repose. Quand le moment viendra, on vous le dira. | Délai depuis le dernier don |
| `indisponible` | Wax nga ne léegi mënuloo joxe deret. Bu nga bëggee joxaat, demal ci sa profil te tànn « Disponible pour donner ». | Vous avez dit ne pas pouvoir donner en ce moment. Pour redonner, allez dans votre profil et choisissez « Disponible pour donner ». | Donneur indisponible |
| `age_min` | Ngir joxe deret, war nga am fukk ak juróom ñetti at walla lu ko ëpp. | Pour donner du sang, il faut avoir 18 ans ou plus. | Moins de 18 ans |
| `age_max` | Su nga weesoo juróom benn fukki at, mënatoo joxe deret. Loolu, ngir sa wér-gi-yaram la. | Après 60 ans, on ne peut plus donner de sang. C'est pour votre santé. | Plus de 60 ans |
| `poids` | Ngir joxe deret, war nga diis juróom fukki kilo walla lu ko ëpp. | Pour donner du sang, il faut peser 50 kilos ou plus. | Moins de 50 kg |
| `plafond_annuel` | Joxe nga deret lu doy ci at mi. Noppalul tuuti ; bu nga mënee joxaat, dinañu la ko wax. | Vous avez assez donné cette année. Reposez-vous un peu ; quand vous pourrez redonner, on vous le dira. | Plafond de dons sur un an |

### Explication (`explication_don`, un seul fichier)

Lue après la phrase ci-dessus. Chacune des deux suffit au bouton : sans
l'explication, seule la phrase est lue ; sans la phrase, seule l'explication.

```
Salaam aleekum. Lii, dafay wax ndax mën nga joxe deret léegi walla déet.
Bu fi amee coche bu wert, mën nga joxe. Bu fi amee montre, sa yaram mu ngi noppalu ba tey, te barre bi dafay won fi nga tollu.
Ngir joxe deret, war nga am fukk ak juróom ñetti at ba juróom benn fukki at, te diis juróom fukki kilo walla lu ko ëpp.
Góor, bu joxee deret, dafay xaar ñetti weer laata muy joxaat. Te mënul joxe lu ëpp ñeenti yoon ci benn at.
Jigéen, bu joxee deret, dafay xaar ñeenti weer laata muy joxaat. Te mënul joxe lu ëpp ñetti yoon ci benn at.
Bu waxtu wi agsee, application bi dina la ko wax.
Ngir gis centre yi la gën a jege, bësal « Centres », ci suuf.
Laata ngay dem, lekkal bu baax, naanal ndox mu bari, te yóbbul sa carte d'identité.
Bu nga agsee ca centre ba, wonal leen sa carte bi nekk ci « Ma carte ». Doktoor dina la seet laata ngay joxe.
Sa benn joxe rekk mën na dimbali ba ñetti nit ñu feebar. Jërëjëf ci sa ndimbal !
```

En français : cet encadré dit si vous pouvez donner maintenant. Coche verte :
vous pouvez donner ; montre : votre corps se repose encore, la barre montre où
vous en êtes. Il faut avoir de 18 à 60 ans et peser au moins 50 kilos. Un
homme attend 3 mois entre deux dons, 4 dons par an au plus ; une femme 4 mois,
3 dons par an au plus. L'application vous prévient quand vous pouvez redonner.
« Centres », en bas, montre les centres proches. Avant d'y aller : bien
manger, boire beaucoup d'eau, prendre sa carte d'identité. Au centre, montrez
votre carte (« Ma carte ») ; un médecin vous examine avant le don. Un seul don
peut aider jusqu'à trois malades. Merci !

Les règles citées sont celles du CNTS appliquées par la plateforme
(`backend/sang/eligibility.py`). Si elles changent, changez aussi ces textes
et refaites les enregistrements concernés.

## Assistant vocal (« Laaj ma ci wolof »)

Écran ouvert par le bouton rond de l'accueil : quatre questions en images (Où
donner ? Puis-je donner ? Me préparer, Alertes). « Puis-je donner ? » et
« Alertes » réutilisent les phrases ci-dessus. Une question n'apparaît que si
sa réponse est enregistrée : « Où donner ? » attend `centre_proche_autre`,
« Me préparer » attend `assistant_preparation`.

| Fichier | Texte wolof | Sens en français | Quand il est lu |
|---|---|---|---|
| `assistant_accueil` | Salaam aleekum ! Lan nga bëgg xam ? Waxal ak man ci wolof, walla bësal benn ci nataal yi. | Bonjour ! Que voulez-vous savoir ? Parlez-moi en wolof, ou touchez une des images. | Ouverture de l'assistant |
| `centre_proche_fann` | Centre bi la gën a jege, mooy hôpital Fann. | Le centre le plus proche, c'est l'hôpital Fann. | Où donner ? |
| `centre_proche_principal` | Centre bi la gën a jege, mooy hôpital Principal bu Dakar. | … l'Hôpital Principal de Dakar. | Où donner ? |
| `centre_proche_dalal_jamm` | Centre bi la gën a jege, mooy hôpital Dalal Jamm, ca Guédiawaye. | … l'hôpital Dalal Jamm, à Guédiawaye. | Où donner ? |
| `centre_proche_idrissa_pouye` | Centre bi la gën a jege, mooy hôpital Idrissa Pouye, CTO bu Grand Yoff. | … l'hôpital Idrissa Pouye, l'ex-CTO de Grand Yoff. | Où donner ? |
| `centre_proche_pikine` | Centre bi la gën a jege, mooy hôpital Pikine. | … l'hôpital de Pikine. | Où donner ? |
| `centre_proche_cnts` | Centre bi la gën a jege, mooy CNTS bi. | … le CNTS. | Où donner ? |
| `centre_proche_autre` | Centre bi la gën a jege, mu ngi ci écran bi. | Le centre le plus proche est à l'écran. | Où donner ? (autre centre) |
| `assistant_itineraire` | Bësal bouton bu xonq bi, dinañu la won yoon wi. | Appuyez sur le bouton rouge, on vous montrera le chemin. | Après le nom du centre |
| `assistant_localisation` | Ngir ma wone la centre yi la gën a jege, dama soxla xam fi nga nekk. Bësal « Autoriser » ci écran bi. | Pour vous montrer les centres proches, j'ai besoin de savoir où vous êtes. Appuyez sur « Autoriser ». | Position inconnue |
| `assistant_preparation` | Laata ngay joxe deret : lekkal bu baax, naanal ndox mu bari, te yóbbul sa carte d'identité. Ca centre ba, doktoor dina la seet laata ngay joxe. | Avant de donner : mangez bien, buvez beaucoup d'eau, prenez votre carte d'identité. Au centre, un médecin vous examinera. | Me préparer |
| `assistant_aucune_alerte` | Léegi, amul alerte. Bu ñu soxlaa deret, dinañu la ko wax ci saa si. | Pas d'alerte pour l'instant. Si on a besoin de sang, on vous le dira tout de suite. | Alertes (aucune) |
| `assistant_consentement` | Ngir ma dégg la, dinañu yónne sa baat ci sunu serveur, te far ko ci saa si. Bu la neexee, bësal bouton bu wert bi. | Pour vous comprendre, votre voix sera envoyée à notre serveur puis effacée aussitôt. Si vous êtes d'accord, appuyez sur le bouton vert. | Micro (étape 3) |
| `assistant_pas_compris` | Baal ma, dégguma la bu baax. Waxaatal, walla bësal benn ci nataal yi. | Pardon, je ne vous ai pas bien compris. Répétez, ou touchez une des images. | Micro (étape 3) |
| `assistant_indisponible` | Léegi, mënuma dégg sa baat. Bësal benn ci nataal yi. | Je ne peux pas entendre votre voix pour l'instant. Touchez une des images. | Micro (étape 3) |
