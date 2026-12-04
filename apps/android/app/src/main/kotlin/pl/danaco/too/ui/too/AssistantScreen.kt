// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.ui.too

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlin.math.roundToInt
import pl.danaco.too.AppContainer
import pl.danaco.too.asystent.Asystent
import pl.danaco.too.asystent.Bateria
import pl.danaco.too.asystent.RolaAsystenta
import pl.danaco.too.asystent.Strona
import pl.danaco.too.asystent.TooKafelekService
import pl.danaco.too.asystent.ZgodaNakladki
import pl.danaco.too.service.CoreConnectionService
import pl.danaco.too.tekst.Teksty
import pl.danaco.too.ui.theme.LocalTooColors

/** Stan uprawnień i ustawień systemu potrzebnych asystentowi (odświeżany po powrocie na ekran). */
data class StanSystemu(
    val rola: Boolean,
    val mikrofon: Boolean,
    val powiadomienia: Boolean,
    val nakladka: Boolean,
    val bateria: Boolean,
) {
    companion object {
        fun odczytaj(context: Context): StanSystemu = StanSystemu(
            rola = RolaAsystenta.jest(context),
            mikrofon = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED,
            powiadomienia = ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED,
            nakladka = ZgodaNakladki.jest(context),
            bateria = Bateria.bezOptymalizacji(context),
        )
    }
}

/** Stan systemu odświeżany przy każdym wznowieniu ekranu (po powrocie z ustawień systemu). */
@Composable
private fun rememberStanSystemu(): Pair<StanSystemu, () -> Unit> {
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    var licznik by remember { mutableIntStateOf(0) }
    DisposableEffect(owner) {
        val obserwator = LifecycleEventObserver { _, zdarzenie -> if (zdarzenie == Lifecycle.Event.ON_RESUME) licznik++ }
        owner.lifecycle.addObserver(obserwator)
        onDispose { owner.lifecycle.removeObserver(obserwator) }
    }
    val stan = remember(licznik) { StanSystemu.odczytaj(context) }
    return stan to { licznik++ }
}

/** Kroki kreatora i sekcje ekranu ustawień asystenta. */
enum class KrokAsystenta { ROLA, MIKROFON, POWIADOMIENIA, NAKLADKA, BATERIA }

/** Ekran „Asystent telefonu” (Więcej → Asystent telefonu). */
@Composable
fun AsystentScreen(container: AppContainer, onBack: () -> Unit) {
    val c = LocalTooColors.current
    BackHandler(onBack = onBack)
    val (stan, odswiez) = rememberStanSystemu()
    val ustawienia by container.asystent.stan.collectAsStateWithLifecycle()
    Column(Modifier.fillMaxSize().background(c.tlo).verticalScroll(rememberScrollState()).testTag("ekran_asystent")) {
        Row(Modifier.padding(start = 4.dp, top = 8.dp)) { TextButton(onClick = onBack) { Text("← Wróć") } }
        ScreenHeader(Teksty.t("ustawienia.tytul"))
        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(Teksty.t("ustawienia.opis"), color = c.tekst2, style = MaterialTheme.typography.bodyMedium)
            KrokAsystenta.entries.forEach { krok -> Card { SekcjaKroku(krok, stan, ustawienia, container, odswiez) } }
            Card {
                Overline(Teksty.t("ustawienia.rozmowa.nazwa"))
                Przelacznik(Teksty.t("ustawienia.rozmowa.ciagla"), Teksty.t("ustawienia.rozmowa.ciaglaOpis"), ustawienia.rozmowaCiagla, "przelacznik_rozmowa_ciagla") { v ->
                    container.asystent.zmien { it.copy(rozmowaCiagla = v) }
                }
                HorizontalDivider(color = c.linia)
                Przelacznik(Teksty.t("ustawienia.rozmowa.przerywanie"), Teksty.t("ustawienia.rozmowa.przerywanieOpis"), ustawienia.przerywanieMowa, "przelacznik_przerywanie") { v ->
                    container.asystent.zmien { it.copy(przerywanieMowa = v) }
                }
            }
            Card {
                Overline(Teksty.t("ustawienia.kafelek.nazwa"))
                Text(Teksty.t("ustawienia.kafelek.opis"), color = c.tekst2, fontSize = 13.sp)
                val context = LocalContext.current
                OutlinedButton(onClick = { TooKafelekService.popros(context) { } }, modifier = Modifier.testTag("przycisk_kafelek")) {
                    Text(Teksty.t("ustawienia.kafelek.dodaj"))
                }
            }
            Card(Modifier.padding(bottom = 24.dp)) {
                Overline(Teksty.t("ustawienia.glosnosc.nazwa"))
                Text(Teksty.t("ustawienia.glosnosc.opis"), color = c.tekst2, fontSize = 13.sp)
            }
        }
    }
}

