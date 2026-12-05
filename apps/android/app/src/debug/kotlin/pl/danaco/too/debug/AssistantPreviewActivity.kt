// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.debug

import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.fragment.app.FragmentActivity
import pl.danaco.too.TooApplication
import pl.danaco.too.ui.theme.TooTheme
import pl.danaco.too.ui.too.AssistantScreen
import pl.danaco.too.ui.too.AssistantWizard

/**
 * Tylko debug: ekran „Asystent telefonu” (`--es ekran ustawienia`) albo kreator (`--es ekran kreator`) bez parowania,
 * do zrzutów na emulatorze: `am start -n pl.danaco.too/.debug.PodgladAsystentaActivity --es ekran kreator`.
 */
class AssistantPreviewActivity : FragmentActivity() {
    @OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val container = (application as TooApplication).container
        val wizard = intent.getStringExtra("screen") == "wizard"
        setContent {
            TooTheme {
                Box(Modifier.fillMaxSize().systemBarsPadding().semantics { testTagsAsResourceId = true }) {
                    if (wizard) AssistantWizard(container) { finish() } else AssistantScreen(container) { finish() }
                }
            }
        }
    }
}
