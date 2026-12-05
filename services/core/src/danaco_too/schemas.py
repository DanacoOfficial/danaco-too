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

from .constants import (
    AGENT_DESCRIPTION_MAX,
    AGENT_EFFORT_MAX,
    AGENT_MODEL_MAX,
    AGENT_ROLE_MAX,
    AGENT_TASK_MAX,
    AGENT_TYPE_MAX,
    AGENT_WORKTREE_MAX,
    AGENT_WRITE_SCOPE_MAX,
    ATTESTATION_MAX,
    CLIENT_ID_MAX,
    CONVERSATION_TITLE_MAX,
    DEVICE_NAME_MAX,
    MEMORY_KIND_MAX,
    MEMORY_TITLE_MAX,
    MESSAGE_TEXT_MAX,
    PAIRING_CODE_MAX,
    PAIRING_CODE_MIN,
    PROOF_MAX,
    PROOF_MIN,
    PUBLIC_KEY_MAX,
    PUBLIC_KEY_MIN,
    RETENTION_CLASS_MAX,
    SESSION_ID_MAX,
)
from .errors import ApiError


class _Task(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=False)


class DeviceRegistrationIn(_Task):
    pairingCode: str = Field(min_length=PAIRING_CODE_MIN, max_length=PAIRING_CODE_MAX)
    deviceName: str = Field(min_length=1, max_length=DEVICE_NAME_MAX)
    deviceType: Literal["android", "windows", "browser"]
    publicKey: str = Field(min_length=PUBLIC_KEY_MIN, max_length=PUBLIC_KEY_MAX)
    attestation: list[str] | None = Field(default=None, max_length=ATTESTATION_MAX)


class KeyRotationIn(_Task):
    newPublicKey: str = Field(min_length=PUBLIC_KEY_MIN, max_length=PUBLIC_KEY_MAX)
    proof: str = Field(min_length=PROOF_MIN, max_length=PROOF_MAX)


class ConversationCreateIn(_Task):
    title: str | None = Field(default=None, max_length=CONVERSATION_TITLE_MAX)


class ChatUserMessageIn(_Task):
    conversationId: str
    text: str


class SendMessageIn(_Task):
    text: str
    clientId: str | None = Field(default=None, max_length=CLIENT_ID_MAX)


class MemoryWriteIn(_Task):
    kind: Literal["short_term", "long_term", "process"]
    text: str
    source: str = "user"
    confidence: float = 1.0
    retentionClass: str | None = Field(default=None, max_length=RETENTION_CLASS_MAX)


class MemoryUpdateIn(_Task):
    text: str | None = None
    confidence: float | None = None
    kind: Literal["short_term", "long_term", "process"] | None = None


class JobCreateIn(_Task):
    kind: str = Field(min_length=1, max_length=MEMORY_KIND_MAX)
    title: str | None = Field(default=None, max_length=MEMORY_TITLE_MAX)
    requiresApproval: bool = False
    delaySeconds: int = 0
    payload: dict[str, Any] | None = None
    maxAttempts: int = 5


class AgentStartIn(_Task):
    sessionId: str | None = Field(default=None, max_length=SESSION_ID_MAX)
    agentType: str = Field(min_length=1, max_length=AGENT_TYPE_MAX)
    task: str = Field(min_length=1, max_length=AGENT_TASK_MAX)
    description: str = Field(default="", max_length=AGENT_DESCRIPTION_MAX)
    model: str = Field(default="", max_length=AGENT_MODEL_MAX)
    role: str | None = Field(default=None, max_length=AGENT_ROLE_MAX)
    effort: str | None = Field(default=None, max_length=AGENT_EFFORT_MAX)
    maxTurns: int | None = Field(default=None, ge=1, le=1000)
    budgetUsd: float | None = Field(default=None, gt=0, le=1000)
    writeScope: list[str] | None = Field(default=None, max_length=AGENT_WRITE_SCOPE_MAX)
    worktree: str | None = Field(default=None, max_length=AGENT_WORKTREE_MAX)


class AgentMessageIn(_Task):
    text: str = Field(min_length=1, max_length=MESSAGE_TEXT_MAX)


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
