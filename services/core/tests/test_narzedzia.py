# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
"""Testy rejestru i wykonawcy narzędzi modelu (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”): walidacja, narzędzia serwerowe, most urządzeń."""

import asyncio
import unittest

from danaco_too.errors import ApiError
from danaco_too.narzedzia import (
    MostZdarzenUrzadzenia,
    WykonawcaNarzedzi,
    lista_dla_modelu,
    specyfikacja,
)


class TestRejestr(unittest.TestCase):
    def test_rejestr_ma_narzedzia_serwerowe_i_urzadzen(self) -> None:
        nazwy = {n["name"] for n in lista_dla_modelu()}
        self.assertIn("mail.send", nazwy)
        self.assertIn("sms.send", nazwy)
        self.assertEqual(specyfikacja("exec.run")["target"], "server")
        self.assertEqual(specyfikacja("sms.send")["target"], "android")
        # lista dla modelu niesie schemat argumentów
        self.assertIn("input_schema", next(n for n in lista_dla_modelu() if n["name"] == "mail.send"))

    def test_nieznane_narzedzie(self) -> None:
        with self.assertRaises(ApiError) as k:
            specyfikacja("nie.ma")
        self.assertEqual(k.exception.code, "E_NOT_FOUND")


class TestWykonawca(unittest.IsolatedAsyncioTestCase):
    async def test_narzedzie_serwerowe_wola_handler(self) -> None:
        widziane = {}

        async def handler(args, actor, cid):
            widziane["args"], widziane["actor"], widziane["cid"] = args, actor, cid
            return {"items": []}

        w = WykonawcaNarzedzi({"memory.search": handler})
        wynik = await w.wykonaj("memory.search", {"query": "x"}, actor="device:1", conversation_id="c1")
        self.assertEqual(wynik, {"items": []})
        self.assertEqual((widziane["actor"], widziane["cid"]), ("device:1", "c1"))

    async def test_brak_wymaganych_argumentow(self) -> None:
        w = WykonawcaNarzedzi({"memory.search": lambda *a: None})
        with self.assertRaises(ApiError) as k:
            await w.wykonaj("memory.search", {}, actor="device:1", conversation_id=None)
        self.assertEqual(k.exception.code, "E_BAD_REQUEST")

    async def test_niepodlaczone_narzedzie_serwerowe(self) -> None:
        w = WykonawcaNarzedzi({})
        with self.assertRaises(ApiError) as k:
            await w.wykonaj("orders.list", {}, actor="device:1", conversation_id=None)
        self.assertEqual(k.exception.code, "E_NOT_FOUND")

    async def test_narzedzie_urzadzenia_bez_mostu(self) -> None:
        w = WykonawcaNarzedzi({})
        with self.assertRaises(ApiError) as k:
            await w.wykonaj("sms.send", {"to": "1", "text": "a"}, actor="device:1", conversation_id=None, device_id="d")
        self.assertEqual(k.exception.code, "E_INTEGRATION_UNAVAILABLE")

    async def test_most_urzadzenia_wysyla_i_odbiera_wynik(self) -> None:
        wyslane: list[tuple[str, dict]] = []
        most = MostZdarzenUrzadzenia(lambda dev, ladunek: wyslane.append((dev, ladunek)), timeout_s=2.0)
        w = WykonawcaNarzedzi({}, most)

        async def wywolaj():
            return await w.wykonaj("sms.send", {"to": "1", "text": "cześć"}, actor="device:1",
                                   conversation_id=None, device_id="telefon")  # fmt: skip

        zadanie = asyncio.create_task(wywolaj())
        await asyncio.sleep(0.05)
        self.assertEqual(len(wyslane), 1)
        dev, ladunek = wyslane[0]
        self.assertEqual(dev, "telefon")
        self.assertEqual((ladunek["tool"], ladunek["deviceId"]), ("sms.send", "telefon"))
        # urządzenie odsyła wynik (device.action.result)
        self.assertTrue(most.rozwiaz({"actionId": ladunek["actionId"], "ok": True, "result": {"ok": True}}))
        self.assertEqual(await zadanie, {"ok": True})

    async def test_most_blad_urzadzenia(self) -> None:
        most = MostZdarzenUrzadzenia(lambda dev, ladunek: most.rozwiaz(
            {"actionId": ladunek["actionId"], "ok": False, "error": "brak uprawnień"}), timeout_s=2.0)  # fmt: skip
        w = WykonawcaNarzedzi({}, most)
        with self.assertRaises(ApiError):
            await w.wykonaj("app.launch", {"program": "x"}, actor="device:1", conversation_id=None, device_id="pc")

    async def test_rozwiaz_nieznanego_actionid(self) -> None:
        most = MostZdarzenUrzadzenia(lambda dev, ladunek: None)
        self.assertFalse(most.rozwiaz({"actionId": "nie-ma"}))


