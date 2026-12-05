// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/too/PairingScreen.kt
// Responsibility:   Implements PairingScreen.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.semantics
import androidx.compose.runtime.remember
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
 * Logowanie (parowanie) — jak `screen-pairing.ts`: klucz Ed25519 urządzenia + kod jednorazowy, który wystawia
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
    // Walidacja pól (Validation.kt, teksty z contracts/schemas/text-pl.json): błędy pod polami po próbie wysłania,
    // potem na bieżąco — komunikat znika zaraz po poprawieniu wartości.
    var checked by rememberSaveable { mutableStateOf(false) }
    val errors = if (checked) Validation.pairingForm(code, name, url) else LinkedHashMap()
    val focus = remember { mapOf("code" to FocusRequester(), "name" to FocusRequester(), "address" to FocusRequester()) }
    val scope = rememberCoroutineScope()

    fun submit() {
        if (busy) return
        checked = true
        val errorsNow = Validation.pairingForm(code, name, url)
        if (errorsNow.isNotEmpty()) {
            error = null
            runCatching { focus.getValue(errorsNow.keys.first()).requestFocus() }
            return
        }
        val clean = Validation.cleanCode(code)
        busy = true
        error = null
        scope.launch {
            try {
                session.pair(url.trim(), clean, name.trim())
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
            .background(c.background)
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Spacer(Modifier.height(24.dp))
        Icon(painterResource(R.drawable.ic_launcher_foreground), null, tint = c.too, modifier = Modifier.size(72.dp).align(Alignment.CenterHorizontally))
        Text("Danaco Too", style = MaterialTheme.typography.headlineLarge, color = c.text, modifier = Modifier.align(Alignment.CenterHorizontally))
        Text(
            "Zaloguj telefon do rdzenia kodem jednorazowym. Kod (10 znaków, ważny 10 minut) wystawia Danaco Official " +
                "na serwerze albo z zaufanego urządzenia.",
            color = c.text2,
            style = MaterialTheme.typography.bodyLarge,
        )
        if (notice != null) ErrorBox("Wymagane ponowne parowanie", notice)
        OutlinedTextField(
            value = code,
            onValueChange = { code = it.uppercase().take(14) },
            label = { Text("Kod parowania") },
            singleLine = true,
            isError = "code" in errors,
            supportingText = { FieldCaption(errors["code"], "Kod ma 10 znaków, jest jednorazowy i ważny 10 minut.") },
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Done),
            modifier = Modifier.fillMaxWidth().focusRequester(focus.getValue("code")).fieldError(errors["code"]).testTag("field_code"),
        )
        OutlinedTextField(
            value = name,
            onValueChange = { name = it.take(80) },
            label = { Text("Nazwa urządzenia") },
            singleLine = true,
            isError = "name" in errors,
            supportingText = { FieldCaption(errors["name"], "Pod tą nazwą telefon pojawi się na liście urządzeń.") },
            modifier = Modifier.fillMaxWidth().focusRequester(focus.getValue("name")).fieldError(errors["name"]).testTag("field_name"),
        )
        OutlinedTextField(
            value = url,
            onValueChange = { url = it.trim() },
            label = { Text("Adres serwera") },
            singleLine = true,
            isError = "address" in errors,
            supportingText = errors["address"]?.let { { FieldCaption(it, "") } },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
            modifier = Modifier.fillMaxWidth().focusRequester(focus.getValue("address")).fieldError(errors["address"]).testTag("field_address"),
        )
        MessageWithMotion(errors.isNotEmpty()) {
            Text(
                if (errors.size == 1) Validation.Texts.SUMMARY_SINGLE else Validation.Texts.SUMMARY,
                color = MaterialTheme.colorScheme.error,
                style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.testTag("summary_validation"),
            )
        }
        MessageWithMotion(error != null) { ErrorBox("Nie zalogowano", error ?: "") }
        Button(
            onClick = { submit() },
            enabled = !busy,
            modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).testTag("button_pairing"),
        ) {
            if (busy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp) else Text("Sparuj i zaloguj")
        }
        Text(
            "Klucz urządzenia (Ed25519) powstaje na telefonie i nie opuszcza go; rdzeń zna tylko klucz publiczny. " +
                "Każde żądanie jest podpisane.",
            color = c.text3,
            style = MaterialTheme.typography.bodySmall,
        )
    }
}

/** Podpis pod polem: komunikat błędu (z ruchem) albo podpowiedź, gdy pole jest poprawne. */
@Composable
private fun FieldCaption(error: String?, hint: String) {
    MessageWithMotion(error != null) { Text(error ?: "") }
    if (error == null && hint.isNotEmpty()) Text(hint)
}

/** Czytnik ekranu ogłasza błąd pola (semantyka `error`). */
private fun Modifier.fieldError(error: String?): Modifier = if (error == null) this else semantics { error(error) }

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
