// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.asystent

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.MediaRecorder
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import pl.danaco.too.core.CoreApiException
import pl.danaco.too.core.TooSession
import pl.danaco.too.voice.AudioRecordCapture

/** Mikrofon telefonu (AudioRecord 16 kHz) z detektorem końca wypowiedzi i wykrywaniem przerwania mową. */
class MikrofonAndroid(private val capture: AudioRecordCapture) : Mikrofon {
    override fun maZgode(): Boolean = capture.hasPermission()

    override suspend fun nagrajWypowiedz(zakoncz: () -> Boolean): ByteArray? {
        val detektor = DetektorWypowiedzi()
        val bufor = ByteArrayOutputStream()
        val ok = capture.record { ramka, teraz ->
            bufor.write(ramka)
            zakoncz() || detektor.ramka(ramka, teraz)
        }
        if (!ok) return null
        return if (detektor.byla) bufor.toByteArray() else ByteArray(0)
    }

    override suspend fun czekajNaMowe() {
        val detektor = DetektorPrzerwania()
        var wykrytoMowe = false
        // Źródło „rozmowa” włącza tłumienie echa, więc odczytywana odpowiedź nie przerywa sama siebie.
        val ok = capture.record(MediaRecorder.AudioSource.VOICE_COMMUNICATION) { ramka, _ ->
            val mowa = detektor.ramka(ramka)
            if (mowa) wykrytoMowe = true
            mowa
        }
        // Błąd mikrofonu (nie ruszył / odczyt się urwał) to NIE jest przerwanie mową: nie kończymy odczytu
        // odpowiedzi, tylko czekamy na jego naturalny koniec (anulowanie korutyny). Powrót = realnie wykryta mowa.
        if (!ok || !wykrytoMowe) kotlinx.coroutines.awaitCancellation()
    }
}

/** Odtwarzanie Ogg/Opus z syntezy mowy (MediaPlayer, kanał asystenta). */
class GlosnikAndroid(private val context: Context) : Glosnik {
    @Volatile private var odtwarzacz: MediaPlayer? = null
    @Volatile private var koniec: (() -> Unit)? = null

    override suspend fun odtworz(audio: ByteArray) {
        val plik = withContext(Dispatchers.IO) {
            File(context.cacheDir, "odpowiedz-too.ogg").apply { writeBytes(audio) }
        }
        suspendCancellableCoroutine { k ->
            val mp = MediaPlayer()
            val zakoncz = {
                if (odtwarzacz === mp) odtwarzacz = null
                runCatching { mp.release() }
                if (k.isActive) k.resume(Unit)
            }
            koniec = zakoncz
            odtwarzacz = mp
            try {
                mp.setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANT)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build(),
                )
                mp.setDataSource(plik.absolutePath)
                mp.setOnCompletionListener { zakoncz() }
                mp.setOnErrorListener { _, _, _ -> zakoncz(); true }
                mp.prepare()
                mp.start()
            } catch (e: Exception) {
                zakoncz()
            }
            k.invokeOnCancellation { zatrzymaj() }
        }
    }

    override fun zatrzymaj() {
        val mp = odtwarzacz ?: return
        runCatching { mp.stop() }
        koniec?.invoke()
    }
}

/** Serwer Too przez sesję urządzenia: `/api/voice/recognize`, rozmowa bieżąca, `/api/voice/synthesize`. */
class SerwerToo(private val session: TooSession) : SerwerGlosu {
    override suspend fun rozpoznaj(pcm: ByteArray): String = mapuj { session.core.stt(pcm, RozmowaGlosowa.CZESTOTLIWOSC) }

    override suspend fun zapytaj(tekst: String): String = mapuj { session.ask(tekst) }

    override suspend fun syntezuj(tekst: String): ByteArray = mapuj { session.core.tts(tekst) }

    private suspend fun <T> mapuj(blok: suspend () -> T): T {
        if (session.device.value == null) throw BladGlosu(Problem.BRAK_PAROWANIA)
        session.start()
        return try {
            blok()
        } catch (e: CoreApiException) {
            throw BladGlosu(problemZ(e.code), e)
        }
    }

    companion object {
        fun problemZ(kod: String): Problem = when (kod) {
            "E_VOICE_UNAVAILABLE" -> Problem.MOWA_WYLACZONA
            "E_TIMEOUT" -> Problem.BRAK_ODPOWIEDZI
            "E_UNAUTHORIZED", "E_DEVICE_REVOKED" -> Problem.BRAK_PAROWANIA
            else -> Problem.POLACZENIE
        }
    }
}
