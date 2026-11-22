# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Pętla wywołań narzędzi w turze właściciela (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”): model → rdzeń wykonuje → wynik → model (bez bazy)."""

import unittest
import uuid

try:
    from danaco_too.config import wczytaj_konfiguracje
    from danaco_too.conversation import ConversationService
    from danaco_too.hub import EventHub
    from danaco_too.modelgate import ModelEvent
    from danaco_too.narzedzia import WykonawcaNarzedzi

    BRAK = None
except ImportError as blad:
    BRAK = blad

ROZMOWA = str(uuid.uuid4())
URZADZENIE = str(uuid.uuid4())


class PulaAtrapa:
    async def fetchrow(self, sql, *p):
        if "INSERT INTO messages" in sql:
            return {"id": uuid.uuid4()}
        return {"id": p[0] if p else ROZMOWA, "model_session_id": None}

    async def execute(self, sql, *p):
        return "OK"


class AudytAtrapa:
    def __init__(self):
        self.wpisy = []

    async def record(self, *a, **k):
        self.wpisy.append((a, k))


class BramaNarzedziowa:
    """Pierwszy przebieg: model wywołuje narzędzie. Drugi przebieg (po wyniku narzędzia): odpowiada tekstem."""

    def __init__(self):
        self.przebiegi = 0
        self.prompty = []
        self.owner_flags = []

    async def run(self, *, conversation_id, prompt, resume_session, owner_initiated=False):
        self.przebiegi += 1
        self.prompty.append(prompt)
        self.owner_flags.append(owner_initiated)
        yield ModelEvent("init", data={"tools": ["memory.search"] if owner_initiated else []})
        if self.przebiegi == 1:
            yield ModelEvent("tool_use", data={"id": "t1", "name": "memory.search", "input": {"query": "notatki"}})
            yield ModelEvent("result", data={"session_id": "s1"})
        else:
            yield ModelEvent("delta", text="Znalazłem notatki.")
            yield ModelEvent("result", data={"session_id": "s1"})


@unittest.skipIf(BRAK is not None, f"brak zależności: {BRAK}")
class TestPetlaNarzedzi(unittest.IsolatedAsyncioTestCase):
    async def test_model_wywoluje_narzedzie_a_rdzen_je_wykonuje_i_zwraca_wynik(self) -> None:
        wykonane = []

        async def handler(args, actor, cid):
            wykonane.append((args, actor))
            return {"items": [{"text": "notatka 1"}]}

        hub = EventHub()
        start = hub.last_seq
        narzedzia = WykonawcaNarzedzi({"memory.search": handler})
        uslugi = ConversationService(PulaAtrapa(), wczytaj_konfiguracje({}), hub, AudytAtrapa(),
                                     BramaNarzedziowa(), narzedzia)  # fmt: skip
        await uslugi._wykonaj_ture(ROZMOWA, "znajdź notatki", "c1", URZADZENIE)

        brama = uslugi.brama
        self.assertEqual(brama.przebiegi, 2)  # model wywołał narzędzie, dostał wynik, odpowiedział
        self.assertTrue(all(brama.owner_flags))  # tura właściciela
        self.assertEqual(len(wykonane), 1)
        self.assertEqual(wykonane[0][0], {"query": "notatki"})
        self.assertEqual(wykonane[0][1], f"device:{URZADZENIE}")
        # wynik narzędzia trafił do modelu w drugim promptcie
        self.assertIn("notatka 1", brama.prompty[1])
        # użytkownik dostał tekst odpowiedzi i zakończenie tury
        zdarzenia = hub.replay_since(start)
        tekst = "".join(e["payload"]["text"] for e in zdarzenia if e["type"] == "chat.chunk")
        self.assertEqual(tekst, "Znalazłem notatki.")
        konce = [e for e in zdarzenia if e["type"] == "chat.end"]
        self.assertEqual(konce[-1]["payload"]["reason"], "complete")

    async def test_bez_wykonawcy_narzedzi_tura_nie_petli(self) -> None:
        hub = EventHub()
        uslugi = ConversationService(PulaAtrapa(), wczytaj_konfiguracje({}), hub, AudytAtrapa(), BramaNarzedziowa())
        await uslugi._wykonaj_ture(ROZMOWA, "x", "c1", URZADZENIE)
        self.assertEqual(uslugi.brama.przebiegi, 1)  # tool_use zignorowane, bo brak wykonawcy


if __name__ == "__main__":
    unittest.main()
