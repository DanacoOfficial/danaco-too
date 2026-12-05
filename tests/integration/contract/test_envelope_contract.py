# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/integration/contract/test_envelope_contract.py
# Responsibility:   Implements test_envelope_contract.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Zgodność koperty rdzenia z contracts/schemas/contract.json (stdlib, bez Starlette)."""

import json
import unittest
from dataclasses import fields
from pathlib import Path

from danaco_too.envelope import new_envelope
from danaco_too_contract import (
    ERRORS,
    EVENT_PAYLOADS,
    AutonomyLevel,
    ContractValidationError,
    Envelope,
    EnvelopeStatus,
    OrderState,
)

CONTRACT = json.loads(
    (Path(__file__).resolve().parents[3] / "contracts" / "schemas" / "contract.json").read_text(encoding="utf-8")
)
ENVELOPE_FIELDS = [field["name"] for field in CONTRACT["envelope"]["fields"]]
REQUIRED_FIELDS = [field["name"] for field in CONTRACT["envelope"]["fields"] if field["required"]]


class TestEnvelopeMatchesContract(unittest.TestCase):
    def test_envelope_has_exactly_contract_fields(self) -> None:
        self.assertEqual(
            ENVELOPE_FIELDS,
            ["type", "id", "sessionId", "payload", "status", "timestamp", "seq", "correlationId"],
        )
        # Pola wymagane (v0) oraz opcjonalne seq i correlationId pochodzą z kontraktu 0.2 (decyzja „Kanał: WebSocket + SSE/HTTP”).
        self.assertEqual(REQUIRED_FIELDS, ["type", "id", "sessionId", "payload", "status", "timestamp"])
        self.assertEqual({field.name for field in fields(Envelope)}, set(ENVELOPE_FIELDS))

    def test_new_envelope_contains_all_required_fields(self) -> None:
        envelope = new_envelope("chat.message", "session-1", {"conversationId": "c", "text": "x"})
        self.assertEqual(list(envelope), REQUIRED_FIELDS)
        self.assertIn(envelope["status"], [w["value"] for w in self._enum("EnvelopeStatus")])

    def test_envelope_without_field_is_rejected(self) -> None:
        with self.assertRaises(ContractValidationError):
            Envelope.from_dict({"type": "chat.message", "id": "1"})

    def test_unknown_status_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            new_envelope("chat.message", "s", {}, status="undefined")

    def test_enums_match_contract(self) -> None:
        self.assertEqual([int(p) for p in AutonomyLevel], [0, 1, 2, 3])
        self.assertEqual(
            {w["value"] for w in self._enum("OrderState")}, {s.value for s in OrderState}
        )
        self.assertEqual(
            {w["value"] for w in self._enum("EnvelopeStatus")}, {s.value for s in EnvelopeStatus}
        )

    def test_memory_deletion_payload_has_optional_confirmation(self) -> None:
        from danaco_too_contract import MemoryDeleteRequest

        empty_items = MemoryDeleteRequest.from_dict({})
        self.assertIsNone(empty_items.confirmation)
        self.assertEqual(empty_items.to_dict(), {})
        confirmation = {"method": "biometric", "signedAt": 1760000000, "signature": "c2ln"}
        with_confirmation = MemoryDeleteRequest.from_dict({"confirmation": confirmation})
        self.assertEqual(with_confirmation.to_dict(), {"confirmation": confirmation})
        with self.assertRaises(ContractValidationError):
            MemoryDeleteRequest.from_dict({"confirmation": {"method": "biometric"}})

    def test_events_and_errors_match_contract(self) -> None:
        self.assertEqual({z["type"] for z in CONTRACT["events"]}, set(EVENT_PAYLOADS))
        self.assertEqual({b["code"] for b in CONTRACT["errors"]}, set(ERRORS))
        for error in CONTRACT["errors"]:
            self.assertTrue(error["message"].strip(), error["code"])

    @staticmethod
    def _enum(name: str) -> list[dict]:
        return next(e["values"] for e in CONTRACT["enums"] if e["name"] == name)


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
