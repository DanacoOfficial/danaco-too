// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/too/AssistantScreen.kt
// Responsibility:   Implements AssistantScreen.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.too

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlin.math.roundToInt
import pl.danaco.too.AppContainer
import pl.danaco.too.assistant.Assistant
import pl.danaco.too.assistant.Battery
import pl.danaco.too.assistant.AssistantRole
import pl.danaco.too.assistant.Page
import pl.danaco.too.assistant.TooTileService
import pl.danaco.too.assistant.OverlayConsent
import pl.danaco.too.service.CoreConnectionService
import pl.danaco.too.text.Texts
import pl.danaco.too.ui.theme.LocalTooColors

/** Stan uprawnień i ustawień systemu potrzebnych asystentowi (odświeżany po powrocie na ekran). */
data class SystemState(
    val role: Boolean,
    val microphone: Boolean,
    val notifications: Boolean,
    val overlay: Boolean,
    val battery: Boolean,
) {
    companion object {
        fun readAloud(context: Context): SystemState = SystemState(
            role = AssistantRole.isHeld(context),
            microphone = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED,
            notifications = ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED,
            overlay = OverlayConsent.isGranted(context),
            battery = Battery.withoutOptimization(context),
        )
    }
}

/** Stan systemu odświeżany przy każdym wznowieniu ekranu (po powrocie z ustawień systemu). */
@Composable
private fun rememberSystemState(): Pair<SystemState, () -> Unit> {
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    var counter by remember { mutableIntStateOf(0) }
    DisposableEffect(owner) {
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_RESUME) counter++ }
        owner.lifecycle.addObserver(observer)
        onDispose { owner.lifecycle.removeObserver(observer) }
    }
    val state = remember(counter) { SystemState.readAloud(context) }
    return state to { counter++ }
}

/** Kroki kreatora i sekcje ekranu ustawień asystenta. */
enum class AssistantStep { ROLE, MICROPHONE, NOTIFICATIONS, OVERLAY, BATTERY }

/** Ekran „Asystent telefonu” (Więcej → Asystent telefonu). */
@Composable
fun AssistantScreen(container: AppContainer, onBack: () -> Unit) {
    val c = LocalTooColors.current
    BackHandler(onBack = onBack)
    val (state, refresh) = rememberSystemState()
    val settings by container.assistant.state.collectAsStateWithLifecycle()
    Column(Modifier.fillMaxSize().background(c.background).verticalScroll(rememberScrollState()).testTag("screen_assistant")) {
        Row(Modifier.padding(start = 4.dp, top = 8.dp)) { TextButton(onClick = onBack) { Text("← Wróć") } }
        ScreenHeader(Texts.t("settings.title"))
        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(Texts.t("settings.description"), color = c.text2, style = MaterialTheme.typography.bodyMedium)
            AssistantStep.entries.forEach { step -> Card { StepSection(step, state, settings, container, refresh) } }
            Card {
                Overline(Texts.t("settings.conversation.name"))
                SettingSwitch(Texts.t("settings.conversation.continuous"), Texts.t("settings.conversation.continuousDescription"), settings.continuousConversation, "switch_continuous_conversation") { v ->
                    container.assistant.change { it.copy(continuousConversation = v) }
                }
                HorizontalDivider(color = c.line)
                SettingSwitch(Texts.t("settings.conversation.interrupting"), Texts.t("settings.conversation.interruptingDescription"), settings.speechInterruption, "switch_interrupting") { v ->
                    container.assistant.change { it.copy(speechInterruption = v) }
                }
            }
            Card {
                Overline(Texts.t("settings.tile.name"))
                Text(Texts.t("settings.tile.description"), color = c.text2, fontSize = 13.sp)
                val context = LocalContext.current
                OutlinedButton(onClick = { TooTileService.ask(context) { } }, modifier = Modifier.testTag("button_tile")) {
                    Text(Texts.t("settings.tile.add"))
                }
            }
            Card(Modifier.padding(bottom = 24.dp)) {
                Overline(Texts.t("settings.volume.name"))
                Text(Texts.t("settings.volume.description"), color = c.text2, fontSize = 13.sp)
            }
        }
    }
}

