// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/debug/kotlin/pl/danaco/too/debug/AssistantPreviewActivity.kt
// Responsibility:   Implements AssistantPreviewActivity.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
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
 * Tylko debug: ekran „Asystent telefonu” (`--es screen settings`) albo kreator (`--es screen wizard`) bez parowania,
 * do zrzutów na emulatorze: `am start -n pl.danaco.too/.debug.AssistantPreviewActivity --es screen wizard`.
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

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
