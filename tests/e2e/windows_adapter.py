# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           tests/e2e/windows_adapter.py
# Responsibility:   Implements the Windows device adapter for the acceptance scenarios.
# Dependencies:     danaco-vm (strefa windows), tests/e2e/windows, tools/config.py
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Adapter Windows scenariuszy odbioru: maszyna strefy `windows` (danaco-vm) i wariant testowy instalatora klienta.

Maszyna nie widzi serwera, więc rdzeń zastępczy (apps/web/tests/e2e/mock-server.mjs z tests/integration/mocks/mock_core.py)
działa w maszynie na 127.0.0.1:4599. Wariant testowy instalatora (tests/e2e/windows/build-installer.sh) dopuszcza ten adres
w CSP i w zakresie pluginu HTTP. Interfejs adapter steruje przez port debugowania WebView2 (tests/e2e/windows/driver.mjs),
a pulpit przez tests/e2e/windows/desktop.ps1 w sesji pulpitu maszyny.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Any

from config import vm_program, windows_e2e_installer, windows_job

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "tests" / "e2e" / "windows"
COMMAND_TIMEOUT_S = 900
CONNECTION_ATTEMPTS = 4
CONNECTION_ERRORS = ("banner exchange", "Connection refused", "Connection timed out", "closed by remote host", "Connection reset")
CORE_PORT = 4599
MOCK_CORE_PORT = 18491
CDP_PORT = 9222
FULL_CODE = "PELNY23456"  # Kod rdzenia zastępczego daje poziom full, jak komputer Danaco Official.
EXECUTABLE = r"$env:LOCALAPPDATA\Danaco Too\danaco-too-windows.exe"
SETTINGS = r"$env:APPDATA\pl.danaco.too.windows"
RUN_KEY = r"HKCU:\Software\Microsoft\Windows\CurrentVersion\Run"
WEBVIEW_POLICY = r"HKLM:\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments"
TEXT_POINT = (200, 200)  # To jest punkt pola tekstowego okna `desktop.ps1 show-text` (okno 640×240 w punkcie 80, 80).


class MachineError(RuntimeError):
    """Wyjątek sygnalizuje błąd operacji strefy `windows`, czyli kod wyjścia danaco-vm różny od zera."""


def last_json(output: str) -> dict[str, Any]:
    """Funkcja zwraca ostatni wiersz JSON z wyjścia polecenia, bo PowerShell i npm dopisują wiersze przed wynikiem."""
    for line in reversed(output.strip().splitlines()):
        line = line.strip()
        if line.startswith("{"):
            return json.loads(line)
    raise MachineError(f"brak wyniku JSON w wyjściu: {output.strip()[-400:]}")


