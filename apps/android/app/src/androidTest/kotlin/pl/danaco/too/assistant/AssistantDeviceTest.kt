// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/androidTest/kotlin/pl/danaco/too/assistant/AssistantDeviceTest.kt
// Responsibility:   Implements AssistantDeviceTest.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.assistant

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
import pl.danaco.too.text.Texts

/**
 * Testy na urządzeniu (emulator Android 15): deklaracje asystenta systemowego, panel asystenta z ACTION_ASSIST,
 * teksty z zasobu text-pl.json, nakładka krawędzi z gestem wysunięcia.
 */
@RunWith(AndroidJUnit4::class)
class AssistantDeviceTest {
    private val instr = InstrumentationRegistry.getInstrumentation()
    private val ctx: Context = instr.targetContext
    private val device: UiDevice = UiDevice.getInstance(instr)
    private val pkg = ctx.packageName

    private fun shell(cmd: String): String = device.executeShellCommand(cmd)

    @After
    fun cleanup() {
        (ctx.applicationContext as TooApplication).container.assistant.change { it.copy(overlay = false) }
        CoreConnectionService.sync(ctx, CoreConnectionService.required(ctx), CoreConnectionService.ACTION_OVERLAY)
        device.pressHome()
    }

    @Test
    fun assistant_service_is_declared_with_session_and_recognition() {
        val services = ctx.packageManager.queryIntentServices(
            Intent(VoiceInteractionService.SERVICE_INTERFACE).setPackage(pkg),
            PackageManager.GET_META_DATA,
        )
        val vis = services.single().serviceInfo
        assertEquals(TooAssistantService::class.java.name, vis.name)
        assertEquals(android.Manifest.permission.BIND_VOICE_INTERACTION, vis.permission)
        assertNotNull(vis.metaData?.getInt("android.voice_interaction"))
        val recognition = ctx.packageManager.queryIntentServices(Intent("android.speech.RecognitionService").setPackage(pkg), 0)
        assertEquals(1, recognition.size)
        val tile = ctx.packageManager.queryIntentServices(Intent(TileService.ACTION_QS_TILE).setPackage(pkg), 0)
        assertEquals(TooTileService::class.java.name, tile.single().serviceInfo.name)
    }

    @Test
    fun assist_and_voice_command_open_too_panel() {
        for (action in listOf(Intent.ACTION_ASSIST, Intent.ACTION_VOICE_COMMAND)) {
            val targets = ctx.packageManager.queryIntentActivities(Intent(action).setPackage(pkg), 0)
            assertEquals(AssistantActivity::class.java.name, targets.single().activityInfo.name, action)
        }

        ctx.startActivity(AssistantActivity.intent(ctx, "test", listener = false))
        assertNotNull(device.wait(Until.findObject(By.res("assistant_panel")), 10_000), "panel asystenta")
        assertNotNull(device.findObject(By.res("assistant_speak")))
        assertNotNull(device.findObject(By.text(Texts.t("assistant.openApp"))))
        device.findObject(By.res("assistant_close")).click()
        assertTrue(device.wait(Until.gone(By.res("assistant_panel")), 5_000))
    }

    @Test
    fun texts_from_contracts_are_in_apk() {
        assertTrue(Texts.has("assistant.speak"))
        assertEquals("Mów", Texts.t("assistant.speak"))
        assertTrue(Texts.t("settings.overlay.consent").startsWith("Wyświetlanie nad innymi"))
    }

    @Test
    fun edge_overlay_slides_out_panel_on_gesture() {
        shell("appops set $pkg SYSTEM_ALERT_WINDOW allow")
        val container = (ctx.applicationContext as TooApplication).container
        container.assistant.change { it.copy(overlay = true, page = Page.RIGHT, location = 40, visibility = 90) }
        CoreConnectionService.sync(ctx, true, CoreConnectionService.ACTION_OVERLAY)
        device.pressHome()
        val handle = device.wait(Until.findObject(By.res("overlay_handle")), 10_000)
        assertNotNull(handle, "uchwyt przy krawędzi")
        val b = handle.visibleBounds
        assertTrue(b.right >= device.displayWidth - 2, "uchwyt przy prawej krawędzi: $b")
        device.swipe(b.centerX(), b.centerY(), b.centerX() - 300, b.centerY(), 30)
        assertNotNull(device.wait(Until.findObject(By.res("overlay_panel")), 5_000), "panel wysunięty")
        assertNotNull(device.findObject(By.res("overlay_conversation")))
        device.findObject(By.res("overlay_collapse")).click()
        assertNotNull(device.wait(Until.findObject(By.res("overlay_handle")), 5_000), "panel zwinięty do uchwytu")
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
