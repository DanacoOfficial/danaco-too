// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.asystent

import android.Manifest
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import pl.danaco.too.MainActivity
import pl.danaco.too.R
import pl.danaco.too.TooApplication
import pl.danaco.too.service.CoreConnectionService
import pl.danaco.too.tekst.Teksty
import pl.danaco.too.ui.theme.LocalTooColors
import pl.danaco.too.ui.theme.TooTheme
import pl.danaco.too.ui.theme.TooTokens

/**
 * Panel asystenta wysuwany od dołu: otwierany przez sesję asystenta systemowego (przycisk boczny, `KEYCODE_ASSIST`,
 * gest), intencje `ACTION_ASSIST` i `VOICE_COMMAND`, kafelek, przycisk „Mów” w powiadomieniu i nakładkę krawędzi.
 * Działa nad ekranem blokady (`showWhenLocked`, `turnScreenOn`); działania krytyczne wymagają odblokowania.
 */
class AsystentActivity : FragmentActivity() {
    private val mikrofonZgoda = registerForActivityResult(ActivityResultContracts.RequestPermission()) { zgoda ->
        if (zgoda) rozmowa().mow()
    }

    private var zablokowany by mutableStateOf(false)
    private var komunikat by mutableStateOf<String?>(null)

    private fun container() = (application as TooApplication).container
    private fun rozmowa() = container().rozmowa

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setShowWhenLocked(true)
        setTurnScreenOn(true)
        container().session.start()
        zablokowany = getSystemService(KeyguardManager::class.java).isKeyguardLocked
        setContent {
            TooTheme {
                PanelAsystenta(
                    rozmowa = rozmowa(),
                    magazyn = container().asystent,
                    zablokowany = zablokowany,
                    komunikat = komunikat,
                    onMow = ::mow,
                    onZamknij = ::zamknij,
                    onOtworz = ::otworzAplikacje,
                )
            }
        }
        if (savedInstanceState == null) rozpocznij(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        rozpocznij(intent)
    }

    private fun rozpocznij(intent: Intent?) {
        komunikat = null
        // Ochrona przed wstrzyknięciem polecenia (prompt injection): aktywność jest eksportowana (ACTION_ASSIST,
        // VOICE_COMMAND), więc EXTRA_TEKST — który trafia wprost do modelu jako polecenie — honorujemy wyłącznie,
        // gdy intencja pochodzi z naszej własnej aplikacji. Obca aplikacja nie może podstawić treści polecenia.
        val tekst = intent?.getStringExtra(EXTRA_TEKST)?.takeIf { zZaufanegoZrodla(intent) }
        when {
            !tekst.isNullOrBlank() -> rozmowa().napisz(tekst)
            intent?.getBooleanExtra(EXTRA_NASLUCH, true) != false && rozmowa().faza.value == Faza.GOTOWY -> mow()
        }
    }

    /** Prawda, gdy intencję wysłała ta sama aplikacja (referrer = android-app://<nasz pakiet> lub ten sam wołający). */
    private fun zZaufanegoZrodla(intent: Intent): Boolean {
        if (referrer?.host == packageName) return true
        return runCatching { callingActivity?.packageName == packageName }.getOrDefault(false)
    }

