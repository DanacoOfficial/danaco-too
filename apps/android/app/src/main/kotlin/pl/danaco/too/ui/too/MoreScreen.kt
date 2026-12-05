// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/too/MoreScreen.kt
// Responsibility:   Implements MoreScreen.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.too

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import pl.danaco.too.core.TooSession
import pl.danaco.too.text.Texts
import pl.danaco.too.ui.theme.LocalTooColors

/** Cele z ekranu „Więcej”. */
enum class MoreTarget { Access, History, PhoneSettings, Car, Sms, Log, Notifications, Security, Assistant }

/** Więcej (jak `screen-more.ts` + Ustawienia → Urządzenia): dostępy, historia, urządzenie, funkcje telefonu. */
@Composable
fun MoreScreen(session: TooSession, onOpen: (MoreTarget) -> Unit) {
    val c = LocalTooColors.current
    val device by session.device.collectAsStateWithLifecycle()
    val version by session.coreVersion.collectAsStateWithLifecycle()
    val link by session.link.collectAsStateWithLifecycle()
    var confirmForget by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxSize().background(c.background).verticalScroll(rememberScrollState()).testTag("screen_more")) {
        ScreenHeader("Więcej") { LinkBadge(link) }
        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Card {
                Overline("Asystent")
                Entry("Dostępy", "Sejf poświadczeń: poczta, komputer, serwery, sesje", "more_accesses") { onOpen(MoreTarget.Access) }
                HorizontalDivider(color = c.line)
                Entry("Historia rozmów", "Wszystkie rozmowy z Too", "more_history") { onOpen(MoreTarget.History) }
            }
            Card {
                Overline("Telefon")
                Entry(Texts.t("settings.title"), Texts.t("settings.entry"), "more_assistant") { onOpen(MoreTarget.Assistant) }
                HorizontalDivider(color = c.line)
                Entry("Tryb w samochodzie", "Głos i duże przyciski", "more_car") { onOpen(MoreTarget.Car) }
                HorizontalDivider(color = c.line)
                Entry("Kolejka SMS", "Projekty odpowiedzi do zatwierdzenia", "more_sms") { onOpen(MoreTarget.Sms) }
                HorizontalDivider(color = c.line)
                Entry("Powiadomienia i cisza", "Kanały, godziny ciszy, połączenie w tle", "more_notifications") { onOpen(MoreTarget.Notifications) }
                HorizontalDivider(color = c.line)
                Entry("Dziennik działań telefonu", "Co telefon zrobił w Twoim imieniu", "more_log") { onOpen(MoreTarget.Log) }
                HorizontalDivider(color = c.line)
                Entry("Bezpieczeństwo", "Klucz urządzenia, biometria", "more_security") { onOpen(MoreTarget.Security) }
                HorizontalDivider(color = c.line)
                Entry("Autonomia i ustawienia telefonu", "Poziom autonomii odpowiedzi", "more_settings") { onOpen(MoreTarget.PhoneSettings) }
            }
            Card(Modifier.testTag("card_devices")) {
                Overline("To urządzenie")
                device?.let { d ->
                    Text(d.name, style = MaterialTheme.typography.titleMedium, color = c.text)
                    Text("Poziom: ${d.level} · identyfikator ${d.deviceId.take(8)}", color = c.text2, fontSize = 13.sp)
                    Text("Rdzeń: ${d.coreUrl}${if (version.isNotEmpty()) " (wersja $version)" else ""}", color = c.text3, fontSize = 12.sp)
                }
                TextButton(onClick = { confirmForget = true }, modifier = Modifier.testTag("button_logout")) { Text("Wyloguj i zapomnij urządzenie", color = c.error) }
            }
            Text(
                "Wyglądem Too steruje plik tokenów (ui/theme/TooTokens.kt) — ten sam zestaw co w kliencie web.",
                color = c.text3,
                fontSize = 11.sp,
                modifier = Modifier.padding(bottom = 24.dp),
            )
        }
    }
    if (confirmForget) {
        AlertDialog(
            onDismissRequest = { confirmForget = false },
            title = { Text("Zapomnieć urządzenie?") },
            text = { Text("Klucz zostanie usunięty z telefonu. Aby znów korzystać z Too, sparuj telefon nowym kodem. Rejestrację w rdzeniu odwołuje Danaco Official.") },
            confirmButton = { TextButton(onClick = { confirmForget = false; session.forget() }) { Text("Zapomnij", color = c.error) } },
            dismissButton = { TextButton(onClick = { confirmForget = false }) { Text("Anuluj") } },
        )
    }
}

@Composable
private fun Entry(title: String, subtitle: String, tag: String, onClick: () -> Unit) {
    val c = LocalTooColors.current
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick).padding(vertical = 10.dp).testTag(tag),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, color = c.text, style = MaterialTheme.typography.titleSmall)
            Text(subtitle, color = c.text3, fontSize = 12.sp)
        }
        Text("›", color = c.text3, fontSize = 22.sp)
    }
}

/** Historia rozmów (`screen-history.ts`): lista z rdzenia, otwarcie rozmowy. */
@Composable
fun HistoryScreen(session: TooSession, onBack: () -> Unit, onOpened: () -> Unit) {
    val c = LocalTooColors.current
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<pl.danaco.too.contract.ConversationInfo>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    BackHandler(onBack = onBack)
    LaunchedEffect(Unit) {
        try {
            items = session.core.conversations(50).items
        } catch (e: pl.danaco.too.core.CoreApiException) {
            error = e.message
        }
    }
    Column(Modifier.fillMaxSize().background(c.background).testTag("screen_history")) {
        Row(Modifier.padding(start = 4.dp, top = 8.dp)) { TextButton(onClick = onBack) { Text("← Wróć") } }
        ScreenHeader("Historia rozmów") {
            TextButton(onClick = { session.newConversation(); onOpened() }) { Text("Nowa") }
        }
        if (error != null) ErrorBox("Nie udało się pobrać rozmów", error, Modifier.padding(16.dp))
        val list = items
        if (list != null && list.isEmpty()) Text("Brak rozmów.", color = c.text3, modifier = Modifier.padding(20.dp))
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(list.orEmpty(), key = { it.conversationId }) { conv ->
                Card(Modifier.clickable {
                    scope.launch {
                        runCatching { session.open(conv.conversationId) }
                            .onSuccess { onOpened() }
                            .onFailure { session.toast("Nie udało się otworzyć rozmowy.") }
                    }
                }) {
                    Text(conv.title?.ifBlank { null } ?: "Rozmowa bez tytułu", color = c.text, maxLines = 1)
                    Text("${shortDate(conv.updatedAt)} · ${relative(conv.updatedAt)}", color = c.text3, fontSize = 12.sp)
                }
            }
        }
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
