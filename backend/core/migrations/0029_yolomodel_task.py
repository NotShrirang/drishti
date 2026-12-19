from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0028_ai_review_per_batch'),
    ]

    operations = [
        migrations.AddField(
            model_name='yolomodel',
            name='task',
            field=models.CharField(
                choices=[('detect', 'Object detection'), ('classify', 'Classification')],
                default='detect', max_length=10),
        ),
    ]
