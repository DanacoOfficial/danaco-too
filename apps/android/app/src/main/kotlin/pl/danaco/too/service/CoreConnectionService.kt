// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/service/CoreConnectionService.kt
// Responsibility:   Implements CoreConnectionService.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.service

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch
import pl.danaco.too.MainActivity
import pl.danaco.too.R
import pl.danaco.too.TooApplication
import pl.danaco.too.assistant.AssistantActivity
import pl.danaco.too.assistant.EdgeOverlay
import pl.danaco.too.text.Texts
import pl.danaco.too.client.ConnectionState
import pl.danaco.too.notify.Channels

/**
 * Usługa pierwszoplanowa utrzymująca połączenie z rdzeniem, kolejkę SMS i nasłuch połączeń.
 * Typ `remoteMessaging` (API 34+) — wymiana wiadomości między urządzeniami, bez limitu czasu typu `dataSync`;
 * na czas rozmowy głosowej dołącza `microphone` (tylko gdy aplikacja jest na ekranie i ma zgodę).
 */
class CoreConnectionService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var voiceMode = false
    private var overlay: EdgeOverlay? = null
    private var network: ConnectivityManager.NetworkCallback? = null

    override fun onCreate() {
        super.onCreate()
        val container = (application as TooApplication).container
        Channels.create(this)
        container.coordinator.start()
        container.callMonitor.start()
        // Sesja z serwerem także bez otwartej aplikacji (start po restarcie telefonu, praca w tle).
        container.session.start()
        // Powrót sieci = natychmiastowe ponowne połączenie kanału zdarzeń (zamiast czekać na kolejną próbę).
        network = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) = container.session.reconnectNow()
        }.also { cb -> runCatching { getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(cb) } }
        overlay = EdgeOverlay(this, container.session, container.assistant)
        scope.launch(Dispatchers.Main) {
            container.assistant.state.collect { overlay?.refresh() }
        }
        scope.launch {
            container.repository.connection.map { it.label() }.distinctUntilChanged().collect { label ->
                startForegroundCompat(buildNotification(label))
            }
        }
        scope.launch {
            combine(container.settings.settings, container.assistant.state) { u, a -> u.keepConnected || a.overlay }
                .distinctUntilChanged()
                .collect { required -> if (!required) stopSelf() }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_VOICE_ON -> voiceMode = true
            ACTION_VOICE_OFF -> voiceMode = false
            ACTION_OVERLAY -> overlay?.refresh()
        }
        startForegroundCompat(buildNotification(null))
        return START_STICKY
    }

    private fun startForegroundCompat(notification: Notification) {
        var type = ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING
        val micGranted = ContextCompat.checkSelfPermission(this, android.Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        if (voiceMode && micGranted) type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
        runCatching { startForeground(NOTIFICATION_ID, notification, type) }
    }

    private var lastLabel: String = ""

    private fun buildNotification(label: String?): Notification {
        if (label != null) lastLabel = label
        val open = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, Channels.SERVICE)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(getString(R.string.notif_service_title))
            .setContentText(lastLabel.ifEmpty { getString(R.string.notif_service_connecting) })
            .setContentIntent(open)
            .addAction(
                NotificationCompat.Action.Builder(
                    R.drawable.ic_mic,
                    Texts.t("notification.speak"),
                    PendingIntent.getActivity(
                        this,
                        40,
                        AssistantActivity.intent(this, "notification-stale"),
                        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
                    ),
                ).build(),
            )
            .setOngoing(true)
            .setSilent(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }

    private fun ConnectionState.label(): String = getString(
        when (this) {
            ConnectionState.Connected -> R.string.notif_service_connected
            ConnectionState.Connecting -> R.string.notif_service_connecting
            is ConnectionState.Reconnecting -> R.string.notif_service_reconnecting
            ConnectionState.Disconnected -> R.string.notif_service_disconnected
        },
    )

    override fun onDestroy() {
        overlay?.hide()
        overlay = null
        network?.let { cb -> runCatching { getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(cb) } }
        (application as TooApplication).container.callMonitor.stop()
        scope.cancel()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        const val NOTIFICATION_ID = 10
        const val ACTION_VOICE_ON = "pl.danaco.too.action.VOICE_ON"
        const val ACTION_VOICE_OFF = "pl.danaco.too.action.VOICE_OFF"
        const val ACTION_OVERLAY = "pl.danaco.too.action.OVERLAY"

        /** Czy usługa ma działać: połączenie w tle albo nakładka krawędzi (jej gospodarzem jest ta usługa). */
        fun required(context: Context): Boolean {
            val c = (context.applicationContext as TooApplication).container
            return c.settings.settings.value.keepConnected || c.assistant.state.value.overlay
        }

        /** Uruchamia lub zatrzymuje usługę według ustawienia. Start spoza ekranu może zostać odrzucony przez system. */
        fun sync(context: Context, keepConnected: Boolean, action: String? = null) {
            val intent = Intent(context, CoreConnectionService::class.java).setAction(action)
            if (keepConnected) {
                runCatching { ContextCompat.startForegroundService(context, intent) }
            } else {
                context.stopService(intent)
            }
        }
    }
}

/** Start usługi po restarcie telefonu i aktualizacji aplikacji (typ remoteMessaging jest dozwolony po BOOT_COMPLETED). */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        val container = (context.applicationContext as TooApplication).container
        if (CoreConnectionService.required(context)) CoreConnectionService.sync(context, true)
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
