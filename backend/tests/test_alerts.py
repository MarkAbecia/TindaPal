from decimal import Decimal
from uuid import UUID

from app.domain.alerts import EXPO_BATCH, Alert, chunks, message, peso, push_messages, read_tickets

REF = UUID("aaaaaaaa-7777-4000-8000-000000000001")
STOCK = Alert(1, "low_stock", REF, "Kape", Decimal("4.00"), "sachet")
WALLET = Alert(2, "low_wallet", REF, "GCash", Decimal("400.00"), None)


def test_peso_formats_like_the_app() -> None:
    assert peso(Decimal("1234.5")) == "₱1,234.50"
    assert peso(Decimal("-200")) == "-₱200.00"


def test_messages_in_the_owners_language() -> None:
    assert message(STOCK, "en") == ("Paubos na: Kape", "Only 4 sachet left. Time to restock.")
    assert message(STOCK, "tl") == ("Paubos na: Kape", "4 sachet na lang ang natitira. Mamili na.")
    assert message(WALLET, "en") == ("Low balance: GCash", "GCash has ₱400.00 left. Top up soon.")
    assert message(WALLET, None) == (
        "Mababa na ang GCash",
        "₱400.00 na lang ang laman ng GCash. Mag-top up na.",
    )
    assert message(WALLET, "xx") == message(WALLET, "tl")  # unknown language: Tagalog


def test_one_message_per_owner_phone() -> None:
    msgs = push_messages(STOCK, [("ExponentPushToken[a]", "en"), ("ExponentPushToken[b]", "tl")])
    assert [m["to"] for m in msgs] == ["ExponentPushToken[a]", "ExponentPushToken[b]"]
    assert msgs[0]["data"] == {"kind": "low_stock", "id": str(REF)}
    assert msgs[1]["body"].startswith("4 sachet na lang")
    assert push_messages(STOCK, []) == []


def test_expo_takes_at_most_100_per_request() -> None:
    phones = [(f"ExponentPushToken[{i}]", None) for i in range(EXPO_BATCH + 1)]
    assert [len(c) for c in chunks(push_messages(STOCK, phones))] == [EXPO_BATCH, 1]


def test_tickets_name_dead_phones_and_keep_other_errors() -> None:
    phones = ["ExponentPushToken[ok]", "ExponentPushToken[gone]", "ExponentPushToken[x]"]
    sent = push_messages(STOCK, [(p, None) for p in phones])
    response = {
        "data": [
            {"status": "ok", "id": "t1"},
            {"status": "error", "details": {"error": "DeviceNotRegistered"}},
            {"status": "error", "message": "MessageRateExceeded"},
        ]
    }
    assert read_tickets(sent, response) == ({"ExponentPushToken[gone]"}, ["MessageRateExceeded"])
    top_level = {"errors": [{"code": "PUSH_TOO_MANY_EXPERIENCE_IDS"}]}
    assert read_tickets(sent, top_level) == (set(), ["PUSH_TOO_MANY_EXPERIENCE_IDS"])
    assert read_tickets(sent, {}) == (set(), [])
