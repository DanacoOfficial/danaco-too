// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.ui.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.material3.OutlinedButton
import kotlinx.coroutines.launch
import pl.danaco.too.security.CriticalActionGuard
import pl.danaco.too.security.GuardResult
import pl.danaco.too.ui.SubScreen
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.tooling.preview.Preview
import pl.danaco.too.BuildConfig
import pl.danaco.too.R
import pl.danaco.too.contract.AutonomyLevel
import pl.danaco.too.contract.CONTRACT_HASH
import pl.danaco.too.contract.CONTRACT_VERSION
import pl.danaco.too.designtokens.TooSize
import pl.danaco.too.designtokens.TooSpacing
import pl.danaco.too.domain.AppSettings
import pl.danaco.too.ui.theme.TooTheme
import pl.danaco.too.ui.theme.TooThemeAccess

@Composable
fun SettingsRoute(
    state: SettingsUiState,
    viewModel: SettingsViewModel,
    onOpen: (SubScreen) -> Unit = {},
    guard: CriticalActionGuard? = null,
) {
    val scope = rememberCoroutineScope()
    val title = stringResource(R.string.settings_autonomy_confirm_title)
    var message by remember { mutableStateOf<String?>(null) }
    SettingsScreen(
        state = state,
        onUrlChange = viewModel::onUrlChange,
        onSaveUrl = viewModel::saveUrl,
        onSelectAutonomy = { level ->
            // Podniesienie autonomii (poziom 2 i wyżej) jest działaniem krytycznym: najpierw biometria lub blokada ekranu.
            if (guard != null && level.value >= AutonomyLevel.RULES.value && level.value > state.saved.autonomy.value) {
                scope.launch {
                    when (val result = guard.confirm(title, "Poziom ${level.value}", level.value.toString().toByteArray())) {
                        is GuardResult.Confirmed -> viewModel.selectAutonomy(level)
                        GuardResult.Cancelled -> Unit
                        is GuardResult.Unavailable -> message = result.reason
                        is GuardResult.Failed -> message = result.reason
                    }
                }
            } else {
                viewModel.selectAutonomy(level)
            }
        },
        onDismissCritical = viewModel::dismissCriticalConfirmation,
        onMockChange = viewModel::setMockCore,
        onOpen = onOpen,
    )
    message?.let { text ->
        AlertDialog(
            onDismissRequest = { message = null },
            title = { Text(stringResource(R.string.sms_blocked_title)) },
            text = { Text(text) },
            confirmButton = { TextButton(onClick = { message = null }) { Text(stringResource(R.string.settings_critical_ok)) } },
        )
    }
}

private data class AutonomyOption(val level: AutonomyLevel, val title: Int, val description: Int)

private val autonomyOptions = listOf(
    AutonomyOption(AutonomyLevel.OFF, R.string.settings_autonomy_0, R.string.settings_autonomy_0_desc),
    AutonomyOption(AutonomyLevel.APPROVE, R.string.settings_autonomy_1, R.string.settings_autonomy_1_desc),
    AutonomyOption(AutonomyLevel.RULES, R.string.settings_autonomy_2, R.string.settings_autonomy_2_desc),
    AutonomyOption(AutonomyLevel.FULL, R.string.settings_autonomy_3, R.string.settings_autonomy_3_desc),
)

