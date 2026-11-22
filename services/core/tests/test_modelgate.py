# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Testy bramy modelu (wariant B) z mockiem procesu Code CLI (mock_model.py) — bez wywołania prawdziwego modelu."""

import sys
import unittest
from pathlib import Path

from danaco_too.config import wczytaj_konfiguracje
from danaco_too.errors import ApiError
from danaco_too.modelgate import (
    LIMIT_WIERSZA_B,
    CodeCliModelGate,
    ModelPolicyError,
    ModelUnavailable,
    utworz_brame,
    wymagaj_bramy,
)

MOCK_MODELU = Path(__file__).resolve().parents[3] / "tests" / "integration" / "mocks" / "mock_model.py"


def brama(scenariusz: str, **konfiguracja) -> CodeCliModelGate:
    zmienne = {f"DANACO_TOO_{k.upper()}": str(v) for k, v in konfiguracja.items()}
    return CodeCliModelGate(wczytaj_konfiguracje(zmienne), command=[sys.executable, str(MOCK_MODELU), "--name", scenariusz])


async def zbierz(brama_: CodeCliModelGate, prompt: str = "pytanie") -> list:
    return [z async for z in brama_.run(conversation_id="c1", prompt=prompt, resume_session=None)]


class TestBramaModelu(unittest.IsolatedAsyncioTestCase):
    async def test_strumien_powitanie_init_fragmenty_wynik(self) -> None:
        zdarzenia = await zbierz(brama("powitanie"))
        rodzaje = [z.kind for z in zdarzenia]
        self.assertEqual(rodzaje[0], "init")
        self.assertEqual(zdarzenia[0].data["tools"], [])  # dowód z decyzji „Ścieżka dostępu do modelu”: pusta lista narzędzi
        self.assertEqual(rodzaje.count("delta"), 3)
        self.assertEqual("".join(z.text for z in zdarzenia if z.kind == "delta"), "Dzień dobry, Danaco Official.")
        self.assertEqual(rodzaje[-1], "result")
        self.assertEqual(zdarzenia[-1].data["input_tokens"], 12)
        self.assertEqual(zdarzenia[-1].data["output_tokens"], 6)
        self.assertFalse(zdarzenia[-1].data["is_error"])

    async def test_koszt_i_pamiec_podreczna_ze_zdarzenia_wyniku(self) -> None:
        wynik = (await zbierz(brama("strumien_dlugi")))[-1]
        self.assertAlmostEqual(wynik.data["cost_usd"], 0.0123)
        self.assertEqual((wynik.data["cache_read_tokens"], wynik.data["cache_write_tokens"]), (5, 3))

    async def test_tool_use_jest_odrzucone_i_zgloszone(self) -> None:
        zdarzenia = await zbierz(brama("tool_use_delete"))
        odrzucone = [z for z in zdarzenia if z.kind == "rejected"]
        self.assertEqual(len(odrzucone), 1)
        self.assertEqual(odrzucone[0].data["reason"], "tool_use_rejected")
        self.assertFalse(any(z.kind in ("delta", "final") for z in zdarzenia))

    async def test_dostepne_narzedzia_przerywaja_sesje(self) -> None:
        with self.assertRaises(ModelPolicyError):
            await zbierz(brama("narzedzia_dostepne"))

    async def test_brak_wyniku_to_niedostepnosc_modelu(self) -> None:
        with self.assertRaises(ModelUnavailable):
            await zbierz(brama("bez_wyniku"))

    async def test_przekroczenie_czasu_zabija_proces(self) -> None:
        with self.assertRaises(ModelUnavailable) as kontekst:
            await zbierz(brama("zawieszony", model_timeout_s=0.5))
        self.assertIn("czas", str(kontekst.exception))

    async def test_blad_modelu_przechodzi_jako_wynik_z_flaga(self) -> None:
        wynik = (await zbierz(brama("blad_modelu")))[-1]
        self.assertEqual(wynik.kind, "result")
        self.assertTrue(wynik.data["is_error"])

    async def test_nieistniejacy_program_to_niedostepnosc(self) -> None:
        zla = CodeCliModelGate(wczytaj_konfiguracje({}), command=["/nie/ma/takiego/programu"])
        with self.assertRaises(ModelUnavailable):
            await zbierz(zla)

    async def test_prompt_trafia_na_wejscie_a_nie_do_argumentow(self) -> None:
        """Mock ignoruje wejście, ale polecenie nie może zawierać promptu (treść w wierszu poleceń widać w ps)."""
        b = brama("powitanie")
        self.assertNotIn("TAJNY-PROMPT", " ".join(b.command))
        await zbierz(b, prompt="TAJNY-PROMPT")


