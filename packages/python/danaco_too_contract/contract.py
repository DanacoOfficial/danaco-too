"""@generated: nie edytuj ręcznie, zmiany wprowadza się w contracts/schemas/contract.json i tools/contracts/generate.mjs.

Źródło: contracts/schemas/contract.json, contractVersion 0.6.0, hash 295a38c210beb6be.
Atrybuty mają nazwy pól JSON (camelCase), dzięki czemu to_dict/from_dict nie tłumaczą nazw.
"""

# ruff: noqa

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum, IntEnum
from typing import Any

CONTRACT_VERSION = "0.6.0"
CONTRACT_HASH = "295a38c210beb6be"

class ContractValidationError(ValueError):
    """Dane nie spełniają kontraktu (bez treści wiadomości w komunikacie)."""


def _require_fields(data: Any, fields: tuple[str, ...], name: str) -> None:
    if not isinstance(data, dict):
        raise ContractValidationError(f"{name}: oczekiwano obiektu JSON")
    missing = [p for p in fields if p not in data]
    if missing:
        raise ContractValidationError(f"{name}: brak wymaganych pól: {', '.join(missing)}")


def _as_str(v: Any) -> str:
    if not isinstance(v, str):
        raise ContractValidationError("oczekiwano tekstu")
    return v


def _as_int(v: Any) -> int:
    if isinstance(v, bool) or not isinstance(v, int):
        raise ContractValidationError("oczekiwano liczby całkowitej")
    return v


def _as_float(v: Any) -> float:
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise ContractValidationError("oczekiwano liczby")
    return float(v)


def _as_bool(v: Any) -> bool:
    if not isinstance(v, bool):
        raise ContractValidationError("oczekiwano wartości logicznej")
    return v


def _as_list(v: Any) -> list[Any]:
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
    """Poziom autonomii odpowiedzi."""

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


class MemoryKind(str, Enum):
    """Rodzaj wpisu pamięci (ADR-7)."""

    SHORT_TERM = "short_term"  # Pamięć krótkoterminowa.
    LONG_TERM = "long_term"  # Pamięć długoterminowa (przegląd co 90 dni).
    PROCESS = "process"  # Pamięć procesowa (reguły i nawyki).

    def __str__(self) -> str:
        return self.value


class JobState(str, Enum):
    """Stan zadania w kolejce (ADR-8)."""

    PENDING_APPROVAL = "pending_approval"  # Czeka na zatwierdzenie Danaco Official.
    QUEUED = "queued"  # W kolejce do wykonania (po opóźnieniu run_at).
    RUNNING = "running"  # Wykonywane przez workera.
    DONE = "done"  # Wykonane.
    FAILED = "failed"  # Zakończone błędem bez ponowień.
    DEFERRED = "deferred"  # Wyczerpane próby — na liście odłożonych.
    REJECTED = "rejected"  # Odrzucone przez użytkownika.

    def __str__(self) -> str:
        return self.value


class CredentialKind(str, Enum):
    """Rodzaj dostępu w magazynie poświadczeń (schemat rozszerzalny)."""

    MAIL_APP_PASSWORD = "mail_app_password"  # Hasło aplikacji skrzynki Stalwart (JMAP).
    COMPUTER_TUNNEL = "computer_tunnel"  # Tunel SSH do komputera: adres, użytkownik, klucz albo hasło.
    SERVER_SUDO = "server_sudo"  # Hasło administratora serwera (polecenia z podwyższeniem uprawnień).
    SESSION_PASSWORD = "session_password"  # Hasło odblokowujące sesję Code CLI.

    def __str__(self) -> str:
        return self.value


class CredentialState(str, Enum):
    """Stan dostępu w magazynie poświadczeń."""

    ACTIVE = "active"  # Aktywny — asystent może go używać.
    REVOKED = "revoked"  # Odwołany — wartość usunięta z magazynu poświadczeń.

    def __str__(self) -> str:
        return self.value


class ConfirmationMethod(str, Enum):
    """Sposób potwierdzenia działania krytycznego na urządzeniu."""

    BIOMETRIC = "biometric"  # Biometria urządzenia.
    DEVICE_PASSWORD = "device_password"  # Hasło lub PIN urządzenia.

    def __str__(self) -> str:
        return self.value


class ToolTarget(str, Enum):
    """Miejsce wykonania narzędzia modelu (ADR-15 pkt 1–2): rdzeń wykonuje narzędzia server od razu, pozostałe przekazuje kopertą device.action do wskazanego urządzenia."""

    SERVER = "server"  # Rdzeń/serwer: poczta, kalendarz, pamięć, agenci, zlecenia, polecenia exec przez broker.
    ANDROID = "android"  # Telefon: SMS, połączenia, powiadomienia, aplikacje, ustawienia, kontakty.
    WINDOWS = "windows"  # Komputer: programy, pliki, schowek, wpisywanie, okna.
    BROWSER = "browser"  # Przeglądarka: czytanie stron, klikanie, formularze, nawigacja, karty.

    def __str__(self) -> str:
        return self.value


