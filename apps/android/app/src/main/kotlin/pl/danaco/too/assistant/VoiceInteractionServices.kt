// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/assistant/VoiceInteractionServices.kt
// Responsibility:   Implements VoiceInteractionServices.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.assistant

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.speech.RecognitionService
import android.speech.SpeechRecognizer
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import pl.danaco.too.TooApplication
import pl.danaco.too.voice.AudioRecordCapture

/**
 * Usługa asystenta systemowego (rola `android.app.role.ASSISTANT`). System wiąże ją na stałe, gdy Too jest domyślnym
 * asystentem; przytrzymanie przycisku bocznego / zasilania, gest asystenta i `KEYCODE_ASSIST` otwierają sesję
 * [TooSesjaService] — także przy zablokowanym ekranie (`supportsLaunchVoiceAssistFromKeyguard`).
 */
class TooAssistantService : VoiceInteractionService() {
    override fun onReady() {
        super.onReady()
        // Proces asystenta żyje, dopóki system trzyma powiązanie: dobry moment, by wznowić połączenie z serwerem.
        (application as TooApplication).container.session.start()
    }
}

/** Fabryka sesji asystenta. */
class TooSessionService : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?): VoiceInteractionSession = TooSession(this)
}

/**
 * Sesja asystenta: nie rysuje własnego okna, tylko otwiera panel [AsystentActivity] (nad ekranem blokady) i od razu
 * zaczyna nasłuch. Źródło wywołania trafia do panelu (dziennik, testy).
 */
class TooSession(context: Context) : VoiceInteractionSession(context) {
    override fun onShow(args: Bundle?, showFlags: Int) {
        super.onShow(args, showFlags)
        val intent = AssistantActivity.intent(context, SOURCE_SESSION)
            .putExtra(AssistantActivity.EXTRA_SESSION_FLAGS, showFlags)
        runCatching { startAssistantActivity(intent) }
            .onFailure { context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        hide()
    }

    companion object {
        const val SOURCE_SESSION = "session-assistant"
    }
}

/**
 * Rozpoznawanie mowy wymagane przez definicję asystenta (`recognitionService`): ten sam serwer Too co panel
 * (`/api/voice/recognize`), jedna wypowiedź do ciszy.
 */
class TooRecognitionService : RecognitionService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var work: Job? = null

    override fun onStartListening(recognizerIntent: Intent?, listener: Callback) {
        val container = (application as TooApplication).container
        val microphone = AndroidMicrophone(AudioRecordCapture(this))
        val server = TooServer(container.session)
        work?.cancel()
        work = scope.launch {
            if (!microphone.hasConsent()) {
                runCatching { listener.error(SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) }
                return@launch
            }
            runCatching { listener.readyForSpeech(Bundle()) }
            val pcm = microphone.recordUtterance { false }
            if (pcm == null) {
                runCatching { listener.error(SpeechRecognizer.ERROR_AUDIO) }
                return@launch
            }
            if (pcm.isEmpty()) {
                runCatching { listener.error(SpeechRecognizer.ERROR_SPEECH_TIMEOUT) }
                return@launch
            }
            runCatching { listener.endOfSpeech() }
            val text = try {
                server.recognize(pcm)
            } catch (e: VoiceError) {
                runCatching { listener.error(if (e.problem == Problem.CONNECTION) SpeechRecognizer.ERROR_NETWORK else SpeechRecognizer.ERROR_SERVER) }
                return@launch
            }
            if (text.isBlank()) {
                runCatching { listener.error(SpeechRecognizer.ERROR_NO_MATCH) }
                return@launch
            }
            runCatching {
                listener.results(Bundle().apply { putStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION, arrayListOf(text)) })
            }
        }
    }

    override fun onCancel(listener: Callback) {
        work?.cancel()
    }

    override fun onStopListening(listener: Callback) {
        // Koniec wypowiedzi wyznacza cisza (detektor wypowiedzi).
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
