// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/assistant/AssistantActivity.kt
// Responsibility:   Implements AssistantActivity.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.assistant

import android.Manifest
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import pl.danaco.too.MainActivity
import pl.danaco.too.R
import pl.danaco.too.TooApplication
import pl.danaco.too.service.CoreConnectionService
import pl.danaco.too.text.Texts
import pl.danaco.too.ui.theme.LocalTooColors
import pl.danaco.too.ui.theme.TooTheme
import pl.danaco.too.ui.theme.TooTokens

/**
 * Panel asystenta wysuwany od dołu: otwierany przez sesję asystenta systemowego (przycisk boczny, `KEYCODE_ASSIST`,
 * gest), intencje `ACTION_ASSIST` i `VOICE_COMMAND`, kafelek, przycisk „Mów” w powiadomieniu i nakładkę krawędzi.
 * Działa nad ekranem blokady (`showWhenLocked`, `turnScreenOn`); działania krytyczne wymagają odblokowania.
 */
class AssistantActivity : FragmentActivity() {
    private val microphoneConsent = registerForActivityResult(ActivityResultContracts.RequestPermission()) { consent ->
        if (consent) conversation().speak()
    }

    private var locked by mutableStateOf(false)
    private var message by mutableStateOf<String?>(null)

    private fun container() = (application as TooApplication).container
    private fun conversation() = container().conversation

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setShowWhenLocked(true)
        setTurnScreenOn(true)
        container().session.start()
        locked = getSystemService(KeyguardManager::class.java).isKeyguardLocked
        setContent {
            TooTheme {
                AssistantPanel(
                    conversation = conversation(),
                    store = container().assistant,
                    locked = locked,
                    message = message,
                    onSpeak = ::speak,
                    onClose = ::close,
                    onOpen = ::openApp,
                )
            }
        }
        if (savedInstanceState == null) start(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        start(intent)
    }

    private fun start(intent: Intent?) {
        message = null
        // Ochrona przed wstrzyknięciem polecenia (prompt injection): aktywność jest eksportowana (ACTION_ASSIST,
        // VOICE_COMMAND), więc EXTRA_TEKST — który trafia wprost do modelu jako polecenie — honorujemy wyłącznie,
        // gdy intencja pochodzi z naszej własnej aplikacji. Obca aplikacja nie może podstawić treści polecenia.
        val text = intent?.getStringExtra(EXTRA_TEXT)?.takeIf { fromTrustedSource(intent) }
        when {
            !text.isNullOrBlank() -> conversation().write(text)
            intent?.getBooleanExtra(EXTRA_LISTENER, true) != false && conversation().phase.value == Phase.READY -> speak()
        }
    }

    /** Prawda, gdy intencję wysłała ta sama aplikacja (referrer = android-app://<nasz pakiet> lub ten sam wołający). */
    private fun fromTrustedSource(intent: Intent): Boolean {
        if (referrer?.host == packageName) return true
        return runCatching { callingActivity?.packageName == packageName }.getOrDefault(false)
    }

    private fun speak() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
            conversation().speak()
        } else {
            microphoneConsent.launch(Manifest.permission.RECORD_AUDIO)
        }
    }

    private fun close() {
        conversation().interrupt()
        finish()
    }

    private fun openApp() {
        afterUnlock(
            Action.APP_OPENING,
            cancelled = { message = Texts.t("assistant.unlockCancelled") },
        ) {
            conversation().interrupt()
            startActivity(
                Intent(this, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                    .putExtra(MainActivity.EXTRA_SCREEN, MainActivity.SCREEN_CHAT),
            )
            finish()
        }
    }

    override fun onStart() {
        super.onStart()
        container().session.inForeground = true
        container().session.reconnectNow()
        // Mikrofon w usłudze pierwszoplanowej na czas rozmowy (start z widocznej aktywności jest dozwolony).
        CoreConnectionService.sync(this, true, CoreConnectionService.ACTION_VOICE_ON)
    }

    override fun onResume() {
        super.onResume()
        locked = getSystemService(KeyguardManager::class.java).isKeyguardLocked
    }

    override fun onStop() {
        container().session.inForeground = false
        // Panel zniknął z ekranu: koniec nasłuchu i odczytu (prywatność), mikrofon zwolniony.
        if (!isChangingConfigurations) conversation().interrupt()
        CoreConnectionService.sync(this, true, CoreConnectionService.ACTION_VOICE_OFF)
        super.onStop()
    }

    companion object {
        const val EXTRA_SOURCE = "source"
        const val EXTRA_LISTENER = "listener"
        const val EXTRA_TEXT = "text"
        const val EXTRA_SESSION_FLAGS = "sessionFlags"

        fun intent(context: Context, source: String, listener: Boolean = true): Intent =
            Intent(context, AssistantActivity::class.java)
                .setAction(Intent.ACTION_ASSIST)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(EXTRA_SOURCE, source)
                .putExtra(EXTRA_LISTENER, listener)
    }
}

