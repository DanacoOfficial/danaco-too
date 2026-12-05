// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/ui/too/AccessScreen.kt
// Responsibility:   Implements AccessScreen.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.ui.too

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import pl.danaco.too.contract.CredentialCheckResult
import pl.danaco.too.contract.CredentialInfo
import pl.danaco.too.contract.CredentialKind
import pl.danaco.too.contract.CredentialState
import pl.danaco.too.core.CoreApiException
import pl.danaco.too.core.Signing
import pl.danaco.too.core.TooSession
import pl.danaco.too.security.CriticalActionGuard
import pl.danaco.too.security.GuardResult
import pl.danaco.too.ui.theme.LocalTooColors

/** Logika ekranu Dostępów — przeniesiona z `screen-accesses.ts` (bez wartości sekretów na ekranie). */
object AccessLogic {
    val MAILBOXES = listOf("dnaharnowicz", "dnaharnowicz-com", "dnaharnowicz-nah")
    val SERVERS = listOf("danaco-nexus", "danaco-kvm-gra2")

    data class KindUi(val kind: CredentialKind, val group: String, val label: String)

    val KINDS = listOf(
        KindUi(CredentialKind.MAIL_APP_PASSWORD, "Poczta", "Poczta"),
        KindUi(CredentialKind.COMPUTER_TUNNEL, "Komputer", "Komputer"),
        KindUi(CredentialKind.SERVER_SUDO, "Serwery", "Serwer (sudo)"),
        KindUi(CredentialKind.SESSION_PASSWORD, "Sesje", "Sesja Code CLI"),
    )

    private val MODES = mapOf(
        "jmap" to "Działa: logowanie do poczty.", "ssh" to "Działa: połączenie SSH.", "sudo_nopasswd" to "Działa: sudo bez hasła.",
        "sudo_password" to "Działa: hasło sudo jest poprawne.", "stored" to "Działa: wartość odczytana poprawnie.",
    )
    private val REASONS = mapOf(
        "auth_failed" to "Serwer odrzucił hasło.", "unreachable" to "Brak połączenia z serwerem.",
        "ssh_failed" to "Brak połączenia z serwerem.", "sudo_failed" to "Hasło sudo jest nieprawidłowe.",
        "timeout" to "Serwer nie odpowiedział na czas.",
    )

    fun checkMessage(r: CredentialCheckResult): Pair<Boolean, String> =
        if (r.ok) true to (MODES[r.mode] ?: "Działa.") else false to (REASONS[r.reason.orEmpty()] ?: "Sprawdzenie nie powiodło się.")

    fun scopeLabel(d: CredentialInfo): String {
        val s = d.scope as? JsonObject ?: JsonObject(emptyMap())
        fun f(k: String) = (s[k] as? JsonPrimitive)?.contentOrNull
        return when (d.kind) {
            CredentialKind.MAIL_APP_PASSWORD -> f("mailbox") ?: d.name
            CredentialKind.COMPUTER_TUNNEL -> {
                val port = f("port")?.takeIf { it != "22" }?.let { ":$it" }.orEmpty()
                "${f("user") ?: "?"}@${f("host") ?: "?"}$port · ${if (f("auth") == "key") "klucz SSH" else "hasło"}"
            }
            CredentialKind.SERVER_SUDO -> (f("server") ?: d.name) + (f("sshTarget")?.let { " · $it" }.orEmpty())
            CredentialKind.SESSION_PASSWORD -> "hasło odblokowujące"
        }
    }

    data class Fields(
        val name: String = "",
        val password: String = "",
        val user: String = "",
        val host: String = "",
        val port: String = "22",
        val useKey: Boolean = true,
        val privateKey: String = "",
        val alias: String = "",
    )

