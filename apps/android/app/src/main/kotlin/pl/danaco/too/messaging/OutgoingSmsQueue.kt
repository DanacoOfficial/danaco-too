// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/messaging/OutgoingSmsQueue.kt
// Responsibility:   Implements OutgoingSmsQueue.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.messaging

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import pl.danaco.too.client.SmsSend
import pl.danaco.too.device.SmsGateway
import pl.danaco.too.device.SmsSendResult as GatewayResult

@Serializable
enum class OutState(val wire: String) {
    PENDING_APPROVAL("pending_approval"),
    SCHEDULED("scheduled"),
    /** Wysyłka w toku (SmsManager wywołany, czekamy na sentIntent). Trwały stan: po restarcie NIE ponawiamy. */
    SENDING("scheduled"),
    SENT("sent"),
    CANCELLED("cancelled"),
    FAILED("failed"),
    REFUSED("refused"),
    EXPIRED("cancelled"),
}

@Serializable
data class OutgoingSms(
    val commandId: String,
    val to: String,
    val body: String,
    val category: String,
    val contactName: String? = null,
    val level: Int,
    val state: OutState,
    val createdAt: Long,
    /** Moment wysyłki (dla SCHEDULED), epoch ms. */
    val sendAt: Long? = null,
    val delayAfterApprovalMs: Long = SmsPolicy.DELAY_LEVEL_1_MS,
    val reason: String? = null,
) {
    val isOpen: Boolean get() = state == OutState.PENDING_APPROVAL || state == OutState.SCHEDULED
}

/** Trwałość kolejki (plik JSON w aplikacji; w testach pamięć). */
interface OutgoingSmsStore {
    fun load(): List<OutgoingSms>

    fun save(items: List<OutgoingSms>)
}

class InMemoryOutgoingSmsStore(var items: List<OutgoingSms> = emptyList()) : OutgoingSmsStore {
    override fun load(): List<OutgoingSms> = items

    override fun save(items: List<OutgoingSms>) {
        this.items = items
    }
}

/** Zmiana stanu zgłaszana do rdzenia i dziennika działań. */
fun interface OutgoingSmsListener {
    fun onChanged(item: OutgoingSms, previous: OutState?)
}

/**
 * Kolejka wysyłki SMS z opóźnieniem i „cofnij”. Wysyłka następuje wyłącznie ze stanu SCHEDULED po
 * upływie [OutgoingSms.sendAt]; stan PENDING_APPROVAL nigdy nie jest wysyłany bez [approve].
 */