class TestOdbiorWynikuWS(unittest.IsolatedAsyncioTestCase):
    """Strona odbioru device.action.result w warstwie WS (ws._wynik_dzialania) — bez bazy."""

    class _AtrapaPolaczenia:
        def __init__(self, most: MostZdarzenUrzadzenia | None, device_id: str = "telefon") -> None:
            self.device = type("D", (), {"id": device_id})()  # urządzenie oddające wynik (kontrola pochodzenia)
            self.s = type("U", (), {"most": most})()

    async def test_ws_rozwiazuje_oczekujace_dzialanie(self) -> None:
        from danaco_too import ws

        wyslane: list[tuple[str, dict]] = []
        most = MostZdarzenUrzadzenia(lambda dev, ladunek: wyslane.append((dev, ladunek)), timeout_s=2.0)
        w = WykonawcaNarzedzi({}, most)
        zadanie = asyncio.create_task(
            w.wykonaj("sms.send", {"to": "1", "text": "cześć"}, actor="device:1", conversation_id=None, device_id="telefon")
        )
        await asyncio.sleep(0.05)
        action_id = wyslane[0][1]["actionId"]
        polaczenie = self._AtrapaPolaczenia(most, "telefon")
        # klient odsyła wynik kopertą device.action.result (payload: actionId, ok, result)
        ws._wynik_dzialania(polaczenie, {"type": "device.action.result",
                                         "payload": {"actionId": action_id, "ok": True, "result": {"sent": True}}})  # fmt: skip
        self.assertEqual(await zadanie, {"sent": True})

    async def test_ws_odrzuca_wynik_z_obcego_urzadzenia(self) -> None:
        """Obce urządzenie zna actionId (koperta device.action jest rozsyłana), ale nie może oddać cudzego wyniku."""
        from danaco_too import ws

        wyslane: list[tuple[str, dict]] = []
        most = MostZdarzenUrzadzenia(lambda dev, ladunek: wyslane.append((dev, ladunek)), timeout_s=2.0)
        w = WykonawcaNarzedzi({}, most)
        zadanie = asyncio.create_task(
            w.wykonaj("sms.send", {"to": "1", "text": "cześć"}, actor="device:1", conversation_id=None, device_id="telefon")
        )
        await asyncio.sleep(0.05)
        action_id = wyslane[0][1]["actionId"]
        # komputer podszywa się pod wynik działania wysłanego do telefonu — odrzucone (działanie nadal czeka)
        ws._wynik_dzialania(self._AtrapaPolaczenia(most, "komputer"),
                            {"type": "device.action.result", "payload": {"actionId": action_id, "ok": True, "result": {"x": 1}}})  # fmt: skip
        self.assertFalse(zadanie.done())
        # właściwe urządzenie oddaje wynik poprawnie
        ws._wynik_dzialania(self._AtrapaPolaczenia(most, "telefon"),
                            {"type": "device.action.result", "payload": {"actionId": action_id, "ok": True, "result": {"sent": True}}})  # fmt: skip
        self.assertEqual(await zadanie, {"sent": True})

    async def test_ws_odrzuca_payload_bez_actionid(self) -> None:
        from danaco_too import ws

        most = MostZdarzenUrzadzenia(lambda dev, ladunek: None)
        with self.assertRaises(ApiError) as k:
            ws._wynik_dzialania(self._AtrapaPolaczenia(most), {"type": "device.action.result", "payload": {"ok": True}})
        self.assertEqual(k.exception.code, "E_BAD_REQUEST")

    async def test_ws_bez_mostu_zglasza_niedostepnosc(self) -> None:
        from danaco_too import ws

        with self.assertRaises(ApiError) as k:
            ws._wynik_dzialania(self._AtrapaPolaczenia(None),
                                {"type": "device.action.result", "payload": {"actionId": "x", "ok": True}})  # fmt: skip
        self.assertEqual(k.exception.code, "E_INTEGRATION_UNAVAILABLE")


if __name__ == "__main__":
    unittest.main()