@Composable
fun SettingsScreen(
    state: SettingsUiState,
    onUrlChange: (String) -> Unit,
    onSaveUrl: () -> Unit,
    onSelectAutonomy: (AutonomyLevel) -> Unit,
    onDismissCritical: () -> Unit,
    onMockChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    onOpen: (SubScreen) -> Unit = {},
) {
    val colors = TooThemeAccess.colors
    Column(
        modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(TooSpacing.od4)
            .testTag("ekran_ustawien"),
    ) {
        Text(
            stringResource(R.string.settings_title),
            style = MaterialTheme.typography.headlineMedium,
            modifier = Modifier.semantics { heading() },
        )

        SectionTitle(R.string.settings_section_core)
        OutlinedTextField(
            value = state.urlInput,
            onValueChange = onUrlChange,
            label = { Text(stringResource(R.string.settings_core_url)) },
            isError = state.urlInvalid,
            supportingText = if (state.urlInvalid) {
                { Text(stringResource(R.string.settings_core_url_error)) }
            } else {
                null
            },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
            modifier = Modifier.fillMaxWidth().testTag("pole_adresu_rdzenia"),
        )
        Spacer(Modifier.height(TooSpacing.od2))
        Button(
            onClick = onSaveUrl,
            enabled = state.urlDirty,
            modifier = Modifier.defaultMinSize(minHeight = TooSize.dotykMin).testTag("przycisk_zapisz_adres"),
        ) { Text(stringResource(R.string.settings_core_url_save)) }

        SectionTitle(R.string.settings_section_autonomy)
        autonomyOptions.forEach { option ->
            val selected = state.saved.autonomy == option.level
            Row(
                Modifier
                    .fillMaxWidth()
                    .defaultMinSize(minHeight = TooSize.dotykMin + TooSpacing.od2)
                    .selectable(selected = selected, role = Role.RadioButton, onClick = { onSelectAutonomy(option.level) })
                    .testTag("autonomia_${option.level.value}")
                    .padding(vertical = TooSpacing.od1),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RadioButton(selected = selected, onClick = null)
                Column(Modifier.padding(start = TooSpacing.od3)) {
                    Text(stringResource(option.title), style = MaterialTheme.typography.titleSmall, color = colors.tekst)
                    Text(stringResource(option.description), style = MaterialTheme.typography.bodySmall, color = colors.tekst2)
                }
            }
        }

        SectionTitle(R.string.settings_section_phone)
        listOf(
            Triple(SubScreen.Car, R.string.settings_open_car, "otworz_samochod"),
            Triple(SubScreen.Sms, R.string.settings_open_sms, "otworz_sms"),
            Triple(SubScreen.Log, R.string.settings_open_log, "otworz_dziennik"),
            Triple(SubScreen.Notifications, R.string.settings_open_notifications, "otworz_powiadomienia"),
            Triple(SubScreen.Security, R.string.settings_open_security, "otworz_bezpieczenstwo"),
        ).forEach { (screen, label, tag) ->
            OutlinedButton(
                onClick = { onOpen(screen) },
                modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = TooSize.dotykMin).padding(vertical = TooSpacing.od1).testTag(tag),
            ) { Text(stringResource(label)) }
        }

        SectionTitle(R.string.settings_section_preview)
        Row(
            Modifier
                .fillMaxWidth()
                .defaultMinSize(minHeight = TooSize.dotykMin)
                .toggleable(value = state.saved.useMockCore, role = Role.Switch, onValueChange = onMockChange)
                .testTag("przelacznik_atrapa"),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(Modifier.weight(1f).padding(end = TooSpacing.od3)) {
                Text(stringResource(R.string.settings_mock_core), style = MaterialTheme.typography.titleSmall)
                Text(
                    stringResource(R.string.settings_mock_core_desc),
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.tekst2,
                )
            }
            Switch(checked = state.saved.useMockCore, onCheckedChange = null)
        }

        HorizontalDivider(Modifier.padding(vertical = TooSpacing.od4))
        Text(
            stringResource(R.string.settings_about_version, BuildConfig.VERSION_NAME),
            style = MaterialTheme.typography.bodySmall,
            color = colors.tekst3,
        )
        Text(
            stringResource(R.string.settings_about_contract, CONTRACT_VERSION, CONTRACT_HASH),
            style = MaterialTheme.typography.bodySmall,
            color = colors.tekst3,
        )
    }

    if (state.criticalConfirmationNeeded) {
        AlertDialog(
            onDismissRequest = onDismissCritical,
            title = { Text(stringResource(R.string.settings_critical_title)) },
            text = { Text(stringResource(R.string.settings_critical_text)) },
            confirmButton = {
                TextButton(
                    onClick = onDismissCritical,
                    modifier = Modifier.defaultMinSize(minHeight = TooSize.dotykMin),
                ) { Text(stringResource(R.string.settings_critical_ok)) }
            },
        )
    }
}

@Composable
private fun SectionTitle(text: Int) {
    Text(
        stringResource(text),
        style = MaterialTheme.typography.titleMedium,
        modifier = Modifier
            .padding(top = TooSpacing.od6, bottom = TooSpacing.od2)
            .semantics { heading() },
    )
}

@Preview(name = "Ustawienia — jasny", showBackground = true)
@Composable
private fun PreviewSettings() = TooTheme(darkTheme = false) {
    SettingsScreen(SettingsUiState(AppSettings(), AppSettings().coreUrl), {}, {}, {}, {}, {})
}

@Preview(name = "Ustawienia — ciemny", showBackground = true, backgroundColor = 0xFF0E1524)
@Composable
private fun PreviewSettingsDark() = TooTheme(darkTheme = true) {
    SettingsScreen(SettingsUiState(AppSettings(), AppSettings().coreUrl, criticalConfirmationNeeded = false), {}, {}, {}, {}, {})
}
