"""Owner push alerts: what a queued low-stock / low-wallet alert says, and what to make of the
Expo Push API's answer. Pure: no I/O."""

from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal
from typing import Any
from uuid import UUID

MAX_ATTEMPTS = 5  # then the alert stays unsent (the in-app card on Ulat still shows it)
EXPO_BATCH = 100  # Expo takes at most 100 messages per request
DEFAULT_LANGUAGE = "tl"  # an owner who never picked one

TEXT = {
    "en": {
        "low_stock": ("Paubos na: {name}", "Only {qty} {unit} left. Time to restock."),
        "low_wallet": ("Low balance: {name}", "{name} has {peso} left. Top up soon."),
    },
    "tl": {
        "low_stock": ("Paubos na: {name}", "{qty} {unit} na lang ang natitira. Mamili na."),
        "low_wallet": (
            "Mababa na ang {name}",
            "{peso} na lang ang laman ng {name}. Mag-top up na.",
        ),
    },
}


@dataclass(frozen=True)
class Alert:
    id: int
    kind: str  # low_stock | low_wallet
    ref_id: UUID
    name: str
    amount: Decimal  # stock units, or the wallet balance in pesos
    unit: str | None


def peso(amount: Decimal) -> str:
    sign = "-" if amount < 0 else ""
    return f"{sign}₱{abs(amount):,.2f}"


def message(alert: Alert, language: str | None) -> tuple[str, str]:
    title, body = TEXT.get(language or DEFAULT_LANGUAGE, TEXT[DEFAULT_LANGUAGE])[alert.kind]
    values = {
        "name": alert.name,
        "qty": int(alert.amount),
        "unit": alert.unit or "",
        "peso": peso(alert.amount),
    }
    return title.format(**values), body.format(**values).replace("  ", " ")


def push_messages(
    alert: Alert, recipients: Sequence[tuple[str, str | None]]
) -> list[dict[str, Any]]:
    """One message per owner phone (token, language)."""
    out = []
    for token, language in recipients:
        title, body = message(alert, language)
        out.append(
            {
                "to": token,
                "title": title,
                "body": body,
                "sound": "default",
                "data": {"kind": alert.kind, "id": str(alert.ref_id)},
            }
        )
    return out


def chunks(messages: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    return [messages[i : i + EXPO_BATCH] for i in range(0, len(messages), EXPO_BATCH)]


def read_tickets(
    sent: list[dict[str, Any]], response: dict[str, Any]
) -> tuple[set[str], list[str]]:
    """Expo answers one ticket per message, in order. Returns the tokens of phones that no longer
    take pushes (uninstalled app: forget them) and any other errors (kept on the alert)."""
    dead: set[str] = set()
    errors: list[str] = []
    for msg, ticket in zip(sent, response.get("data") or [], strict=False):
        if ticket.get("status") != "error":
            continue
        code = (ticket.get("details") or {}).get("error") or ticket.get("message") or "error"
        if code == "DeviceNotRegistered":
            dead.add(msg["to"])
        else:
            errors.append(str(code))
    for err in response.get("errors") or []:
        errors.append(str(err.get("code") or err.get("message") or "error"))
    return dead, errors
