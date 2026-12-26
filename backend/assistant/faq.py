"""
Réponses fréquentes de l'assistant du donneur : la réponse rapide.

Les questions que les donneurs posent le plus souvent (durée, douleur,
fréquence, tatouage…) ont une réponse relue par l'équipe et enregistrée avec
la voix « woof » : mobile/assets/audio/wo/assistant_<id>.mp3. Quand la
question transcrite en est une, le serveur répond aussitôt avec ce texte,
sans appeler l'IA, et le téléphone joue l'enregistrement au lieu d'attendre
une voix générée. Les autres questions partent vers l'IA (donor_assistant.py).

Reconnaissance : chaque réponse a une ou plusieurs combinaisons d'indices,
cherchés dans le texte normalisé (voice.normalize : minuscules, sans accents,
« ñ » écrit « ny »). Une combinaison est reconnue quand tous ses indices sont
présents. Les indices acceptent les façons dont ElevenLabs Scribe écrit le
wolof (« dereet », « xose » pour joxe, « nata » pour ñaata, « cmts »…). En
cas de doute (aucune combinaison, ou deux réponses à égalité), la question
part vers l'IA : une réponse enregistrée hors sujet serait pire qu'une
réponse un peu plus lente.

Le texte wolof doit rester celui de l'enregistrement : il s'affiche pendant
que la voix le dit. Pour changer une réponse, refaire aussi son MP3. Une
réponse nouvelle dont le MP3 n'est pas encore dans l'application est dite par
la voix générée (ElevenLabs) en attendant : il suffit ensuite d'ajouter le
MP3, sans changer ce fichier (liste A_ENREGISTRER dans test_faq.py, à vider
une fois le MP3 ajouté).

Questions de base (où donner, puis-je donner, me préparer, alertes) :
l'application a déjà leur réponse enregistrée. ``match_base`` les reconnaît
quand elles sont dites simplement, pour ne pas attendre l'IA (voir plus bas).

Hors sujet : quand l'IA juge qu'une question ne parle pas du don de sang,
l'assistant dit la phrase enregistrée OFF_TOPIC au lieu d'un refus improvisé.

Essai sur des phrases ou des vocaux : python manage.py tester_assistant_vocal.

Responsable du domaine : Pape Alioune Sene (application mobile)
"""

import re
from dataclasses import dataclass

from .voice import match_question, normalize

# --- Indices communs ----------------------------------------------------------

JOXE = r'\b[jxg]o[xs]'  # joxe, joxee, joxaat ; Scribe : « xose », « goxe »
DERET = r'\bd(?:e{1,2} ?re{1,2}[tv]?|rett?)\b'  # deret ; Scribe : « dereet », « dee ret », « dere »
MAYE = r'\bm(?:a{1,2}|e)ye?\b|\bdoo?n\b|\bdoom\b'  # maye (le don) ; Scribe : « may », « maaye » ; « don »
GIVE = rf'(?:{JOXE}|{DERET}|{MAYE})'
HOW_MANY = r'\b(?:ny|gn|n)a{1,2}t{1,2}a?\b'  # ñaata ; Scribe : « nata », « gnaata », « nyatta »
CAN = r'\bm[eu]n'  # mën, mënuma
ASK = rf'(?:{JOXE}|{DERET}|{CAN}|\bndax\b)'  # une question sur le don
WHAT = r'\b(?:def|naka|n?daka|lan)\b'  # faire, comment, quoi
GINNAAW = r'\bg[ia]n+a{1,2}w\b'  # ginnaaw (après) ; Scribe : « ginaw »
SICK = r'\b(?:fe{1,2}bar|fiebar|fi+ ?bar)\b'  # feebar (malade)
# Jeûner : « damay woor », « maa ngi woor », « koor » (le Ramadan). Pas « woor » seul :
# « wóor » (sûr) s'écrit pareil sans accent (« Ndax joxe deret dafa wóor ? »).
FAST = (
    r'\b(?:damay|dama|maa ?ngi|ma ?ngi|may|ngay|yaa ?ngi|dinaa) woo?r\b'
    r'|\b(?:koor|ramadan\w*|jeun\w*|ndogu\w*)\b'
)
# Un âge : un nombre juste avant « at » (« fukk ak juróom ñaari at », « 17 at »), pas « benn at ».
AGE = r'\b(?:\d{1,3}|fukki?|nyaari?|nyetti?|nyeenti?|juroomi?|ak (?:juroom )?benn) at\b'
# Après le don : « ba noppi », « ba pare », « ginnaaw », « su ma joxee ».
AFTER = rf'\bba (?:noppi|pare)\b|{GINNAAW}|\b[sb]u ma{{1,2}} [jxg]o[xs]e{{1,2}}\b'

