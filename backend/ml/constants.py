"""
Référentiels partagés par le module ML et le temps réel.

Auteur : El Hadji Massogui Diop
"""

BLOOD_GROUPS = [
    ('A+', 'A Positif'),
    ('A-', 'A Négatif'),
    ('B+', 'B Positif'),
    ('B-', 'B Négatif'),
    ('AB+', 'AB Positif'),
    ('AB-', 'AB Négatif'),
    ('O+', 'O Positif'),
    ('O-', 'O Négatif'),
]

# Périmètre de la plateforme : la région de Dakar uniquement (décision de
# l'équipe). Le champ « région » est conservé dans les modèles pour pouvoir
# rouvrir d'autres régions plus tard sans migration de schéma.
REGIONS = [
    ('dakar', 'Dakar'),
]

BLOOD_GROUP_CODES = tuple(code for code, _ in BLOOD_GROUPS)
REGION_CODES = tuple(code for code, _ in REGIONS)
REGION_LABELS = dict(REGIONS)
