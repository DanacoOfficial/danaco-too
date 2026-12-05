// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/TooApp.kt
// Responsibility:   Implements TooApp.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui

import androidx.activity.compose.BackHandler
import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import pl.danaco.too.AppContainer
import pl.danaco.too.MainActivity
import pl.danaco.too.R
import pl.danaco.too.ui.device.ActionLogScreen
import pl.danaco.too.ui.device.CarModeScreen
import pl.danaco.too.ui.device.NotificationSettingsScreen
import pl.danaco.too.ui.device.SecurityScreen
import pl.danaco.too.ui.device.SmsQueueScreen
import pl.danaco.too.ui.settings.SettingsRoute
import pl.danaco.too.ui.settings.SettingsViewModel
import pl.danaco.too.ui.theme.LocalTooColors
import pl.danaco.too.ui.too.AccessScreen
import pl.danaco.too.ui.too.AssistantScreen
import pl.danaco.too.ui.too.AssistantWizard
import pl.danaco.too.ui.too.ConversationScreen
import pl.danaco.too.ui.too.DayScreen
import pl.danaco.too.ui.too.HistoryScreen
import pl.danaco.too.ui.too.MemoryScreen
import pl.danaco.too.ui.too.MoreScreen
import pl.danaco.too.ui.too.MoreTarget
import pl.danaco.too.ui.too.PairingScreen
import pl.danaco.too.ui.too.ScreenTransition

/** Cele dolnego paska (jak nawigacja dolna klienta web: Rozmowa, Kontekst/Dzień, Pamięć, Więcej). */
enum class Destination(val label: String, @DrawableRes val icon: Int, val tag: String, val key: String) {
    Chat("Rozmowa", R.drawable.ic_chat, "navigation_conversation", MainActivity.SCREEN_CHAT),
    Day("Dzień", R.drawable.ic_decisions, "navigation_day", MainActivity.SCREEN_DAY),
    Memory("Pamięć", R.drawable.ic_memory, "navigation_memory", MainActivity.SCREEN_MEMORY),
    More("Więcej", R.drawable.ic_settings, "navigation_more", MainActivity.SCREEN_MORE),
}

@OptIn(ExperimentalLayoutApi::class, androidx.compose.ui.ExperimentalComposeUiApi::class)
@Composable
fun TooApp(container: AppContainer, requestedScreen: String? = null, focusInput: Boolean = false, onRequestHandled: () -> Unit = {}) {
    val session = container.session
    val device by session.device.collectAsStateWithLifecycle()
    val notice by session.pairingNotice.collectAsStateWithLifecycle()
    val c = LocalTooColors.current

    if (device == null) {
        Box(Modifier.fillMaxSize().semantics { testTagsAsResourceId = true }) { PairingScreen(session, notice) }
        return
    }

    // Kreator „Too jako asystent” raz po sparowaniu (rola asystenta, mikrofon, nakładka, praca w tle).
    val assistant by container.assistant.state.collectAsStateWithLifecycle()
    if (!assistant.wizardShown) {
        Box(Modifier.fillMaxSize().semantics { testTagsAsResourceId = true }) {
            AssistantWizard(container) { container.assistant.change { it.copy(wizardShown = true) } }
        }
        return
    }

    var destination by rememberSaveable { mutableStateOf(Destination.Chat) }
    var more by rememberSaveable { mutableStateOf<MoreTarget?>(null) }
    var focus by remember { mutableStateOf(false) }
    val snackbar = remember { SnackbarHostState() }
    val imeVisible = WindowInsets.isImeVisible

    LaunchedEffect(requestedScreen) {
        if (requestedScreen != null) {
            Destination.entries.firstOrNull { it.key == requestedScreen }?.let { destination = it; more = null }
            when (requestedScreen) {
                MainActivity.SCREEN_ASSISTANT -> { destination = Destination.More; more = MoreTarget.Assistant }
                "sms" -> { destination = Destination.More; more = MoreTarget.Sms }
                "log" -> { destination = Destination.More; more = MoreTarget.Log }
            }
            focus = focusInput
            onRequestHandled()
        }
    }
    LaunchedEffect(Unit) { session.messages.collect { snackbar.showSnackbar(it) } }

    BackHandler(enabled = more != null) { more = null }
    BackHandler(enabled = more == null && destination != Destination.Chat) { destination = Destination.Chat }

    Scaffold(
        modifier = Modifier.semantics { testTagsAsResourceId = true },
        containerColor = c.background,
        snackbarHost = { SnackbarHost(snackbar) },
        bottomBar = {
            if (!imeVisible && more == null) {
                NavigationBar(containerColor = c.surface) {
                    Destination.entries.forEach { item ->
                        NavigationBarItem(
                            selected = destination == item,
                            onClick = { destination = item; more = null },
                            icon = { Icon(painterResource(item.icon), contentDescription = null) },
                            label = { Text(item.label) },
                            colors = NavigationBarItemDefaults.colors(indicatorColor = c.accentBackground),
                            modifier = Modifier.testTag(item.tag),
                        )
                    }
                }
            }
        },
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding()) {
            val close = { more = null }
            // Przejście między ekranami (Motion.kt): przenikanie z przesunięciem; przy ograniczonym ruchu bez animacji.
            ScreenTransition(more to destination) { (target, screen) ->
            if (target != null) {
                when (target) {
                    MoreTarget.Access -> AccessScreen(session, container.guard, close)
                    MoreTarget.History -> HistoryScreen(session, close) { more = null; destination = Destination.Chat }
                    MoreTarget.Car -> CarModeScreen(container, close)
                    MoreTarget.Sms -> SmsQueueScreen(container, close)
                    MoreTarget.Log -> ActionLogScreen(container, close)
                    MoreTarget.Notifications -> NotificationSettingsScreen(container, close)
                    MoreTarget.Security -> SecurityScreen(container, close)
                    MoreTarget.Assistant -> AssistantScreen(container, close)
                    MoreTarget.PhoneSettings -> {
                        val vm: SettingsViewModel = viewModel(factory = viewModelFactory { initializer { SettingsViewModel(container.settings) } })
                        val state by vm.state.collectAsStateWithLifecycle()
                        SettingsRoute(state = state, viewModel = vm, onOpen = { sub ->
                            more = when (sub) {
                                SubScreen.Car -> MoreTarget.Car
                                SubScreen.Sms -> MoreTarget.Sms
                                SubScreen.Log -> MoreTarget.Log
                                SubScreen.Notifications -> MoreTarget.Notifications
                                SubScreen.Security -> MoreTarget.Security
                            }
                        }, guard = container.guard)
                    }
                }
            } else {
                when (screen) {
                    Destination.Chat -> ConversationScreen(session, focus) { more = MoreTarget.History }
                    Destination.Day -> DayScreen(session)
                    Destination.Memory -> MemoryScreen(session)
                    Destination.More -> MoreScreen(session) { more = it }
                }
            }
            }
        }
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
