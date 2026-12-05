// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/decisions/DecisionsScreen.kt
// Responsibility:   Implements DecisionsScreen.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.decisions

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import pl.danaco.too.R
import pl.danaco.too.contract.OrderState
import pl.danaco.too.data.SampleData
import pl.danaco.too.designtokens.TooRadius
import pl.danaco.too.designtokens.TooSize
import pl.danaco.too.designtokens.TooSpacing
import pl.danaco.too.domain.Decision
import pl.danaco.too.ui.EmptyState
import pl.danaco.too.ui.ErrorState
import pl.danaco.too.ui.LoadingState
import pl.danaco.too.ui.theme.TooTheme
import pl.danaco.too.ui.theme.TooThemeAccess

/** Ekran decyzji z obsługą zgody na powiadomienia i komunikatów. */
@Composable
fun DecisionsRoute(state: DecisionsUiState, viewModel: DecisionsViewModel, snackbar: SnackbarHostState) {
    var awaitingPermission by remember { mutableStateOf<Decision?>(null) }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val decision = awaitingPermission
        awaitingPermission = null
        if (granted && decision != null) viewModel.showInSession(decision) else viewModel.permissionDenied()
    }
    val shownText = stringResource(R.string.decisions_snackbar_shown)
    val deniedText = stringResource(R.string.decisions_snackbar_denied)
    LaunchedEffect(viewModel) {
        viewModel.messages.collect { message ->
            when (message) {
                DecisionsMessage.Shown -> snackbar.showSnackbar(shownText)
                DecisionsMessage.PermissionDenied -> snackbar.showSnackbar(deniedText)
                is DecisionsMessage.NeedsPermission -> {
                    awaitingPermission = message.decision
                    launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
                }
            }
        }
    }
    DecisionsScreen(state, onShowInSession = viewModel::showInSession, onRetry = viewModel::load)
}

@Composable
fun DecisionsScreen(
    state: DecisionsUiState,
    onShowInSession: (Decision) -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier.fillMaxSize().testTag("screen_decisions")) {
        Text(
            stringResource(R.string.decisions_title),
            style = MaterialTheme.typography.headlineMedium,
            modifier = Modifier
                .padding(horizontal = TooSpacing.space4, vertical = TooSpacing.space4)
                .semantics { heading() },
        )
        when (state) {
            DecisionsUiState.Loading -> LoadingState(stringResource(R.string.decisions_loading), Modifier.testTag("state_loading"))
            is DecisionsUiState.Error -> ErrorState(
                stringResource(R.string.decisions_error_title),
                state.message,
                stringResource(R.string.decisions_retry),
                onRetry,
                Modifier.testTag("state_error"),
            )
            is DecisionsUiState.Ready -> if (state.items.isEmpty()) {
                EmptyState(
                    stringResource(R.string.decisions_empty_title),
                    stringResource(R.string.decisions_empty_hint),
                    Modifier.testTag("state_empty"),
                )
            } else {
                LazyColumn(
                    modifier = Modifier.fillMaxSize().testTag("decision_list"),
                    contentPadding = PaddingValues(horizontal = TooSpacing.space4, vertical = TooSpacing.space2),
                    verticalArrangement = Arrangement.spacedBy(TooSpacing.space3),
                ) {
                    items(state.items, key = { it.id }) { DecisionCard(it, onShowInSession) }
                }
            }
        }
    }
}

@Composable
private fun DecisionCard(decision: Decision, onShowInSession: (Decision) -> Unit) {
    val colors = TooThemeAccess.colors
    Surface(
        shape = RoundedCornerShape(TooRadius.lg),
        color = colors.surface,
        border = BorderStroke(1.dp, colors.line),
        modifier = Modifier.fillMaxWidth().testTag("card_decision"),
    ) {
        Column(Modifier.padding(TooSpacing.space4)) {
            Surface(shape = RoundedCornerShape(TooRadius.full), color = colors.warningBackground) {
                Text(
                    stringResource(
                        if (decision.state == OrderState.AWAITING_DECISION) R.string.decisions_state_awaiting else R.string.decisions_state_other,
                    ),
                    style = MaterialTheme.typography.labelMedium,
                    color = colors.decisionText,
                    modifier = Modifier.padding(horizontal = TooSpacing.space3, vertical = TooSpacing.space1),
                )
            }
            Spacer(Modifier.height(TooSpacing.space2))
            Text(decision.title, style = MaterialTheme.typography.titleMedium, color = colors.text)
            if (decision.summary.isNotBlank()) {
                Spacer(Modifier.height(TooSpacing.space1))
                Text(decision.summary, style = MaterialTheme.typography.bodyMedium, color = colors.text2)
            }
            decision.options.forEach { option ->
                Spacer(Modifier.height(TooSpacing.space2))
                Text(option.label, style = MaterialTheme.typography.labelLarge, color = colors.text)
                if (option.note.isNotBlank()) {
                    Text(option.note, style = MaterialTheme.typography.bodySmall, color = colors.text3)
                }
            }
            Spacer(Modifier.height(TooSpacing.space3))
            Button(
                onClick = { onShowInSession(decision) },
                modifier = Modifier.defaultMinSize(minHeight = TooSize.touchMin).testTag("button_show_in_session"),
            ) { Text(stringResource(R.string.decisions_show_in_session)) }
        }
    }
}

@Preview(name = "Decyzje — light", showBackground = true)
@Composable
private fun PreviewDecisions() = TooTheme(darkTheme = false) {
    DecisionsScreen(DecisionsUiState.Ready(SampleData.decisions), {}, {})
}

@Preview(name = "Decyzje — dark", showBackground = true, backgroundColor = 0xFF0E1524)
@Composable
private fun PreviewDecisionsDark() = TooTheme(darkTheme = true) {
    DecisionsScreen(DecisionsUiState.Ready(SampleData.decisions), {}, {})
}

@Preview(name = "Decyzje — empty", showBackground = true)
@Composable
private fun PreviewDecisionsEmpty() = TooTheme(darkTheme = false) {
    DecisionsScreen(DecisionsUiState.Ready(emptyList()), {}, {})
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
