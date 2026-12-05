// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           packages/kotlin/client-core/src/main/kotlin/pl/danaco/too/client/Backoff.kt
// Responsibility:   Implements Backoff.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.client

import kotlin.math.min
import kotlin.math.pow

/**
 * Opóźnienie ponowienia połączenia: wykładnicze z rozrzutem (jitter), ograniczone od góry.
 * [random] zwraca liczbę z [0, 1) — w testach stała.
 */
class BackoffPolicy(
    private val baseMs: Long = 1_000,
    private val maxMs: Long = 30_000,
    private val factor: Double = 2.0,
    private val jitter: Double = 0.2,
    private val random: () -> Double = { Math.random() },
) {
    init {
        require(baseMs > 0 && maxMs >= baseMs) { "Nieprawidłowe granice opóźnienia" }
        require(jitter in 0.0..1.0) { "Rozrzut poza zakresem 0..1" }
    }

    /** Opóźnienie przed próbą o numerze [attempt] (od 0). */
    fun delayMs(attempt: Int): Long {
        val exponential = min(maxMs.toDouble(), baseMs * factor.pow(attempt.coerceAtLeast(0).toDouble()))
        val spread = 1.0 - jitter + 2.0 * jitter * random().coerceIn(0.0, 1.0)
        return min(maxMs.toDouble(), exponential * spread).toLong().coerceAtLeast(1)
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
