package pl.danaco.too.ui.too

import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import pl.danaco.too.R
import pl.danaco.too.core.CoreApiException
import pl.danaco.too.core.IdentityStore
import pl.danaco.too.core.TooSession
import pl.danaco.too.ui.theme.LocalTooColors

/**
 * Logowanie (parowanie) — jak `ekran-parowanie.ts`: klucz Ed25519 urządzenia + kod jednorazowy, który wystawia
 * Danaco Official (`python -m danaco_too.admin pair` albo zaufane urządzenie).
 */
@Composable
fun PairingScreen(session: TooSession, notice: String?) {
    val c = LocalTooColors.current
    var url by rememberSaveable { mutableStateOf(IdentityStore.DEFAULT_CORE_URL) }
    var code by rememberSaveable { mutableStateOf("") }
    var name by rememberSaveable { mutableStateOf("Telefon ${Build.MODEL}".take(60)) }
    var busy by rememberSaveable { mutableStateOf(false) }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    fun submit() {
        if (busy) return
        val clean = code.replace(Regex("[\\s-]"), "")
        if (clean.length < 6) {
            error = "Wpisz kod z 10 znaków."
            return
        }
        if (!url.startsWith("https://") && !url.startsWith("http://")) {
            error = "Adres rdzenia musi zaczynać się od https://"
            return
        }
        busy = true
        error = null
        scope.launch {
            try {
                session.pair(url, clean, name.ifBlank { "Telefon" })
            } catch (e: CoreApiException) {
                error = e.message
            } catch (e: Exception) {
                error = "Nie udało się sparować: ${e.message ?: e.javaClass.simpleName}"
            } finally {
                busy = false
            }
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(c.tlo)
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Spacer(Modifier.height(24.dp))
        Icon(painterResource(R.drawable.ic_launcher_foreground), null, tint = c.too, modifier = Modifier.size(72.dp).align(Alignment.CenterHorizontally))
        Text("Danaco Too", style = MaterialTheme.typography.headlineLarge, color = c.tekst, modifier = Modifier.align(Alignment.CenterHorizontally))
        Text(
            "Zaloguj telefon do rdzenia kodem jednorazowym. Kod (10 znaków, ważny 10 minut) wystawia Danaco Official " +
                "na serwerze albo z zaufanego urządzenia.",
            color = c.tekst2,
            style = MaterialTheme.typography.bodyLarge,
        )
        if (notice != null) ErrorBox("Wymagane ponowne parowanie", notice)
        OutlinedTextField(
            value = code,
            onValueChange = { code = it.uppercase().take(14) },
            label = { Text("Kod parowania") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done),
            modifier = Modifier.fillMaxWidth().testTag("pole_kodu"),
        )
        OutlinedTextField(
            value = name,
            onValueChange = { name = it.take(80) },
            label = { Text("Nazwa urządzenia") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("pole_nazwy"),
        )
        OutlinedTextField(
            value = url,
            onValueChange = { url = it.trim() },
            label = { Text("Adres rdzenia") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
            modifier = Modifier.fillMaxWidth().testTag("pole_adresu"),
        )
        if (error != null) ErrorBox("Nie zalogowano", error)
        Button(
            onClick = { submit() },
            enabled = !busy,
            modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).testTag("przycisk_parowania"),
        ) {
            if (busy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp) else Text("Sparuj i zaloguj")
        }
        Text(
            "Klucz urządzenia (Ed25519) powstaje na telefonie i nie opuszcza go; rdzeń zna tylko klucz publiczny. " +
                "Każde żądanie jest podpisane.",
            color = c.tekst3,
            style = MaterialTheme.typography.bodySmall,
        )
    }
}
