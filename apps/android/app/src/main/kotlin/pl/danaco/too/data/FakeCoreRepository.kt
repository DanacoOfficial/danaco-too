package pl.danaco.too.data

import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.launch
import pl.danaco.too.client.ConnectionState
import pl.danaco.too.client.CoreEvent
import pl.danaco.too.contract.ChatEndReason
import pl.danaco.too.contract.OrderState
import pl.danaco.too.domain.ChatMessage
import pl.danaco.too.domain.Decision
import pl.danaco.too.domain.DecisionOption
import pl.danaco.too.domain.ManagedCoreRepository
import pl.danaco.too.domain.MemoryEntry
import pl.danaco.too.domain.MemoryKind
import pl.danaco.too.domain.MessageRole
import pl.danaco.too.domain.MessageStatus
import pl.danaco.too.domain.SendResult

/** Dane przykładowe z makiet (too-01, too-04, too-07) — do podglądów, atrapy rdzenia i testów. */
object SampleData {
    val history: List<ChatMessage> = listOf(
        ChatMessage("h1", MessageRole.USER, "Co z kopią bazy na danaco-server po nocy?", MessageStatus.SENT),
        ChatMessage(
            "h2",
            MessageRole.ASSISTANT,
            "Kopia zakończyła się o 03:12: 41,2 GB, bez błędów. Na dysku zostało 38 % wolnego miejsca. " +
                "Uwaga: trzy ostatnie kopie rosną o ok. 2 % tygodniowo.",
            MessageStatus.COMPLETE,
        ),
    )

    val decisions: List<Decision> = listOf(
        Decision(
            id = "d1",
            title = "Wybór bazy dla pamięci",
            summary = "Dwie opcje spełniają wymagania. Rekomendacja: pierwsza (prostsze utrzymanie).",
            options = listOf(
                DecisionOption("Jedna baza ze wektorami", "Koszt 0 zł · utrzymanie proste"),
                DecisionOption("Osobny magazyn wektorów", "Koszt +18 zł/mies. · szybsze wyszukiwanie"),
            ),
            state = OrderState.AWAITING_DECISION,
        ),
        Decision(
            id = "d2",
            title = "Wydanie na produkcję",
            summary = "Testy przeszły, czeka na zgodę Danaco Official.",
            options = emptyList(),
            state = OrderState.AWAITING_DECISION,
        ),
    )

    val memory: List<MemoryEntry> = listOf(
        MemoryEntry("m1", "Termin K-2026/114 na wtorek", "Rozmowa 12.10 · wygasa za 6 dni", MemoryKind.SHORT, "Rozmowa"),
        MemoryEntry("m2", "Okno serwisowe czw. 22:00", "SMS 13.10 · wygasa jutro", MemoryKind.SHORT, "SMS"),
        MemoryEntry("m3", "Odpowiedzi głosowe do 2 zdań", "Rozmowa 02.10 · bez wygaśnięcia", MemoryKind.LONG, "Rozmowa"),
        MemoryEntry("m4", "Wydanie zmiany", "Test → przegląd → produkcja za zgodą", MemoryKind.PROCESS, "Proces"),
    )
}

/** Atrapa rdzenia: odpowiada strumieniowo na każdą wiadomość. Nie łączy się z siecią. */
class FakeCoreRepository(
    private val scope: CoroutineScope,
    private val chunkDelayMs: Long = 350,
    private val history: List<ChatMessage> = SampleData.history,
    private val historyFailure: Throwable? = null,
    private val decisions: List<Decision> = SampleData.decisions,
    private val memory: List<MemoryEntry> = SampleData.memory,
    initialConnection: ConnectionState = ConnectionState.Connected,
) : ManagedCoreRepository {

    private val counter = AtomicLong()
    private val bus = MutableSharedFlow<CoreEvent>(extraBufferCapacity = 64)
    private val state = MutableStateFlow(initialConnection)

    override val connection: Flow<ConnectionState> = state
    override val pending: Flow<Int> = MutableStateFlow(0)
    override val events: Flow<CoreEvent> = bus.asSharedFlow()

    /** Wiadomości wysłane przez klienta (do asercji w testach). */
    val sentMessages: MutableList<Triple<String, String, String>> = mutableListOf()

    override suspend fun loadHistory(conversationId: String): Result<List<ChatMessage>> =
        historyFailure?.let { Result.failure(it) } ?: Result.success(history)

    override suspend fun sendMessage(conversationId: String, messageId: String, text: String): SendResult {
        sentMessages += Triple(conversationId, messageId, text)
        scope.launch {
            val fragments = REPLY.split(' ').mapIndexed { index, word ->
                if (index == REPLY.count { it == ' ' }) word else "$word "
            }
            fragments.forEachIndexed { index, fragment ->
                if (chunkDelayMs > 0) delay(chunkDelayMs)
                bus.emit(CoreEvent.Chunk("fake-${counter.incrementAndGet()}", conversationId, index.toLong(), fragment))
            }
            bus.emit(
                CoreEvent.End("fake-${counter.incrementAndGet()}", conversationId, ChatEndReason.COMPLETE, fragments.size.toLong()),
            )
        }
        return SendResult.Sent
    }

    override suspend fun loadDecisions(): Result<List<Decision>> = Result.success(decisions)

    override suspend fun loadMemory(): Result<List<MemoryEntry>> = Result.success(memory)

    override fun close() = Unit

    private companion object {
        const val REPLY = "Dzień dobry, Danaco Official. To jest odpowiedź atrapy rdzenia, widoczna strumieniowo."
    }
}
