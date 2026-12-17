# Photos de la page d'accueil

Images générées pour Jappo Dundu. Les originaux haute définition sont dans
`design-sources/landing/` à la racine du dépôt ; ici, des versions web
(1920 px, WebP + JPEG de repli) produites avec :

```sh
ffmpeg -i source.jpg -vf scale=1920:-2 -c:v libwebp -quality 78 nom.webp
ffmpeg -i source.jpg -vf scale=1920:-2 -q:v 4 nom.jpg
```

| Fichier | Sujet | Utilisation |
|---|---|---|
| `hero-blood-donation` | Infirmière contrôlant une poche de sang | Hero de l'accueil, bandeau du tableau de bord réseau |
| `jappo-sang` | Poche de sang tenue en laboratoire | Carte Jappo Sang |
| `jappo-lits` | Salle d'hospitalisation, lits prêts | Carte Jappo Lits |
| `senegal-map` | Carte du Sénégal en réseau (1200 px) | Section « Pourquoi Jappo Dundu ? » |
| `doctor-security` | Médecin dans le hall d'un hôpital | Bande « Confiance & sécurité » |
| `dakar-coast` | Corniche de Dakar au coucher du soleil | Appel final |
| `dashboard-background` | Médecin devant un tableau de bord | Section « Fonctionnement » (réservation d'un lit) |
| `phone-frame` (WebP seul, 720 px) | Maquette de téléphone fournie par l'équipe, écran rendu transparent | Cadre de l'alerte de l'application donneurs |

Les photos de l'ancien module Ambulances (`jappo-ambulances`, `urgence`, `alert`) ont été retirées :
la coordination des ambulances est une perspective du projet.