/**
 * Kreator „Too jako asystent” — pokazywany raz po sparowaniu: rola asystenta, mikrofon, powiadomienia, zgoda na
 * nakładkę i praca w tle. Każdy krok można pominąć.
 */
@Composable
fun AssistantWizard(container: AppContainer, onEnd: () -> Unit) {
    val c = LocalTooColors.current
    val (state, refresh) = rememberSystemState()
    val settings by container.assistant.state.collectAsStateWithLifecycle()
    var index by rememberSaveable { mutableIntStateOf(0) }
    val steps = AssistantStep.entries
    val step = steps[index]
    val last = index == steps.lastIndex
    fun next() = if (last) onEnd() else index++
    Column(Modifier.fillMaxSize().background(c.background).verticalScroll(rememberScrollState()).padding(16.dp).testTag("wizard_assistant"), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Spacer(Modifier.padding(top = 24.dp))
        Text(Texts.t("wizard.title"), style = MaterialTheme.typography.headlineMedium, color = c.text)
        Text(Texts.t("wizard.intro"), color = c.text2, style = MaterialTheme.typography.bodyMedium)
        Text(Texts.t("wizard.step", "n" to index + 1, "total" to steps.size), color = c.text3, fontSize = 12.sp, modifier = Modifier.testTag("wizard_step"))
        Card { StepSection(step, state, settings, container, refresh) }
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = onEnd, modifier = Modifier.testTag("wizard_skip")) { Text(Texts.t("wizard.skip"), color = c.text2) }
            Spacer(Modifier.weight(1f))
            Button(onClick = { next() }, modifier = Modifier.testTag("wizard_next")) {
                Text(Texts.t(if (last) "wizard.ready" else "wizard.next"))
            }
        }
    }
}

@Composable
private fun ColumnScope.StepSection(step: AssistantStep, state: SystemState, u: Assistant, container: AppContainer, refresh: () -> Unit) {
    val context = LocalContext.current
    val consent = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { refresh() }
    when (step) {
        AssistantStep.ROLE -> {
            Overline(Texts.t("settings.role.name"))
            Text(Texts.t("settings.role.description"), color = LocalTooColors.current.text2, fontSize = 13.sp)
            if (state.role) {
                Badge(Texts.t("settings.role.set"), BadgeKind.Ok, Modifier.testTag("role_set"))
            } else {
                Text(Texts.t("settings.role.instruction"), color = LocalTooColors.current.text3, fontSize = 12.sp)
                Button(onClick = { AssistantRole.openSettings(context) }, modifier = Modifier.testTag("button_role")) {
                    Text(Texts.t("settings.role.set"))
                }
            }
        }
        AssistantStep.MICROPHONE -> Permission(
            Texts.t("settings.microphone.name"), Texts.t("settings.microphone.description"), state.microphone, "button_microphone",
        ) { consent.launch(Manifest.permission.RECORD_AUDIO) }
        AssistantStep.NOTIFICATIONS -> Permission(
            Texts.t("settings.notifications.name"), Texts.t("settings.notifications.description"), state.notifications, "button_notifications",
        ) { consent.launch(Manifest.permission.POST_NOTIFICATIONS) }
        AssistantStep.OVERLAY -> {
            Overline(Texts.t("settings.overlay.name"))
            Text(Texts.t("settings.overlay.description"), color = LocalTooColors.current.text2, fontSize = 13.sp)
            if (!state.overlay) {
                Text(Texts.t("settings.overlay.consent"), color = LocalTooColors.current.text, style = MaterialTheme.typography.titleSmall)
                Text(Texts.t("settings.overlay.consentDescription"), color = LocalTooColors.current.text3, fontSize = 12.sp)
                Button(onClick = { context.startActivity(OverlayConsent.intent(context)) }, modifier = Modifier.testTag("button_overlay_consent")) {
                    Text(Texts.t("settings.allow"))
                }
            } else {
                Badge(Texts.t("settings.allowed"), BadgeKind.Ok)
            }
            SettingSwitch(Texts.t("settings.overlay.enable"), null, u.overlay && state.overlay, "switch_overlay", enabled = state.overlay) { v ->
                container.assistant.change { it.copy(overlay = v) }
                CoreConnectionService.sync(context, CoreConnectionService.required(context), CoreConnectionService.ACTION_OVERLAY)
            }
            if (u.overlay && state.overlay) OverlaySettings(u, container)
        }
        AssistantStep.BATTERY -> {
            Overline(Texts.t("settings.battery.name"))
            Text(Texts.t("settings.battery.description"), color = LocalTooColors.current.text2, fontSize = 13.sp)
            if (state.battery) {
                Badge(Texts.t("settings.battery.disabled"), BadgeKind.Ok, Modifier.testTag("battery_without_optimization"))
            } else {
                Button(onClick = { runCatching { context.startActivity(Battery.intent(context)) } }, modifier = Modifier.testTag("button_battery")) {
                    Text(Texts.t("settings.battery.disable"))
                }
            }
        }
    }
}

