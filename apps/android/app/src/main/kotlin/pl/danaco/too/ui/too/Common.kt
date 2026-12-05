// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/too/Common.kt
// Responsibility:   Implements Common.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.too

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import pl.danaco.too.core.LinkState
import pl.danaco.too.core.Transport
import pl.danaco.too.ui.theme.LocalTooColors
import pl.danaco.too.ui.theme.TooTokens

/** Rodzaj plakietki (odpowiednik `too-plakietka--*` z klienta web). */
enum class BadgeKind { Neutral, Ok, Too, Accent, Decision, Warning, Error }

@Composable
fun Badge(text: String, kind: BadgeKind = BadgeKind.Neutral, modifier: Modifier = Modifier) {
    val c = LocalTooColors.current
    val (bg, fg) = when (kind) {
        BadgeKind.Neutral -> c.surface2 to c.text2
        BadgeKind.Ok -> c.okBackground to c.ok
        BadgeKind.Too -> c.tooBackground to c.too
        BadgeKind.Accent -> c.accentBackground to c.accent
        BadgeKind.Decision -> c.decision.copy(alpha = 0.18f) to c.decisionText
        BadgeKind.Warning -> c.warningBackground to c.warning
        BadgeKind.Error -> c.errorBackground to c.error
    }
    Row(
        modifier.background(bg, RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(6.dp).background(fg, CircleShape))
        Spacer(Modifier.width(6.dp))
        Text(text, color = fg, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
    }
}

/** Karta powierzchni (`too-card`). */
@Composable
fun Card(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val c = LocalTooColors.current
    Column(
        modifier
            .fillMaxWidth()
            .background(c.surface, RoundedCornerShape(TooTokens.Radius.lg))
            .border(1.dp, c.line, RoundedCornerShape(TooTokens.Radius.lg))
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        content = content,
    )
}

/** Nagłówek ekranu (`too-screen-head`). */
@Composable
fun ScreenHeader(title: String, modifier: Modifier = Modifier, trailing: @Composable () -> Unit = {}) {
    Row(modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(
            title,
            style = MaterialTheme.typography.headlineMedium,
            color = LocalTooColors.current.text,
            modifier = Modifier.weight(1f).semantics { heading() },
        )
        trailing()
    }
}

/** Nadtytuł sekcji (`too-eyebrow`). */
@Composable
fun Overline(text: String, modifier: Modifier = Modifier) {
    Text(
        text.uppercase(),
        modifier = modifier,
        color = LocalTooColors.current.text3,
        fontSize = 11.sp,
        fontWeight = FontWeight.Bold,
        letterSpacing = 1.sp,
    )
}

/** Ramka „zorzy” wokół najważniejszego zdania (`app-sentence`). */
@Composable
fun AuroraFrame(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val c = LocalTooColors.current
    Box(
        modifier
            .fillMaxWidth()
            .background(Brush.linearGradient(TooTokens.aurora), RoundedCornerShape(TooTokens.Radius.xl))
            .padding(1.5.dp),
    ) {
        Column(
            Modifier.fillMaxWidth().background(c.surface, RoundedCornerShape(TooTokens.Radius.xl)).padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            content = content,
        )
    }
}

@Composable
fun LinkBadge(link: LinkState) = when (link) {
    is LinkState.Online -> Badge(if (link.transport == Transport.WebSocket) "Połączono" else "Połączono (SSE)", BadgeKind.Ok)
    LinkState.Connecting, LinkState.Idle -> Badge("Łączenie…", BadgeKind.Accent)
    is LinkState.Offline -> Badge("Rozłączono", BadgeKind.Error)
}

@Composable
fun ErrorBox(title: String, detail: String?, modifier: Modifier = Modifier) {
    val c = LocalTooColors.current
    Column(
        modifier.fillMaxWidth().background(c.errorBackground, RoundedCornerShape(TooTokens.Radius.md)).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(title, color = c.error, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
        if (!detail.isNullOrBlank()) Text(detail, color = c.text2, fontSize = 13.sp)
    }
}

val Muted: Color @Composable get() = LocalTooColors.current.text3

private val hourFormat = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneId.systemDefault())
private val dateFormat = DateTimeFormatter.ofPattern("d.MM.yyyy").withZone(ZoneId.systemDefault())

fun hour(iso: String?): String = iso?.let { runCatching { hourFormat.format(Instant.parse(it)) }.getOrNull() }.orEmpty()

fun shortDate(iso: String?): String = iso?.let { runCatching { dateFormat.format(Instant.parse(it)) }.getOrNull() }.orEmpty()

/** „przed chwilą”, „5 min temu”, „3 h temu”, „2 dni temu”. */
fun relative(iso: String?): String {
    val t = iso?.let { runCatching { Instant.parse(it) }.getOrNull() } ?: return ""
    val minutes = Duration.between(t, Instant.now()).toMinutes()
    return when {
        minutes < 1 -> "przed chwilą"
        minutes < 60 -> "$minutes min temu"
        minutes < 24 * 60 -> "${minutes / 60} h temu"
        minutes < 48 * 60 -> "wczoraj"
        else -> "${minutes / (24 * 60)} dni temu"
    }
}

fun usd(value: Double): String = "%.2f USD".format(value).replace('.', ',')

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
