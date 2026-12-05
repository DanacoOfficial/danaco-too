// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/device/CarModeScreen.kt
// Responsibility:   Implements CarModeScreen.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.device

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import pl.danaco.too.AppContainer
import pl.danaco.too.R
import pl.danaco.too.client.CoreEvent
import pl.danaco.too.designtokens.TooSpacing
import pl.danaco.too.device.VoiceResult
import pl.danaco.too.service.CoreConnectionService
import pl.danaco.too.voice.VoicePhase

/**
 * Tryb samochodowy (makieta too-03): trzy duże przyciski — mów, przerwij, zamknij; stan podany tekstem.
 * Głos idzie przez rdzeń (decyzja „Głos: STT/TTS Google Cloud przez rdzeń”): wypowiedź → `voice.*`, odpowiedź mową jako strumień TTS.
 */
@Composable
fun CarModeScreen(container: AppContainer, onClose: () -> Unit) {
    val voice = container.coordinator.voice
    val phase by voice.phase.collectAsStateWithLifecycle()
    val transcript by voice.lastTranscript.collectAsStateWithLifecycle()
    var answer by remember { mutableStateOf("") }
    var problem by remember { mutableStateOf<String?>(null) }
    var listenJob by remember { mutableStateOf<Job?>(null) }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val view = LocalView.current

    DisposableEffect(Unit) {
        view.keepScreenOn = true
        CoreConnectionService.sync(context, true, CoreConnectionService.ACTION_VOICE_ON)
        onDispose {
            view.keepScreenOn = false
            CoreConnectionService.sync(context, true, CoreConnectionService.ACTION_VOICE_OFF)
        }
    }
    LaunchedEffect(Unit) {
        container.repository.events.collect { event ->
            if (event is CoreEvent.Chunk) answer = if (event.index == 0L) event.text else answer + event.text
        }
    }

    fun startListening() {
        if (listenJob?.isActive == true) {
            container.voiceInput.finish()
            return
        }
        answer = ""
        problem = null
        listenJob = scope.launch {
            val result = container.voiceInput.listen(speakReply = true)
            if (result is VoiceResult.Failed) problem = result.reason
        }
    }

    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) startListening()
    }

    fun interrupt() {
        if (phase == VoicePhase.LISTENING) listenJob?.cancel() else voice.interruptSpeech()
    }

    val phaseText = stringResource(
        when (phase) {
            VoicePhase.IDLE -> R.string.car_phase_idle
            VoicePhase.LISTENING -> R.string.car_phase_listening
            VoicePhase.THINKING -> R.string.car_phase_thinking
            VoicePhase.SPEAKING -> R.string.car_phase_speaking
        },
    )

    Column(
        Modifier.fillMaxSize().padding(TooSpacing.space4).testTag("screen_car"),
        verticalArrangement = Arrangement.spacedBy(TooSpacing.space4),
    ) {
        Text(
            phaseText,
            style = MaterialTheme.typography.displaySmall,
            modifier = Modifier.fillMaxWidth().testTag("car_state").semantics { liveRegion = LiveRegionMode.Polite },
            textAlign = TextAlign.Center,
        )
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(TooSpacing.space2)) {
            if (transcript.isNotBlank()) {
                Text(stringResource(R.string.car_you_said), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(transcript, style = MaterialTheme.typography.titleMedium, modifier = Modifier.testTag("car_transcript"))
            }
            if (answer.isNotBlank()) {
                Text(stringResource(R.string.car_answer), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(answer, style = MaterialTheme.typography.titleLarge, modifier = Modifier.testTag("car_answer"))
            }
            problem?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.testTag("car_error")) }
            if (transcript.isBlank() && answer.isBlank() && problem == null) {
                Text(stringResource(R.string.car_hint), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        Button(
            onClick = {
                if (container.voiceInput.hasPermission()) startListening() else permission.launch(Manifest.permission.RECORD_AUDIO)
            },
            modifier = Modifier.fillMaxWidth().height(112.dp).testTag("car_speak"),
        ) {
            Text(
                stringResource(if (phase == VoicePhase.LISTENING) R.string.car_finish else R.string.car_speak),
                style = MaterialTheme.typography.headlineMedium,
            )
        }
        Button(
            onClick = ::interrupt,
            enabled = phase != VoicePhase.IDLE,
            colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.tertiary, contentColor = MaterialTheme.colorScheme.onTertiary),
            modifier = Modifier.fillMaxWidth().height(96.dp).testTag("car_interrupt"),
        ) { Text(stringResource(R.string.car_interrupt), style = MaterialTheme.typography.headlineMedium) }
        OutlinedButton(
            onClick = {
                interrupt()
                onClose()
            },
            modifier = Modifier.fillMaxWidth().height(72.dp).testTag("car_close"),
        ) { Text(stringResource(R.string.car_close), style = MaterialTheme.typography.titleMedium) }
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
