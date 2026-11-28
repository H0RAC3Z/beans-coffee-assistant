import uuid

from django.conf import settings
from django.db import models


class Chat(models.Model):
    """A coffee-order conversation owned by one signed-in user."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="chats")
    title = models.CharField(max_length=120, default="New coffee order")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]

    def __str__(self):
        return self.title


class Order(models.Model):
    """The details collected by Beans during a single chat."""

    chat = models.OneToOneField(Chat, on_delete=models.CASCADE, related_name="order")
    drink = models.CharField(max_length=80, blank=True)
    size = models.CharField(max_length=20, blank=True)
    milk_preference = models.CharField(max_length=40, blank=True)
    temperature = models.CharField(max_length=20, blank=True)
    extras = models.CharField(max_length=160, blank=True)
    quantity = models.PositiveSmallIntegerField(null=True, blank=True)
    pickup_time = models.CharField(max_length=80, blank=True)
    customer_name = models.CharField(max_length=80, blank=True)
    current_step = models.PositiveSmallIntegerField(default=0)
    edit_return_step = models.PositiveSmallIntegerField(null=True, blank=True)
    confirmed = models.BooleanField(default=False)

    def __str__(self):
        return f"Order for {self.chat.title}"


class Message(models.Model):
    class Role(models.TextChoices):
        BEAN = "bean", "Bean"
        USER = "user", "User"

    chat = models.ForeignKey(Chat, on_delete=models.CASCADE, related_name="messages")
    role = models.CharField(max_length=8, choices=Role.choices)
    content = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]

    def __str__(self):
        return f"{self.get_role_display()}: {self.content[:50]}"
