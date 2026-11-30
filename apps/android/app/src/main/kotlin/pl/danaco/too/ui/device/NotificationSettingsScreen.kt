// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.ui.device

import android.content.Intent
import android.provider.Settings
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import pl.danaco.too.AppContainer
import pl.danaco.too.R
import pl.danaco.too.designtokens.TooSize
import pl.danaco.too.designtokens.TooSpacing
import pl.danaco.too.service.CoreConnectionService

private fun minutesText(total: Int): String = "%02d:%02d".format(total / 60, total % 60)

/** Powiadomienia, cisza i „nie przeszkadzać” (makieta too-13 C), przypomnienie o nieodebranych, usługa w tle. */
@Composable
fun NotificationSettingsScreen(container: AppContainer, onBack: () -> Unit) {
    val s by container.settings.settings.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val update = container.settings::update

    SubScreenFrame(stringResource(R.string.notif_settings_title), onBack, "ekran_powiadomien") {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = TooSpacing.od4),
            verticalArrangement = Arrangement.spacedBy(TooSpacing.od3),
        ) {
            SectionCard {
                Text(stringResource(R.string.notif_section_service), style = MaterialTheme.typography.titleMedium)
                SwitchRow(
                    stringResource(R.string.notif_keep_connected),
                    stringResource(R.string.notif_keep_connected_desc),
                    s.keepConnected,
                    "przelacznik_usluga",
                ) { value ->
                    update { it.copy(keepConnected = value) }
                    CoreConnectionService.sync(context, CoreConnectionService.potrzebna(context))
                }
            }
            SectionCard {
                Text(stringResource(R.string.notif_section_quiet), style = MaterialTheme.typography.titleMedium)
                SwitchRow(
                    stringResource(R.string.notif_dnd),
                    stringResource(R.string.notif_dnd_desc),
                    s.doNotDisturb,
                    "przelacznik_nie_przeszkadzac",
                ) { value -> update { it.copy(doNotDisturb = value) } }
                SwitchRow(
                    stringResource(R.string.notif_quiet_hours),
                    stringResource(R.string.notif_quiet_hours_desc, minutesText(s.quietStartMinutes), minutesText(s.quietEndMinutes)),
                    s.quietHoursEnabled,
                    "przelacznik_godziny_ciszy",
                ) { value -> update { it.copy(quietHoursEnabled = value) } }
                if (s.quietHoursEnabled) {
                    TimeStepper(stringResource(R.string.notif_quiet_from), s.quietStartMinutes, "cisza_od") { v -> update { it.copy(quietStartMinutes = v) } }
                    TimeStepper(stringResource(R.string.notif_quiet_to), s.quietEndMinutes, "cisza_do") { v -> update { it.copy(quietEndMinutes = v) } }
                }
                SwitchRow(
                    stringResource(R.string.notif_urgent_passes),
                    stringResource(R.string.notif_urgent_passes_desc),
                    s.urgentPassesQuiet,
                    "przelacznik_pilne_przechodza",
                ) { value -> update { it.copy(urgentPassesQuiet = value) } }
                Text(stringResource(R.string.notif_quick_quiet), style = MaterialTheme.typography.titleSmall)
                Row(horizontalArrangement = Arrangement.spacedBy(TooSpacing.od2)) {
                    listOf(60 to R.string.notif_quick_1h, 240 to R.string.notif_quick_4h).forEach { (minutes, label) ->
                        FilterChip(
                            selected = false,
                            onClick = { update { it.copy(quickQuietUntilEpochMs = System.currentTimeMillis() + minutes * 60_000L) } },
                            label = { Text(stringResource(label)) },
                            modifier = Modifier.testTag("szybka_cisza_$minutes"),
                        )
                    }
                    FilterChip(
                        selected = s.quickQuietUntilEpochMs > System.currentTimeMillis(),
                        onClick = { update { it.copy(quickQuietUntilEpochMs = 0) } },
                        label = { Text(stringResource(R.string.notif_quick_off)) },
                    )
                }
            }
            SectionCard {
                Text(stringResource(R.string.notif_section_calls), style = MaterialTheme.typography.titleMedium)
                Text(stringResource(R.string.notif_reminder_after), style = MaterialTheme.typography.titleSmall)
                Row(horizontalArrangement = Arrangement.spacedBy(TooSpacing.od2)) {
                    listOf(0, 5, 15, 30).forEach { minutes ->
                        FilterChip(
                            selected = s.missedCallReminderMinutes == minutes,
                            onClick = { update { it.copy(missedCallReminderMinutes = minutes) } },
                            label = { Text(if (minutes == 0) stringResource(R.string.notif_reminder_off) else stringResource(R.string.notif_reminder_minutes, minutes)) },
                            modifier = Modifier.testTag("przypomnienie_$minutes"),
                        )
                    }
                }
                SwitchRow(
                    stringResource(R.string.notif_speak),
                    stringResource(R.string.notif_speak_desc),
                    s.speakReminders,
                    "przelacznik_glos_przypomnien",
                ) { value -> update { it.copy(speakReminders = value) } }
            }
            SectionCard {
                Text(stringResource(R.string.notif_section_channels), style = MaterialTheme.typography.titleMedium)
                Text(stringResource(R.string.notif_channels_desc), style = MaterialTheme.typography.bodyMedium)
                Text("• " + stringResource(R.string.notif_channel_urgent) + " — " + stringResource(R.string.notif_channel_urgent_desc), style = MaterialTheme.typography.bodyMedium)
                Text("• " + stringResource(R.string.notif_channel_important) + " — " + stringResource(R.string.notif_channel_important_desc), style = MaterialTheme.typography.bodyMedium)
                Text("• " + stringResource(R.string.notif_channel_info) + " — " + stringResource(R.string.notif_channel_info_desc), style = MaterialTheme.typography.bodyMedium)
                OutlinedButton(
                    onClick = {
                        context.startActivity(
                            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                                .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                        )
                    },
                    modifier = Modifier.defaultMinSize(minHeight = TooSize.dotykMin).testTag("otworz_ustawienia_kanalow"),
                ) { Text(stringResource(R.string.notif_open_system)) }
            }
        }
    }
}

/** Krok 30 minut w przód i w tył; wartość w minutach doby. */
@Composable
private fun TimeStepper(label: String, minutes: Int, tag: String, onChange: (Int) -> Unit) {
    Row(Modifier.fillMaxWidth().testTag(tag), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(TooSpacing.od2)) {
        Text("$label ${minutesText(minutes)}", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
        OutlinedButton(onClick = { onChange((minutes - 30 + 1440) % 1440) }, modifier = Modifier.defaultMinSize(minHeight = TooSize.dotykMin)) { Text("−30") }
        OutlinedButton(onClick = { onChange((minutes + 30) % 1440) }, modifier = Modifier.defaultMinSize(minHeight = TooSize.dotykMin)) { Text("+30") }
    }
}