/** Treść panelu (makieta rozmowy w Too: zorza, dymki, kolory z TooTokens). */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun AssistantPanel(
    conversation: VoiceConversation,
    store: AssistantStore,
    locked: Boolean,
    message: String?,
    onSpeak: () -> Unit,
    onClose: () -> Unit,
    onOpen: () -> Unit,
) {
    val c = LocalTooColors.current
    val phase by conversation.phase.collectAsStateWithLifecycle()
    val command by conversation.command.collectAsStateWithLifecycle()
    val answer by conversation.answer.collectAsStateWithLifecycle()
    val problem by conversation.problem.collectAsStateWithLifecycle()
    val settings by store.state.collectAsStateWithLifecycle()
    var field by rememberSaveable { mutableStateOf("") }

    Box(
        Modifier.fillMaxSize().semantics { testTagsAsResourceId = true }
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onClose)
            .testTag("assistant_background"),
        contentAlignment = Alignment.BottomCenter,
    ) {
        Column(
            Modifier.fillMaxWidth()
                .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { }
                .background(c.surface, RoundedCornerShape(topStart = TooTokens.Radius.xxl, topEnd = TooTokens.Radius.xxl))
                .border(1.dp, c.line, RoundedCornerShape(topStart = TooTokens.Radius.xxl, topEnd = TooTokens.Radius.xxl))
                .navigationBarsPadding()
                .imePadding()
                .padding(horizontal = 20.dp, vertical = 16.dp)
                .testTag("assistant_panel"),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(Modifier.align(Alignment.CenterHorizontally).size(width = 40.dp, height = 4.dp).background(c.lineStrong, RoundedCornerShape(2.dp)))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(32.dp).background(Brush.linearGradient(TooTokens.aurora), CircleShape), contentAlignment = Alignment.Center) {
                    Text("T", color = c.onAccent, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                }
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text(Texts.t("assistant.title"), style = MaterialTheme.typography.titleMedium, color = c.text)
                    Text(
                        Texts.t(
                            when (phase) {
                                Phase.READY -> "assistant.ready"
                                Phase.LISTENS -> "assistant.listens"
                                Phase.THINKS -> "assistant.thinks"
                                Phase.SPEAKS -> "assistant.speaks"
                            },
                        ),
                        color = if (phase == Phase.READY) c.text3 else c.accent,
                        fontSize = 13.sp,
                        modifier = Modifier.testTag("assistant_phase").semantics { liveRegion = LiveRegionMode.Polite },
                    )
                }
                TextButton(onClick = onClose, modifier = Modifier.testTag("assistant_close")) { Text(Texts.t("assistant.closeAction"), color = c.text2) }
            }
            if (locked) {
                Text(
                    Texts.t("assistant.locked"),
                    color = c.warning,
                    fontSize = 12.sp,
                    modifier = Modifier.fillMaxWidth().background(c.warningBackground, RoundedCornerShape(TooTokens.Radius.md)).padding(10.dp).testTag("assistant_lock"),
                )
            }
            Column(Modifier.fillMaxWidth().heightIn(max = 280.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (command.isNotBlank()) {
                    Text(Texts.t("assistant.command"), color = c.text3, fontSize = 11.sp)
                    Text(
                        command,
                        color = c.onBubbleUser,
                        modifier = Modifier.background(c.bubbleUser, RoundedCornerShape(TooTokens.Radius.lg)).padding(horizontal = 12.dp, vertical = 8.dp).testTag("assistant_command"),
                    )
                }
                if (answer.isNotBlank()) {
                    Text(Texts.t("assistant.answer"), color = c.text3, fontSize = 11.sp)
                    Text(answer, color = c.text, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.testTag("assistant_answer"))
                }
                val error = message ?: problem?.let { Texts.t(it.key) }
                if (error != null) Text(error, color = c.error, fontSize = 13.sp, modifier = Modifier.testTag("assistant_problem"))
                if (command.isBlank() && answer.isBlank() && error == null) {
                    Text(Texts.t("assistant.hint"), color = c.text2, fontSize = 13.sp)
                }
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                val label = Texts.t(
                    when (phase) {
                        Phase.LISTENS -> "assistant.utteranceEnd"
                        Phase.THINKS, Phase.SPEAKS -> "assistant.interrupt"
                        Phase.READY -> "assistant.speak"
                    },
                )
                FilledIconButton(
                    onClick = { if (phase == Phase.THINKS) conversation.interrupt() else onSpeak() },
                    modifier = Modifier.size(72.dp).testTag("assistant_speak").semantics { contentDescription = label },
                    colors = IconButtonDefaults.filledIconButtonColors(containerColor = if (phase == Phase.LISTENS) c.too else c.accent),
                ) {
                    Icon(painterResource(R.drawable.ic_mic), contentDescription = null, modifier = Modifier.size(32.dp))
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = field,
                    onValueChange = { field = it },
                    placeholder = { Text(Texts.t("assistant.fieldHint")) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                    keyboardActions = KeyboardActions(onSend = { conversation.write(field); field = "" }),
                    modifier = Modifier.weight(1f).testTag("assistant_field"),
                    colors = OutlinedTextFieldDefaults.colors(unfocusedBorderColor = c.line, focusedBorderColor = c.accent),
                )
                FilledIconButton(
                    onClick = { conversation.write(field); field = "" },
                    enabled = field.isNotBlank(),
                    modifier = Modifier.padding(start = 8.dp).size(46.dp).testTag("assistant_send"),
                ) { Icon(painterResource(R.drawable.ic_send), contentDescription = Texts.t("assistant.send")) }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Switch(
                    checked = settings.continuousConversation,
                    onCheckedChange = { v -> store.change { it.copy(continuousConversation = v) } },
                    modifier = Modifier.testTag("assistant_continuous"),
                )
                Spacer(Modifier.width(8.dp))
                Text(Texts.t("assistant.continuousConversation"), color = c.text2, fontSize = 13.sp, modifier = Modifier.weight(1f))
                TextButton(onClick = onOpen, modifier = Modifier.testTag("assistant_open")) { Text(Texts.t("assistant.openApp"), color = c.accent) }
            }
        }
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
