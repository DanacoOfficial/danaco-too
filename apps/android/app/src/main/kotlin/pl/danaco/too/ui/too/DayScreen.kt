// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/too/DayScreen.kt
// Responsibility:   Implements DayScreen.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.too

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import pl.danaco.too.contract.ContextSnapshot
import pl.danaco.too.contract.OrderInfo
import pl.danaco.too.contract.UsageSummary
import pl.danaco.too.core.CoreApiException
import pl.danaco.too.core.LinkState
import pl.danaco.too.core.TooSession
import pl.danaco.too.ui.theme.LocalTooColors
import pl.danaco.too.ui.theme.TooTokens

/** Wydarzenie kalendarza z `ContextSnapshot.calendar` (`now` + `next24h`). */
data class CalendarItem(val start: String, val summary: String, val allDay: Boolean)

/** Liczby nieprzeczytanych z `ContextSnapshot.unread`. */
data class Unread(val mail: Long, val phone: Long, val urgentFrom: List<String>)

object DayLogic {
    private fun JsonElement?.obj(): JsonObject? = this as? JsonObject
    private fun JsonObject.str(k: String): String? = (this[k] as? kotlinx.serialization.json.JsonPrimitive)?.contentOrNull

    fun calendar(ctx: ContextSnapshot): List<CalendarItem> {
        val cal = ctx.calendar.obj() ?: return emptyList()
        return listOf("now", "next24h").flatMap { key ->
            (cal[key] as? JsonArray).orEmpty().mapNotNull { it.obj() }.map {
                CalendarItem(it.str("start").orEmpty(), it.str("summary") ?: "Wydarzenie", it["allDay"]?.jsonPrimitive?.booleanOrNull == true)
            }
        }
    }

    fun unread(ctx: ContextSnapshot): Unread {
        val u = ctx.unread.obj() ?: return Unread(0, 0, emptyList())
        val urgent = (u["urgentMail"] as? JsonArray).orEmpty().mapNotNull { it.obj() }.map { it.str("from") ?: "Nieznany nadawca" }
        return Unread(u["mail"]?.jsonPrimitive?.longOrNull ?: 0, u["phone"]?.jsonPrimitive?.longOrNull ?: 0, urgent)
    }

    /** Jedno zdanie podsumowania (jak `contextSentence` w web). */
    fun sentence(ctx: ContextSnapshot, agents: Long, version: String): String {
        val n = unread(ctx)
        val parts = mutableListOf(if (version.isNotEmpty()) "Rdzeń działa (wersja $version)." else "Rdzeń działa.")
        parts += when (agents) {
            0L -> "Żaden agent nie pracuje."
            1L -> "Jeden agent pracuje."
            else -> "Agentów w pracy: $agents."
        }
        if (ctx.openDecisions > 0) parts += "Do podjęcia: ${ctx.openDecisions} ${if (ctx.openDecisions == 1L) "decyzja" else "decyzji"}."
        if (ctx.pendingApprovals > 0) parts += "Do zatwierdzenia: ${ctx.pendingApprovals} ${if (ctx.pendingApprovals == 1L) "zadanie" else "zadań"}."
        if (n.urgentFrom.isNotEmpty()) parts += "Pilnych wiadomości: ${n.urgentFrom.size}."
        return parts.joinToString(" ")
    }

    fun whenLabel(startIso: String, now: Instant = Instant.now()): String {
        val start = runCatching { Instant.parse(startIso) }.getOrNull() ?: return ""
        val minutes = Duration.between(now, start).toMinutes()
        return when {
            minutes <= 0 -> "trwa"
            minutes < 60 -> "za $minutes min"
            minutes < 1440 -> "za ${Math.round(minutes / 60.0)} h"
            else -> "jutro"
        }
    }
}

/** Dzień / Kontekst (makieta too-05): zdanie podsumowania, kafle, najbliższe wydarzenia, agenci, pilne wiadomości. */
@Composable
fun DayScreen(session: TooSession) {
    val c = LocalTooColors.current
    val link by session.link.collectAsStateWithLifecycle()
    val snapshot by session.snapshot.collectAsStateWithLifecycle()
    val version by session.coreVersion.collectAsStateWithLifecycle()
    var ctx by remember { mutableStateOf<ContextSnapshot?>(null) }
    var usage by remember { mutableStateOf<UsageSummary?>(null) }
    var orders by remember { mutableStateOf<List<OrderInfo>>(emptyList()) }
    var error by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableIntStateOf(0) }

    LaunchedEffect(reload) {
        while (true) {
            try {
                coroutineScope {
                    val k = async { session.core.context() }
                    val u = async { runCatching { session.core.usage(1) }.getOrNull() }
                    val o = async { runCatching { session.core.orders().items }.getOrDefault(emptyList()) }
                    ctx = k.await(); usage = u.await(); orders = o.await(); error = null
                }
            } catch (e: CoreApiException) {
                error = if (e.offline) "Brak połączenia z serwerem." else e.message
            }
            delay(30_000)
        }
    }
    LaunchedEffect(Unit) {
        session.events.collect { if (it.type in setOf("decisions.pending", "queue.changed", "notify.created", "agents.state")) reload++ }
    }

    Column(Modifier.fillMaxSize().background(c.background).verticalScroll(rememberScrollState()).testTag("screen_day")) {
        ScreenHeader("Dzień") { if (link is LinkState.Online) Badge("Na żywo", BadgeKind.Too) else Badge("Rozłączono", BadgeKind.Error) }
        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            if (error != null) ErrorBox("Rdzeń niedostępny", error + if (ctx != null) " Pokazuję ostatni znany stan." else "")
            val k = ctx
            if (k == null) {
                if (error == null) Row(Modifier.fillMaxWidth().padding(40.dp), horizontalArrangement = Arrangement.Center) { CircularProgressIndicator() }
            } else {
                DayContent(session, k, usage, orders, snapshot?.activeAgents, version) { reload++ }
            }
        }
    }
}

