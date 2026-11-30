// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.asystent

import android.content.Context
import android.content.Intent
import android.graphics.PixelFormat
import android.net.Uri
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.WindowManager
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.systemGestureExclusion
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.setViewTreeLifecycleOwner
import androidx.savedstate.SavedStateRegistry
import androidx.savedstate.SavedStateRegistryController
import androidx.savedstate.SavedStateRegistryOwner
import androidx.savedstate.setViewTreeSavedStateRegistryOwner
import kotlin.math.roundToInt
import pl.danaco.too.MainActivity
import pl.danaco.too.R
import pl.danaco.too.core.Role
import pl.danaco.too.core.TooSession
import pl.danaco.too.tekst.Teksty
import pl.danaco.too.ui.theme.LocalTooColors
import pl.danaco.too.ui.theme.TooTheme
import pl.danaco.too.ui.theme.TooTokens

/** Zgoda „Wyświetlanie nad innymi aplikacjami” (SYSTEM_ALERT_WINDOW). */
object ZgodaNakladki {
    fun jest(context: Context): Boolean = Settings.canDrawOverlays(context)

    fun intencja(context: Context): Intent =
        Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
}

/** Geometria uchwytu: położenie w pionie z procentu ustawień (testowana jednostkowo). */
object UkladNakladki {
    const val UCHWYT_SZER_DP = 18
    const val UCHWYT_WYS_DP = 96

    /** Odległość górnej krawędzi uchwytu od góry ekranu w pikselach. */
    fun y(procent: Int, wysokoscEkranu: Int, wysokoscUchwytu: Int): Int =
        ((wysokoscEkranu - wysokoscUchwytu).coerceAtLeast(0) * procent.coerceIn(0, 100) / 100.0).roundToInt()

    /** Czy przeciągnięcie o [dx] (dodatnie w prawo) wysuwa panel z krawędzi [strona]. */
    fun wysuwa(strona: Strona, dx: Float, progPx: Float): Boolean =
        if (strona == Strona.PRAWA) dx <= -progPx else dx >= progPx

    /** Czy przeciągnięcie chowa panel z powrotem do krawędzi. */
    fun chowa(strona: Strona, dx: Float, progPx: Float): Boolean = wysuwa(strona, -dx, progPx)
}

/** Właściciel cyklu życia dla ComposeView w oknie nakładki (poza aktywnością). */
private class WlascicielNakladki : LifecycleOwner, SavedStateRegistryOwner {
    private val rejestr = LifecycleRegistry(this)
    private val stan = SavedStateRegistryController.create(this)
    override val lifecycle: Lifecycle get() = rejestr
    override val savedStateRegistry: SavedStateRegistry get() = stan.savedStateRegistry

    fun wznow() {
        stan.performRestore(null)
        rejestr.currentState = Lifecycle.State.RESUMED
    }

    fun zniszcz() {
        rejestr.currentState = Lifecycle.State.DESTROYED
    }
}

/**
 * Nakładka krawędzi: uchwyt przy lewej albo prawej krawędzi ekranu nad innymi aplikacjami
 * (`TYPE_APPLICATION_OVERLAY`). Przeciągnięcie do środka (albo dotknięcie) wysuwa panel ze skrótem rozmowy głosowej
 * i ostatnimi wiadomościami; przeciągnięcie do krawędzi, „Zwiń” albo dotknięcie poza panelem go chowa.
 * Gospodarzem jest usługa pierwszoplanowa [pl.danaco.too.service.CoreConnectionService].
 */
class NakladkaKrawedzi(
    private val context: Context,
    private val session: TooSession,
    private val magazyn: MagazynAsystenta,
) {
    private val wm = context.getSystemService(WindowManager::class.java)
    private var widok: ComposeView? = null
    private var wlasciciel: WlascicielNakladki? = null
    private var rozwiniety by mutableStateOf(false)

    val pokazana: Boolean get() = widok != null

    /** Pokazuje albo chowa nakładkę według ustawień i zgody systemu. */
    fun odswiez() {
        val u = magazyn.stan.value
        if (u.nakladka && ZgodaNakladki.jest(context)) {
            if (widok == null) pokaz() else widok?.let { wm.updateViewLayout(it, parametry(u)) }
        } else {
            schowaj()
        }
    }

    private fun parametry(u: Asystent): WindowManager.LayoutParams {
        val gestosc = context.resources.displayMetrics.density
        val wysokoscEkranu = context.resources.displayMetrics.heightPixels
        return WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or if (u.strona == Strona.PRAWA) Gravity.END else Gravity.START
            x = 0
            y = UkladNakladki.y(u.polozenie, wysokoscEkranu, (UkladNakladki.UCHWYT_WYS_DP * gestosc).roundToInt())
            title = "Danaco Too — nakładka krawędzi"
        }
    }

    private fun pokaz() {
        val w = WlascicielNakladki().also { it.wznow() }
        val v = ComposeView(context).apply {
            setViewTreeLifecycleOwner(w)
            setViewTreeSavedStateRegistryOwner(w)
            setOnTouchListener { _, e ->
                if (e.action == MotionEvent.ACTION_OUTSIDE && rozwiniety) rozwiniety = false
                false
            }
            setContent {
                TooTheme {
                    TrescNakladki(
                        session = session,
                        magazyn = magazyn,
                        rozwiniety = rozwiniety,
                        onRozwin = { rozwiniety = it },
                        onRozmowa = {
                            rozwiniety = false
                            context.startActivity(AsystentActivity.intencja(context, ZRODLO_NAKLADKA))
                        },
                        onOtworz = {
                            rozwiniety = false
                            context.startActivity(
                                Intent(context, MainActivity::class.java)
                                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                                    .putExtra(MainActivity.EXTRA_SCREEN, MainActivity.SCREEN_CHAT),
                            )
                        },
                    )
                }
            }
        }
        runCatching { wm.addView(v, parametry(magazyn.stan.value)) }
            .onSuccess { widok = v; wlasciciel = w }
            .onFailure { w.zniszcz() }
    }

    fun schowaj() {
        widok?.let { v -> runCatching { wm.removeView(v) } }
        wlasciciel?.zniszcz()
        widok = null
        wlasciciel = null
        rozwiniety = false
    }

    companion object {
        const val ZRODLO_NAKLADKA = "nakladka-krawedzi"
    }
}