    private fun mow() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
            rozmowa().mow()
        } else {
            mikrofonZgoda.launch(Manifest.permission.RECORD_AUDIO)
        }
    }

    private fun zamknij() {
        rozmowa().przerwij()
        finish()
    }

    private fun otworzAplikacje() {
        poOdblokowaniu(
            Dzialanie.OTWARCIE_APLIKACJI,
            anulowano = { komunikat = Teksty.t("asystent.odblokowanieAnulowane") },
        ) {
            rozmowa().przerwij()
            startActivity(
                Intent(this, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                    .putExtra(MainActivity.EXTRA_SCREEN, MainActivity.SCREEN_CHAT),
            )
            finish()
        }
    }

    override fun onStart() {
        super.onStart()
        container().session.inForeground = true
        container().session.reconnectNow()
        // Mikrofon w usłudze pierwszoplanowej na czas rozmowy (start z widocznej aktywności jest dozwolony).
        CoreConnectionService.sync(this, true, CoreConnectionService.ACTION_VOICE_ON)
    }

    override fun onResume() {
        super.onResume()
        zablokowany = getSystemService(KeyguardManager::class.java).isKeyguardLocked
    }

    override fun onStop() {
        container().session.inForeground = false
        // Panel zniknął z ekranu: koniec nasłuchu i odczytu (prywatność), mikrofon zwolniony.
        if (!isChangingConfigurations) rozmowa().przerwij()
        CoreConnectionService.sync(this, true, CoreConnectionService.ACTION_VOICE_OFF)
        super.onStop()
    }

    companion object {
        const val EXTRA_ZRODLO = "zrodlo"
        const val EXTRA_NASLUCH = "nasluch"
        const val EXTRA_TEKST = "tekst"
        const val EXTRA_FLAGI_SESJI = "flagiSesji"

        fun intencja(context: Context, zrodlo: String, nasluch: Boolean = true): Intent =
            Intent(context, AsystentActivity::class.java)
                .setAction(Intent.ACTION_ASSIST)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(EXTRA_ZRODLO, zrodlo)
                .putExtra(EXTRA_NASLUCH, nasluch)
    }
}

