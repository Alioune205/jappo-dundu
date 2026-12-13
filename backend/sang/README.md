# Don de sang — guide d'intégration

Responsable : Ibrahima Khalilou Diallo

## Parcours

Une urgence se traite d'abord avec le **stock** : une poche donnée aujourd'hui
doit encore être qualifiée (analyses, préparation) avant d'être transfusée.
Les donneurs ne sont alertés que si le stock ne suffit pas.

1. L'établissement cherche des poches compatibles en stock autour de lui et
   les commande au centre qui les détient (voir « Stock et commandes »).
2. Si le stock ne suffit pas, il publie une demande de sang. Les donneurs
   compatibles et éligibles les plus proches sont alertés par vagues
   (voir « Alertes par vagues »).
3. Le citoyen s'inscrit (`/api/users/register/`), crée son profil donneur
   (groupe sanguin, sexe, date de naissance, position) et, sur l'écran
   « Alertes » de l'application, voit les demandes compatibles proches. Il
   accepte, décline ou se désiste ; engagé, il peut signaler qu'il est en
   route.
4. L'établissement voit les donneurs engagés (nom et téléphone), les accueille
   (carte donneur), confirme les dons ou note une absence ; la demande se clôt
   quand toutes les poches sont collectées.

## Accès

- **Donneur** : tout compte connecté, pour son propre profil (application
  mobile).
- **Administrateur du sang** (`blood_manager`, ou `hospital_staff`, rôle
  historique) : son établissement. Rattaché à un centre de transfusion
  (CNTS, CTS), il couvre **toute sa région** : `facility_id` (ou
  `requester_id`) lui permet d'agir au nom d'un établissement de sa région.
  Un accès d'urgence temporaire (module `security`) peut ouvrir un autre
  établissement.
- **Administrateur général** (`admin`) : supervision en lecture seule. Il
  consulte tout mais ne crée, ne modifie ni ne confirme rien (403), et ne
  recherche pas de donneur par carte ou téléphone (données personnelles).

## Règles métier

- **Compatibilité ABO/Rh des globules rouges** : O- donne à tous, AB+ reçoit de
  tous, un receveur Rh- ne reçoit que du Rh- (`GET /api/sang/compatibility/`).
- **Éligibilité** (règles du CNTS, cnts.gouv.sn, consulté le 6 octobre 2026) :
  de 18 à 60 ans ; au moins 50 kg (un poids non renseigné ne bloque pas) ;
  90 jours entre deux dons pour un homme, 120 pour une femme ; au plus 4 dons
  par an pour un homme, 3 pour une femme (dons enregistrés sur 365 jours
  glissants) ; donneur disponible et compte actif (`sang/eligibility.py`).
  L'espacement et le plafond s'appliquent aussi à l'enregistrement d'un don.
- **Appariement** : donneurs éligibles, de groupe compatible, n'ayant pas déjà
  répondu, dans le rayon de la demande, du plus proche au plus éloigné. La
  recherche utilise PostGIS : index GiST et tri KNN.
- **Confidentialité** : la position d'un donneur n'est jamais transmise. Les
  donneurs suggérés à un établissement sont anonymes (groupe et distance). Le
  nom et le téléphone ne sont visibles qu'après engagement (réponse
  `accepted`). Les précisions cliniques d'une demande (`notes`) ne sont pas
  montrées aux donneurs.

## Stock et commandes

Chaque établissement tient son inventaire par groupe et par produit
(`component`, par exemple `red_cells`). Les transitions sont atomiques et un
stock ne devient jamais négatif (mise à jour SQL conditionnelle). Chaque
saisie ou expédition de globules rouges écrit aussi le relevé du jour dans
l'historique du module ML (source « inventaire ») : le stock réel fait foi
pour les prévisions.

