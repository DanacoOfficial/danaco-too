// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/memory/MemoryScreen.kt
// Responsibility:   Implements MemoryScreen.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.memory

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import pl.danaco.too.R
import pl.danaco.too.data.SampleData
import pl.danaco.too.designtokens.TooRadius
import pl.danaco.too.designtokens.TooSize
import pl.danaco.too.designtokens.TooSpacing
import pl.danaco.too.domain.MemoryEntry
import pl.danaco.too.domain.MemoryKind
import pl.danaco.too.ui.EmptyState
import pl.danaco.too.ui.ErrorState
import pl.danaco.too.ui.LoadingState
import pl.danaco.too.ui.theme.TooTheme
import pl.danaco.too.ui.theme.TooThemeAccess

@Composable
fun MemoryRoute(state: MemoryUiState, onSelectTab: (MemoryKind) -> Unit, onRetry: () -> Unit) {
    MemoryScreen(state, onSelectTab, onRetry)
}

@Composable
fun MemoryScreen(state: MemoryUiState, onSelectTab: (MemoryKind) -> Unit, onRetry: () -> Unit, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxSize().testTag("screen_memory")) {
        Text(
            stringResource(R.string.memory_title),
            style = MaterialTheme.typography.headlineMedium,
            modifier = Modifier
                .padding(horizontal = TooSpacing.space4, vertical = TooSpacing.space4)
                .semantics { heading() },
        )
        when (state) {
            MemoryUiState.Loading -> LoadingState(stringResource(R.string.memory_loading), Modifier.testTag("state_loading"))
            is MemoryUiState.Error -> ErrorState(
                stringResource(R.string.memory_error_title),
                state.message,
                stringResource(R.string.chat_retry_load),
                onRetry,
                Modifier.testTag("state_error"),
            )
            is MemoryUiState.Ready -> {
                PrimaryTabRow(selectedTabIndex = MemoryKind.entries.indexOf(state.tab)) {
                    MemoryKind.entries.forEach { kind ->
                        Tab(
                            selected = kind == state.tab,
                            onClick = { onSelectTab(kind) },
                            modifier = Modifier.defaultMinSize(minHeight = TooSize.touchMin).testTag("tab_${kind.name.lowercase()}"),
                            text = { Text(stringResource(tabLabel(kind))) },
                        )
                    }
                }
                if (state.visible.isEmpty()) {
                    EmptyState(stringResource(R.string.memory_empty), null, Modifier.testTag("state_empty"))
                } else {
                    LazyColumn(
                        modifier = Modifier.fillMaxSize().testTag("list_memory"),
                        contentPadding = PaddingValues(TooSpacing.space4),
                        verticalArrangement = Arrangement.spacedBy(TooSpacing.space2),
                    ) {
                        items(state.visible, key = { it.id }) { MemoryItem(it) }
                    }
                }
            }
        }
    }
}

private fun tabLabel(kind: MemoryKind): Int = when (kind) {
    MemoryKind.SHORT -> R.string.memory_tab_short
    MemoryKind.LONG -> R.string.memory_tab_long
    MemoryKind.PROCESS -> R.string.memory_tab_process
}

private fun kindLabel(kind: MemoryKind): Int = when (kind) {
    MemoryKind.SHORT -> R.string.memory_kind_short
    MemoryKind.LONG -> R.string.memory_kind_long
    MemoryKind.PROCESS -> R.string.memory_kind_process
}

@Composable
private fun MemoryItem(entry: MemoryEntry) {
    val colors = TooThemeAccess.colors
    Surface(
        shape = RoundedCornerShape(TooRadius.md),
        color = colors.surface,
        border = BorderStroke(1.dp, colors.line),
        modifier = Modifier.fillMaxWidth().testTag("entry_memory"),
    ) {
        Column(Modifier.padding(TooSpacing.space4)) {
            Text(entry.title, style = MaterialTheme.typography.titleMedium, color = colors.text)
            Text(entry.detail, style = MaterialTheme.typography.bodyMedium, color = colors.text2)
            // Rodzaj podany tekstem, nie samym kolorem.
            Text(stringResource(kindLabel(entry.kind)), style = MaterialTheme.typography.labelMedium, color = colors.text3)
        }
    }
}

@Preview(name = "Pamięć — light", showBackground = true)
@Composable
private fun PreviewMemory() = TooTheme(darkTheme = false) {
    MemoryScreen(MemoryUiState.Ready(SampleData.memory, MemoryKind.SHORT), {}, {})
}

@Preview(name = "Pamięć — dark", showBackground = true, backgroundColor = 0xFF0E1524)
@Composable
private fun PreviewMemoryDark() = TooTheme(darkTheme = true) {
    MemoryScreen(MemoryUiState.Ready(SampleData.memory, MemoryKind.LONG), {}, {})
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
