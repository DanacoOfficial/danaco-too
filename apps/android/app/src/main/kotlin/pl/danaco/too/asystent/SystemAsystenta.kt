// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.asystent

import android.app.PendingIntent
import android.app.StatusBarManager
import android.app.role.RoleManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.RemoteInput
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
import pl.danaco.too.tekst.Teksty

/** Rola domyślnego asystenta (ROLE_ASSISTANT): stan i droga do ustawień systemu. */
object RolaAsystenta {
    fun jest(context: Context): Boolean {
        val rm = context.getSystemService(RoleManager::class.java) ?: return false
        return rm.isRoleAvailable(RoleManager.ROLE_ASSISTANT) && rm.isRoleHeld(RoleManager.ROLE_ASSISTANT)
    }

    /**
     * Rola asystenta nie jest „requestable” (system nie pokazuje okna prośby), więc prowadzimy do ekranu wyboru
     * domyślnego asystenta cyfrowego; zapasowo — do listy aplikacji domyślnych.
     */
    fun intencje(): List<Intent> = listOf(
        Intent(Settings.ACTION_VOICE_INPUT_SETTINGS),
        Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS),
        Intent(Settings.ACTION_SETTINGS),
    ).map { it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }

    fun otworzUstawienia(context: Context) {
        for (i in intencje()) if (runCatching { context.startActivity(i) }.isSuccess) return
    }
}

/** Optymalizacja baterii (Doze): stan i prośba o wyłączenie dla Too. */
object Bateria {
    fun bezOptymalizacji(context: Context): Boolean =
        context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName)

    fun intencja(context: Context): Intent =
        Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
}

/** Kafelek szybkich ustawień „Too”: jedno dotknięcie otwiera panel asystenta i nasłuch. */
class TooKafelekService : TileService() {
    override fun onStartListening() {
        super.onStartListening()
        qsTile?.apply {
            label = Teksty.t("kafelek.etykieta")
            subtitle = Teksty.t("kafelek.opis")
            state = Tile.STATE_INACTIVE
            updateTile()
        }
    }

    override fun onClick() {
        super.onClick()
        val intent = AsystentActivity.intencja(this, ZRODLO_KAFELEK)
        startActivityAndCollapse(PendingIntent.getActivity(this, 41, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    }

    companion object {
        const val ZRODLO_KAFELEK = "kafelek"

        /** Prośba systemu o dodanie kafelka (Android 13+). */
        fun popros(context: Context, wynik: (Boolean) -> Unit) {
            val sbm = context.getSystemService(StatusBarManager::class.java) ?: return wynik(false)
            sbm.requestAddTileService(
                ComponentName(context, TooKafelekService::class.java),
                Teksty.t("kafelek.etykieta"),
                Icon.createWithResource(context, R.drawable.ic_mic),
                context.mainExecutor,
            ) { kod ->
                wynik(kod == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED || kod == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED)
            }
        }
    }
}

/**
 * Odpowiedź wpisana w powiadomieniu „Odpowiedź Too” (RemoteInput): trafia do tej samej rozmowy; odpowiedź asystenta
 * przyjdzie kolejnym powiadomieniem. Powiadomienie pokazuje wysłany tekst jako historię odpowiedzi.
 */
class OdpowiedzZPowiadomieniaReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_ODPOWIEDZ) return
        val tekst = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(KLUCZ_ODPOWIEDZI)?.toString()?.trim()
        if (tekst.isNullOrEmpty()) return
        val rozmowa = intent.getStringExtra(EXTRA_ROZMOWA).orEmpty()
        val wynik = goAsync()
        val container = (context.applicationContext as TooApplication).container
        CoroutineScope(SupervisorJob() + Dispatchers.Default).launch {
            try {
                val ok = try {
                    // Limit czasu: odbiornik nie może trzymać goAsync w nieskończoność (ryzyko ANR/zabicia procesu).
                    kotlinx.coroutines.withTimeout(OGRANICZENIE_MS) {
                        container.session.start()
                        if (rozmowa.isNotEmpty()) container.session.ensureConversation(rozmowa)
                        container.session.send(tekst)
                        container.session.conversation.value.bubbles.lastOrNull { it.role == Role.User }?.state != BubbleState.Failed
                    }
                } catch (_: CoreApiException) {
                    false
                } catch (_: kotlinx.coroutines.TimeoutCancellationException) {
                    false
                }
                runCatching { potwierdz(context, tekst, ok) }
            } finally {
                // finish() zawsze — także po błędzie, limicie czasu czy anulowaniu.
                wynik.finish()
            }
        }
    }

    private fun potwierdz(context: Context, tekst: String, ok: Boolean) {
        val n = NotificationCompat.Builder(context, CoreNotifier.CHANNEL_ANSWERS)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(Teksty.t("asystent.tytul"))
            .setContentText(if (ok) Teksty.t("powiadomienie.wyslano", "tekst" to tekst) else Teksty.t("powiadomienie.nieWyslano"))
            .setRemoteInputHistory(if (ok) arrayOf<CharSequence>(tekst) else null)
            .setSilent(true)
            .setTimeoutAfter(if (ok) 8_000 else 0)
            .build()
        runCatching { NotificationManagerCompat.from(context).notify(CoreNotifier.ANSWER_ID, n) }
    }

    companion object {
        const val ACTION_ODPOWIEDZ = "pl.danaco.too.action.ODPOWIEDZ"
        const val KLUCZ_ODPOWIEDZI = "odpowiedz"
        const val EXTRA_ROZMOWA = "rozmowa"
        private const val OGRANICZENIE_MS = 9_000L
    }
}
