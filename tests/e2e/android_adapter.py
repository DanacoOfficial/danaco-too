# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/e2e/android_adapter.py
# Responsibility:   Implements the Android device adapter for the acceptance scenarios.
# Dependencies:     danaco-vm (strefa android), tools/config.py
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Adapter Androida scenariuszy odbioru: emulator strefy `android` (danaco-vm) i aplikacja w wersji debug.

Emulator widzi serwer pod adresem 10.0.2.2 wyłącznie na portach przekazanych przez strefę (`host_ports`), więc rdzeń
testowy nasłuchuje na porcie z `device_core_port()`. Aplikację adapter steruje przez drzewo UIAutomator: znaczniki
`testTag` są widoczne jako `resource-id` (MainActivity włącza `testTagsAsResourceId`).
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from config import DEVICE_HOST_ADDRESS, android_debug_apk, android_job, device_core_port, vm_program

PACKAGE = "pl.danaco.too"
ROOT = Path(__file__).resolve().parents[2]
COMMAND_TIMEOUT_S = 900
UI_LIMIT_S = 60.0
REFUSAL = "Nie zalogowano"  # To jest tytuł ramki błędu parowania na ekranie parowania.
CONVERSATION = "field_message"  # To jest pole wiadomości, po którym adapter rozpoznaje ekran rozmowy.


class EmulatorError(RuntimeError):
    """Wyjątek sygnalizuje błąd operacji strefy `android`, czyli kod wyjścia danaco-vm różny od zera."""


class Emulator:
    """Klasa obsługuje jedną sesję strefy `android` przez program `danaco-vm` z własnym identyfikatorem zadania."""

    def __init__(self, job: str, program: str | None = None, reuse: bool = False) -> None:
        self.job = job
        self.program = program or vm_program()
        self.started = False
        # Sesja wskazana z zewnątrz (DANACO_TOO_E2E_ANDROID_JOB) już działa: adapter jej nie uruchamia i nie zatrzymuje.
        self.reuse = reuse

    def call(self, operation: str, *arguments: str, timeout_s: int = COMMAND_TIMEOUT_S) -> Any:
        command = [self.program, "--zadanie", self.job, "android", operation, *arguments]
        result = subprocess.run(command, capture_output=True, text=True, timeout=timeout_s, check=False)
        if result.returncode != 0:
            raise EmulatorError(f"{operation}: {(result.stderr or result.stdout).strip()[-400:]}")
        output = result.stdout.strip()
        try:
            return json.loads(output) if output else None
        except json.JSONDecodeError:
            return output

    def start(self) -> dict[str, Any]:
        if self.reuse:
            self.started = True
            return {}
        answer = self.call("start")
        self.started = True
        forwarding = (answer or {}).get("host_ports") or {}
        if not forwarding.get("active") or device_core_port() not in forwarding.get("ports", []):
            raise EmulatorError(f"strefa nie przekazuje portu {device_core_port()} do emulatora: {forwarding}")
        return answer

    def stop(self) -> None:
        if self.started and not self.reuse:
            self.started = False
            self.call("stop")

    def shell(self, command: str) -> str:
        answer = self.call("shell", command)
        if isinstance(answer, dict):
            return str(answer.get("wyjscie", answer.get("stdout", "")))
        return str(answer or "")

    def elements(self) -> list[dict[str, Any]]:
        return list((self.call("ui") or {}).get("elementy", []))

    def tap(self, x: int, y: int) -> None:
        self.call("dotknij", str(x), str(y))

    def type(self, text: str) -> None:
        self.call("pisz", text)

    def key(self, name: str) -> None:
        self.call("klawisz", name)

    def screenshot(self, path: Path) -> bytes:
        self.call("ekran", str(path))
        return path.read_bytes()


def find(elements: list[dict[str, Any]], *, ident: str | None = None, text: str | None = None) -> dict[str, Any] | None:
    """Funkcja zwraca pierwszy element o identyfikatorze `ident` (resource-id) albo zawierający tekst `text`."""
    for element in elements:
        if ident is not None and element.get("id", "").endswith(ident):
            return element
        if text is not None and text in (element.get("tekst") or "") + " " + (element.get("opis") or ""):
            return element
    return None