# Sujets précis : une question qui en parle n'est pas une question générale
# (« Bu ma defee tatouage, ñaata weer laa wara xaar ? » parle du tatouage).
TOPICS = (
    r'\b(?:tatou\w*|palu\w*|tang|embe*|em|enceinte|garab|medicament\w*|regles?|tension|wasin\w*|'
    r'nam+pa\w*|allait\w*|koor|ramadan\w*|jeun\w*|operation|xarit|groupe?)\b'
)

# Salutation ou remerciement : seulement quand le donneur ne dit rien d'autre
# (« Jërëjëf, kañ laa mën a joxaat ? » est une question).
MAX_ALONE_WORDS = 6

# Questions de base proposées après une réponse fréquente (comme les suggestions de l'IA).
FOLLOW_UPS = {
    'where': {'fr': 'Où donner ?', 'wo': 'Fan laa mën a joxe deret ?'},
    'eligibility': {'fr': 'Puis-je donner ?', 'wo': 'Ndax mën naa joxe ?'},
    'prepare': {'fr': 'Comment me préparer ?', 'wo': 'Naka laay waajalee ?'},
}


@dataclass(frozen=True)
class Frequent:
    id: str
    wolof: str
    francais: str
    # Combinaisons d'indices : il suffit d'une, complète.
    cues: tuple
    # Carte de l'application à afficher sous la réponse.
    carte: str | None = None
    # La question ne compte pas si elle contient ceci.
    exclude: str | None = None
    # Seulement si le donneur ne dit rien d'autre (salut, merci) : phrase courte, sans autre question.
    alone: bool = False

    @property
    def clip(self):
        """Enregistrement de la réponse dans l'application (assets/audio/wo/<clip>.mp3)."""
        return f'assistant_{self.id}'


