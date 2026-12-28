import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    initial = True

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='UsageHour',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('hour', models.DateTimeField(help_text="Début de l'heure mesurée.", verbose_name='Heure')),
                ('sessions', models.PositiveIntegerField(default=0, verbose_name='Sessions')),
                (
                    'user',
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE, related_name='+', to=settings.AUTH_USER_MODEL
                    ),
                ),
            ],
            options={
                'verbose_name': "Heure d'utilisation",
                'verbose_name_plural': "Heures d'utilisation",
                'constraints': [models.UniqueConstraint(fields=('hour', 'user'), name='uniq_usage_hour_user')],
            },
        ),
    ]
