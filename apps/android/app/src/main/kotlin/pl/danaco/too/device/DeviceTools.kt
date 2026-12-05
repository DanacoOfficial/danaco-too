// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/device/DeviceTools.kt
// Responsibility:   Implements DeviceTools.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.device

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/** Wynik wykonania narzędzia urządzenia (mapowany na DeviceActionResult). */
data class ToolResult(val ok: Boolean, val result: JsonElement? = null, val error: String? = null) {
    companion object {
        val OK = ToolResult(ok = true)
        fun fail(reason: String) = ToolResult(ok = false, error = reason)
    }
}

/** Pomocniczy odczyt argumentów narzędzia (DeviceAction.args to dowolny JSON). */
class ToolArgs(private val obj: JsonObject) {
    fun str(name: String): String? = (obj[name] as? JsonPrimitive)?.contentOrNull
    fun int(name: String): Int? = (obj[name] as? JsonPrimitive)?.intOrNull
    fun bool(name: String): Boolean? = (obj[name] as? JsonPrimitive)?.booleanOrNull
    fun req(name: String): String = str(name) ?: error("Brak wymaganego argumentu „$name”.")

    companion object {
        fun of(args: JsonElement): ToolArgs = ToolArgs(runCatching { args.jsonObject }.getOrDefault(JsonObject(emptyMap())))
    }
}

/**
 * Narzędzia urządzenia Android wykonywane na polecenie modelu (decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”, punkty „Model ma narzędzia i sam je wywołuje” i „Wykonanie narzędzi”). Każda metoda zawieszana,
 * zwraca [ToolResult]. Implementacja platformowa ([AndroidDeviceToolkit]) używa API Androida; w testach — atrapa.
 * Nazwy narzędzi odpowiadają rejestrowi w kontrakcie (sms.send, phone.call); pozostałe są wyprzedzeniem decyzji „Model wykonuje działania (pełna autonomia na polecenie właściciela)”
 * i wejdą do rejestru przy kolejnej wersji kontraktu.
 */
interface DeviceToolkit {
    /** sms.send — wyślij SMS. */
    suspend fun smsSend(to: String, text: String): ToolResult

    /** phone.call — dzwoń (dial), odbierz (answer), odrzuć (reject). */
    suspend fun phoneCall(action: String, number: String?): ToolResult

    /** notification.reply — odpowiedz na powiadomienie innej aplikacji (akcja RemoteInput przez usługę dostępu do powiadomień). */
    suspend fun notificationReply(key: String, text: String): ToolResult = ToolResult.fail("Odpowiadanie na powiadomienia niedostępne.")

    /** alarm.set / timer.set — budzik albo minutnik. */
    suspend fun setAlarm(hour: Int, minute: Int, label: String?): ToolResult = ToolResult.fail("Budzik niedostępny.")
    suspend fun setTimer(seconds: Int, label: String?): ToolResult = ToolResult.fail("Minutnik niedostępny.")

    /** app.launch — uruchom aplikację (nazwa pakietu albo widoczna nazwa). */
    suspend fun launchApp(app: String): ToolResult = ToolResult.fail("Uruchamianie aplikacji niedostępne.")

    /** settings.set — Wi-Fi / dźwięk / latarka / jasność. */
    suspend fun setting(name: String, value: String?): ToolResult = ToolResult.fail("Zmiana ustawień niedostępna.")

    /** contacts.add / contacts.find — kontakty. */
    suspend fun contact(action: String, args: ToolArgs): ToolResult = ToolResult.fail("Kontakty niedostępne.")

    /** accessibility.action — sterowanie dowolną aplikacją przez usługę dostępności (klik, tekst, akcje globalne). */
    suspend fun accessibility(action: String, args: ToolArgs): ToolResult = ToolResult.fail("Usługa dostępności niewłączona.")
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
