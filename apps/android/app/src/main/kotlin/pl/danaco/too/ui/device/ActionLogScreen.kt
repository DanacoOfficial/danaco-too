// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/device/ActionLogScreen.kt
// Responsibility:   Implements ActionLogScreen.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.device

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import pl.danaco.too.AppContainer
import pl.danaco.too.R
import pl.danaco.too.audit.ActionEntry
import pl.danaco.too.audit.ActionKind
import pl.danaco.too.audit.ActionResult
import pl.danaco.too.designtokens.TooSize
import pl.danaco.too.designtokens.TooSpacing

private val timeFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("dd.MM HH:mm:ss").withZone(ZoneId.of("Europe/Warsaw"))

/** Dziennik działań (makieta too-12): kolejność od najnowszych, filtr według rodzaju, wynik tekstem. */
@Composable
fun ActionLogScreen(container: AppContainer, onBack: () -> Unit) {
    val entries by container.actionLog.entries.collectAsStateWithLifecycle()
    var filter by remember { mutableStateOf<ActionKind?>(null) }
    val shown = entries.filter { filter == null || it.kind == filter }

    SubScreenFrame(stringResource(R.string.log_title), onBack, "screen_log") {
        Column(Modifier.fillMaxSize()) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = TooSpacing.space4),
                horizontalArrangement = Arrangement.spacedBy(TooSpacing.space2),
            ) {
                FilterChip(selected = filter == null, onClick = { filter = null }, label = { Text(stringResource(R.string.log_filter_all)) })
                listOf(ActionKind.VOICE, ActionKind.SMS_OUT, ActionKind.CALL).forEach { kind ->
                    FilterChip(selected = filter == kind, onClick = { filter = kind }, label = { Text(kindLabel(kind)) })
                }
                TextButton(onClick = { container.actionLog.clear() }, modifier = Modifier.defaultMinSize(minHeight = TooSize.touchMin).testTag("log_clear")) {
                    Text(stringResource(R.string.log_clear))
                }
            }
            if (shown.isEmpty()) {
                Text(
                    stringResource(R.string.log_empty),
                    style = MaterialTheme.typography.bodyLarge,
                    modifier = Modifier.padding(TooSpacing.space4).testTag("log_empty"),
                )
            }
            LazyColumn(
                Modifier.fillMaxSize().padding(horizontal = TooSpacing.space4),
                verticalArrangement = Arrangement.spacedBy(TooSpacing.space2),
            ) {
                items(shown, key = { it.id }) { entry -> LogRow(entry) }
            }
        }
    }
}

@Composable
private fun kindLabel(kind: ActionKind): String = stringResource(
    when (kind) {
        ActionKind.VOICE -> R.string.log_kind_voice
        ActionKind.SMS_IN -> R.string.log_kind_sms_in
        ActionKind.SMS_OUT -> R.string.log_kind_sms_out
        ActionKind.CALL -> R.string.log_kind_call
        ActionKind.NOTIFICATION -> R.string.log_kind_notification
        ActionKind.SECURITY -> R.string.log_kind_security
        ActionKind.CONNECTION -> R.string.log_kind_connection
        ActionKind.SYSTEM -> R.string.log_kind_system
    },
)

@Composable
private fun LogRow(entry: ActionEntry) {
    SectionCard(Modifier.testTag("entry_log")) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(
                "${timeFormat.format(Instant.ofEpochMilli(entry.atEpochMs))} · ${kindLabel(entry.kind)}",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Text(
                stringResource(
                    when (entry.result) {
                        ActionResult.OK -> R.string.log_result_ok
                        ActionResult.PENDING -> R.string.log_result_pending
                        ActionResult.CANCELLED -> R.string.log_result_cancelled
                        ActionResult.REFUSED -> R.string.log_result_refused
                        ActionResult.FAILED -> R.string.log_result_failed
                    },
                ),
                style = MaterialTheme.typography.labelMedium,
                color = if (entry.result == ActionResult.FAILED || entry.result == ActionResult.REFUSED) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary,
            )
        }
        Text(entry.title, style = MaterialTheme.typography.titleSmall)
        entry.detail?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
