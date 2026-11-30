// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import pl.danaco.too.MainActivity
import pl.danaco.too.R
import pl.danaco.too.TooApplication
import pl.danaco.too.core.WidgetState

/**
 * Widżet ekranu głównego: stan połączenia z rdzeniem, liczby decyzji, agentów i zadań, ostatnia odpowiedź Too
 * oraz przycisk „Napisz do Too” (otwiera rozmowę). Stan pochodzi z sesji (`TooSession` → [publish]).
 */
class TooWidget : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        render(context, manager, ids)
        val app = context.applicationContext as? TooApplication ?: return
        val pending = goAsync()
        CoroutineScope(SupervisorJob() + Dispatchers.IO).launch {
            try {
                // Limit czasu: odświeżenie nie może trzymać goAsync w nieskończoność (ANR/zabicie procesu).
                kotlinx.coroutines.withTimeout(9_000L) { app.container.session.refreshSnapshot() }
            } catch (_: Exception) {
                // błąd/limit czasu — i tak kończymy
            } finally {
                pending.finish()
            }
        }
    }

    companion object {
        private const val PREFS = "widzet"

        /** Zapisuje stan i odświeża wszystkie widżety. */
        fun publish(context: Context, state: WidgetState) {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putBoolean("sparowano", state.paired)
                .putBoolean("online", state.online)
                .putLong("decyzje", state.pendingDecisions)
                .putLong("agenci", state.activeAgents)
                .putLong("zadania", state.pendingJobs)
                .putString("odpowiedz", state.lastAnswer)
                .putString("czas", state.updatedAt)
                .apply()
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, TooWidget::class.java))
            if (ids.isNotEmpty()) render(context, manager, ids)
        }

        fun render(context: Context, manager: AppWidgetManager, ids: IntArray) {
            val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val paired = p.getBoolean("sparowano", false)
            val online = p.getBoolean("online", false)
            val views = RemoteViews(context.packageName, R.layout.widget_too)
            views.setTextViewText(
                R.id.widget_stan,
                when {
                    !paired -> "Niesparowane"
                    online -> "Na żywo · ${p.getString("czas", "").orEmpty()}"
                    else -> "Rozłączono"
                },
            )
            views.setTextColor(R.id.widget_stan, if (online) 0xFF2EE6C8.toInt() else 0xFFFE758B.toInt())
            views.setTextViewText(
                R.id.widget_liczby,
                "Decyzje ${p.getLong("decyzje", 0)} · Agenci ${p.getLong("agenci", 0)} · Zadania ${p.getLong("zadania", 0)}",
            )
            val answer = p.getString("odpowiedz", "").orEmpty().trim()
            views.setTextViewText(
                R.id.widget_odpowiedz,
                when {
                    !paired -> "Otwórz aplikację i sparuj telefon kodem od Danaco Official."
                    answer.isEmpty() -> "Zapytaj Too o dzień, agentów albo pamięć."
                    else -> "Too: $answer"
                },
            )
            views.setOnClickPendingIntent(R.id.widget_korzen, open(context, MainActivity.SCREEN_DAY, 1))
            views.setOnClickPendingIntent(R.id.widget_napisz, open(context, MainActivity.SCREEN_CHAT, 2))
            manager.updateAppWidget(ids, views)
        }

        private fun open(context: Context, screen: String, code: Int): PendingIntent = PendingIntent.getActivity(
            context,
            100 + code,
            Intent(context, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(MainActivity.EXTRA_SCREEN, screen)
                .putExtra(MainActivity.EXTRA_FOCUS_INPUT, screen == MainActivity.SCREEN_CHAT),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }
}
