import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0029_yolomodel_task'),
    ]

    operations = [
        migrations.AddField(
            model_name='notification',
            name='training_run',
            field=models.ForeignKey(
                blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL,
                related_name='+', to='core.trainingrun'),
        ),
    ]
