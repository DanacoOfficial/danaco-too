// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/core/TooSession.kt
// Responsibility:   Implements TooSession.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.core

import android.content.SharedPreferences
import java.util.UUID
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import pl.danaco.too.contract.ConversationInfo
import pl.danaco.too.contract.SystemSnapshot

/** Zdarzenia sesji dla powiadomień i widżetu (bez treści wiadomości osób trzecich). */
interface SessionObserver {
    /** Odpowiedź modelu zakończona, gdy aplikacja nie jest na ekranie. */
    fun onAnswerInBackground(conversationTitle: String, answer: String, conversationId: String = "") {}

    /** `notify.created` z rdzenia. */
    fun onCoreNotification(title: String, kind: String) {}

    /** Nowy stan do pokazania w widżecie. */
    fun onWidgetState(state: WidgetState) {}
}

/** Dane widżetu na ekranie głównym. */
data class WidgetState(
    val paired: Boolean,
    val online: Boolean,
    val pendingDecisions: Long,
    val activeAgents: Long,
    val pendingJobs: Long,
    val lastAnswer: String,
    val updatedAt: String,
)

/**
 * Sesja aplikacji wobec rdzenia — odpowiednik `TooApp` z klienta web: parowanie, kanał zdarzeń (WebSocket,
 * zapas SSE), rozmowa ze strumieniem odpowiedzi, kolejka wysyłki, migawka stanu, lista ostatnich rozmów.
 */
