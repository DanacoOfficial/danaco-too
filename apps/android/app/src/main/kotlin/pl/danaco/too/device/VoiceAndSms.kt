// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/device/VoiceAndSms.kt
// Responsibility:   Implements VoiceAndSms.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.device

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow

/** Wynik jednorazowego nasłuchu głosu. */
sealed interface VoiceResult {
    data class Transcript(val text: String) : VoiceResult

    data object Unavailable : VoiceResult

    data class Failed(val reason: String) : VoiceResult
}

/**
 * Wejście głosowe (moduł 2). Implementacja: `voice/CoreVoiceInput` (AudioRecord, rozpoznawanie przez rdzeń); atrapa służy podglądom i testom.
 */
interface VoiceInput {
    val isAvailable: Boolean

    /** Czy aplikacja ma zgodę na mikrofon (ekran prosi o nią przed pierwszym nasłuchem). */
    fun hasPermission(): Boolean = true

    suspend fun listenOnce(): VoiceResult

    /** Prosi o zakończenie trwającego nasłuchu (drugie dotknięcie mikrofonu). */
    fun finish() {}
}

/** Domyślna: głos jeszcze niedostępny. */
object UnavailableVoiceInput : VoiceInput {
    override val isAvailable: Boolean = false

    override suspend fun listenOnce(): VoiceResult = VoiceResult.Unavailable
}

/** Atrapa: zwraca zadany tekst. */
class FakeVoiceInput(private val transcript: String = "Co z kopią bazy po nocy?") : VoiceInput {
    override val isAvailable: Boolean = true

    override suspend fun listenOnce(): VoiceResult = VoiceResult.Transcript(transcript)
}

data class IncomingSms(val from: String, val body: String, val receivedAtEpochMs: Long)

sealed interface SmsSendResult {
    data object Sent : SmsSendResult

    data object Unavailable : SmsSendResult

    data class Failed(val reason: String) : SmsSendResult
}

/**
 * Brama SMS (moduł 5). Implementacja: `AndroidSms` (odbiór BroadcastReceiver, wysyłka SmsManager);
 * wysyłka SMS wymaga zatwierdzenia przez Danaco Official według poziomu autonomii.
 */
interface SmsGateway {
    val canSend: Boolean

    val incoming: Flow<IncomingSms>

    suspend fun send(to: String, body: String): SmsSendResult
}

object UnavailableSmsGateway : SmsGateway {
    override val canSend: Boolean = false
    override val incoming: Flow<IncomingSms> = emptyFlow()

    override suspend fun send(to: String, body: String): SmsSendResult = SmsSendResult.Unavailable
}

/** Atrapa: zapisuje wysłane wiadomości. */
class FakeSmsGateway(override val incoming: Flow<IncomingSms> = emptyFlow()) : SmsGateway {
    val sent: MutableList<Pair<String, String>> = mutableListOf()
    override val canSend: Boolean = true

    override suspend fun send(to: String, body: String): SmsSendResult {
        sent += to to body
        return SmsSendResult.Sent
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
