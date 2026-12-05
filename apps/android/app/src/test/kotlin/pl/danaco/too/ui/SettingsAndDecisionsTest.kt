// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/test/kotlin/pl/danaco/too/ui/SettingsAndDecisionsTest.kt
// Responsibility:   Implements SettingsAndDecisionsTest.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui

import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import pl.danaco.too.contract.AutonomyLevel
import pl.danaco.too.contract.OrderState
import pl.danaco.too.data.DecisionExport
import pl.danaco.too.data.FakeCoreRepository
import pl.danaco.too.data.InMemorySettingsStore
import pl.danaco.too.data.SampleData
import pl.danaco.too.data.SwitchableCoreRepository
import pl.danaco.too.domain.AppSettings
import pl.danaco.too.domain.MemoryKind
import pl.danaco.too.domain.isValidCoreUrl
import pl.danaco.too.notify.FakeSessionNotifier
import pl.danaco.too.ui.decisions.DecisionsMessage
import pl.danaco.too.ui.decisions.DecisionsUiState
import pl.danaco.too.ui.decisions.DecisionsViewModel
import pl.danaco.too.ui.memory.MemoryUiState
import pl.danaco.too.ui.memory.MemoryViewModel
import pl.danaco.too.ui.settings.SettingsViewModel

@OptIn(ExperimentalCoroutinesApi::class)
class SettingsAndDecisionsTest {
    private val dispatcher = UnconfinedTestDispatcher()

    @BeforeTest
    fun setUp() = Dispatchers.setMain(dispatcher)

    @AfterTest
    fun tearDown() = Dispatchers.resetMain()

    @Test
    fun defaultAutonomyIsFirstLevel() {
        assertEquals(AutonomyLevel.APPROVE, AppSettings().autonomy)
        assertEquals(1, AppSettings().autonomy.value)
        assertEquals(AppSettings.DEFAULT_CORE_URL, AppSettings().coreUrl)
    }

    @Test
    fun coreAddressValidation() {
        assertTrue(isValidCoreUrl("https://too.danaco-group.pl"))
        assertTrue(isValidCoreUrl("  http://10.0.2.2:18481/ "))
        assertFalse(isValidCoreUrl("too.danaco-group.pl"))
        assertFalse(isValidCoreUrl("ftp://host"))
        assertFalse(isValidCoreUrl("https://"))
        assertFalse(isValidCoreUrl("https://uzytkownik:haslo@host"))
        assertFalse(isValidCoreUrl(""))
    }

    @Test
    fun addressSaveTrimsWhitespaceAndSlash() {
        val store = InMemorySettingsStore()
        val vm = SettingsViewModel(store)
        vm.onUrlChange("  http://10.0.2.2:18481/ ")
        assertTrue(vm.state.value.urlDirty)
        vm.saveUrl()
        assertEquals("http://10.0.2.2:18481", store.settings.value.coreUrl)
        assertFalse(vm.state.value.urlInvalid)
    }

    @Test
    fun badAddressIsNotSaved() {
        val store = InMemorySettingsStore()
        val vm = SettingsViewModel(store)
        vm.onUrlChange("to-no-address")
        vm.saveUrl()
        assertTrue(vm.state.value.urlInvalid)
        assertEquals(AppSettings.DEFAULT_CORE_URL, store.settings.value.coreUrl)
    }

    @Test
    fun levelsZeroToTwoAreAppliedLevelThreeRequiresConfirmation() {
        val store = InMemorySettingsStore()
        val vm = SettingsViewModel(store)
        vm.selectAutonomy(AutonomyLevel.RULES)
        assertEquals(AutonomyLevel.RULES, store.settings.value.autonomy)
        vm.selectAutonomy(AutonomyLevel.OFF)
        assertEquals(AutonomyLevel.OFF, store.settings.value.autonomy)

        vm.selectAutonomy(AutonomyLevel.FULL)
        assertEquals(AutonomyLevel.OFF, store.settings.value.autonomy) // bez zmiany
        assertTrue(vm.state.value.criticalConfirmationNeeded)
        vm.dismissCriticalConfirmation()
        assertFalse(vm.state.value.criticalConfirmationNeeded)
        assertEquals(AutonomyLevel.OFF, vm.state.value.saved.autonomy)
    }

