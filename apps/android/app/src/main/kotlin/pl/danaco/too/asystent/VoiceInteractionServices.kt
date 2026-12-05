// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.asystent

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
class TooAsystentService : VoiceInteractionService() {
    override fun onReady() {
        super.onReady()
        // Proces asystenta żyje, dopóki system trzyma powiązanie: dobry moment, by wznowić połączenie z serwerem.
        (application as TooApplication).container.session.start()
    }
}

/** Fabryka sesji asystenta. */
class TooSesjaService : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?): VoiceInteractionSession = TooSesja(this)
}

/**
 * Sesja asystenta: nie rysuje własnego okna, tylko otwiera panel [AsystentActivity] (nad ekranem blokady) i od razu
 * zaczyna nasłuch. Źródło wywołania trafia do panelu (dziennik, testy).
 */
class TooSesja(context: Context) : VoiceInteractionSession(context) {
    override fun onShow(args: Bundle?, showFlags: Int) {
        super.onShow(args, showFlags)
        val intent = AsystentActivity.intencja(context, ZRODLO_SESJA)
            .putExtra(AsystentActivity.EXTRA_FLAGI_SESJI, showFlags)
        runCatching { startAssistantActivity(intent) }
            .onFailure { context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        hide()
    }

    companion object {
        const val ZRODLO_SESJA = "sesja-asystenta"
    }
}

/**
 * Rozpoznawanie mowy wymagane przez definicję asystenta (`recognitionService`): ten sam serwer Too co panel
 * (`/api/voice/recognize`), jedna wypowiedź do ciszy.
 */
class TooRozpoznawanieService : RecognitionService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var praca: Job? = null

    override fun onStartListening(recognizerIntent: Intent?, listener: Callback) {
        val container = (application as TooApplication).container
        val mikrofon = MikrofonAndroid(AudioRecordCapture(this))
        val serwer = SerwerToo(container.session)
        praca?.cancel()
        praca = scope.launch {
            if (!mikrofon.maZgode()) {
                runCatching { listener.error(SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) }
                return@launch
            }
            runCatching { listener.readyForSpeech(Bundle()) }
            val pcm = mikrofon.nagrajWypowiedz { false }
            if (pcm == null) {
                runCatching { listener.error(SpeechRecognizer.ERROR_AUDIO) }
                return@launch
            }
            if (pcm.isEmpty()) {
                runCatching { listener.error(SpeechRecognizer.ERROR_SPEECH_TIMEOUT) }
                return@launch
            }
            runCatching { listener.endOfSpeech() }
            val tekst = try {
                serwer.rozpoznaj(pcm)
            } catch (e: BladGlosu) {
                runCatching { listener.error(if (e.problem == Problem.POLACZENIE) SpeechRecognizer.ERROR_NETWORK else SpeechRecognizer.ERROR_SERVER) }
                return@launch
            }
            if (tekst.isBlank()) {
                runCatching { listener.error(SpeechRecognizer.ERROR_NO_MATCH) }
                return@launch
            }
            runCatching {
                listener.results(Bundle().apply { putStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION, arrayListOf(tekst)) })
            }
        }
    }

    override fun onCancel(listener: Callback) {
        praca?.cancel()
    }

    override fun onStopListening(listener: Callback) {
        // Koniec wypowiedzi wyznacza cisza (detektor wypowiedzi).
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }
}