/** Treść panelu (makieta rozmowy w Too: zorza, dymki, kolory z TooTokens). */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun PanelAsystenta(
    rozmowa: RozmowaGlosowa,
    magazyn: MagazynAsystenta,
    zablokowany: Boolean,
    komunikat: String?,
    onMow: () -> Unit,
    onZamknij: () -> Unit,
    onOtworz: () -> Unit,
) {
    val c = LocalTooColors.current
    val faza by rozmowa.faza.collectAsStateWithLifecycle()
    val polecenie by rozmowa.polecenie.collectAsStateWithLifecycle()
    val odpowiedz by rozmowa.odpowiedz.collectAsStateWithLifecycle()
    val problem by rozmowa.problem.collectAsStateWithLifecycle()
    val ustawienia by magazyn.stan.collectAsStateWithLifecycle()
    var pole by rememberSaveable { mutableStateOf("") }

    Box(
        Modifier.fillMaxSize().semantics { testTagsAsResourceId = true }
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onZamknij)
            .testTag("tlo_asystenta"),
        contentAlignment = Alignment.BottomCenter,
    ) {
        Column(
            Modifier.fillMaxWidth()
                .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { }
                .background(c.powierzchnia, RoundedCornerShape(topStart = TooTokens.Radius.xxl, topEnd = TooTokens.Radius.xxl))
                .border(1.dp, c.linia, RoundedCornerShape(topStart = TooTokens.Radius.xxl, topEnd = TooTokens.Radius.xxl))
                .navigationBarsPadding()
                .imePadding()
                .padding(horizontal = 20.dp, vertical = 16.dp)
                .testTag("panel_asystenta"),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(Modifier.align(Alignment.CenterHorizontally).size(width = 40.dp, height = 4.dp).background(c.liniaMocna, RoundedCornerShape(2.dp)))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(32.dp).background(Brush.linearGradient(TooTokens.zorza), CircleShape), contentAlignment = Alignment.Center) {
                    Text("T", color = c.naAkcencie, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                }
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text(Teksty.t("asystent.tytul"), style = MaterialTheme.typography.titleMedium, color = c.tekst)
                    Text(
                        Teksty.t(
                            when (faza) {
                                Faza.GOTOWY -> "asystent.gotowy"
                                Faza.SLUCHA -> "asystent.slucha"
                                Faza.MYSLI -> "asystent.mysli"
                                Faza.MOWI -> "asystent.mowi"
                            },
                        ),
                        color = if (faza == Faza.GOTOWY) c.tekst3 else c.akcent,
                        fontSize = 13.sp,
                        modifier = Modifier.testTag("asystent_faza").semantics { liveRegion = LiveRegionMode.Polite },
                    )
                }
                TextButton(onClick = onZamknij, modifier = Modifier.testTag("asystent_zamknij")) { Text(Teksty.t("asystent.zamknij"), color = c.tekst2) }
            }
            if (zablokowany) {
                Text(
                    Teksty.t("asystent.zablokowany"),
                    color = c.uwaga,
                    fontSize = 12.sp,
                    modifier = Modifier.fillMaxWidth().background(c.uwagaTlo, RoundedCornerShape(TooTokens.Radius.md)).padding(10.dp).testTag("asystent_blokada"),
                )
            }
            Column(Modifier.fillMaxWidth().heightIn(max = 280.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (polecenie.isNotBlank()) {
                    Text(Teksty.t("asystent.polecenie"), color = c.tekst3, fontSize = 11.sp)
                    Text(
                        polecenie,
                        color = c.naBankaUz,
                        modifier = Modifier.background(c.bankaUz, RoundedCornerShape(TooTokens.Radius.lg)).padding(horizontal = 12.dp, vertical = 8.dp).testTag("asystent_polecenie"),
                    )
                }
                if (odpowiedz.isNotBlank()) {
                    Text(Teksty.t("asystent.odpowiedz"), color = c.tekst3, fontSize = 11.sp)
                    Text(odpowiedz, color = c.tekst, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.testTag("asystent_odpowiedz"))
                }
                val blad = komunikat ?: problem?.let { Teksty.t(it.klucz) }
                if (blad != null) Text(blad, color = c.blad, fontSize = 13.sp, modifier = Modifier.testTag("asystent_problem"))
                if (polecenie.isBlank() && odpowiedz.isBlank() && blad == null) {
                    Text(Teksty.t("asystent.podpowiedz"), color = c.tekst2, fontSize = 13.sp)
                }
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                val etykieta = Teksty.t(
                    when (faza) {
                        Faza.SLUCHA -> "asystent.koniecWypowiedzi"
                        Faza.MYSLI, Faza.MOWI -> "asystent.przerwij"
                        Faza.GOTOWY -> "asystent.mow"
                    },
                )
                FilledIconButton(
                    onClick = { if (faza == Faza.MYSLI) rozmowa.przerwij() else onMow() },
                    modifier = Modifier.size(72.dp).testTag("asystent_mow").semantics { contentDescription = etykieta },
                    colors = IconButtonDefaults.filledIconButtonColors(containerColor = if (faza == Faza.SLUCHA) c.too else c.akcent),
                ) {
                    Icon(painterResource(R.drawable.ic_mic), contentDescription = null, modifier = Modifier.size(32.dp))
                }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = pole,
                    onValueChange = { pole = it },
                    placeholder = { Text(Teksty.t("asystent.polePodpowiedz")) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                    keyboardActions = KeyboardActions(onSend = { rozmowa.napisz(pole); pole = "" }),
                    modifier = Modifier.weight(1f).testTag("asystent_pole"),
                    colors = OutlinedTextFieldDefaults.colors(unfocusedBorderColor = c.linia, focusedBorderColor = c.akcent),
                )
                FilledIconButton(
                    onClick = { rozmowa.napisz(pole); pole = "" },
                    enabled = pole.isNotBlank(),
                    modifier = Modifier.padding(start = 8.dp).size(46.dp).testTag("asystent_wyslij"),
                ) { Icon(painterResource(R.drawable.ic_send), contentDescription = Teksty.t("asystent.wyslij")) }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Switch(
                    checked = ustawienia.rozmowaCiagla,
                    onCheckedChange = { v -> magazyn.zmien { it.copy(rozmowaCiagla = v) } },
                    modifier = Modifier.testTag("asystent_ciagla"),
                )
                Spacer(Modifier.width(8.dp))
                Text(Teksty.t("asystent.rozmowaCiagla"), color = c.tekst2, fontSize = 13.sp, modifier = Modifier.weight(1f))
                TextButton(onClick = onOtworz, modifier = Modifier.testTag("asystent_otworz")) { Text(Teksty.t("asystent.otworzAplikacje"), color = c.akcent) }
            }
        }
    }
}
