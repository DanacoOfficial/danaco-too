# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Zgodność koperty rdzenia z contracts/schemas/contract.json (stdlib, bez Starlette)."""

import json
import unittest
from dataclasses import fields
from pathlib import Path

from danaco_too.envelope import nowa_koperta
from danaco_too_contract import (
    ERRORS,
    EVENT_PAYLOADS,
    AutonomyLevel,
    ContractValidationError,
    Envelope,
    EnvelopeStatus,
    OrderState,
)

KONTRAKT = json.loads(
    (Path(__file__).resolve().parents[3] / "contracts" / "schemas" / "contract.json").read_text(encoding="utf-8")
)
POLA_KOPERTY = [pole["name"] for pole in KONTRAKT["envelope"]["fields"]]
POLA_WYMAGANE = [pole["name"] for pole in KONTRAKT["envelope"]["fields"] if pole["required"]]


class TestKopertaZgodnaZKontraktem(unittest.TestCase):
    def test_koperta_ma_dokladnie_pola_z_kontraktu(self) -> None:
        self.assertEqual(
            POLA_KOPERTY,
            ["type", "id", "sessionId", "payload", "status", "timestamp", "seq", "correlationId"],
        )
        # pola wymagane (v0) + opcjonalne seq i correlationId (kontrakt 0.2, decyzja „Kanał: WebSocket + SSE/HTTP”)
        self.assertEqual(POLA_WYMAGANE, ["type", "id", "sessionId", "payload", "status", "timestamp"])
        self.assertEqual({pole.name for pole in fields(Envelope)}, set(POLA_KOPERTY))

    def test_nowa_koperta_zawiera_wszystkie_wymagane_pola(self) -> None:
        koperta = nowa_koperta("chat.message", "sesja-1", {"conversationId": "c", "text": "x"})
        self.assertEqual(list(koperta), POLA_WYMAGANE)
        self.assertIn(koperta["status"], [w["value"] for w in self._enum("EnvelopeStatus")])

    def test_koperta_bez_pola_jest_odrzucona(self) -> None:
        with self.assertRaises(ContractValidationError):
            Envelope.from_dict({"type": "chat.message", "id": "1"})

    def test_nieznany_status_jest_odrzucony(self) -> None:
        with self.assertRaises(ValueError):
            nowa_koperta("chat.message", "s", {}, status="niezdefiniowany")

    def test_enumy_zgodne_z_kontraktem(self) -> None:
        self.assertEqual([int(p) for p in AutonomyLevel], [0, 1, 2, 3])
        self.assertEqual(
            {w["value"] for w in self._enum("OrderState")}, {s.value for s in OrderState}
        )
        self.assertEqual(
            {w["value"] for w in self._enum("EnvelopeStatus")}, {s.value for s in EnvelopeStatus}
        )

    def test_ladunek_usuniecia_pamieci_ma_opcjonalne_potwierdzenie(self) -> None:
        from danaco_too_contract import MemoryDeleteRequest

        puste = MemoryDeleteRequest.from_dict({})
        self.assertIsNone(puste.confirmation)
        self.assertEqual(puste.to_dict(), {})
        potwierdzenie = {"method": "biometric", "signedAt": 1760000000, "signature": "c2ln"}
        z_potwierdzeniem = MemoryDeleteRequest.from_dict({"confirmation": potwierdzenie})
        self.assertEqual(z_potwierdzeniem.to_dict(), {"confirmation": potwierdzenie})
        with self.assertRaises(ContractValidationError):
            MemoryDeleteRequest.from_dict({"confirmation": {"method": "biometric"}})

    def test_zdarzenia_i_bledy_zgodne_z_kontraktem(self) -> None:
        self.assertEqual({z["type"] for z in KONTRAKT["events"]}, set(EVENT_PAYLOADS))
        self.assertEqual({b["code"] for b in KONTRAKT["errors"]}, set(ERRORS))
        for blad in KONTRAKT["errors"]:
            self.assertTrue(blad["message"].strip(), blad["code"])

    @staticmethod
    def _enum(nazwa: str) -> list[dict]:
        return next(e["values"] for e in KONTRAKT["enums"] if e["name"] == nazwa)


if __name__ == "__main__":
    unittest.main()
