from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("myapp", "0003_remove_order_drink_remove_order_extras_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="chat",
            name="title_customized",
            field=models.BooleanField(default=False),
        ),
    ]
