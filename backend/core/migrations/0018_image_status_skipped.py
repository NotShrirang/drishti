from django.db import migrations, models


class Migration(migrations.Migration):
    """New image status "skipped". Only the list of choices changes, not the table."""

    dependencies = [
        ('core', '0017_scheduled_downtime'),
    ]

    operations = [
        migrations.AlterField(
            model_name='image',
            name='status',
            field=models.CharField(
                choices=[
                    ('inferred', 'Inferred'),
                    ('being_annotated', 'Being Annotated'),
                    ('annotated', 'Annotated'),
                    ('verified', 'Verified'),
                    ('skipped', 'Skipped'),
                ],
                default='inferred',
                max_length=20,
            ),
        ),
    ]
