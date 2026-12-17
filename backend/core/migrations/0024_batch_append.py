import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0023_dashboard_indexes'),
    ]

    operations = [
        migrations.AddField(
            model_name='batch',
            name='append_to',
            field=models.ForeignKey(
                blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL,
                related_name='additions', to='core.batch',
            ),
        ),
        migrations.AddField(
            model_name='batch',
            name='append_done',
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name='batch',
            name='append_skip_duplicates',
            field=models.BooleanField(default=True),
        ),
    ]
