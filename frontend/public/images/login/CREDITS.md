# Photos de la page de connexion

| Fichier | Sujet | Utilisation |
|---|---|---|
| `medecins-cercle` | Une médecin et un médecin dos à dos devant un cercle rouge | Moitié droite de la connexion |
| `arcades-hopital` | Galerie à arcades et claustras d'un hôpital, deux soignants | Ancienne photo de la connexion, plus utilisée |
| `equipe-ecran` | Une médecin et deux infirmiers devant un écran tactile Jappo Dundu | Ancienne photo de la connexion, plus utilisée |

`medecins-cercle` : image fournie par l'équipe (1086 × 1448, PNG), original dans
`design-sources/login/medecins-cercle.png` ; versions web en WebP (qualité 82) et JPEG.

`arcades-hopital` : image fournie par l'équipe (1585 × 992, PNG), original dans
`design-sources/login/arcades-hopital.png` ; versions web en WebP (qualité 84) et JPEG.

`equipe-ecran` : original (1376 × 768, PNG) dans
`design-sources/login/equipe-ecran-jappo.png`, versions web produites avec :

```sh
ffmpeg -i equipe-ecran-jappo.png -c:v libwebp -quality 80 equipe-ecran.webp
ffmpeg -i equipe-ecran-jappo.png -q:v 3 equipe-ecran.jpg
```
