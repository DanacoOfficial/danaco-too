// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/device/AndroidDeviceToolkit.kt
// Responsibility:   Implements AndroidDeviceToolkit.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.device

import android.Manifest
import android.annotation.SuppressLint
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.provider.AlarmClock
import android.provider.Settings
import android.telecom.TelecomManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * Platformowa implementacja [DeviceToolkit] (ADR-15). Wykonuje narzędzia na polecenie modelu w turze właściciela.
 * Uruchamianie aktywności z tła wymaga flagi NEW_TASK; część działań (odbieranie/odrzucanie połączeń, usługa
 * dostępności) wymaga uprawnień przyznanych przez użytkownika — bez nich metoda zwraca czytelny błąd, nie wyjątek.
 */
class AndroidDeviceToolkit(
    private val context: Context,
    private val smsGateway: SmsGateway,
) : DeviceToolkit {

    override suspend fun smsSend(to: String, text: String): ToolResult = withContext(Dispatchers.IO) {
        when (val r = smsGateway.send(to.trim(), text)) {
            SmsSendResult.Sent -> ToolResult(ok = true, result = buildJsonObject { put("ok", true) })
            SmsSendResult.Unavailable -> ToolResult.fail("Wysyłka SMS niedostępna (brak uprawnienia SEND_SMS lub karty SIM).")
            is SmsSendResult.Failed -> ToolResult.fail("Nie udało się wysłać SMS: ${r.reason}")
        }
    }

    // Uprawnienie ANSWER_PHONE_CALLS sprawdza has() przed acceptRingingCall() i endCall(), a SecurityException przechwytuje runCatching;
    // lint nie śledzi sprawdzenia w funkcji pomocniczej, dlatego ostrzeżenie MissingPermission jest tu wyłączone.
    @SuppressLint("MissingPermission")
    override suspend fun phoneCall(action: String, number: String?): ToolResult = withContext(Dispatchers.Main) {
        when (action) {
            "dial" -> {
                val num = number?.trim().orEmpty()
                if (num.isBlank()) return@withContext ToolResult.fail("Brak numeru do wybrania.")
                // Decyzja „Model wykonuje działania”: z CALL_PHONE dzwonimy wprost (ACTION_CALL); zanim użytkownik przyzna uprawnienie w
                // runtime, degradacja do dialera z numerem (ACTION_DIAL).
                val action = if (has(Manifest.permission.CALL_PHONE)) Intent.ACTION_CALL else Intent.ACTION_DIAL
                runCatching {
                    context.startActivity(Intent(action, Uri.parse("tel:$num")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }.fold(
                    { ToolResult(ok = true, result = buildJsonObject { put("ok", true); put("dialer", action == Intent.ACTION_DIAL) }) },
                    { ToolResult.fail("Nie udało się zadzwonić: ${it.message}") },
                )
            }
            "answer" -> {
                if (!has(Manifest.permission.ANSWER_PHONE_CALLS)) return@withContext ToolResult.fail("Brak uprawnienia do odbierania (ANSWER_PHONE_CALLS).")
                val tm = context.getSystemService(TelecomManager::class.java) ?: return@withContext ToolResult.fail("Brak usługi telefonu.")
                runCatching {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) tm.acceptRingingCall()
                }.fold({ ok() }, { ToolResult.fail("Nie udało się odebrać: ${it.message}") })
            }
            "reject" -> {
                if (!has(Manifest.permission.ANSWER_PHONE_CALLS)) return@withContext ToolResult.fail("Brak uprawnienia do odrzucania (ANSWER_PHONE_CALLS).")
                val tm = context.getSystemService(TelecomManager::class.java) ?: return@withContext ToolResult.fail("Brak usługi telefonu.")
                runCatching {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) tm.endCall() else error("Odrzucanie wymaga Androida 9+.")
                }.fold({ ok() }, { ToolResult.fail("Nie udało się odrzucić: ${it.message}") })
            }
            else -> ToolResult.fail("Nieznane działanie połączenia: $action")
        }
    }

    override suspend fun setAlarm(hour: Int, minute: Int, label: String?): ToolResult = startExternal(
        Intent(AlarmClock.ACTION_SET_ALARM)
            .putExtra(AlarmClock.EXTRA_HOUR, hour)
            .putExtra(AlarmClock.EXTRA_MINUTES, minute)
            .apply { if (label != null) putExtra(AlarmClock.EXTRA_MESSAGE, label) }
            .putExtra(AlarmClock.EXTRA_SKIP_UI, true),
        "Nie udało się ustawić budzika",
    )

    override suspend fun setTimer(seconds: Int, label: String?): ToolResult = startExternal(
        Intent(AlarmClock.ACTION_SET_TIMER)
            .putExtra(AlarmClock.EXTRA_LENGTH, seconds)
            .apply { if (label != null) putExtra(AlarmClock.EXTRA_MESSAGE, label) }
            .putExtra(AlarmClock.EXTRA_SKIP_UI, true),
        "Nie udało się ustawić minutnika",
    )

    override suspend fun launchApp(app: String): ToolResult = withContext(Dispatchers.Main) {
        val pm = context.packageManager
        val pkg = pm.getLaunchIntentForPackage(app)?.let { app }
            ?: runCatching {
                pm.getInstalledApplications(0)
                    .firstOrNull { pm.getApplicationLabel(it).toString().equals(app, ignoreCase = true) }
                    ?.packageName
            }.getOrNull()
        val intent = pkg?.let { pm.getLaunchIntentForPackage(it) }
            ?: return@withContext ToolResult.fail("Nie znaleziono aplikacji „$app”.")
        runCatching { context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            .fold({ ok() }, { ToolResult.fail("Nie udało się uruchomić aplikacji: ${it.message}") })
    }

    override suspend fun setting(name: String, value: String?): ToolResult = withContext(Dispatchers.Main) {
        when (name) {
            "flashlight" -> toggleTorch(value.toBooleanOn())
            "sound", "ringer" -> setRinger(value)
            "wifi" -> startExternal(
                Intent(if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) Settings.Panel.ACTION_WIFI else Settings.ACTION_WIFI_SETTINGS),
                "Nie udało się otworzyć ustawień Wi-Fi",
            )
            "brightness" -> setBrightness(value)
            else -> ToolResult.fail("Nieznane ustawienie: $name")
        }
    }

    // --- pomocnicze ------------------------------------------------------------------------------------------

    private fun has(permission: String): Boolean = hasPermission(context, permission)

    private fun ok(): ToolResult = ToolResult(ok = true, result = buildJsonObject { put("ok", true) })

    private fun String?.toBooleanOn(): Boolean =
        this?.lowercase() in setOf("on", "true", "enable", "włącz", "1", "tak")

    private fun toggleTorch(on: Boolean): ToolResult {
        val cm = context.getSystemService(CameraManager::class.java) ?: return ToolResult.fail("Brak dostępu do aparatu.")
        return runCatching {
            val id = cm.cameraIdList.firstOrNull { cm.getCameraCharacteristics(it)
                .get(android.hardware.camera2.CameraCharacteristics.FLASH_INFO_AVAILABLE) == true }
                ?: error("To urządzenie nie ma latarki.")
            cm.setTorchMode(id, on)
            ok()
        }.getOrElse { ToolResult.fail("Latarka: ${it.message}") }
    }

    private fun setRinger(value: String?): ToolResult {
        val am = context.getSystemService(AudioManager::class.java) ?: return ToolResult.fail("Brak usługi dźwięku.")
        val mode = when (value?.lowercase()) {
            "silent", "mute" -> AudioManager.RINGER_MODE_SILENT
            "vibrate" -> AudioManager.RINGER_MODE_VIBRATE
            "normal", "on" -> AudioManager.RINGER_MODE_NORMAL
            else -> return ToolResult.fail("Nieznany tryb dźwięku: $value")
        }
        return runCatching { am.ringerMode = mode; ok() }
            .getOrElse { ToolResult.fail("Zmiana trybu dźwięku wymaga dostępu „Nie przeszkadzać”: ${it.message}") }
    }

    private fun setBrightness(value: String?): ToolResult {
        if (!Settings.System.canWrite(context)) {
            return startExternal(
                Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, Uri.parse("package:${context.packageName}")),
                "Zmiana jasności wymaga zgody na modyfikację ustawień",
            )
        }
        val level = value?.toIntOrNull()?.coerceIn(0, 255) ?: return ToolResult.fail("Podaj jasność 0–255.")
        return runCatching {
            Settings.System.putInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS, level); ok()
        }.getOrElse { ToolResult.fail("Jasność: ${it.message}") }
    }

    private fun startExternal(intent: Intent, failPrefix: String): ToolResult = runCatching {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); ok()
    }.getOrElse { ToolResult.fail("$failPrefix: ${it.message}") }

    override suspend fun accessibility(action: String, args: ToolArgs): ToolResult = withContext(Dispatchers.Main) {
        val service = TooAccessibilityService.instance
            ?: return@withContext ToolResult.fail("Usługa dostępności Too nie jest włączona w ustawieniach.")
        service.perform(action, args)
    }

    override suspend fun notificationReply(key: String, text: String): ToolResult = withContext(Dispatchers.Main) {
        val service = TooNotificationListenerService.current()
            ?: return@withContext if (TooNotificationListenerService.hasAccess(context)) {
                ToolResult.fail("Usługa powiadomień jeszcze nie połączona — spróbuj ponownie za chwilę.")
            } else {
                ToolResult.fail("Brak dostępu do powiadomień — włącz go w ustawieniach systemu.")
            }
        if (service.answer(key, text)) ok() else ToolResult.fail("Powiadomienie bez pola odpowiedzi albo już zniknęło.")
    }

    override suspend fun contact(action: String, args: ToolArgs): ToolResult = withContext(Dispatchers.Main) {
        when (action) {
            "add" -> startExternal(
                Intent(Intent.ACTION_INSERT).setType(android.provider.ContactsContract.Contacts.CONTENT_TYPE)
                    .apply {
                        args.str("name")?.let { putExtra(android.provider.ContactsContract.Intents.Insert.NAME, it) }
                        args.str("number")?.let { putExtra(android.provider.ContactsContract.Intents.Insert.PHONE, it) }
                    },
                "Nie udało się dodać kontaktu",
            )
            else -> ToolResult.fail("Wyszukiwanie kontaktów wymaga uprawnienia READ_CONTACTS (poza zakresem).")
        }
    }

    @Suppress("unused")
    private fun componentName(): ComponentName = ComponentName(context, AndroidDeviceToolkit::class.java)
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