class TooSession(
    private val identity: IdentityStore,
    private val prefs: SharedPreferences,
    private val scope: CoroutineScope,
) {
    private val _device = MutableStateFlow(identity.device())
    val device: StateFlow<PairedDevice?> = _device.asStateFlow()

    /** Klient z podpisem tej tożsamości. */
    val core: CoreApi = CoreApi(
        baseUrl = { _device.value?.coreUrl ?: identity.lastCoreUrl() },
        signer = { _device.value?.let { Signer(it.deviceId, identity.key()) } },
    )

    private val channel = EventChannel(
        core,
        scope,
        onRejected = { rejected -> scope.launch { onRejected(rejected) } },
        onRefused = { count, clockCorrected -> onRefused(count, clockCorrected) },
    )

    /** Czy użytkownikowi zaproponowano już ponowne parowanie w tej serii odmów (jedna propozycja na serię). */
    @Volatile
    private var pairingProposed = false
    val link: StateFlow<LinkState> = channel.state
    val events: SharedFlow<CoreEvent> = channel.events

    private val _conversation = MutableStateFlow(ConversationState())
    val conversation: StateFlow<ConversationState> = _conversation.asStateFlow()

    private val _snapshot = MutableStateFlow<SystemSnapshot?>(null)
    val snapshot: StateFlow<SystemSnapshot?> = _snapshot.asStateFlow()

    private val _recent = MutableStateFlow<List<ConversationInfo>>(emptyList())
    val recent: StateFlow<List<ConversationInfo>> = _recent.asStateFlow()

    private val _coreVersion = MutableStateFlow("")
    val coreVersion: StateFlow<String> = _coreVersion.asStateFlow()

    /** Komunikaty dla użytkownika (pasek u dołu ekranu). */
    private val _messages = MutableSharedFlow<String>(extraBufferCapacity = 16, onBufferOverflow = BufferOverflow.DROP_OLDEST)
    val messages: SharedFlow<String> = _messages.asSharedFlow()

    /** Komunikat ekranu parowania po odwołaniu urządzenia. */
    private val _pairingNotice = MutableStateFlow<String?>(null)
    val pairingNotice: StateFlow<String?> = _pairingNotice.asStateFlow()

    @Volatile
    var inForeground: Boolean = false

    var observer: SessionObserver? = null

    // Kolejka wysyłki jest odtwarzana z zapisu, więc wiadomości napisane offline przetrwają zabicie procesu.
    private val outbox = OutboxCodec.decode(prefs.getString(KEY_OUTBOX, null)).toMutableList()
    private val outboxLock = Mutex()

    /** Klucz szkicu łączy wiadomości napisane offline w nowej rozmowie, zanim rdzeń ją utworzy. */
    @Volatile
    private var draft: String? = null
    private var jobs = mutableListOf<Job>()
    private var hadOutage = false

    fun start() {
        if (_device.value == null || jobs.isNotEmpty()) return
        channel.start()
        jobs += scope.launch { channel.events.collect { handle(it) } }
        jobs += scope.launch {
            var wasOnline = false
            link.collect { state ->
                val online = state is LinkState.Online
                if (!online && wasOnline) hadOutage = true
                wasOnline = online
                publishWidget()
            }
        }
        jobs += scope.launch {
            while (isActive) {
                refreshSnapshot()
                delay(30_000)
            }
        }
        jobs += scope.launch { runCatching { _coreVersion.value = core.health().version } }
        lastConversationId()?.let { id -> scope.launch { runCatching { open(id) } } }
    }

    private fun stopAll() {
        channel.stop()
        jobs.forEach { it.cancel() }
        jobs.clear()
    }

    // --- parowanie ---

    /** Rejestruje urządzenie kodem jednorazowym od Danaco Official. */
    suspend fun pair(coreUrl: String, code: String, name: String) {
        val url = coreUrl.trim().trimEnd('/')
        val pairingApi = CoreApi(baseUrl = { url }, signer = { null }, http = core.http)
        val cleanCode = code.replace(Regex("[\\s-]"), "").uppercase()
        val registered = pairingApi.register(cleanCode, name.trim(), identity.key())
        val paired = PairedDevice(registered.deviceId, name.trim(), registered.level.value, url)
        identity.save(paired)
        _pairingNotice.value = null
        _device.value = paired
        start()
    }

    /** Usuwa tożsamość z telefonu (rejestracja w rdzeniu pozostaje do odwołania przez Danaco Official). */
    fun forget(notice: String? = null) {
        stopAll()
        identity.forget()
        // Ustalenie „Skrzynka nadawcza wysyła do złej/pustej rozmowy”: kolejka wysyłki należy do poprzedniej tożsamości — nie może przejść do nowego parowania.
        scope.launch { outboxLock.withLock { outbox.clear(); persistOutbox() } }
        draft = null
        pairingProposed = false
        prefs.edit().remove(KEY_CONVERSATION).apply()
        _device.value = null
        _conversation.value = ConversationState()
        _recent.value = emptyList()
        _snapshot.value = null
        _pairingNotice.value = notice
        publishWidget()
    }

    private fun onRejected(e: DeviceRejectedException) {
        // Kasujemy identyczność WYŁĄCZNIE przy odwołaniu (4403/E_DEVICE_REVOKED); nierozpoznanie z 4401 nie trafia tu (ustalenie „401/4401 traktowane jak odwołanie: kasowanie tożsamości”).
        forget("To urządzenie zostało odwołane przez Danaco Official. Sparuj je ponownie nowym kodem.")
    }

    /**
     * Odmowa podpisu (4401/401) — CLI-01. Pojedyncza odmowa niczego nie kasuje; po skorygowaniu zegara z nagłówka
     * Date ponawiamy. Dopiero po [REFUSAL_THRESHOLD] odmowach ze skorygowanym zegarem proponujemy ponowne parowanie
     * (bez automatycznego kasowania tożsamości — decyduje użytkownik).
     */
    private fun onRefused(count: Int, clockCorrected: Boolean) {
        if (count >= REFUSAL_THRESHOLD && clockCorrected && !pairingProposed) {
            pairingProposed = true
            val proposal = "Rdzeń kilkukrotnie odrzucił podpis tego urządzenia mimo zsynchronizowanego zegara. " +
                "Jeśli to się powtarza, sparuj urządzenie ponownie nowym kodem."
            _pairingNotice.value = proposal
            _messages.tryEmit(proposal)
        }
    }

    fun reconnectNow() = channel.reconnectNow()

    // --- zdarzenia ---

    private fun handle(event: CoreEvent) {
        val time = ConversationReducer.shortTime(event.timestamp).ifEmpty { ConversationReducer.nowTime() }
        when (event.type) {
            "stream.ready" -> {
                pairingProposed = false
                val resumed = event.payload["resumed"]?.toString() == "true"
                if (hadOutage && !resumed) scope.launch { reloadConversation() }
                hadOutage = false
                scope.launch { flushOutbox() }
                scope.launch { refreshSnapshot() }
            }
            "chat.chunk" -> {
                val id = event.text("conversationId") ?: return
                val index = event.text("index")?.toLongOrNull() ?: return
                _conversation.update { ConversationReducer.applyChunk(it, id, index, event.text("text").orEmpty(), time) }
            }
            "chat.end" -> {
                val id = event.text("conversationId") ?: return
                _conversation.update { ConversationReducer.endAnswer(it, id, event.text("reason") ?: "complete", time) }
                val answer = _conversation.value.bubbles.lastOrNull { it.role == Role.Assistant }
                if (id == _conversation.value.conversationId && answer != null) {
                    lastAnswer = answer.text
                    if (!inForeground && answer.state == BubbleState.Complete) {
                        val title = _recent.value.firstOrNull { it.conversationId == id }?.title ?: "Rozmowa"
                        observer?.onAnswerInBackground(title, answer.text, id)
                    }
                }
                scope.launch { refreshRecent() }
                publishWidget()
            }
            "error" -> if (event.text("code") == "E_RESUME_GAP") {
                channel.resetResume()
                scope.launch { reloadConversation() }
                scope.launch { refreshSnapshot() }
            }
            "notify.created" -> {
                observer?.onCoreNotification(event.text("title") ?: "Nowe powiadomienie", event.text("kind").orEmpty())
                if (inForeground) _messages.tryEmit(event.text("title") ?: "Nowe powiadomienie")
                scope.launch { refreshSnapshot() }
            }
            "decisions.pending", "agents.state", "queue.changed" -> scope.launch { refreshSnapshot() }
        }
    }

    // --- stan ---

    private var lastAnswer: String = ""
    private val snapshotLock = Mutex()

    suspend fun refreshSnapshot() {
        if (_device.value == null || snapshotLock.isLocked) return
        snapshotLock.withLock {
            runCatching { core.snapshot() }
                .onSuccess { _snapshot.value = it; if (link.value !is LinkState.Online) channel.reconnectNow() }
            refreshRecent()
        }
        publishWidget()
    }

    private suspend fun refreshRecent() {
        runCatching { core.conversations(20) }.onSuccess { _recent.value = it.items }
    }

    private fun publishWidget() {
        val s = _snapshot.value
        observer?.onWidgetState(
            WidgetState(
                paired = _device.value != null,
                online = link.value is LinkState.Online,
                pendingDecisions = s?.pendingDecisions ?: 0,
                activeAgents = s?.activeAgents ?: 0,
                pendingJobs = s?.pendingJobs ?: 0,
                lastAnswer = lastAnswer,
                updatedAt = ConversationReducer.nowTime(),
            ),
        )
    }

    // --- rozmowa ---

    private fun lastConversationId(): String? = prefs.getString(KEY_CONVERSATION, null)

    private fun rememberConversation(id: String?) {
        prefs.edit().apply { if (id != null) putString(KEY_CONVERSATION, id) else remove(KEY_CONVERSATION) }.apply()
    }

    suspend fun open(id: String) {
        // Ustalenie „Historia ładuje tylko pierwszą stronę”: pełna historia przez pętlę po hasMore — długie rozmowy nie są ucinane do pierwszej strony.
        val history = core.historyAll(id)
        val unsent = if (_conversation.value.conversationId == id) {
            _conversation.value.bubbles.filter { it.role == Role.User && (it.state == BubbleState.Failed || it.state == BubbleState.Sending) }
        } else {
            emptyList()
        }
        val loaded = ConversationReducer.fromHistory(id, history.items)
        _conversation.value = loaded.copy(bubbles = loaded.bubbles + unsent.filter { u -> loaded.bubbles.none { it.id == u.id } })
        lastAnswer = loaded.bubbles.lastOrNull { it.role == Role.Assistant }?.text.orEmpty()
        rememberConversation(id)
    }

    private suspend fun reloadConversation() {
        _conversation.value.conversationId?.let { runCatching { open(it) } }
    }

    fun newConversation() {
        _conversation.value = ConversationState()
        draft = null
        rememberConversation(null)
    }

    /**
     * Wysyłka z UI: uruchamiana w scope SESJI, nie w scope Composable (CLI-04). Dzięki temu odejście z ekranu
     * w trakcie wysyłki nie anuluje jej w połowie (bubble „Sending” bez wpisu w kolejce).
     */
    fun submit(text: String) {
        scope.launch { send(text) }
    }

    /** Ponowienie z UI w scope sesji (jak [submit]). */
    fun submitRetry(id: String) {
        scope.launch { retry(id) }
    }

    suspend fun send(text: String) {
        val clean = text.trim()
        if (clean.isEmpty()) return
        val id = UUID.randomUUID().toString()
        if (_conversation.value.conversationId == null) {
            try {
                val created = core.createConversation(clean.take(60))
                _conversation.update { it.copy(conversationId = created.conversationId) }
                rememberConversation(created.conversationId)
                draft = null
                refreshRecent()
            } catch (e: CoreApiException) {
                _conversation.update { ConversationReducer.markSent(ConversationReducer.addUser(it, id, clean, ConversationReducer.nowTime()), id, false) }
                val key = draft ?: UUID.randomUUID().toString().also { draft = it }
                enqueue(Outgoing(id, clean, null, key))
                report(e)
                return
            }
        }
        _conversation.update { ConversationReducer.addUser(it, id, clean, ConversationReducer.nowTime()) }
        sendOne(Outgoing(id, clean, _conversation.value.conversationId))
    }

    /** Wynik próby wysyłki wpisu kolejki (CLI-04). */
    private enum class SendStatus { SENT, RETRY, DROP }

    private suspend fun sendOne(item: Outgoing): SendStatus {
        // Ustalenie „Skrzynka nadawcza wysyła do złej/pustej rozmowy”: wpis bez rozmowy NIE jest wysyłany do bieżącej (być może innej) rozmowy; czeka na jawne
        // ponowienie, które utworzy dla niego rozmowę. Nie podstawiamy _conversation.conversationId.
        // Wpis szkicu mógł dostać rozmowę przy wysyłce poprzedniego wpisu tego samego szkicu, więc liczy się stan kolejki.
        val current = if (item.conversationId == null) outboxLock.withLock { outbox.firstOrNull { it.id == item.id } } ?: item else item
        val target = current.conversationId ?: current.draft?.let { resolveDraft(current, it) }
        if (target == null) {
            enqueue(current)
            return SendStatus.RETRY
        }
        // Wpis do kolejki PRZED core.send (ustalenie „Skrzynka nadawcza wysyła do złej/pustej rozmowy”): gdy wysyłka zostanie przerwana (anulowanie scope, zerwanie),
        // wiadomość zostaje w kolejce i wyjdzie przy najbliższym flushOutbox, zamiast zniknąć.
        enqueue(current.copy(conversationId = target))
        return try {
            core.send(target, item.text, item.id)
            _conversation.update { ConversationReducer.markSent(it, item.id, true) }
            dequeue(item.id)
            SendStatus.SENT
        } catch (e: CoreApiException) {
            _conversation.update { ConversationReducer.markSent(it, item.id, false) }
            report(e)
            if (isTransient(e)) {
                SendStatus.RETRY
            } else {
                // Błąd trwały (np. E_BAD_REQUEST): nie blokuj kolejki w nieskończoność — porzuć wpis,
                // dymek zostaje jako „nieudany” (użytkownik może ponowić ręcznie).
                dequeue(item.id)
                SendStatus.DROP
            }
        }
    }

    /** Błąd przejściowy — wpis zostaje w kolejce i blokuje dalsze wysyłki do powrotu łączności. */
    private fun isTransient(e: CoreApiException): Boolean = e.offline || e.code == "E_RATE_LIMITED"

    /** Zapis kolejki wymaga blokady [outboxLock]; `apply` zapisuje plik w tle bez blokowania wątku. */
    private fun persistOutbox() {
        prefs.edit().putString(KEY_OUTBOX, OutboxCodec.encode(outbox)).apply()
    }

    /** Funkcja dodaje wpis albo zastępuje wpis o tym samym identyfikatorze, a potem zapisuje kolejkę. */
    private suspend fun enqueue(item: Outgoing) = outboxLock.withLock {
        val index = outbox.indexOfFirst { it.id == item.id }
        if (index < 0) outbox += item else if (outbox[index] != item) outbox[index] = item else return@withLock
        persistOutbox()
    }

    private suspend fun dequeue(id: String) = outboxLock.withLock {
        if (outbox.removeAll { it.id == id }) persistOutbox()
    }

    /**
     * Funkcja tworzy w rdzeniu rozmowę dla szkicu [key] i przypisuje ją wszystkim wpisom tego szkicu.
     * Zwraca identyfikator rozmowy albo null, gdy rdzeń jest nieosiągalny (wpis czeka wtedy na kolejną próbę).
     */
    private suspend fun resolveDraft(item: Outgoing, key: String): String? {
        val created = try {
            core.createConversation(item.text.take(60)).conversationId
        } catch (e: CoreApiException) {
            report(e)
            return null
        }
        outboxLock.withLock {
            val assigned = OutboxCodec.assign(outbox, key, created)
            outbox.clear()
            outbox += assigned
            persistOutbox()
        }
        // Ekran bez otwartej rozmowy przejmuje rozmowę szkicu; otwarta inna rozmowa zostaje bez zmian.
        if (_conversation.value.conversationId == null && (draft == key || draft == null)) {
            _conversation.update { it.copy(conversationId = created) }
            rememberConversation(created)
            draft = null
        }
        refreshRecent()
        return created
    }

    /**
     * Wysyła wiadomość i czeka na zakończoną odpowiedź asystenta (asystent systemowy, odpowiedź z powiadomienia).
     * Rzuca [CoreApiException] z kodem `E_OFFLINE`, gdy wiadomość nie wyszła, i `E_TIMEOUT` po [timeoutMs].
     */
    suspend fun ask(text: String, timeoutMs: Long = 120_000): String {
        val before = _conversation.value.bubbles.size
        send(text)
        val after = _conversation.value.bubbles.drop(before)
        if (after.any { it.role == Role.User && it.state == BubbleState.Failed }) {
            throw CoreApiException(CoreApiException.E_OFFLINE, LOCAL_MESSAGES.getValue(CoreApiException.E_OFFLINE), 0)
        }
        val done = setOf(BubbleState.Complete, BubbleState.Interrupted, BubbleState.AnswerFailed)
        val state = kotlinx.coroutines.withTimeoutOrNull(timeoutMs) {
            conversation.first { st -> st.bubbles.drop(before).any { it.role == Role.Assistant && it.state in done } }
        } ?: throw CoreApiException("E_TIMEOUT", "Asystent nie odpowiedział na czas.", 0)
        return state.bubbles.drop(before).last { it.role == Role.Assistant }.text
    }

    /** Otwiera rozmowę [id], jeśli nie jest bieżąca (odpowiedź z powiadomienia do konkretnej rozmowy). */
    suspend fun ensureConversation(id: String) {
        if (_conversation.value.conversationId != id) open(id)
    }

    val currentConversationId: String? get() = _conversation.value.conversationId

    suspend fun retry(id: String) {
        val item = outboxLock.withLock { outbox.firstOrNull { it.id == id } } ?: return
        if (item.conversationId == null && item.draft != null) {
            _conversation.update { ConversationReducer.markSending(it, id) }
            sendOne(item)
            return
        }
        var target = item.conversationId ?: _conversation.value.conversationId
        if (target == null) {
            try {
                target = core.createConversation(item.text.take(60)).conversationId
                _conversation.update { it.copy(conversationId = target) }
                rememberConversation(target)
            } catch (e: CoreApiException) {
                report(e)
                return
            }
        }
        _conversation.update { ConversationReducer.markSending(it, id) }
        sendOne(item.copy(conversationId = target))
    }

    private suspend fun flushOutbox() {
        val pending = outboxLock.withLock { outbox.toList() }
        var sent = false
        for (item in pending) {
            when (sendOne(item)) {
                // Błąd przejściowy: przerwij, spróbujemy całą kolejkę ponownie po powrocie łączności.
                SendStatus.RETRY -> break
                SendStatus.SENT -> sent = true
                // Trwale porzucony wpis nie blokuje reszty kolejki (CLI-04).
                SendStatus.DROP -> {}
            }
        }
        // Wiadomości z kolejki odtworzonej po restarcie nie mają dymków na ekranie; historia z rdzenia je pokazuje.
        if (sent) reloadConversation()
    }

    private fun report(e: CoreApiException) {
        if (e.offline) channel.reconnectNow() else _messages.tryEmit(e.message ?: "Nie udało się wykonać działania.")
    }

    /** Komunikat dla użytkownika z innego ekranu. */
    fun toast(text: String) {
        _messages.tryEmit(text)
    }

    companion object {
        private const val KEY_CONVERSATION = "lastConversation"
        private const val KEY_OUTBOX = "outbox"

        /** Liczba kolejnych odmów podpisu (ze skorygowanym zegarem), po której proponujemy parowanie (ustalenie „401/4401 traktowane jak odwołanie: kasowanie tożsamości”). */
        private const val REFUSAL_THRESHOLD = 3
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
