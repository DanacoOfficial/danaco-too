// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/assistant/AssistantSystem.kt
// Responsibility:   Implements AssistantSystem.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.assistant

import android.Manifest
import android.app.PendingIntent
import android.app.StatusBarManager
import android.app.role.RoleManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.RemoteInput
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import pl.danaco.too.R
import pl.danaco.too.TooApplication
import pl.danaco.too.core.BubbleState
import pl.danaco.too.core.CoreApiException
import pl.danaco.too.core.Role
import pl.danaco.too.notify.CoreNotifier
import pl.danaco.too.text.Texts

/** Rola domyślnego asystenta (ROLE_ASSISTANT): stan i droga do ustawień systemu. */
object AssistantRole {
    fun isHeld(context: Context): Boolean {
        val rm = context.getSystemService(RoleManager::class.java) ?: return false
        return rm.isRoleAvailable(RoleManager.ROLE_ASSISTANT) && rm.isRoleHeld(RoleManager.ROLE_ASSISTANT)
    }

    /**
     * Rola asystenta nie jest „requestable” (system nie pokazuje okna prośby), więc prowadzimy do ekranu wyboru
     * domyślnego asystenta cyfrowego; zapasowo — do listy aplikacji domyślnych.
     */
    fun intents(): List<Intent> = listOf(
        Intent(Settings.ACTION_VOICE_INPUT_SETTINGS),
        Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS),
        Intent(Settings.ACTION_SETTINGS),
    ).map { it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }

    fun openSettings(context: Context) {
        for (i in intents()) if (runCatching { context.startActivity(i) }.isSuccess) return
    }
}

/** Optymalizacja baterii (Doze): stan i prośba o wyłączenie dla Too. */
object Battery {
    fun withoutOptimization(context: Context): Boolean =
        context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName)

    fun intent(context: Context): Intent =
        Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
}

/** Kafelek szybkich ustawień „Too”: jedno dotknięcie otwiera panel asystenta i nasłuch. */
class TooTileService : TileService() {
    override fun onStartListening() {
        super.onStartListening()
        qsTile?.apply {
            label = Texts.t("tile.label")
            subtitle = Texts.t("tile.description")
            state = Tile.STATE_INACTIVE
            updateTile()
        }
    }

    override fun onClick() {
        super.onClick()
        val intent = AssistantActivity.intent(this, SOURCE_TILE)
        startActivityAndCollapse(PendingIntent.getActivity(this, 41, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    }

    companion object {
        const val SOURCE_TILE = "tile"

        /** Prośba systemu o dodanie kafelka (Android 13+). */
        fun ask(context: Context, result: (Boolean) -> Unit) {
            val sbm = context.getSystemService(StatusBarManager::class.java) ?: return result(false)
            sbm.requestAddTileService(
                ComponentName(context, TooTileService::class.java),
                Texts.t("tile.label"),
                Icon.createWithResource(context, R.drawable.ic_mic),
                context.mainExecutor,
            ) { code ->
                result(code == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED || code == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED)
            }
        }
    }
}

/**
 * Odpowiedź wpisana w powiadomieniu „Odpowiedź Too” (RemoteInput): trafia do tej samej rozmowy; odpowiedź asystenta
 * przyjdzie kolejnym powiadomieniem. Powiadomienie pokazuje wysłany tekst jako historię odpowiedzi.
 */
class NotificationAnswerReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_ANSWER) return
        val text = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(ANSWER_KEY)?.toString()?.trim()
        if (text.isNullOrEmpty()) return
        val conversation = intent.getStringExtra(EXTRA_CONVERSATION).orEmpty()
        val result = goAsync()
        val container = (context.applicationContext as TooApplication).container
        CoroutineScope(SupervisorJob() + Dispatchers.Default).launch {
            try {
                val ok = try {
                    // Limit czasu: odbiornik nie może trzymać goAsync w nieskończoność (ryzyko ANR/zabicia procesu).
                    kotlinx.coroutines.withTimeout(LIMIT_MS) {
                        container.session.start()
                        if (conversation.isNotEmpty()) container.session.ensureConversation(conversation)
                        container.session.send(text)
                        container.session.conversation.value.bubbles.lastOrNull { it.role == Role.User }?.state != BubbleState.Failed
                    }
                } catch (_: CoreApiException) {
                    false
                } catch (_: kotlinx.coroutines.TimeoutCancellationException) {
                    false
                }
                runCatching { confirm(context, text, ok) }
            } finally {
                // finish() zawsze — także po błędzie, limicie czasu czy anulowaniu.
                result.finish()
            }
        }
    }

    private fun confirm(context: Context, text: String, ok: Boolean) {
        // Bez zgody na powiadomienia potwierdzenie nie jest pokazywane; odpowiedź i tak trafia do rozmowy.
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val n = NotificationCompat.Builder(context, CoreNotifier.CHANNEL_ANSWERS)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(Texts.t("assistant.title"))
            .setContentText(if (ok) Texts.t("notification.sent", "text" to text) else Texts.t("notification.notSent"))
            .setRemoteInputHistory(if (ok) arrayOf<CharSequence>(text) else null)
            .setSilent(true)
            .setTimeoutAfter(if (ok) 8_000 else 0)
            .build()
        runCatching { NotificationManagerCompat.from(context).notify(CoreNotifier.ANSWER_ID, n) }
    }

    companion object {
        const val ACTION_ANSWER = "pl.danaco.too.action.ANSWER"
        const val ANSWER_KEY = "answer"
        const val EXTRA_CONVERSATION = "conversation"
        private const val LIMIT_MS = 9_000L
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
