# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/credential_store_check.py
# Responsibility:   Implements credential_store_check.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Sprawdzanie dostępów („Sprawdź” w Ustawienia > Dostępy): próba użycia przez PrivilegeBroker, wynik bez wartości.

  mail_app_password  logowanie JMAP (sesja z Basic Auth)                      , następnie mode jmap
  computer_tunnel    `ssh … true` do komputera                                 , następnie mode ssh
  server_sudo        `ssh serwer sudo -n true`; gdy sudo wymaga hasła —
                     `sudo -S -p '' true` z hasłem z magazynu poświadczeń na stdin            , następnie mode sudo_nopasswd | sudo_password
  session_password   odczyt i odszyfrowanie wartości (bez zdalnej próby)       , następnie mode stored
Porażka: ok=false, mode=failed, reason ∈ auth_failed | unreachable | ssh_failed | sudo_failed | timeout.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

import httpx

from .config import Config
from .db import iso
from .errors import ApiError
from .executor import computer_ssh_argv, server_ssh_argv
from .integrations.jmap import JmapClient, JmapError
from .privilege_broker import PrivilegeBroker

CODE_SSH_ERROR = 255


class Checker:
    def __init__(self, broker: PrivilegeBroker, configuration: Config, jmap_url: str, *,
                 jmap_transport: httpx.AsyncBaseTransport | None = None) -> None:  # fmt: skip
        self.broker = broker
        self.configuration = configuration
        self.jmap_url = jmap_url
        self.jmap_transport = jmap_transport

    async def check(self, access_id: str, actor: str) -> dict[str, Any]:
        description = await self.broker.vault.description(access_id)
        if description["state"] == "revoked":
            raise ApiError("E_CREDENTIAL_REVOKED")
        kind, name = description["kind"], description["name"]
        procedure = getattr(self, f"_{kind}", None)
        if procedure is None:
            raise ApiError("E_BAD_REQUEST", "Tego rodzaju dostępu nie można jeszcze sprawdzić.")
        result = await procedure(name, actor)
        return {"id": access_id, "ok": result[0], "mode": result[1] if result[0] else "failed",
                **({} if result[0] else {"reason": result[1]}), "checkedAt": iso(datetime.now(UTC))}  # fmt: skip

    async def _mail_app_password(self, name: str, actor: str) -> tuple[bool, str]:
        cred = await self.broker.issue("mail_app_password", name, target="credential.check", actor=actor)
        client = JmapClient(self.jmap_url, name, cred.payload.get("user") or name, cred.payload["password"],
                            transport=self.jmap_transport, timeout_s=self.configuration.credential_check_timeout_s)  # fmt: skip
        try:
            await client.check_login()
        except JmapError as error:
            return False, str(error) if str(error) in {"auth_failed", "unreachable", "timeout"} else "unreachable"
        finally:
            await client.close()
        return True, "jmap"

    async def _computer_tunnel(self, name: str, actor: str) -> tuple[bool, str]:
        program = self.configuration.ssh_program
        result = await self.broker.execute(
            "computer_tunnel", name, lambda scope: computer_ssh_argv(program, scope, ["true"], self.configuration.executor_ssh_connect_timeout_s),
            target="credential.check", actor=actor, timeout_s=self.configuration.credential_check_timeout_s,
        )  # fmt: skip
        if result.timed_out:
            return False, "timeout"
        return (True, "ssh") if result.code == 0 else (False, "ssh_failed")

    async def _server_sudo(self, name: str, actor: str) -> tuple[bool, str]:
        program, limit = self.configuration.ssh_program, self.configuration.credential_check_timeout_s
        connect = self.configuration.executor_ssh_connect_timeout_s

        def without_password(scope: dict[str, Any]) -> tuple[list[str], dict[str, str]]:
            return server_ssh_argv(program, scope.get("sshTarget") or name, ["sudo", "-n", "true"], connect), {}

        def with_password(scope: dict[str, Any]) -> tuple[list[str], dict[str, str]]:
            return server_ssh_argv(program, scope.get("sshTarget") or name, ["sudo", "-S", "-p", "", "true"], connect), {}

        first = await self.broker.execute("server_sudo", name, without_password, target="credential.check", actor=actor, timeout_s=limit)
        if first.timed_out:
            return False, "timeout"
        if first.code == 0:
            return True, "sudo_nopasswd"
        if first.code == CODE_SSH_ERROR:
            return False, "ssh_failed"
        second = await self.broker.execute("server_sudo", name, with_password, target="credential.check", actor=actor,
                                          stdin_field="password", timeout_s=limit)  # fmt: skip
        if second.timed_out:
            return False, "timeout"
        if second.code == CODE_SSH_ERROR:
            return False, "ssh_failed"
        return (True, "sudo_password") if second.code == 0 else (False, "sudo_failed")

    async def _session_password(self, name: str, actor: str) -> tuple[bool, str]:
        await self.broker.issue("session_password", name, target="credential.check", actor=actor)
        return True, "stored"

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
