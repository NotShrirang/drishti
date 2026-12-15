from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0022_annotation_qa_issue_index'),
    ]

    operations = [
        migrations.AddIndex(
            model_name='image',
            index=models.Index(fields=['annotated_at'], name='images_annotated_at_idx'),
        ),
        migrations.AddIndex(
            model_name='image',
            index=models.Index(fields=['verified_at'], name='images_verified_at_idx'),
        ),
        migrations.AddIndex(
            model_name='image',
            index=models.Index(condition=models.Q(('verification_status', 'flagged')), fields=['assigned_to'], name='images_flagged_idx'),
        ),
    ]