FREQUENT = (
    Frequent(
        'duree',
        "Jël deret bi, fukki minit rekk lay jël. Waaye dinga def lu jege benn waxtu ca centre ba : "
        "ñu dalal la, doktoor bi seet la, te nga lekk-lekk bu tuuti.",
        "La prise de sang dure dix minutes. Mais comptez près d'une heure au centre : "
        "l'accueil, le docteur, puis une petite collation.",
        cues=((HOW_MANY, r'\b(?:minit|minute|waxtu)'), (r'\byagg', GIVE)),
        exclude=TOPICS,
    ),
    Frequent(
        'douleur',
        "Déedéet, mettiwul. Dangay yëg puso bi tuuti rekk, ci njëlbéen bi.",
        "Non, ça ne fait pas mal. Vous sentez juste un peu l'aiguille, au début.",
        cues=(
            (r'\bpou?ss?(?:o|eau)\b', r'\bmet+i'),
            (r'\b(?:dafay?|du|dina) met+i', GIVE),
            (r'\bndax\b', r'\bdafay met+i\b'),
        ),
    ),
    Frequent(
        'manger_avant',
        "Waaw. Lekkal bu baax laata ngay ñëw, te naanal ndox mu bari. Bul ñëw te lekkuloo dara.",
        "Oui. Mangez bien avant de venir et buvez beaucoup d'eau. Ne venez pas sans avoir mangé.",
        cues=((r'\blekk', r'\blaata\b'), (r'\blekk(?:uma|ul|uloo)\b', GIVE)),
        carte='prepare',
        exclude=FAST,  # pendant le jeûne : voir « jeune »
    ),
    Frequent(
        'apres_don',
        "Bu nga joxee ba noppi, toogal ay minit te lekk tuuti rekk. Naanal ndox mu bari, "
        "te bul def liggéey bu metti ci bés boobu.",
        "Après le don, restez assis quelques minutes et mangez un peu. Buvez beaucoup, "
        "et pas de gros efforts ce jour-là.",
        cues=(
            (r'\bba (?:noppi|pare)\b', WHAT),
            (GINNAAW, WHAT),
            # « Su ma joxee deret ba pare, ndax mën naa liggéey ? »
            (AFTER, r'\b(?:li+g+e{1,2}y\w*|sport)\b'),
        ),
        exclude=rf'{HOW_MANY}|\bweer|{TOPICS}',
    ),
    Frequent(
        'fatigue',
        "Yenn saa yi dinga sonn tuuti, waaye du yàgg. Noppalul, lekkal, te naanal ndox mu bari.",
        "Parfois vous serez un peu fatigué, mais ça ne dure pas. Reposez-vous, mangez et buvez beaucoup.",
        cues=((r'\bson(?:n|nu|al)?\b', ASK),),
    ),
    Frequent(
        'quantite',
        "Dañuy jël benn poche deret rekk. Sa yaram dina ko defaraat ci ay ayu-bés yu néew.",
        "On prend une seule poche de sang. Votre corps la refait en quelques semaines.",
        cues=((HOW_MANY, DERET, r'\bje{1,2}l\b'), (r'\bbari\b', DERET, r'\bje{1,2}l\b')),
        exclude=rf'\b(?:minit|minute|waxtu|weer|yoon)|{TOPICS}',
    ),
    Frequent(
        'utilite',
        "Sa deret dafay dimbali nit ñu feebar ca hôpital yi : ñu am accident, jigéen ñuy wasin, "
        "ak xale yi. Benn maye mën na dimbali ba ñetti nit.",
        "Votre sang aide des malades à l'hôpital : des accidentés, des femmes qui accouchent, "
        "des enfants. Un don peut aider jusqu'à trois personnes.",
        cues=(
            (r'\bdef ak\b', DERET),
            (r'\bdimba ?li', r'\b(?:kan|lan|nit)\b'),
            (r'\blan\b', r'\bkoy def\b', DERET),
        ),
    ),
    Frequent(
        'paiement',
        "Déedéet, duñu fey. Joxe deret, ngir musal bakkani nit lañu koy def.",
        "Non, on n'est pas payé. On donne son sang pour sauver des vies.",
        cues=((r'\bf(?:e{1,2}|a)(?:y|ny)\b', ASK), (r'\bxaalis\b', ASK)),
    ),
    Frequent(
        'maladie_don',
        "Déedéet. Puso bi ak lépp li ñuy jëfandikoo, ay bees lañu, te ñu sànni leen ginnaaw benn maye.",
        "Non. L'aiguille et tout le matériel sont neufs, et on les jette après chaque don.",
        # « Puis-je attraper une maladie en donnant ? », pas « Je suis malade, puis-je donner ? ».
        cues=(
            (r'\bm[eu]n n?a{1,2} (?:am|japp) (?:fe{1,2}bar|fiebar|fi+ ?bar)\b', GIVE),
            (r'\bdafa wo{1,2}r\b', GIVE),
        ),
    ),
    Frequent(
        'frequence',
        "Góor mën na joxe ñeenti yoon ci benn at, jigéen ñetti yoon.",
        "Un homme peut donner quatre fois par an, une femme trois fois.",
        cues=((HOW_MANY, r'\byoon\b', r'\bat\b'),),
        exclude=TOPICS,
    ),
    Frequent(
        'delai',
        "Ginnaaw benn maye, góor dafay xaar ñetti weer, jigéen ñeenti weer, laata ñuy joxaat.",
        "Après un don, un homme attend trois mois, une femme quatre mois, avant de redonner.",
        cues=(
            (HOW_MANY, r'\bweer', r'\b[jxg]ox?aat|\bxaar\b|\bdig+ante\b'),
            (r'\bdig+ante\b', MAYE),
        ),
        exclude=TOPICS,
    ),
    Frequent(
        'conditions',
        "Ngir joxe deret, war nga am fukk ak juróom ñetti at ba juróom benn fukki at, am juróom fukki kilo "
        "walla lu ëpp, te wér. Doktoor bi dina la seet laata ngay joxe.",
        "Pour donner, il faut avoir de 18 à 60 ans, peser 50 kilos ou plus et être en bonne santé. "
        "Le docteur vous examine avant le don.",
        cues=(
            (r'\bkan\b', CAN, JOXE),
            (r'\blan\b', r'\bwar+a? (?:a )?am\b', JOXE),
            (HOW_MANY, r'\b(?:at|kilo)\b', r'\bam\b'),
            (r'\bkilo\b', JOXE),
            # Le donneur dit son âge : « Fukk ak juróom ñaari at laa am, ndax mën naa joxe ? »
            (AGE, r'\bam\b', ASK),
        ),
        carte='eligibility',
        exclude=rf'\byoon\b|{TOPICS}',
    ),
    Frequent(
        'groupe_inconnu',
        "Amul solo. Dinga ko xam ginnaaw sa maye bu jëkk.",
        "Ce n'est pas grave. Vous le saurez après votre premier don.",
        cues=((r'\bxam(?:uma|u ma|ul|ul ma)\b', r'\bgroup'),),
    ),
    Frequent(
        'accompagnant',
        "Waaw, mën nga ñëw ak moom. Su bëggee joxe itam, doktoor bi dina ko seet laata muy joxe.",
        "Oui, vous pouvez venir avec lui. S'il veut donner aussi, le docteur l'examinera avant qu'il donne.",
        cues=((r'\b(?:xarit|mbokk|morom|jabar|jekker)', rf'\b(?:nyew|nyow|dem|ande)\b|{JOXE}'),),
    ),
    Frequent(
        'cnts',
        "CNTS mooy Centre National de Transfusion Sanguine, ci Dakar. Moo dajale deret bi, "
        "te denc ko ngir hôpital yi.",
        "Le CNTS, c'est le Centre National de Transfusion Sanguine, à Dakar. Il collecte le sang "
        "et le garde pour les hôpitaux.",
        cues=((r'\bc ?[nm] ?t ?s\b', r'\b(?:lan|laan|lu|mooy|moy|def|defa)\b'),),
        exclude=r'\b(?:fan|ana|yoon|jege|woo?)\b',
    ),
    Frequent(
        'palu',
        "Xaaral ba nga wér. Doktoor bi ca centre ba dina la seet, te dina la wax kañ ngay mën a joxe.",
        "Attendez d'être guéri. Le docteur du centre vous examinera et vous dira quand vous pourrez donner.",
        cues=((r'\b(?:palu|paludisme|sibbiru)\b', ASK), (r'\byaram\b', r'\btang\b', ASK)),
    ),
    Frequent(
        'medicaments',
        "Waxal ko doktoor bi ca centre ba. Moo lay seet, te mooy wax ndax mën nga joxe.",
        "Dites-le au docteur du centre. C'est lui qui vous examine et qui dit si vous pouvez donner.",
        cues=((r'\b(?:garab|pirim|medicament|pilil|traitement)', ASK),),
    ),
    Frequent(
        'enceinte',
        "Déedéet, soo ëmbee doo mën a joxe. Soo wasinee ba noppi, doktoor bi dina la wax "
        "kañ ngay dellusi pour joxe.",
        "Non, enceinte, vous ne pouvez pas donner. Après l'accouchement, le docteur vous dira "
        "quand revenir donner.",
        cues=((r'\b(?:embe*|em|enceinte|am biir|wasin\w*)\b', rf'{ASK}|\bjigeen\b'),),
    ),
    Frequent(
        'allaitement',
        "Su ngay nàmpal, waxal ko doktoor bi ca centre ba. Moo lay seet, te mooy wax ndax mën nga joxe.",
        "Si vous allaitez, dites-le au docteur du centre. C'est lui qui vous examine et qui dit "
        "si vous pouvez donner.",
        cues=((r'\b(?:nam+pa\w*|allait\w*)', rf'{ASK}|\bjigeen\b'),),
    ),
    Frequent(
        'jeune',
        "Bul joxe deret bi ngay woor : war nga lekk te naan laata ngay joxe. "
        "Xaaral ba nga ndogu te lekk bu baax.",
        "Ne donnez pas votre sang pendant le jeûne : il faut avoir mangé et bu avant le don. "
        "Attendez d'avoir rompu le jeûne et bien mangé.",
        cues=((FAST, ASK),),
    ),
    Frequent(
        'peur_aiguille',
        "Bul ragal. Dangay yëg puso bi tuuti rekk, te du yàgg. Waxal ko infirmier bi ne danga ragal, "
        "dina la dimbali.",
        "N'ayez pas peur. Vous sentez juste un peu l'aiguille, et ça ne dure pas. Dites à l'infirmier "
        "que vous avez peur, il vous aidera.",
        cues=((r'\b(?:ragal\w*|tiit\w*)', rf'\b(?:p(?:ou|o|u)ss?(?:o|eau)|pi[kq]+i+r\w*|aiguille|piqu\w*)\b|{GIVE}'),),
    ),
    Frequent(
        'regles',
        "Doktoor bi ca centre ba moo lay seet te mooy wax ndax mën nga joxe. Lekkal bu baax "
        "te naanal ndox mu bari laata ngay ñëw.",
        "Le docteur du centre vous examine et vous dit si vous pouvez donner. Mangez bien "
        "et buvez beaucoup avant de venir.",
        cues=((r'\bregles?\b', ASK),),
    ),
    Frequent(
        'tatouage',
        "Bu nga defee tatouage, faaw nga xaar ay weer. Doktoor bi ca centre ba dina la wax kañ ngay ñëw.",
        "Après un tatouage, il faut attendre quelques mois. Le docteur du centre vous dira quand venir.",
        cues=((r'\btatou', rf'{ASK}|\bxaar\b'),),
    ),
    Frequent(
        'tension',
        "Doktoor bi dina natt sa tension laata ngay joxe, te mooy wax ndax mën nga joxe.",
        "Le docteur prend votre tension avant le don, et c'est lui qui dit si vous pouvez donner.",
        cues=((r'\btension\b', ASK),),
    ),
    Frequent(
        'malaise',
        "Su dee lu metti la, wooal SAMU léegi, ci quinze-quinze.",
        "Si c'est grave, appelez tout de suite le SAMU, au 15 15.",
        cues=((r'\byaram\b', r'\bba+xul\b'), (r'\bda+nu\b',), (SICK, r'\blo+l\b')),
        exclude=JOXE,
    ),
    Frequent(
        'docteur',
        "Mënuma la jokkoo ak doktoor fii. Waaye ca centre ba, doktoor dina la seet laata ngay joxe.",
        "Je ne peux pas vous mettre en contact avec un docteur ici. Mais au centre, un docteur "
        "vous examine avant le don.",
        cues=((r'\b(?:dokt?oo?r|docteur|doctor|medecin)\b', r'\b(?:wax|jokk?oo?|waxtaan)\b'),),
        exclude=TOPICS,
    ),
    Frequent(
        'alerte',
        "Ubbil alerte bi, te bësal « Je viens donner ». Hôpital bi dina xam ne yaa ngi ñëw.",
        "Ouvrez l'alerte et appuyez sur « Je viens donner ». L'hôpital saura que vous arrivez.",
        cues=((r'\balerte', WHAT),),
        carte='alerts',
    ),
    Frequent(
        'appeler',
        "Bësal « Appeler », ci suufu turu centre bi.",
        "Appuyez sur « Appeler », sous le nom du centre.",
        cues=(
            (r'\b(?:woo?|woote|telefon|appel\w*|nimero|numero)\b', r'\b(?:centre|hopital|lopitaan|cnts)\b'),
        ),
        carte='where',
    ),
    Frequent(
        'merci',
        "Ñoo ko bokk ! Jërëjëf ci li ngay joxe sa deret.",
        "Je vous en prie ! Merci à vous de donner votre sang.",
        cues=((r'\bj[ae]r[ae]? ?j[ae]?[eu]f\b',),),
        alone=True,
    ),
    Frequent(
        'salut',
        "Maalekum salaam ! Lan nga bëgg xam ?",
        "Bonjour ! Que voulez-vous savoir ?",
        cues=(
            (r'\b(?:as+)?sala{1,2}m(?:u|a)?\b|\bas+ala+\b',),
            (r'\bma{1,2}le[iy]?kum\b|\ba?le{1,2}[iy]?kum\b|\bala[iy]kum\b',),
            (r'\bnanga def\b',),
        ),
        alone=True,
    ),
)

