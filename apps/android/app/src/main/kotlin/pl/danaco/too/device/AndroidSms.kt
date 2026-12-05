// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/device/AndroidSms.kt
// Responsibility:   Implements AndroidSms.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.device

import android.Manifest
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Telephony
import android.telephony.SmsManager
import androidx.core.content.ContextCompat
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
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
            // sentIntent: czekamy na faktyczny wynik z systemu (RESULT_OK vs błąd), zamiast „wysłane” na ślepo —
            // dzięki temu OutgoingSmsQueue dostaje prawdziwy stan, a nie fałszywe „sent”.
            awaitSend(to) { action ->
                val intents = parts.indices.map { i -> sentPendingIntent("$action-$i") }
                if (parts.size > 1) {
                    manager.sendMultipartTextMessage(to, null, parts, java.util.ArrayList(intents), null)
                } else {
                    manager.sendTextMessage(to, null, body, intents.first(), null)
                }
                intents.size
            }
        }.getOrElse { SmsSendResult.Failed(it.message ?: it.javaClass.simpleName) }
    }

    private fun sentPendingIntent(action: String): PendingIntent {
        val flags = PendingIntent.FLAG_ONE_SHOT or
            (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
        return PendingIntent.getBroadcast(context, counter.incrementAndGet(), Intent(action).setPackage(context.packageName), flags)
    }

    /**
     * Rejestruje jednorazowy odbiornik na unikalnej akcji, wysyła SMS (callback zwraca liczbę części) i czeka na
     * wynik wszystkich części. Brak wyniku w [TIMEOUT_MS] → błąd (nie blokujemy kolejki w nieskończoność).
     */
    private suspend fun awaitSend(to: String, send: (String) -> Int): SmsSendResult {
        val action = "pl.danaco.too.SMS_SENT." + UUID.randomUUID()
        val results = ArrayList<Int>()
        var expected = 0
        val result = withTimeoutOrNull(TIMEOUT_MS) {
            suspendCancellableCoroutine<SmsSendResult> { cont ->
                val receiver = object : BroadcastReceiver() {
                    override fun onReceive(c: Context, i: Intent) {
                        if (!i.action.orEmpty().startsWith(action)) return
                        synchronized(results) {
                            results += resultCode
                            if (expected > 0 && results.size >= expected && cont.isActive) {
                                val ok = results.all { it == android.app.Activity.RESULT_OK }
                                runCatching { context.unregisterReceiver(this) }
                                cont.resume(if (ok) SmsSendResult.Sent else SmsSendResult.Failed("Kod błędu wysyłki: ${results.firstOrNull { it != android.app.Activity.RESULT_OK }}"), null)
                            }
                        }
                    }
                }
                val filter = IntentFilter().apply { (0..64).forEach { addAction("$action-$it") } }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
                } else {
                    @Suppress("UnspecifiedRegisterReceiverFlag")
                    context.registerReceiver(receiver, filter)
                }
                cont.invokeOnCancellation { runCatching { context.unregisterReceiver(receiver) } }
                synchronized(results) {
                    expected = send(action)
                    // Gdyby wyniki zdążyły wpłynąć przed ustawieniem liczby części — rozstrzygnij teraz.
                    if (results.size >= expected && cont.isActive) {
                        val ok = results.all { it == android.app.Activity.RESULT_OK }
                        runCatching { context.unregisterReceiver(receiver) }
                        cont.resume(if (ok) SmsSendResult.Sent else SmsSendResult.Failed("Kod błędu wysyłki."), null)
                    }
                }
            }
        }
        return result ?: SmsSendResult.Failed("Brak potwierdzenia wysyłki SMS w czasie.")
    }

    private companion object {
        val counter = AtomicInteger(9000)
        const val TIMEOUT_MS = 30_000L
    }
}

fun hasPermission(context: Context, permission: String): Boolean =
    ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

/**
 * Odbiór SMS (`SMS_RECEIVED`, uprawnienie `RECEIVE_SMS`). Nie wymaga roli domyślnej aplikacji SMS (decyzja „SMS: telefon jako jedyna bramka”);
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

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
