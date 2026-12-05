"""WYTWÓR GENERATORA — nie edytuj ręcznie (zmiana tylko przez contracts/schemas/contract.json i generate.mjs).

Źródło: contracts/schemas/contract.json, contractVersion 0.5.0, hash dc4fcc9cf640a829.
Atrybuty mają nazwy pól JSON (camelCase), dzięki czemu to_dict/from_dict nie tłumaczą nazw.
"""

# ruff: noqa

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum, IntEnum
from typing import Any

CONTRACT_VERSION = "0.5.0"
CONTRACT_HASH = "dc4fcc9cf640a829"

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
    """Rodzaj dostępu w sejfie (schemat rozszerzalny)."""

    MAIL_APP_PASSWORD = "mail_app_password"  # Hasło aplikacji skrzynki Stalwart (JMAP).
    COMPUTER_TUNNEL = "computer_tunnel"  # Tunel SSH do komputera: adres, użytkownik, klucz albo hasło.
    SERVER_SUDO = "server_sudo"  # Hasło administratora serwera (polecenia z podwyższeniem uprawnień).
    SESSION_PASSWORD = "session_password"  # Hasło odblokowujące sesję Code CLI.

    def __str__(self) -> str:
        return self.value


class CredentialState(str, Enum):
    """Stan dostępu w sejfie."""

    ACTIVE = "active"  # Aktywny — asystent może go używać.
    REVOKED = "revoked"  # Odwołany — wartość usunięta z sejfu.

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
    def from_dict(cls, dane: Any) -> Envelope:
        _wymagane(dane, ("type", "id", "sessionId", "payload", "status", "timestamp"), "Envelope")
        return cls(
            type=_jako_str(dane["type"]),
            id=_jako_str(dane["id"]),
            sessionId=_jako_str(dane["sessionId"]),
            payload=dane["payload"],
            status=EnvelopeStatus(dane["status"]),
            timestamp=_jako_str(dane["timestamp"]),
            seq=(_jako_int(dane["seq"]) if dane.get("seq") is not None else None),
            correlationId=(_jako_str(dane["correlationId"]) if dane.get("correlationId") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["type"] = self.type
        wynik["id"] = self.id
        wynik["sessionId"] = self.sessionId
        wynik["payload"] = self.payload
        wynik["status"] = self.status.value
        wynik["timestamp"] = self.timestamp
        if self.seq is not None:
            wynik["seq"] = self.seq
        if self.correlationId is not None:
            wynik["correlationId"] = self.correlationId
        return wynik


@dataclass
class Empty:
    """Pusty ładunek (żądanie lub odpowiedź bez pól)."""


    @classmethod
    def from_dict(cls, dane: Any) -> Empty:
        _wymagane(dane, (), "Empty")
        return cls(
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        return wynik


@dataclass
class DeviceRegistration:
    """Żądanie rejestracji urządzenia kodem jednorazowym (ADR-12). Żądanie musi być podpisane rejestrowanym kluczem (dowód posiadania)."""

    pairingCode: str  # Kod jednorazowy, 10 znaków.
    deviceName: str  # Nazwa urządzenia nadana przez użytkownika.
    deviceType: DeviceType  # Rodzaj urządzenia.
    publicKey: str  # Klucz publiczny Ed25519 urządzenia (32 bajty, Base64).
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
    """Odpowiedź rdzenia na udaną rejestrację lub odświeżenie klucza."""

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
class PairingCodeCreated:
    """Kod rejestracji nowego urządzenia (wyświetlany raz; w bazie tylko skrót)."""

    code: str  # Kod jednorazowy, 10 znaków.
    expiresAt: str  # Wygaśnięcie kodu (10 minut).

    @classmethod
    def from_dict(cls, dane: Any) -> PairingCodeCreated:
        _wymagane(dane, ("code", "expiresAt"), "PairingCodeCreated")
        return cls(
            code=_jako_str(dane["code"]),
            expiresAt=_jako_str(dane["expiresAt"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["code"] = self.code
        wynik["expiresAt"] = self.expiresAt
        return wynik


@dataclass
class KeyRotation:
    """Odświeżenie klucza urządzenia: żądanie podpisane starym kluczem, dowód posiadania nowego w polu proof."""

    newPublicKey: str  # Nowy klucz publiczny Ed25519 (Base64).
    proof: str  # Podpis nowym kluczem nad tekstem DANACO-TOO-KEY-V1, deviceId i newPublicKey rozdzielonymi znakiem nowego wiersza (Base64).

    @classmethod
    def from_dict(cls, dane: Any) -> KeyRotation:
        _wymagane(dane, ("newPublicKey", "proof"), "KeyRotation")
        return cls(
            newPublicKey=_jako_str(dane["newPublicKey"]),
            proof=_jako_str(dane["proof"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["newPublicKey"] = self.newPublicKey
        wynik["proof"] = self.proof
        return wynik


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
    def from_dict(cls, dane: Any) -> DeviceInfo:
        _wymagane(dane, ("deviceId", "name", "deviceType", "level", "createdAt"), "DeviceInfo")
        return cls(
            deviceId=_jako_str(dane["deviceId"]),
            name=_jako_str(dane["name"]),
            deviceType=DeviceType(dane["deviceType"]),
            level=DeviceLevel(dane["level"]),
            createdAt=_jako_str(dane["createdAt"]),
            lastSeen=(_jako_str(dane["lastSeen"]) if dane.get("lastSeen") is not None else None),
            revokedAt=(_jako_str(dane["revokedAt"]) if dane.get("revokedAt") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["deviceId"] = self.deviceId
        wynik["name"] = self.name
        wynik["deviceType"] = self.deviceType.value
        wynik["level"] = self.level.value
        wynik["createdAt"] = self.createdAt
        if self.lastSeen is not None:
            wynik["lastSeen"] = self.lastSeen
        if self.revokedAt is not None:
            wynik["revokedAt"] = self.revokedAt
        return wynik


@dataclass
class DeviceList:
    """Lista urządzeń."""

    items: list[DeviceInfo]  # Urządzenia.

    @classmethod
    def from_dict(cls, dane: Any) -> DeviceList:
        _wymagane(dane, ("items",), "DeviceList")
        return cls(
            items=[DeviceInfo.from_dict(x) for x in _jako_lista(dane["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["items"] = [x.to_dict() for x in self.items]
        return wynik


@dataclass
class ConversationCreate:
    """Założenie rozmowy."""

    title: str | None = None  # Tytuł rozmowy.

    @classmethod
    def from_dict(cls, dane: Any) -> ConversationCreate:
        _wymagane(dane, (), "ConversationCreate")
        return cls(
            title=(_jako_str(dane["title"]) if dane.get("title") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        if self.title is not None:
            wynik["title"] = self.title
        return wynik


@dataclass
class ConversationInfo:
    """Rozmowa."""

    conversationId: str  # Identyfikator rozmowy.
    createdAt: str  # Czas założenia.
    updatedAt: str  # Czas ostatniej zmiany.
    title: str | None = None  # Tytuł rozmowy.

    @classmethod
    def from_dict(cls, dane: Any) -> ConversationInfo:
        _wymagane(dane, ("conversationId", "createdAt", "updatedAt"), "ConversationInfo")
        return cls(
            conversationId=_jako_str(dane["conversationId"]),
            createdAt=_jako_str(dane["createdAt"]),
            updatedAt=_jako_str(dane["updatedAt"]),
            title=(_jako_str(dane["title"]) if dane.get("title") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["conversationId"] = self.conversationId
        wynik["createdAt"] = self.createdAt
        wynik["updatedAt"] = self.updatedAt
        if self.title is not None:
            wynik["title"] = self.title
        return wynik


@dataclass
class ConversationList:
    """Lista rozmów (od najnowszej)."""

    items: list[ConversationInfo]  # Rozmowy.

    @classmethod
    def from_dict(cls, dane: Any) -> ConversationList:
        _wymagane(dane, ("items",), "ConversationList")
        return cls(
            items=[ConversationInfo.from_dict(x) for x in _jako_lista(dane["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["items"] = [x.to_dict() for x in self.items]
        return wynik


@dataclass
class ChatUserMessage:
    """Wiadomość użytkownika w rozmowie."""

    conversationId: str  # Identyfikator rozmowy.
    text: str  # Treść wiadomości (nie trafia do dziennika technicznego ani audytowego).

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
class SendMessage:
    """Ciało POST /api/conversations/{id}/messages (identyfikator rozmowy jest w ścieżce)."""

    text: str  # Treść wiadomości (nie trafia do dziennika technicznego ani audytowego).
    clientId: str | None = None  # Klucz idempotencji klienta; ponowienie z tym samym kluczem nie uruchamia drugiej odpowiedzi.

    @classmethod
    def from_dict(cls, dane: Any) -> SendMessage:
        _wymagane(dane, ("text",), "SendMessage")
        return cls(
            text=_jako_str(dane["text"]),
            clientId=(_jako_str(dane["clientId"]) if dane.get("clientId") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["text"] = self.text
        if self.clientId is not None:
            wynik["clientId"] = self.clientId
        return wynik


@dataclass
class MessageAccepted:
    """Potwierdzenie przyjęcia wiadomości; odpowiedź przychodzi strumieniem zdarzeń chat.chunk i chat.end."""

    conversationId: str  # Identyfikator rozmowy.
    messageId: str  # Identyfikator zapisanej wiadomości.
    duplicate: bool  # Prawda, gdy ta sama koperta (id) była już przyjęta; odpowiedź nie jest generowana drugi raz.

    @classmethod
    def from_dict(cls, dane: Any) -> MessageAccepted:
        _wymagane(dane, ("conversationId", "messageId", "duplicate"), "MessageAccepted")
        return cls(
            conversationId=_jako_str(dane["conversationId"]),
            messageId=_jako_str(dane["messageId"]),
            duplicate=_jako_bool(dane["duplicate"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["conversationId"] = self.conversationId
        wynik["messageId"] = self.messageId
        wynik["duplicate"] = self.duplicate
        return wynik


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
    def from_dict(cls, dane: Any) -> MessageInfo:
        _wymagane(dane, ("messageId", "seq", "role", "text", "status", "createdAt"), "MessageInfo")
        return cls(
            messageId=_jako_str(dane["messageId"]),
            seq=_jako_int(dane["seq"]),
            role=_jako_str(dane["role"]),
            text=_jako_str(dane["text"]),
            status=_jako_str(dane["status"]),
            createdAt=_jako_str(dane["createdAt"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["messageId"] = self.messageId
        wynik["seq"] = self.seq
        wynik["role"] = self.role
        wynik["text"] = self.text
        wynik["status"] = self.status
        wynik["createdAt"] = self.createdAt
        return wynik


@dataclass
class MessageList:
    """Historia rozmowy (rosnąco po seq)."""

    conversationId: str  # Identyfikator rozmowy.
    items: list[MessageInfo]  # Wiadomości.
    hasMore: bool  # Prawda, gdy są dalsze wiadomości po ostatniej zwróconej.

    @classmethod
    def from_dict(cls, dane: Any) -> MessageList:
        _wymagane(dane, ("conversationId", "items", "hasMore"), "MessageList")
        return cls(
            conversationId=_jako_str(dane["conversationId"]),
            items=[MessageInfo.from_dict(x) for x in _jako_lista(dane["items"])],
            hasMore=_jako_bool(dane["hasMore"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["conversationId"] = self.conversationId
        wynik["items"] = [x.to_dict() for x in self.items]
        wynik["hasMore"] = self.hasMore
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
class MemoryWrite:
    """Zapis wpisu pamięci (osadzenie liczy rdzeń lokalnie)."""

    kind: MemoryKind  # Rodzaj pamięci.
    text: str  # Treść wpisu.
    source: str | None = None  # Źródło wpisu (domyślnie user).
    confidence: float | None = None  # Pewność 0–1 (domyślnie 1).
    retentionClass: str | None = None  # Klasa retencji (domyślnie zależna od rodzaju).

    @classmethod
    def from_dict(cls, dane: Any) -> MemoryWrite:
        _wymagane(dane, ("kind", "text"), "MemoryWrite")
        return cls(
            kind=MemoryKind(dane["kind"]),
            text=_jako_str(dane["text"]),
            source=(_jako_str(dane["source"]) if dane.get("source") is not None else None),
            confidence=(_jako_float(dane["confidence"]) if dane.get("confidence") is not None else None),
            retentionClass=(_jako_str(dane["retentionClass"]) if dane.get("retentionClass") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["kind"] = self.kind.value
        wynik["text"] = self.text
        if self.source is not None:
            wynik["source"] = self.source
        if self.confidence is not None:
            wynik["confidence"] = self.confidence
        if self.retentionClass is not None:
            wynik["retentionClass"] = self.retentionClass
        return wynik


@dataclass
class MemoryUpdate:
    """Zmiana wpisu pamięci; pominięte pola zostają bez zmian."""

    text: str | None = None  # Nowa treść (osadzenie jest liczone ponownie).
    confidence: float | None = None  # Nowa pewność 0–1.
    kind: MemoryKind | None = None  # Nowy rodzaj.

    @classmethod
    def from_dict(cls, dane: Any) -> MemoryUpdate:
        _wymagane(dane, (), "MemoryUpdate")
        return cls(
            text=(_jako_str(dane["text"]) if dane.get("text") is not None else None),
            confidence=(_jako_float(dane["confidence"]) if dane.get("confidence") is not None else None),
            kind=(MemoryKind(dane["kind"]) if dane.get("kind") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        if self.text is not None:
            wynik["text"] = self.text
        if self.confidence is not None:
            wynik["confidence"] = self.confidence
        if self.kind is not None:
            wynik["kind"] = self.kind.value
        return wynik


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
    def from_dict(cls, dane: Any) -> MemoryItem:
        _wymagane(dane, ("id", "kind", "text", "source", "confidence", "createdAt"), "MemoryItem")
        return cls(
            id=_jako_str(dane["id"]),
            kind=MemoryKind(dane["kind"]),
            text=_jako_str(dane["text"]),
            source=_jako_str(dane["source"]),
            confidence=_jako_float(dane["confidence"]),
            createdAt=_jako_str(dane["createdAt"]),
            distance=(_jako_float(dane["distance"]) if dane.get("distance") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["id"] = self.id
        wynik["kind"] = self.kind.value
        wynik["text"] = self.text
        wynik["source"] = self.source
        wynik["confidence"] = self.confidence
        wynik["createdAt"] = self.createdAt
        if self.distance is not None:
            wynik["distance"] = self.distance
        return wynik


@dataclass
class MemoryList:
    """Wynik wyszukiwania lub listy pamięci."""

    items: list[MemoryItem]  # Wpisy od najtrafniejszego.
    mode: str  # semantic (indeks pgvector) albo text (zapas bez osadzeń).

    @classmethod
    def from_dict(cls, dane: Any) -> MemoryList:
        _wymagane(dane, ("items", "mode"), "MemoryList")
        return cls(
            items=[MemoryItem.from_dict(x) for x in _jako_lista(dane["items"])],
            mode=_jako_str(dane["mode"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["items"] = [x.to_dict() for x in self.items]
        wynik["mode"] = self.mode
        return wynik


@dataclass
class MemoryDeleted:
    """Wynik usunięcia wpisu pamięci."""

    id: str  # Identyfikator wpisu.
    hard: bool  # Prawda: usunięcie twarde (bez cofnięcia).
    undoAuditId: int | None = None  # Identyfikator wpisu audytu do cofnięcia w ciągu 7 dni (audit.undo).

    @classmethod
    def from_dict(cls, dane: Any) -> MemoryDeleted:
        _wymagane(dane, ("id", "hard"), "MemoryDeleted")
        return cls(
            id=_jako_str(dane["id"]),
            hard=_jako_bool(dane["hard"]),
            undoAuditId=(_jako_int(dane["undoAuditId"]) if dane.get("undoAuditId") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["id"] = self.id
        wynik["hard"] = self.hard
        if self.undoAuditId is not None:
            wynik["undoAuditId"] = self.undoAuditId
        return wynik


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
    def from_dict(cls, dane: Any) -> JobCreate:
        _wymagane(dane, ("kind",), "JobCreate")
        return cls(
            kind=_jako_str(dane["kind"]),
            title=(_jako_str(dane["title"]) if dane.get("title") is not None else None),
            requiresApproval=(_jako_bool(dane["requiresApproval"]) if dane.get("requiresApproval") is not None else None),
            delaySeconds=(_jako_int(dane["delaySeconds"]) if dane.get("delaySeconds") is not None else None),
            payload=(dane["payload"] if dane.get("payload") is not None else None),
            maxAttempts=(_jako_int(dane["maxAttempts"]) if dane.get("maxAttempts") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["kind"] = self.kind
        if self.title is not None:
            wynik["title"] = self.title
        if self.requiresApproval is not None:
            wynik["requiresApproval"] = self.requiresApproval
        if self.delaySeconds is not None:
            wynik["delaySeconds"] = self.delaySeconds
        if self.payload is not None:
            wynik["payload"] = self.payload
        if self.maxAttempts is not None:
            wynik["maxAttempts"] = self.maxAttempts
        return wynik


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
    def from_dict(cls, dane: Any) -> JobInfo:
        _wymagane(dane, ("id", "kind", "state", "runAt", "attempts", "maxAttempts", "createdAt"), "JobInfo")
        return cls(
            id=_jako_int(dane["id"]),
            kind=_jako_str(dane["kind"]),
            state=JobState(dane["state"]),
            runAt=_jako_str(dane["runAt"]),
            attempts=_jako_int(dane["attempts"]),
            maxAttempts=_jako_int(dane["maxAttempts"]),
            createdAt=_jako_str(dane["createdAt"]),
            title=(_jako_str(dane["title"]) if dane.get("title") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["id"] = self.id
        wynik["kind"] = self.kind
        wynik["state"] = self.state.value
        wynik["runAt"] = self.runAt
        wynik["attempts"] = self.attempts
        wynik["maxAttempts"] = self.maxAttempts
        wynik["createdAt"] = self.createdAt
        if self.title is not None:
            wynik["title"] = self.title
        return wynik


@dataclass
class JobList:
    """Lista zadań kolejki (od najnowszego)."""

    items: list[JobInfo]  # Zadania.

    @classmethod
    def from_dict(cls, dane: Any) -> JobList:
        _wymagane(dane, ("items",), "JobList")
        return cls(
            items=[JobInfo.from_dict(x) for x in _jako_lista(dane["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["items"] = [x.to_dict() for x in self.items]
        return wynik


@dataclass
class DecisionInfo:
    """Decyzja oczekująca lub rozstrzygnięta (lustro eksportu decyzji sesji administracyjnych)."""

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
    def from_dict(cls, dane: Any) -> DecisionInfo:
        _wymagane(dane, ("id", "kind", "title", "summary", "state", "irreversible", "firstSeenAt"), "DecisionInfo")
        return cls(
            id=_jako_str(dane["id"]),
            kind=_jako_str(dane["kind"]),
            title=_jako_str(dane["title"]),
            summary=_jako_str(dane["summary"]),
            state=_jako_str(dane["state"]),
            irreversible=_jako_bool(dane["irreversible"]),
            firstSeenAt=_jako_str(dane["firstSeenAt"]),
            pointNr=(_jako_int(dane["pointNr"]) if dane.get("pointNr") is not None else None),
            account=(_jako_str(dane["account"]) if dane.get("account") is not None else None),
            place=(_jako_str(dane["place"]) if dane.get("place") is not None else None),
            sessionTitle=(_jako_str(dane["sessionTitle"]) if dane.get("sessionTitle") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["id"] = self.id
        wynik["kind"] = self.kind
        wynik["title"] = self.title
        wynik["summary"] = self.summary
        wynik["state"] = self.state
        wynik["irreversible"] = self.irreversible
        wynik["firstSeenAt"] = self.firstSeenAt
        if self.pointNr is not None:
            wynik["pointNr"] = self.pointNr
        if self.account is not None:
            wynik["account"] = self.account
        if self.place is not None:
            wynik["place"] = self.place
        if self.sessionTitle is not None:
            wynik["sessionTitle"] = self.sessionTitle
        return wynik


@dataclass
class DecisionList:
    """Lista decyzji (oczekujące najpierw)."""

    items: list[DecisionInfo]  # Decyzje.

    @classmethod
    def from_dict(cls, dane: Any) -> DecisionList:
        _wymagane(dane, ("items",), "DecisionList")
        return cls(
            items=[DecisionInfo.from_dict(x) for x in _jako_lista(dane["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["items"] = [x.to_dict() for x in self.items]
        return wynik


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
    def from_dict(cls, dane: Any) -> DecisionShown:
        _wymagane(dane, ("id", "instruction"), "DecisionShown")
        return cls(
            id=_jako_str(dane["id"]),
            instruction=_jako_str(dane["instruction"]),
            account=(_jako_str(dane["account"]) if dane.get("account") is not None else None),
            sessionId=(_jako_str(dane["sessionId"]) if dane.get("sessionId") is not None else None),
            place=(_jako_str(dane["place"]) if dane.get("place") is not None else None),
            pointNr=(_jako_int(dane["pointNr"]) if dane.get("pointNr") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["id"] = self.id
        wynik["instruction"] = self.instruction
        if self.account is not None:
            wynik["account"] = self.account
        if self.sessionId is not None:
            wynik["sessionId"] = self.sessionId
        if self.place is not None:
            wynik["place"] = self.place
        if self.pointNr is not None:
            wynik["pointNr"] = self.pointNr
        return wynik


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
    def from_dict(cls, dane: Any) -> OrderInfo:
        _wymagane(dane, ("id", "state"), "OrderInfo")
        return cls(
            id=_jako_str(dane["id"]),
            state=_jako_str(dane["state"]),
            sessionId=(_jako_str(dane["sessionId"]) if dane.get("sessionId") is not None else None),
            account=(_jako_str(dane["account"]) if dane.get("account") is not None else None),
            role=(_jako_str(dane["role"]) if dane.get("role") is not None else None),
            title=(_jako_str(dane["title"]) if dane.get("title") is not None else None),
            costUsd=(_jako_float(dane["costUsd"]) if dane.get("costUsd") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["id"] = self.id
        wynik["state"] = self.state
        if self.sessionId is not None:
            wynik["sessionId"] = self.sessionId
        if self.account is not None:
            wynik["account"] = self.account
        if self.role is not None:
            wynik["role"] = self.role
        if self.title is not None:
            wynik["title"] = self.title
        if self.costUsd is not None:
            wynik["costUsd"] = self.costUsd
        return wynik


@dataclass
class OrderList:
    """Lista zleceń."""

    items: list[OrderInfo]  # Zlecenia.

    @classmethod
    def from_dict(cls, dane: Any) -> OrderList:
        _wymagane(dane, ("items",), "OrderList")
        return cls(
            items=[OrderInfo.from_dict(x) for x in _jako_lista(dane["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["items"] = [x.to_dict() for x in self.items]
        return wynik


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
    def from_dict(cls, dane: Any) -> AgentStart:
        _wymagane(dane, ("agentType", "task"), "AgentStart")
        return cls(
            agentType=_jako_str(dane["agentType"]),
            task=_jako_str(dane["task"]),
            sessionId=(_jako_str(dane["sessionId"]) if dane.get("sessionId") is not None else None),
            description=(_jako_str(dane["description"]) if dane.get("description") is not None else None),
            model=(_jako_str(dane["model"]) if dane.get("model") is not None else None),
            role=(_jako_str(dane["role"]) if dane.get("role") is not None else None),
            effort=(_jako_str(dane["effort"]) if dane.get("effort") is not None else None),
            maxTurns=(_jako_int(dane["maxTurns"]) if dane.get("maxTurns") is not None else None),
            budgetUsd=(_jako_float(dane["budgetUsd"]) if dane.get("budgetUsd") is not None else None),
            writeScope=([_jako_str(x) for x in _jako_lista(dane["writeScope"])] if dane.get("writeScope") is not None else None),
            worktree=(_jako_str(dane["worktree"]) if dane.get("worktree") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["agentType"] = self.agentType
        wynik["task"] = self.task
        if self.sessionId is not None:
            wynik["sessionId"] = self.sessionId
        if self.description is not None:
            wynik["description"] = self.description
        if self.model is not None:
            wynik["model"] = self.model
        if self.role is not None:
            wynik["role"] = self.role
        if self.effort is not None:
            wynik["effort"] = self.effort
        if self.maxTurns is not None:
            wynik["maxTurns"] = self.maxTurns
        if self.budgetUsd is not None:
            wynik["budgetUsd"] = self.budgetUsd
        if self.writeScope is not None:
            wynik["writeScope"] = [x for x in self.writeScope]
        if self.worktree is not None:
            wynik["worktree"] = self.worktree
        return wynik


@dataclass
class AgentMessage:
    """Wiadomość do agenta w tle."""

    text: str  # Treść wiadomości (nie trafia do dziennika audytowego).

    @classmethod
    def from_dict(cls, dane: Any) -> AgentMessage:
        _wymagane(dane, ("text",), "AgentMessage")
        return cls(
            text=_jako_str(dane["text"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["text"] = self.text
        return wynik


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
    def from_dict(cls, dane: Any) -> AgentInfo:
        _wymagane(dane, ("sessionId", "number", "state"), "AgentInfo")
        return cls(
            sessionId=_jako_str(dane["sessionId"]),
            number=_jako_int(dane["number"]),
            state=_jako_str(dane["state"]),
            agentType=(_jako_str(dane["agentType"]) if dane.get("agentType") is not None else None),
            costUsd=(_jako_float(dane["costUsd"]) if dane.get("costUsd") is not None else None),
            ignoredParams=([_jako_str(x) for x in _jako_lista(dane["ignoredParams"])] if dane.get("ignoredParams") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["sessionId"] = self.sessionId
        wynik["number"] = self.number
        wynik["state"] = self.state
        if self.agentType is not None:
            wynik["agentType"] = self.agentType
        if self.costUsd is not None:
            wynik["costUsd"] = self.costUsd
        if self.ignoredParams is not None:
            wynik["ignoredParams"] = [x for x in self.ignoredParams]
        return wynik


@dataclass
class AutonomySetting:
    """Ustawienie autonomii kategorii (kategoria * = poziom domyślny)."""

    category: str  # Kategoria.
    level: AutonomyLevel  # Ustawiony poziom.
    lockedMaxLevel: int  # Najwyższy dozwolony poziom; 0 = kategoria wyłączona w kodzie.
    description: str  # Opis kategorii.

    @classmethod
    def from_dict(cls, dane: Any) -> AutonomySetting:
        _wymagane(dane, ("category", "level", "lockedMaxLevel", "description"), "AutonomySetting")
        return cls(
            category=_jako_str(dane["category"]),
            level=AutonomyLevel(dane["level"]),
            lockedMaxLevel=_jako_int(dane["lockedMaxLevel"]),
            description=_jako_str(dane["description"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["category"] = self.category
        wynik["level"] = self.level.value
        wynik["lockedMaxLevel"] = self.lockedMaxLevel
        wynik["description"] = self.description
        return wynik


@dataclass
class AutonomyList:
    """Ustawienia autonomii."""

    defaultLevel: AutonomyLevel  # Poziom domyślny.
    items: list[AutonomySetting]  # Ustawienia kategorii.

    @classmethod
    def from_dict(cls, dane: Any) -> AutonomyList:
        _wymagane(dane, ("defaultLevel", "items"), "AutonomyList")
        return cls(
            defaultLevel=AutonomyLevel(dane["defaultLevel"]),
            items=[AutonomySetting.from_dict(x) for x in _jako_lista(dane["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["defaultLevel"] = self.defaultLevel.value
        wynik["items"] = [x.to_dict() for x in self.items]
        return wynik


@dataclass
class AutonomyUpdate:
    """Zmiana poziomu autonomii kategorii."""

    level: AutonomyLevel  # Nowy poziom; 3 wymaga potwierdzenia biometrycznego (działanie krytyczne).

    @classmethod
    def from_dict(cls, dane: Any) -> AutonomyUpdate:
        _wymagane(dane, ("level",), "AutonomyUpdate")
        return cls(
            level=AutonomyLevel(dane["level"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["level"] = self.level.value
        return wynik


@dataclass
class AuditEntry:
    """Wpis dziennika audytowego (bez treści)."""

    id: int  # Numer wpisu.
    ts: str  # Czas.
    actor: str  # device:id, admin:nazwa, rule:id lub system.
    plane: str  # command, content lub system.
    action: str  # obszar.czynnosc.
    level: str  # read, change lub critical.
    result: str  # Skutek działania.
    undoable: bool  # Prawda, gdy wpis ma token cofnięcia i nie został cofnięty.
    conversationId: str | None = None  # Rozmowa, której dotyczy wpis.

    @classmethod
    def from_dict(cls, dane: Any) -> AuditEntry:
        _wymagane(dane, ("id", "ts", "actor", "plane", "action", "level", "result", "undoable"), "AuditEntry")
        return cls(
            id=_jako_int(dane["id"]),
            ts=_jako_str(dane["ts"]),
            actor=_jako_str(dane["actor"]),
            plane=_jako_str(dane["plane"]),
            action=_jako_str(dane["action"]),
            level=_jako_str(dane["level"]),
            result=_jako_str(dane["result"]),
            undoable=_jako_bool(dane["undoable"]),
            conversationId=(_jako_str(dane["conversationId"]) if dane.get("conversationId") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["id"] = self.id
        wynik["ts"] = self.ts
        wynik["actor"] = self.actor
        wynik["plane"] = self.plane
        wynik["action"] = self.action
        wynik["level"] = self.level
        wynik["result"] = self.result
        wynik["undoable"] = self.undoable
        if self.conversationId is not None:
            wynik["conversationId"] = self.conversationId
        return wynik


@dataclass
class AuditList:
    """Wpisy dziennika audytowego (od najnowszego)."""

    items: list[AuditEntry]  # Wpisy.

    @classmethod
    def from_dict(cls, dane: Any) -> AuditList:
        _wymagane(dane, ("items",), "AuditList")
        return cls(
            items=[AuditEntry.from_dict(x) for x in _jako_lista(dane["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["items"] = [x.to_dict() for x in self.items]
        return wynik


@dataclass
class AuthChallenge:
    """Wyzwanie uwierzytelniające gniazdo WebSocket (ADR-12); odpowiedź to podpis nonce kluczem urządzenia."""

    nonce: str  # Jednorazowa wartość do podpisania.
    expiresInSeconds: int  # Czas na odpowiedź.

    @classmethod
    def from_dict(cls, dane: Any) -> AuthChallenge:
        _wymagane(dane, ("nonce", "expiresInSeconds"), "AuthChallenge")
        return cls(
            nonce=_jako_str(dane["nonce"]),
            expiresInSeconds=_jako_int(dane["expiresInSeconds"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["nonce"] = self.nonce
        wynik["expiresInSeconds"] = self.expiresInSeconds
        return wynik


@dataclass
class AuthResponse:
    """Odpowiedź na wyzwanie: podpis Ed25519 nad tekstem DANACO-TOO-WS-V1, nonce i deviceId rozdzielonymi znakiem nowego wiersza."""

    deviceId: str  # Identyfikator urządzenia.
    signature: str  # Podpis (Base64).
    lastEventId: int | None = None  # Ostatni odebrany seq — rdzeń wznawia od następnego zdarzenia.

    @classmethod
    def from_dict(cls, dane: Any) -> AuthResponse:
        _wymagane(dane, ("deviceId", "signature"), "AuthResponse")
        return cls(
            deviceId=_jako_str(dane["deviceId"]),
            signature=_jako_str(dane["signature"]),
            lastEventId=(_jako_int(dane["lastEventId"]) if dane.get("lastEventId") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["deviceId"] = self.deviceId
        wynik["signature"] = self.signature
        if self.lastEventId is not None:
            wynik["lastEventId"] = self.lastEventId
        return wynik


@dataclass
class StreamReady:
    """Gniazdo uwierzytelnione; strumień zdarzeń rozpoczęty."""

    deviceId: str  # Identyfikator urządzenia.
    contractVersion: str  # Wersja kontraktu rdzenia.
    lastSeq: int  # Aktualny numer zdarzenia rdzenia.
    resumed: bool  # Prawda, gdy rdzeń odtwarza zaległe zdarzenia od lastEventId.

    @classmethod
    def from_dict(cls, dane: Any) -> StreamReady:
        _wymagane(dane, ("deviceId", "contractVersion", "lastSeq", "resumed"), "StreamReady")
        return cls(
            deviceId=_jako_str(dane["deviceId"]),
            contractVersion=_jako_str(dane["contractVersion"]),
            lastSeq=_jako_int(dane["lastSeq"]),
            resumed=_jako_bool(dane["resumed"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["deviceId"] = self.deviceId
        wynik["contractVersion"] = self.contractVersion
        wynik["lastSeq"] = self.lastSeq
        wynik["resumed"] = self.resumed
        return wynik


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
    def from_dict(cls, dane: Any) -> SystemSnapshot:
        _wymagane(dane, ("lastSeq", "pendingDecisions", "pendingJobs", "activeAgents", "conversations"), "SystemSnapshot")
        return cls(
            lastSeq=_jako_int(dane["lastSeq"]),
            pendingDecisions=_jako_int(dane["pendingDecisions"]),
            pendingJobs=_jako_int(dane["pendingJobs"]),
            activeAgents=_jako_int(dane["activeAgents"]),
            conversations=_jako_int(dane["conversations"]),
            modelAccounts=(dane["modelAccounts"] if dane.get("modelAccounts") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["lastSeq"] = self.lastSeq
        wynik["pendingDecisions"] = self.pendingDecisions
        wynik["pendingJobs"] = self.pendingJobs
        wynik["activeAgents"] = self.activeAgents
        wynik["conversations"] = self.conversations
        if self.modelAccounts is not None:
            wynik["modelAccounts"] = self.modelAccounts
        return wynik


@dataclass
class Notification:
    """Powiadomienie dla klientów (bez treści wiadomości osób trzecich)."""

    kind: str  # decision, job, agent lub memory.
    title: str  # Tytuł powiadomienia.
    refId: str | None = None  # Identyfikator powiązanego zasobu.

    @classmethod
    def from_dict(cls, dane: Any) -> Notification:
        _wymagane(dane, ("kind", "title"), "Notification")
        return cls(
            kind=_jako_str(dane["kind"]),
            title=_jako_str(dane["title"]),
            refId=(_jako_str(dane["refId"]) if dane.get("refId") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["kind"] = self.kind
        wynik["title"] = self.title
        if self.refId is not None:
            wynik["refId"] = self.refId
        return wynik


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
    def from_dict(cls, dane: Any) -> MailMessageInfo:
        _wymagane(dane, ("id", "account", "sender", "subject", "receivedAt", "unread", "label", "category", "confidence", "reasons"), "MailMessageInfo")
        return cls(
            id=_jako_int(dane["id"]),
            account=_jako_str(dane["account"]),
            sender=_jako_str(dane["sender"]),
            subject=_jako_str(dane["subject"]),
            receivedAt=_jako_str(dane["receivedAt"]),
            unread=_jako_bool(dane["unread"]),
            label=_jako_str(dane["label"]),
            category=_jako_str(dane["category"]),
            confidence=_jako_float(dane["confidence"]),
            reasons=[_jako_str(x) for x in _jako_lista(dane["reasons"])],
            threadId=(_jako_str(dane["threadId"]) if dane.get("threadId") is not None else None),
            senderName=(_jako_str(dane["senderName"]) if dane.get("senderName") is not None else None),
            snippet=(_jako_str(dane["snippet"]) if dane.get("snippet") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["id"] = self.id
        wynik["account"] = self.account
        wynik["sender"] = self.sender
        wynik["subject"] = self.subject
        wynik["receivedAt"] = self.receivedAt
        wynik["unread"] = self.unread
        wynik["label"] = self.label
        wynik["category"] = self.category
        wynik["confidence"] = self.confidence
        wynik["reasons"] = [x for x in self.reasons]
        if self.threadId is not None:
            wynik["threadId"] = self.threadId
        if self.senderName is not None:
            wynik["senderName"] = self.senderName
        if self.snippet is not None:
            wynik["snippet"] = self.snippet
        return wynik


@dataclass
class MailList:
    """Lista wiadomości (od najnowszej)."""

    items: list[MailMessageInfo]  # Wiadomości.

    @classmethod
    def from_dict(cls, dane: Any) -> MailList:
        _wymagane(dane, ("items",), "MailList")
        return cls(
            items=[MailMessageInfo.from_dict(x) for x in _jako_lista(dane["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["items"] = [x.to_dict() for x in self.items]
        return wynik


@dataclass
class MailDraftRequest:
    """Ciało POST /api/mail/{id}/draft."""

    instruction: str | None = None  # Wskazówka dla szkicu (do 300 znaków).

    @classmethod
    def from_dict(cls, dane: Any) -> MailDraftRequest:
        _wymagane(dane, (), "MailDraftRequest")
        return cls(
            instruction=(_jako_str(dane["instruction"]) if dane.get("instruction") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        if self.instruction is not None:
            wynik["instruction"] = self.instruction
        return wynik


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
    def from_dict(cls, dane: Any) -> MailDraftInfo:
        _wymagane(dane, ("messageId", "category", "level", "state"), "MailDraftInfo")
        return cls(
            messageId=_jako_int(dane["messageId"]),
            category=_jako_str(dane["category"]),
            level=_jako_int(dane["level"]),
            state=_jako_str(dane["state"]),
            id=(_jako_int(dane["id"]) if dane.get("id") is not None else None),
            account=(_jako_str(dane["account"]) if dane.get("account") is not None else None),
            recipient=(_jako_str(dane["recipient"]) if dane.get("recipient") is not None else None),
            subject=(_jako_str(dane["subject"]) if dane.get("subject") is not None else None),
            body=(_jako_str(dane["body"]) if dane.get("body") is not None else None),
            labeled=(_jako_bool(dane["labeled"]) if dane.get("labeled") is not None else None),
            jobId=(_jako_int(dane["jobId"]) if dane.get("jobId") is not None else None),
            createdAt=(_jako_str(dane["createdAt"]) if dane.get("createdAt") is not None else None),
            reason=(_jako_str(dane["reason"]) if dane.get("reason") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["messageId"] = self.messageId
        wynik["category"] = self.category
        wynik["level"] = self.level
        wynik["state"] = self.state
        if self.id is not None:
            wynik["id"] = self.id
        if self.account is not None:
            wynik["account"] = self.account
        if self.recipient is not None:
            wynik["recipient"] = self.recipient
        if self.subject is not None:
            wynik["subject"] = self.subject
        if self.body is not None:
            wynik["body"] = self.body
        if self.labeled is not None:
            wynik["labeled"] = self.labeled
        if self.jobId is not None:
            wynik["jobId"] = self.jobId
        if self.createdAt is not None:
            wynik["createdAt"] = self.createdAt
        if self.reason is not None:
            wynik["reason"] = self.reason
        return wynik


@dataclass
class MailDraftList:
    """Lista szkiców (od najnowszego)."""

    items: list[MailDraftInfo]  # Szkice.

    @classmethod
    def from_dict(cls, dane: Any) -> MailDraftList:
        _wymagane(dane, ("items",), "MailDraftList")
        return cls(
            items=[MailDraftInfo.from_dict(x) for x in _jako_lista(dane["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["items"] = [x.to_dict() for x in self.items]
        return wynik


@dataclass
class CalendarEventInfo:
    """Wydarzenie kalendarza."""

    uid: str  # UID wydarzenia.
    start: str  # Początek.
    end: str  # Koniec.
    summary: str  # Tytuł.
    allDay: bool  # Wydarzenie całodniowe.

    @classmethod
    def from_dict(cls, dane: Any) -> CalendarEventInfo:
        _wymagane(dane, ("uid", "start", "end", "summary", "allDay"), "CalendarEventInfo")
        return cls(
            uid=_jako_str(dane["uid"]),
            start=_jako_str(dane["start"]),
            end=_jako_str(dane["end"]),
            summary=_jako_str(dane["summary"]),
            allDay=_jako_bool(dane["allDay"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["uid"] = self.uid
        wynik["start"] = self.start
        wynik["end"] = self.end
        wynik["summary"] = self.summary
        wynik["allDay"] = self.allDay
        return wynik


@dataclass
class CalendarEventList:
    """Wydarzenia kalendarza (parametry od, do, limit)."""

    items: list[CalendarEventInfo]  # Wydarzenia.

    @classmethod
    def from_dict(cls, dane: Any) -> CalendarEventList:
        _wymagane(dane, ("items",), "CalendarEventList")
        return cls(
            items=[CalendarEventInfo.from_dict(x) for x in _jako_lista(dane["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["items"] = [x.to_dict() for x in self.items]
        return wynik


@dataclass
class CalendarProposalRequest:
    """Ciało POST /api/calendar/proposal."""

    subject: str  # Temat spotkania.
    durationMinutes: int  # Czas trwania 5–480 minut.
    windowStart: str | None = None  # Początek okna (domyślnie teraz).
    windowEnd: str | None = None  # Koniec okna (domyślnie +7 dni).
    count: int | None = None  # Liczba propozycji (domyślnie 3).

    @classmethod
    def from_dict(cls, dane: Any) -> CalendarProposalRequest:
        _wymagane(dane, ("subject", "durationMinutes"), "CalendarProposalRequest")
        return cls(
            subject=_jako_str(dane["subject"]),
            durationMinutes=_jako_int(dane["durationMinutes"]),
            windowStart=(_jako_str(dane["windowStart"]) if dane.get("windowStart") is not None else None),
            windowEnd=(_jako_str(dane["windowEnd"]) if dane.get("windowEnd") is not None else None),
            count=(_jako_int(dane["count"]) if dane.get("count") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["subject"] = self.subject
        wynik["durationMinutes"] = self.durationMinutes
        if self.windowStart is not None:
            wynik["windowStart"] = self.windowStart
        if self.windowEnd is not None:
            wynik["windowEnd"] = self.windowEnd
        if self.count is not None:
            wynik["count"] = self.count
        return wynik


@dataclass
class CalendarSlot:
    """Wolne okno czasu."""

    start: str  # Początek.
    end: str  # Koniec.

    @classmethod
    def from_dict(cls, dane: Any) -> CalendarSlot:
        _wymagane(dane, ("start", "end"), "CalendarSlot")
        return cls(
            start=_jako_str(dane["start"]),
            end=_jako_str(dane["end"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["start"] = self.start
        wynik["end"] = self.end
        return wynik


@dataclass
class CalendarProposal:
    """Propozycja terminów z gotowym tekstem odpowiedzi."""

    subject: str  # Temat.
    slots: list[CalendarSlot]  # Wolne okna w godzinach pracy.
    text: str  # Tekst propozycji.

    @classmethod
    def from_dict(cls, dane: Any) -> CalendarProposal:
        _wymagane(dane, ("subject", "slots", "text"), "CalendarProposal")
        return cls(
            subject=_jako_str(dane["subject"]),
            slots=[CalendarSlot.from_dict(x) for x in _jako_lista(dane["slots"])],
            text=_jako_str(dane["text"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["subject"] = self.subject
        wynik["slots"] = [x.to_dict() for x in self.slots]
        wynik["text"] = self.text
        return wynik


@dataclass
class ContextSnapshot:
    """Kontekst „co dzieje się teraz”: kalendarz, nieprzeczytane, otwarte decyzje i zatwierdzenia."""

    generatedAt: str  # Czas wygenerowania.
    calendar: Any  # Trwające i najbliższe 24 godziny wydarzenia.
    unread: Any  # Liczby nieprzeczytanych (poczta, telefon) i pilne wiadomości.
    openDecisions: int  # Decyzje czekające na Danaco Official.
    pendingApprovals: int  # Zadania czekające na zatwierdzenie.

    @classmethod
    def from_dict(cls, dane: Any) -> ContextSnapshot:
        _wymagane(dane, ("generatedAt", "calendar", "unread", "openDecisions", "pendingApprovals"), "ContextSnapshot")
        return cls(
            generatedAt=_jako_str(dane["generatedAt"]),
            calendar=dane["calendar"],
            unread=dane["unread"],
            openDecisions=_jako_int(dane["openDecisions"]),
            pendingApprovals=_jako_int(dane["pendingApprovals"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["generatedAt"] = self.generatedAt
        wynik["calendar"] = self.calendar
        wynik["unread"] = self.unread
        wynik["openDecisions"] = self.openDecisions
        wynik["pendingApprovals"] = self.pendingApprovals
        return wynik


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
    def from_dict(cls, dane: Any) -> PhoneEventIn:
        _wymagane(dane, ("externalId", "kind", "peer"), "PhoneEventIn")
        return cls(
            externalId=_jako_str(dane["externalId"]),
            kind=_jako_str(dane["kind"]),
            peer=_jako_str(dane["peer"]),
            peerName=(_jako_str(dane["peerName"]) if dane.get("peerName") is not None else None),
            text=(_jako_str(dane["text"]) if dane.get("text") is not None else None),
            occurredAt=(_jako_str(dane["occurredAt"]) if dane.get("occurredAt") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["externalId"] = self.externalId
        wynik["kind"] = self.kind
        wynik["peer"] = self.peer
        if self.peerName is not None:
            wynik["peerName"] = self.peerName
        if self.text is not None:
            wynik["text"] = self.text
        if self.occurredAt is not None:
            wynik["occurredAt"] = self.occurredAt
        return wynik


@dataclass
class PhoneEventsRequest:
    """Ciało POST /api/phone/events (do 50 zdarzeń)."""

    events: list[PhoneEventIn]  # Zdarzenia.

    @classmethod
    def from_dict(cls, dane: Any) -> PhoneEventsRequest:
        _wymagane(dane, ("events",), "PhoneEventsRequest")
        return cls(
            events=[PhoneEventIn.from_dict(x) for x in _jako_lista(dane["events"])],
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["events"] = [x.to_dict() for x in self.events]
        return wynik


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
    def from_dict(cls, dane: Any) -> PhoneEventInfo:
        _wymagane(dane, ("id", "externalId", "kind", "peer", "occurredAt", "label", "category", "confidence", "notified"), "PhoneEventInfo")
        return cls(
            id=_jako_int(dane["id"]),
            externalId=_jako_str(dane["externalId"]),
            kind=_jako_str(dane["kind"]),
            peer=_jako_str(dane["peer"]),
            occurredAt=_jako_str(dane["occurredAt"]),
            label=_jako_str(dane["label"]),
            category=_jako_str(dane["category"]),
            confidence=_jako_float(dane["confidence"]),
            notified=_jako_bool(dane["notified"]),
            snippet=(_jako_str(dane["snippet"]) if dane.get("snippet") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["id"] = self.id
        wynik["externalId"] = self.externalId
        wynik["kind"] = self.kind
        wynik["peer"] = self.peer
        wynik["occurredAt"] = self.occurredAt
        wynik["label"] = self.label
        wynik["category"] = self.category
        wynik["confidence"] = self.confidence
        wynik["notified"] = self.notified
        if self.snippet is not None:
            wynik["snippet"] = self.snippet
        return wynik


@dataclass
class PhoneEventsResult:
    """Wynik przyjęcia zdarzeń telefonu."""

    accepted: int  # Przyjęte.
    duplicates: int  # Pominięte duplikaty.
    items: list[PhoneEventInfo]  # Przyjęte zdarzenia.

    @classmethod
    def from_dict(cls, dane: Any) -> PhoneEventsResult:
        _wymagane(dane, ("accepted", "duplicates", "items"), "PhoneEventsResult")
        return cls(
            accepted=_jako_int(dane["accepted"]),
            duplicates=_jako_int(dane["duplicates"]),
            items=[PhoneEventInfo.from_dict(x) for x in _jako_lista(dane["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["accepted"] = self.accepted
        wynik["duplicates"] = self.duplicates
        wynik["items"] = [x.to_dict() for x in self.items]
        return wynik


@dataclass
class QueueChanged:
    """Zmiana stanu zadania kolejki."""

    jobId: int  # Numer zadania.
    state: JobState  # Nowy stan.

    @classmethod
    def from_dict(cls, dane: Any) -> QueueChanged:
        _wymagane(dane, ("jobId", "state"), "QueueChanged")
        return cls(
            jobId=_jako_int(dane["jobId"]),
            state=JobState(dane["state"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["jobId"] = self.jobId
        wynik["state"] = self.state.value
        return wynik


@dataclass
class Heartbeat:
    """Sygnał żywotności połączenia (co 10 s; nie jest buforowany do wznowienia)."""

    time: str  # Czas rdzenia.

    @classmethod
    def from_dict(cls, dane: Any) -> Heartbeat:
        _wymagane(dane, ("time",), "Heartbeat")
        return cls(
            time=_jako_str(dane["time"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["time"] = self.time
        return wynik


@dataclass
class HealthStatus:
    """Odpowiedź punktu zdrowia (bez danych wrażliwych, dostępna bez podpisu)."""

    status: str  # ok, gdy proces rdzenia działa.
    version: str  # Wersja rdzenia.
    sha: str  # Skrót commita wydania.

    @classmethod
    def from_dict(cls, dane: Any) -> HealthStatus:
        _wymagane(dane, ("status", "version", "sha"), "HealthStatus")
        return cls(
            status=_jako_str(dane["status"]),
            version=_jako_str(dane["version"]),
            sha=_jako_str(dane["sha"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["status"] = self.status
        wynik["version"] = self.version
        wynik["sha"] = self.sha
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


@dataclass
class ChatCancelled:
    """Wynik przerwania trwającej odpowiedzi modelu."""

    conversationId: str  # Identyfikator rozmowy.
    cancelled: bool  # Prawda: odpowiedź trwała i została przerwana (koniec strumienia: chat.end z powodem interrupted).

    @classmethod
    def from_dict(cls, dane: Any) -> ChatCancelled:
        _wymagane(dane, ("conversationId", "cancelled"), "ChatCancelled")
        return cls(
            conversationId=_jako_str(dane["conversationId"]),
            cancelled=_jako_bool(dane["cancelled"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["conversationId"] = self.conversationId
        wynik["cancelled"] = self.cancelled
        return wynik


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
    def from_dict(cls, dane: Any) -> UsageSummary:
        _wymagane(dane, ("days", "calls", "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens", "costUsd"), "UsageSummary")
        return cls(
            days=_jako_int(dane["days"]),
            calls=_jako_int(dane["calls"]),
            inputTokens=_jako_int(dane["inputTokens"]),
            outputTokens=_jako_int(dane["outputTokens"]),
            cacheReadTokens=_jako_int(dane["cacheReadTokens"]),
            cacheWriteTokens=_jako_int(dane["cacheWriteTokens"]),
            costUsd=_jako_float(dane["costUsd"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["days"] = self.days
        wynik["calls"] = self.calls
        wynik["inputTokens"] = self.inputTokens
        wynik["outputTokens"] = self.outputTokens
        wynik["cacheReadTokens"] = self.cacheReadTokens
        wynik["cacheWriteTokens"] = self.cacheWriteTokens
        wynik["costUsd"] = self.costUsd
        return wynik


@dataclass
class AgentList:
    """Agenci w tle wskazanej sesji."""

    items: list[AgentInfo]  # Agenci sesji.

    @classmethod
    def from_dict(cls, dane: Any) -> AgentList:
        _wymagane(dane, ("items",), "AgentList")
        return cls(
            items=[AgentInfo.from_dict(x) for x in _jako_lista(dane["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["items"] = [x.to_dict() for x in self.items]
        return wynik


@dataclass
class VoiceTranscript:
    """Wynik rozpoznawania mowy (pl-PL)."""

    text: str  # Rozpoznany tekst.
    language: str  # Język rozpoznawania.
    segments: int  # Liczba segmentów wyniku.
    confidence: float | None = None  # Pewność pierwszego segmentu 0–1.

    @classmethod
    def from_dict(cls, dane: Any) -> VoiceTranscript:
        _wymagane(dane, ("text", "language", "segments"), "VoiceTranscript")
        return cls(
            text=_jako_str(dane["text"]),
            language=_jako_str(dane["language"]),
            segments=_jako_int(dane["segments"]),
            confidence=(_jako_float(dane["confidence"]) if dane.get("confidence") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["text"] = self.text
        wynik["language"] = self.language
        wynik["segments"] = self.segments
        if self.confidence is not None:
            wynik["confidence"] = self.confidence
        return wynik


@dataclass
class VoiceSpeak:
    """Żądanie syntezy mowy."""

    text: str  # Tekst do odczytania (do 4800 bajtów).
    speakingRate: float | None = None  # Tempo mowy 0,25–2,0 (domyślnie 1,0).
    voice: str | None = None  # Nazwa głosu (domyślnie z konfiguracji rdzenia).

    @classmethod
    def from_dict(cls, dane: Any) -> VoiceSpeak:
        _wymagane(dane, ("text",), "VoiceSpeak")
        return cls(
            text=_jako_str(dane["text"]),
            speakingRate=(_jako_float(dane["speakingRate"]) if dane.get("speakingRate") is not None else None),
            voice=(_jako_str(dane["voice"]) if dane.get("voice") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["text"] = self.text
        if self.speakingRate is not None:
            wynik["speakingRate"] = self.speakingRate
        if self.voice is not None:
            wynik["voice"] = self.voice
        return wynik


@dataclass
class VoiceAudio:
    """Dźwięk z syntezy mowy."""

    audio: str  # Dźwięk Ogg/Opus zakodowany w base64.
    mimeType: str  # audio/ogg (kodek Opus).
    bytes: int  # Rozmiar dźwięku w bajtach przed kodowaniem.

    @classmethod
    def from_dict(cls, dane: Any) -> VoiceAudio:
        _wymagane(dane, ("audio", "mimeType", "bytes"), "VoiceAudio")
        return cls(
            audio=_jako_str(dane["audio"]),
            mimeType=_jako_str(dane["mimeType"]),
            bytes=_jako_int(dane["bytes"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["audio"] = self.audio
        wynik["mimeType"] = self.mimeType
        wynik["bytes"] = self.bytes
        return wynik


@dataclass
class CredentialConfirmation:
    """Potwierdzenie działania krytycznego z urządzenia: podpis kluczem urządzenia składany po biometrii albo haśle urządzenia. Podpisywany tekst: DANACO-TOO-CONFIRM-V1, deviceId, działanie, SHA-256 kanonicznego ciała bez pola confirmation, signedAt (znaki nowego wiersza między polami)."""

    method: ConfirmationMethod  # Sposób potwierdzenia na urządzeniu.
    signedAt: int  # Czas Unix (sekundy) podpisania; okno ±120 s.
    signature: str  # Podpis Ed25519 (Base64, 64 bajty) kluczem urządzenia.

    @classmethod
    def from_dict(cls, dane: Any) -> CredentialConfirmation:
        _wymagane(dane, ("method", "signedAt", "signature"), "CredentialConfirmation")
        return cls(
            method=ConfirmationMethod(dane["method"]),
            signedAt=_jako_int(dane["signedAt"]),
            signature=_jako_str(dane["signature"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["method"] = self.method.value
        wynik["signedAt"] = self.signedAt
        wynik["signature"] = self.signature
        return wynik


@dataclass
class MemoryDeleteRequest:
    """Ciało żądania DELETE /api/memory/{id}. Przy usunięciu miękkim ciało jest puste. Usunięcie twarde (parametr twarde=1) jest nieodwracalne i wymaga pola confirmation podpisanego nad kanonicznym ciałem {"id": <id wpisu>, "twarde": true} (działanie podpisu: memory.delete_hard)."""

    confirmation: CredentialConfirmation | None = None  # Wymagane przy twarde=1; podpis nad {id, hard:true}.

    @classmethod
    def from_dict(cls, dane: Any) -> MemoryDeleteRequest:
        _wymagane(dane, (), "MemoryDeleteRequest")
        return cls(
            confirmation=(CredentialConfirmation.from_dict(dane["confirmation"]) if dane.get("confirmation") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        if self.confirmation is not None:
            wynik["confirmation"] = self.confirmation.to_dict()
        return wynik


@dataclass
class CredentialCreate:
    """Żądanie dodania dostępu do sejfu. secret zależy od rodzaju: mail_app_password {password, user?}; computer_tunnel {host, user, port?, privateKey albo password}; server_sudo {server, password, sshTarget?}; session_password {password}."""

    kind: CredentialKind  # Rodzaj dostępu.
    name: str  # Nazwa dostępu (skrzynka, komputer, serwer, sesja); unikalna wśród aktywnych danego rodzaju.
    secret: Any  # Wartości sekretne wg rodzaju; nigdy nie wracają w odpowiedziach.
    confirmation: CredentialConfirmation  # Potwierdzenie krytyczne z urządzenia.

    @classmethod
    def from_dict(cls, dane: Any) -> CredentialCreate:
        _wymagane(dane, ("kind", "name", "secret", "confirmation"), "CredentialCreate")
        return cls(
            kind=CredentialKind(dane["kind"]),
            name=_jako_str(dane["name"]),
            secret=dane["secret"],
            confirmation=CredentialConfirmation.from_dict(dane["confirmation"]),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["kind"] = self.kind.value
        wynik["name"] = self.name
        wynik["secret"] = self.secret
        wynik["confirmation"] = self.confirmation.to_dict()
        return wynik


@dataclass
class CredentialInfo:
    """Opis dostępu w sejfie — bez wartości sekretów."""

    id: str  # Identyfikator dostępu (UUID).
    kind: CredentialKind  # Rodzaj dostępu.
    name: str  # Nazwa dostępu.
    scope: Any  # Jawny zakres: np. {mailbox}, {host, user, port, auth}, {server}, {}.
    state: CredentialState  # Stan dostępu.
    createdAt: str  # Czas dodania.
    revokedAt: str | None = None  # Czas odwołania.
    lastUsedAt: str | None = None  # Czas ostatniego użycia przez asystenta.

    @classmethod
    def from_dict(cls, dane: Any) -> CredentialInfo:
        _wymagane(dane, ("id", "kind", "name", "scope", "state", "createdAt"), "CredentialInfo")
        return cls(
            id=_jako_str(dane["id"]),
            kind=CredentialKind(dane["kind"]),
            name=_jako_str(dane["name"]),
            scope=dane["scope"],
            state=CredentialState(dane["state"]),
            createdAt=_jako_str(dane["createdAt"]),
            revokedAt=(_jako_str(dane["revokedAt"]) if dane.get("revokedAt") is not None else None),
            lastUsedAt=(_jako_str(dane["lastUsedAt"]) if dane.get("lastUsedAt") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["id"] = self.id
        wynik["kind"] = self.kind.value
        wynik["name"] = self.name
        wynik["scope"] = self.scope
        wynik["state"] = self.state.value
        wynik["createdAt"] = self.createdAt
        if self.revokedAt is not None:
            wynik["revokedAt"] = self.revokedAt
        if self.lastUsedAt is not None:
            wynik["lastUsedAt"] = self.lastUsedAt
        return wynik


@dataclass
class CredentialList:
    """Lista dostępów (aktywne i odwołane, od najnowszych)."""

    items: list[CredentialInfo]  # Dostępy.

    @classmethod
    def from_dict(cls, dane: Any) -> CredentialList:
        _wymagane(dane, ("items",), "CredentialList")
        return cls(
            items=[CredentialInfo.from_dict(x) for x in _jako_lista(dane["items"])],
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["items"] = [x.to_dict() for x in self.items]
        return wynik


@dataclass
class CredentialCheckResult:
    """Wynik sprawdzenia dostępu."""

    id: str  # Identyfikator dostępu.
    ok: bool  # Prawda: dostęp działa.
    mode: str  # Sposób potwierdzenia działania (jmap, ssh, sudo_nopasswd, sudo_password, stored) albo failed.
    checkedAt: str  # Czas sprawdzenia.
    reason: str | None = None  # Kod przyczyny porażki (auth_failed, unreachable, ssh_failed, sudo_failed, timeout) — bez szczegółów poświadczeń.

    @classmethod
    def from_dict(cls, dane: Any) -> CredentialCheckResult:
        _wymagane(dane, ("id", "ok", "mode", "checkedAt"), "CredentialCheckResult")
        return cls(
            id=_jako_str(dane["id"]),
            ok=_jako_bool(dane["ok"]),
            mode=_jako_str(dane["mode"]),
            checkedAt=_jako_str(dane["checkedAt"]),
            reason=(_jako_str(dane["reason"]) if dane.get("reason") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["id"] = self.id
        wynik["ok"] = self.ok
        wynik["mode"] = self.mode
        wynik["checkedAt"] = self.checkedAt
        if self.reason is not None:
            wynik["reason"] = self.reason
        return wynik


@dataclass
class DeviceAction:
    """Polecenie wykonania narzędzia na urządzeniu (rdzeń → urządzenie). Rdzeń wysyła je tylko w efekcie polecenia właściciela (tura właściciela); nigdy na skutek przychodzącej treści osób trzecich (ADR-15 pkt 5)."""

    actionId: str  # Identyfikator działania; urządzenie odsyła go w device.action.result.
    tool: str  # Nazwa narzędzia z rejestru (sekcja tools).
    args: Any  # Argumenty zgodne ze schematem narzędzia (argsSchema).
    deviceId: str | None = None  # Urządzenie docelowe; domyślnie urządzenie rozpoczynające turę.

    @classmethod
    def from_dict(cls, dane: Any) -> DeviceAction:
        _wymagane(dane, ("actionId", "tool", "args"), "DeviceAction")
        return cls(
            actionId=_jako_str(dane["actionId"]),
            tool=_jako_str(dane["tool"]),
            args=dane["args"],
            deviceId=(_jako_str(dane["deviceId"]) if dane.get("deviceId") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["actionId"] = self.actionId
        wynik["tool"] = self.tool
        wynik["args"] = self.args
        if self.deviceId is not None:
            wynik["deviceId"] = self.deviceId
        return wynik


@dataclass
class DeviceActionResult:
    """Wynik wykonania narzędzia na urządzeniu (urządzenie → rdzeń)."""

    actionId: str  # Identyfikator działania z device.action.
    ok: bool  # Prawda: narzędzie wykonane pomyślnie.
    result: Any | None = None  # Wynik narzędzia (kształt opisuje pole result rejestru).
    error: str | None = None  # Opis błędu, gdy ok = false (bez danych wrażliwych).

    @classmethod
    def from_dict(cls, dane: Any) -> DeviceActionResult:
        _wymagane(dane, ("actionId", "ok"), "DeviceActionResult")
        return cls(
            actionId=_jako_str(dane["actionId"]),
            ok=_jako_bool(dane["ok"]),
            result=(dane["result"] if dane.get("result") is not None else None),
            error=(_jako_str(dane["error"]) if dane.get("error") is not None else None),
        )

    def to_dict(self) -> dict[str, Any]:
        wynik: dict[str, Any] = {}
        wynik["actionId"] = self.actionId
        wynik["ok"] = self.ok
        if self.result is not None:
            wynik["result"] = self.result
        if self.error is not None:
            wynik["error"] = self.error
        return wynik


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

