# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/integration/contract/test_routes_contract.py
# Responsibility:   Implements test_routes_contract.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Zgodność tras rdzenia z contracts/schemas/contract.json: każda trasa HTTP jest w kontrakcie i odwrotnie; kody błędów istnieją."""

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
CONTRACT = json.loads((ROOT / "contracts" / "schemas" / "contract.json").read_text(encoding="utf-8"))
SOURCES = sorted((ROOT / "services" / "core" / "src" / "danaco_too").rglob("*.py"))

try:
    from danaco_too.application import create_app
    from starlette.routing import Route, WebSocketRoute

    MISSING = None
except (ImportError, RuntimeError) as error:
    MISSING = error


def contract_routes() -> set[tuple[str, str]]:
    result = set()
    for event in CONTRACT["events"]:
        if "route" in event:
            method, path = event["route"].split(" ", 1)
            result.add((method, path))
    return result


class TestContractRoutes(unittest.TestCase):
    @unittest.skipIf(MISSING is not None, f"brak zależności: {MISSING}")
    def test_app_routes_are_exactly_contract_routes(self) -> None:
        app = create_app()
        from_app = set()
        for route in app.routes:
            if isinstance(route, Route):
                path = re.sub(r"\{(\w+):\w+\}", r"{\1}", route.path)  # Wzorzec {nr:int} zamienia się na {nr}.
                from_app |= {(m, path) for m in route.methods if m not in {"HEAD", "OPTIONS"}}
            else:
                self.assertIsInstance(route, WebSocketRoute)
                self.assertEqual(route.path, "/ws")
        self.assertEqual(from_app - contract_routes(), set(), "trasy bez wpisu w kontrakcie")
        self.assertEqual(contract_routes() - from_app, set(), "wpisy kontraktu bez trasy")

    def test_contract_routes_are_under_api(self) -> None:
        for _, path in contract_routes():
            self.assertTrue(path.startswith("/api/"), path)

    def test_every_error_code_used_in_code_is_in_contract(self) -> None:
        defined = {b["code"] for b in CONTRACT["errors"]}
        used = set()
        for file in SOURCES:
            used |= set(re.findall(r"""["'](E_[A-Z_]+)["']""", file.read_text(encoding="utf-8")))
        self.assertEqual(used - defined, set())
        # Kody, które API faktycznie zwraca w kodzie rdzenia, są pokryte.
        unused = defined - used
        self.assertLessEqual(unused, {"E_CONTRACT_VERSION"})

    def test_responses_and_payloads_point_to_existing_types(self) -> None:
        types = {t["name"] for t in CONTRACT["types"]}
        for event in CONTRACT["events"]:
            self.assertIn(event["payload"], types, event["type"])
            if "response" in event:
                self.assertIn(event["response"], types, event["type"])

    def test_memory_deletion_carries_optional_confirmation_and_device_revocation_is_not_critical(self) -> None:
        events = {z["type"]: z for z in CONTRACT["events"]}
        types = {t["name"]: t for t in CONTRACT["types"]}
        self.assertEqual(events["memory.delete"]["payload"], "MemoryDeleteRequest")
        fields = {p["name"]: p for p in types["MemoryDeleteRequest"]["fields"]}
        self.assertEqual(set(fields), {"confirmation"})
        self.assertEqual(fields["confirmation"]["type"], "type:CredentialConfirmation")
        self.assertFalse(fields["confirmation"]["required"], "potwierdzenie dotyczy tylko usunięcia twardego (twarde=1)")
        self.assertIn("hard", types["MemoryDeleteRequest"]["description"])
        # Device.revoke to zmiana poziomu `change` bez potwierdzenia (policy.py): kontrakt nie nazywa go krytycznym.
        self.assertEqual(events["device.revoke"]["payload"], "Empty")
        self.assertNotIn("krytyczne", events["device.revoke"]["description"])
        self.assertIn("krytyczne", events["access.add"]["description"])

    @unittest.skipIf(MISSING is not None, f"brak zależności: {MISSING}")
    def test_events_with_confirmation_in_contract_match_critical_actions_in_policy(self) -> None:
        from danaco_too import policy

        events = {z["type"]: z for z in CONTRACT["events"]}
        for kind in ("access.add", "memory.delete"):
            self.assertIn("confirmation", [p["name"] for t in CONTRACT["types"] if t["name"] == events[kind]["payload"] for p in t["fields"]])
        self.assertEqual(policy.action_level("access.add"), "critical")
        self.assertEqual(policy.action_level("memory.delete_hard"), "critical")
        self.assertEqual(policy.action_level("device.revoke"), "change")

    def test_contract_version_and_envelope_with_event_number(self) -> None:
        self.assertEqual(CONTRACT["contractVersion"], "0.6.0")
        fields = {p["name"]: p for p in CONTRACT["envelope"]["fields"]}
        self.assertFalse(fields["seq"]["required"])
        self.assertFalse(fields["correlationId"]["required"])


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