/**
 * Kreator „Too jako asystent” — pokazywany raz po sparowaniu: rola asystenta, mikrofon, powiadomienia, zgoda na
 * nakładkę i praca w tle. Każdy krok można pominąć.
 */
@Composable
fun KreatorAsystenta(container: AppContainer, onKoniec: () -> Unit) {
    val c = LocalTooColors.current
    val (stan, odswiez) = rememberStanSystemu()
    val ustawienia by container.asystent.stan.collectAsStateWithLifecycle()
    var indeks by rememberSaveable { mutableIntStateOf(0) }
    val kroki = KrokAsystenta.entries
    val krok = kroki[indeks]
    val ostatni = indeks == kroki.lastIndex
    fun dalej() = if (ostatni) onKoniec() else indeks++
    Column(Modifier.fillMaxSize().background(c.tlo).verticalScroll(rememberScrollState()).padding(16.dp).testTag("kreator_asystenta"), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Spacer(Modifier.padding(top = 24.dp))
        Text(Teksty.t("kreator.tytul"), style = MaterialTheme.typography.headlineMedium, color = c.tekst)
        Text(Teksty.t("kreator.wstep"), color = c.tekst2, style = MaterialTheme.typography.bodyMedium)
        Text(Teksty.t("kreator.krok", "n" to indeks + 1, "razem" to kroki.size), color = c.tekst3, fontSize = 12.sp, modifier = Modifier.testTag("kreator_krok"))
        Card { SekcjaKroku(krok, stan, ustawienia, container, odswiez) }
        Row(verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = onKoniec, modifier = Modifier.testTag("kreator_pomin")) { Text(Teksty.t("kreator.pomin"), color = c.tekst2) }
            Spacer(Modifier.weight(1f))
            Button(onClick = { dalej() }, modifier = Modifier.testTag("kreator_dalej")) {
                Text(Teksty.t(if (ostatni) "kreator.gotowe" else "kreator.dalej"))
            }
        }
    }
}

@Composable
private fun ColumnScope.SekcjaKroku(krok: KrokAsystenta, stan: StanSystemu, u: Asystent, container: AppContainer, odswiez: () -> Unit) {
    val context = LocalContext.current
    val zgoda = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { odswiez() }
    when (krok) {
        KrokAsystenta.ROLA -> {
            Overline(Teksty.t("ustawienia.rola.nazwa"))
            Text(Teksty.t("ustawienia.rola.opis"), color = LocalTooColors.current.tekst2, fontSize = 13.sp)
            if (stan.rola) {
                Badge(Teksty.t("ustawienia.rola.ustawiono"), BadgeKind.Ok, Modifier.testTag("rola_ustawiona"))
            } else {
                Text(Teksty.t("ustawienia.rola.instrukcja"), color = LocalTooColors.current.tekst3, fontSize = 12.sp)
                Button(onClick = { RolaAsystenta.otworzUstawienia(context) }, modifier = Modifier.testTag("przycisk_rola")) {
                    Text(Teksty.t("ustawienia.rola.ustaw"))
                }
            }
        }
        KrokAsystenta.MIKROFON -> Uprawnienie(
            Teksty.t("ustawienia.mikrofon.nazwa"), Teksty.t("ustawienia.mikrofon.opis"), stan.mikrofon, "przycisk_mikrofon",
        ) { zgoda.launch(Manifest.permission.RECORD_AUDIO) }
        KrokAsystenta.POWIADOMIENIA -> Uprawnienie(
            Teksty.t("ustawienia.powiadomienia.nazwa"), Teksty.t("ustawienia.powiadomienia.opis"), stan.powiadomienia, "przycisk_powiadomienia",
        ) { zgoda.launch(Manifest.permission.POST_NOTIFICATIONS) }
        KrokAsystenta.NAKLADKA -> {
            Overline(Teksty.t("ustawienia.nakladka.nazwa"))
            Text(Teksty.t("ustawienia.nakladka.opis"), color = LocalTooColors.current.tekst2, fontSize = 13.sp)
            if (!stan.nakladka) {
                Text(Teksty.t("ustawienia.nakladka.zgoda"), color = LocalTooColors.current.tekst, style = MaterialTheme.typography.titleSmall)
                Text(Teksty.t("ustawienia.nakladka.zgodaOpis"), color = LocalTooColors.current.tekst3, fontSize = 12.sp)
                Button(onClick = { context.startActivity(ZgodaNakladki.intencja(context)) }, modifier = Modifier.testTag("przycisk_zgoda_nakladki")) {
                    Text(Teksty.t("ustawienia.zezwol"))
                }
            } else {
                Badge(Teksty.t("ustawienia.zezwolono"), BadgeKind.Ok)
            }
            Przelacznik(Teksty.t("ustawienia.nakladka.wlacz"), null, u.nakladka && stan.nakladka, "przelacznik_nakladka", enabled = stan.nakladka) { v ->
                container.asystent.zmien { it.copy(nakladka = v) }
                CoreConnectionService.sync(context, CoreConnectionService.potrzebna(context), CoreConnectionService.ACTION_NAKLADKA)
            }
            if (u.nakladka && stan.nakladka) UstawieniaNakladki(u, container)
        }
        KrokAsystenta.BATERIA -> {
            Overline(Teksty.t("ustawienia.bateria.nazwa"))
            Text(Teksty.t("ustawienia.bateria.opis"), color = LocalTooColors.current.tekst2, fontSize = 13.sp)
            if (stan.bateria) {
                Badge(Teksty.t("ustawienia.bateria.wylaczona"), BadgeKind.Ok, Modifier.testTag("bateria_bez_optymalizacji"))
            } else {
                Button(onClick = { runCatching { context.startActivity(Bateria.intencja(context)) } }, modifier = Modifier.testTag("przycisk_bateria")) {
                    Text(Teksty.t("ustawienia.bateria.wylacz"))
                }
            }
        }
    }
}