| Route | Description |
|---|---|
| `GET /api/sang/stocks/` | Stock du périmètre : `facility`, `component` |
| `POST /api/sang/stocks/` | Inventaire : `blood_group`, `component`, `units_available`, `units_expiring_soon`, `facility_id` (CNTS : un établissement de sa région) ; crée ou remplace la ligne |
| `GET /api/sang/stocks/nearby/` | Poches compatibles autour de l'établissement : `blood_group`, `component`, `units`, `radius_km`, `facility` ; ceux qui couvrent tout le besoin d'abord |
| `GET /api/sang/stocks/expiring/` | Poches périmant sous 72 h, par établissement (à transférer en priorité) |
| `GET /api/sang/orders/` | Commandes : `role=received\|sent`, `open=true` |
| `POST /api/sang/orders/` | `supplier_id`, `blood_group`, `component`, `units`, `urgency`, `blood_request_id`, `note`, `requester_id` (CNTS : un établissement de sa région) |
| `POST /api/sang/orders/<id>/accept/` | Fournisseur : `{"note"}` |
| `POST /api/sang/orders/<id>/refuse/` | Fournisseur : motif obligatoire |
| `POST /api/sang/orders/<id>/dispatch/` | Fournisseur : les poches partent, son stock baisse |
| `POST /api/sang/orders/<id>/deliver/` | Demandeur : poches reçues, la demande de sang liée est couverte d'autant |
| `POST /api/sang/orders/<id>/cancel/` | Demandeur, avant l'expédition |

Statuts d'une commande : `requested` (envoyée), `accepted`, `dispatched` (en
route), `delivered` (reçue), `refused`, `cancelled`. Chaque côté agit pour
lui-même : seul le fournisseur accepte et expédie, seul le demandeur reçoit ou
annule.

## Alertes par vagues

Prévenir tous les donneurs d'un coup épuise le réseau. Une demande alerte
d'abord les plus proches ; si les engagements ne couvrent pas les poches
restantes après un délai, la vague suivante prévient les suivants, en
élargissant le rayon quand il n'y a plus personne à portée (`sang/alerts.py`).

| Urgence | Donneurs par vague | Délai avant la vague suivante |
|---|---|---|
| `critical` | 30 | 5 min |
| `urgent` | 20 | 10 min |
| `normal` | 10 | 30 min |

- au plus 5 vagues par demande (`BLOOD_ALERT_MAX_WAVES`) ;
- un donneur n'est jamais alerté deux fois pour la même demande, et au plus
  3 fois par semaine (`BLOOD_ALERT_MAX_PER_WEEK`), sauf urgence critique ;
- de 22 h à 7 h (`BLOOD_ALERT_QUIET_HOURS`), les demandes `normal` attendent
  le matin ; critiques et urgentes partent à toute heure ;
- canal : notification push si le donneur a un téléphone enregistré, SMS
  sinon ;
- `POST /api/sang/requests/<id>/alert-next-wave/` relance la vague suivante
  sans attendre (409 si la demande est clôturée ou si toutes les vagues sont
  parties).

Réglages : `BLOOD_ALERT_WAVE_SIZE`, `BLOOD_ALERT_WAVE_MINUTES`.

## Donneur (application mobile)

| Route | Description |
|---|---|
| `GET /api/sang/donors/me/` | Profil, avec `is_eligible`, `next_eligible_date` et `ineligibility_reasons` (404 si aucun profil) |
| `PUT /api/sang/donors/me/` | Création (201) ou remplacement : `blood_group`, `sex` (`M`/`F`), `date_of_birth`, `is_available`, `latitude`, `longitude`, `last_donation_date` (facultatif) |
| `PATCH /api/sang/donors/me/` | Ex. `{"is_available": false}` ou nouvelle position |
| `GET /api/sang/requests/nearby/` | Écran « Alertes » : demandes ouvertes compatibles dont le rayon atteint le donneur. Paramètres : `latitude`/`longitude` (position du téléphone, sinon celle du profil), `radius_km` (200 au maximum), `limit` ; chaque demande indique `distance_km` et `my_response` |
| `POST /api/sang/requests/<id>/respond/` | `{"status": "accepted" \| "declined" \| "cancelled"}` ; 409 si la demande est clôturée, si le groupe est incompatible ou si le donneur n'est pas éligible (raison dans `detail`) |
| `POST /api/sang/requests/<id>/on-my-way/` | Donneur engagé en route : `{"latitude", "longitude"}` ; l'établissement reçoit une heure d'arrivée estimée |
| `GET /api/sang/donors/me/donations/` | Écran « Historique » : dons |
| `GET /api/sang/donors/me/responses/` | Écran « Historique » : réponses aux demandes |
| `GET /api/sang/donors/me/gamification/` | Points, niveau et badges du donneur |
| `GET /api/sang/badges/` | Catalogue des badges et des paliers |
| `GET /api/sang/drives/` | Collectes mobiles à venir (`region`) |

## Établissement (web : administrateurs du sang)

Chacun ne voit et ne gère que les demandes de son périmètre (son
établissement ; CNTS : sa région).

