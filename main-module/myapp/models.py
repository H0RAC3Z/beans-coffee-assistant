from django.db import models

# Create your models here.

# Holds a chat for 1 user
class Chat(models.Model):
    # Probably need composite key with id and a way to differentiate that this chat belongs to a user
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey("Order", on_delete=models.CASCADE)

# Order holds order details
class Order(models.Model):
    drink = models.CharField(max_length=256)
    milk_preference = models.CharField(max_length=128)
    temperature = models.PositiveSmallIntegerField() # enforces smaller range of integers
     