@Composable
private fun OverlaySettings(u: Assistant, container: AppContainer) {
    val c = LocalTooColors.current
    Text(Texts.t("settings.overlay.side"), color = c.text, style = MaterialTheme.typography.titleSmall)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FilterChip(selected = u.page == Page.LEFT, onClick = { container.assistant.change { it.copy(page = Page.LEFT) } }, label = { Text(Texts.t("settings.overlay.left")) }, modifier = Modifier.testTag("overlay_left"))
        FilterChip(selected = u.page == Page.RIGHT, onClick = { container.assistant.change { it.copy(page = Page.RIGHT) } }, label = { Text(Texts.t("settings.overlay.right")) }, modifier = Modifier.testTag("overlay_right"))
    }
    LabeledSlider(Texts.t("settings.overlay.location"), u.location, 0, 100, "slider_location") { v -> container.assistant.change { it.copy(location = v) } }
    LabeledSlider(Texts.t("settings.overlay.visibility"), u.visibility, Assistant.MIN_VISIBILITY, 100, "slider_visibility") { v -> container.assistant.change { it.copy(visibility = v) } }
}

@Composable
private fun LabeledSlider(name: String, value: Int, start: Int, end: Int, tag: String, onChange: (Int) -> Unit) {
    val c = LocalTooColors.current
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(name, color = c.text2, fontSize = 13.sp, modifier = Modifier.weight(1f))
        Text(Texts.t("settings.overlay.percent", "n" to value), color = c.text3, fontSize = 12.sp)
    }
    Slider(
        value = value.toFloat(),
        onValueChange = { onChange(it.roundToInt()) },
        valueRange = start.toFloat()..end.toFloat(),
        modifier = Modifier.fillMaxWidth().testTag(tag),
    )
}

@Composable
private fun ColumnScope.Permission(name: String, description: String, granted: Boolean, tag: String, onAllow: () -> Unit) {
    val c = LocalTooColors.current
    Overline(name)
    Text(description, color = c.text2, fontSize = 13.sp)
    if (granted) {
        Badge(Texts.t("settings.allowed"), BadgeKind.Ok)
    } else {
        Button(onClick = onAllow, modifier = Modifier.testTag(tag)) { Text(Texts.t("settings.allow")) }
    }
}

@Composable
private fun SettingSwitch(name: String, description: String?, value: Boolean, tag: String, enabled: Boolean = true, onChange: (Boolean) -> Unit) {
    val c = LocalTooColors.current
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.weight(1f)) {
            Text(name, color = c.text, style = MaterialTheme.typography.titleSmall)
            if (description != null) Text(description, color = c.text3, fontSize = 12.sp)
        }
        Spacer(Modifier.width(8.dp))
        Switch(checked = value, onCheckedChange = onChange, enabled = enabled, modifier = Modifier.testTag(tag))
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
