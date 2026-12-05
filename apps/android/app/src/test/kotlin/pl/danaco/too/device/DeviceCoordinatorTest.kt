// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/test/kotlin/pl/danaco/too/device/DeviceCoordinatorTest.kt
// Responsibility:   Implements DeviceCoordinatorTest.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.device

import java.time.LocalTime
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import pl.danaco.too.audit.ActionKind
import pl.danaco.too.audit.ActionLog
import pl.danaco.too.audit.InMemoryActionLogStore
import pl.danaco.too.calls.MissedCallRecord
import pl.danaco.too.client.CoreEvent
import pl.danaco.too.client.DeviceCodec
import pl.danaco.too.client.DeviceEvents
import pl.danaco.too.client.SmsSend
import pl.danaco.too.contract.AutonomyLevel
import pl.danaco.too.data.FakeCoreRepository
import pl.danaco.too.domain.AppSettings
import pl.danaco.too.messaging.InMemoryOutgoingSmsStore
import pl.danaco.too.messaging.OutState
import pl.danaco.too.notify.FakeDeviceNotifier
import pl.danaco.too.notify.FakeLocalSpeaker
import pl.danaco.too.voice.PcmSink

@OptIn(ExperimentalCoroutinesApi::class)
class DeviceCoordinatorTest {
    private class Harness(scope: TestScope) {
        var settings = AppSettings(autonomy = AutonomyLevel.APPROVE, useMockCore = true)
        var now = 1_000_000L
        var time: LocalTime = LocalTime.of(12, 0)
        val repo = FakeCoreRepository(scope.backgroundScope, chunkDelayMs = 0)
        val gateway = FakeSmsGateway()
        val notifier = FakeDeviceNotifier()
        val speaker = FakeLocalSpeaker()
        val log = ActionLog(InMemoryActionLogStore(), { now })
        val phoneEvents = mutableListOf<pl.danaco.too.contract.PhoneEventIn>()
        val coordinator = DeviceCoordinator(
            repository = repo,
            sessionId = "s",
            scope = scope.backgroundScope,
            log = log,
            smsGateway = gateway,
            smsStore = InMemoryOutgoingSmsStore(),
            sink = object : PcmSink {
                override fun write(pcm: ByteArray, sampleRate: Int) = Unit

                override fun stop() = Unit
            },
            notifier = notifier,
            speaker = speaker,
            settings = { settings },
            phoneEvents = { events -> phoneEvents += events; true },
            clock = { now },
            localTime = { time },
        ).also { it.start() }

        fun types() = repo.sentEnvelopes.map { it.type }
    }

    private fun sendCommand(level: Int, category: String = "personal_family") = CoreEvent.Typed(
        "e1",
        DeviceEvents.SMS_SEND,
        kotlinx.serialization.json.Json.parseToJsonElement(
            """{"commandId":"c1","to":"+48500100200","body":"Będę za 10 minut.","category":"$category","level":$level}""",
        ),
    )

    @Test
    fun `sms with a one time code is filtered on the phone and its body is not forwarded`() = runTest {
        val h = Harness(this)
        h.coordinator.onSmsReceived("Bank", "Twój kod weryfikacyjny to 482913", 5_000)
        advanceTimeBy(10)
        val event = h.phoneEvents.single { it.kind == "sms" }
        assertEquals(null, event.text)
        assertTrue(h.log.entries.value.none { it.detail?.contains("482913") == true || it.title.contains("482913") })
    }

    @Test
    fun `ordinary sms is forwarded with its text and logged without it`() = runTest {
        val h = Harness(this)
        h.coordinator.onSmsReceived("+48500100200", "Spotkanie jutro o 10", 5_000)
        advanceTimeBy(10)
        val event = h.phoneEvents.single { it.kind == "sms" }
        assertEquals("Spotkanie jutro o 10", event.text)
        assertTrue(h.log.entries.value.none { it.detail?.contains("Spotkanie") == true })
    }

    @Test
    fun `level 1 command waits for approval and reports pending to the core`() = runTest {
        val h = Harness(this)
        h.coordinator.handle(sendCommand(level = 1))
        advanceTimeBy(10)
        assertEquals(emptyList(), h.gateway.sent)
        val result = h.repo.sentEnvelopes.single { it.type == DeviceEvents.SMS_SEND_RESULT }
        assertEquals("pending_approval", result.payload.jsonObject["state"]!!.jsonPrimitive.content)
        assertTrue(h.notifier.events.any { it.startsWith("pending:c1") })
        assertEquals(ActionKind.SMS_OUT, h.log.entries.value.first().kind)
    }

