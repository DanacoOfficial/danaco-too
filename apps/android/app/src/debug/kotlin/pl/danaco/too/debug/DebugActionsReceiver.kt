package pl.danaco.too.debug

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import java.util.UUID
import pl.danaco.too.TooApplication
import pl.danaco.too.calls.MissedCallRecord
import pl.danaco.too.client.DeviceCommand
import pl.danaco.too.client.SmsSend

/**
 * Tylko debug: symuluje zdarzenia, których emulator nie wysyła sam.
 * `am broadcast -n pl.danaco.too/.debug.DebugActionsReceiver -a pl.danaco.too.debug.SMS_IN --es from +48500100200 --es body "tekst"`
 */
class DebugActionsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val coordinator = (context.applicationContext as TooApplication).container.coordinator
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
