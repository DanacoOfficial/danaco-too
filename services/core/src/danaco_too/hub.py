# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# https://github.com/DanacoOfficial | support@danaco-group.pl
#
# Module:           services/core/src/danaco_too/hub.py
# Responsibility:   Implements hub.
# Dependencies:     none
# Author:           Danaco Official
# Version:          1.0.0, 2026-12-05
# License:          see the LICENSE file or https://www.danaco-group.pl
"""Centrum zdarzeń: numerowanie (seq), bufor wznowienia i rozgłaszanie do subskrybentów WS/SSE (decyzja „Kanał: WebSocket + SSE/HTTP”).

Jeden licznik `seq` dla całego rdzenia (jedno urządzenie osobiste, jeden proces). Licznik startuje od czasu
uruchomienia w milisekundach, dzięki czemu po restarcie numery nigdy się nie cofają, a klient ze starym
`lastEventId` dostaje E_RESUME_GAP i pobiera stan od nowa (nigdy ciche wznowienie od dowolnego miejsca).
Zdarzenia stanu (heartbeat, wyzwania) nie są buforowane.
"""

from __future__ import annotations

import asyncio
import time
import uuid
from collections import deque
from dataclasses import dataclass, field
from typing import Any

from .config import DEFAULTS
from .envelope import new_envelope


class ResumeGap(Exception):
    """Nie można odtworzyć zdarzeń od wskazanego numeru."""


@dataclass(eq=False)
class Subscriber:
    device_id: str
    queue: asyncio.Queue[dict[str, Any]]
    overflow: bool = False
    closed: asyncio.Event = field(default_factory=asyncio.Event)

    def close(self) -> None:
        self.closed.set()


class EventHub:
    def __init__(self, buffer_size: int = DEFAULTS.event_buffer, queue_limit: int = DEFAULTS.subscriber_queue_limit) -> None:
        self.buffer_size = buffer_size
        self.queue_limit = queue_limit
        self._buffer: deque[dict[str, Any]] = deque(maxlen=buffer_size)
        self._seq = int(time.time() * 1000)
        self._floor = self._seq  # numery <= floor nie istnieją w tym procesie
        self._subscribers: set[Subscriber] = set()

    @property
    def last_seq(self) -> int:
        return self._seq

    def subscribe(self, device_id: str) -> Subscriber:
        subscriber = Subscriber(device_id=device_id, queue=asyncio.Queue(maxsize=self.queue_limit))
        self._subscribers.add(subscriber)
        return subscriber

    def unsubscribe(self, subscriber: Subscriber) -> None:
        self._subscribers.discard(subscriber)

    def subscribers_count(self) -> int:
        return len(self._subscribers)

    def publish(
        self,
        kind: str,
        session_id: str,
        payload: Any,
        *,
        status: str = "ok",
        correlation_id: str | None = None,
        buffered: bool = True,
    ) -> dict[str, Any]:
        """Tworzy kopertę z numerem seq (dla zdarzeń buforowanych) i rozsyła do subskrybentów."""
        envelope = new_envelope(kind, session_id, payload, status=status)
        if correlation_id:
            envelope["correlationId"] = correlation_id
        if buffered:
            self._seq += 1
            envelope["seq"] = self._seq
            self._buffer.append(envelope)
        self._broadcast(envelope)
        return envelope

    def private_envelope(self, kind: str, session_id: str, payload: Any, status: str = "ok") -> dict[str, Any]:
        """Koperta bez seq i bez buforowania (wyzwania, heartbeat, odpowiedzi bezpośrednie)."""
        return new_envelope(kind, session_id, payload, status=status, id_=str(uuid.uuid4()))

    def _broadcast(self, envelope: dict[str, Any]) -> None:
        for subscriber in list(self._subscribers):
            if subscriber.overflow:
                continue
            try:
                subscriber.queue.put_nowait(envelope)
            except asyncio.QueueFull:
                # Wolny odbiorca: rozłączamy; po powrocie wznowi od lastEventId (bufor) albo pobierze stan.
                subscriber.overflow = True
                subscriber.close()

    def replay_since(self, last_event_id: int) -> list[dict[str, Any]]:
        """Zdarzenia z seq > last_event_id albo ResumeGap, gdy ciągłość nie jest gwarantowana."""
        if last_event_id > self._seq or last_event_id < self._floor:
            raise ResumeGap(f"lastEventId={last_event_id} spoza zakresu tego procesu")
        if last_event_id == self._seq:
            return []
        oldest = self._buffer[0]["seq"] if self._buffer else self._seq + 1
        if last_event_id + 1 < oldest:
            raise ResumeGap("zdarzenia wypadły z bufora wznowienia")
        return [k for k in self._buffer if k["seq"] > last_event_id]

    def disconnect_device(self, device_id: str) -> int:
        """Zamyka wszystkie strumienie urządzenia (odwołanie); zwraca liczbę zamkniętych."""
        count = 0
        for subscriber in list(self._subscribers):
            if subscriber.device_id == device_id:
                subscriber.close()
                count += 1
        return count

# Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
# Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
# Support: support@danaco-group.pl
