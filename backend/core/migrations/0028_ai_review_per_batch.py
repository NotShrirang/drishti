from django.db import migrations, models


def copy_mode_to_batches(apps, schema_editor):
    """Every batch starts with the mode its project had, so nothing changes on the day of the update."""
    Project = apps.get_model('core', 'Project')
    Batch = apps.get_model('core', 'Batch')
    for project in Project.objects.exclude(ai_review_mode='off'):
        Batch.objects.filter(project=project).update(ai_review_mode=project.ai_review_mode)


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0027_ai_review_apply'),
    ]

    operations = [
        migrations.AddField(
            model_name='batch',
            name='ai_review_mode',
            field=models.CharField(choices=[('off', 'Off'), ('shadow', 'Shadow'), ('live', 'Live')], default='off', max_length=10),
        ),
        migrations.AddField(
            model_name='batch',
            name='ai_review_rules',
            field=models.TextField(blank=True, default=''),
        ),
        migrations.RunPython(copy_mode_to_batches, migrations.RunPython.noop),
        migrations.RemoveField(
            model_name='project',
            name='ai_review_mode',
        ),
    ]
