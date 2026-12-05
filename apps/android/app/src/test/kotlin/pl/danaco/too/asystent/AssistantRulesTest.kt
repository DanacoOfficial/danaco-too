// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.assistant

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import pl.danaco.too.text.Texts

class AssistantRulesTest {
    @Test
    fun onLockConversationWorksButCriticalRequireUnlock() {
        assertFalse(LockPolicy.requiresUnlock(Action.CONVERSATION, locked = true))
        assertFalse(LockPolicy.requiresUnlock(Action.INTERRUPTION, locked = true))
        assertTrue(LockPolicy.requiresUnlock(Action.APP_OPENING, locked = true))
        assertTrue(LockPolicy.requiresUnlock(Action.CONFIRMATION, locked = true))
        assertTrue(LockPolicy.requiresUnlock(Action.SETTINGS, locked = true))
        for (d in Action.entries) assertFalse(LockPolicy.requiresUnlock(d, locked = false))
        assertFalse(LockPolicy.showHistory(locked = true))
    }

    @Test
    fun handlePositionAndGestureThreshold() {
        assertEquals(0, LayoutOverlay.y(0, 2400, 200))
        assertEquals(2200, LayoutOverlay.y(100, 2400, 200))
        assertEquals(1100, LayoutOverlay.y(50, 2400, 200))
        assertEquals(2200, LayoutOverlay.y(150, 2400, 200), "procent przycinany do 100")
        // Prawa krawędź: wysuwa przeciągnięcie w lewo; lewa — w prawo.
        assertTrue(LayoutOverlay.slidesOut(Page.RIGHT, -30f, 24f))
        assertFalse(LayoutOverlay.slidesOut(Page.RIGHT, 30f, 24f))
        assertTrue(LayoutOverlay.slidesOut(Page.LEFT, 30f, 24f))
        assertTrue(LayoutOverlay.hides(Page.RIGHT, 60f, 48f))
        assertTrue(LayoutOverlay.hides(Page.LEFT, -60f, 48f))
    }

    @Test
    fun settingsAreClamped() {
        val m = AssistantMemory()
        m.change { it.copy(location = 140, visibility = 5) }
        assertEquals(100, m.state.value.location)
        assertEquals(Assistant.MIN_VISIBILITY, m.state.value.visibility)
    }

    @Test
    fun utteranceDetectorEndsAfterSilenceOrWithoutSpeech() {
        val loud = ByteArray(3200) { if (it % 2 == 1) 0x10 else 0 } // próbki 0x1000 = 4096
        val silently = ByteArray(3200)
        val d = UtteranceDetector()
        assertFalse(d.frame(loud, 0))
        assertFalse(d.frame(silently, 100))
        assertFalse(d.frame(silently, 1_000))
        assertTrue(d.frame(silently, 1_400), "1,2 s ciszy po mowie")
        assertTrue(d.was)
        val empty = UtteranceDetector()
        assertFalse(empty.frame(silently, 0))
        assertTrue(empty.frame(silently, 6_000), "6 s bez mowy")
        assertFalse(empty.was)
        val p = InterruptionDetector()
        assertFalse(p.frame(loud))
        assertFalse(p.frame(loud))
        assertTrue(p.frame(loud))
    }

    @Test
    fun serverErrorCodesMapToProblems() {
        assertEquals(Problem.SPEECH_DISABLED, TooServer.problemZ("E_VOICE_UNAVAILABLE"))
        assertEquals(Problem.CONNECTION, TooServer.problemZ("E_OFFLINE"))
        assertEquals(Problem.NO_ANSWER, TooServer.problemZ("E_TIMEOUT"))
        assertEquals(Problem.NO_PAIRING, TooServer.problemZ("E_DEVICE_REVOKED"))
    }

    /** Wszystkie klucze tekstów używane w kodzie Androida istnieją w contracts/schemas/text-pl.json (blok teksty.android). */
    @Test
    fun textKeysExistInTextPlJson() {
        val root = generateSequence(File("").absoluteFile) { it.parentFile }.firstOrNull { File(it, "contracts/schemas/text-pl.json").isFile }
            ?: return // budowa poza monorepo
        Texts.set(File(root, "contracts/schemas/text-pl.json").readText())
        val sources = File(root, "apps/android/app/src/main/kotlin").walkTopDown().filter { it.extension == "kt" }.toList()
        val pattern = Regex("Teksty\\.t\\(\\s*\"([a-zA-Z.]+)\"")
        val keys = sources.flatMap { f -> pattern.findAll(f.readText()).map { it.groupValues[1] }.toList() }.toSet() +
            Problem.entries.map { it.key } +
            listOf("asystent.gotowy", "asystent.slucha", "asystent.mysli", "asystent.mowi", "asystent.koniecWypowiedzi", "kreator.gotowe", "kreator.dalej")
        assertTrue(keys.size > 30, "znaleziono ${keys.size} kluczy")
        val missing = keys.filterNot { Texts.ma(it) }
        assertTrue(missing.isEmpty(), "brak w text-pl.json: $missing")
        assertEquals("Krok 2\u00A0z\u00A05", Texts.t("kreator.krok", "n" to 2, "razem" to 5))
        assertEquals("40\u00A0%", Texts.t("ustawienia.nakladka.procent", "n" to 40))
    }

    @Test
    fun textsWithoutModelVendorName() {
        val root = generateSequence(File("").absoluteFile) { it.parentFile }.firstOrNull { File(it, "contracts/schemas/text-pl.json").isFile } ?: return
        val json = File(root, "contracts/schemas/text-pl.json").readText()
        val android = json.substringAfter("\"android\": {")
        for (forbidden in listOf("Claude", "Anthropic", "OpenAI", "GPT", "Gemini", "Danaco Official")) {
            assertFalse(forbidden in android, "zakazana nazwa w tekstach Androida: $forbidden")
        }
    }
}
