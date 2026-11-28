from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("myapp", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="order",
            name="edit_return_step",
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
    ]
