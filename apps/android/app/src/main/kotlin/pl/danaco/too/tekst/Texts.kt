// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.tekst

import android.content.Context
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject

/**
 * Teksty klienta Android z jednego źródła: `contracts/schemas/text-pl.json` (eksport `apps/web/src/text/pl.ts`), blok
 * `teksty.android`. Plik trafia do APK jako `assets/text-pl.json` (zadanie Gradle `kopiujTekstyPl`).
 * Klucz to ścieżka z kropkami względem `teksty.android`, np. `asystent.mow`. Typografię (spacje niełamliwe) nakłada
 * eksport; parametry `{nazwa}` podstawia [t].
 */
object Teksty {
    @Volatile
    private var android: JsonObject = JsonObject(emptyMap())

    /** Wczytuje zasób raz, przy starcie procesu (TooApplication). */
    fun wczytaj(context: Context) {
        val tekst = runCatching { context.assets.open("text-pl.json").bufferedReader(Charsets.UTF_8).use { it.readText() } }.getOrNull()
        if (tekst != null) ustaw(tekst)
    }

    /** Ustawia zestaw z treści pliku text-pl.json (także w testach jednostkowych). */
    fun ustaw(json: String) {
        val calosc = Json.parseToJsonElement(json).jsonObject
        android = (calosc["teksty"] as? JsonObject)?.get("android") as? JsonObject ?: JsonObject(emptyMap())
    }

    /** Czy klucz istnieje (testy). */
    fun ma(klucz: String): Boolean = znajdz(klucz) is JsonPrimitive

    /** Tekst dla klucza; brak klucza zwraca sam klucz (widoczny błąd zamiast awarii). */
    fun t(klucz: String, vararg parametry: Pair<String, Any>): String {
        val wartosc = (znajdz(klucz) as? JsonPrimitive)?.content ?: return klucz
        if (parametry.isEmpty()) return wartosc
        var wynik = wartosc
        for ((nazwa, v) in parametry) wynik = wynik.replace("{$nazwa}", v.toString())
        // Liczba podstawiona przed słowem lub jednostką: spacja niełamliwa (jak typografia() w pl.ts).
        return wynik.replace(Regex("(\\d) (?=[\\p{L}%])"), "$1\u00A0")
    }

    private fun znajdz(klucz: String): JsonElement? {
        var biezacy: JsonElement? = android
        for (czesc in klucz.split('.')) biezacy = (biezacy as? JsonObject)?.get(czesc) ?: return null
        return biezacy
    }
}
