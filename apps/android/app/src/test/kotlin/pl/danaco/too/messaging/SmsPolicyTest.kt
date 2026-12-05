// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/test/kotlin/pl/danaco/too/messaging/SmsPolicyTest.kt
// Responsibility:   Implements SmsPolicyTest.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.messaging

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue
import pl.danaco.too.client.SmsSend
import pl.danaco.too.contract.AutonomyLevel

class SmsPolicyTest {
    private fun command(category: String = "personal_family", level: Int = 1, body: String = "Będę za 10 minut.", to: String = "+48500100200") =
        SmsSend("c1", null, to, body, category, level)

    private fun settings(level: AutonomyLevel = AutonomyLevel.APPROVE, consent: Set<String> = emptySet(), gateway: Boolean = true) =
        SmsPolicySettings(level, consent, gateway)

    @Test
    fun `level 1 requires approval with a 10 second delay`() {
        val decision = SmsPolicy.decide(command(level = 1), settings())
        assertEquals(SmsDecision.RequireApproval(10_000), decision)
    }

    @Test
    fun `level 2 schedules automatically after 120 seconds when device allows it`() {
        assertEquals(SmsDecision.AutoSchedule(120_000), SmsPolicy.decide(command(level = 2), settings(AutonomyLevel.RULES)))
    }

    @Test
    fun `device autonomy caps the level requested by the core`() {
        assertEquals(SmsDecision.RequireApproval(10_000), SmsPolicy.decide(command(level = 2), settings(AutonomyLevel.APPROVE)))
        assertIs<SmsDecision.Refuse>(SmsPolicy.decide(command(level = 2), settings(AutonomyLevel.OFF)))
    }

    @Test
    fun `level 3 is never applied on the phone and behaves like level 2`() {
        assertEquals(SmsDecision.AutoSchedule(120_000), SmsPolicy.decide(command(level = 3), settings(AutonomyLevel.FULL)))
    }

    @Test
    fun `work category is capped at level 2 and one time codes are never sent`() {
        assertEquals(SmsDecision.AutoSchedule(120_000), SmsPolicy.decide(command("work_admin", 3), settings(AutonomyLevel.FULL)))
        for (locked in listOf("one_time_codes", "spam", "unknown_sender", "uncertain", "anything-unknown")) {
            assertIs<SmsDecision.Refuse>(SmsPolicy.decide(command(locked, 3), settings(AutonomyLevel.FULL, setOf(locked))), locked)
        }
    }

    @Test
    fun `categories disabled by default need explicit consent and then stay at level 1`() {
        for (category in listOf("clients_legal", "finance", "commitments")) {
            assertIs<SmsDecision.Refuse>(SmsPolicy.decide(command(category, 2), settings(AutonomyLevel.RULES)), category)
            assertEquals(
                SmsDecision.RequireApproval(10_000),
                SmsPolicy.decide(command(category, 2), settings(AutonomyLevel.RULES, setOf(category))),
                category,
            )
        }
    }

    @Test
    fun `long automatic message drops to approval`() {
        val long = "a".repeat(SmsPolicy.MAX_AUTO_LENGTH + 1)
        assertEquals(SmsDecision.RequireApproval(10_000), SmsPolicy.decide(command(level = 2, body = long), settings(AutonomyLevel.RULES)))
    }

    @Test
    fun `gateway off blank body and bad number are refused`() {
        assertIs<SmsDecision.Refuse>(SmsPolicy.decide(command(), settings(gateway = false)))
        assertIs<SmsDecision.Refuse>(SmsPolicy.decide(command(body = "  "), settings()))
        assertIs<SmsDecision.Refuse>(SmsPolicy.decide(command(to = "drop table"), settings()))
        assertTrue(SmsPolicy.isValidNumber("+48 500 100 200"))
        assertFalse(SmsPolicy.isValidNumber("abc"))
    }

    @Test
    fun `sensitive filter catches codes and passwords but not ordinary messages`() {
        assertTrue(SensitiveSmsFilter.isSensitive("Twój kod weryfikacyjny to 482913"))
        assertTrue(SensitiveSmsFilter.isSensitive("482913 jest Twoim kodem do logowania"))
        assertTrue(SensitiveSmsFilter.isSensitive("Your one-time password"))
        assertTrue(SensitiveSmsFilter.isSensitive("PIN do karty: 4821"))
        // Kod w nowej linii (częsty układ OTP).
        assertTrue(SensitiveSmsFilter.isSensitive("Twój kod to:\n482913"))
        // Zwroty angielskie.
        assertTrue(SensitiveSmsFilter.isSensitive("Use 482913 to log in"))
        assertTrue(SensitiveSmsFilter.isSensitive("G-739201 is your verification code"))
        assertTrue(SensitiveSmsFilter.isSensitive("Your login code: 553201"))
        assertTrue(SensitiveSmsFilter.isSensitive("Your 2FA token is 90aF3b"))
        assertFalse(SensitiveSmsFilter.isSensitive("Spotkanie we wtorek o 10:00, pokój 12."))
        assertFalse(SensitiveSmsFilter.isSensitive("Do zobaczenia jutro o 18, pozdrawiam!"))
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