    /** Ciało `POST /api/credentials` bez `confirmation` albo lista brakujących pól. */
    fun body(kind: CredentialKind, p: Fields): Pair<JsonObject?, List<String>> {
        val missing = mutableListOf<String>()
        val name = p.name.trim()
        if (name.isEmpty()) missing += "nazwa"
        val secret = buildJsonObject {
            when (kind) {
                CredentialKind.MAIL_APP_PASSWORD -> {
                    if (p.password.isEmpty()) missing += "hasło"
                    put("password", p.password)
                    if (p.user.isNotBlank()) put("user", p.user.trim())
                }
                CredentialKind.COMPUTER_TUNNEL -> {
                    if (p.host.isBlank()) missing += "adres"
                    if (p.user.isBlank()) missing += "użytkownik"
                    val port = p.port.trim().ifEmpty { "22" }.toIntOrNull()
                    if (port == null || port !in 1..65535) missing += "port"
                    put("host", p.host.trim())
                    put("user", p.user.trim())
                    put("port", port ?: 22)
                    if (p.useKey) {
                        if (p.privateKey.isBlank()) missing += "klucz"
                        put("privateKey", p.privateKey)
                    } else {
                        if (p.password.isEmpty()) missing += "hasło"
                        put("password", p.password)
                    }
                }
                CredentialKind.SERVER_SUDO -> {
                    if (p.password.isEmpty()) missing += "hasło"
                    put("password", p.password)
                    put("server", name)
                    if (p.alias.isNotBlank()) put("sshTarget", p.alias.trim())
                }
                CredentialKind.SESSION_PASSWORD -> {
                    if (p.password.isEmpty()) missing += "hasło"
                    put("password", p.password)
                }
            }
        }
        if (missing.isNotEmpty()) return null to missing
        return buildJsonObject {
            put("kind", kind.value)
            put("name", name)
            put("secret", secret)
        } to emptyList()
    }

    /** Dokłada pole `confirmation`: podpis kluczem urządzenia nad `access.add` i skrótem kanonicznego ciała. */
    fun withConfirmation(body: JsonObject, session: TooSession, method: String): JsonObject {
        val signer = session.core.signerOrNull() ?: error("Brak tożsamości urządzenia")
        val now = System.currentTimeMillis() / 1000
        val hash = Signing.sha256Hex(Signing.canonicalJson(body))
        val signature = signer.key.signBase64(Signing.confirmationText(signer.deviceId, "access.add", hash, now))
        return JsonObject(body + ("confirmation" to buildJsonObject {
            put("method", method)
            put("signedAt", now)
            put("signature", signature)
        }))
    }
}

private sealed interface CardState {
    data object Checking : CardState
    data class Result(val ok: Boolean, val text: String) : CardState
}

