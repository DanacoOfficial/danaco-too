// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.debug

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import java.util.UUID
import pl.danaco.too.TooApplication
import pl.danaco.too.asystent.Strona
import pl.danaco.too.service.CoreConnectionService
import pl.danaco.too.calls.MissedCallRecord
import pl.danaco.too.client.DeviceCommand
import pl.danaco.too.client.SmsSend

/**
 * Tylko debug: symuluje zdarzenia, których emulator nie wysyła sam.
 * `am broadcast -n pl.danaco.too/.debug.DebugActionsReceiver -a pl.danaco.too.debug.SMS_IN --es from +48500100200 --es body "tekst"`
 */
class DebugActionsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val container = (context.applicationContext as TooApplication).container
        if (intent.action == "pl.danaco.too.debug.NAKLADKA") {
            // `am broadcast … -a pl.danaco.too.debug.NAKLADKA --ez wlacz true --es strona LEWA --ei polozenie 40 --ei widocznosc 80`
            container.asystent.zmien {
                it.copy(
                    nakladka = intent.getBooleanExtra("wlacz", true),
                    strona = runCatching { Strona.valueOf(intent.getStringExtra("strona") ?: it.strona.name) }.getOrDefault(it.strona),
                    polozenie = intent.getIntExtra("polozenie", it.polozenie),
                    widocznosc = intent.getIntExtra("widocznosc", it.widocznosc),
                )
            }
            CoreConnectionService.sync(context, CoreConnectionService.potrzebna(context), CoreConnectionService.ACTION_NAKLADKA)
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
                        category = intent.getStringExtra("category") ?: "osobiste",
                        level = intent.getIntExtra("level", 1),
                        contactName = intent.getStringExtra("name"),
                    ),
                ),
            )
        }
    }
}