@dataclass
class Envelope:
    """Koperta każdego komunikatu sterowania (WebSocket i HTTP/SSE)."""

    type: str  # Typ zdarzenia w postaci obszar.czynnosc, np. chat.message.
    id: str  # Unikalny identyfikator komunikatu (UUID); klucz idempotencji.
    sessionId: str  # Identyfikator sesji rozmowy lub połączenia; dla zdarzeń ogólnych: system.
    payload: Any  # Ładunek zależny od type; kształt opisuje sekcja events.
    status: EnvelopeStatus  # Stan komunikatu.
    timestamp: str  # Czas nadania, RFC 3339 w UTC.
    seq: int | None = None  # Numer zdarzenia nadawany wyłącznie przez rdzeń; rosnący; podstawa wznowienia (lastEventId).
    correlationId: str | None = None  # Identyfikator koperty polecenia, na które odpowiada zdarzenie.

    @classmethod
    def from_dict(cls, data: Any) -> Envelope:
        _require_fields(data, ("type", "id", "sessionId", "payload", "status", "timestamp"), "Envelope")
        return cls(
            type=_as_str(data["type"]),
            id=_as_str(data["id"]),
            sessionId=_as_str(data["sessionId"]),
            payload=data["payload"],
            status=EnvelopeStatus(data["status"]),
            timestamp=_as_str(data["timestamp"]),
            seq=(_as_int(data["seq"]) if data.get("seq") is not None else None),
            correlationId=(_as_str(data["correlationId"]) if data.get("correlationId") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["type"] = self.type
        result["id"] = self.id
        result["sessionId"] = self.sessionId
        result["payload"] = self.payload
        result["status"] = self.status.value
        result["timestamp"] = self.timestamp
        if self.seq is not None:
            result["seq"] = self.seq
        if self.correlationId is not None:
            result["correlationId"] = self.correlationId
        return result


@dataclass
class Empty:
    """Pusty ładunek (żądanie lub odpowiedź bez pól)."""


    @classmethod
    def from_dict(cls, data: Any) -> Empty:
        _require_fields(data, (), "Empty")
        return cls(
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        return result


@dataclass
class DeviceRegistration:
    """Żądanie rejestracji urządzenia kodem jednorazowym (ADR-12). Żądanie musi być podpisane rejestrowanym kluczem (dowód posiadania)."""

    pairingCode: str  # Kod jednorazowy, 10 znaków.
    deviceName: str  # Nazwa urządzenia nadana przez użytkownika.
    deviceType: DeviceType  # Rodzaj urządzenia.
    publicKey: str  # Klucz publiczny Ed25519 urządzenia (32 bajty, Base64).
    attestation: list[str] | None = None  # Łańcuch atestacji klucza (Base64), jeśli platforma go udostępnia.

    @classmethod
    def from_dict(cls, data: Any) -> DeviceRegistration:
        _require_fields(data, ("pairingCode", "deviceName", "deviceType", "publicKey"), "DeviceRegistration")
        return cls(
            pairingCode=_as_str(data["pairingCode"]),
            deviceName=_as_str(data["deviceName"]),
            deviceType=DeviceType(data["deviceType"]),
            publicKey=_as_str(data["publicKey"]),
            attestation=([_as_str(x) for x in _as_list(data["attestation"])] if data.get("attestation") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["pairingCode"] = self.pairingCode
        result["deviceName"] = self.deviceName
        result["deviceType"] = self.deviceType.value
        result["publicKey"] = self.publicKey
        if self.attestation is not None:
            result["attestation"] = [x for x in self.attestation]
        return result


@dataclass
class DeviceRegistered:
    """Odpowiedź rdzenia na udaną rejestrację lub odświeżenie klucza."""

    deviceId: str  # Identyfikator urządzenia nadany przez rdzeń.
    level: DeviceLevel  # Poziom zaufania urządzenia.
    contractVersion: str  # Wersja kontraktu obowiązująca w rdzeniu.

    @classmethod
    def from_dict(cls, data: Any) -> DeviceRegistered:
        _require_fields(data, ("deviceId", "level", "contractVersion"), "DeviceRegistered")
        return cls(
            deviceId=_as_str(data["deviceId"]),
            level=DeviceLevel(data["level"]),
            contractVersion=_as_str(data["contractVersion"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["deviceId"] = self.deviceId
        result["level"] = self.level.value
        result["contractVersion"] = self.contractVersion
        return result


@dataclass
class PairingCodeCreated:
    """Kod rejestracji nowego urządzenia (wyświetlany raz; w bazie tylko skrót)."""

    code: str  # Kod jednorazowy, 10 znaków.
    expiresAt: str  # Wygaśnięcie kodu (10 minut).

    @classmethod
    def from_dict(cls, data: Any) -> PairingCodeCreated:
        _require_fields(data, ("code", "expiresAt"), "PairingCodeCreated")
        return cls(
            code=_as_str(data["code"]),
            expiresAt=_as_str(data["expiresAt"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["code"] = self.code
        result["expiresAt"] = self.expiresAt
        return result


@dataclass
class KeyRotation:
    """Odświeżenie klucza urządzenia: żądanie podpisane starym kluczem, dowód posiadania nowego w polu proof."""

    newPublicKey: str  # Nowy klucz publiczny Ed25519 (Base64).
    proof: str  # Podpis nowym kluczem nad tekstem DANACO-TOO-KEY-V1, deviceId i newPublicKey rozdzielonymi znakiem nowego wiersza (Base64).

    @classmethod
    def from_dict(cls, data: Any) -> KeyRotation:
        _require_fields(data, ("newPublicKey", "proof"), "KeyRotation")
        return cls(
            newPublicKey=_as_str(data["newPublicKey"]),
            proof=_as_str(data["proof"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["newPublicKey"] = self.newPublicKey
        result["proof"] = self.proof
        return result


@dataclass
class DeviceInfo:
    """Wpis rejestru urządzeń (bez klucza publicznego)."""

    deviceId: str  # Identyfikator urządzenia.
    name: str  # Nazwa urządzenia.
    deviceType: DeviceType  # Rodzaj urządzenia.
    level: DeviceLevel  # Poziom zaufania.
    createdAt: str  # Czas rejestracji.
    lastSeen: str | None = None  # Ostatnie podpisane żądanie.
    revokedAt: str | None = None  # Czas odwołania; brak = aktywne.

    @classmethod
    def from_dict(cls, data: Any) -> DeviceInfo:
        _require_fields(data, ("deviceId", "name", "deviceType", "level", "createdAt"), "DeviceInfo")
        return cls(
            deviceId=_as_str(data["deviceId"]),
            name=_as_str(data["name"]),
            deviceType=DeviceType(data["deviceType"]),
            level=DeviceLevel(data["level"]),
            createdAt=_as_str(data["createdAt"]),
            lastSeen=(_as_str(data["lastSeen"]) if data.get("lastSeen") is not None else None),
            revokedAt=(_as_str(data["revokedAt"]) if data.get("revokedAt") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["deviceId"] = self.deviceId
        result["name"] = self.name
        result["deviceType"] = self.deviceType.value
        result["level"] = self.level.value
        result["createdAt"] = self.createdAt
        if self.lastSeen is not None:
            result["lastSeen"] = self.lastSeen
        if self.revokedAt is not None:
            result["revokedAt"] = self.revokedAt
        return result


@dataclass
class DeviceList:
    """Lista urządzeń."""

    items: list[DeviceInfo]  # Urządzenia.

    @classmethod
    def from_dict(cls, data: Any) -> DeviceList:
        _require_fields(data, ("items",), "DeviceList")
        return cls(
            items=[DeviceInfo.from_dict(x) for x in _as_list(data["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["items"] = [x.to_dict() for x in self.items]
        return result


@dataclass
class ConversationCreate:
    """Założenie rozmowy."""

    title: str | None = None  # Tytuł rozmowy.

    @classmethod
    def from_dict(cls, data: Any) -> ConversationCreate:
        _require_fields(data, (), "ConversationCreate")
        return cls(
            title=(_as_str(data["title"]) if data.get("title") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        if self.title is not None:
            result["title"] = self.title
        return result


@dataclass
class ConversationInfo:
    """Rozmowa."""

    conversationId: str  # Identyfikator rozmowy.
    createdAt: str  # Czas założenia.
    updatedAt: str  # Czas ostatniej zmiany.
    title: str | None = None  # Tytuł rozmowy.

    @classmethod
    def from_dict(cls, data: Any) -> ConversationInfo:
        _require_fields(data, ("conversationId", "createdAt", "updatedAt"), "ConversationInfo")
        return cls(
            conversationId=_as_str(data["conversationId"]),
            createdAt=_as_str(data["createdAt"]),
            updatedAt=_as_str(data["updatedAt"]),
            title=(_as_str(data["title"]) if data.get("title") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["conversationId"] = self.conversationId
        result["createdAt"] = self.createdAt
        result["updatedAt"] = self.updatedAt
        if self.title is not None:
            result["title"] = self.title
        return result


@dataclass
class ConversationList:
    """Lista rozmów (od najnowszej)."""

    items: list[ConversationInfo]  # Rozmowy.

    @classmethod
    def from_dict(cls, data: Any) -> ConversationList:
        _require_fields(data, ("items",), "ConversationList")
        return cls(
            items=[ConversationInfo.from_dict(x) for x in _as_list(data["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["items"] = [x.to_dict() for x in self.items]
        return result


@dataclass
class ChatUserMessage:
    """Wiadomość użytkownika w rozmowie."""

    conversationId: str  # Identyfikator rozmowy.
    text: str  # Treść wiadomości (nie trafia do dziennika technicznego ani audytowego).

    @classmethod
    def from_dict(cls, data: Any) -> ChatUserMessage:
        _require_fields(data, ("conversationId", "text"), "ChatUserMessage")
        return cls(
            conversationId=_as_str(data["conversationId"]),
            text=_as_str(data["text"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["conversationId"] = self.conversationId
        result["text"] = self.text
        return result


@dataclass
class SendMessage:
    """Ciało POST /api/conversations/{id}/messages (identyfikator rozmowy jest w ścieżce)."""

    text: str  # Treść wiadomości (nie trafia do dziennika technicznego ani audytowego).
    clientId: str | None = None  # Klucz idempotencji klienta; ponowienie z tym samym kluczem nie uruchamia drugiej odpowiedzi.

    @classmethod
    def from_dict(cls, data: Any) -> SendMessage:
        _require_fields(data, ("text",), "SendMessage")
        return cls(
            text=_as_str(data["text"]),
            clientId=(_as_str(data["clientId"]) if data.get("clientId") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["text"] = self.text
        if self.clientId is not None:
            result["clientId"] = self.clientId
        return result


@dataclass
class MessageAccepted:
    """Potwierdzenie przyjęcia wiadomości; odpowiedź przychodzi strumieniem zdarzeń chat.chunk i chat.end."""

    conversationId: str  # Identyfikator rozmowy.
    messageId: str  # Identyfikator zapisanej wiadomości.
    duplicate: bool  # Prawda, gdy ta sama koperta (id) była już przyjęta; odpowiedź nie jest generowana drugi raz.

    @classmethod
    def from_dict(cls, data: Any) -> MessageAccepted:
        _require_fields(data, ("conversationId", "messageId", "duplicate"), "MessageAccepted")
        return cls(
            conversationId=_as_str(data["conversationId"]),
            messageId=_as_str(data["messageId"]),
            duplicate=_as_bool(data["duplicate"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["conversationId"] = self.conversationId
        result["messageId"] = self.messageId
        result["duplicate"] = self.duplicate
        return result


@dataclass
class MessageInfo:
    """Wiadomość z historii rozmowy."""

    messageId: str  # Identyfikator wiadomości.
    seq: int  # Kolejny numer wiadomości w bazie (rosnący); kursor stronicowania.
    role: str  # user, assistant lub system.
    text: str  # Treść wiadomości.
    status: str  # complete, interrupted lub failed.
    createdAt: str  # Czas zapisu.

    @classmethod
    def from_dict(cls, data: Any) -> MessageInfo:
        _require_fields(data, ("messageId", "seq", "role", "text", "status", "createdAt"), "MessageInfo")
        return cls(
            messageId=_as_str(data["messageId"]),
            seq=_as_int(data["seq"]),
            role=_as_str(data["role"]),
            text=_as_str(data["text"]),
            status=_as_str(data["status"]),
            createdAt=_as_str(data["createdAt"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["messageId"] = self.messageId
        result["seq"] = self.seq
        result["role"] = self.role
        result["text"] = self.text
        result["status"] = self.status
        result["createdAt"] = self.createdAt
        return result


@dataclass
class MessageList:
    """Historia rozmowy (rosnąco po seq)."""

    conversationId: str  # Identyfikator rozmowy.
    items: list[MessageInfo]  # Wiadomości.
    hasMore: bool  # Prawda, gdy są dalsze wiadomości po ostatniej zwróconej.

    @classmethod
    def from_dict(cls, data: Any) -> MessageList:
        _require_fields(data, ("conversationId", "items", "hasMore"), "MessageList")
        return cls(
            conversationId=_as_str(data["conversationId"]),
            items=[MessageInfo.from_dict(x) for x in _as_list(data["items"])],
            hasMore=_as_bool(data["hasMore"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["conversationId"] = self.conversationId
        result["items"] = [x.to_dict() for x in self.items]
        result["hasMore"] = self.hasMore
        return result


@dataclass
class ChatChunk:
    """Fragment odpowiedzi strumieniowej."""

    conversationId: str  # Identyfikator rozmowy.
    index: int  # Numer fragmentu od 0.
    text: str  # Fragment tekstu odpowiedzi.

    @classmethod
    def from_dict(cls, data: Any) -> ChatChunk:
        _require_fields(data, ("conversationId", "index", "text"), "ChatChunk")
        return cls(
            conversationId=_as_str(data["conversationId"]),
            index=_as_int(data["index"]),
            text=_as_str(data["text"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["conversationId"] = self.conversationId
        result["index"] = self.index
        result["text"] = self.text
        return result


@dataclass
class ChatEnd:
    """Zakończenie odpowiedzi strumieniowej."""

    conversationId: str  # Identyfikator rozmowy.
    reason: ChatEndReason  # Powód zakończenia.
    chunks: int  # Liczba wysłanych fragmentów.

    @classmethod
    def from_dict(cls, data: Any) -> ChatEnd:
        _require_fields(data, ("conversationId", "reason", "chunks"), "ChatEnd")
        return cls(
            conversationId=_as_str(data["conversationId"]),
            reason=ChatEndReason(data["reason"]),
            chunks=_as_int(data["chunks"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["conversationId"] = self.conversationId
        result["reason"] = self.reason.value
        result["chunks"] = self.chunks
        return result


@dataclass
class MemoryWrite:
    """Zapis wpisu pamięci (osadzenie liczy rdzeń lokalnie)."""

    kind: MemoryKind  # Rodzaj pamięci.
    text: str  # Treść wpisu.
    source: str | None = None  # Źródło wpisu (domyślnie user).
    confidence: float | None = None  # Pewność 0–1 (domyślnie 1).
    retentionClass: str | None = None  # Klasa retencji (domyślnie zależna od rodzaju).

    @classmethod
    def from_dict(cls, data: Any) -> MemoryWrite:
        _require_fields(data, ("kind", "text"), "MemoryWrite")
        return cls(
            kind=MemoryKind(data["kind"]),
            text=_as_str(data["text"]),
            source=(_as_str(data["source"]) if data.get("source") is not None else None),
            confidence=(_as_float(data["confidence"]) if data.get("confidence") is not None else None),
            retentionClass=(_as_str(data["retentionClass"]) if data.get("retentionClass") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["kind"] = self.kind.value
        result["text"] = self.text
        if self.source is not None:
            result["source"] = self.source
        if self.confidence is not None:
            result["confidence"] = self.confidence
        if self.retentionClass is not None:
            result["retentionClass"] = self.retentionClass
        return result


@dataclass
class MemoryUpdate:
    """Zmiana wpisu pamięci; pominięte pola zostają bez zmian."""

    text: str | None = None  # Nowa treść (osadzenie jest liczone ponownie).
    confidence: float | None = None  # Nowa pewność 0–1.
    kind: MemoryKind | None = None  # Nowy rodzaj.

    @classmethod
    def from_dict(cls, data: Any) -> MemoryUpdate:
        _require_fields(data, (), "MemoryUpdate")
        return cls(
            text=(_as_str(data["text"]) if data.get("text") is not None else None),
            confidence=(_as_float(data["confidence"]) if data.get("confidence") is not None else None),
            kind=(MemoryKind(data["kind"]) if data.get("kind") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        if self.text is not None:
            result["text"] = self.text
        if self.confidence is not None:
            result["confidence"] = self.confidence
        if self.kind is not None:
            result["kind"] = self.kind.value
        return result


@dataclass
class MemoryItem:
    """Wpis pamięci."""

    id: str  # Identyfikator wpisu.
    kind: MemoryKind  # Rodzaj pamięci.
    text: str  # Treść wpisu.
    source: str  # Źródło wpisu.
    confidence: float  # Pewność 0–1.
    createdAt: str  # Czas zapisu.
    distance: float | None = None  # Odległość kosinusowa od zapytania (tylko w wyszukiwaniu; mniejsza = bliżej).

    @classmethod
    def from_dict(cls, data: Any) -> MemoryItem:
        _require_fields(data, ("id", "kind", "text", "source", "confidence", "createdAt"), "MemoryItem")
        return cls(
            id=_as_str(data["id"]),
            kind=MemoryKind(data["kind"]),
            text=_as_str(data["text"]),
            source=_as_str(data["source"]),
            confidence=_as_float(data["confidence"]),
            createdAt=_as_str(data["createdAt"]),
            distance=(_as_float(data["distance"]) if data.get("distance") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["id"] = self.id
        result["kind"] = self.kind.value
        result["text"] = self.text
        result["source"] = self.source
        result["confidence"] = self.confidence
        result["createdAt"] = self.createdAt
        if self.distance is not None:
            result["distance"] = self.distance
        return result


@dataclass
class MemoryList:
    """Wynik wyszukiwania lub listy pamięci."""

    items: list[MemoryItem]  # Wpisy od najtrafniejszego.
    mode: str  # semantic (indeks pgvector) albo text (zapas bez osadzeń).

    @classmethod
    def from_dict(cls, data: Any) -> MemoryList:
        _require_fields(data, ("items", "mode"), "MemoryList")
        return cls(
            items=[MemoryItem.from_dict(x) for x in _as_list(data["items"])],
            mode=_as_str(data["mode"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["items"] = [x.to_dict() for x in self.items]
        result["mode"] = self.mode
        return result


@dataclass
class MemoryDeleted:
    """Wynik usunięcia wpisu pamięci."""

    id: str  # Identyfikator wpisu.
    hard: bool  # Prawda: usunięcie twarde (bez cofnięcia).
    undoAuditId: int | None = None  # Identyfikator wpisu audytu do cofnięcia w ciągu 7 dni (audit.undo).

    @classmethod
    def from_dict(cls, data: Any) -> MemoryDeleted:
        _require_fields(data, ("id", "hard"), "MemoryDeleted")
        return cls(
            id=_as_str(data["id"]),
            hard=_as_bool(data["hard"]),
            undoAuditId=(_as_int(data["undoAuditId"]) if data.get("undoAuditId") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["id"] = self.id
        result["hard"] = self.hard
        if self.undoAuditId is not None:
            result["undoAuditId"] = self.undoAuditId
        return result


@dataclass
class JobCreate:
    """Nowe zadanie kolejki."""

    kind: str  # Rodzaj zadania (obsługiwany przez workera).
    title: str | None = None  # Krótki opis bez treści wiadomości.
    requiresApproval: bool | None = None  # Prawda: zadanie czeka na zatwierdzenie (domyślnie fałsz).
    delaySeconds: int | None = None  # Opóźnienie wykonania (od zatwierdzenia lub od utworzenia).
    payload: Any | None = None  # Parametry zadania.
    maxAttempts: int | None = None  # Liczba prób (domyślnie 5).

    @classmethod
    def from_dict(cls, data: Any) -> JobCreate:
        _require_fields(data, ("kind",), "JobCreate")
        return cls(
            kind=_as_str(data["kind"]),
            title=(_as_str(data["title"]) if data.get("title") is not None else None),
            requiresApproval=(_as_bool(data["requiresApproval"]) if data.get("requiresApproval") is not None else None),
            delaySeconds=(_as_int(data["delaySeconds"]) if data.get("delaySeconds") is not None else None),
            payload=(data["payload"] if data.get("payload") is not None else None),
            maxAttempts=(_as_int(data["maxAttempts"]) if data.get("maxAttempts") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["kind"] = self.kind
        if self.title is not None:
            result["title"] = self.title
        if self.requiresApproval is not None:
            result["requiresApproval"] = self.requiresApproval
        if self.delaySeconds is not None:
            result["delaySeconds"] = self.delaySeconds
        if self.payload is not None:
            result["payload"] = self.payload
        if self.maxAttempts is not None:
            result["maxAttempts"] = self.maxAttempts
        return result


@dataclass
class JobInfo:
    """Zadanie kolejki."""

    id: int  # Numer zadania.
    kind: str  # Rodzaj zadania.
    state: JobState  # Stan zadania.
    runAt: str  # Najwcześniejszy czas wykonania.
    attempts: int  # Liczba wykonanych prób.
    maxAttempts: int  # Dozwolona liczba prób.
    createdAt: str  # Czas utworzenia.
    title: str | None = None  # Krótki opis.

    @classmethod
    def from_dict(cls, data: Any) -> JobInfo:
        _require_fields(data, ("id", "kind", "state", "runAt", "attempts", "maxAttempts", "createdAt"), "JobInfo")
        return cls(
            id=_as_int(data["id"]),
            kind=_as_str(data["kind"]),
            state=JobState(data["state"]),
            runAt=_as_str(data["runAt"]),
            attempts=_as_int(data["attempts"]),
            maxAttempts=_as_int(data["maxAttempts"]),
            createdAt=_as_str(data["createdAt"]),
            title=(_as_str(data["title"]) if data.get("title") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["id"] = self.id
        result["kind"] = self.kind
        result["state"] = self.state.value
        result["runAt"] = self.runAt
        result["attempts"] = self.attempts
        result["maxAttempts"] = self.maxAttempts
        result["createdAt"] = self.createdAt
        if self.title is not None:
            result["title"] = self.title
        return result


@dataclass
class JobList:
    """Lista zadań kolejki (od najnowszego)."""

    items: list[JobInfo]  # Zadania.

    @classmethod
    def from_dict(cls, data: Any) -> JobList:
        _require_fields(data, ("items",), "JobList")
        return cls(
            items=[JobInfo.from_dict(x) for x in _as_list(data["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["items"] = [x.to_dict() for x in self.items]
        return result


@dataclass
class DecisionInfo:
    """Decyzja oczekująca lub rozstrzygnięta (mirror eksportu decyzji sesji administracyjnych)."""

    id: str  # Identyfikator w postaci konto-sesja8:id decyzji.
    kind: str  # Rodzaj decyzji z eksportu (np. plan, point-acceptance, limit).
    title: str  # Tytuł.
    summary: str  # Streszczenie ≤ 300 znaków po redakcji sekretów.
    state: str  # pending, resolved lub withdrawn.
    irreversible: bool  # Prawda: rozstrzygnięcie nieodwracalne (krytyczne).
    firstSeenAt: str  # Kiedy rdzeń po raz pierwszy zobaczył decyzję.
    pointNr: int | None = None  # Numer punktu planu.
    account: str | None = None  # Konto sesji administracyjnej.
    place: str | None = None  # Miejsce (konfiguracja) sesji.
    sessionTitle: str | None = None  # Tytuł sesji.

    @classmethod
    def from_dict(cls, data: Any) -> DecisionInfo:
        _require_fields(data, ("id", "kind", "title", "summary", "state", "irreversible", "firstSeenAt"), "DecisionInfo")
        return cls(
            id=_as_str(data["id"]),
            kind=_as_str(data["kind"]),
            title=_as_str(data["title"]),
            summary=_as_str(data["summary"]),
            state=_as_str(data["state"]),
            irreversible=_as_bool(data["irreversible"]),
            firstSeenAt=_as_str(data["firstSeenAt"]),
            pointNr=(_as_int(data["pointNr"]) if data.get("pointNr") is not None else None),
            account=(_as_str(data["account"]) if data.get("account") is not None else None),
            place=(_as_str(data["place"]) if data.get("place") is not None else None),
            sessionTitle=(_as_str(data["sessionTitle"]) if data.get("sessionTitle") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["id"] = self.id
        result["kind"] = self.kind
        result["title"] = self.title
        result["summary"] = self.summary
        result["state"] = self.state
        result["irreversible"] = self.irreversible
        result["firstSeenAt"] = self.firstSeenAt
        if self.pointNr is not None:
            result["pointNr"] = self.pointNr
        if self.account is not None:
            result["account"] = self.account
        if self.place is not None:
            result["place"] = self.place
        if self.sessionTitle is not None:
            result["sessionTitle"] = self.sessionTitle
        return result


@dataclass
class DecisionList:
    """Lista decyzji (oczekujące najpierw)."""

    items: list[DecisionInfo]  # Decyzje.

    @classmethod
    def from_dict(cls, data: Any) -> DecisionList:
        _require_fields(data, ("items",), "DecisionList")
        return cls(
            items=[DecisionInfo.from_dict(x) for x in _as_list(data["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["items"] = [x.to_dict() for x in self.items]
        return result


@dataclass
class DecisionShown:
    """Wskazanie sesji, w której rozstrzyga się decyzję (wersja 1 eksportu: rdzeń tylko powiadamia i pokazuje)."""

    id: str  # Identyfikator decyzji.
    instruction: str  # Polecenie do wpisania w oknie sesji (nadzor-akceptuj lub nadzor-odrzuc).
    account: str | None = None  # Konto sesji.
    sessionId: str | None = None  # Identyfikator sesji.
    place: str | None = None  # Miejsce sesji.
    pointNr: int | None = None  # Numer punktu.

    @classmethod
    def from_dict(cls, data: Any) -> DecisionShown:
        _require_fields(data, ("id", "instruction"), "DecisionShown")
        return cls(
            id=_as_str(data["id"]),
            instruction=_as_str(data["instruction"]),
            account=(_as_str(data["account"]) if data.get("account") is not None else None),
            sessionId=(_as_str(data["sessionId"]) if data.get("sessionId") is not None else None),
            place=(_as_str(data["place"]) if data.get("place") is not None else None),
            pointNr=(_as_int(data["pointNr"]) if data.get("pointNr") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["id"] = self.id
        result["instruction"] = self.instruction
        if self.account is not None:
            result["account"] = self.account
        if self.sessionId is not None:
            result["sessionId"] = self.sessionId
        if self.place is not None:
            result["place"] = self.place
        if self.pointNr is not None:
            result["pointNr"] = self.pointNr
        return result


@dataclass
class OrderInfo:
    """Zlecenie agenta w tle (z eksportu work-orders)."""

    id: str  # Identyfikator zlecenia.
    state: str  # Stan zlecenia (wartości OrderState lub z eksportu).
    sessionId: str | None = None  # Sesja zlecająca.
    account: str | None = None  # Konto sesji.
    role: str | None = None  # Rola agenta.
    title: str | None = None  # Tytuł.
    costUsd: float | None = None  # Dotychczasowy koszt w USD.

    @classmethod
    def from_dict(cls, data: Any) -> OrderInfo:
        _require_fields(data, ("id", "state"), "OrderInfo")
        return cls(
            id=_as_str(data["id"]),
            state=_as_str(data["state"]),
            sessionId=(_as_str(data["sessionId"]) if data.get("sessionId") is not None else None),
            account=(_as_str(data["account"]) if data.get("account") is not None else None),
            role=(_as_str(data["role"]) if data.get("role") is not None else None),
            title=(_as_str(data["title"]) if data.get("title") is not None else None),
            costUsd=(_as_float(data["costUsd"]) if data.get("costUsd") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["id"] = self.id
        result["state"] = self.state
        if self.sessionId is not None:
            result["sessionId"] = self.sessionId
        if self.account is not None:
            result["account"] = self.account
        if self.role is not None:
            result["role"] = self.role
        if self.title is not None:
            result["title"] = self.title
        if self.costUsd is not None:
            result["costUsd"] = self.costUsd
        return result


@dataclass
class OrderList:
    """Lista zleceń."""

    items: list[OrderInfo]  # Zlecenia.

    @classmethod
    def from_dict(cls, data: Any) -> OrderList:
        _require_fields(data, ("items",), "OrderList")
        return cls(
            items=[OrderInfo.from_dict(x) for x in _as_list(data["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["items"] = [x.to_dict() for x in self.items]
        return result


@dataclass
class AgentStart:
    """Uruchomienie agenta w tle (jedna lista parametrów wg części A §A4.13)."""

    agentType: str  # Typ agenta (ogolny, planowanie, rozpoznanie, weryfikator, wykonawca).
    task: str  # Pełne zadanie dla agenta (nie trafia do dziennika audytowego).
    sessionId: str | None = None  # Sesja zlecająca (domyślnie sesja rdzenia).
    description: str | None = None  # Krótki opis.
    model: str | None = None  # Etykieta modelu.
    role: str | None = None  # Rola w zespole.
    effort: str | None = None  # Effort modelu.
    maxTurns: int | None = None  # Limit tur.
    budgetUsd: float | None = None  # Budżet w USD.
    writeScope: list[str] | None = None  # Ścieżki dozwolone do zapisu.
    worktree: str | None = None  # Drzewo robocze agenta.

    @classmethod
    def from_dict(cls, data: Any) -> AgentStart:
        _require_fields(data, ("agentType", "task"), "AgentStart")
        return cls(
            agentType=_as_str(data["agentType"]),
            task=_as_str(data["task"]),
            sessionId=(_as_str(data["sessionId"]) if data.get("sessionId") is not None else None),
            description=(_as_str(data["description"]) if data.get("description") is not None else None),
            model=(_as_str(data["model"]) if data.get("model") is not None else None),
            role=(_as_str(data["role"]) if data.get("role") is not None else None),
            effort=(_as_str(data["effort"]) if data.get("effort") is not None else None),
            maxTurns=(_as_int(data["maxTurns"]) if data.get("maxTurns") is not None else None),
            budgetUsd=(_as_float(data["budgetUsd"]) if data.get("budgetUsd") is not None else None),
            writeScope=([_as_str(x) for x in _as_list(data["writeScope"])] if data.get("writeScope") is not None else None),
            worktree=(_as_str(data["worktree"]) if data.get("worktree") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["agentType"] = self.agentType
        result["task"] = self.task
        if self.sessionId is not None:
            result["sessionId"] = self.sessionId
        if self.description is not None:
            result["description"] = self.description
        if self.model is not None:
            result["model"] = self.model
        if self.role is not None:
            result["role"] = self.role
        if self.effort is not None:
            result["effort"] = self.effort
        if self.maxTurns is not None:
            result["maxTurns"] = self.maxTurns
        if self.budgetUsd is not None:
            result["budgetUsd"] = self.budgetUsd
        if self.writeScope is not None:
            result["writeScope"] = [x for x in self.writeScope]
        if self.worktree is not None:
            result["worktree"] = self.worktree
        return result


@dataclass
class AgentMessage:
    """Wiadomość do agenta w tle."""

    text: str  # Treść wiadomości (nie trafia do dziennika audytowego).

    @classmethod
    def from_dict(cls, data: Any) -> AgentMessage:
        _require_fields(data, ("text",), "AgentMessage")
        return cls(
            text=_as_str(data["text"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["text"] = self.text
        return result


@dataclass
class AgentInfo:
    """Stan agenta w tle."""

    sessionId: str  # Sesja zlecająca.
    number: int  # Numer agenta w sesji.
    state: str  # Stan agenta.
    agentType: str | None = None  # Typ agenta.
    costUsd: float | None = None  # Dotychczasowy koszt.
    ignoredParams: list[str] | None = None  # Parametry pominięte, bo adapter agentów ich jeszcze nie obsługuje.

    @classmethod
    def from_dict(cls, data: Any) -> AgentInfo:
        _require_fields(data, ("sessionId", "number", "state"), "AgentInfo")
        return cls(
            sessionId=_as_str(data["sessionId"]),
            number=_as_int(data["number"]),
            state=_as_str(data["state"]),
            agentType=(_as_str(data["agentType"]) if data.get("agentType") is not None else None),
            costUsd=(_as_float(data["costUsd"]) if data.get("costUsd") is not None else None),
            ignoredParams=([_as_str(x) for x in _as_list(data["ignoredParams"])] if data.get("ignoredParams") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["sessionId"] = self.sessionId
        result["number"] = self.number
        result["state"] = self.state
        if self.agentType is not None:
            result["agentType"] = self.agentType
        if self.costUsd is not None:
            result["costUsd"] = self.costUsd
        if self.ignoredParams is not None:
            result["ignoredParams"] = [x for x in self.ignoredParams]
        return result


@dataclass
class AutonomySetting:
    """Ustawienie autonomii kategorii (kategoria * = poziom domyślny)."""

    category: str  # Kategoria.
    level: AutonomyLevel  # Ustawiony poziom.
    lockedMaxLevel: int  # Najwyższy dozwolony poziom; 0 = kategoria wyłączona w kodzie.
    description: str  # Opis kategorii.

    @classmethod
    def from_dict(cls, data: Any) -> AutonomySetting:
        _require_fields(data, ("category", "level", "lockedMaxLevel", "description"), "AutonomySetting")
        return cls(
            category=_as_str(data["category"]),
            level=AutonomyLevel(data["level"]),
            lockedMaxLevel=_as_int(data["lockedMaxLevel"]),
            description=_as_str(data["description"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["category"] = self.category
        result["level"] = self.level.value
        result["lockedMaxLevel"] = self.lockedMaxLevel
        result["description"] = self.description
        return result


@dataclass
class AutonomyList:
    """Ustawienia autonomii."""

    defaultLevel: AutonomyLevel  # Poziom domyślny.
    items: list[AutonomySetting]  # Ustawienia kategorii.

    @classmethod
    def from_dict(cls, data: Any) -> AutonomyList:
        _require_fields(data, ("defaultLevel", "items"), "AutonomyList")
        return cls(
            defaultLevel=AutonomyLevel(data["defaultLevel"]),
            items=[AutonomySetting.from_dict(x) for x in _as_list(data["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["defaultLevel"] = self.defaultLevel.value
        result["items"] = [x.to_dict() for x in self.items]
        return result


@dataclass
class AutonomyUpdate:
    """Zmiana poziomu autonomii kategorii."""

    level: AutonomyLevel  # Nowy poziom; 3 wymaga potwierdzenia biometrycznego (działanie krytyczne).

    @classmethod
    def from_dict(cls, data: Any) -> AutonomyUpdate:
        _require_fields(data, ("level",), "AutonomyUpdate")
        return cls(
            level=AutonomyLevel(data["level"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["level"] = self.level.value
        return result


@dataclass
class AuditEntry:
    """Wpis dziennika audytowego (bez treści)."""

    id: int  # Numer wpisu.
    ts: str  # Czas.
    actor: str  # device:id, admin:nazwa, rule:id lub system.
    plane: str  # command, content lub system.
    action: str  # area.action.
    level: str  # read, change lub critical.
    result: str  # Skutek działania.
    undoable: bool  # Prawda, gdy wpis ma token cofnięcia i nie został cofnięty.
    conversationId: str | None = None  # Rozmowa, której dotyczy wpis.

    @classmethod
    def from_dict(cls, data: Any) -> AuditEntry:
        _require_fields(data, ("id", "ts", "actor", "plane", "action", "level", "result", "undoable"), "AuditEntry")
        return cls(
            id=_as_int(data["id"]),
            ts=_as_str(data["ts"]),
            actor=_as_str(data["actor"]),
            plane=_as_str(data["plane"]),
            action=_as_str(data["action"]),
            level=_as_str(data["level"]),
            result=_as_str(data["result"]),
            undoable=_as_bool(data["undoable"]),
            conversationId=(_as_str(data["conversationId"]) if data.get("conversationId") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["id"] = self.id
        result["ts"] = self.ts
        result["actor"] = self.actor
        result["plane"] = self.plane
        result["action"] = self.action
        result["level"] = self.level
        result["result"] = self.result
        result["undoable"] = self.undoable
        if self.conversationId is not None:
            result["conversationId"] = self.conversationId
        return result


@dataclass
class AuditList:
    """Wpisy dziennika audytowego (od najnowszego)."""

    items: list[AuditEntry]  # Wpisy.

    @classmethod
    def from_dict(cls, data: Any) -> AuditList:
        _require_fields(data, ("items",), "AuditList")
        return cls(
            items=[AuditEntry.from_dict(x) for x in _as_list(data["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["items"] = [x.to_dict() for x in self.items]
        return result


@dataclass
class AuthChallenge:
    """Wyzwanie uwierzytelniające gniazdo WebSocket (ADR-12); odpowiedź to podpis nonce kluczem urządzenia."""

    nonce: str  # Jednorazowa wartość do podpisania.
    expiresInSeconds: int  # Czas na odpowiedź.

    @classmethod
    def from_dict(cls, data: Any) -> AuthChallenge:
        _require_fields(data, ("nonce", "expiresInSeconds"), "AuthChallenge")
        return cls(
            nonce=_as_str(data["nonce"]),
            expiresInSeconds=_as_int(data["expiresInSeconds"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["nonce"] = self.nonce
        result["expiresInSeconds"] = self.expiresInSeconds
        return result


@dataclass
class AuthResponse:
    """Odpowiedź na wyzwanie: podpis Ed25519 nad tekstem DANACO-TOO-WS-V1, nonce i deviceId rozdzielonymi znakiem nowego wiersza."""

    deviceId: str  # Identyfikator urządzenia.
    signature: str  # Podpis (Base64).
    lastEventId: int | None = None  # Ostatni odebrany seq — rdzeń wznawia od następnego zdarzenia.

    @classmethod
    def from_dict(cls, data: Any) -> AuthResponse:
        _require_fields(data, ("deviceId", "signature"), "AuthResponse")
        return cls(
            deviceId=_as_str(data["deviceId"]),
            signature=_as_str(data["signature"]),
            lastEventId=(_as_int(data["lastEventId"]) if data.get("lastEventId") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["deviceId"] = self.deviceId
        result["signature"] = self.signature
        if self.lastEventId is not None:
            result["lastEventId"] = self.lastEventId
        return result


@dataclass
class StreamReady:
    """Gniazdo uwierzytelnione; strumień zdarzeń rozpoczęty."""

    deviceId: str  # Identyfikator urządzenia.
    contractVersion: str  # Wersja kontraktu rdzenia.
    lastSeq: int  # Aktualny numer zdarzenia rdzenia.
    resumed: bool  # Prawda, gdy rdzeń odtwarza zaległe zdarzenia od lastEventId.

    @classmethod
    def from_dict(cls, data: Any) -> StreamReady:
        _require_fields(data, ("deviceId", "contractVersion", "lastSeq", "resumed"), "StreamReady")
        return cls(
            deviceId=_as_str(data["deviceId"]),
            contractVersion=_as_str(data["contractVersion"]),
            lastSeq=_as_int(data["lastSeq"]),
            resumed=_as_bool(data["resumed"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["deviceId"] = self.deviceId
        result["contractVersion"] = self.contractVersion
        result["lastSeq"] = self.lastSeq
        result["resumed"] = self.resumed
        return result


@dataclass
class SystemSnapshot:
    """Stan rdzenia: odpowiedź na brak możliwości wznowienia (E_RESUME_GAP) i na żądanie stanu."""

    lastSeq: int  # Aktualny numer zdarzenia.
    pendingDecisions: int  # Decyzje oczekujące.
    pendingJobs: int  # Zadania czekające na zatwierdzenie.
    activeAgents: int  # Agenci pracujący.
    conversations: int  # Liczba rozmów.
    modelAccounts: Any | None = None  # Kolejka kont modelu i rotacja (bez sekretów): mode, available, total, queue, switches24h, recent.

    @classmethod
    def from_dict(cls, data: Any) -> SystemSnapshot:
        _require_fields(data, ("lastSeq", "pendingDecisions", "pendingJobs", "activeAgents", "conversations"), "SystemSnapshot")
        return cls(
            lastSeq=_as_int(data["lastSeq"]),
            pendingDecisions=_as_int(data["pendingDecisions"]),
            pendingJobs=_as_int(data["pendingJobs"]),
            activeAgents=_as_int(data["activeAgents"]),
            conversations=_as_int(data["conversations"]),
            modelAccounts=(data["modelAccounts"] if data.get("modelAccounts") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["lastSeq"] = self.lastSeq
        result["pendingDecisions"] = self.pendingDecisions
        result["pendingJobs"] = self.pendingJobs
        result["activeAgents"] = self.activeAgents
        result["conversations"] = self.conversations
        if self.modelAccounts is not None:
            result["modelAccounts"] = self.modelAccounts
        return result


@dataclass
class Notification:
    """Powiadomienie dla klientów (bez treści wiadomości osób trzecich)."""

    kind: str  # decision, job, agent lub memory.
    title: str  # Tytuł powiadomienia.
    refId: str | None = None  # Identyfikator powiązanego zasobu.

    @classmethod
    def from_dict(cls, data: Any) -> Notification:
        _require_fields(data, ("kind", "title"), "Notification")
        return cls(
            kind=_as_str(data["kind"]),
            title=_as_str(data["title"]),
            refId=(_as_str(data["refId"]) if data.get("refId") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["kind"] = self.kind
        result["title"] = self.title
        if self.refId is not None:
            result["refId"] = self.refId
        return result


@dataclass
class MailMessageInfo:
    """Wiadomość pocztowa z klasyfikacją (bez pełnej treści; fragment ograniczony, dla kodów jednorazowych brak)."""

    id: int  # Numer wiadomości w rdzeniu.
    account: str  # Skrzynka (dnaharnowicz, dnaharnowicz-com, dnaharnowicz-nah).
    sender: str  # Adres nadawcy.
    subject: str  # Temat.
    receivedAt: str  # Czas odebrania.
    unread: bool  # Nieprzeczytana.
    label: str  # urgent, important, info lub noise.
    category: str  # Kategoria autonomii.
    confidence: float  # Pewność klasyfikacji 0–1.
    reasons: list[str]  # Powody klasyfikacji.
    threadId: str | None = None  # Identyfikator wątku JMAP.
    senderName: str | None = None  # Nazwa nadawcy.
    snippet: str | None = None  # Krótki fragment treści.

    @classmethod
    def from_dict(cls, data: Any) -> MailMessageInfo:
        _require_fields(data, ("id", "account", "sender", "subject", "receivedAt", "unread", "label", "category", "confidence", "reasons"), "MailMessageInfo")
        return cls(
            id=_as_int(data["id"]),
            account=_as_str(data["account"]),
            sender=_as_str(data["sender"]),
            subject=_as_str(data["subject"]),
            receivedAt=_as_str(data["receivedAt"]),
            unread=_as_bool(data["unread"]),
            label=_as_str(data["label"]),
            category=_as_str(data["category"]),
            confidence=_as_float(data["confidence"]),
            reasons=[_as_str(x) for x in _as_list(data["reasons"])],
            threadId=(_as_str(data["threadId"]) if data.get("threadId") is not None else None),
            senderName=(_as_str(data["senderName"]) if data.get("senderName") is not None else None),
            snippet=(_as_str(data["snippet"]) if data.get("snippet") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["id"] = self.id
        result["account"] = self.account
        result["sender"] = self.sender
        result["subject"] = self.subject
        result["receivedAt"] = self.receivedAt
        result["unread"] = self.unread
        result["label"] = self.label
        result["category"] = self.category
        result["confidence"] = self.confidence
        result["reasons"] = [x for x in self.reasons]
        if self.threadId is not None:
            result["threadId"] = self.threadId
        if self.senderName is not None:
            result["senderName"] = self.senderName
        if self.snippet is not None:
            result["snippet"] = self.snippet
        return result


@dataclass
class MailList:
    """Lista wiadomości (od najnowszej)."""

    items: list[MailMessageInfo]  # Wiadomości.

    @classmethod
    def from_dict(cls, data: Any) -> MailList:
        _require_fields(data, ("items",), "MailList")
        return cls(
            items=[MailMessageInfo.from_dict(x) for x in _as_list(data["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["items"] = [x.to_dict() for x in self.items]
        return result


@dataclass
class MailDraftRequest:
    """Ciało POST /api/mail/{id}/draft."""

    instruction: str | None = None  # Wskazówka dla szkicu (do 300 znaków).

    @classmethod
    def from_dict(cls, data: Any) -> MailDraftRequest:
        _require_fields(data, (), "MailDraftRequest")
        return cls(
            instruction=(_as_str(data["instruction"]) if data.get("instruction") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        if self.instruction is not None:
            result["instruction"] = self.instruction
        return result


@dataclass
class MailDraftInfo:
    """Szkic odpowiedzi albo informacja, że dla kategorii przygotowano tylko podsumowanie (state summary_only)."""

    messageId: int  # Numer wiadomości.
    category: str  # Kategoria autonomii.
    level: int  # Poziom autonomii 0–3.
    state: str  # pending_approval, scheduled, sent, cancelled, failed, blocked lub summary_only.
    id: int | None = None  # Numer szkicu.
    account: str | None = None  # Skrzynka nadawcza.
    recipient: str | None = None  # Adresat.
    subject: str | None = None  # Temat odpowiedzi.
    body: str | None = None  # Treść szkicu.
    labeled: bool | None = None  # Oznaczenie asystenta (poziomy 2–3).
    jobId: int | None = None  # Zadanie wysyłki w kolejce.
    createdAt: str | None = None  # Czas utworzenia.
    reason: str | None = None  # Powód braku szkicu.

    @classmethod
    def from_dict(cls, data: Any) -> MailDraftInfo:
        _require_fields(data, ("messageId", "category", "level", "state"), "MailDraftInfo")
        return cls(
            messageId=_as_int(data["messageId"]),
            category=_as_str(data["category"]),
            level=_as_int(data["level"]),
            state=_as_str(data["state"]),
            id=(_as_int(data["id"]) if data.get("id") is not None else None),
            account=(_as_str(data["account"]) if data.get("account") is not None else None),
            recipient=(_as_str(data["recipient"]) if data.get("recipient") is not None else None),
            subject=(_as_str(data["subject"]) if data.get("subject") is not None else None),
            body=(_as_str(data["body"]) if data.get("body") is not None else None),
            labeled=(_as_bool(data["labeled"]) if data.get("labeled") is not None else None),
            jobId=(_as_int(data["jobId"]) if data.get("jobId") is not None else None),
            createdAt=(_as_str(data["createdAt"]) if data.get("createdAt") is not None else None),
            reason=(_as_str(data["reason"]) if data.get("reason") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["messageId"] = self.messageId
        result["category"] = self.category
        result["level"] = self.level
        result["state"] = self.state
        if self.id is not None:
            result["id"] = self.id
        if self.account is not None:
            result["account"] = self.account
        if self.recipient is not None:
            result["recipient"] = self.recipient
        if self.subject is not None:
            result["subject"] = self.subject
        if self.body is not None:
            result["body"] = self.body
        if self.labeled is not None:
            result["labeled"] = self.labeled
        if self.jobId is not None:
            result["jobId"] = self.jobId
        if self.createdAt is not None:
            result["createdAt"] = self.createdAt
        if self.reason is not None:
            result["reason"] = self.reason
        return result


@dataclass
class MailDraftList:
    """Lista szkiców (od najnowszego)."""

    items: list[MailDraftInfo]  # Szkice.

    @classmethod
    def from_dict(cls, data: Any) -> MailDraftList:
        _require_fields(data, ("items",), "MailDraftList")
        return cls(
            items=[MailDraftInfo.from_dict(x) for x in _as_list(data["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["items"] = [x.to_dict() for x in self.items]
        return result


@dataclass
class MailSummary:
    """Streszczenie wątku wiadomości; treść pobiera rdzeń przez JMAP, klient podaje tylko numer wiadomości."""

    messageId: int  # Numer wiadomości.
    subject: str  # Temat wiadomości.
    sender: str  # Adres nadawcy.
    summary: str  # Streszczenie (najwyżej 3000 znaków) albo fragment wiadomości.
    source: str  # model (streszczenie modelu) albo snippet (fragment wiadomości, gdy model jest niedostępny).

    @classmethod
    def from_dict(cls, data: Any) -> MailSummary:
        _require_fields(data, ("messageId", "subject", "sender", "summary", "source"), "MailSummary")
        return cls(
            messageId=_as_int(data["messageId"]),
            subject=_as_str(data["subject"]),
            sender=_as_str(data["sender"]),
            summary=_as_str(data["summary"]),
            source=_as_str(data["source"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["messageId"] = self.messageId
        result["subject"] = self.subject
        result["sender"] = self.sender
        result["summary"] = self.summary
        result["source"] = self.source
        return result


@dataclass
class CalendarEventInfo:
    """Wydarzenie kalendarza."""

    uid: str  # UID wydarzenia.
    start: str  # Początek.
    end: str  # Koniec.
    summary: str  # Tytuł.
    allDay: bool  # Wydarzenie całodniowe.

    @classmethod
    def from_dict(cls, data: Any) -> CalendarEventInfo:
        _require_fields(data, ("uid", "start", "end", "summary", "allDay"), "CalendarEventInfo")
        return cls(
            uid=_as_str(data["uid"]),
            start=_as_str(data["start"]),
            end=_as_str(data["end"]),
            summary=_as_str(data["summary"]),
            allDay=_as_bool(data["allDay"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["uid"] = self.uid
        result["start"] = self.start
        result["end"] = self.end
        result["summary"] = self.summary
        result["allDay"] = self.allDay
        return result


@dataclass
class CalendarEventList:
    """Wydarzenia kalendarza (parametry od, do, limit)."""

    items: list[CalendarEventInfo]  # Wydarzenia.

    @classmethod
    def from_dict(cls, data: Any) -> CalendarEventList:
        _require_fields(data, ("items",), "CalendarEventList")
        return cls(
            items=[CalendarEventInfo.from_dict(x) for x in _as_list(data["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["items"] = [x.to_dict() for x in self.items]
        return result


@dataclass
class CalendarProposalRequest:
    """Ciało POST /api/calendar/proposal."""

    subject: str  # Temat spotkania.
    durationMinutes: int  # Czas trwania 5–480 minut.
    windowStart: str | None = None  # Początek okna (domyślnie teraz).
    windowEnd: str | None = None  # Koniec okna (domyślnie +7 dni).
    count: int | None = None  # Liczba propozycji (domyślnie 3).

    @classmethod
    def from_dict(cls, data: Any) -> CalendarProposalRequest:
        _require_fields(data, ("subject", "durationMinutes"), "CalendarProposalRequest")
        return cls(
            subject=_as_str(data["subject"]),
            durationMinutes=_as_int(data["durationMinutes"]),
            windowStart=(_as_str(data["windowStart"]) if data.get("windowStart") is not None else None),
            windowEnd=(_as_str(data["windowEnd"]) if data.get("windowEnd") is not None else None),
            count=(_as_int(data["count"]) if data.get("count") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["subject"] = self.subject
        result["durationMinutes"] = self.durationMinutes
        if self.windowStart is not None:
            result["windowStart"] = self.windowStart
        if self.windowEnd is not None:
            result["windowEnd"] = self.windowEnd
        if self.count is not None:
            result["count"] = self.count
        return result


@dataclass
class CalendarSlot:
    """Wolne okno czasu."""

    start: str  # Początek.
    end: str  # Koniec.

    @classmethod
    def from_dict(cls, data: Any) -> CalendarSlot:
        _require_fields(data, ("start", "end"), "CalendarSlot")
        return cls(
            start=_as_str(data["start"]),
            end=_as_str(data["end"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["start"] = self.start
        result["end"] = self.end
        return result


@dataclass
class CalendarProposal:
    """Propozycja terminów z gotowym tekstem odpowiedzi."""

    subject: str  # Temat.
    slots: list[CalendarSlot]  # Wolne okna w godzinach pracy.
    text: str  # Tekst propozycji.

    @classmethod
    def from_dict(cls, data: Any) -> CalendarProposal:
        _require_fields(data, ("subject", "slots", "text"), "CalendarProposal")
        return cls(
            subject=_as_str(data["subject"]),
            slots=[CalendarSlot.from_dict(x) for x in _as_list(data["slots"])],
            text=_as_str(data["text"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["subject"] = self.subject
        result["slots"] = [x.to_dict() for x in self.slots]
        result["text"] = self.text
        return result


@dataclass
class ContextSnapshot:
    """Kontekst „co dzieje się teraz”: kalendarz, nieprzeczytane, otwarte decyzje i zatwierdzenia."""

    generatedAt: str  # Czas wygenerowania.
    calendar: Any  # Trwające i najbliższe 24 godziny wydarzenia.
    unread: Any  # Liczby nieprzeczytanych (poczta, telefon) i pilne wiadomości.
    openDecisions: int  # Decyzje czekające na Danaco Official.
    pendingApprovals: int  # Zadania czekające na zatwierdzenie.

    @classmethod
    def from_dict(cls, data: Any) -> ContextSnapshot:
        _require_fields(data, ("generatedAt", "calendar", "unread", "openDecisions", "pendingApprovals"), "ContextSnapshot")
        return cls(
            generatedAt=_as_str(data["generatedAt"]),
            calendar=data["calendar"],
            unread=data["unread"],
            openDecisions=_as_int(data["openDecisions"]),
            pendingApprovals=_as_int(data["pendingApprovals"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["generatedAt"] = self.generatedAt
        result["calendar"] = self.calendar
        result["unread"] = self.unread
        result["openDecisions"] = self.openDecisions
        result["pendingApprovals"] = self.pendingApprovals
        return result


@dataclass
class PhoneEventIn:
    """Zdarzenie telefonu z Androida."""

    externalId: str  # Identyfikator zdarzenia z telefonu (idempotencja).
    kind: str  # sms lub missed_call.
    peer: str  # Numer rozmówcy.
    peerName: str | None = None  # Nazwa kontaktu.
    text: str | None = None  # Treść SMS (nie jest zapisywana w całości).
    occurredAt: str | None = None  # Czas zdarzenia.

    @classmethod
    def from_dict(cls, data: Any) -> PhoneEventIn:
        _require_fields(data, ("externalId", "kind", "peer"), "PhoneEventIn")
        return cls(
            externalId=_as_str(data["externalId"]),
            kind=_as_str(data["kind"]),
            peer=_as_str(data["peer"]),
            peerName=(_as_str(data["peerName"]) if data.get("peerName") is not None else None),
            text=(_as_str(data["text"]) if data.get("text") is not None else None),
            occurredAt=(_as_str(data["occurredAt"]) if data.get("occurredAt") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["externalId"] = self.externalId
        result["kind"] = self.kind
        result["peer"] = self.peer
        if self.peerName is not None:
            result["peerName"] = self.peerName
        if self.text is not None:
            result["text"] = self.text
        if self.occurredAt is not None:
            result["occurredAt"] = self.occurredAt
        return result


@dataclass
class PhoneEventsRequest:
    """Ciało POST /api/phone/events (do 50 zdarzeń)."""

    events: list[PhoneEventIn]  # Zdarzenia.

    @classmethod
    def from_dict(cls, data: Any) -> PhoneEventsRequest:
        _require_fields(data, ("events",), "PhoneEventsRequest")
        return cls(
            events=[PhoneEventIn.from_dict(x) for x in _as_list(data["events"])],
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["events"] = [x.to_dict() for x in self.events]
        return result


@dataclass
class PhoneEventInfo:
    """Zdarzenie telefonu po klasyfikacji."""

    id: int  # Numer.
    externalId: str  # Identyfikator z telefonu.
    kind: str  # sms lub missed_call.
    peer: str  # Rozmówca.
    occurredAt: str  # Czas zdarzenia.
    label: str  # urgent, important, info lub noise.
    category: str  # Kategoria autonomii.
    confidence: float  # Pewność 0–1.
    notified: bool  # Wysłano powiadomienie.
    snippet: str | None = None  # Krótki fragment SMS.

    @classmethod
    def from_dict(cls, data: Any) -> PhoneEventInfo:
        _require_fields(data, ("id", "externalId", "kind", "peer", "occurredAt", "label", "category", "confidence", "notified"), "PhoneEventInfo")
        return cls(
            id=_as_int(data["id"]),
            externalId=_as_str(data["externalId"]),
            kind=_as_str(data["kind"]),
            peer=_as_str(data["peer"]),
            occurredAt=_as_str(data["occurredAt"]),
            label=_as_str(data["label"]),
            category=_as_str(data["category"]),
            confidence=_as_float(data["confidence"]),
            notified=_as_bool(data["notified"]),
            snippet=(_as_str(data["snippet"]) if data.get("snippet") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["id"] = self.id
        result["externalId"] = self.externalId
        result["kind"] = self.kind
        result["peer"] = self.peer
        result["occurredAt"] = self.occurredAt
        result["label"] = self.label
        result["category"] = self.category
        result["confidence"] = self.confidence
        result["notified"] = self.notified
        if self.snippet is not None:
            result["snippet"] = self.snippet
        return result


@dataclass
class PhoneEventsResult:
    """Wynik przyjęcia zdarzeń telefonu."""

    accepted: int  # Przyjęte.
    duplicates: int  # Pominięte duplikaty.
    items: list[PhoneEventInfo]  # Przyjęte zdarzenia.

    @classmethod
    def from_dict(cls, data: Any) -> PhoneEventsResult:
        _require_fields(data, ("accepted", "duplicates", "items"), "PhoneEventsResult")
        return cls(
            accepted=_as_int(data["accepted"]),
            duplicates=_as_int(data["duplicates"]),
            items=[PhoneEventInfo.from_dict(x) for x in _as_list(data["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["accepted"] = self.accepted
        result["duplicates"] = self.duplicates
        result["items"] = [x.to_dict() for x in self.items]
        return result


@dataclass
class QueueChanged:
    """Zmiana stanu zadania kolejki."""

    jobId: int  # Numer zadania.
    state: JobState  # Nowy stan.

    @classmethod
    def from_dict(cls, data: Any) -> QueueChanged:
        _require_fields(data, ("jobId", "state"), "QueueChanged")
        return cls(
            jobId=_as_int(data["jobId"]),
            state=JobState(data["state"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["jobId"] = self.jobId
        result["state"] = self.state.value
        return result


@dataclass
class Heartbeat:
    """Sygnał żywotności połączenia (co 10 s; nie jest buforowany do wznowienia)."""

    time: str  # Czas rdzenia.

    @classmethod
    def from_dict(cls, data: Any) -> Heartbeat:
        _require_fields(data, ("time",), "Heartbeat")
        return cls(
            time=_as_str(data["time"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["time"] = self.time
        return result


@dataclass
class HealthStatus:
    """Odpowiedź punktu zdrowia (bez danych wrażliwych, dostępna bez podpisu)."""

    status: str  # ok, gdy proces rdzenia działa.
    version: str  # Wersja rdzenia.
    sha: str  # Skrót commita wydania.

    @classmethod
    def from_dict(cls, data: Any) -> HealthStatus:
        _require_fields(data, ("status", "version", "sha"), "HealthStatus")
        return cls(
            status=_as_str(data["status"]),
            version=_as_str(data["version"]),
            sha=_as_str(data["sha"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["status"] = self.status
        result["version"] = self.version
        result["sha"] = self.sha
        return result


@dataclass
class ErrorPayload:
    """Ładunek koperty o statusie error (bez danych treści)."""

    code: str  # Kod błędu z sekcji errors.
    message: str  # Opis po polsku, bez danych treści wiadomości.

    @classmethod
    def from_dict(cls, data: Any) -> ErrorPayload:
        _require_fields(data, ("code", "message"), "ErrorPayload")
        return cls(
            code=_as_str(data["code"]),
            message=_as_str(data["message"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["code"] = self.code
        result["message"] = self.message
        return result


@dataclass
class ChatCancelled:
    """Wynik przerwania trwającej odpowiedzi modelu."""

    conversationId: str  # Identyfikator rozmowy.
    cancelled: bool  # Prawda: odpowiedź trwała i została przerwana (koniec strumienia: chat.end z powodem interrupted).

    @classmethod
    def from_dict(cls, data: Any) -> ChatCancelled:
        _require_fields(data, ("conversationId", "cancelled"), "ChatCancelled")
        return cls(
            conversationId=_as_str(data["conversationId"]),
            cancelled=_as_bool(data["cancelled"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["conversationId"] = self.conversationId
        result["cancelled"] = self.cancelled
        return result


@dataclass
class UsageSummary:
    """Zużycie i koszt modelu w okresie (z wyniku procesu modelu, bez treści)."""

    days: int  # Długość okresu w dniach.
    calls: int  # Liczba odpowiedzi modelu.
    inputTokens: int  # Tokeny wejścia.
    outputTokens: int  # Tokeny wyjścia.
    cacheReadTokens: int  # Tokeny odczytane z pamięci podręcznej.
    cacheWriteTokens: int  # Tokeny zapisane do pamięci podręcznej.
    costUsd: float  # Łączny koszt w USD.

    @classmethod
    def from_dict(cls, data: Any) -> UsageSummary:
        _require_fields(data, ("days", "calls", "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens", "costUsd"), "UsageSummary")
        return cls(
            days=_as_int(data["days"]),
            calls=_as_int(data["calls"]),
            inputTokens=_as_int(data["inputTokens"]),
            outputTokens=_as_int(data["outputTokens"]),
            cacheReadTokens=_as_int(data["cacheReadTokens"]),
            cacheWriteTokens=_as_int(data["cacheWriteTokens"]),
            costUsd=_as_float(data["costUsd"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["days"] = self.days
        result["calls"] = self.calls
        result["inputTokens"] = self.inputTokens
        result["outputTokens"] = self.outputTokens
        result["cacheReadTokens"] = self.cacheReadTokens
        result["cacheWriteTokens"] = self.cacheWriteTokens
        result["costUsd"] = self.costUsd
        return result


@dataclass
class AgentList:
    """Agenci w tle wskazanej sesji."""

    items: list[AgentInfo]  # Agenci sesji.

    @classmethod
    def from_dict(cls, data: Any) -> AgentList:
        _require_fields(data, ("items",), "AgentList")
        return cls(
            items=[AgentInfo.from_dict(x) for x in _as_list(data["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["items"] = [x.to_dict() for x in self.items]
        return result


@dataclass
class VoiceTranscript:
    """Wynik rozpoznawania mowy (pl-PL)."""

    text: str  # Rozpoznany tekst.
    language: str  # Język rozpoznawania.
    segments: int  # Liczba segmentów wyniku.
    confidence: float | None = None  # Pewność pierwszego segmentu 0–1.

    @classmethod
    def from_dict(cls, data: Any) -> VoiceTranscript:
        _require_fields(data, ("text", "language", "segments"), "VoiceTranscript")
        return cls(
            text=_as_str(data["text"]),
            language=_as_str(data["language"]),
            segments=_as_int(data["segments"]),
            confidence=(_as_float(data["confidence"]) if data.get("confidence") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["text"] = self.text
        result["language"] = self.language
        result["segments"] = self.segments
        if self.confidence is not None:
            result["confidence"] = self.confidence
        return result


@dataclass
class VoiceSpeak:
    """Żądanie syntezy mowy."""

    text: str  # Tekst do odczytania (do 4800 bajtów).
    speakingRate: float | None = None  # Tempo mowy 0,25–2,0 (domyślnie 1,0).
    voice: str | None = None  # Nazwa głosu (domyślnie z konfiguracji rdzenia).

    @classmethod
    def from_dict(cls, data: Any) -> VoiceSpeak:
        _require_fields(data, ("text",), "VoiceSpeak")
        return cls(
            text=_as_str(data["text"]),
            speakingRate=(_as_float(data["speakingRate"]) if data.get("speakingRate") is not None else None),
            voice=(_as_str(data["voice"]) if data.get("voice") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["text"] = self.text
        if self.speakingRate is not None:
            result["speakingRate"] = self.speakingRate
        if self.voice is not None:
            result["voice"] = self.voice
        return result


@dataclass
class VoiceAudio:
    """Dźwięk z syntezy mowy."""

    audio: str  # Dźwięk Ogg/Opus zakodowany w base64.
    mimeType: str  # audio/ogg (kodek Opus).
    bytes: int  # Rozmiar dźwięku w bajtach przed kodowaniem.

    @classmethod
    def from_dict(cls, data: Any) -> VoiceAudio:
        _require_fields(data, ("audio", "mimeType", "bytes"), "VoiceAudio")
        return cls(
            audio=_as_str(data["audio"]),
            mimeType=_as_str(data["mimeType"]),
            bytes=_as_int(data["bytes"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["audio"] = self.audio
        result["mimeType"] = self.mimeType
        result["bytes"] = self.bytes
        return result


@dataclass
class CredentialConfirmation:
    """Potwierdzenie działania krytycznego z urządzenia: podpis kluczem urządzenia składany po biometrii albo haśle urządzenia. Podpisywany tekst: DANACO-TOO-CONFIRM-V1, deviceId, działanie, SHA-256 kanonicznego ciała bez pola confirmation, signedAt (znaki nowego wiersza między polami)."""

    method: ConfirmationMethod  # Sposób potwierdzenia na urządzeniu.
    signedAt: int  # Czas Unix (sekundy) podpisania; okno ±120 s.
    signature: str  # Podpis Ed25519 (Base64, 64 bajty) kluczem urządzenia.

    @classmethod
    def from_dict(cls, data: Any) -> CredentialConfirmation:
        _require_fields(data, ("method", "signedAt", "signature"), "CredentialConfirmation")
        return cls(
            method=ConfirmationMethod(data["method"]),
            signedAt=_as_int(data["signedAt"]),
            signature=_as_str(data["signature"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["method"] = self.method.value
        result["signedAt"] = self.signedAt
        result["signature"] = self.signature
        return result


@dataclass
class MemoryDeleteRequest:
    """Ciało żądania DELETE /api/memory/{id}. Przy usunięciu miękkim ciało jest puste. Usunięcie twarde (parametr hard=1) jest nieodwracalne i wymaga pola confirmation podpisanego nad kanonicznym ciałem {"id": <id wpisu>, "hard": true} (działanie podpisu: memory.delete_hard)."""

    confirmation: CredentialConfirmation | None = None  # Wymagane przy hard=1; podpis nad {id, hard:true}.

    @classmethod
    def from_dict(cls, data: Any) -> MemoryDeleteRequest:
        _require_fields(data, (), "MemoryDeleteRequest")
        return cls(
            confirmation=(CredentialConfirmation.from_dict(data["confirmation"]) if data.get("confirmation") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        if self.confirmation is not None:
            result["confirmation"] = self.confirmation.to_dict()
        return result


@dataclass
class CredentialCreate:
    """Żądanie dodania dostępu do magazynu poświadczeń. secret zależy od rodzaju: mail_app_password {password, user?}; computer_tunnel {host, user, port?, privateKey albo password}; server_sudo {server, password, sshTarget?}; session_password {password}."""

    kind: CredentialKind  # Rodzaj dostępu.
    name: str  # Nazwa dostępu (skrzynka, komputer, serwer, sesja); unikalna wśród aktywnych danego rodzaju.
    secret: Any  # Wartości sekretne wg rodzaju; nigdy nie wracają w odpowiedziach.
    confirmation: CredentialConfirmation  # Potwierdzenie krytyczne z urządzenia.

    @classmethod
    def from_dict(cls, data: Any) -> CredentialCreate:
        _require_fields(data, ("kind", "name", "secret", "confirmation"), "CredentialCreate")
        return cls(
            kind=CredentialKind(data["kind"]),
            name=_as_str(data["name"]),
            secret=data["secret"],
            confirmation=CredentialConfirmation.from_dict(data["confirmation"]),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["kind"] = self.kind.value
        result["name"] = self.name
        result["secret"] = self.secret
        result["confirmation"] = self.confirmation.to_dict()
        return result


@dataclass
class CredentialInfo:
    """Opis dostępu w magazynie poświadczeń — bez wartości sekretów."""

    id: str  # Identyfikator dostępu (UUID).
    kind: CredentialKind  # Rodzaj dostępu.
    name: str  # Nazwa dostępu.
    scope: Any  # Jawny zakres: np. {mailbox}, {host, user, port, auth}, {server}, {}.
    state: CredentialState  # Stan dostępu.
    createdAt: str  # Czas dodania.
    revokedAt: str | None = None  # Czas odwołania.
    lastUsedAt: str | None = None  # Czas ostatniego użycia przez asystenta.

    @classmethod
    def from_dict(cls, data: Any) -> CredentialInfo:
        _require_fields(data, ("id", "kind", "name", "scope", "state", "createdAt"), "CredentialInfo")
        return cls(
            id=_as_str(data["id"]),
            kind=CredentialKind(data["kind"]),
            name=_as_str(data["name"]),
            scope=data["scope"],
            state=CredentialState(data["state"]),
            createdAt=_as_str(data["createdAt"]),
            revokedAt=(_as_str(data["revokedAt"]) if data.get("revokedAt") is not None else None),
            lastUsedAt=(_as_str(data["lastUsedAt"]) if data.get("lastUsedAt") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["id"] = self.id
        result["kind"] = self.kind.value
        result["name"] = self.name
        result["scope"] = self.scope
        result["state"] = self.state.value
        result["createdAt"] = self.createdAt
        if self.revokedAt is not None:
            result["revokedAt"] = self.revokedAt
        if self.lastUsedAt is not None:
            result["lastUsedAt"] = self.lastUsedAt
        return result


@dataclass
class CredentialList:
    """Lista dostępów (aktywne i odwołane, od najnowszych)."""

    items: list[CredentialInfo]  # Dostępy.

    @classmethod
    def from_dict(cls, data: Any) -> CredentialList:
        _require_fields(data, ("items",), "CredentialList")
        return cls(
            items=[CredentialInfo.from_dict(x) for x in _as_list(data["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["items"] = [x.to_dict() for x in self.items]
        return result


@dataclass
class CredentialCheckResult:
    """Wynik sprawdzenia dostępu."""

    id: str  # Identyfikator dostępu.
    ok: bool  # Prawda: dostęp działa.
    mode: str  # Sposób potwierdzenia działania (jmap, ssh, sudo_nopasswd, sudo_password, stored) albo failed.
    checkedAt: str  # Czas sprawdzenia.
    reason: str | None = None  # Kod przyczyny porażki (auth_failed, unreachable, ssh_failed, sudo_failed, timeout) — bez szczegółów poświadczeń.

    @classmethod
    def from_dict(cls, data: Any) -> CredentialCheckResult:
        _require_fields(data, ("id", "ok", "mode", "checkedAt"), "CredentialCheckResult")
        return cls(
            id=_as_str(data["id"]),
            ok=_as_bool(data["ok"]),
            mode=_as_str(data["mode"]),
            checkedAt=_as_str(data["checkedAt"]),
            reason=(_as_str(data["reason"]) if data.get("reason") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["id"] = self.id
        result["ok"] = self.ok
        result["mode"] = self.mode
        result["checkedAt"] = self.checkedAt
        if self.reason is not None:
            result["reason"] = self.reason
        return result


@dataclass
class DeviceAction:
    """Polecenie wykonania narzędzia na urządzeniu (rdzeń → urządzenie). Rdzeń wysyła je tylko w efekcie polecenia Danaco Official (tura Danaco Official); nigdy na skutek przychodzącej treści osób trzecich (ADR-15 pkt 5)."""

    actionId: str  # Identyfikator działania; urządzenie odsyła go w device.action.result.
    tool: str  # Nazwa narzędzia z rejestru (sekcja tools).
    args: Any  # Argumenty zgodne ze schematem narzędzia (argsSchema).
    deviceId: str | None = None  # Urządzenie docelowe; domyślnie urządzenie rozpoczynające turę.

    @classmethod
    def from_dict(cls, data: Any) -> DeviceAction:
        _require_fields(data, ("actionId", "tool", "args"), "DeviceAction")
        return cls(
            actionId=_as_str(data["actionId"]),
            tool=_as_str(data["tool"]),
            args=data["args"],
            deviceId=(_as_str(data["deviceId"]) if data.get("deviceId") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["actionId"] = self.actionId
        result["tool"] = self.tool
        result["args"] = self.args
        if self.deviceId is not None:
            result["deviceId"] = self.deviceId
        return result


@dataclass
class DeviceActionResult:
    """Wynik wykonania narzędzia na urządzeniu (urządzenie → rdzeń)."""

    actionId: str  # Identyfikator działania z device.action.
    ok: bool  # Prawda: narzędzie wykonane pomyślnie.
    result: Any | None = None  # Wynik narzędzia (kształt opisuje pole result rejestru).
    error: str | None = None  # Opis błędu, gdy ok = false (bez danych wrażliwych).

    @classmethod
    def from_dict(cls, data: Any) -> DeviceActionResult:
        _require_fields(data, ("actionId", "ok"), "DeviceActionResult")
        return cls(
            actionId=_as_str(data["actionId"]),
            ok=_as_bool(data["ok"]),
            result=(data["result"] if data.get("result") is not None else None),
            error=(_as_str(data["error"]) if data.get("error") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        result: dict[str, Any] = {}
        result["actionId"] = self.actionId
        result["ok"] = self.ok
        if self.result is not None:
            result["result"] = self.result
        if self.error is not None:
            result["error"] = self.error
        return result


EVENT_PAYLOADS: dict[str, type] = {
    "device.register": DeviceRegistration,
    "device.registered": DeviceRegistered,
    "device.pair_start": Empty,
    "device.list": Empty,
    "device.key_rotate": KeyRotation,
    "device.revoke": Empty,
    "device.result": DeviceActionResult,
    "conversation.create": ConversationCreate,
    "conversation.list": Empty,
    "conversation.history": Empty,
    "conversation.send": SendMessage,
    "chat.message": ChatUserMessage,
    "chat.chunk": ChatChunk,
    "chat.end": ChatEnd,
    "memory.write": MemoryWrite,
    "memory.update": MemoryUpdate,
    "memory.search": Empty,
    "memory.delete": MemoryDeleteRequest,
    "queue.list": Empty,
    "queue.enqueue": JobCreate,
    "queue.approve": Empty,
    "queue.reject": Empty,
    "queue.changed": QueueChanged,
    "decisions.list": Empty,
    "decisions.show": Empty,
    "decisions.refresh": Empty,
    "decisions.pending": DecisionInfo,
    "orders.list": Empty,
    "agents.start": AgentStart,
    "agents.status": Empty,
    "agents.message": AgentMessage,
    "agents.stop": Empty,
    "agents.state": OrderList,
    "notify.created": Notification,
    "autonomy.list": Empty,
    "autonomy.update": AutonomyUpdate,
    "mail.list": Empty,
    "mail.sync": Empty,
    "mail.draft": MailDraftRequest,
    "mail.draft_list": Empty,
    "mail.summary": Empty,
    "calendar.list": Empty,
    "calendar.sync": Empty,
    "calendar.propose": CalendarProposalRequest,
    "context.get": Empty,
    "phone.event": PhoneEventsRequest,
    "audit.list": Empty,
    "audit.undo": Empty,
    "system.snapshot": SystemSnapshot,
    "system.heartbeat": Heartbeat,
    "system.health": Empty,
    "stream.open": Empty,
    "auth.challenge": AuthChallenge,
    "auth.response": AuthResponse,
    "stream.ready": StreamReady,
    "error": ErrorPayload,
    "chat.cancel": Empty,
    "usage.summary": Empty,
    "memory.review_list": Empty,
    "memory.review_confirm": Empty,
    "agents.list": Empty,
    "voice.stt": Empty,
    "voice.tts": VoiceSpeak,
    "access.list": Empty,
    "access.add": CredentialCreate,
    "access.revoke": Empty,
    "access.check": Empty,
    "access.changed": CredentialInfo,
    "device.action": DeviceAction,
    "device.action.result": DeviceActionResult,
}

EVENT_DIRECTIONS: dict[str, str] = {
    "device.register": "client_to_core",
    "device.registered": "core_to_client",
    "device.pair_start": "client_to_core",
    "device.list": "client_to_core",
    "device.key_rotate": "client_to_core",
    "device.revoke": "client_to_core",
    "device.result": "client_to_core",
    "conversation.create": "client_to_core",
    "conversation.list": "client_to_core",
    "conversation.history": "client_to_core",
    "conversation.send": "client_to_core",
    "chat.message": "client_to_core",
    "chat.chunk": "core_to_client",
    "chat.end": "core_to_client",
    "memory.write": "client_to_core",
    "memory.update": "client_to_core",
    "memory.search": "client_to_core",
    "memory.delete": "client_to_core",
    "queue.list": "client_to_core",
    "queue.enqueue": "client_to_core",
    "queue.approve": "client_to_core",
    "queue.reject": "client_to_core",
    "queue.changed": "core_to_client",
    "decisions.list": "client_to_core",
    "decisions.show": "client_to_core",
    "decisions.refresh": "client_to_core",
    "decisions.pending": "core_to_client",
    "orders.list": "client_to_core",
    "agents.start": "client_to_core",
    "agents.status": "client_to_core",
    "agents.message": "client_to_core",
    "agents.stop": "client_to_core",
    "agents.state": "core_to_client",
    "notify.created": "core_to_client",
    "autonomy.list": "client_to_core",
    "autonomy.update": "client_to_core",
    "mail.list": "client_to_core",
    "mail.sync": "client_to_core",
    "mail.draft": "client_to_core",
    "mail.draft_list": "client_to_core",
    "mail.summary": "client_to_core",
    "calendar.list": "client_to_core",
    "calendar.sync": "client_to_core",
    "calendar.propose": "client_to_core",
    "context.get": "client_to_core",
    "phone.event": "client_to_core",
    "audit.list": "client_to_core",
    "audit.undo": "client_to_core",
    "system.snapshot": "core_to_client",
    "system.heartbeat": "core_to_client",
    "system.health": "client_to_core",
    "stream.open": "client_to_core",
    "auth.challenge": "core_to_client",
    "auth.response": "client_to_core",
    "stream.ready": "core_to_client",
    "error": "core_to_client",
    "chat.cancel": "client_to_core",
    "usage.summary": "client_to_core",
    "memory.review_list": "client_to_core",
    "memory.review_confirm": "client_to_core",
    "agents.list": "client_to_core",
    "voice.stt": "client_to_core",
    "voice.tts": "client_to_core",
    "access.list": "client_to_core",
    "access.add": "client_to_core",
    "access.revoke": "client_to_core",
    "access.check": "client_to_core",
    "access.changed": "core_to_client",
    "device.action": "core_to_client",
    "device.action.result": "client_to_core",
}

ERRORS: dict[str, dict[str, Any]] = {
    "E_BAD_REQUEST": {"httpStatus": 400, "message": "Nieprawidłowe żądanie: brakuje wymaganych pól lub mają zły format."},
    "E_UNAUTHORIZED": {"httpStatus": 401, "message": "Brak ważnego podpisu urządzenia albo urządzenie nie jest zarejestrowane."},
    "E_FORBIDDEN": {"httpStatus": 403, "message": "Działanie niedozwolone na poziomie tego urządzenia lub wymaga potwierdzenia."},
    "E_NOT_FOUND": {"httpStatus": 404, "message": "Nie znaleziono żądanego zasobu."},
    "E_CONFLICT": {"httpStatus": 409, "message": "Działanie niemożliwe w obecnym stanie zasobu."},
    "E_PAIRING_CODE_INVALID": {"httpStatus": 403, "message": "Kod rejestracji jest nieprawidłowy lub został już użyty."},
    "E_PAIRING_CODE_EXPIRED": {"httpStatus": 403, "message": "Kod rejestracji wygasł (ważność 10 minut)."},
    "E_DEVICE_REVOKED": {"httpStatus": 403, "message": "Urządzenie zostało odwołane; zarejestruj je ponownie."},
    "E_REPLAY": {"httpStatus": 409, "message": "Powtórzony identyfikator lub nonce; żądanie odrzucone."},
    "E_RESUME_GAP": {"httpStatus": 409, "message": "Nie można wznowić strumienia od wskazanego miejsca; pobierz pełny stan od nowa."},
    "E_CONTRACT_VERSION": {"httpStatus": 426, "message": "Wersja kontraktu klienta jest nieobsługiwana; zaktualizuj aplikację."},
    "E_RATE_LIMITED": {"httpStatus": 429, "message": "Zbyt wiele żądań; spróbuj ponownie za chwilę."},
    "E_EXTERNAL_ORIGIN_BLOCKED": {"httpStatus": 422, "message": "Działanie zablokowane: polecenie pochodzi z treści zewnętrznej, która jest tylko danymi."},
    "E_MODEL_UNAVAILABLE": {"httpStatus": 503, "message": "Model jest chwilowo niedostępny."},
    "E_AGENT_UNAVAILABLE": {"httpStatus": 503, "message": "Agenci w tle są niedostępni lub odrzucili zlecenie."},
    "E_INTEGRATION_UNAVAILABLE": {"httpStatus": 503, "message": "Usługa zewnętrzna (poczta JMAP albo kalendarz CalDAV) jest niedostępna lub nieskonfigurowana."},
    "E_VOICE_UNAVAILABLE": {"httpStatus": 503, "message": "Usługa mowy jest niedostępna lub nie jest skonfigurowana."},
    "E_DATABASE_UNAVAILABLE": {"httpStatus": 503, "message": "Baza danych rdzenia jest niedostępna."},
    "E_CONFIRMATION_REQUIRED": {"httpStatus": 403, "message": "Działanie krytyczne wymaga potwierdzenia z urządzenia (biometria albo hasło urządzenia); brak lub zły podpis potwierdzenia."},
    "E_CREDENTIAL_REVOKED": {"httpStatus": 409, "message": "Dostęp został odwołany i nie może być użyty ani sprawdzony."},
    "E_CREDENTIAL_KEY_UNAVAILABLE": {"httpStatus": 503, "message": "Sejf dostępów jest niedostępny: brak lub nieprawidłowy klucz szyfrujący na serwerze."},
    "E_INTERNAL": {"httpStatus": 500, "message": "Wewnętrzny błąd rdzenia; szczegóły w dzienniku technicznym."},
}

TOOLS: list[dict[str, Any]] = [
    {"name":"mail.send","target":"server","action":"mail.send","description":"Wyślij lub odpisz na wiadomość pocztową. Wyłącznie w turze właściciela; model nie wysyła niczego samodzielnie (ADR-15 pkt 5).","argsSchema":{"type":"object","required":["account","to","subject","body"],"properties":{"account":{"type":"string"},"to":{"type":"array","items":{"type":"string"}},"subject":{"type":"string"},"body":{"type":"string"},"inReplyTo":{"type":"string"}}},"result":"{ ok: bool, messageId: string }"},
    {"name":"mail.list","target":"server","action":"mail.list","description":"Wylistuj wiadomości (opcjonalnie wg etykiety, tylko nieprzeczytane).","argsSchema":{"type":"object","properties":{"label":{"type":"string"},"unreadOnly":{"type":"boolean"},"limit":{"type":"integer"}}},"result":"{ messages: MailMessageInfo[] }"},
    {"name":"calendar.list","target":"server","action":"calendar.list","description":"Wylistuj nadchodzące wydarzenia kalendarza.","argsSchema":{"type":"object","properties":{"hours":{"type":"integer"}}},"result":"{ events: CalendarEventInfo[] }"},
    {"name":"calendar.create","target":"server","action":"calendar.create","description":"Dodaj wydarzenie do kalendarza.","argsSchema":{"type":"object","required":["subject","startsAt","endsAt"],"properties":{"subject":{"type":"string"},"startsAt":{"type":"string"},"endsAt":{"type":"string"},"location":{"type":"string"}}},"result":"{ ok: bool, id: string }"},
    {"name":"memory.search","target":"server","action":"memory.search","description":"Przeszukaj pamięć właściciela.","argsSchema":{"type":"object","required":["query"],"properties":{"query":{"type":"string"},"limit":{"type":"integer"}}},"result":"{ items: MemoryItem[] }"},
    {"name":"memory.write","target":"server","action":"memory.write","description":"Zapisz wpis do pamięci.","argsSchema":{"type":"object","required":["kind","text"],"properties":{"kind":{"type":"string","enum":["short_term","long_term"]},"text":{"type":"string"}}},"result":"{ ok: bool, id: string }"},
    {"name":"agents.start","target":"server","action":"agents.start","description":"Uruchom agenta w tle dla zadania zleconego przez właściciela.","argsSchema":{"type":"object","required":["agentType","task"],"properties":{"agentType":{"type":"string"},"task":{"type":"string"},"description":{"type":"string"}}},"result":"{ ok: bool, agentId: string }"},
    {"name":"agents.status","target":"server","action":"agents.status","description":"Sprawdź stan agentów w tle.","argsSchema":{"type":"object","properties":{}},"result":"{ agents: AgentInfo[] }"},
    {"name":"orders.list","target":"server","action":"orders.list","description":"Wylistuj zlecenia.","argsSchema":{"type":"object","properties":{}},"result":"{ orders: OrderInfo[] }"},
    {"name":"exec.run","target":"server","action":"exec.run","description":"Wykonaj polecenie na serwerze lub komputerze przez broker dostępów (także sudo). Bez potwierdzenia, ale wyłącznie w turze właściciela (ADR-15 pkt 1, 5).","argsSchema":{"type":"object","required":["target","command"],"properties":{"target":{"type":"string","description":"server:<nazwa> albo computer:<nazwa>"},"command":{"type":"array","items":{"type":"string"}},"sudo":{"type":"boolean"}}},"result":"{ exit: int, stdout: string, stderr: string }"},
    {"name":"sms.send","target":"android","description":"Wyślij SMS.","argsSchema":{"type":"object","required":["to","text"],"properties":{"to":{"type":"string"},"text":{"type":"string"}}},"result":"{ ok: bool }"},
    {"name":"phone.call","target":"android","description":"Zadzwoń, odbierz albo odrzuć połączenie.","argsSchema":{"type":"object","required":["action"],"properties":{"action":{"type":"string","enum":["dial","answer","reject"]},"number":{"type":"string"}}},"result":"{ ok: bool }"},
    {"name":"app.launch","target":"windows","description":"Uruchom program na komputerze.","argsSchema":{"type":"object","required":["program"],"properties":{"program":{"type":"string"},"args":{"type":"array","items":{"type":"string"}}}},"result":"{ ok: bool }"},
    {"name":"browser.navigate","target":"browser","description":"Otwórz adres w przeglądarce.","argsSchema":{"type":"object","required":["url"],"properties":{"url":{"type":"string"}}},"result":"{ ok: bool }"},
]

TOOLS_BY_NAME: dict[str, dict[str, Any]] = {t["name"]: t for t in TOOLS}

