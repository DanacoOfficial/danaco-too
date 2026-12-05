// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/assistant/EdgeOverlay.kt
// Responsibility:   Implements EdgeOverlay.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.assistant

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
import pl.danaco.too.text.Texts
import pl.danaco.too.ui.theme.LocalTooColors
import pl.danaco.too.ui.theme.TooTheme
import pl.danaco.too.ui.theme.TooTokens

/** Zgoda „Wyświetlanie nad innymi aplikacjami” (SYSTEM_ALERT_WINDOW). */
object OverlayConsent {
    fun isGranted(context: Context): Boolean = Settings.canDrawOverlays(context)

    fun intent(context: Context): Intent =
        Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}"))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
}

/** Geometria uchwytu: położenie w pionie z procentu ustawień (testowana jednostkowo). */
object OverlayLayout {
    const val HANDLE_WIDTH_DP = 18
    const val HANDLE_HEIGHT_DP = 96

    /** Odległość górnej krawędzi uchwytu od góry ekranu w pikselach. */
    fun y(percent: Int, screenHeight: Int, handleHeight: Int): Int =
        ((screenHeight - handleHeight).coerceAtLeast(0) * percent.coerceIn(0, 100) / 100.0).roundToInt()

    /** Czy przeciągnięcie o [dx] (dodatnie w prawo) wysuwa panel z krawędzi [strona]. */
    fun slidesOut(page: Page, dx: Float, progPx: Float): Boolean =
        if (page == Page.RIGHT) dx <= -progPx else dx >= progPx

    /** Czy przeciągnięcie chowa panel z powrotem do krawędzi. */
    fun hides(page: Page, dx: Float, progPx: Float): Boolean = slidesOut(page, -dx, progPx)
}

/** Właściciel cyklu życia dla ComposeView w oknie nakładki (poza aktywnością). */
private class OverlayOwner : LifecycleOwner, SavedStateRegistryOwner {
    private val registry = LifecycleRegistry(this)
    private val state = SavedStateRegistryController.create(this)
    override val lifecycle: Lifecycle get() = registry
    override val savedStateRegistry: SavedStateRegistry get() = state.savedStateRegistry

    fun resume() {
        state.performRestore(null)
        registry.currentState = Lifecycle.State.RESUMED
    }

    fun destroy() {
        registry.currentState = Lifecycle.State.DESTROYED
    }
}

/**
 * Nakładka krawędzi: uchwyt przy lewej albo prawej krawędzi ekranu nad innymi aplikacjami
 * (`TYPE_APPLICATION_OVERLAY`). Przeciągnięcie do środka (albo dotknięcie) wysuwa panel ze skrótem rozmowy głosowej
 * i ostatnimi wiadomościami; przeciągnięcie do krawędzi, „Zwiń” albo dotknięcie poza panelem go chowa.
 * Gospodarzem jest usługa pierwszoplanowa [pl.danaco.too.service.CoreConnectionService].
 */
