from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse

from .models import Chat, Order, OrderItem


class ManualDrinkRemovalTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username="coffee-customer", password="test-password")
        self.client.force_login(self.user)
        self.chat = Chat.objects.create(user=self.user)
        self.order = Order.objects.create(chat=self.chat, current_step=2)
        self.url = reverse("chat_action", args=[self.chat.id])

    @patch("myapp.views._generate_with_groq", return_value="Removed the brewed coffee from your order.")
    def test_text_request_removes_the_named_drink_from_the_order(self, _generate):
        OrderItem.objects.create(order=self.order, position=0, drink="brewed coffee", size="medium")
        OrderItem.objects.create(order=self.order, position=1, drink="mocha", size="large")
        self.order.current_item_index = 1
        self.order.save(update_fields=["current_item_index"])

        response = self.client.post(
            self.url,
            data='{"answer":"Remove the brewed coffee from my order."}',
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(list(self.order.items.values_list("position", "drink")), [(0, "mocha")])
        self.order.refresh_from_db()
        self.assertEqual(self.order.current_item_index, 0)
        self.assertEqual(self.order.current_step, 2)
        self.assertIn("Removed the brewed coffee from your order.", response.json()["messages"][-1]["content"])
        _generate.assert_called_once()

    @patch("myapp.views._generate_with_groq")
    def test_text_request_for_missing_drink_does_not_remove_another_item(self, generate):
        item = OrderItem.objects.create(order=self.order, position=0, drink="mocha")

        response = self.client.post(
            self.url,
            data='{"answer":"Remove the latte from my order."}',
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(OrderItem.objects.filter(pk=item.pk).exists())
        self.assertIn("nothing was removed", response.json()["messages"][-1]["content"])
        generate.assert_not_called()

    @patch("myapp.views._generate_with_groq", return_value="Removed the mocha from your order.")
    def test_generic_text_request_removes_only_drink_when_order_has_one(self, _generate):
        OrderItem.objects.create(order=self.order, position=0, drink="mocha")

        response = self.client.post(
            self.url,
            data='{"answer":"Please remove this drink."}',
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.order.items.exclude(drink="").count(), 0)
        self.order.refresh_from_db()
        self.assertEqual(self.order.current_step, 0)
        self.assertIn("What drink would you like?", response.json()["messages"][-1]["content"])
        _generate.assert_called_once()

    @patch("myapp.views._interpret_with_groq", return_value=None)
    @patch("myapp.views._generate_with_groq")
    def test_negated_removal_request_does_not_remove_drink(self, generate, interpret):
        item = OrderItem.objects.create(order=self.order, position=0, drink="mocha")

        response = self.client.post(
            self.url,
            data='{"answer":"Please do not remove the mocha."}',
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(OrderItem.objects.filter(pk=item.pk).exists())
        generate.assert_not_called()
        interpret.assert_called_once()

        response = self.client.post(
            self.url,
            data='{"answer":"I don\'t want the mocha removed."}',
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(OrderItem.objects.filter(pk=item.pk).exists())

    @patch("myapp.views._generate_with_groq", return_value="Removed the americano from your order.")
    def test_request_to_get_rid_of_drink_at_summary_removes_it(self, _generate):
        OrderItem.objects.create(
            order=self.order, position=0, drink="latte", size="large", temperature="iced",
            milk_preference="oat", extras="espresso shot", quantity=6,
        )
        OrderItem.objects.create(
            order=self.order, position=1, drink="mocha", size="small", temperature="hot",
            milk_preference="whole", extras="vanilla", quantity=4,
        )
        OrderItem.objects.create(
            order=self.order, position=2, drink="americano", size="medium", temperature="iced",
            milk_preference="soy", extras="espresso shot", quantity=6,
        )
        self.order.current_step = 9
        self.order.current_item_index = 2
        self.order.save(update_fields=["current_step", "current_item_index"])

        response = self.client.post(
            self.url,
            data='{"answer":"I want to get rid of the Americano."}',
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(list(self.order.items.values_list("position", "drink")), [(0, "latte"), (1, "mocha")])
        summary = response.json()["messages"][-1]["content"]
        self.assertIn("6 large iced latte", summary)
        self.assertIn("4 small hot mocha", summary)
        self.assertNotIn("6 medium iced americano", summary.casefold())
        _generate.assert_called_once()
