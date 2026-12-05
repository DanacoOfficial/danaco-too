// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/notify/DeviceNotifier.kt
// Responsibility:   Implements DeviceNotifier.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.notify

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.speech.tts.TextToSpeech
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import java.util.Locale
import pl.danaco.too.MainActivity
import pl.danaco.too.R
import pl.danaco.too.TooApplication
import pl.danaco.too.client.CallMissed
import pl.danaco.too.messaging.OutgoingSms

/** Powiadomienia urządzenia: SMS do zatwierdzenia, zaplanowane wysyłki, nieodebrane połączenia. */
interface DeviceNotifier {
    fun smsPendingApproval(item: OutgoingSms, delivery: Delivery)

    fun smsScheduled(item: OutgoingSms, secondsLeft: Int, delivery: Delivery)

    fun smsFinal(item: OutgoingSms, delivery: Delivery)

    fun missedCall(call: CallMissed, reminderMinutes: Int, delivery: Delivery)

    fun cancelSms(commandId: String)

    fun cancelMissedCall(id: String)
}

/** Mowa lokalna do przypomnień (nie przechodzi przez rdzeń — działa offline). */
fun interface LocalSpeaker {
    /** Zwraca false, gdy mowa polska jest niedostępna na urządzeniu. */
    fun speak(text: String): Boolean
}

class AndroidLocalSpeaker(private val context: Context) : LocalSpeaker {
    private var tts: TextToSpeech? = null
    private var ready = false

    @Synchronized
    override fun speak(text: String): Boolean {
        val engine = tts ?: TextToSpeech(context.applicationContext) { status ->
            ready = status == TextToSpeech.SUCCESS
            if (ready) {
                val result = tts?.setLanguage(Locale.forLanguageTag("pl-PL"))
                ready = result != TextToSpeech.LANG_MISSING_DATA && result != TextToSpeech.LANG_NOT_SUPPORTED
                if (ready) tts?.speak(pending, TextToSpeech.QUEUE_FLUSH, null, "reminder")
            }
        }.also { tts = it }
        pending = text
        return if (ready) {
            engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "reminder") == TextToSpeech.SUCCESS
        } else {
            true
        }
    }

    private var pending: String = ""
}

class AndroidDeviceNotifier(private val context: Context) : DeviceNotifier {
    private val manager = context.getSystemService(NotificationManager::class.java)

    init {
        Channels.create(context)
    }

