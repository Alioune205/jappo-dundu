"""
Rôles applicatifs de Jappo Dundu.

Source unique de vérité pour les rôles : les permissions DRF, les claims
JWT et les consumers WebSocket s'appuient tous sur ce module.

Un utilisateur obtient un rôle :
- ``admin`` (administrateur général) s'il est ``is_staff`` ou ``is_superuser`` ;
- ``bed_manager``, ``blood_manager``, ``hospital_staff`` ou ``donor`` s'il
  appartient au groupe Django du même nom (créés par
  ``python manage.py setup_roles``).

Périmètre : la plateforme couvre deux domaines, le sang et les lits. La
coordination des ambulances est une perspective du projet ; ses rôles
(régulateur, ambulancier) seront ajoutés ici le moment venu.

Aucune autre source n'est reconnue. Attention : ``is_staff`` vaut rôle
``admin`` sur toute l'API ; il ne s'attribue que par
``users.services.set_role(user, Role.ADMIN)`` (ou ``createsuperuser``), jamais
pour un simple accès ponctuel à l'interface ``/admin/``.

L'administrateur général SUPERVISE les domaines métier (sang, lits) :
il les consulte tous (``DOMAIN_VIEW_ROLES``, ``can_view``) mais
n'y effectue aucune opération (``DOMAIN_ROLES``, ``manages``). Il garde
l'administration de la plateforme : comptes, établissements, inscriptions.

Auteur : El Hadji Massogui Diop
"""

from enum import StrEnum

from django.db.models import prefetch_related_objects


class Role(StrEnum):
    """Rôles reconnus par la plateforme."""

    ADMIN = 'admin'
    # Administrateurs spécialisés, rattachés à un établissement.
    BED_MANAGER = 'bed_manager'
    BLOOD_MANAGER = 'blood_manager'
    # Rôle historique : couvre les deux domaines, comme avant leur séparation.
    # Conservé pour les comptes existants ; les nouveaux comptes reçoivent un
    # rôle spécialisé.
    HOSPITAL_STAFF = 'hospital_staff'
    DONOR = 'donor'


# Ordre de priorité pour désigner le rôle principal (claim JWT ``role``).
ROLE_PRIORITY = (
    Role.ADMIN,
    Role.HOSPITAL_STAFF,
    Role.BLOOD_MANAGER,
    Role.BED_MANAGER,
    Role.DONOR,
)

# Rôles matérialisés par un groupe Django. L'admin est porté par is_staff.
GROUP_ROLES = (
    Role.BED_MANAGER,
    Role.BLOOD_MANAGER,
    Role.HOSPITAL_STAFF,
    Role.DONOR,
)


class Domain(StrEnum):
    """Domaines d'administration de la plateforme."""

    BEDS = 'beds'
    BLOOD = 'blood'


# Rôles qui OPÈRENT chaque domaine (écriture : demandes de sang, stocks, lits),
# dans leur périmètre. L'administrateur général n'y figure
# pas : il supervise sans effectuer d'opérations métier.
DOMAIN_ROLES = {
    Domain.BEDS: frozenset({Role.HOSPITAL_STAFF, Role.BED_MANAGER}),
    Domain.BLOOD: frozenset({Role.HOSPITAL_STAFF, Role.BLOOD_MANAGER}),
}

# Rôles qui CONSULTENT chaque domaine : ceux qui l'opèrent, plus
# l'administrateur général (supervision, lecture seule). Sert aussi
# à la remise des alertes temps réel.
DOMAIN_VIEW_ROLES = {domain: roles | {Role.ADMIN} for domain, roles in DOMAIN_ROLES.items()}

# Réponse 403 d'une opération métier tentée par l'administrateur général.
SUPERVISION_MESSAGE = (
    "Lecture seule : l'administrateur général supervise le réseau "
    "mais n'effectue pas d'opérations métier (sang, lits)."
)

# Rôles rattachés à un établissement (obligatoire à la création du compte).
FACILITY_ROLES = frozenset(
    {
        Role.BED_MANAGER,
        Role.BLOOD_MANAGER,
        Role.HOSPITAL_STAFF,
    }
)

# Rôles ayant accès à l'interface web (les autres utilisent l'application mobile).
WEB_ROLES = frozenset(
    {Role.ADMIN, Role.BED_MANAGER, Role.BLOOD_MANAGER, Role.HOSPITAL_STAFF}
)


def _is_authenticated(user):
    return user is not None and getattr(user, 'is_authenticated', False)


def get_user_roles(user):
    """Retourne l'ensemble des rôles d'un utilisateur (vide si anonyme).

    Coût : une seule requête SQL par objet utilisateur. Les groupes sont gardés dans
    le cache de préchargement de Django, vidé par ``groups.add()``/``remove()``
    (``add_role``, ``set_role``) et par ``refresh_from_db()``.
    """
    if not _is_authenticated(user):
        return frozenset()

    roles = set()
    if user.is_staff or user.is_superuser:
        roles.add(Role.ADMIN)

    prefetch_related_objects([user], 'groups')
    names = {group.name for group in user.groups.all()}
    roles.update(role for role in GROUP_ROLES if role.value in names)

    return frozenset(roles)


def user_has_role(user, *roles):
    """Indique si l'utilisateur possède au moins un des rôles donnés."""
    if not _is_authenticated(user):
        return False
    # Raccourci sans requête SQL pour le cas le plus fréquent côté admin.
    if Role.ADMIN in roles and (user.is_staff or user.is_superuser):
        return True
    return not get_user_roles(user).isdisjoint(roles)


def primary_role(roles):
    """Rôle principal selon ``ROLE_PRIORITY`` (None si aucun rôle)."""
    return next((role for role in ROLE_PRIORITY if role in roles), None)


def is_supervisor(user):
    """Administrateur général : supervision, lecture seule sur les domaines métier."""
    return user_has_role(user, Role.ADMIN)


def manages(user, domain):
    """Indique si l'utilisateur OPÈRE ``domain`` (écriture, dans son périmètre).

    Toujours faux pour l'administrateur général, même s'il cumule un autre rôle.
    """
    return not is_supervisor(user) and user_has_role(user, *DOMAIN_ROLES[Domain(domain)])


def can_view(user, domain):
    """Indique si l'utilisateur CONSULTE ``domain`` (administrateur général compris)."""
    return user_has_role(user, *DOMAIN_VIEW_ROLES[Domain(domain)])
