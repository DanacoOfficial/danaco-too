package pl.danaco.too.ui

import androidx.activity.compose.BackHandler
import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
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
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import pl.danaco.too.ui.device.ActionLogScreen
import pl.danaco.too.ui.device.CarModeScreen
import pl.danaco.too.ui.device.NotificationSettingsScreen
import pl.danaco.too.ui.device.SecurityScreen
import pl.danaco.too.ui.device.SmsQueueScreen
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import pl.danaco.too.AppContainer
import pl.danaco.too.R
import pl.danaco.too.ui.chat.ChatRoute
import pl.danaco.too.ui.chat.ChatViewModel
import pl.danaco.too.ui.decisions.DecisionsRoute
import pl.danaco.too.ui.decisions.DecisionsViewModel
import pl.danaco.too.ui.memory.MemoryRoute
import pl.danaco.too.ui.memory.MemoryViewModel
import pl.danaco.too.ui.settings.SettingsRoute
import pl.danaco.too.ui.settings.SettingsViewModel

/** Cztery główne cele nawigacji dolnego paska (makiety too-01, too-04, too-07, too-11). */
enum class Destination(@StringRes val label: Int, @DrawableRes val icon: Int, val tag: String) {
    Chat(R.string.nav_chat, R.drawable.ic_chat, "nawigacja_rozmowa"),
    Memory(R.string.nav_memory, R.drawable.ic_memory, "nawigacja_pamiec"),
    Decisions(R.string.nav_decisions, R.drawable.ic_decisions, "nawigacja_decyzje"),
    Settings(R.string.nav_settings, R.drawable.ic_settings, "nawigacja_ustawienia"),
}

@OptIn(ExperimentalLayoutApi::class, androidx.compose.ui.ExperimentalComposeUiApi::class)
@Composable
fun TooApp(container: AppContainer, requestedScreen: String? = null, onRequestHandled: () -> Unit = {}) {
    var destination by rememberSaveable { mutableStateOf(Destination.Chat) }
    var subKey by rememberSaveable { mutableStateOf<String?>(null) }
    val sub = SubScreen.fromKey(subKey)
    val snackbar = remember { SnackbarHostState() }
    val imeVisible = WindowInsets.isImeVisible

    LaunchedEffect(requestedScreen) {
        SubScreen.fromKey(requestedScreen)?.let { subKey = it.key }
        if (requestedScreen != null) onRequestHandled()
    }

    BackHandler(enabled = sub != null) { subKey = null }
    BackHandler(enabled = sub == null && destination != Destination.Chat) { destination = Destination.Chat }

    Scaffold(
        modifier = Modifier.semantics { testTagsAsResourceId = true },
        snackbarHost = { SnackbarHost(snackbar) },
        bottomBar = {
            if (!imeVisible && sub == null) {
                NavigationBar {
                    Destination.entries.forEach { item ->
                        NavigationBarItem(
                            selected = destination == item,
                            onClick = { destination = item },
                            icon = { Icon(painterResource(item.icon), contentDescription = null) },
                            label = { Text(stringResource(item.label)) },
                            modifier = Modifier.testTag(item.tag),
                        )
                    }
                }
            }
        },
    ) { padding ->
        Box(
            Modifier
                .fillMaxSize()
                .padding(padding)
                .consumeWindowInsets(padding)
                .imePadding(),
        ) {
            val close = { subKey = null }
            if (sub != null) {
                when (sub) {
                    SubScreen.Car -> CarModeScreen(container, close)
                    SubScreen.Sms -> SmsQueueScreen(container, close)
                    SubScreen.Log -> ActionLogScreen(container, close)
                    SubScreen.Notifications -> NotificationSettingsScreen(container, close)
                    SubScreen.Security -> SecurityScreen(container, close)
                }
            } else when (destination) {
                Destination.Chat -> {
                    val vm: ChatViewModel = viewModel(factory = viewModelFactory { initializer { ChatViewModel(container.repository) } })
                    val state by vm.state.collectAsStateWithLifecycle()
                    ChatRoute(
                        state = state,
                        viewModel = vm,
                        voice = container.voice,
                        snackbar = snackbar,
                        onOpenCar = { subKey = SubScreen.Car.key },
                    )
                }
                Destination.Memory -> {
                    val vm: MemoryViewModel = viewModel(factory = viewModelFactory { initializer { MemoryViewModel(container.repository) } })
                    val state by vm.state.collectAsStateWithLifecycle()
                    MemoryRoute(state = state, onSelectTab = vm::selectTab, onRetry = vm::load)
                }
                Destination.Decisions -> {
                    val vm: DecisionsViewModel = viewModel(
                        factory = viewModelFactory { initializer { DecisionsViewModel(container.repository, container.notifier) } },
                    )
                    val state by vm.state.collectAsStateWithLifecycle()
                    DecisionsRoute(state = state, viewModel = vm, snackbar = snackbar)
                }
                Destination.Settings -> {
                    val vm: SettingsViewModel = viewModel(factory = viewModelFactory { initializer { SettingsViewModel(container.settings) } })
                    val state by vm.state.collectAsStateWithLifecycle()
                    SettingsRoute(state = state, viewModel = vm, onOpen = { subKey = it.key }, guard = container.guard)
                }
            }
        }
    }
}
