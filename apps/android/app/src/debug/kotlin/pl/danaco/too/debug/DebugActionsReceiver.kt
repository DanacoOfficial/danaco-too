// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/debug/kotlin/pl/danaco/too/debug/DebugActionsReceiver.kt
// Responsibility:   Implements DebugActionsReceiver.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.debug

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import java.util.UUID
import pl.danaco.too.TooApplication
import pl.danaco.too.assistant.Page
import pl.danaco.too.service.CoreConnectionService
import pl.danaco.too.calls.MissedCallRecord
import pl.danaco.too.client.DeviceCommand
import pl.danaco.too.client.SmsSend

/**
 * Tylko debug: symuluje zdarzenia, których emulator nie wysyła sam.
 * `am broadcast -n pl.danaco.too/.debug.DebugActionsReceiver -a pl.danaco.too.debug.SMS_IN --es from +48500100200 --es body "text"`
 */
class DebugActionsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val container = (context.applicationContext as TooApplication).container
        if (intent.action == "pl.danaco.too.debug.OVERLAY") {
            // `am broadcast … -a pl.danaco.too.debug.OVERLAY --ez enable true --es page LEFT --ei location 40 --ei visibility 80`
            container.assistant.change {
                it.copy(
                    overlay = intent.getBooleanExtra("enable", true),
                    page = runCatching { Page.valueOf(intent.getStringExtra("page") ?: it.page.name) }.getOrDefault(it.page),
                    location = intent.getIntExtra("location", it.location),
                    visibility = intent.getIntExtra("visibility", it.visibility),
                )
            }
            CoreConnectionService.sync(context, CoreConnectionService.required(context), CoreConnectionService.ACTION_OVERLAY)
            return
        }
        val coordinator = container.coordinator
        coordinator.start()
        when (intent.action) {
            "pl.danaco.too.debug.SMS_IN" ->
                coordinator.onSmsReceived(intent.getStringExtra("from") ?: "+48500100200", intent.getStringExtra("body") ?: "test", System.currentTimeMillis())
            "pl.danaco.too.debug.MISSED_CALL" ->
                coordinator.onMissedCall(MissedCallRecord(intent.getStringExtra("number") ?: "+48221234567", intent.getStringExtra("name"), System.currentTimeMillis()))
            "pl.danaco.too.debug.CORE_SMS_SEND" -> coordinator.handleCommand(
                DeviceCommand.SendSms(
                    SmsSend(
                        commandId = intent.getStringExtra("id") ?: UUID.randomUUID().toString(),
                        to = intent.getStringExtra("to") ?: "+48500100200",
                        body = intent.getStringExtra("body") ?: "Będę za 10 minut.",
                        category = intent.getStringExtra("category") ?: "personal_family",
                        level = intent.getIntExtra("level", 1),
                        contactName = intent.getStringExtra("name"),
                    ),
                ),
            )
        }
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
