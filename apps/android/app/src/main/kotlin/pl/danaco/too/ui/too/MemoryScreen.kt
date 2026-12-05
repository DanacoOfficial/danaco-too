// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/too/MemoryScreen.kt
// Responsibility:   Implements MemoryScreen.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.too

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import pl.danaco.too.contract.MemoryItem
import pl.danaco.too.contract.MemoryKind
import pl.danaco.too.core.CoreApiException
import pl.danaco.too.core.TooSession
import pl.danaco.too.ui.theme.LocalTooColors
import pl.danaco.too.ui.theme.TooTokens

/** Rodzaje pamięci jak w web (`KINDS` z ekran-pamiec.ts). */
enum class MemoryKindUi(val kind: MemoryKind, val label: String, val badge: BadgeKind, val hint: String) {
    Short(MemoryKind.SHORT_TERM, "Krótkotrwała", BadgeKind.Accent, "Wygasa automatycznie."),
    Long(MemoryKind.LONG_TERM, "Długotrwała", BadgeKind.Too, "Przegląd co 90 dni."),
    Process(MemoryKind.PROCESS, "Procedury", BadgeKind.Decision, "Reguły i nawyki asystenta.");

    companion object {
        fun of(kind: MemoryKind): MemoryKindUi = entries.first { it.kind == kind }
    }
}

fun memoryTitle(text: String): String {
    val first = text.lineSequence().first().trim()
    return if (first.length > 80) first.take(77) + "…" else first
}

/** Pamięć (makieta too-04): szukanie po znaczeniu, rodzaje, dodanie, poprawka, usunięcie z „Cofnij” przez 30 s. */
@Composable
fun MemoryScreen(session: TooSession) {
    val c = LocalTooColors.current
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<MemoryItem>>(emptyList()) }
    var query by remember { mutableStateOf("") }
    var searching by remember { mutableStateOf(false) }
    var filter by remember { mutableStateOf<MemoryKindUi?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var selected by remember { mutableStateOf<MemoryItem?>(null) }
    var creating by remember { mutableStateOf(false) }
    var undo by remember { mutableStateOf<Pair<Long, Int>?>(null) }
    var reload by remember { mutableIntStateOf(0) }

    LaunchedEffect(query, reload) {
        loading = true
        if (query.isNotBlank()) delay(350)
        try {
            val result = if (query.isBlank()) session.core.memoryReview() else session.core.memorySearch(query.trim())
            items = result.items
            searching = query.isNotBlank()
            error = null
        } catch (e: CoreApiException) {
            error = if (e.offline) "Brak połączenia z serwerem" else e.message
        }
        loading = false
    }
    LaunchedEffect(undo?.first) {
        while (undo != null && undo!!.second > 0) {
            delay(1000)
            undo = undo?.let { (id, left) -> if (left <= 1) null else id to left - 1 }
        }
    }

    val current = selected
    if (creating || current != null) {
        MemoryEditor(
            item = current,
            onBack = { creating = false; selected = null },
            onSave = { text, kind ->
                scope.launch {
                    try {
                        if (current == null) {
                            val w = session.core.memoryWrite(kind, text)
                            items = listOf(w) + items
                            session.toast("Wpis zapisany.")
                        } else {
                            val n = session.core.memoryUpdate(current.id, text, kind)
                            items = items.map { if (it.id == n.id) n else it }
                            session.toast("Zmiany zapisane.")
                        }
                        creating = false; selected = null
                    } catch (e: CoreApiException) {
                        session.toast(e.message ?: "Nie udało się zapisać wpisu.")
                    }
                }
            },
            onDelete = { item ->
                scope.launch {
                    try {
                        val result = session.core.memoryDelete(item.id)
                        items = items.filter { it.id != item.id }
                        selected = null
                        result.undoAuditId?.let { undo = it to 30 }
                    } catch (e: CoreApiException) {
                        session.toast(e.message ?: "Nie udało się usunąć wpisu.")
                    }
                }
            },
        )
        return
    }

    Column(Modifier.fillMaxSize().background(c.background).testTag("screen_memory")) {
        ScreenHeader("Pamięć") {
            Button(onClick = { creating = true }, modifier = Modifier.testTag("button_add_entry")) { Text("Dodaj wpis") }
        }
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("Szukaj po znaczeniu…") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp).testTag("field_memory_search"),
        )
        Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(selected = filter == null, onClick = { filter = null }, label = { Text("Wszystkie") })
            MemoryKindUi.entries.forEach { k -> FilterChip(selected = filter == k, onClick = { filter = k }, label = { Text(k.label) }) }
        }
        undo?.let { (auditId, left) ->
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 16.dp).background(c.surface2, RoundedCornerShape(TooTokens.Radius.md)).padding(horizontal = 12.dp),
                verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
            ) {
                Text("Wpis usunięty", color = c.text, modifier = Modifier.weight(1f))
                TextButton(onClick = {
                    undo = null
                    scope.launch {
                        runCatching { session.core.undo(auditId) }
                            .onSuccess { session.toast("Wpis przywrócony."); reload++ }
                            .onFailure { session.toast("Nie udało się cofnąć usunięcia.") }
                    }
                }) { Text("Cofnij · $left s") }
            }
        }
        val visible = filter?.let { f -> items.filter { it.kind == f.kind } } ?: items
        when {
            loading && items.isEmpty() -> Row(Modifier.fillMaxWidth().padding(40.dp), horizontalArrangement = Arrangement.Center) { CircularProgressIndicator() }
            error != null -> Column(Modifier.padding(16.dp)) {
                ErrorBox(error!!, "Spróbuj ponownie za chwilę.")
                TextButton(onClick = { reload++ }) { Text("Spróbuj ponownie") }
            }
            visible.isEmpty() -> Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(if (searching) "Brak wyników" else "Przeszukaj pamięć", style = MaterialTheme.typography.titleLarge, color = c.text)
                Text(
                    if (searching) "Zmień zapytanie albo zapytaj asystenta w rozmowie."
                    else "Wpisz zapytanie, aby znaleźć wpisy o podobnym znaczeniu.",
                    color = c.text2,
                )
            }
            else -> LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                item { Text(if (searching) "${visible.size} trafień" else "Do przeglądu", color = c.text3, fontSize = 12.sp) }
                items(visible, key = { it.id }) { w -> MemoryRow(w) { selected = w } }
            }
        }
    }
}