# Question sans lien avec le don de sang (l'IA le signale) : jamais reconnue par mots-clés.
OFF_TOPIC = Frequent(
    'hors_sujet',
    "Jéggalu, ci mbirum maye deret rekk laa lay mën a dimbali.",
    "Désolé, je peux vous aider seulement pour le don de sang.",
    cues=(),
)

BY_ID = {entry.id: entry for entry in FREQUENT}

# Questions dites en français dont la réponse est prête : elle est donnée en français.
FRENCH_GREETING = re.compile(r'(?:bonjour|bonsoir|salut|coucou)(?: (?:jappo|a vous|a tous|docteur|ca va))*')
FRENCH_TATTOO = re.compile(r'(?=.*\btatou)(?=.*\b(?:je|on)\b)(?=.*\b(?:donner|don|attendre)\b).*')

_COMPILED = {
    entry.id: (
        tuple(tuple(re.compile(cue) for cue in combination) for combination in entry.cues),
        re.compile(entry.exclude) if entry.exclude else None,
    )
    for entry in FREQUENT
}


def frequent_scores(text):
    """Pour chaque réponse reconnue : le nombre d'indices de sa meilleure combinaison."""
    normalized = normalize(text)
    alone = len(normalized.split()) <= MAX_ALONE_WORDS and match_question(text) is None
    scores = {}
    for entry in FREQUENT:
        combinations, exclude = _COMPILED[entry.id]
        if entry.alone and not alone:
            continue
        if exclude is not None and exclude.search(normalized):
            continue
        found = [len(cues) for cues in combinations if all(cue.search(normalized) for cue in cues)]
        if found:
            scores[entry.id] = max(found)
    return scores


