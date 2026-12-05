# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/schemas.py
# Responsibility:   Implements schemas.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Modele żądań (pydantic) zgodne z typami z contracts/schemas/contract.json — nazwy pól jak w JSON (camelCase)."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from .errors import ApiError


class _Task(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=False)


class DeviceRegistrationIn(_Task):
    pairingCode: str = Field(min_length=6, max_length=32)
    deviceName: str = Field(min_length=1, max_length=80)
    deviceType: Literal["android", "windows", "browser"]
    publicKey: str = Field(min_length=40, max_length=64)
    attestation: list[str] | None = Field(default=None, max_length=10)


class KeyRotationIn(_Task):
    newPublicKey: str = Field(min_length=40, max_length=64)
    proof: str = Field(min_length=80, max_length=120)


class ConversationCreateIn(_Task):
    title: str | None = Field(default=None, max_length=120)


class ChatUserMessageIn(_Task):
    conversationId: str
    text: str


class SendMessageIn(_Task):
    text: str
    clientId: str | None = Field(default=None, max_length=100)


class MemoryWriteIn(_Task):
    kind: Literal["short_term", "long_term", "process"]
    text: str
    source: str = "user"
    confidence: float = 1.0
    retentionClass: str | None = Field(default=None, max_length=60)


class MemoryUpdateIn(_Task):
    text: str | None = None
    confidence: float | None = None
    kind: Literal["short_term", "long_term", "process"] | None = None


class JobCreateIn(_Task):
    kind: str = Field(min_length=1, max_length=80)
    title: str | None = Field(default=None, max_length=200)
    requiresApproval: bool = False
    delaySeconds: int = 0
    payload: dict[str, Any] | None = None
    maxAttempts: int = 5


class AgentStartIn(_Task):
    sessionId: str | None = Field(default=None, max_length=100)
    agentType: str = Field(min_length=1, max_length=40)
    task: str = Field(min_length=1, max_length=20000)
    description: str = Field(default="", max_length=200)
    model: str = Field(default="", max_length=60)
    role: str | None = Field(default=None, max_length=40)
    effort: str | None = Field(default=None, max_length=20)
    maxTurns: int | None = Field(default=None, ge=1, le=1000)
    budgetUsd: float | None = Field(default=None, gt=0, le=1000)
    writeScope: list[str] | None = Field(default=None, max_length=20)
    worktree: str | None = Field(default=None, max_length=200)


class AgentMessageIn(_Task):
    text: str = Field(min_length=1, max_length=20000)


class AutonomyUpdateIn(_Task):
    level: int = Field(ge=0, le=3)


def parse(model: type[BaseModel], data: Any) -> Any:
    """Waliduje dane; w komunikacie błędu tylko nazwy pól (bez wartości, które mogą być treścią)."""
    try:
        return model.model_validate(data)
    except ValidationError as error:
        fields = sorted({".".join(str(x) for x in e["loc"]) or "ciało" for e in error.errors()})
        raise ApiError("E_BAD_REQUEST", "Nieprawidłowe pola: " + ", ".join(fields)) from error

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
