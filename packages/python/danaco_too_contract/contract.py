"""WYTWÓR GENERATORA — nie edytuj ręcznie (zmiana tylko przez contracts/contract.json i generate.mjs).

Źródło: contracts/contract.json, contractVersion 0.1.0, hash 021de346d018d97e.
Atrybuty mają nazwy pól JSON (camelCase), dzięki czemu to_dict/from_dict nie tłumaczą nazw.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum, IntEnum
from typing import Any

CONTRACT_VERSION = "0.1.0"
CONTRACT_HASH = "021de346d018d97e"

class ContractValidationError(ValueError):
    """Dane nie spełniają kontraktu (bez treści wiadomości w komunikacie)."""


def _wymagane(dane: Any, pola: tuple[str, ...], nazwa: str) -> None:
    if not isinstance(dane, dict):
        raise ContractValidationError(f"{nazwa}: oczekiwano obiektu JSON")
    brak = [p for p in pola if p not in dane]
    if brak:
        raise ContractValidationError(f"{nazwa}: brak wymaganych pól: {', '.join(brak)}")


def _jako_str(v: Any) -> str:
    if not isinstance(v, str):
        raise ContractValidationError("oczekiwano tekstu")
    return v


def _jako_int(v: Any) -> int:
    if isinstance(v, bool) or not isinstance(v, int):
        raise ContractValidationError("oczekiwano liczby całkowitej")
    return v


def _jako_float(v: Any) -> float:
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise ContractValidationError("oczekiwano liczby")
    return float(v)


def _jako_bool(v: Any) -> bool:
    if not isinstance(v, bool):
        raise ContractValidationError("oczekiwano wartości logicznej")
    return v


def _jako_lista(v: Any) -> list[Any]:
    if not isinstance(v, list):
        raise ContractValidationError("oczekiwano listy")
    return v


class EnvelopeStatus(str, Enum):
    """Stan koperty."""

    OK = "ok"  # Komunikat poprawny.
    PENDING = "pending"  # Komunikat przyjęty, odpowiedź w toku.
    ERROR = "error"  # Komunikat opisuje błąd; ładunek to ErrorPayload.

    def __str__(self) -> str:
        return self.value


class AutonomyLevel(IntEnum):
    """Poziom autonomii odpowiedzi (PC1 §5.3)."""

    OFF = 0  # Wyłączone — tylko podsumowanie.
    APPROVE = 1  # Projekt do zatwierdzenia jednym dotknięciem (domyślny).
    RULES = 2  # Automatycznie według reguł (kategoria, okno godzin, limity).
    FULL = 3  # Pełna autonomia dla wskazanych kontaktów; zmiana na ten poziom jest działaniem krytycznym.


class OrderState(str, Enum):
    """Stan zlecenia agenta w tle."""

    QUEUED = "queued"  # W kolejce.
    RUNNING = "running"  # W toku.
    AWAITING_DECISION = "awaiting_decision"  # Czeka na decyzję Danaco Official.
    COMPLETED = "completed"  # Zakończone powodzeniem.
    FAILED = "failed"  # Zakończone błędem.
    CANCELLED = "cancelled"  # Anulowane.

    def __str__(self) -> str:
        return self.value


class DeviceType(str, Enum):
    """Rodzaj urządzenia klienckiego."""

    ANDROID = "android"  # Telefon z Androidem.
    WINDOWS = "windows"  # Komputer z Windows.
    BROWSER = "browser"  # Rozszerzenie przeglądarki.

    def __str__(self) -> str:
        return self.value


class DeviceLevel(str, Enum):
    """Poziom zaufania urządzenia (ADR-12)."""

    FULL = "full"  # Telefon lub komputer.
    BROWSER = "browser"  # Rozszerzenie przeglądarki — bez działań krytycznych.

    def __str__(self) -> str:
        return self.value


class ChatEndReason(str, Enum):
    """Powód zakończenia odpowiedzi strumieniowej."""

    COMPLETE = "complete"  # Odpowiedź zakończona normalnie.
    INTERRUPTED = "interrupted"  # Przerwana przez użytkownika.
    FAILED = "failed"  # Przerwana błędem.

    def __str__(self) -> str:
        return self.value


@dataclass
class Envelope:
    """Koperta każdego komunikatu sterowania (WebSocket i HTTP/SSE)."""

    type: str  # Typ zdarzenia w postaci obszar.czynnosc, np. chat.message.
    id: str  # Unikalny identyfikator komunikatu (UUID); klucz idempotencji.
    sessionId: str  # Identyfikator sesji rozmowy lub połączenia.
    payload: Any  # Ładunek zależny od type; kształt opisuje sekcja events.
    status: EnvelopeStatus  # Stan komunikatu.
    timestamp: str  # Czas nadania, RFC 3339 w UTC.

    @classmethod
    def from_dict(cls, dane: Any) -> Envelope:
        _wymagane(dane, ("type", "id", "sessionId", "payload", "status", "timestamp"), "Envelope")
        return cls(
            type=_jako_str(dane["type"]),
            id=_jako_str(dane["id"]),
            sessionId=_jako_str(dane["sessionId"]),
            payload=dane["payload"],
            status=EnvelopeStatus(dane["status"]),
            timestamp=_jako_str(dane["timestamp"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["type"] = self.type
        wynik["id"] = self.id
        wynik["sessionId"] = self.sessionId
        wynik["payload"] = self.payload
        wynik["status"] = self.status.value
        wynik["timestamp"] = self.timestamp
        return wynik


@dataclass
class DeviceRegistration:
    """Żądanie rejestracji urządzenia kodem jednorazowym (ADR-12)."""

    pairingCode: str  # Kod jednorazowy, 10 znaków.
    deviceName: str  # Nazwa urządzenia nadana przez użytkownika.
    deviceType: DeviceType  # Rodzaj urządzenia.
    publicKey: str  # Klucz publiczny urządzenia (Base64).
    attestation: list[str] | None = None  # Łańcuch atestacji klucza (Base64), jeśli platforma go udostępnia.

    @classmethod
    def from_dict(cls, dane: Any) -> DeviceRegistration:
        _wymagane(dane, ("pairingCode", "deviceName", "deviceType", "publicKey"), "DeviceRegistration")
        return cls(
            pairingCode=_jako_str(dane["pairingCode"]),
            deviceName=_jako_str(dane["deviceName"]),
            deviceType=DeviceType(dane["deviceType"]),
            publicKey=_jako_str(dane["publicKey"]),
            attestation=([_jako_str(x) for x in _jako_lista(dane["attestation"])] if dane.get("attestation") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["pairingCode"] = self.pairingCode
        wynik["deviceName"] = self.deviceName
        wynik["deviceType"] = self.deviceType.value
        wynik["publicKey"] = self.publicKey
        if self.attestation is not None:
            wynik["attestation"] = [x for x in self.attestation]
        return wynik


@dataclass
class DeviceRegistered:
    """Odpowiedź rdzenia na udaną rejestrację."""

    deviceId: str  # Identyfikator urządzenia nadany przez rdzeń.
    level: DeviceLevel  # Poziom zaufania urządzenia.
    contractVersion: str  # Wersja kontraktu obowiązująca w rdzeniu.

    @classmethod
    def from_dict(cls, dane: Any) -> DeviceRegistered:
        _wymagane(dane, ("deviceId", "level", "contractVersion"), "DeviceRegistered")
        return cls(
            deviceId=_jako_str(dane["deviceId"]),
            level=DeviceLevel(dane["level"]),
            contractVersion=_jako_str(dane["contractVersion"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["deviceId"] = self.deviceId
        wynik["level"] = self.level.value
        wynik["contractVersion"] = self.contractVersion
        return wynik


@dataclass
class ChatUserMessage:
    """Wiadomość użytkownika w rozmowie."""

    conversationId: str  # Identyfikator rozmowy.
    text: str  # Treść wiadomości (nie trafia do dziennika technicznego).

    @classmethod
    def from_dict(cls, dane: Any) -> ChatUserMessage:
        _wymagane(dane, ("conversationId", "text"), "ChatUserMessage")
        return cls(
            conversationId=_jako_str(dane["conversationId"]),
            text=_jako_str(dane["text"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["conversationId"] = self.conversationId
        wynik["text"] = self.text
        return wynik


@dataclass
class ChatChunk:
    """Fragment odpowiedzi strumieniowej."""

    conversationId: str  # Identyfikator rozmowy.
    index: int  # Numer fragmentu od 0.
    text: str  # Fragment tekstu odpowiedzi.

    @classmethod
    def from_dict(cls, dane: Any) -> ChatChunk:
        _wymagane(dane, ("conversationId", "index", "text"), "ChatChunk")
        return cls(
            conversationId=_jako_str(dane["conversationId"]),
            index=_jako_int(dane["index"]),
            text=_jako_str(dane["text"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["conversationId"] = self.conversationId
        wynik["index"] = self.index
        wynik["text"] = self.text
        return wynik


@dataclass
class ChatEnd:
    """Zakończenie odpowiedzi strumieniowej."""

    conversationId: str  # Identyfikator rozmowy.
    reason: ChatEndReason  # Powód zakończenia.
    chunks: int  # Liczba wysłanych fragmentów.

    @classmethod
    def from_dict(cls, dane: Any) -> ChatEnd:
        _wymagane(dane, ("conversationId", "reason", "chunks"), "ChatEnd")
        return cls(
            conversationId=_jako_str(dane["conversationId"]),
            reason=ChatEndReason(dane["reason"]),
            chunks=_jako_int(dane["chunks"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["conversationId"] = self.conversationId
        wynik["reason"] = self.reason.value
        wynik["chunks"] = self.chunks
        return wynik


@dataclass
class ErrorPayload:
    """Ładunek koperty o statusie error (bez danych treści)."""

    code: str  # Kod błędu z sekcji errors.
    message: str  # Opis po polsku, bez danych treści wiadomości.

    @classmethod
    def from_dict(cls, dane: Any) -> ErrorPayload:
        _wymagane(dane, ("code", "message"), "ErrorPayload")
        return cls(
            code=_jako_str(dane["code"]),
            message=_jako_str(dane["message"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["code"] = self.code
        wynik["message"] = self.message
        return wynik


EVENT_PAYLOADS: dict[str, type] = {
    "device.register": DeviceRegistration,
    "device.registered": DeviceRegistered,
    "chat.message": ChatUserMessage,
    "chat.chunk": ChatChunk,
    "chat.end": ChatEnd,
    "error": ErrorPayload,
}

EVENT_DIRECTIONS: dict[str, str] = {
    "device.register": "client_to_core",
    "device.registered": "core_to_client",
    "chat.message": "client_to_core",
    "chat.chunk": "core_to_client",
    "chat.end": "core_to_client",
    "error": "core_to_client",
}

ERRORS: dict[str, dict[str, Any]] = {
    "E_BAD_REQUEST": {"httpStatus": 400, "message": "Nieprawidłowe żądanie: brakuje wymaganych pól lub mają zły format."},
    "E_UNAUTHORIZED": {"httpStatus": 401, "message": "Brak ważnego podpisu urządzenia albo urządzenie nie jest zarejestrowane."},
    "E_FORBIDDEN": {"httpStatus": 403, "message": "Działanie niedozwolone na poziomie tego urządzenia lub wymaga potwierdzenia."},
    "E_NOT_FOUND": {"httpStatus": 404, "message": "Nie znaleziono żądanego zasobu."},
    "E_PAIRING_CODE_INVALID": {"httpStatus": 403, "message": "Kod rejestracji jest nieprawidłowy lub został już użyty."},
    "E_PAIRING_CODE_EXPIRED": {"httpStatus": 403, "message": "Kod rejestracji wygasł (ważność 10 minut)."},
    "E_DEVICE_REVOKED": {"httpStatus": 403, "message": "Urządzenie zostało odwołane; zarejestruj je ponownie."},
    "E_REPLAY": {"httpStatus": 409, "message": "Powtórzony identyfikator lub nonce; żądanie odrzucone."},
    "E_RESUME_GAP": {"httpStatus": 409, "message": "Nie można wznowić strumienia od wskazanego miejsca; pobierz pełny stan od nowa."},
    "E_CONTRACT_VERSION": {"httpStatus": 426, "message": "Wersja kontraktu klienta jest nieobsługiwana; zaktualizuj aplikację."},
    "E_RATE_LIMITED": {"httpStatus": 429, "message": "Zbyt wiele żądań; spróbuj ponownie za chwilę."},
    "E_EXTERNAL_ORIGIN_BLOCKED": {"httpStatus": 422, "message": "Działanie zablokowane: polecenie pochodzi z treści zewnętrznej, która jest tylko danymi."},
    "E_MODEL_UNAVAILABLE": {"httpStatus": 503, "message": "Model jest chwilowo niedostępny."},
    "E_INTERNAL": {"httpStatus": 500, "message": "Wewnętrzny błąd rdzenia; szczegóły w dzienniku technicznym."},
}

