from django.db import migrations, models


def create_default_badges(apps, schema_editor):
    from sang.gamification import DEFAULT_BADGES

    Badge = apps.get_model('sang', 'Badge')
    for spec in DEFAULT_BADGES:
        Badge.objects.get_or_create(code=spec['code'], defaults=spec)


class Migration(migrations.Migration):

    dependencies = [
        ('sang', '0014_region_dakar_uniquement'),
    ]

    operations = [
        migrations.RunPython(create_default_badges, migrations.RunPython.noop),
        migrations.AlterField(
            model_name='bloodrequest',
            name='rare_phenotype',
            field=models.CharField(blank=True, choices=[('bombay', 'Phénotype Bombay (Oh)'), ('rh_null', 'Rh nul'), ('kell_null', 'Kell nul (K0)'), ('duffy_null', 'Duffy négatif Fy(a-b-)'), ('u_negative', 'U négatif (S-s-U-)'), ('other', 'Autre (attesté par le CNTS)')], help_text='Les donneurs inscrits au registre de ce phénotype sont alertés dans toute la région de Dakar.', max_length=20, verbose_name='Phénotype rare requis'),
        ),
    ]
