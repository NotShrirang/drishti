from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


def put_batches_in_default_project(apps, schema_editor):
    """Every batch that exists today goes into one default project."""
    Project = apps.get_model('core', 'Project')
    Batch = apps.get_model('core', 'Batch')
    if not Batch.objects.filter(project__isnull=True).exists():
        return
    project = Project.objects.filter(is_default=True, is_deleted=False).order_by('id').first()
    if project is None:
        project = Project.objects.create(name='General', is_default=True)
    Batch.objects.filter(project__isnull=True).update(project=project)


class Migration(migrations.Migration):
    """Projects: a group of batches. Existing batches go into a default project."""

    dependencies = [
        ('core', '0018_image_status_skipped'),
    ]

    operations = [
        migrations.CreateModel(
            name='Project',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(max_length=255)),
                ('description', models.TextField(blank=True, default='')),
                ('is_default', models.BooleanField(default=False)),
                ('is_deleted', models.BooleanField(default=False)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('created_by', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='projects', to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'db_table': 'projects',
                'ordering': ['name'],
            },
        ),
        migrations.AddField(
            model_name='batch',
            name='project',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='batches', to='core.project'),
        ),
        migrations.RunPython(put_batches_in_default_project, migrations.RunPython.noop),
    ]