/** Ustawienia → Dostępy (docs/architecture/access-vault.md, rozdział „Ekran Ustawienia → Dostępy”): lista wg rodzaju, dodanie z potwierdzeniem, „Sprawdź”, „Odwołaj”. */
@Composable
fun AccessScreen(session: TooSession, guard: CriticalActionGuard, onBack: () -> Unit) {
    val c = LocalTooColors.current
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<CredentialInfo>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var forbidden by remember { mutableStateOf(false) }
    var reload by remember { mutableIntStateOf(0) }
    val states = remember { mutableStateMapOf<String, CardState>() }
    var toRevoke by remember { mutableStateOf<CredentialInfo?>(null) }
    var formKind by remember { mutableStateOf<CredentialKind?>(null) }

    BackHandler { if (formKind != null) formKind = null else onBack() }
    LaunchedEffect(reload) {
        loading = true
        try {
            items = session.core.credentials().items
            error = null; forbidden = false
        } catch (e: CoreApiException) {
            forbidden = e.code == "E_FORBIDDEN"
            error = if (e.offline) "Brak połączenia z serwerem" else e.message
        }
        loading = false
    }
    LaunchedEffect(Unit) { session.events.collect { if (it.type == "access.changed") reload++ } }

    fun check(id: String) {
        states[id] = CardState.Checking
        scope.launch {
            states[id] = try {
                val (ok, text) = AccessLogic.checkMessage(session.core.checkCredential(id))
                CardState.Result(ok, text)
            } catch (e: CoreApiException) {
                CardState.Result(false, e.message ?: "Sprawdzenie nie powiodło się.")
            }
        }
    }

    Column(Modifier.fillMaxSize().background(c.background).verticalScroll(rememberScrollState()).testTag("screen_accesses")) {
        Row(Modifier.padding(start = 4.dp, top = 8.dp)) { TextButton(onClick = onBack) { Text("← Więcej") } }
        ScreenHeader("Dostępy") {
            Button(onClick = { formKind = CredentialKind.MAIL_APP_PASSWORD }, enabled = !forbidden && error == null, modifier = Modifier.testTag("button_add_access")) {
                Text("Dodaj dostęp")
            }
        }
        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(
                "Hasła i klucze, których asystent używa do pracy z pocztą, komputerem i serwerami. Zapisanej wartości nie można później odczytać.",
                color = c.text2,
                style = MaterialTheme.typography.bodyMedium,
            )
            formKind?.let { kind ->
                AccessForm(
                    initial = kind,
                    session = session,
                    guard = guard,
                    onCancel = { formKind = null },
                    onSaved = { saved ->
                        formKind = null
                        session.toast("Dostęp zapisany.")
                        reload++
                        check(saved.id)
                    },
                )
            }
            when {
                loading && items.isEmpty() -> Row(Modifier.fillMaxWidth().padding(30.dp), horizontalArrangement = Arrangement.Center) { CircularProgressIndicator() }
                forbidden -> ErrorBox(
                    "Sejf niedostępny na tym urządzeniu",
                    "To urządzenie nie ma poziomu „full” — sejf dostępów obsługują wyłącznie urządzenia pełne.",
                )
                error != null -> {
                    ErrorBox(error!!, "Spróbuj ponownie za chwilę.")
                    TextButton(onClick = { reload++ }) { Text("Spróbuj ponownie") }
                }
                else -> {
                    val active = items.filter { it.state == CredentialState.ACTIVE }
                    val revoked = items.filter { it.state != CredentialState.ACTIVE }
                    AccessLogic.KINDS.forEach { k ->
                        val group = active.filter { it.kind == k.kind }
                        if (group.isNotEmpty()) {
                            Overline(k.group)
                            group.forEach { d -> AccessCard(d, states[d.id], onCheck = { check(d.id) }, onRevoke = { toRevoke = d }) }
                        }
                    }
                    if (active.isEmpty()) {
                        Card {
                            Text("Brak aktywnych dostępów", style = MaterialTheme.typography.titleMedium, color = c.text)
                            Text("Dodaj pierwszy dostęp przyciskiem „Dodaj dostęp”.", color = c.text2)
                        }
                    }
                    if (revoked.isNotEmpty()) {
                        Overline("Odwołane (${revoked.size})")
                        revoked.forEach { d ->
                            Card {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(d.name, color = c.text3, modifier = Modifier.weight(1f))
                                    Badge("Odwołany")
                                }
                                Text("Odwołany ${shortDate(d.revokedAt)}", color = c.text3, fontSize = 12.sp)
                            }
                        }
                    }
                }
            }
            androidx.compose.foundation.layout.Spacer(Modifier.padding(12.dp))
        }
    }

    toRevoke?.let { d ->
        AlertDialog(
            onDismissRequest = { toRevoke = null },
            title = { Text("Odwołać dostęp ${d.name}?") },
            text = { Text("Asystent natychmiast przestanie go używać, a wartość zostanie nieodwracalnie usunięta.") },
            confirmButton = {
                TextButton(onClick = {
                    toRevoke = null
                    scope.launch {
                        try {
                            session.core.revokeCredential(d.id)
                            states.remove(d.id)
                            session.toast("Dostęp odwołany, a zapisana wartość usunięta.")
                        } catch (e: CoreApiException) {
                            session.toast(e.message ?: "Nie udało się odwołać dostępu.")
                        }
                        reload++
                    }
                }) { Text("Odwołaj", color = c.error) }
            },
            dismissButton = { TextButton(onClick = { toRevoke = null }) { Text("Anuluj") } },
        )
    }
}

