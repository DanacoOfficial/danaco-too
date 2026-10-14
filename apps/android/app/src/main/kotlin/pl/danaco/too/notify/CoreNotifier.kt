package pl.danaco.too.notify

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import pl.danaco.too.MainActivity
import pl.danaco.too.R
import pl.danaco.too.core.SessionObserver
import pl.danaco.too.core.WidgetState
import pl.danaco.too.widget.TooWidget

/**
 * Powiadomienia z rdzenia: odpowiedź Too, gdy aplikacja nie jest na ekranie (kanał „Odpowiedzi”), oraz `notify.created`
 * — decyzje, zadania, agenci (kanał „Z rdzenia”). Widżet dostaje każdy nowy stan sesji.
 */
class CoreNotifier(private val context: Context) : SessionObserver {

    init {
        create(context)
    }

    override fun onAnswerInBackground(conversationTitle: String, answer: String) {
        val short = answer.trim().ifEmpty { "Odpowiedź gotowa." }
        post(
            ANSWER_ID,
            NotificationCompat.Builder(context, CHANNEL_ANSWERS)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle("Too odpowiada: $conversationTitle")
                .setContentText(short.take(120))
                .setStyle(NotificationCompat.BigTextStyle().bigText(short.take(1200)))
                .setContentIntent(openApp(MainActivity.SCREEN_CHAT))
                .setAutoCancel(true)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE),
        )
    }

    override fun onCoreNotification(title: String, kind: String) {
        val target = when (kind) {
            "decision" -> MainActivity.SCREEN_DAY
            "memory" -> MainActivity.SCREEN_MEMORY
            else -> MainActivity.SCREEN_DAY
        }
        post(
            (EVENT_ID_BASE + (title.hashCode() and 0xFFF)),
            NotificationCompat.Builder(context, CHANNEL_CORE)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(title)
                .setContentText(kindLabel(kind))
                .setContentIntent(openApp(target))
                .setAutoCancel(true),
        )
    }

    override fun onWidgetState(state: WidgetState) {
        TooWidget.publish(context, state)
    }

    private fun kindLabel(kind: String): String = when (kind) {
        "decision" -> "Sprawa czeka na decyzję"
        "job" -> "Zadanie w kolejce"
        "agent" -> "Agent w tle"
        "memory" -> "Pamięć"
        else -> "Danaco Too"
    }

    private fun openApp(screen: String): PendingIntent = PendingIntent.getActivity(
        context,
        screen.hashCode(),
        Intent(context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra(MainActivity.EXTRA_SCREEN, screen),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    private fun post(id: Int, builder: NotificationCompat.Builder) {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        runCatching { NotificationManagerCompat.from(context).notify(id, builder.build()) }
    }

    companion object {
        const val CHANNEL_ANSWERS = "odpowiedzi"
        const val CHANNEL_CORE = "z-rdzenia"
        private const val ANSWER_ID = 2001
        private const val EVENT_ID_BASE = 3000

        fun create(context: Context) {
            context.getSystemService(NotificationManager::class.java).createNotificationChannels(
                listOf(
                    NotificationChannel(CHANNEL_ANSWERS, "Odpowiedzi Too", NotificationManager.IMPORTANCE_DEFAULT).apply {
                        description = "Odpowiedź asystenta, gdy aplikacja nie jest na ekranie."
                    },
                    NotificationChannel(CHANNEL_CORE, "Z rdzenia", NotificationManager.IMPORTANCE_DEFAULT).apply {
                        description = "Decyzje, zadania do zatwierdzenia i stan agentów w tle."
                    },
                ),
            )
        }
    }
}