class Machine:
    """Klasa obsługuje jedną sesję strefy `windows` przez program `danaco-vm` z własnym identyfikatorem zadania."""

    def __init__(self, job: str, program: str | None = None, reuse: bool = False) -> None:
        self.job = job
        self.program = program or vm_program()
        self.started = False
        # Sesja wskazana z zewnątrz (DANACO_TOO_E2E_WINDOWS_JOB) już działa: adapter jej nie uruchamia i nie zatrzymuje.
        self.reuse = reuse

    def call(self, operation: str, *arguments: str, timeout_s: int = COMMAND_TIMEOUT_S) -> str:
        command = [self.program, "--zadanie", self.job, "windows", operation, *arguments]
        for attempt in range(CONNECTION_ATTEMPTS):
            result = subprocess.run(command, capture_output=True, text=True, timeout=timeout_s + 60, check=False)
            output = (result.stdout + result.stderr).strip()
            # Błąd połączenia SSH oznacza, że polecenie nie dotarło do maszyny, więc ponowienie jest bezpieczne.
            if result.returncode != 0 and any(m in output for m in CONNECTION_ERRORS) and attempt + 1 < CONNECTION_ATTEMPTS:
                time.sleep(15)
                continue
            if result.returncode != 0:
                raise MachineError(f"{operation}: kod {result.returncode}: {output[-600:]}")
            return result.stdout
        raise MachineError(f"{operation}: brak połączenia z maszyną")

    def start(self) -> None:
        if not self.reuse:
            self.call("start", "--czekaj", "3600", timeout_s=3700)
        self.started = True

    def stop(self) -> None:
        if self.started and not self.reuse:
            self.started = False
            self.call("stop")

    def powershell(self, command: str, timeout_s: int = 300) -> str:
        return self.call("ssh", command, "--czas", str(timeout_s), timeout_s=timeout_s)

    def desktop(self, command: str, expect_json: bool = False) -> str:
        """Metoda uruchamia polecenie w sesji pulpitu (okna, UI Automation) i zwraca jego wyjście z dziennika okna.

        Sesja ssh nie widzi okien pulpitu, a `ssh --pulpit` zwraca tylko JSON z kodem i ścieżką dziennika względną wobec C:\\praca.
        Polecenie pulpitu może jeszcze trwać po powrocie `ssh --pulpit`, więc przy [expect_json] metoda czeka do 60 s na
        wiersz JSON w dzienniku.
        """
        answer = last_json(self.call("ssh", command, "--pulpit", "--czas", "120", timeout_s=120))
        log = answer.get("dziennik", "")
        if not log:
            return ""
        if not expect_json:
            return self.powershell(f"Get-Content -Raw -Encoding UTF8 'C:\\praca\\{log}'")
        return self.powershell(
            f"$end = (Get-Date).AddSeconds(60); do {{ $t = Get-Content -Raw -Encoding UTF8 'C:\\praca\\{log}' -ErrorAction SilentlyContinue; "
            "if ($t -match '(?m)^\\s*\\{') { break }; Start-Sleep -Milliseconds 500 } while ((Get-Date) -lt $end); $t"
        )

    def upload(self, directory: Path) -> None:
        self.call("przeslij", str(directory))


