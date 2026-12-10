// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/device/DeviceCoordinator.kt
// Responsibility:   Implements DeviceCoordinator.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.device

import java.time.Instant
import java.time.LocalTime
import java.util.UUID
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.filterIsInstance
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import pl.danaco.too.audit.ActionKind
import pl.danaco.too.audit.ActionLog
import pl.danaco.too.audit.ActionResult
import pl.danaco.too.calls.MissedCallRecord
import pl.danaco.too.calls.MissedCallTracker
import pl.danaco.too.client.CallMissed
import pl.danaco.too.client.CoreEvent
import pl.danaco.too.client.DeviceCodec
import pl.danaco.too.client.DeviceCommand
import pl.danaco.too.client.SmsSend
import pl.danaco.too.client.SmsSendResult as CoreSmsResult
import pl.danaco.too.contract.Envelope
import pl.danaco.too.contract.PhoneEventIn
import pl.danaco.too.domain.AppSettings
import pl.danaco.too.domain.CoreRepository
import pl.danaco.too.messaging.OutState
import pl.danaco.too.messaging.OutgoingSms
import pl.danaco.too.messaging.OutgoingSmsQueue
import pl.danaco.too.messaging.OutgoingSmsStore
import pl.danaco.too.messaging.SensitiveSmsFilter
import pl.danaco.too.notify.Delivery
import pl.danaco.too.notify.DeviceNotifier
import pl.danaco.too.notify.LocalSpeaker
import pl.danaco.too.notify.NotificationClass
import pl.danaco.too.notify.NotificationRouting
import pl.danaco.too.voice.PcmSink
import pl.danaco.too.voice.VoiceController
import pl.danaco.too.calls.MissedCallTracker.Companion.reminderText

/**
 * Wysyłka zdarzeń telefonu do rdzenia przez `POST /api/phone/events` (phone.event w kontrakcie).
 * Zastępuje nieistniejące koperty sms.received/call.missed. Implementacja w AppContainer korzysta z
 * uwierzytelnionego [pl.danaco.too.core.CoreApi].
 */
fun interface PhoneEventSink {
    suspend fun post(events: List<PhoneEventIn>): Boolean
}

/**
 * Spina zdarzenia urządzenia z rdzeniem: głos (STT/TTS po stronie rdzenia), SMS (kolejka z opóźnieniem według
 * poziomu autonomii), nieodebrane połączenia i dziennik działań. Czysta logika JVM — zależności platformowe
 * wchodzą przez interfejsy.
 */