def match_frequent(text):
    """La réponse fréquente à cette question, ou None (la question part alors vers l'IA)."""
    scores = frequent_scores(text)
    if not scores:
        return None
    best = max(scores.values())
    winners = [key for key, score in scores.items() if score == best]
    return BY_ID[winners[0]] if len(winners) == 1 else None


def match_french(text):
    """« Bonjour » dit seul, ou un tatouage : la réponse est toute prête, en français, sans attendre l'IA."""
    said = normalize(text).strip()
    if FRENCH_GREETING.fullmatch(said):
        return BY_ID['salut']
    # Un autre sujet dans la question (médicament, paludisme…) : l'IA répond à l'ensemble.
    others = re.search(TOPICS, re.sub(r'\btatou\w*', '', said))
    return BY_ID['tatouage'] if FRENCH_TATTOO.fullmatch(said) and not others else None


def follow_ups(card):
    """Deux questions de base à proposer ensuite, autres que celle de ``card``."""
    return [question for key, question in FOLLOW_UPS.items() if key != card][:2]


def frequent_reply(entry, language=None):
    """Réponse prête pour l'API : le texte enregistré, son MP3 dans l'application, des questions de base.

    ``language`` 'fr' (le donneur a choisi le français) : le texte français, dit par la voix générée.
    """
    french = language == 'fr'
    return {
        'carte': entry.carte,
        'centre': None,
        'enregistree': False,
        'reponse': {
            'langue': 'fr' if french else 'wo',
            'wolof': entry.wolof,
            'francais': entry.francais,
            'clip': None if french else entry.clip,
        },
        'suggestions': follow_ups(entry.carte),
        'source': 'frequente',
        'a_retenir': [],
    }


