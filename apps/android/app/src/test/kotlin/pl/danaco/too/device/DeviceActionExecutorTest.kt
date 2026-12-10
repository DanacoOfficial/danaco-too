// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/test/kotlin/pl/danaco/too/device/DeviceActionExecutorTest.kt
// Responsibility:   Implements DeviceActionExecutorTest.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.device

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import pl.danaco.too.audit.ActionLog
import pl.danaco.too.audit.InMemoryActionLogStore
import pl.danaco.too.client.CoreEvent
import pl.danaco.too.contract.ContractEvents
import pl.danaco.too.contract.DeviceAction
import pl.danaco.too.data.FakeCoreRepository

@OptIn(ExperimentalCoroutinesApi::class)
class DeviceActionExecutorTest {

    private class FakeToolkit : DeviceToolkit {
        val sms = mutableListOf<Pair<String, String>>()
        val calls = mutableListOf<Pair<String, String?>>()
        override suspend fun smsSend(to: String, text: String): ToolResult {
            sms += to to text
            return ToolResult.OK
        }

        override suspend fun phoneCall(action: String, number: String?): ToolResult {
            calls += action to number
            return ToolResult.OK
        }
    }

    private fun request(id: String, tool: String, argsJson: String) = CoreEvent.ActionRequest(
        id,
        DeviceAction(actionId = id, tool = tool, args = Json.parseToJsonElement(argsJson)),
    )

    private fun harness(scope: kotlinx.coroutines.CoroutineScope, paired: Boolean = true): Triple<FakeCoreRepository, FakeToolkit, DeviceActionExecutor> {
        val repo = FakeCoreRepository(scope, chunkDelayMs = 0)
        val toolkit = FakeToolkit()
        val exec = DeviceActionExecutor(repo, "s", scope, toolkit, ActionLog(InMemoryActionLogStore(), { 0L }), paired = { paired })
            .also { it.start() }
        return Triple(repo, toolkit, exec)
    }

    @Test
    fun `sms send tool executes and replies with result`() = runTest {
        val (repo, toolkit, _) = harness(backgroundScope)
        runCurrent() // Kolektor zdarzeń wykonawcy subskrybuje strumień przed wstrzyknięciem polecenia.
        repo.inject(request("a1", "sms.send", """{"to":"+48500100200","text":"cześć"}"""))
        runCurrent()
        assertEquals(listOf("+48500100200" to "cześć"), toolkit.sms)
        val result = repo.sentEnvelopes.single { it.type == ContractEvents.DEVICE_ACTION_RESULT }
        assertEquals("a1", result.payload.jsonObject["actionId"]!!.jsonPrimitive.content)
        assertEquals("true", result.payload.jsonObject["ok"]!!.jsonPrimitive.content)
    }

    @Test
    fun `phone call dial dispatches to toolkit`() = runTest {
        val (repo, toolkit, _) = harness(backgroundScope)
        runCurrent() // Kolektor zdarzeń wykonawcy subskrybuje strumień przed wstrzyknięciem polecenia.
        repo.inject(request("a2", "phone.call", """{"action":"dial","number":"123"}"""))
        runCurrent()
        assertEquals(listOf<Pair<String, String?>>("dial" to "123"), toolkit.calls)
    }

    @Test
    fun `unknown tool returns error result`() = runTest {
        val (repo, _, _) = harness(backgroundScope)
        runCurrent() // Kolektor zdarzeń wykonawcy subskrybuje strumień przed wstrzyknięciem polecenia.
        repo.inject(request("a3", "nieznane.cos", "{}"))
        runCurrent()
        val result = repo.sentEnvelopes.single { it.type == ContractEvents.DEVICE_ACTION_RESULT }
        assertEquals("false", result.payload.jsonObject["ok"]!!.jsonPrimitive.content)
        assertTrue(result.payload.jsonObject["error"]!!.jsonPrimitive.content.contains("Nieznane narzędzie"))
    }

    @Test
    fun `unpaired device refuses action`() = runTest {
        val (repo, toolkit, _) = harness(backgroundScope, paired = false)
        runCurrent()
        repo.inject(request("a4", "sms.send", """{"to":"+48500100200","text":"x"}"""))
        runCurrent()
        assertTrue(toolkit.sms.isEmpty())
        val result = repo.sentEnvelopes.single { it.type == ContractEvents.DEVICE_ACTION_RESULT }
        assertEquals("false", result.payload.jsonObject["ok"]!!.jsonPrimitive.content)
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
