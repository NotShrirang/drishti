from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    """Classification task: a task type on the project, and one class per image."""

    dependencies = [
        ('core', '0019_project'),
    ]

    operations = [
        migrations.AddField(
            model_name='project',
            name='task_type',
            field=models.CharField(
                choices=[('detection', 'Object detection'), ('classification', 'Classification')],
                default='detection', max_length=20,
            ),
        ),
        migrations.AddField(
            model_name='image',
            name='class_label',
            field=models.ForeignKey(
                blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL,
                related_name='classified_images', to='core.classlabel',
            ),
        ),
    ]