# --- Questions de base dites simplement ------------------------------------------
#
# « Fan laa mën a joxe deret ? », « Kañ laa mën a joxaat ? »… : l'application a
# déjà la réponse (sa carte et son enregistrement, calculés sur ses données).
# La question n'attend donc pas l'IA quand chacun de ses mots est un mot de sa
# question de base (orthographes de Scribe comprises). Un mot de plus, un jour
# (« ëllëg »), un lieu, un centre précis, « lu tax », une maladie, du français,
# et la question part vers l'IA, qui sait y répondre.

_BASE_COMMON = (
    r'laa?y?|a|m[eu]n|ma{1,2}y?|na{1,2}|bi|yi|ndax|man'
    r'|[jxg]o[xs]e{0,2}'  # joxe ; Scribe : « xose », « goxe »
    r'|d(?:e{1,2}re{1,2}[tv]?|ee|rett?)|ret'  # deret ; Scribe : « dereet », « dee ret »
)
BASE_WORDS = {
    'where': r'fan|ana|centre|[hl]?opita\w*|gena?|jege|mooy|moy|dama|begg|dem',
    'eligibility': r'kany|[jxg]o[xs]?(?:aat|eet|eeti|ati)|tey|leegi|ban|bes|jamono|dinaa?',
    'prepare': r'naka|wa{1,2}j\w*|laata|lan|war+a?|def|ngay|nga',
    'alerts': r'ana|alertes?|am|ku|soxlaa?|urgence|tey|leegi',
}
# En français, seulement pour le secours quand l'IA est en panne : sinon l'IA
# répond en français (les enregistrements de l'application sont en wolof).
_BASE_COMMON_FR = r'est|ce|que?|je|j|me|m|mon|le|la|les|l|du|des|de|d|il|y|a|t|on|sang|donner|don|puis|peux'
BASE_WORDS_FR = {
    'where': r'ou|aller|trouver|centres?|hopital|quel|plus|proche|pres',
    'eligibility': r'quand|redonner|prochain|aujourd|hui|maintenant|apte',
    'prepare': r'comment|preparer|faire|avant|quoi|dois|manger|boire',
    'alerts': r'alertes?|urgences?|besoin',
}
_BASE = {card: re.compile(rf'(?:{_BASE_COMMON}|{words})') for card, words in BASE_WORDS.items()}
_BASE_OR_FR = {
    card: re.compile(rf'(?:{_BASE_COMMON}|{words}|{_BASE_COMMON_FR}|{BASE_WORDS_FR[card]})')
    for card, words in BASE_WORDS.items()
}


def match_base(text, *, french=False):
    """La question de base dite simplement ('where', 'eligibility', 'prepare', 'alerts'), sinon None.

    ``french`` : accepter aussi la question dite simplement en français (secours sans IA).
    """
    card = match_question(text)
    if card is None:
        return None
    words = (_BASE_OR_FR if french else _BASE)[card]
    return card if all(words.fullmatch(word) for word in normalize(text).split()) else None