    @Test
    fun stubSwitchChangesSettings() {
        val store = InMemorySettingsStore()
        val vm = SettingsViewModel(store)
        vm.setMockCore(true)
        assertTrue(vm.state.value.saved.useMockCore)
    }

    @Test
    fun decisionsExportIsParsed() {
        val text = """
            {"decisions":[
              {"id":"d1","title":"Wybór bazy","summary":"Dwie opcje.","state":"awaiting_decision",
               "options":[{"label":"Jedna baza","note":"0 zł"},{"label":"Osobny magazyn"}]},
              {"id":"d2","title":"Wydanie","unknown":1}
            ]}
        """.trimIndent()
        val list = DecisionExport.parse(text).getOrThrow()
        assertEquals(2, list.size)
        assertEquals(OrderState.AWAITING_DECISION, list[0].state)
        assertEquals(listOf("Jedna baza", "Osobny magazyn"), list[0].options.map { it.label })
        assertEquals("", list[0].options[1].note)
        assertEquals(OrderState.AWAITING_DECISION, list[1].state)
        assertTrue(DecisionExport.parse("""{"decisions":[]}""").getOrThrow().isEmpty())
    }

    @Test
    fun corruptedDecisionsExportIsError() {
        assertTrue(DecisionExport.parse("nie json").isFailure)
        assertTrue(DecisionExport.parse("""{"decisions":[{"id":"","title":"x"}]}""").isFailure)
        assertTrue(DecisionExport.parse("""{"decisions":[{"id":"d","title":"x","state":"dziwny"}]}""").isFailure)
    }

    @Test
    fun decisionsScreenLoadsListAndShowsNotification() {
        val notifier = FakeSessionNotifier()
        val repo = FakeCoreRepository(CoroutineScope(dispatcher), chunkDelayMs = 0)
        val vm = DecisionsViewModel(repo, notifier)
        val ready = assertIs<DecisionsUiState.Ready>(vm.state.value)
        assertEquals(SampleData.decisions.size, ready.items.size)

        val got = mutableListOf<DecisionsMessage>()
        val job = CoroutineScope(dispatcher).launch { vm.messages.toList(got) }
        vm.showInSession(ready.items.first())
        assertEquals(listOf(ready.items.first()), notifier.shown)
        assertEquals(listOf<DecisionsMessage>(DecisionsMessage.Shown), got)

        notifier.permitted = false
        vm.showInSession(ready.items[1])
        assertIs<DecisionsMessage.NeedsPermission>(got.last())
        vm.permissionDenied()
        assertEquals(DecisionsMessage.PermissionDenied, got.last())
        job.cancel()
    }

    @Test
    fun memoryFiltersByTabs() {
        val vm = MemoryViewModel(FakeCoreRepository(CoroutineScope(dispatcher), chunkDelayMs = 0))
        val ready = assertIs<MemoryUiState.Ready>(vm.state.value)
        assertEquals(MemoryKind.SHORT, ready.tab)
        assertEquals(2, ready.visible.size)
        vm.selectTab(MemoryKind.PROCESS)
        assertEquals(listOf("Wydanie zmiany"), (vm.state.value as MemoryUiState.Ready).visible.map { it.title })
    }

    @Test
    fun repositorySwitchesAfterSettingsChange() {
        val store = InMemorySettingsStore(AppSettings(useMockCore = true))
        val created = mutableListOf<String>()
        var closed = 0
        val repo = SwitchableCoreRepository(store, CoroutineScope(dispatcher)) { settings ->
            created += settings.coreUrl
            object : pl.danaco.too.domain.ManagedCoreRepository by FakeCoreRepository(CoroutineScope(dispatcher), 0) {
                override fun close() {
                    closed++
                }
            }
        }
        assertEquals(1, created.size)
        store.update { it.copy(autonomy = AutonomyLevel.RULES) } // nie dotyczy rdzenia
        assertEquals(1, created.size)
        store.update { it.copy(coreUrl = "https://inny.example.pl") }
        assertEquals(listOf(AppSettings.DEFAULT_CORE_URL, "https://inny.example.pl"), created)
        assertEquals(1, closed)
        repo.close()
        assertEquals(2, closed)
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
