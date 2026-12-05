// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/notify/SessionNotifier.kt
// Responsibility:   Implements SessionNotifier.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.notify

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import pl.danaco.too.MainActivity
import pl.danaco.too.R
import pl.danaco.too.domain.Decision

/** Wynik pokazania sprawy w sesji. */
enum class NotifyResult { SHOWN, NO_PERMISSION }

/** „Pokaż w sesji” w wersji 1: powiadomienie z przypomnieniem o sprawie. */
interface SessionNotifier {
    fun hasPermission(): Boolean

    fun showInSession(decision: Decision): NotifyResult
}

class AndroidSessionNotifier(private val context: Context) : SessionNotifier {

    override fun hasPermission(): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    override fun showInSession(decision: Decision): NotifyResult {
        if (!hasPermission()) return NotifyResult.NO_PERMISSION
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(
                CHANNEL_ID,
                context.getString(R.string.notify_channel_decisions),
                NotificationManager.IMPORTANCE_DEFAULT,
            ),
        )
        val open = PendingIntent.getActivity(
            context,
            decision.id.hashCode(),
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(context.getString(R.string.notify_decision_title))
            .setContentText(decision.title)
            .setStyle(
                NotificationCompat.BigTextStyle()
                    .bigText(context.getString(R.string.notify_decision_text, decision.title, decision.summary)),
            )
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        manager.notify(decision.id.hashCode(), notification)
        return NotifyResult.SHOWN
    }

    private companion object {
        const val CHANNEL_ID = "decisions"
    }
}

/** Atrapa do testów i podglądów. */
class FakeSessionNotifier(var permitted: Boolean = true) : SessionNotifier {
    val shown: MutableList<Decision> = mutableListOf()

    override fun hasPermission(): Boolean = permitted

    override fun showInSession(decision: Decision): NotifyResult {
        if (!permitted) return NotifyResult.NO_PERMISSION
        shown += decision
        return NotifyResult.SHOWN
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
