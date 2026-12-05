// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/data/DecisionExport.kt
// Responsibility:   Implements DecisionExport.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.data

import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import pl.danaco.too.contract.OrderState
import pl.danaco.too.domain.Decision
import pl.danaco.too.domain.DecisionOption
import pl.danaco.too.domain.DecisionSource

/**
 * Format eksportu decyzji (wersja robocza, kontrakt nie opisuje jeszcze `decisions.list`):
 * `{"decisions":[{"id":"…","title":"…","summary":"…","state":"awaiting_decision","options":[{"label":"…","note":"…"}]}]}`.
 */
@Serializable
private data class DecisionExportFile(val decisions: List<DecisionDto> = emptyList())

@Serializable
private data class DecisionDto(
    val id: String,
    val title: String,
    val summary: String = "",
    val state: OrderState = OrderState.AWAITING_DECISION,
    val options: List<OptionDto> = emptyList(),
)

@Serializable
private data class OptionDto(val label: String, val note: String = "")

object DecisionExport {
    private val json = Json { ignoreUnknownKeys = true }

    fun parse(text: String): Result<List<Decision>> = runCatching {
        json.decodeFromString(DecisionExportFile.serializer(), text).decisions.map { dto ->
            require(dto.id.isNotBlank() && dto.title.isNotBlank()) { "Sprawa bez identyfikatora lub tytułu" }
            Decision(
                id = dto.id,
                title = dto.title,
                summary = dto.summary,
                options = dto.options.map { DecisionOption(it.label, it.note) },
                state = dto.state,
            )
        }
    }
}

/** Czyta eksport z pliku; brak pliku oznacza pustą listę (nie błąd). */
class FileDecisionSource(private val file: File) : DecisionSource {
    override suspend fun load(): Result<List<Decision>> = withContext(Dispatchers.IO) {
        if (!file.exists()) Result.success(emptyList()) else DecisionExport.parse(file.readText())
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
