// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/device/DeviceActionExecutor.kt
// Responsibility:   Implements DeviceActionExecutor.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.device

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.filterIsInstance
import kotlinx.coroutines.launch
import pl.danaco.too.audit.ActionKind
import pl.danaco.too.audit.ActionLog
import pl.danaco.too.audit.ActionResult
import pl.danaco.too.client.CoreEvent
import pl.danaco.too.client.EnvelopeCodec
import pl.danaco.too.contract.DeviceActionResult
import pl.danaco.too.domain.CoreRepository

/**
 * Wykonawca narzędzi urządzeń target=android (decyzja „Model wykonuje działania”, punkt „Wykonanie narzędzi”): odbiera koperty `device.action` z rdzenia, wykonuje
 * narzędzie przez [DeviceToolkit] i odsyła `device.action.result`. Rdzeń wysyła device.action WYŁĄCZNIE w turze
 * właściciela (ADR-15 pkt 5), więc jedyną bramką jest sparowanie urządzenia — model nic nie robi samodzielnie.
 * Każde działanie trafia do dziennika audytowego (ADR-15 pkt 4). Działania wykonują się szeregowo (jedna kolejka),
 * aby na przykład dwie zmiany ustawień nie wyścigowały.
 */
class DeviceActionExecutor(
    private val repository: CoreRepository,
    private val sessionId: String,
    private val scope: CoroutineScope,
    private val toolkit: DeviceToolkit,
    private val log: ActionLog,
    /** Prawda, gdy urządzenie jest sparowane (tura właściciela może do niego trafić). */
    private val paired: () -> Boolean,
) {
    private val queue = Channel<CoreEvent.ActionRequest>(Channel.UNLIMITED)
    private var started = false

    @Synchronized
    fun start() {
        if (started) return
        started = true
        scope.launch { repository.events.filterIsInstance<CoreEvent.ActionRequest>().collect { queue.send(it) } }
        scope.launch { for (request in queue) handle(request) }
    }

    private suspend fun handle(request: CoreEvent.ActionRequest) {
        val action = request.action
        if (!paired()) {
            reply(action.actionId, ToolResult.fail("Urządzenie nie jest sparowane."), action.tool)
            return
        }
        val result = runCatching { dispatch(action.tool, ToolArgs.of(action.args)) }
            .getOrElse { ToolResult.fail(it.message ?: "Błąd wykonania narzędzia.") }
        log.record(
            ActionKind.SYSTEM,
            "Narzędzie ${action.tool}",
            result.error,
            if (result.ok) ActionResult.OK else ActionResult.FAILED,
        )
        reply(action.actionId, result, action.tool)
    }

    /** Mapowanie nazwy narzędzia (rejestr kontraktu, sekcja tools) na metodę zestawu. */
    suspend fun dispatch(tool: String, args: ToolArgs): ToolResult = when (tool) {
        "sms.send" -> toolkit.smsSend(args.req("to"), args.req("text"))
        "phone.call" -> toolkit.phoneCall(args.req("action"), args.str("number"))
        "notification.reply" -> toolkit.notificationReply(args.req("key"), args.req("text"))
        "alarm.set" -> toolkit.setAlarm(args.int("hour") ?: 0, args.int("minute") ?: 0, args.str("label"))
        "timer.set" -> toolkit.setTimer(args.int("seconds") ?: return ToolResult.fail("Brak „seconds”."), args.str("label"))
        "app.launch" -> toolkit.launchApp(args.req("app"))
        "settings.set" -> toolkit.setting(args.req("name"), args.str("value"))
        "contacts.add", "contacts.find" -> toolkit.contact(tool.substringAfter('.'), args)
        "accessibility.action" -> toolkit.accessibility(args.req("action"), args)
        else -> ToolResult.fail("Nieznane narzędzie urządzenia: $tool")
    }

    private suspend fun reply(actionId: String, result: ToolResult, tool: String) {
        repository.sendEnvelope(
            EnvelopeCodec.deviceActionResult(
                sessionId,
                DeviceActionResult(actionId = actionId, ok = result.ok, result = result.result, error = result.error),
            ),
        )
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