@Composable
private fun UstawieniaNakladki(u: Asystent, container: AppContainer) {
    val c = LocalTooColors.current
    Text(Teksty.t("ustawienia.nakladka.strona"), color = c.tekst, style = MaterialTheme.typography.titleSmall)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FilterChip(selected = u.strona == Strona.LEWA, onClick = { container.asystent.zmien { it.copy(strona = Strona.LEWA) } }, label = { Text(Teksty.t("ustawienia.nakladka.lewa")) }, modifier = Modifier.testTag("nakladka_lewa"))
        FilterChip(selected = u.strona == Strona.PRAWA, onClick = { container.asystent.zmien { it.copy(strona = Strona.PRAWA) } }, label = { Text(Teksty.t("ustawienia.nakladka.prawa")) }, modifier = Modifier.testTag("nakladka_prawa"))
    }
    Suwak(Teksty.t("ustawienia.nakladka.polozenie"), u.polozenie, 0, 100, "suwak_polozenie") { v -> container.asystent.zmien { it.copy(polozenie = v) } }
    Suwak(Teksty.t("ustawienia.nakladka.widocznosc"), u.widocznosc, Asystent.MIN_WIDOCZNOSC, 100, "suwak_widocznosc") { v -> container.asystent.zmien { it.copy(widocznosc = v) } }
}

@Composable
private fun Suwak(nazwa: String, wartosc: Int, od: Int, doo: Int, tag: String, onZmiana: (Int) -> Unit) {
    val c = LocalTooColors.current
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(nazwa, color = c.tekst2, fontSize = 13.sp, modifier = Modifier.weight(1f))
        Text(Teksty.t("ustawienia.nakladka.procent", "n" to wartosc), color = c.tekst3, fontSize = 12.sp)
    }
    Slider(
        value = wartosc.toFloat(),
        onValueChange = { onZmiana(it.roundToInt()) },
        valueRange = od.toFloat()..doo.toFloat(),
        modifier = Modifier.fillMaxWidth().testTag(tag),
    )
}

@Composable
private fun ColumnScope.Uprawnienie(nazwa: String, opis: String, jest: Boolean, tag: String, onZezwol: () -> Unit) {
    val c = LocalTooColors.current
    Overline(nazwa)
    Text(opis, color = c.tekst2, fontSize = 13.sp)
    if (jest) {
        Badge(Teksty.t("ustawienia.zezwolono"), BadgeKind.Ok)
    } else {
        Button(onClick = onZezwol, modifier = Modifier.testTag(tag)) { Text(Teksty.t("ustawienia.zezwol")) }
    }
}

@Composable
private fun Przelacznik(nazwa: String, opis: String?, wartosc: Boolean, tag: String, enabled: Boolean = true, onZmiana: (Boolean) -> Unit) {
    val c = LocalTooColors.current
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.weight(1f)) {
            Text(nazwa, color = c.tekst, style = MaterialTheme.typography.titleSmall)
            if (opis != null) Text(opis, color = c.tekst3, fontSize = 12.sp)
        }
        Spacer(Modifier.width(8.dp))
        Switch(checked = wartosc, onCheckedChange = onZmiana, enabled = enabled, modifier = Modifier.testTag(tag))
    }
}
