// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/device/TooAccessibilityService.kt
// Responsibility:   Implements TooAccessibilityService.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.device

import android.accessibilityservice.AccessibilityService
import android.os.Bundle
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/**
 * Usługa dostępności Too (decyzja „Model wykonuje działania”): sterowanie dowolną aplikacją na polecenie właściciela — akcje globalne
 * (wstecz, ekran główny, ostatnie, powiadomienia), klikanie elementu po widocznym tekście, wpisywanie tekstu
 * w aktywne pole. Usługa NIE podejmuje działań samodzielnie: wykonuje wyłącznie polecenia przekazane przez
 * [DeviceActionExecutor] w turze właściciela. Dystrybucja APK z /releases poza Google Play (decyzja „Model wykonuje działania”, sekcja „Skutki”).
 *
 * APK sideload: użytkownik włącza usługę w Ustawienia → Dostępność; na Androidzie 13+ trzeba też zdjąć
 * „ograniczone ustawienia” w informacjach o aplikacji.
 */
class TooAccessibilityService : AccessibilityService() {

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onUnbind(intent: android.content.Intent?): Boolean {
        if (instance === this) instance = null
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        super.onDestroy()
    }

    // Nie reagujemy na zdarzenia samoczynnie (decyzja „Model wykonuje działania”, punkt „Jedyne zabezpieczenie, które zostaje”) — tylko na jawne polecenia.
    override fun onAccessibilityEvent(event: AccessibilityEvent?) = Unit

    override fun onInterrupt() = Unit

    /** Wykonuje jedno polecenie dostępności. Wołane z [AndroidDeviceToolkit.accessibility]. */
    fun perform(action: String, args: ToolArgs): ToolResult = when (action) {
        "back" -> globalOrFail(GLOBAL_ACTION_BACK, "wstecz")
        "home" -> globalOrFail(GLOBAL_ACTION_HOME, "ekran główny")
        "recents" -> globalOrFail(GLOBAL_ACTION_RECENTS, "ostatnie")
        "notifications" -> globalOrFail(GLOBAL_ACTION_NOTIFICATIONS, "powiadomienia")
        "click" -> clickByText(args.req("text"))
        "type" -> typeIntoFocused(args.req("text"))
        else -> ToolResult.fail("Nieznana akcja dostępności: $action")
    }

    private fun globalOrFail(action: Int, name: String): ToolResult =
        if (performGlobalAction(action)) ToolResult.OK else ToolResult.fail("Nie udało się wykonać akcji „$name”.")

    private fun clickByText(text: String): ToolResult {
        val root = rootInActiveWindow ?: return ToolResult.fail("Brak aktywnego okna.")
        val node = root.findAccessibilityNodeInfosByText(text).firstOrNull { it.isClickableChain() }
            ?: return ToolResult.fail("Nie znaleziono klikalnego elementu „$text”.")
        val target = generateSequence(node) { it.parent }.firstOrNull { it.isClickable }
            ?: return ToolResult.fail("Element „$text” nie jest klikalny.")
        return if (target.performAction(AccessibilityNodeInfo.ACTION_CLICK)) ToolResult.OK
        else ToolResult.fail("Kliknięcie „$text” nie powiodło się.")
    }

    private fun typeIntoFocused(text: String): ToolResult {
        val focused = findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
            ?: return ToolResult.fail("Brak aktywnego pola tekstowego.")
        val args = Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text) }
        return if (focused.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) ToolResult.OK
        else ToolResult.fail("Nie udało się wpisać tekstu.")
    }

    private fun AccessibilityNodeInfo.isClickableChain(): Boolean =
        generateSequence(this) { it.parent }.any { it.isClickable }

    companion object {
        @Volatile
        var instance: TooAccessibilityService? = null
            private set
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