@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun TrescNakladki(
    session: TooSession,
    magazyn: MagazynAsystenta,
    rozwiniety: Boolean,
    onRozwin: (Boolean) -> Unit,
    onRozmowa: () -> Unit,
    onOtworz: () -> Unit,
) {
    val c = LocalTooColors.current
    val u by magazyn.stan.collectAsStateWithLifecycle()
    val prawa = u.strona == Strona.PRAWA
    val prog = 24.dp
    Box(Modifier.semantics { testTagsAsResourceId = true }) {
        if (!rozwiniety) {
            val ksztalt = if (prawa) RoundedCornerShape(topStart = 12.dp, bottomStart = 12.dp) else RoundedCornerShape(topEnd = 12.dp, bottomEnd = 12.dp)
            val opis = Teksty.t("nakladka.uchwyt")
            Box(
                Modifier
                    .size(width = UkladNakladki.UCHWYT_SZER_DP.dp, height = UkladNakladki.UCHWYT_WYS_DP.dp)
                    // Uchwyt leży w strefie systemowego gestu „wstecz” — bez wykluczenia przeciągnięcie cofałoby ekran.
                    .systemGestureExclusion()
                    .alpha(u.widocznosc / 100f)
                    .background(Brush.verticalGradient(TooTokens.zorza), ksztalt)
                    .pointerInput(u.strona) {
                        var dx = 0f
                        detectHorizontalDragGestures(
                            onDragStart = { dx = 0f },
                            onHorizontalDrag = { _, d ->
                                dx += d
                                if (UkladNakladki.wysuwa(u.strona, dx, prog.toPx())) onRozwin(true)
                            },
                        )
                    }
                    .clickable { onRozwin(true) }
                    .semantics { contentDescription = opis }
                    .testTag("nakladka_uchwyt"),
            )
        } else {
            val rozmowa by session.conversation.collectAsStateWithLifecycle()
            val ostatnie = rozmowa.bubbles.filter { it.text.isNotBlank() }.takeLast(4)
            Column(
                Modifier
                    .width(300.dp)
                    .background(c.powierzchnia, RoundedCornerShape(TooTokens.Radius.xl))
                    .border(1.dp, c.linia, RoundedCornerShape(TooTokens.Radius.xl))
                    .pointerInput(u.strona) {
                        var dx = 0f
                        detectHorizontalDragGestures(
                            onDragStart = { dx = 0f },
                            onHorizontalDrag = { _, d ->
                                dx += d
                                if (UkladNakladki.chowa(u.strona, dx, prog.toPx() * 2)) onRozwin(false)
                            },
                        )
                    }
                    .padding(16.dp)
                    .testTag("nakladka_panel"),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(26.dp).background(Brush.linearGradient(TooTokens.zorza), CircleShape), contentAlignment = Alignment.Center) {
                        Text("T", color = c.naAkcencie, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    }
                    Spacer(Modifier.width(8.dp))
                    Text(Teksty.t("asystent.tytul"), color = c.tekst, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                    TextButton(onClick = { onRozwin(false) }, modifier = Modifier.testTag("nakladka_zwin")) { Text(Teksty.t("nakladka.zwin"), color = c.tekst2, fontSize = 12.sp) }
                }
                Button(onClick = onRozmowa, modifier = Modifier.fillMaxWidth().testTag("nakladka_rozmowa")) {
                    Icon(painterResource(R.drawable.ic_mic), contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(Teksty.t("nakladka.rozmowa"))
                }
                Text(Teksty.t("nakladka.ostatnie").uppercase(), color = c.tekst3, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                if (ostatnie.isEmpty()) {
                    Text(Teksty.t("nakladka.brak"), color = c.tekst3, fontSize = 12.sp)
                }
                ostatnie.forEach { b ->
                    val uz = b.role == Role.User
                    Text(
                        b.text,
                        color = if (uz) c.naBankaUz else c.tekst,
                        fontSize = 13.sp,
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(if (uz) c.bankaUz else c.powierzchnia2, RoundedCornerShape(TooTokens.Radius.md))
                            .padding(horizontal = 10.dp, vertical = 6.dp)
                            .testTag(if (uz) "nakladka_wiadomosc_uzytkownika" else "nakladka_wiadomosc_too"),
                    )
                }
                TextButton(onClick = onOtworz, modifier = Modifier.testTag("nakladka_otworz")) { Text(Teksty.t("nakladka.otworz"), color = c.akcent) }
            }
        }
    }
}