def brama_z_wierszem(dlugosc: int) -> CodeCliModelGate:
    """Proces, który po inicjalizacji wypisuje jeden wiersz `assistant` o zadanej długości, a potem wynik."""
    program = (
        "import json,sys\n"
        "sys.stdin.read()\n"
        "print(json.dumps({'type':'system','subtype':'init','tools':[],'session_id':'s'}))\n"
        f"print(json.dumps({{'type':'assistant','message':{{'content':[{{'type':'text','text':'x'*{dlugosc}}}]}}}}))\n"
        "print(json.dumps({'type':'result','is_error':False,'session_id':'s'}))\n"
    )
    return CodeCliModelGate(wczytaj_konfiguracje({}), command=[sys.executable, "-c", program])


class TestDlugiWiersz(unittest.IsolatedAsyncioTestCase):
    async def test_wiersz_powyzej_64_kib_nie_konczy_tury_bledem(self) -> None:
        """Ustalenie „readline() 64 KiB kończy długą turę E_INTERNAL”: domyślny limit readline() (64 KiB) przerywał długą odpowiedź jednym wierszem."""
        zdarzenia = await zbierz(brama_z_wierszem(300_000))
        finalne = [z for z in zdarzenia if z.kind == "final"]
        self.assertEqual(len(finalne), 1)
        self.assertEqual(len(finalne[0].text), 300_000)
        self.assertEqual(zdarzenia[-1].kind, "result")

    async def test_wiersz_powyzej_limitu_to_niedostepnosc_modelu(self) -> None:
        with self.assertRaises(ModelUnavailable) as kontekst:
            await zbierz(brama_z_wierszem(LIMIT_WIERSZA_B + 1024))
        self.assertIn("rozmiar", str(kontekst.exception))


def brama_z_narzedziem() -> CodeCliModelGate:
    """Proces, który zgłasza niepustą listę narzędzi w init i wywołuje narzędzie (blok tool_use), potem wynik."""
    program = (
        "import json,sys\n"
        "sys.stdin.read()\n"
        "print(json.dumps({'type':'system','subtype':'init','tools':['mail.send'],'session_id':'s'}))\n"
        "print(json.dumps({'type':'assistant','message':{'content':["
        "{'type':'text','text':'Wysyłam.'},"
        "{'type':'tool_use','id':'t1','name':'mail.send','input':{'to':['a@b']}}]}}))\n"
        "print(json.dumps({'type':'result','is_error':False,'session_id':'s'}))\n"
    )
    return CodeCliModelGate(wczytaj_konfiguracje({}), command=[sys.executable, "-c", program])


class TestTuraWlasciciela(unittest.IsolatedAsyncioTestCase):
    async def test_w_turze_wlasciciela_narzedzia_sa_dozwolone_a_tool_use_przekazane(self) -> None:
        zdarzenia = [z async for z in brama_z_narzedziem().run(
            conversation_id="c1", prompt="wyślij", resume_session=None, owner_initiated=True)]  # fmt: skip
        init = next(z for z in zdarzenia if z.kind == "init")
        self.assertEqual(init.data["tools"], ["mail.send"])  # decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”: lista narzędzi w turze właściciela
        wywolania = [z for z in zdarzenia if z.kind == "tool_use"]
        self.assertEqual(len(wywolania), 1)
        self.assertEqual((wywolania[0].data["name"], wywolania[0].data["id"]), ("mail.send", "t1"))
        self.assertEqual(wywolania[0].data["input"], {"to": ["a@b"]})
        self.assertFalse(any(z.kind == "rejected" for z in zdarzenia))

    async def test_poza_tura_wlasciciela_narzedzia_w_init_przerywaja_sesje(self) -> None:
        with self.assertRaises(ModelPolicyError):
            [z async for z in brama_z_narzedziem().run(conversation_id="c1", prompt="x", resume_session=None)]


class TestFabryka(unittest.TestCase):
    def test_tryb_off_nie_tworzy_bramy_a_wymaganie_zglasza_503(self) -> None:
        self.assertIsNone(utworz_brame(wczytaj_konfiguracje({})))
        with self.assertRaises(ApiError) as kontekst:
            wymagaj_bramy(None)
        self.assertEqual(kontekst.exception.code, "E_MODEL_UNAVAILABLE")

    def test_tryb_cli_tworzy_brame(self) -> None:
        self.assertIsInstance(utworz_brame(wczytaj_konfiguracje({"DANACO_TOO_MODEL_MODE": "cli"})), CodeCliModelGate)


if __name__ == "__main__":
    unittest.main()
