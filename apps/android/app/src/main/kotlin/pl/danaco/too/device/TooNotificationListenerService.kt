// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/device/TooNotificationListenerService.kt
// Responsibility:   Implements TooNotificationListenerService.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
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
        active = this
    }

    override fun onListenerDisconnected() {
        if (active === this) active = null
    }

    /** Wysyła [tekst] jako odpowiedź w powiadomieniu o podanym kluczu; false, gdy brak akcji odpowiedzi. */
    fun answer(key: String, text: String): Boolean {
        val notification = activeNotifications?.firstOrNull { it.key == key } ?: return false
        val action = answerAction(notification) ?: return false
        val input = action.remoteInputs?.firstOrNull { it.allowFreeFormInput } ?: return false
        val intent = Intent()
        val data = Bundle().apply { putCharSequence(input.resultKey, text) }
        RemoteInput.addResultsToIntent(action.remoteInputs, intent, data)
        return try {
            action.actionIntent?.send(this, 0, intent)
            true
        } catch (_: PendingIntent.CanceledException) {
            false
        }
    }

    private fun answerAction(sbn: StatusBarNotification): Notification.Action? =
        sbn.notification.actions?.firstOrNull { action ->
            action.remoteInputs?.any { it.allowFreeFormInput } == true
        }

    companion object {
        @Volatile
        private var active: TooNotificationListenerService? = null

        /** Instancja połączona z systemem albo null, gdy użytkownik nie przyznał dostępu do powiadomień. */
        fun current(): TooNotificationListenerService? = active

        /** Czy użytkownik przyznał dostęp do powiadomień dla tej aplikacji. */
        fun hasAccess(context: Context): Boolean {
            val enabled = android.provider.Settings.Secure.getString(
                context.contentResolver, "enabled_notification_listeners",
            ) ?: return false
            return enabled.split(":").any { it.contains(context.packageName) }
        }
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
