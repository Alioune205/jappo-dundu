"""Reprend les sessions déjà connues : les jetons émis avant la création du compteur."""

from collections import Counter

from django.db import migrations


def forwards(apps, schema_editor):
    token_model = apps.get_model('token_blacklist', 'OutstandingToken')
    usage_model = apps.get_model('team', 'UsageHour')
    counts = Counter(
        (user_id, created_at.replace(minute=0, second=0, microsecond=0))
        for user_id, created_at in token_model.objects.filter(user__isnull=False, created_at__isnull=False)
        .values_list('user_id', 'created_at')
        .iterator()
    )
    usage_model.objects.bulk_create(
        [usage_model(user_id=user_id, hour=hour, sessions=n) for (user_id, hour), n in counts.items()],
        batch_size=1000,
        ignore_conflicts=True,
    )


class Migration(migrations.Migration):
    dependencies = [
        ('team', '0001_initial'),
        ('token_blacklist', '0012_alter_outstandingtoken_user'),
    ]

    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]
