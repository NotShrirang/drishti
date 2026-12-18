import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    """A model on the Models page can point at the training run it came from."""

    dependencies = [
        ('core', '0024_batch_append'),
    ]

    operations = [
        migrations.AddField(
            model_name='yolomodel',
            name='source_run',
            field=models.ForeignKey(
                blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL,
                related_name='models', to='core.trainingrun',
            ),
        ),
    ]
