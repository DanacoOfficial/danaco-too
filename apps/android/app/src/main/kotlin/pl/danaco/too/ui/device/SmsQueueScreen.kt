// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/device/SmsQueueScreen.kt
// Responsibility:   Implements SmsQueueScreen.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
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
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import pl.danaco.too.AppContainer
import pl.danaco.too.R
import pl.danaco.too.audit.ActionKind
import pl.danaco.too.audit.ActionResult
import pl.danaco.too.designtokens.TooSize
import pl.danaco.too.designtokens.TooSpacing
import pl.danaco.too.messaging.OutState
import pl.danaco.too.messaging.OutgoingSms
import pl.danaco.too.messaging.SmsCategory
import pl.danaco.too.security.GuardResult

@Composable
fun SmsQueueScreen(container: AppContainer, onBack: () -> Unit) {
    val coordinator = container.coordinator
    val items by coordinator.queue.items.collectAsStateWithLifecycle()
    val settings by container.settings.settings.collectAsStateWithLifecycle()
    val now by produceState(System.currentTimeMillis()) {
        while (true) {
            delay(1_000)
            value = System.currentTimeMillis()
        }
    }
    val scope = rememberCoroutineScope()
    var message by remember { mutableStateOf<String?>(null) }
    val approveTitle = stringResource(R.string.sms_confirm_title)

    fun approve(item: OutgoingSms) {
        scope.launch {
            val subtitle = (item.contactName ?: item.to)
            when (val result = container.guard.confirm(approveTitle, subtitle, item.commandId.toByteArray())) {
                is GuardResult.Confirmed -> {
                    container.actionLog.record(ActionKind.SECURITY, "Potwierdzono wysyłkę SMS biometrią lub blokadą ekranu", subtitle)
                    coordinator.approveSms(item.commandId)
                }
                GuardResult.Cancelled -> message = null
                is GuardResult.Unavailable -> {
                    container.actionLog.record(ActionKind.SECURITY, "Brak potwierdzenia: wysyłka SMS wstrzymana", result.reason, ActionResult.REFUSED)
                    message = result.reason
                }
                is GuardResult.Failed -> message = result.reason
            }
        }
    }

    SubScreenFrame(stringResource(R.string.sms_title), onBack, "screen_sms") {
        LazyColumn(
            Modifier.fillMaxSize().padding(horizontal = TooSpacing.space4),
            verticalArrangement = Arrangement.spacedBy(TooSpacing.space3),
        ) {
            item {
                SectionCard {
                    Text(stringResource(R.string.sms_intro), style = MaterialTheme.typography.bodyMedium)
                    SwitchRow(
                        stringResource(R.string.sms_gateway),
                        stringResource(R.string.sms_gateway_desc),
                        settings.smsGatewayEnabled,
                        "switch_sms_gateway",
                    ) { value -> container.settings.update { it.copy(smsGatewayEnabled = value) } }
                    Text(stringResource(R.string.sms_consent_title), style = MaterialTheme.typography.titleSmall)
                    SmsCategory.entries.filter { it.needsConsent }.forEach { category ->
                        SwitchRow(
                            stringResource(R.string.sms_consent_row, category.id),
                            null,
                            category.id in settings.smsConsentCategories,
                            "zgoda_${category.id}",
                        ) { value ->
                            container.settings.update {
                                it.copy(smsConsentCategories = if (value) it.smsConsentCategories + category.id else it.smsConsentCategories - category.id)
                            }
                        }
                    }
                    Text(stringResource(R.string.sms_locked_note), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            if (items.isEmpty()) {
                item {
                    Text(stringResource(R.string.sms_empty), style = MaterialTheme.typography.bodyLarge, modifier = Modifier.testTag("sms_empty"))
                }
            }
            items(items, key = { it.commandId }) { item ->
                SmsCard(item, now, onApprove = { approve(item) }, onReject = { coordinator.cancelSms(item.commandId, "Odrzucono.") }, onUndo = { coordinator.cancelSms(item.commandId, "Cofnięto przed wysyłką.") })
            }
        }
    }
    message?.let { text ->
        AlertDialog(
            onDismissRequest = { message = null },
            title = { Text(stringResource(R.string.sms_blocked_title)) },
            text = { Text(text) },
            confirmButton = { TextButton(onClick = { message = null }) { Text(stringResource(R.string.settings_critical_ok)) } },
        )
    }
}

@Composable
private fun SmsCard(item: OutgoingSms, now: Long, onApprove: () -> Unit, onReject: () -> Unit, onUndo: () -> Unit) {
    SectionCard(Modifier.testTag("sms_${item.commandId}")) {
        Text(item.contactName ?: item.to, style = MaterialTheme.typography.titleMedium)
        Text(
            stringResource(R.string.sms_category_level, item.category, item.level),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(item.body, style = MaterialTheme.typography.bodyLarge)
        val seconds = ((item.sendAt ?: now) - now).div(1000).coerceAtLeast(0)
        Text(
            when (item.state) {
                OutState.PENDING_APPROVAL -> stringResource(R.string.sms_state_pending)
                OutState.SCHEDULED -> stringResource(R.string.sms_state_scheduled, seconds)
                OutState.SENDING -> stringResource(R.string.sms_state_sending)
                OutState.SENT -> stringResource(R.string.sms_state_sent)
                OutState.CANCELLED, OutState.EXPIRED -> stringResource(R.string.sms_state_cancelled)
                OutState.FAILED -> stringResource(R.string.sms_state_failed, item.reason.orEmpty())
                OutState.REFUSED -> stringResource(R.string.sms_state_refused, item.reason.orEmpty())
            },
            style = MaterialTheme.typography.titleSmall,
            color = if (item.state == OutState.FAILED || item.state == OutState.REFUSED) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary,
            modifier = Modifier.testTag("sms_stan_${item.commandId}"),
        )
        if (item.state == OutState.PENDING_APPROVAL) {
            Row(horizontalArrangement = Arrangement.spacedBy(TooSpacing.space2)) {
                Button(onClick = onApprove, modifier = Modifier.defaultMinSize(minHeight = TooSize.touchMin).testTag("sms_approve")) {
                    Text(stringResource(R.string.sms_approve))
                }
                OutlinedButton(onClick = onReject, modifier = Modifier.defaultMinSize(minHeight = TooSize.touchMin).testTag("sms_reject")) {
                    Text(stringResource(R.string.sms_reject))
                }
            }
        }
        if (item.state == OutState.SCHEDULED) {
            OutlinedButton(onClick = onUndo, modifier = Modifier.defaultMinSize(minHeight = TooSize.touchMin).testTag("sms_undo")) {
                Text(stringResource(R.string.sms_undo))
            }
        }
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
