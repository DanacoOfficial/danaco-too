package pl.danaco.too

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import pl.danaco.too.ui.TooApp
import pl.danaco.too.ui.theme.TooTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val container = (application as TooApplication).container
        setContent {
            TooTheme {
                TooApp(container)
            }
        }
    }
}