class DeviceCoordinator(
    private val repository: CoreRepository,
    private val sessionId: String,
    private val scope: CoroutineScope,
    val log: ActionLog,
    smsGateway: SmsGateway,
    smsStore: OutgoingSmsStore,
    sink: PcmSink,
    private val notifier: DeviceNotifier,
    private val speaker: LocalSpeaker,
    private val settings: () -> AppSettings,
    /** Zgłaszanie zdarzeń telefonu do rdzenia przez HTTP (phone.event). Domyślnie no-op (np. tryb atrapy). */
    private val phoneEvents: PhoneEventSink = PhoneEventSink { true },
    private val clock: () -> Long = System::currentTimeMillis,
    private val localTime: () -> LocalTime = { LocalTime.now() },
) {
    private val outbound = Channel<Envelope>(Channel.UNLIMITED)
    private val kick = Channel<Unit>(Channel.CONFLATED)
    private val tracker = MissedCallTracker()
    // Dostęp z wielu korutyn (snooze, zaplanowanie, pumpLoop) — mapa współbieżna zamiast HashMap.
    private val reminders = java.util.concurrent.ConcurrentHashMap<String, Job>()
    private var started = false

    val voice: VoiceController = VoiceController(sessionId, { outbound.trySend(it) }, sink)

    val queue: OutgoingSmsQueue = OutgoingSmsQueue(
        gateway = smsGateway,
        store = smsStore,
        settings = { settings().smsPolicy() },
        clock = clock,
        listener = { item, previous -> onQueueChanged(item, previous) },
    )

    @Synchronized
    fun start() {
        if (started) return
        started = true
        scope.launch { for (envelope in outbound) repository.sendEnvelope(envelope) }
        scope.launch { repository.events.filterIsInstance<CoreEvent.Typed>().collect { handle(it) } }
        scope.launch { pumpLoop() }
        log.record(ActionKind.SYSTEM, "Uruchomiono obsługę urządzenia")
    }

    // --- Polecenia z rdzenia -------------------------------------------------------------------------------

    fun handle(event: CoreEvent.Typed) {
        val command = DeviceCodec.decode(event).getOrElse {
            log.record(ActionKind.SYSTEM, "Nie odczytano zdarzenia ${event.type}", result = ActionResult.FAILED)
            return
        }
        handleCommand(command)
    }

    fun handleCommand(command: DeviceCommand) {
        when (command) {
            is DeviceCommand.Transcript -> {
                voice.onTranscript(command.value)
                if (command.value.isFinal) log.record(ActionKind.VOICE, "Rozpoznano wypowiedź", "${command.value.text.length} znaków")
            }
            is DeviceCommand.TtsChunk -> voice.onTtsChunk(command.value)
            is DeviceCommand.TtsEnd -> voice.onTtsEnd(command.value)
            is DeviceCommand.SendSms -> queue.submit(command.value)
            is DeviceCommand.CancelSms -> cancelSms(command.value.commandId, "Cofnięte przez rdzeń.")
        }
    }

    // --- SMS -----------------------------------------------------------------------------------------------

    /** Zatwierdzenie projektu (UI wywołuje po potwierdzeniu biometrycznym). */
    fun approveSms(commandId: String) {
        queue.approve(commandId)
    }

    fun cancelSms(commandId: String, reason: String? = null) {
        queue.cancel(commandId, reason)
    }

    private fun onQueueChanged(item: OutgoingSms, previous: OutState?) {
        if (previous == item.state) return
        // Rdzeń zna tylko stany kontraktu; SENDING ma na łączu stan „scheduled”, więc przejście SCHEDULED → SENDING nie jest raportowane.
        if (item.state.wire != previous?.wire) send(
            DeviceCodec.smsSendResult(
                sessionId,
                CoreSmsResult(
                    commandId = item.commandId,
                    state = item.state.wire,
                    reason = item.reason,
                    sendAt = item.sendAt?.let { Instant.ofEpochMilli(it).toString() },
                ),
            ),
        )
        val delivery = delivery(NotificationClass.IMPORTANT)
        val who = item.contactName ?: item.to
        when (item.state) {
            OutState.PENDING_APPROVAL -> {
                log.record(ActionKind.SMS_OUT, "Projekt SMS do $who czeka na zatwierdzenie", item.body, ActionResult.PENDING)
                notifier.smsPendingApproval(item, delivery)
            }
            OutState.SCHEDULED -> {
                val seconds = (((item.sendAt ?: clock()) - clock()) / 1000).toInt().coerceAtLeast(0)
                log.record(ActionKind.SMS_OUT, "SMS do $who zaplanowany za $seconds s", item.body, ActionResult.PENDING)
                notifier.smsScheduled(item, seconds, delivery)
            }
            OutState.SENDING -> {
                // Wysyłka już trwa, więc cofnięcie nie jest możliwe: powiadomienie z przyciskiem „Cofnij” znika.
                log.record(ActionKind.SMS_OUT, "Wysyłanie SMS do $who", item.body, ActionResult.PENDING)
                notifier.cancelSms(item.commandId)
            }
            OutState.SENT -> {
                log.record(ActionKind.SMS_OUT, "Wysłano SMS do $who", item.body)
                notifier.cancelSms(item.commandId)
                notifier.smsFinal(item, Delivery.SILENT)
            }
            OutState.FAILED -> {
                log.record(ActionKind.SMS_OUT, "Nie wysłano SMS do $who", item.reason, ActionResult.FAILED)
                notifier.cancelSms(item.commandId)
                notifier.smsFinal(item, delivery)
            }
            OutState.REFUSED -> log.record(ActionKind.SMS_OUT, "Odmowa wysyłki SMS do $who", item.reason, ActionResult.REFUSED)
            OutState.CANCELLED, OutState.EXPIRED -> {
                log.record(ActionKind.SMS_OUT, "Anulowano SMS do $who", item.reason, ActionResult.CANCELLED)
                notifier.cancelSms(item.commandId)
            }
        }
        kick.trySend(Unit)
    }

    /** Odbiór SMS: kody jednorazowe i hasła zostają na telefonie (treść nie jest wysyłana ani zapisywana). */
    fun onSmsReceived(from: String, body: String, receivedAtMs: Long) {
        val sensitive = SensitiveSmsFilter.isSensitive(body)
        val id = UUID.randomUUID().toString()
        // phone.event: kody jednorazowe i hasła nie opuszczają telefonu (treść pusta, gdy filtr je wykrył).
        postPhoneEvent(
            PhoneEventIn(
                externalId = id,
                kind = "sms",
                peer = from,
                text = if (sensitive) null else body,
                occurredAt = Instant.ofEpochMilli(receivedAtMs).toString(),
            ),
        )
        log.record(
            ActionKind.SMS_IN,
            "Odebrano SMS od $from",
            if (sensitive) "Wykryto kod lub hasło — treść pozostała na telefonie." else "${body.length} znaków przekazane do rdzenia.",
        )
    }

    // --- Połączenia ----------------------------------------------------------------------------------------

    fun onMissedCall(record: MissedCallRecord) {
        val call = tracker.record(record) { Instant.ofEpochMilli(it).toString() }
        val s = settings()
        postPhoneEvent(
            PhoneEventIn(
                externalId = call.id,
                kind = "missed_call",
                peer = call.number,
                peerName = call.contactName,
                occurredAt = call.at,
            ),
        )
        log.record(ActionKind.CALL, "Nieodebrane połączenie: ${call.contactName ?: call.number}", "Próby: ${call.attempts}")
        notifier.missedCall(call, s.missedCallReminderMinutes, delivery(NotificationClass.URGENT))
        scheduleReminder(call, s.missedCallReminderMinutes)
    }

    fun snoozeMissedCall(id: String, minutes: Int) {
        notifier.cancelMissedCall(id)
        reminders.remove(id)?.cancel()
        log.record(ActionKind.CALL, "Przypomnienie o połączeniu odłożone", "Za $minutes min")
        reminders[id] = scope.launch {
            delay(minutes * 60_000L)
            remind(id, null)
        }
    }

    private fun scheduleReminder(call: CallMissed, minutes: Int) {
        if (minutes <= 0) return
        reminders.remove(call.id)?.cancel()
        reminders[call.id] = scope.launch {
            delay(minutes * 60_000L)
            remind(call.id, call)
        }
    }

    private fun remind(id: String, call: CallMissed?) {
        reminders.remove(id)
        val s = settings()
        val quiet = NotificationRouting.isQuiet(s.quiet(), localTime(), clock())
        val text = reminderText(call?.contactName, call?.number ?: "numeru bez nazwy")
        if (s.speakReminders && !quiet) {
            val spoken = speaker.speak(text)
            log.record(ActionKind.CALL, "Przypomnienie głosowe o nieodebranym połączeniu", text, if (spoken) ActionResult.OK else ActionResult.FAILED)
        } else {
            log.record(ActionKind.CALL, "Przypomnienie o połączeniu pominięte", if (quiet) "Cisza lub „nie przeszkadzać”." else "Głos wyłączony.", ActionResult.CANCELLED)
        }
    }

    // --- Wspólne -------------------------------------------------------------------------------------------

    fun delivery(clazz: NotificationClass): Delivery =
        NotificationRouting.deliveryFor(clazz, settings().quiet(), localTime(), clock())

    private fun send(envelope: Envelope) {
        outbound.trySend(envelope)
    }

    /** Wysyła zdarzenie telefonu do rdzenia (phone.event) w tle; błąd trafia do dziennika, bez wywracania. */
    private fun postPhoneEvent(event: PhoneEventIn) {
        scope.launch {
            val ok = runCatching { phoneEvents.post(listOf(event)) }.getOrDefault(false)
            if (!ok) log.record(ActionKind.SYSTEM, "Nie zgłoszono zdarzenia telefonu (${event.kind})", result = ActionResult.FAILED)
        }
    }

    /** Jedna iteracja pętli kolejki (testy wywołują bez czekania). */
    suspend fun processNow(): Int = queue.processDue()

    private suspend fun pumpLoop() {
        while (true) {
            queue.processDue()
            val next = queue.nextDueAt()
            val wait = ((next?.minus(clock())) ?: IDLE_WAIT_MS).coerceIn(MIN_WAIT_MS, IDLE_WAIT_MS)
            withTimeoutOrNull(wait) { kick.receive() }
        }
    }

    private companion object {
        const val MIN_WAIT_MS = 250L
        const val IDLE_WAIT_MS = 30_000L
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
