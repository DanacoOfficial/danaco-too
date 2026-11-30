// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.device

import android.app.Notification
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * Nasłuch powiadomień innych aplikacji (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”): udostępnia narzędziu `notification.reply` akcję „odpowiedz”
 * z pola RemoteInput powiadomienia (np. WhatsApp, Messenger). Odpowiedź wysyłana jest wyłącznie na polecenie
 * właściciela przez [AndroidDeviceToolkit.notificationReply]; usługa sama z siebie niczego nie wysyła.
 *
 * Użytkownik włącza dostęp do powiadomień w ustawieniach systemu (BIND_NOTIFICATION_LISTENER_SERVICE).
 * Gdy dostęp nie jest przyznany, system nie uruchamia tej usługi, a narzędzie zwraca „niedostępne”.
 */
class TooNotificationListenerService : NotificationListenerService() {

    override fun onListenerConnected() {
        aktywna = this
    }

    override fun onListenerDisconnected() {
        if (aktywna === this) aktywna = null
    }

    /** Wysyła [tekst] jako odpowiedź w powiadomieniu o podanym kluczu; false, gdy brak akcji odpowiedzi. */
    fun odpowiedz(key: String, tekst: String): Boolean {
        val powiadomienie = activeNotifications?.firstOrNull { it.key == key } ?: return false
        val akcja = akcjaOdpowiedzi(powiadomienie) ?: return false
        val wejscie = akcja.remoteInputs?.firstOrNull { it.allowFreeFormInput } ?: return false
        val intencja = Intent()
        val dane = Bundle().apply { putCharSequence(wejscie.resultKey, tekst) }
        RemoteInput.addResultsToIntent(akcja.remoteInputs, intencja, dane)
        return try {
            akcja.actionIntent?.send(this, 0, intencja)
            true
        } catch (_: PendingIntent.CanceledException) {
            false
        }
    }

    private fun akcjaOdpowiedzi(sbn: StatusBarNotification): Notification.Action? =
        sbn.notification.actions?.firstOrNull { akcja ->
            akcja.remoteInputs?.any { it.allowFreeFormInput } == true
        }

    companion object {
        @Volatile
        private var aktywna: TooNotificationListenerService? = null

        /** Instancja połączona z systemem albo null, gdy użytkownik nie przyznał dostępu do powiadomień. */
        fun biezaca(): TooNotificationListenerService? = aktywna

        /** Czy użytkownik przyznał dostęp do powiadomień dla tej aplikacji. */
        fun maDostep(context: Context): Boolean {
            val wlaczone = android.provider.Settings.Secure.getString(
                context.contentResolver, "enabled_notification_listeners",
            ) ?: return false
            return wlaczone.split(":").any { it.contains(context.packageName) }
        }
    }
}