    private fun allowed(): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    private fun open(code: Int, screen: String): PendingIntent = PendingIntent.getActivity(
        context,
        code,
        Intent(context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra(MainActivity.EXTRA_OPEN, screen),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    private fun action(code: Int, action: String, id: String, extra: Int = 0): PendingIntent = PendingIntent.getBroadcast(
        context,
        code,
        Intent(context, NotificationActionReceiver::class.java).setAction(action).putExtra(EXTRA_ID, id).putExtra(EXTRA_MINUTES, extra),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    private fun builder(channel: String, title: String, text: String, delivery: Delivery): NotificationCompat.Builder? {
        if (!allowed() || delivery == Delivery.HIDDEN) return null
        return NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setSilent(delivery == Delivery.SILENT)
            // Na ekranie blokady treść (numer, fragment SMS, rozmówca) ukryta — pokazuje tylko tytuł/kanał.
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setAutoCancel(true)
    }

    override fun smsPendingApproval(item: OutgoingSms, delivery: Delivery) {
        val who = item.contactName ?: item.to
        val b = builder(
            Channels.IMPORTANT,
            context.getString(R.string.notif_sms_pending_title),
            context.getString(R.string.notif_sms_pending_text, who, item.body),
            delivery,
        ) ?: return
        manager.notify(
            tag(item.commandId),
            NOTIF_SMS,
            b.setContentIntent(open(item.commandId.hashCode(), SCREEN_SMS))
                .addAction(0, context.getString(R.string.notif_action_review), open(item.commandId.hashCode() + 1, SCREEN_SMS))
                .addAction(0, context.getString(R.string.notif_action_reject), action(item.commandId.hashCode() + 2, ACTION_SMS_REJECT, item.commandId))
                .build(),
        )
    }

    override fun smsScheduled(item: OutgoingSms, secondsLeft: Int, delivery: Delivery) {
        val who = item.contactName ?: item.to
        val b = builder(
            Channels.IMPORTANT,
            context.getString(R.string.notif_sms_scheduled_title, secondsLeft),
            context.getString(R.string.notif_sms_pending_text, who, item.body),
            delivery,
        ) ?: return
        manager.notify(
            tag(item.commandId),
            NOTIF_SMS,
            b.setContentIntent(open(item.commandId.hashCode(), SCREEN_SMS))
                .addAction(0, context.getString(R.string.notif_action_undo), action(item.commandId.hashCode() + 3, ACTION_SMS_UNDO, item.commandId))
                .build(),
        )
    }

    override fun smsFinal(item: OutgoingSms, delivery: Delivery) {
        val title = context.getString(
            when (item.state) {
                pl.danaco.too.messaging.OutState.SENT -> R.string.notif_sms_sent_title
                pl.danaco.too.messaging.OutState.FAILED -> R.string.notif_sms_failed_title
                else -> R.string.notif_sms_closed_title
            },
        )
        val b = builder(Channels.INFO, title, item.reason ?: (item.contactName ?: item.to), delivery) ?: return
        manager.notify(tag(item.commandId), NOTIF_SMS, b.setContentIntent(open(item.commandId.hashCode(), SCREEN_SMS)).build())
    }

    override fun missedCall(call: CallMissed, reminderMinutes: Int, delivery: Delivery) {
        val who = call.contactName ?: call.number
        val b = builder(
            Channels.URGENT,
            context.getString(R.string.notif_missed_title, who),
            context.getString(R.string.notif_missed_text, call.attempts),
            delivery,
        ) ?: return
        b.setCategory(NotificationCompat.CATEGORY_MISSED_CALL)
            .setContentIntent(open(call.id.hashCode(), SCREEN_LOG))
            .addAction(
                0,
                context.getString(R.string.notif_action_callback),
                PendingIntent.getActivity(context, call.id.hashCode() + 1, Intent(Intent.ACTION_DIAL, Uri.parse("tel:${call.number}")), PendingIntent.FLAG_IMMUTABLE),
            )
        if (reminderMinutes > 0) {
            b.addAction(
                0,
                context.getString(R.string.notif_action_snooze, reminderMinutes),
                action(call.id.hashCode() + 2, ACTION_CALL_SNOOZE, call.id, reminderMinutes),
            )
        }
        manager.notify(call.id, NOTIF_CALL, b.build())
    }

    override fun cancelSms(commandId: String) = manager.cancel(tag(commandId), NOTIF_SMS)

    override fun cancelMissedCall(id: String) = manager.cancel(id, NOTIF_CALL)

    private fun tag(id: String) = "sms-$id"

    companion object {
        const val NOTIF_SMS = 21
        const val NOTIF_CALL = 22
        const val SCREEN_SMS = "sms"
        const val SCREEN_LOG = "log"
        const val ACTION_SMS_REJECT = "pl.danaco.too.action.SMS_REJECT"
        const val ACTION_SMS_UNDO = "pl.danaco.too.action.SMS_UNDO"
        const val ACTION_CALL_SNOOZE = "pl.danaco.too.action.CALL_SNOOZE"
        const val EXTRA_ID = "id"
        const val EXTRA_MINUTES = "minutes"
    }
}

/** Kanały powiadomień: pilne, ważne, informacyjne (makieta too-13) oraz usługa i sprawy do decyzji. */
object Channels {
    const val URGENT = "urgent"
    const val IMPORTANT = "important"
    const val INFO = "info"
    const val SERVICE = "service"

    fun create(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannels(
            listOf(
                NotificationChannel(URGENT, context.getString(R.string.notif_channel_urgent), NotificationManager.IMPORTANCE_HIGH).apply {
                    description = context.getString(R.string.notif_channel_urgent_desc)
                },
                NotificationChannel(IMPORTANT, context.getString(R.string.notif_channel_important), NotificationManager.IMPORTANCE_DEFAULT).apply {
                    description = context.getString(R.string.notif_channel_important_desc)
                },
                NotificationChannel(INFO, context.getString(R.string.notif_channel_info), NotificationManager.IMPORTANCE_LOW).apply {
                    description = context.getString(R.string.notif_channel_info_desc)
                },
                NotificationChannel(SERVICE, context.getString(R.string.notif_channel_service), NotificationManager.IMPORTANCE_MIN).apply {
                    description = context.getString(R.string.notif_channel_service_desc)
                },
            ),
        )
    }
}

/** Akcje z powiadomień: odrzucenie projektu, cofnięcie wysyłki, odłożenie przypomnienia. */
class NotificationActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val container = (context.applicationContext as TooApplication).container
        val id = intent.getStringExtra(AndroidDeviceNotifier.EXTRA_ID) ?: return
        when (intent.action) {
            AndroidDeviceNotifier.ACTION_SMS_REJECT -> container.coordinator.cancelSms(id, "Odrzucono z powiadomienia.")
            AndroidDeviceNotifier.ACTION_SMS_UNDO -> container.coordinator.cancelSms(id, "Cofnięto przed wysyłką.")
            AndroidDeviceNotifier.ACTION_CALL_SNOOZE ->
                container.coordinator.snoozeMissedCall(id, intent.getIntExtra(AndroidDeviceNotifier.EXTRA_MINUTES, 15))
        }
    }
}

/** Atrapa do testów. */
class FakeDeviceNotifier : DeviceNotifier {
    val events: MutableList<String> = mutableListOf()

    override fun smsPendingApproval(item: OutgoingSms, delivery: Delivery) {
        events += "pending:${item.commandId}:$delivery"
    }

    override fun smsScheduled(item: OutgoingSms, secondsLeft: Int, delivery: Delivery) {
        events += "scheduled:${item.commandId}:$secondsLeft:$delivery"
    }

    override fun smsFinal(item: OutgoingSms, delivery: Delivery) {
        events += "final:${item.commandId}:${item.state}"
    }

    override fun missedCall(call: CallMissed, reminderMinutes: Int, delivery: Delivery) {
        events += "missed:${call.id}:${call.attempts}:$delivery"
    }

    override fun cancelSms(commandId: String) {
        events += "cancelSms:$commandId"
    }

    override fun cancelMissedCall(id: String) {
        events += "cancelCall:$id"
    }
}

class FakeLocalSpeaker : LocalSpeaker {
    val spoken: MutableList<String> = mutableListOf()

    override fun speak(text: String): Boolean {
        spoken += text
        return true
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