class WindowsAdapter:
    """Klasa implementuje protokół `DeviceAdapter` z modułu platforms dla maszyny strefy `windows`."""

    name = "windows"

    def __init__(self, machine: Machine | None = None) -> None:
        job = windows_job()
        self.machine = machine or Machine(job or f"too-e2e-win-{os.getpid()}", reuse=bool(job))
        self.bundle = Path(tempfile.mkdtemp(prefix="too-e2e-windows-"))
        self.prepared = False

    # Metody poniżej przygotowują maszynę: pakiet testowy, instalację, rdzeń zastępczy i port debugowania WebView2.

    def _prepare_bundle(self) -> None:
        installer = windows_e2e_installer()
        target = self.bundle / "Danaco-Too-e2e-setup.exe"
        if installer:
            shutil.copy2(installer, target)
        else:
            subprocess.run([str(SCRIPTS / "build-installer.sh"), str(self.bundle)], check=True, timeout=3600)
        for source in (SCRIPTS / "driver.mjs", SCRIPTS / "desktop.ps1", SCRIPTS / "package.json",
                       ROOT / "apps" / "web" / "tests" / "e2e" / "mock-server.mjs", ROOT / "tests" / "integration" / "mocks" / "mock_core.py"):  # fmt: skip
            shutil.copy2(source, self.bundle / source.name)

    def start(self) -> None:
        if self.prepared:
            return
        self._prepare_bundle()
        self.machine.start()
        self.machine.upload(self.bundle)
        # Polityka WebView2 dodaje port debugowania wyłącznie temu plikowi wykonywalnemu; Tauri pomija zmienną środowiskową.
        self.machine.powershell(
            "npm install --no-audit --no-fund | Out-Null; "
            "$p = Start-Process -FilePath .\\Danaco-Too-e2e-setup.exe -ArgumentList '/S' -Wait -PassThru; "
            "if ($p.ExitCode -ne 0) { throw \"instalator: $($p.ExitCode)\" }; "
            f"New-Item -Force '{WEBVIEW_POLICY}' | Out-Null; "
            f"New-ItemProperty -Force -Path '{WEBVIEW_POLICY}' -Name 'danaco-too-windows.exe' -Value '--remote-debugging-port={CDP_PORT}' | Out-Null; "
            f"New-Item -ItemType Directory -Force \"{SETTINGS}\" | Out-Null; "
            f"[IO.File]::WriteAllText(\"{SETTINGS}\\settings.json\", '{{\"coreUrl\":\"http://127.0.0.1:{CORE_PORT}\"}}')",
            timeout_s=900,
        )
        self._start_core()
        # Okna potwierdzenia klucza (maszyna nie ma Windows Hello) zatwierdza skrypt pulpitu przez cały przebieg.
        self.machine.desktop("Start-Process pwsh -WindowStyle Hidden -ArgumentList '-File','C:\\praca\\desktop.ps1','confirm','-Seconds','7000'")
        self.prepared = True

    def _start_core(self) -> None:
        # Procesy z Win32_Process.Create nie należą do sesji ssh, więc działają po jej zakończeniu.
        self.machine.powershell(
            "$py = (Get-Command python).Source; $node = (Get-Command node).Source; "
            f"foreach ($c in @(\"`\"$py`\" C:\\praca\\mock_core.py --port {MOCK_CORE_PORT}\", "
            f"\"`\"$node`\" C:\\praca\\mock-server.mjs --port {CORE_PORT} --no-mock-core 1 --mock-core {MOCK_CORE_PORT} --dist C:\\praca\")) "
            "{ Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{CommandLine=$c; CurrentDirectory='C:\\praca'} | Out-Null }; "
            # Punkt zdrowia przekazuje zapytanie do mock_core.py; do jego startu odpowiada błędem 502, więc liczy się kod wyjścia curl -f.
            f"$end = (Get-Date).AddSeconds(60); do {{ curl.exe -sf http://127.0.0.1:{CORE_PORT}/api/health | Out-Null; "
            "if ($LASTEXITCODE -eq 0) { break }; Start-Sleep 1 } while ((Get-Date) -lt $end); "
            f"curl.exe -sf http://127.0.0.1:{CORE_PORT}/api/health",
        )

    def close(self) -> None:
        try:
            self.machine.stop()
        finally:
            shutil.rmtree(self.bundle, ignore_errors=True)

    # Metody poniżej obsługują aplikację.

    def install(self, artifact: str = "") -> None:
        self.start()

    def launch(self, *arguments: str) -> None:
        listed = ",".join(f"'{a}'" for a in arguments)
        extra = f" -ArgumentList {listed}" if arguments else ""
        self.machine.desktop(f"Start-Process \"{EXECUTABLE}\"{extra}")
        self.wait_for_debugger()

    def wait_for_debugger(self, limit_s: float = 60.0) -> None:
        self.machine.powershell(
            f"$end = (Get-Date).AddSeconds({int(limit_s)}); "
            f"while (-not (curl.exe -s http://127.0.0.1:{CDP_PORT}/json/version) -and (Get-Date) -lt $end) {{ Start-Sleep 1 }}; "
            f"curl.exe -sf http://127.0.0.1:{CDP_PORT}/json/version | Out-Null; if ($LASTEXITCODE -ne 0) {{ throw 'brak portu debugowania WebView2' }}",
        )

    def quit(self) -> None:
        self.machine.powershell("Stop-Process -Name danaco-too-windows -Force -ErrorAction SilentlyContinue; Start-Sleep 2")

    def driver(self, command: str, *arguments: str, timeout_s: int = 300) -> dict[str, Any]:
        quoted = " ".join(json.dumps(a, ensure_ascii=False) for a in (command, *arguments))
        output = self.machine.powershell(f"node C:\\praca\\driver.mjs {quoted}", timeout_s=timeout_s)
        return last_json(output)

    def register(self, code: str = FULL_CODE, name: str = "Windows E2E", *options: str) -> dict[str, Any]:
        return self.driver("register", code, name, *options)

    # Metody poniżej uzupełniają protokół `DeviceAdapter` modułu platforms.

    def run(self) -> None:
        self.launch()

    def send_text(self, text: str) -> None:
        answer = self.driver("send", text)
        if not answer.get("sent"):
            raise MachineError(f"wysyłka nie powiodła się: {answer}")

    def ui_tree(self) -> list[dict[str, Any]]:
        return list(self.windows().get("windows", []))

    def events(self) -> list[dict[str, Any]]:
        """Metoda zwraca stan rdzenia zastępczego (połączenia WebSocket i SSE), bo maszyna nie ma dziennika zdarzeń aplikacji."""
        return [self.stub("state")]

    def stub(self, action: str) -> dict[str, Any]:
        return last_json(self.machine.powershell(f"curl.exe -s http://127.0.0.1:{CORE_PORT}/__stub/{action}"))

    def windows(self) -> dict[str, Any]:
        """Metoda zwraca okna procesu aplikacji widoczne w sesji pulpitu: nazwa, klasa, położenie i widoczność."""
        return last_json(self.machine.desktop("pwsh -File C:\\praca\\desktop.ps1 windows", expect_json=True))

    def run_key(self) -> str:
        """Metoda zwraca polecenie autostartu z HKCU\\...\\Run albo pusty tekst, gdy wpisu nie ma."""
        output = self.machine.powershell(f"(Get-ItemProperty -Path '{RUN_KEY}' -Name 'Danaco Too' -ErrorAction SilentlyContinue).'Danaco Too'")
        return output.strip()

    def logon_start(self) -> None:
        """Metoda wykonuje polecenie autostartu z rejestru w sesji pulpitu tak, jak robi to Eksplorator po zalogowaniu."""
        command = self.run_key()
        if not command:
            raise MachineError("brak wpisu autostartu „Danaco Too” w HKCU Run")
        self.machine.desktop(f"Start-Process cmd -WindowStyle Hidden -ArgumentList '/c', 'start \"\" {command}'")
        self.wait_for_debugger()

    def select_and_help(self, text: str, hold_s: int = 90) -> tuple[int, int]:
        """Metoda zaznacza tekst [text] w oknie testowym i wciska Ctrl+Spacja; zwraca położenie kursora w chwili skrótu.

        Okno pokazuje `desktop.ps1 show-text` przez [hold_s] s. Kliknięcie, Ctrl+A i skrót idą wejściem VNC maszyny, bo
        Windows nie oddaje fokusu oknu procesu uruchomionego w tle ani wejściu wstrzykniętemu przez taki proces.
        """
        if '"' in text or "'" in text:
            raise ValueError("tekst zaznaczenia nie może zawierać cudzysłowów")
        self.machine.desktop("Start-Process pwsh -WindowStyle Hidden -ArgumentList "
                             f"'-File','C:\\praca\\desktop.ps1','show-text','-Seconds','{hold_s}','-Text','\"{text}\"'")  # fmt: skip
        time.sleep(5)  # Start pwsh i pokazanie okna trwa kilka sekund pod obciążeniem maszyny.
        x, y = TEXT_POINT
        self.machine.call("vnc", "move", str(x), str(y), "click", "1", "pause", "1", "key", "ctrl-a", "pause", "1", "key", "ctrl-space")
        return x, y

    def screen(self, name: str) -> bytes:
        path = self.bundle / f"{name}.png"
        self.machine.call("ekran", str(path))
        return path.read_bytes()

    def wait(self, condition: Any, limit_s: float = 30.0, step_s: float = 1.0) -> Any:
        end = time.monotonic() + limit_s
        while time.monotonic() < end:
            result = condition()
            if result:
                return result
            time.sleep(step_s)
        raise AssertionError(f"warunek nie został spełniony w {limit_s} s")

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