@Composable
private fun DayContent(
    session: TooSession,
    k: ContextSnapshot,
    usage: UsageSummary?,
    orders: List<OrderInfo>,
    activeAgents: Long?,
    version: String,
    onReload: () -> Unit,
) {
    val c = LocalTooColors.current
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
            val running = orders.filter { it.state == "running" }
            val agents = activeAgents ?: running.size.toLong()
            val unread = DayLogic.unread(k)
            AuroraFrame(Modifier.testTag("sentence_day")) {
                Overline("Co się dzieje w systemie")
                Text(DayLogic.sentence(k, agents, version), color = c.text, style = MaterialTheme.typography.titleMedium)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Stan z ${hour(k.generatedAt)} · odświeżanie co 30 s", color = c.text3, fontSize = 12.sp, modifier = Modifier.weight(1f))
                    TextButton(onClick = onReload) { Text("Odśwież") }
                }
            }
            Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Tile(Modifier.weight(1f), k.openDecisions.toString(), "Decyzje", if (k.openDecisions > 0) "Do podjęcia" to BadgeKind.Decision else "Brak" to BadgeKind.Ok)
                Tile(Modifier.weight(1f), k.pendingApprovals.toString(), "Zadania do zatwierdzenia", if (k.pendingApprovals > 0) "Czeka" to BadgeKind.Warning else "Brak" to BadgeKind.Ok)
            }
            Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Tile(Modifier.weight(1f), agents.toString(), "Agenci w tle", if (agents > 0) "W pracy" to BadgeKind.Too else "Bez zadań" to BadgeKind.Neutral)
                Tile(Modifier.weight(1f), unread.mail.toString(), "Nieprzeczytana poczta", if (unread.urgentFrom.isNotEmpty()) "${unread.urgentFrom.size} pilnych" to BadgeKind.Warning else "Poczta" to BadgeKind.Neutral)
            }
            Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Tile(Modifier.weight(1f), unread.phone.toString(), "SMS-y i nieodebrane połączenia", "Telefon" to BadgeKind.Neutral)
                Tile(Modifier.weight(1f), usage?.let { usd(it.costUsd) } ?: "–", "Koszt modelu · ${usage?.calls ?: 0} odpowiedzi", "24 h" to BadgeKind.Accent)
            }
            Overline("Najbliższe 24 godziny")
            val events = DayLogic.calendar(k)
            if (events.isEmpty()) {
                Text("Brak wydarzeń w ciągu najbliższych 24 godzin.", color = c.text3, style = MaterialTheme.typography.bodyMedium)
            } else {
                events.forEach { e ->
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                        Text(if (e.allDay) "cały dzień" else hour(e.start), color = c.text, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                        Text("  ${e.summary}", color = c.text2, fontSize = 14.sp, modifier = Modifier.weight(1f))
                        Text(DayLogic.whenLabel(e.start), color = c.text3, fontSize = 12.sp)
                    }
                }
            }
            Card {
                Overline("Agenci")
                if (running.isEmpty()) {
                    Text("Żaden agent nie pracuje.", color = c.text3, style = MaterialTheme.typography.bodyMedium)
                } else {
                    running.forEach { o ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(o.title ?: o.id, color = c.text, maxLines = 1, fontSize = 14.sp)
                                Text(o.role.orEmpty(), color = c.text3, fontSize = 12.sp)
                            }
                            o.costUsd?.let { Text(usd(it), color = c.text2, fontSize = 13.sp, fontWeight = FontWeight.Bold) }
                        }
                    }
                }
            }
            Card(Modifier.padding(bottom = 20.dp)) {
                Overline("Pilne wiadomości")
                if (unread.urgentFrom.isEmpty()) {
                    Text("Brak pilnych wiadomości.", color = c.text3, style = MaterialTheme.typography.bodyMedium)
                } else {
                    unread.urgentFrom.forEach { from ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(from, color = c.text, modifier = Modifier.weight(1f), maxLines = 1)
                            Badge("Pilna", BadgeKind.Warning)
                        }
                    }
                }
            }
    }
}

@Composable
private fun Tile(modifier: Modifier, value: String, label: String, badge: Pair<String, BadgeKind>) {
    val c = LocalTooColors.current
    Column(
        modifier.fillMaxHeight()
            .background(c.surface, RoundedCornerShape(TooTokens.Radius.lg))
            .border(1.dp, c.line, RoundedCornerShape(TooTokens.Radius.lg))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Badge(badge.first, badge.second)
        Text(value, color = c.text, fontSize = 26.sp, fontWeight = FontWeight.Bold)
        Text(label, color = c.text3, fontSize = 12.sp, maxLines = 2)
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