@Composable
private fun AccessCard(d: CredentialInfo, state: CardState?, onCheck: () -> Unit, onRevoke: () -> Unit) {
    val c = LocalTooColors.current
    Card(Modifier.testTag("card_access")) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(d.name, color = c.text, style = MaterialTheme.typography.titleSmall)
                Text(AccessLogic.scopeLabel(d), color = c.text3, fontSize = 12.sp, maxLines = 1)
            }
            when (state) {
                CardState.Checking -> Badge("Sprawdzanie…", BadgeKind.Accent)
                is CardState.Result -> if (state.ok) Badge("Działa", BadgeKind.Too) else Badge("Błąd", BadgeKind.Error)
                null -> Badge("Aktywny", BadgeKind.Ok)
            }
        }
        Text(d.lastUsedAt?.let { "Ostatnie użycie: ${relative(it)}" } ?: "Jeszcze nie użyto", color = c.text3, fontSize = 12.sp)
        if (state is CardState.Result) Text(state.text, color = if (state.ok) c.ok else c.error, fontSize = 13.sp)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = onCheck, enabled = state != CardState.Checking) { Text("Sprawdź") }
            OutlinedButton(onClick = onRevoke) { Text("Odwołaj", color = c.error) }
        }
    }
}

@Composable
private fun AccessForm(
    initial: CredentialKind,
    session: TooSession,
    guard: CriticalActionGuard,
    onCancel: () -> Unit,
    onSaved: (CredentialInfo) -> Unit,
) {
    val c = LocalTooColors.current
    val scope = rememberCoroutineScope()
    var kind by remember { mutableStateOf(initial) }
    var f by remember { mutableStateOf(AccessLogic.Fields(name = AccessLogic.MAILBOXES.first())) }
    var formError by remember { mutableStateOf<String?>(null) }
    var askPassword by remember { mutableStateOf<JsonObject?>(null) }
    var saving by remember { mutableStateOf(false) }

    fun submit(body: JsonObject, method: String) {
        saving = true
        scope.launch {
            try {
                val saved = session.core.addCredential(AccessLogic.withConfirmation(body, session, method))
                f = AccessLogic.Fields()
                onSaved(saved)
            } catch (e: CoreApiException) {
                formError = if (e.offline) "Brak połączenia z serwerem." else e.message
            } finally {
                saving = false
            }
        }
    }

    fun start() {
        val (body, missing) = AccessLogic.body(kind, f)
        if (body == null) {
            formError = "Sprawdź pola: ${missing.joinToString(", ")}."
            return
        }
        formError = null
        scope.launch {
            when (val r = guard.confirm("Potwierdź zapis dostępu", "Zapis w sejfie to działanie krytyczne.", Signing.sha256Hex(body.toString()).toByteArray())) {
                is GuardResult.Confirmed -> submit(body, "biometric")
                GuardResult.Cancelled -> formError = "Anulowano potwierdzenie."
                is GuardResult.Unavailable -> askPassword = body
                is GuardResult.Failed -> formError = r.reason
            }
        }
    }

    Card(Modifier.testTag("form_access")) {
        Overline("Nowy dostęp")
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScrollRow()) {
            AccessLogic.KINDS.forEach { k ->
                FilterChip(selected = kind == k.kind, onClick = {
                    kind = k.kind
                    f = AccessLogic.Fields(name = when (k.kind) {
                        CredentialKind.MAIL_APP_PASSWORD -> AccessLogic.MAILBOXES.first()
                        CredentialKind.SERVER_SUDO -> AccessLogic.SERVERS.first()
                        else -> ""
                    })
                }, label = { Text(k.label) })
            }
        }
        when (kind) {
            CredentialKind.MAIL_APP_PASSWORD -> {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.horizontalScrollRow()) {
                    AccessLogic.MAILBOXES.forEach { m -> FilterChip(selected = f.name == m, onClick = { f = f.copy(name = m) }, label = { Text(m) }) }
                }
                Field("Nazwa skrzynki", f.name) { f = f.copy(name = it) }
                Field("Hasło aplikacji", f.password, secret = true) { f = f.copy(password = it) }
                Field("Konto (opcjonalnie)", f.user) { f = f.copy(user = it) }
            }
            CredentialKind.COMPUTER_TUNNEL -> {
                Field("Nazwa komputera", f.name) { f = f.copy(name = it) }
                Field("Adres", f.host) { f = f.copy(host = it) }
                Field("Port", f.port, number = true) { f = f.copy(port = it) }
                Field("Użytkownik", f.user) { f = f.copy(user = it) }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilterChip(selected = f.useKey, onClick = { f = f.copy(useKey = true) }, label = { Text("Klucz SSH") })
                    FilterChip(selected = !f.useKey, onClick = { f = f.copy(useKey = false) }, label = { Text("Hasło") })
                }
                if (f.useKey) Field("Klucz prywatny (wklej)", f.privateKey, lines = 4) { f = f.copy(privateKey = it) }
                else Field("Hasło", f.password, secret = true) { f = f.copy(password = it) }
            }
            CredentialKind.SERVER_SUDO -> {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    AccessLogic.SERVERS.forEach { s -> FilterChip(selected = f.name == s, onClick = { f = f.copy(name = s) }, label = { Text(s) }) }
                }
                Field("Hasło sudo", f.password, secret = true) { f = f.copy(password = it) }
                Field("Alias SSH (opcjonalnie)", f.alias) { f = f.copy(alias = it) }
            }
            CredentialKind.SESSION_PASSWORD -> {
                Field("Nazwa sesji", f.name) { f = f.copy(name = it) }
                Field("Hasło odblokowujące", f.password, secret = true) { f = f.copy(password = it) }
            }
        }
        if (formError != null) ErrorBox("Nie zapisano", formError)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Button(onClick = { start() }, enabled = !saving, modifier = Modifier.testTag("button_save_access")) { Text(if (saving) "Zapisywanie…" else "Zapisz") }
            OutlinedButton(onClick = { f = AccessLogic.Fields(); onCancel() }) { Text("Anuluj") }
        }
    }

    askPassword?.let { body ->
        AlertDialog(
            onDismissRequest = { askPassword = null },
            title = { Text("Potwierdź zapis dostępu") },
            text = {
                Text(
                    "Zapis w sejfie to działanie krytyczne. Telefon nie ma ustawionej blokady ekranu ani biometrii — " +
                        "potwierdzenie podpisze klucz tego urządzenia po Twojej zgodzie. Podpis obejmuje to działanie i tę treść.",
                )
            },
            confirmButton = { TextButton(onClick = { askPassword = null; submit(body, "device_password") }) { Text("Potwierdzam i zapisuję") } },
            dismissButton = { TextButton(onClick = { askPassword = null }) { Text("Anuluj") } },
        )
    }
}

@Composable
private fun Field(label: String, value: String, secret: Boolean = false, number: Boolean = false, lines: Int = 1, onChange: (String) -> Unit) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        singleLine = lines == 1,
        minLines = lines,
        visualTransformation = if (secret) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
        keyboardOptions = KeyboardOptions(
            keyboardType = when {
                secret -> KeyboardType.Password
                number -> KeyboardType.Number
                else -> KeyboardType.Text
            },
            autoCorrectEnabled = false,
        ),
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun Modifier.horizontalScrollRow(): Modifier = this.then(Modifier.horizontalScroll(rememberScrollState()))

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