@Composable
private fun MemoryRow(w: MemoryItem, onClick: () -> Unit) {
    val c = LocalTooColors.current
    val k = MemoryKindUi.of(w.kind)
    Column(
        Modifier.fillMaxWidth()
            .background(c.surface, RoundedCornerShape(TooTokens.Radius.lg))
            .border(1.dp, c.line, RoundedCornerShape(TooTokens.Radius.lg))
            .clickable(onClick = onClick)
            .padding(14.dp)
            .testTag("entry_memory"),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
            Text(memoryTitle(w.text), color = c.text, modifier = Modifier.weight(1f), maxLines = 2)
            Badge(k.label, k.badge)
        }
        val match = w.distance?.let { " · dopasowanie ${((1 - it).coerceAtLeast(0.0) * 100).toInt()} %" }.orEmpty()
        Text("${w.source} · ${relative(w.createdAt)}$match", color = c.text3, fontSize = 12.sp)
    }
}

@Composable
private fun MemoryEditor(item: MemoryItem?, onBack: () -> Unit, onSave: (String, MemoryKind) -> Unit, onDelete: (MemoryItem) -> Unit) {
    val c = LocalTooColors.current
    var text by remember(item?.id) { mutableStateOf(item?.text.orEmpty()) }
    var kind by remember(item?.id) { mutableStateOf(item?.kind ?: MemoryKind.SHORT_TERM) }
    var confirmDelete by remember { mutableStateOf(false) }
    androidx.activity.compose.BackHandler(onBack = onBack)
    Column(
        Modifier.fillMaxSize().background(c.background).verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        TextButton(onClick = onBack) { Text("← Wróć do listy") }
        Text(if (item == null) "Nowy wpis" else "Wpis pamięci", style = MaterialTheme.typography.headlineSmall, color = c.text)
        if (item != null) {
            val k = MemoryKindUi.of(item.kind)
            Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Badge(k.label, k.badge)
                Text(k.hint, color = c.text3, fontSize = 12.sp)
            }
        }
        OutlinedTextField(
            value = text,
            onValueChange = { text = it.take(2000) },
            label = { Text("Treść wpisu") },
            placeholder = { Text("Co ma zapamiętać asystent?") },
            minLines = 4,
            modifier = Modifier.fillMaxWidth().testTag("field_entry_content"),
        )
        if (item != null) {
            Card {
                Text("Źródło: ${item.source}", color = c.text2, fontSize = 13.sp)
                Text("Zapisano: ${relative(item.createdAt)}", color = c.text2, fontSize = 13.sp)
                Text("Pewność: ${(item.confidence * 100).toInt()} %", color = c.text2, fontSize = 13.sp)
                Text("Identyfikator: ${item.id.take(8)}", color = c.text3, fontSize = 12.sp)
            }
        }
        Overline("Rodzaj")
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            MemoryKindUi.entries.forEach { k -> FilterChip(selected = kind == k.kind, onClick = { kind = k.kind }, label = { Text(k.label) }) }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Button(onClick = { if (text.isNotBlank()) onSave(text.trim(), kind) }, enabled = text.isNotBlank(), modifier = Modifier.weight(1f).testTag("button_save_entry")) {
                Text(if (item == null) "Zapisz wpis" else "Zapisz poprawkę")
            }
            if (item != null) OutlinedButton(onClick = { confirmDelete = true }) { Text("Usuń", color = c.error) }
        }
    }
    if (confirmDelete && item != null) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text("Usunąć wpis?") },
            text = { Text("Wpis zniknie z pamięci. Można cofnąć przez 30 s.") },
            confirmButton = { TextButton(onClick = { confirmDelete = false; onDelete(item) }) { Text("Usuń", color = c.error) } },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("Anuluj") } },
        )
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
