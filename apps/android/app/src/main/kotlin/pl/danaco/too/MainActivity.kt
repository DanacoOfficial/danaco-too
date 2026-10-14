package pl.danaco.too

import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.fragment.app.FragmentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import pl.danaco.too.service.CoreConnectionService
import pl.danaco.too.ui.TooApp
import pl.danaco.too.ui.theme.TooTheme

/** FragmentActivity (nie ComponentActivity), bo BiometricPrompt wymaga fragmentów. */
class MainActivity : FragmentActivity() {
    /** Ekran do otwarcia z powiadomienia (`sms`, `log`) — odczytywany przez TooApp. */
    private var requestedScreen by mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val container = (application as TooApplication).container
        container.attachActivity(this)
        requestedScreen = intent?.getStringExtra(EXTRA_OPEN)
        if (container.settings.settings.value.keepConnected) CoreConnectionService.sync(this, true)
        setContent {
            TooTheme {
                TooApp(container, requestedScreen) { requestedScreen = null }
            }
        }
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        requestedScreen = intent.getStringExtra(EXTRA_OPEN)
    }

    override fun onDestroy() {
        (application as TooApplication).container.attachActivity(null)
        super.onDestroy()
    }

    companion object {
        const val EXTRA_OPEN = "open"
    }
}
