from datetime import datetime, timedelta
import re

from django.utils import timezone

from .models import OrderItem


ORDER_STEPS = [
    ("drink", "What drink would you like? Choose latte, cappuccino, americano, mocha, or brewed coffee.",
     {"latte", "cappuccino", "americano", "mocha", "brewed coffee"}),
    ("size", "What size would you like: small, medium, or large?", {"small", "medium", "large"}),
    ("milk_preference", "What milk would you like: whole, 2%, skim, oat, soy, almond, or none?",
     {"whole", "2%", "skim", "oat", "soy", "almond", "none"}),
    ("temperature", "Would you like that hot or iced?", {"hot", "iced"}),
    ("extras", "Any extras? Choose vanilla, caramel, an espresso shot, whipped cream, or none.",
     {"vanilla", "caramel", "espresso shot", "whipped cream", "none"}),
    ("quantity", "How many of this drink would you like? This count applies only to this drink. Enter 1 to 10.", None),
    ("add_another", "Would you like to add another drink to this order?", {"yes", "no"}),
    ("pickup_time", "Choose a pickup date and time at least 20 minutes from now.", None),
    ("customer_name", "What name should we put on the order?", None),
]
QUICK_CHOICES = {
    "drink": ["latte", "cappuccino", "americano", "mocha", "brewed coffee"],
    "size": ["small", "medium", "large"],
    "milk_preference": ["whole", "2%", "skim", "oat", "soy", "almond", "none"],
    "temperature": ["hot", "iced"],
    "extras": ["vanilla", "caramel", "espresso shot", "whipped cream", "none"],
    "add_another": ["yes", "no"],
}
ORDER_TITLE_PROMPT = "What would you like to name this order so it’s easy to find in your chats?"


def current_item(order):
    return order.items.filter(position=order.current_item_index).first()


def requested_drink_removal(answer):
    normalized = answer.casefold()
    removal_action = r"(?:remove(?:d)?|delete|drop|take\s+(?:off|out)|get\s+rid\s+of)"
    if (
        re.search(
            rf"\b(?:don['’]t|do not|never|shouldn['’]t|should not)\s+"
            rf"(?:(?:want|need)\s+to\s+)?{removal_action}\b",
            normalized,
        )
        or re.search(
            r"\b(?:don['’]t|do not|shouldn['’]t|should not)\s+want\b.*\bremov(?:e|ed)\b",
            normalized,
        )
        or re.search(r"^\s*(?:should i|would it help if i)\b", normalized)
    ):
        return None

    wants_removed = re.search(r"\b(?:don['’]t|do not|no longer)\s+want\b", normalized)
    if not wants_removed and not re.search(rf"\b{removal_action}\b", normalized):
        return None

    drink_choices = ORDER_STEPS[0][2]
    for drink in sorted(drink_choices, key=len, reverse=True):
        if re.search(rf"\b{re.escape(drink)}\b", normalized):
            return drink
    if re.search(r"\b(?:drink|item|one|it|that|this)\b", normalized):
        return ""
    return None


def remove_order_item(order, item):
    remaining_items = list(order.items.exclude(id=item.id))
    removed_position = item.position
    was_current_item = removed_position == order.current_item_index
    was_before_current = removed_position < order.current_item_index
    item.delete()

    if not remaining_items:
        OrderItem.objects.create(order=order, position=0)
        order.current_item_index = 0
        order.current_step = 0
        order.pickup_time = ""
        order.customer_name = ""
    else:
        for position, remaining_item in enumerate(remaining_items):
            if remaining_item.position != position:
                remaining_item.position = position
                remaining_item.save(update_fields=["position"])
        if was_before_current:
            order.current_item_index -= 1
        elif was_current_item:
            order.current_item_index = min(removed_position, len(remaining_items) - 1)
            if order.current_step < 6:
                order.current_step = 6

    order.save(update_fields=["current_item_index", "current_step", "pickup_time", "customer_name"])


def prompt_for(order):
    if order.current_step < len(ORDER_STEPS):
        field, prompt, _ = ORDER_STEPS[order.current_step]
        if field == "quantity":
            item = current_item(order)
            drink = item.drink if item and item.drink else "drink"
            return (
                f"How many of this drink would you like? This count applies only to the {drink}. "
                "Enter 1 to 10."
            )
        return prompt
    return summary_prompt(order)


def format_pickup_time(value):
    try:
        pickup_at = datetime.fromisoformat(value)
    except (TypeError, ValueError):
        return value
    offset = pickup_at.strftime("%z")
    timezone_label = f"UTC{offset[:3]}:{offset[3:]}" if offset else ""
    return f"{pickup_at.strftime('%b %d, %Y at %I:%M %p')} ({timezone_label})".strip()


def summary_prompt(order):
    items = []
    for item in order.items.all():
        extras = item.extras if item.extras else "none"
        items.append(
            f"{item.quantity} {item.size} {item.temperature} {item.drink} with "
            f"{item.milk_preference} milk, extras: {extras}"
        )
    drinks = " and ".join(items)
    return (
        f"Please check your order: {drinks}. Pickup at {format_pickup_time(order.pickup_time)}, "
        f"under {order.customer_name}. "
        "Payment is simulated as pay at pickup. Is this correct?"
    )


def validate_answer(field, raw_answer):
    if field == "customer_name":
        name = raw_answer.strip()
        if not name:
            return None, "Please enter a name using letters only, with one space between words."
        if len(name) > 80:
            return None, "Please use a name under 80 characters."
        if "  " in name or any(not character.isalpha() and character != " " for character in name):
            return None, "Please use letters only, with one space between words."
        return name, None

    value = " ".join(raw_answer.strip().split())
    if not value:
        return None, "I didn’t catch that. Please enter an answer, or use Back to change an earlier detail."

    choices = next((choices for step_field, _, choices in ORDER_STEPS if step_field == field), None)
    if choices is not None:
        if field == "extras":
            requested = [part.strip().casefold().strip(" .!?") for part in value.replace(" and ", ",").split(",")]
            requested = [part.removeprefix("a ").removeprefix("an ").removeprefix("the ") for part in requested]
            requested = [part.replace("expresso shot", "espresso shot") for part in requested]
            if requested == ["none"]:
                return "none", None
            if requested and all(part in choices - {"none"} for part in requested):
                canonical = {choice.casefold(): choice for choice in choices}
                return ", ".join(canonical[part] for part in dict.fromkeys(requested)), None
        normalized = value.casefold().removesuffix(".")
        if normalized not in choices:
            prompt = next(prompt for step_field, prompt, _ in ORDER_STEPS if step_field == field)
            return None, f"That option isn’t on our short menu. {prompt}"
        canonical = {choice.casefold(): choice for choice in choices}[normalized]
        return canonical, None

    if field == "quantity":
        if not value.isdecimal() or not 1 <= int(value) <= 10:
            return None, "Please enter a number from 1 to 10."
        return int(value), None

    if field == "pickup_time":
        try:
            pickup_at = datetime.fromisoformat(value)
        except ValueError:
            return None, "Please choose a pickup date and time using the date and time picker."
        if timezone.is_naive(pickup_at):
            return None, "Please choose a pickup date and time using the date and time picker."
        if pickup_at.second or pickup_at.microsecond:
            return None, "Please choose a pickup time to the nearest minute."
        if pickup_at < timezone.now() + timedelta(minutes=20):
            return None, "Please choose a pickup time at least 20 minutes from now."
        return pickup_at.isoformat(timespec="minutes"), None
    return value, None