| Route | Description |
|---|---|
| `GET /api/sang/requests/` | Filtres : `status`, `blood_group`, `urgency`, `region`, `facility` ; chaque demande donne `response_counts` |
| `POST /api/sang/requests/` | `blood_group`, `units_needed` (1 à 50), `urgency` (`critical`, `urgent`, `normal`), `notes`, `needed_by`, `search_radius_km` (1 à 200, 20 par défaut), `facility_id` (CNTS : un établissement de sa région) |
| `PATCH /api/sang/requests/<id>/` | Demande ouverte : besoin, urgence, rayon, échéance, précisions |
| `POST /api/sang/requests/<id>/cancel/` | Annulation |
| `GET /api/sang/requests/<id>/matches/` | Donneurs compatibles et éligibles les plus proches, anonymes (`limit`, `radius_km` ≤ rayon de la demande) |
| `GET /api/sang/requests/<id>/responses/` | Réponses (`status` en filtre) |
| `POST /api/sang/requests/<id>/responses/<rid>/arrived/` | Donneur accueilli au centre (carte présentée) |
| `POST /api/sang/requests/<id>/responses/<rid>/confirm/` | Don effectué : historique du donneur, poches collectées, clôture automatique |
| `POST /api/sang/requests/<id>/responses/<rid>/no-show/` | Donneur engagé absent |
| `GET /api/sang/donors/lookup/` | Retrouver un donneur par `card_code` (carte `JD-XXXX-XXXX`, saisie ou scannée) ou par `phone_number` : recherche exacte, au débit limité, tracée dans le journal d'audit |
| `GET/POST /api/sang/donations/` | Dons spontanés : `{"donor_id", "donated_on", "facility_id" (CNTS : un établissement de sa région)}` ; en lecture, `donor`, et `facility` pour l'administrateur général |
| `POST /api/sang/drives/`, `PATCH`/`DELETE /api/sang/drives/<id>/` | Collectes mobiles organisées par son centre |
| `POST /api/sang/campaigns/` | Appel préventif aux donneurs d'un groupe dans sa région : `{"region", "blood_group", "message"}` |

## Fidélisation et prévention

- **Carte donneur** (`sang/cards.py`) : code aléatoire de 8 caractères
  (`JD-7KQ4-M9PX`), affiché en QR code dans l'application. Contrairement à
  l'identifiant interne, il ne permet pas de parcourir l'annuaire.
- **Points, niveaux et badges** (`sang/gamification.py`) : cinq niveaux, de
  « Citoyen Solidaire » à « Légende Jappo Dundu » ; badges par paliers de dons,
  pour les urgences et spéciaux.
- **Rappel « vous pouvez de nouveau donner »** (`sang/reminders.py`) : une
  notification, une seule fois par don, dès que le délai réglementaire est
  écoulé et que le plafond annuel le permet.
- **Campagnes préventives** (`sang/campaigns.py`) : quand le module ML prévoit
  une pénurie, le centre prévient les donneurs éligibles et disponibles du
  groupe dans sa région ; pas deux fois en 7 jours pour le même groupe, au
  plus `CAMPAIGN_MAX_DONORS` (300) par campagne, par notification seulement.

## Commandes à planifier

| Commande | Fréquence conseillée | Rôle |
|---|---|---|
| `python manage.py escalate_blood_alerts` | toutes les 2 minutes | Envoie la vague suivante des demandes non couvertes |
| `python manage.py remind_eligible_donors` | chaque matin (9 h) | Rappel aux donneurs de nouveau éligibles |
| `python manage.py seed_donors` | démonstration | 150 donneurs fictifs reproductibles (`--count`, `--seed`) |

## Temps réel

| Flux | Type | `data.event` |
|---|---|---|
| `/ws/alerts/` (national, `?region=`, `?hospital_id=`) | `blood_alert` | `blood_request_created`, `blood_request_updated`, `blood_request_closed` |
| `/ws/dashboard/` (national, `?hospital_id=`) | `dashboard_update` | les mêmes, plus `blood_response_updated` (compteurs de réponses), `blood_stock_updated`, `blood_order_created`, `blood_order_updated` |

Les alertes de demande ne contiennent aucune donnée personnelle : groupe,
poches restantes, urgence, établissement (nom, ville, position). Les alertes
de stock du module ML passent par un canal réservé au personnel du sang : un
donneur ne les reçoit jamais (voir `realtime/README.md`).
