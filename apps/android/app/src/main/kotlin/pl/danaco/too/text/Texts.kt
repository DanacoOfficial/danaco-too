// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/text/Texts.kt
// Responsibility:   Implements Texts.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.text

import android.content.Context
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject

/**
 * Teksty klienta Android z jednego źródła: `contracts/schemas/text-pl.json` (eksport `apps/web/src/text/pl.ts`), blok
 * `texts.android`. Plik trafia do APK jako `assets/text-pl.json` (zadanie Gradle `copyPolishTexts`).
 * Klucz to ścieżka z kropkami względem `texts.android`, np. `assistant.speak`. Typografię (spacje niełamliwe) nakłada
 * eksport; parametry `{name}` podstawia [t].
 */
object Texts {
    @Volatile
    private var android: JsonObject = JsonObject(emptyMap())

    /** Wczytuje zasób raz, przy starcie procesu (TooApplication). */
    fun load(context: Context) {
        val text = runCatching { context.assets.open("text-pl.json").bufferedReader(Charsets.UTF_8).use { it.readText() } }.getOrNull()
        if (text != null) set(text)
    }

    /** Ustawia zestaw z treści pliku text-pl.json (także w testach jednostkowych). */
    fun set(json: String) {
        val whole = Json.parseToJsonElement(json).jsonObject
        android = (whole["texts"] as? JsonObject)?.get("android") as? JsonObject ?: JsonObject(emptyMap())
    }

    /** Czy klucz istnieje (testy). */
    fun has(key: String): Boolean = find(key) is JsonPrimitive

    /** Tekst dla klucza; brak klucza zwraca sam klucz (widoczny błąd zamiast awarii). */
    fun t(key: String, vararg params: Pair<String, Any>): String {
        val value = (find(key) as? JsonPrimitive)?.content ?: return key
        if (params.isEmpty()) return value
        var result = value
        for ((name, v) in params) result = result.replace("{$name}", v.toString())
        // Liczba podstawiona przed słowem lub jednostką: spacja niełamliwa (jak typografia() w pl.ts).
        return result.replace(Regex("(\\d) (?=[\\p{L}%])"), "$1\u00A0")
    }

    private fun find(key: String): JsonElement? {
        var current: JsonElement? = android
        for (part in key.split('.')) current = (current as? JsonObject)?.get(part) ?: return null
        return current
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
