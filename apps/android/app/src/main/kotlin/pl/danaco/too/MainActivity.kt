// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/MainActivity.kt
// Responsibility:   Implements MainActivity.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too

import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import pl.danaco.too.service.CoreConnectionService
import pl.danaco.too.ui.TooApp
import pl.danaco.too.ui.theme.TooTheme

/** FragmentActivity (nie ComponentActivity), bo BiometricPrompt wymaga fragmentów. */
@OptIn(ExperimentalComposeUiApi::class)
class MainActivity : FragmentActivity() {
    /** Ekran do otwarcia z powiadomienia albo widżetu — odczytywany przez TooApp. */
    private var requestedScreen by mutableStateOf<String?>(null)
    private var focusInput by mutableStateOf(false)

    private val notificationPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Ciemny motyw Too: jasne ikony paska stanu i nawigacji niezależnie od motywu systemu.
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
        )
        val container = (application as TooApplication).container
        container.attachActivity(this)
        readIntent(intent)
        container.session.start()
        if (CoreConnectionService.required(this)) CoreConnectionService.sync(this, true)
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        setContent {
            TooTheme {
                // Znaczniki testTag są widoczne jako resource-id w drzewie UIAutomator, z którego korzysta adapter scenariuszy odbioru (tests/e2e).
                Box(Modifier.fillMaxSize().semantics { testTagsAsResourceId = true }) {
                    TooApp(container, requestedScreen, focusInput) { requestedScreen = null }
                }
            }
        }
    }

    private fun readIntent(intent: android.content.Intent?) {
        requestedScreen = intent?.getStringExtra(EXTRA_SCREEN) ?: intent?.getStringExtra(EXTRA_OPEN)
        focusInput = intent?.getBooleanExtra(EXTRA_FOCUS_INPUT, false) == true
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        readIntent(intent)
    }

    override fun onStart() {
        super.onStart()
        val container = (application as TooApplication).container
        container.session.inForeground = true
        container.session.reconnectNow()
        // Nasłuch połączeń uruchamiamy po powrocie na ekran — gdy użytkownik przyznał READ_PHONE_STATE
        // dopiero po starcie usługi, start() jest idempotentny i wtedy wreszcie zaczyna działać.
        container.callMonitor.start()
    }

    override fun onStop() {
        (application as TooApplication).container.session.inForeground = false
        super.onStop()
    }

    override fun onDestroy() {
        (application as TooApplication).container.attachActivity(null)
        super.onDestroy()
    }

    companion object {
        /** Dawny klucz ekranu z powiadomień telefonu (`sms`, `log`). */
        const val EXTRA_OPEN = "open"
        const val EXTRA_SCREEN = "screen"
        const val EXTRA_FOCUS_INPUT = "focus_input"
        const val SCREEN_CHAT = "conversation"
        const val SCREEN_DAY = "day"
        const val SCREEN_MEMORY = "memory"
        const val SCREEN_MORE = "more"
        const val SCREEN_ASSISTANT = "assistant"
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