    @Test
    fun `approved command is sent after the delay and reported as sent`() = runTest {
        val h = Harness(this)
        h.coordinator.handle(sendCommand(level = 1))
        h.coordinator.approveSms("c1")
        h.now += 10_001
        h.coordinator.processNow()
        advanceTimeBy(10)
        assertEquals(1, h.gateway.sent.size)
        val states = h.repo.sentEnvelopes.filter { it.type == DeviceEvents.SMS_SEND_RESULT }.map { it.payload.jsonObject["state"]!!.jsonPrimitive.content }
        assertEquals(listOf("pending_approval", "scheduled", "sent"), states)
        assertEquals(OutState.SENT, h.coordinator.queue.items.value.single().state)
    }

    @Test
    fun `disabled category is refused and reported without any send`() = runTest {
        val h = Harness(this)
        h.settings = h.settings.copy(autonomy = AutonomyLevel.RULES)
        h.coordinator.handle(sendCommand(level = 2, category = "finance"))
        h.now += 10 * 60_000
        h.coordinator.processNow()
        advanceTimeBy(10)
        assertEquals(emptyList(), h.gateway.sent)
        val result = h.repo.sentEnvelopes.single { it.type == DeviceEvents.SMS_SEND_RESULT }
        assertEquals("refused", result.payload.jsonObject["state"]!!.jsonPrimitive.content)
    }

    @Test
    fun `cancel command from the core withdraws a scheduled message`() = runTest {
        val h = Harness(this)
        h.settings = h.settings.copy(autonomy = AutonomyLevel.RULES)
        h.coordinator.handle(sendCommand(level = 2))
        h.coordinator.handle(CoreEvent.Typed("e2", DeviceEvents.SMS_CANCEL, kotlinx.serialization.json.Json.parseToJsonElement("""{"commandId":"c1"}""")))
        h.now += 200_000
        h.coordinator.processNow()
        assertEquals(emptyList(), h.gateway.sent)
        assertEquals(OutState.CANCELLED, h.coordinator.queue.items.value.single().state)
    }

    @Test
    fun `missed call is reported notified and reminded by voice after the configured time`() = runTest {
        val h = Harness(this)
        h.coordinator.onMissedCall(MissedCallRecord("+48221234567", "Kancelaria Orzeł", h.now))
        advanceTimeBy(10)
        assertTrue(h.phoneEvents.any { it.kind == "missed_call" })
        assertTrue(h.notifier.events.any { it.startsWith("missed:") && it.endsWith("SOUND_AND_VOICE") })
        assertEquals(emptyList(), h.speaker.spoken)
        advanceTimeBy(15 * 60_000L + 1)
        assertEquals(listOf("Masz nieodebrane połączenie od Kancelaria Orzeł. Oddzwonić?"), h.speaker.spoken)
    }

    @Test
    fun `voice reminder is skipped in quiet hours and when speech is off`() = runTest {
        val h = Harness(this)
        h.time = LocalTime.of(23, 0)
        h.coordinator.onMissedCall(MissedCallRecord("1", null, h.now))
        advanceTimeBy(16 * 60_000L)
        assertEquals(emptyList(), h.speaker.spoken)

        h.time = LocalTime.of(12, 0)
        h.settings = h.settings.copy(speakReminders = false)
        h.coordinator.onMissedCall(MissedCallRecord("2", null, h.now))
        advanceTimeBy(16 * 60_000L)
        assertEquals(emptyList(), h.speaker.spoken)
    }

    @Test
    fun `voice commands flow through the controller and the stub core answers`() = runTest {
        val h = Harness(this)
        val id = h.coordinator.voice.beginUtterance(speakReply = false)
        h.coordinator.voice.audio(byteArrayOf(1, 2))
        h.coordinator.voice.endUtterance()
        advanceTimeBy(10)
        assertEquals(listOf(DeviceEvents.VOICE_START, DeviceEvents.VOICE_AUDIO, DeviceEvents.VOICE_END), h.types())
        assertEquals(id, h.repo.sentEnvelopes.first().payload.jsonObject["utteranceId"]!!.jsonPrimitive.content)
        assertTrue(DeviceCodec.base64(byteArrayOf(1, 2)).isNotEmpty())
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