class AndroidAdapter:
    """Klasa implementuje protokół `DeviceAdapter` z modułu platforms dla emulatora strefy `android`."""

    name = "android"

    def __init__(self, emulator: Emulator | None = None) -> None:
        job = android_job()
        self.emulator = emulator or Emulator(job or f"too-e2e-{os.getpid()}", reuse=bool(job))
        self.results = Path(tempfile.mkdtemp(prefix="too-e2e-android-"))
        self.core_address = f"http://{DEVICE_HOST_ADDRESS}:{device_core_port()}"

    # Metody poniżej obsługują cykl życia emulatora i aplikacji.

    def start(self) -> None:
        if not self.emulator.started:
            self.emulator.start()

    def close(self) -> None:
        try:
            self.emulator.stop()
        finally:
            shutil.rmtree(self.results, ignore_errors=True)

    def install(self, artifact: str = "") -> None:
        self.start()
        apk = Path(artifact) if artifact else android_debug_apk(ROOT)
        if not apk.is_file():
            raise EmulatorError(f"brak APK {apk} (gradle assembleDebug w apps/android)")
        upload = Path(tempfile.mkdtemp(prefix="too-e2e-apk-"))
        try:
            shutil.copy2(apk, upload / apk.name)
            self.emulator.call("przeslij", str(upload))
            self.emulator.call("instaluj", apk.name)
        finally:
            shutil.rmtree(upload, ignore_errors=True)

    def reset(self) -> None:
        """Metoda czyści dane aplikacji, co odpowiada nowej instalacji bez ponownego przesyłania APK."""
        self.emulator.shell(f"pm clear {PACKAGE}")
        self.emulator.shell(f"pm grant {PACKAGE} android.permission.POST_NOTIFICATIONS")

    def run(self) -> None:
        self.emulator.call("uruchom", PACKAGE)

    def kill(self) -> None:
        self.emulator.shell(f"am force-stop {PACKAGE}")

    def start_times(self, mode: str, runs: int = 5) -> list[int]:
        """Metoda mierzy czas startu aktywności (TotalTime z `am start -W`) w milisekundach: zimny po zatrzymaniu procesu, ciepły po powrocie do ekranu głównego."""
        times = []
        for _ in range(runs):
            if mode == "cold":
                self.kill()
            else:
                self.emulator.shell("input keyevent KEYCODE_HOME")
            time.sleep(1)
            output = self.emulator.shell(f"am start -W -n {PACKAGE}/.MainActivity")
            total = next((line.split(":", 1)[1].strip() for line in output.splitlines() if line.strip().startswith("TotalTime")), "")
            if total.isdigit():
                times.append(int(total))
        return times

    # Metody poniżej sterują interfejsem aplikacji.

    def wait_for(self, condition: Callable[[list[dict[str, Any]]], Any], limit_s: float = UI_LIMIT_S, step_s: float = 1.0) -> Any:
        end = time.monotonic() + limit_s
        last: list[dict[str, Any]] = []
        while time.monotonic() < end:
            try:
                last = self.emulator.elements()
            except EmulatorError:
                # Zrzut UIAutomator bywa przerywany pod obciążeniem emulatora; kolejna próba następuje po przerwie.
                time.sleep(step_s)
                continue
            # Systemowe okno „aplikacja nie odpowiada” (ANR) zasłania aplikację; przycisk „Zaczekaj” je zamyka.
            busy = find(last, ident="aerr_wait")
            if busy:
                self.tap_element(busy)
                continue
            result = condition(last)
            if result:
                return result
            time.sleep(step_s)
        visible = [e.get("id") or e.get("tekst") for e in last][:40]
        raise AssertionError(f"warunek interfejsu nie został spełniony w {limit_s} s; widoczne: {visible}")

    def tap_element(self, element: dict[str, Any]) -> None:
        x, y = element["srodek"]
        self.emulator.tap(int(x), int(y))

    def fill(self, ident: str, text: str) -> None:
        field = self.wait_for(lambda e: find(e, ident=ident))
        self.tap_element(field)
        # Pole Compose nie obsługuje Ctrl+A, a kursor po dotknięciu stoi w dowolnym miejscu wartości.
        # Seria Backspace usuwa znaki przed kursorem, a seria Forward Delete znaki za kursorem (na przykład adres produkcji).
        current = len(field.get("tekst") or "")
        if current:
            keys = " ".join(["67"] * (current + 5) + ["112"] * (current + 5))
            self.emulator.shell(f"input keyevent 123 && input keyevent {keys}")
        self.emulator.type(text)
        value = self.wait_for(lambda e: find(e, ident=ident)).get("tekst", "")
        # Pole kodu formatuje wpis (wielkie litery, myślnik), więc porównanie pomija wielkość liter i myślniki.
        if value.replace("-", "").casefold() != text.replace("-", "").casefold():
            raise AssertionError(f"pole {ident} ma wartość {value!r} zamiast {text!r}")

    def register(self, code: str, name: str = "Emulator E2E") -> dict[str, Any]:
        self.wait_for(lambda e: find(e, ident="field_code"))
        self.fill("field_code", code)
        self.fill("field_name", name)
        self.fill("field_address", self.core_address)
        self.emulator.key("wstecz")  # Klawiatura ekranowa zasłania przycisk parowania.
        self.tap_element(self.wait_for(lambda e: find(e, ident="button_pairing")))
        screen = self.wait_for(lambda e: find(e, ident=CONVERSATION) or find(e, text="Pomiń") or find(e, text=REFUSAL))
        if find([screen], text=REFUSAL):
            return {"paired": False, "error": " ".join(self.texts())}
        if find([screen], text="Pomiń"):
            self.tap_element(screen)
            self.wait_for(lambda e: find(e, ident=CONVERSATION))
        return {"paired": True}

    def send_text(self, text: str) -> None:
        self.tap_element(self.wait_for(lambda e: find(e, ident="field_message")))
        self.emulator.type(text)
        self.tap_element(self.wait_for(lambda e: find(e, ident="button_send")))

    def screen(self, name: str) -> bytes:
        return self.emulator.screenshot(self.results / f"{name}.png")

    def ui_tree(self) -> list[dict[str, Any]]:
        return self.wait_for(lambda e: e or None)

    def events(self) -> list[dict[str, Any]]:
        answer = self.emulator.call("logcat", PACKAGE, "--linie", "400")
        text = answer if isinstance(answer, str) else json.dumps(answer, ensure_ascii=False)
        return [{"line": line} for line in text.splitlines() if line.strip()]

    def texts(self) -> list[str]:
        return [e.get("tekst", "") for e in self.ui_tree() if e.get("tekst")]

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