class OutgoingSmsQueue(
    private val gateway: SmsGateway,
    private val store: OutgoingSmsStore,
    private val settings: () -> SmsPolicySettings,
    private val clock: () -> Long,
    private val listener: OutgoingSmsListener = OutgoingSmsListener { _, _ -> },
    private val expiryMs: Long = 24 * 60 * 60 * 1000L,
    private val maxItems: Int = 200,
) {
    private val state = MutableStateFlow(reconcile(store.load()))
    val items: StateFlow<List<OutgoingSms>> = state.asStateFlow()

    /**
     * Po wczytaniu z dysku: wpis w stanie SENDING oznacza wysyłkę przerwaną restartem procesu. Nie wiemy, czy SMS
     * wyszedł, więc NIE ponawiamy (unikamy duplikatu) — oznaczamy jako nieudany z wyraźnym powodem.
     */
    private fun reconcile(loaded: List<OutgoingSms>): List<OutgoingSms> = loaded.map {
        if (it.state == OutState.SENDING) {
            it.copy(state = OutState.FAILED, sendAt = null, reason = "Wysyłka przerwana restartem — nie ponawiam, by uniknąć duplikatu.")
        } else {
            it
        }
    }

    /** Przyjmuje polecenie rdzenia; powtórzone `commandId` jest ignorowane (idempotencja). */
    @Synchronized
    fun submit(command: SmsSend): OutgoingSms {
        state.value.firstOrNull { it.commandId == command.commandId }?.let { return it }
        val now = clock()
        val base = OutgoingSms(
            commandId = command.commandId,
            to = command.to.trim(),
            body = command.body,
            category = command.category,
            contactName = command.contactName,
            level = command.level,
            state = OutState.REFUSED,
            createdAt = now,
        )
        val item = when (val decision = SmsPolicy.decide(command, settings())) {
            is SmsDecision.Refuse -> base.copy(state = OutState.REFUSED, reason = decision.reason)
            is SmsDecision.RequireApproval ->
                base.copy(state = OutState.PENDING_APPROVAL, delayAfterApprovalMs = decision.delayMs)
            is SmsDecision.AutoSchedule ->
                base.copy(state = OutState.SCHEDULED, sendAt = now + decision.delayMs, delayAfterApprovalMs = decision.delayMs)
        }
        put(item, null)
        return item
    }

    /** Zatwierdzenie projektu poziomu 1 — wysyłka po opóźnieniu (można jeszcze cofnąć). */
    @Synchronized
    fun approve(commandId: String): OutgoingSms? {
        val item = find(commandId) ?: return null
        if (item.state != OutState.PENDING_APPROVAL) return item
        return update(item.copy(state = OutState.SCHEDULED, sendAt = clock() + item.delayAfterApprovalMs), item.state)
    }

    /** Odrzucenie lub cofnięcie; po wysłaniu nie ma cofnięcia. */
    @Synchronized
    fun cancel(commandId: String, reason: String? = null): OutgoingSms? {
        val item = find(commandId) ?: return null
        if (!item.isOpen) return item
        return update(item.copy(state = OutState.CANCELLED, sendAt = null, reason = reason), item.state)
    }

    /** Wysyła wymagalne wiadomości i wygasza stare projekty. Zwraca liczbę prób wysyłki. */
    suspend fun processDue(): Int {
        val now = clock()
        var attempts = 0
        val due = synchronized(this) {
            state.value.filter { it.state == OutState.SCHEDULED && (it.sendAt ?: Long.MAX_VALUE) <= now }
        }
        for (item in due) {
            // Ponowne sprawdzenie stanu tuż przed wysyłką: cofnięcie w międzyczasie wygrywa. Przejście na SENDING
            // jest trwałe (zapisane) PRZED wywołaniem bramki — po restarcie w trakcie wysyłki nie ponowimy (bez duplikatu).
            val fresh = synchronized(this) {
                find(item.commandId)?.takeIf { it.state == OutState.SCHEDULED }
                    ?.let { update(it.copy(state = OutState.SENDING), it.state) }
            } ?: continue
            attempts++
            val result = if (gateway.canSend) gateway.send(fresh.to, fresh.body) else GatewayResult.Unavailable
            synchronized(this) {
                val current = find(fresh.commandId)?.takeIf { it.state == OutState.SENDING } ?: return@synchronized
                when (result) {
                    GatewayResult.Sent -> update(current.copy(state = OutState.SENT, sendAt = null), current.state)
                    GatewayResult.Unavailable ->
                        update(current.copy(state = OutState.FAILED, reason = "Wysyłka SMS niedostępna (brak uprawnienia lub karty SIM)."), current.state)
                    is GatewayResult.Failed -> update(current.copy(state = OutState.FAILED, reason = result.reason), current.state)
                }
            }
        }
        synchronized(this) {
            state.value.filter { it.state == OutState.PENDING_APPROVAL && now - it.createdAt > expiryMs }
                .forEach { update(it.copy(state = OutState.EXPIRED, reason = "Projekt wygasł bez zatwierdzenia."), it.state) }
        }
        return attempts
    }

    /** Najbliższy moment wymagający obsługi (do planowania opóźnienia pętli), albo null. */
    fun nextDueAt(): Long? = state.value.filter { it.state == OutState.SCHEDULED }.mapNotNull { it.sendAt }.minOrNull()

    private fun find(id: String) = state.value.firstOrNull { it.commandId == id }

    private fun put(item: OutgoingSms, previous: OutState?) {
        state.value = (listOf(item) + state.value).take(maxItems)
        store.save(state.value)
        listener.onChanged(item, previous)
    }

    private fun update(item: OutgoingSms, previous: OutState): OutgoingSms {
        state.value = state.value.map { if (it.commandId == item.commandId) item else it }
        store.save(state.value)
        listener.onChanged(item, previous)
        return item
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