class EdgeOverlay(
    private val context: Context,
    private val session: TooSession,
    private val store: AssistantStore,
) {
    private val wm = context.getSystemService(WindowManager::class.java)
    private var view: ComposeView? = null
    private var owner: OverlayOwner? = null
    private var expanded by mutableStateOf(false)

    val shown: Boolean get() = view != null

    /** Pokazuje albo chowa nakładkę według ustawień i zgody systemu. */
    fun refresh() {
        val u = store.state.value
        if (u.overlay && OverlayConsent.isGranted(context)) {
            if (view == null) show() else view?.let { wm.updateViewLayout(it, params(u)) }
        } else {
            hide()
        }
    }

    private fun params(u: Assistant): WindowManager.LayoutParams {
        val density = context.resources.displayMetrics.density
        val screenHeight = context.resources.displayMetrics.heightPixels
        return WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or if (u.page == Page.RIGHT) Gravity.END else Gravity.START
            x = 0
            y = OverlayLayout.y(u.location, screenHeight, (OverlayLayout.HANDLE_HEIGHT_DP * density).roundToInt())
            title = "Danaco Too — nakładka krawędzi"
        }
    }

    private fun show() {
        val w = OverlayOwner().also { it.resume() }
        val v = ComposeView(context).apply {
            setViewTreeLifecycleOwner(w)
            setViewTreeSavedStateRegistryOwner(w)
            setOnTouchListener { _, e ->
                if (e.action == MotionEvent.ACTION_OUTSIDE && expanded) expanded = false
                false
            }
            setContent {
                TooTheme {
                    OverlayContent(
                        session = session,
                        store = store,
                        expanded = expanded,
                        onExpand = { expanded = it },
                        onConversation = {
                            expanded = false
                            context.startActivity(AssistantActivity.intent(context, SOURCE_OVERLAY))
                        },
                        onOpen = {
                            expanded = false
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
        runCatching { wm.addView(v, params(store.state.value)) }
            .onSuccess { view = v; owner = w }
            .onFailure { w.destroy() }
    }

    fun hide() {
        view?.let { v -> runCatching { wm.removeView(v) } }
        owner?.destroy()
        view = null
        owner = null
        expanded = false
    }

    companion object {
        const val SOURCE_OVERLAY = "overlay-edge"
    }
}

@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun OverlayContent(
    session: TooSession,
    store: AssistantStore,
    expanded: Boolean,
    onExpand: (Boolean) -> Unit,
    onConversation: () -> Unit,
    onOpen: () -> Unit,
) {
    val c = LocalTooColors.current
    val u by store.state.collectAsStateWithLifecycle()
    val right = u.page == Page.RIGHT
    val prog = 24.dp
    Box(Modifier.semantics { testTagsAsResourceId = true }) {
        if (!expanded) {
            val shape = if (right) RoundedCornerShape(topStart = 12.dp, bottomStart = 12.dp) else RoundedCornerShape(topEnd = 12.dp, bottomEnd = 12.dp)
            val description = Texts.t("overlay.handle")
            Box(
                Modifier
                    .size(width = OverlayLayout.HANDLE_WIDTH_DP.dp, height = OverlayLayout.HANDLE_HEIGHT_DP.dp)
                    // Uchwyt leży w strefie systemowego gestu „wstecz” — bez wykluczenia przeciągnięcie cofałoby ekran.
                    .systemGestureExclusion()
                    .alpha(u.visibility / 100f)
                    .background(Brush.verticalGradient(TooTokens.aurora), shape)
                    .pointerInput(u.page) {
                        var dx = 0f
                        detectHorizontalDragGestures(
                            onDragStart = { dx = 0f },
                            onHorizontalDrag = { _, d ->
                                dx += d
                                if (OverlayLayout.slidesOut(u.page, dx, prog.toPx())) onExpand(true)
                            },
                        )
                    }
                    .clickable { onExpand(true) }
                    .semantics { contentDescription = description }
                    .testTag("overlay_handle"),
            )
        } else {
            val conversation by session.conversation.collectAsStateWithLifecycle()
            val latest = conversation.bubbles.filter { it.text.isNotBlank() }.takeLast(4)
            Column(
                Modifier
                    .width(300.dp)
                    .background(c.surface, RoundedCornerShape(TooTokens.Radius.xl))
                    .border(1.dp, c.line, RoundedCornerShape(TooTokens.Radius.xl))
                    .pointerInput(u.page) {
                        var dx = 0f
                        detectHorizontalDragGestures(
                            onDragStart = { dx = 0f },
                            onHorizontalDrag = { _, d ->
                                dx += d
                                if (OverlayLayout.hides(u.page, dx, prog.toPx() * 2)) onExpand(false)
                            },
                        )
                    }
                    .padding(16.dp)
                    .testTag("overlay_panel"),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(26.dp).background(Brush.linearGradient(TooTokens.aurora), CircleShape), contentAlignment = Alignment.Center) {
                        Text("T", color = c.onAccent, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    }
                    Spacer(Modifier.width(8.dp))
                    Text(Texts.t("assistant.title"), color = c.text, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                    TextButton(onClick = { onExpand(false) }, modifier = Modifier.testTag("overlay_collapse")) { Text(Texts.t("overlay.collapse"), color = c.text2, fontSize = 12.sp) }
                }
                Button(onClick = onConversation, modifier = Modifier.fillMaxWidth().testTag("overlay_conversation")) {
                    Icon(painterResource(R.drawable.ic_mic), contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(Texts.t("overlay.conversation"))
                }
                Text(Texts.t("overlay.latest").uppercase(), color = c.text3, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                if (latest.isEmpty()) {
                    Text(Texts.t("overlay.missing"), color = c.text3, fontSize = 12.sp)
                }
                latest.forEach { b ->
                    val user = b.role == Role.User
                    Text(
                        b.text,
                        color = if (user) c.onBubbleUser else c.text,
                        fontSize = 13.sp,
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(if (user) c.bubbleUser else c.surface2, RoundedCornerShape(TooTokens.Radius.md))
                            .padding(horizontal = 10.dp, vertical = 6.dp)
                            .testTag(if (user) "overlay_message_user" else "overlay_message_too"),
                    )
                }
                TextButton(onClick = onOpen, modifier = Modifier.testTag("overlay_open")) { Text(Texts.t("overlay.openAction"), color = c.accent) }
            }
        }
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
