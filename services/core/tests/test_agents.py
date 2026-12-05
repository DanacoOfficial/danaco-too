# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/tests/test_agents.py
# Responsibility:   Implements test_agents.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Testy adaptera agentów w tle na sztucznym module `agenci_w_tle` (bez żywych agentów i bez konta)."""

import tempfile
import textwrap
import unittest
from pathlib import Path

from danaco_too.agents import BackgroundAgentsAdapter, agent_description, create_adapter_agents
from danaco_too.config import load_config
from danaco_too.errors import ApiError

MODULE_WITH_TEAM = textwrap.dedent(
    '''
    class BladAgenta(Exception):
        pass

    CALLS = []
    STATE = {}

    def uruchom(sesja, typ, zadanie, opis="", model="", katalog_roboczy="", role="", effort="", max_turns=0):
        if typ == "zly":
            raise BladAgenta("Nieznany typ podagenta 'zly'")
        if len([a for a in STATE.values() if a["stan"] == "pracuje"]) >= 2:
            raise BladAgenta("Limit 2 jednocześnie pracujących podagentów w sesji")
        nr = len(STATE) + 1
        STATE[nr] = {"nr": nr, "sesja": sesja, "typ": typ, "stan": "pracuje", "koszt_usd": 0.5}
        CALLS.append(dict(sesja=sesja, typ=typ, zadanie=zadanie, role=role, effort=effort, max_turns=max_turns))
        return STATE[nr]

    def wynik(sesja, nr, czekaj_s=0):
        return STATE[nr]

    def wiadomosc(sesja, nr, tekst, od="Danaco Official"):
        CALLS.append(dict(wiadomosc=tekst, od=od))
        return STATE[nr]

    def zatrzymaj(sesja, nr):
        STATE[nr]["stan"] = "zatrzymany"
        return STATE[nr]

    def agenci_sesji(sesja):
        return list(STATE.values())
    '''
)
OLD_MODULE = "def uruchom(sesja, typ, zadanie):\n    return {}\n"  # brak części funkcji interfejsu


def adapter_with_module(content: str, directory: str) -> BackgroundAgentsAdapter:
    Path(directory, "agenci_w_tle.py").write_text(content, encoding="utf-8")
    return BackgroundAgentsAdapter(load_config({"DANACO_TOO_AGENTS_MODULE_DIR": directory}))


class TestAdapterAgents(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self._directory = tempfile.TemporaryDirectory()
        self.addCleanup(self._directory.cleanup)
        self.adapter = adapter_with_module(MODULE_WITH_TEAM, self._directory.name)

    async def test_start_passes_supported_params_and_reports_the_rest(self) -> None:
        info = await self.adapter.start(
            "s1", "wykonawca", "zrób X", description="opis", model="sonnet-5-5",
            params={"role": "wykonawca", "effort": "medium", "max_turns": 120, "budget_usd": 8.0,
                    "write_scope": ["/a"], "worktree": None},
        )  # fmt: skip
        self.assertEqual((info["sessionId"], info["number"], info["state"], info["agentType"]), ("s1", 1, "pracuje", "wykonawca"))
        # moduł (jeszcze) nie przyjmuje budget_usd i write_scope — adapter je pomija i zgłasza
        self.assertEqual(info["ignoredParams"], ["budget_usd", "write_scope"])
        module = self.adapter._module
        self.assertIsNotNone(module)
        self.assertEqual(module.CALLS[0]["max_turns"], 120)
        self.assertEqual(module.CALLS[0]["role"], "wykonawca")

    async def test_state_message_stop_and_counting_active(self) -> None:
        await self.adapter.start("s2", "ogolny", "zadanie")
        self.assertEqual(await self.adapter.active_count("s2"), 1)
        state = await self.adapter.result("s2", 1)
        self.assertEqual((state["state"], state["costUsd"]), ("pracuje", 0.5))
        await self.adapter.message("s2", 1, "dopisz test", "Danaco Too")
        stopped = await self.adapter.stop("s2", 1)
        self.assertEqual(stopped["state"], "zatrzymany")
        self.assertEqual(await self.adapter.active_count("s2"), 0)

    async def test_agent_module_error_is_api_error_with_domain_message(self) -> None:
        with self.assertRaises(ApiError) as context:
            await self.adapter.start("s3", "zly", "z")
        self.assertEqual(context.exception.code, "E_AGENT_UNAVAILABLE")
        self.assertIn("Nieznany typ", context.exception.message)
        await self.adapter.start("s3", "ogolny", "z")
        await self.adapter.start("s3", "ogolny", "z")
        with self.assertRaises(ApiError) as context:
            await self.adapter.start("s3", "ogolny", "z")
        self.assertIn("Limit", context.exception.message)

    async def test_unknown_agent_number_does_not_leak_module_exception(self) -> None:
        with self.assertRaises(ApiError) as context:
            await self.adapter.result("s4", 99)
        self.assertEqual(context.exception.message, "Agent w tle zgłosił błąd.")


class TestInterfaceCheck(unittest.IsolatedAsyncioTestCase):
    async def test_missing_module(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            adapter = BackgroundAgentsAdapter(load_config({"DANACO_TOO_AGENTS_MODULE_DIR": directory}))
            with self.assertRaises(ApiError) as context:
                await adapter.active_count("s")
            self.assertEqual(context.exception.code, "E_AGENT_UNAVAILABLE")

    async def test_incompatible_interface_version_lists_missing_functions(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            adapter = adapter_with_module(OLD_MODULE, directory)
            with self.assertRaises(ApiError) as context:
                await adapter.active_count("s")
            self.assertIn("wynik", context.exception.message)
            self.assertIn("zatrzymaj", context.exception.message)

    async def test_module_with_import_error_does_not_crash_core(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            adapter = adapter_with_module("raise RuntimeError('boom')\n", directory)
            with self.assertRaises(ApiError) as context:
                await adapter.active_count("s")
            self.assertEqual(context.exception.code, "E_AGENT_UNAVAILABLE")


class TestHelpers(unittest.TestCase):
    def test_agent_state_normalization(self) -> None:
        info = agent_description({"nr": 3, "sesja": "s", "typ": "wykonawca", "stan": "gotowy", "koszt_usd": 1.25}, "domyslna", ["x"])
        self.assertEqual(info, {"sessionId": "s", "number": 3, "state": "gotowy", "agentType": "wykonawca",
                                "costUsd": 1.25, "ignoredParams": ["x"]})  # fmt: skip
        self.assertEqual(agent_description({}, "s")["state"], "unknown")

    def test_off_mode_does_not_create_adapter(self) -> None:
        self.assertIsNone(create_adapter_agents(load_config({})))
        self.assertIsInstance(
            create_adapter_agents(load_config({"DANACO_TOO_AGENTS_MODE": "background"})), BackgroundAgentsAdapter
        )


if __name__ == "__main__":
    unittest.main()

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
