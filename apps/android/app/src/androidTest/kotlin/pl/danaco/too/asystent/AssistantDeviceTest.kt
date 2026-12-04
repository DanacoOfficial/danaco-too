// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.asystent

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.service.quicksettings.TileService
import android.service.voice.VoiceInteractionService
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import pl.danaco.too.TooApplication
import pl.danaco.too.service.CoreConnectionService
import pl.danaco.too.tekst.Teksty

/**
 * Testy na urządzeniu (emulator Android 15): deklaracje asystenta systemowego, panel asystenta z ACTION_ASSIST,
 * teksty z zasobu tekst-pl.json, nakładka krawędzi z gestem wysunięcia.
 */
@RunWith(AndroidJUnit4::class)
class AsystentUrzadzenieTest {
    private val instr = InstrumentationRegistry.getInstrumentation()
    private val ctx: Context = instr.targetContext
    private val device: UiDevice = UiDevice.getInstance(instr)
    private val pkg = ctx.packageName

    private fun shell(cmd: String): String = device.executeShellCommand(cmd)

    @After
    fun sprzatanie() {
        (ctx.applicationContext as TooApplication).container.asystent.zmien { it.copy(nakladka = false) }
        CoreConnectionService.sync(ctx, CoreConnectionService.potrzebna(ctx), CoreConnectionService.ACTION_NAKLADKA)
        device.pressHome()
    }

    @Test
    fun usluga_asystenta_jest_zadeklarowana_z_sesja_i_rozpoznawaniem() {
        val uslugi = ctx.packageManager.queryIntentServices(
            Intent(VoiceInteractionService.SERVICE_INTERFACE).setPackage(pkg),
            PackageManager.GET_META_DATA,
        )
        val vis = uslugi.single().serviceInfo
        assertEquals(TooAsystentService::class.java.name, vis.name)
        assertEquals(android.Manifest.permission.BIND_VOICE_INTERACTION, vis.permission)
        assertNotNull(vis.metaData?.getInt("android.voice_interaction"))
        val rozpoznawanie = ctx.packageManager.queryIntentServices(Intent("android.speech.RecognitionService").setPackage(pkg), 0)
        assertEquals(1, rozpoznawanie.size)
        val kafelek = ctx.packageManager.queryIntentServices(Intent(TileService.ACTION_QS_TILE).setPackage(pkg), 0)
        assertEquals(TooKafelekService::class.java.name, kafelek.single().serviceInfo.name)
    }

    @Test
    fun assist_i_voice_command_otwieraja_panel_too() {
        for (akcja in listOf(Intent.ACTION_ASSIST, Intent.ACTION_VOICE_COMMAND)) {
            val cele = ctx.packageManager.queryIntentActivities(Intent(akcja).setPackage(pkg), 0)
            assertEquals(AsystentActivity::class.java.name, cele.single().activityInfo.name, akcja)
        }

        ctx.startActivity(AsystentActivity.intencja(ctx, "test", nasluch = false))
        assertNotNull(device.wait(Until.findObject(By.res("panel_asystenta")), 10_000), "panel asystenta")
        assertNotNull(device.findObject(By.res("asystent_mow")))
        assertNotNull(device.findObject(By.text(Teksty.t("asystent.otworzAplikacje"))))
        device.findObject(By.res("asystent_zamknij")).click()
        assertTrue(device.wait(Until.gone(By.res("panel_asystenta")), 5_000))
    }

    @Test
    fun teksty_z_contracts_sa_w_apk() {
        assertTrue(Teksty.ma("asystent.mow"))
        assertEquals("Mów", Teksty.t("asystent.mow"))
        assertTrue(Teksty.t("ustawienia.nakladka.zgoda").startsWith("Wyświetlanie nad innymi"))
    }

    @Test
    fun nakladka_krawedzi_wysuwa_panel_gestem() {
        shell("appops set $pkg SYSTEM_ALERT_WINDOW allow")
        val container = (ctx.applicationContext as TooApplication).container
        container.asystent.zmien { it.copy(nakladka = true, strona = Strona.PRAWA, polozenie = 40, widocznosc = 90) }
        CoreConnectionService.sync(ctx, true, CoreConnectionService.ACTION_NAKLADKA)
        device.pressHome()
        val uchwyt = device.wait(Until.findObject(By.res("nakladka_uchwyt")), 10_000)
        assertNotNull(uchwyt, "uchwyt przy krawędzi")
        val b = uchwyt.visibleBounds
        assertTrue(b.right >= device.displayWidth - 2, "uchwyt przy prawej krawędzi: $b")
        device.swipe(b.centerX(), b.centerY(), b.centerX() - 300, b.centerY(), 30)
        assertNotNull(device.wait(Until.findObject(By.res("nakladka_panel")), 5_000), "panel wysunięty")
        assertNotNull(device.findObject(By.res("nakladka_rozmowa")))
        device.findObject(By.res("nakladka_zwin")).click()
        assertNotNull(device.wait(Until.findObject(By.res("nakladka_uchwyt")), 5_000), "panel zwinięty do uchwytu")
    }
}
