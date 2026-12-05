// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/core/Signing.kt
// Responsibility:   Implements Signing.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.core

import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * Teksty podpisywane kluczem urządzenia (decyzja „Uwierzytelnienie urządzeń”) — te same co w kliencie web (`apps/web/src/core/signature.ts`)
 * i w rdzeniu (`services/core/src/danaco_too/auth.py`). Funkcje czyste, testowane jednostkowo.
 */
object Signing {
    const val REQUEST_PREFIX = "DANACO-TOO-V1"
    const val WS_PREFIX = "DANACO-TOO-WS-V1"
    const val CONFIRM_PREFIX = "DANACO-TOO-CONFIRM-V1"

    /** Identyfikator w tekście podpisu przy rejestracji (dowód posiadania klucza z ciała). */
    const val REGISTER_ID = "register"

    private val random = SecureRandom()

    fun sha256Hex(data: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(data).joinToString("") { "%02x".format(it) }

    fun sha256Hex(text: String): String = sha256Hex(text.toByteArray(Charsets.UTF_8))

    fun base64(data: ByteArray): String = Base64.getEncoder().encodeToString(data)

    /** Jednorazowa wartość 32 znaków [A-Za-z0-9_-] (rdzeń przyjmuje 16–64). */
    fun nonce(): String {
        val bytes = ByteArray(24).also(random::nextBytes)
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
    }

    /** Tekst podpisu żądania HTTP: prefiks, METODA, cel (ścieżka z zapytaniem), SHA-256 ciała, czas, nonce, deviceId. */
    fun requestText(method: String, target: String, body: ByteArray, timestamp: Long, nonce: String, deviceId: String): String =
        listOf(REQUEST_PREFIX, method.uppercase(), target, sha256Hex(body), timestamp.toString(), nonce, deviceId).joinToString("\n")

    fun challengeText(nonce: String, deviceId: String): String = "$WS_PREFIX\n$nonce\n$deviceId"

    fun confirmationText(deviceId: String, action: String, bodyHash: String, timestamp: Long): String =
        listOf(CONFIRM_PREFIX, deviceId, action, bodyHash, timestamp.toString()).joinToString("\n")

    /**
     * Kanoniczny JSON jak w rdzeniu (`json.dumps(sort_keys=True, ensure_ascii=False, separators=(",", ":"))`):
     * klucze posortowane, bez spacji, znaki spoza ASCII bez ucieczki.
     */
    fun canonicalJson(element: JsonElement): String = when (element) {
        is JsonObject -> element.keys.sorted().joinToString(",", "{", "}") { key ->
            JsonPrimitive(key).toString() + ":" + canonicalJson(element.getValue(key))
        }
        is JsonArray -> element.joinToString(",", "[", "]") { canonicalJson(it) }
        JsonNull -> "null"
        is JsonPrimitive -> element.toString()
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
