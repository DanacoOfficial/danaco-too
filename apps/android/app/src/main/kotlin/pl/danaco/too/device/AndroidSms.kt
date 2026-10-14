package pl.danaco.too.device

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.provider.Telephony
import android.telephony.SmsManager
import androidx.core.content.ContextCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.withContext
import pl.danaco.too.TooApplication

/** Wysyłka SMS przez [SmsManager] (`SEND_SMS`). Odbiór idzie przez [SmsReceiver], dlatego [incoming] jest pusty. */
class AndroidSmsGateway(private val context: Context) : SmsGateway {

    override val incoming: Flow<IncomingSms> = emptyFlow()

    override val canSend: Boolean
        get() = hasPermission(context, Manifest.permission.SEND_SMS) &&
            context.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY_MESSAGING)

    override suspend fun send(to: String, body: String): SmsSendResult = withContext(Dispatchers.IO) {
        if (!canSend) return@withContext SmsSendResult.Unavailable
        runCatching {
            val manager = context.getSystemService(SmsManager::class.java)
            val parts = manager.divideMessage(body)
            if (parts.size > 1) {
                manager.sendMultipartTextMessage(to, null, parts, null, null)
            } else {
                manager.sendTextMessage(to, null, body, null, null)
            }
            SmsSendResult.Sent
        }.getOrElse { SmsSendResult.Failed(it.message ?: it.javaClass.simpleName) }
    }
}

fun hasPermission(context: Context, permission: String): Boolean =
    ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

/**
 * Odbiór SMS (`SMS_RECEIVED`, uprawnienie `RECEIVE_SMS`). Nie wymaga roli domyślnej aplikacji SMS (ADR-11);
 * w trybie „ograniczonych ustawień” sideloadu uprawnienie trzeba odblokować w ustawieniach aplikacji.
 */
class SmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent).orEmpty()
        if (messages.isEmpty()) return
        val container = (context.applicationContext as TooApplication).container
        messages.groupBy { it.originatingAddress.orEmpty() }.forEach { (from, parts) ->
            val body = parts.joinToString("") { it.messageBody.orEmpty() }
            container.coordinator.onSmsReceived(from, body, parts.first().timestampMillis)
        }
    }
}
