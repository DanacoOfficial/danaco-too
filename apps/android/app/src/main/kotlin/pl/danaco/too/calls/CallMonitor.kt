// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/calls/CallMonitor.kt
// Responsibility:   Implements CallMonitor.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.calls

import android.Manifest
import android.content.Context
import android.provider.CallLog
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import pl.danaco.too.device.hasPermission

/** Czyta nieodebrane połączenia z dziennika systemowego (`READ_CALL_LOG`). */
class CallLogReader(private val context: Context) {
    fun canRead(): Boolean = hasPermission(context, Manifest.permission.READ_CALL_LOG)

    suspend fun missedSince(sinceMs: Long): List<MissedCallRecord> = withContext(Dispatchers.IO) {
        if (!canRead()) return@withContext emptyList()
        runCatching {
            context.contentResolver.query(
                CallLog.Calls.CONTENT_URI,
                arrayOf(CallLog.Calls.NUMBER, CallLog.Calls.CACHED_NAME, CallLog.Calls.DATE),
                "${CallLog.Calls.TYPE} = ? AND ${CallLog.Calls.DATE} >= ?",
                arrayOf(CallLog.Calls.MISSED_TYPE.toString(), sinceMs.toString()),
                "${CallLog.Calls.DATE} ASC",
            )?.use { c ->
                buildList {
                    while (c.moveToNext()) {
                        add(MissedCallRecord(c.getString(0).orEmpty(), c.getString(1), c.getLong(2)))
                    }
                }
            }.orEmpty()
        }.getOrDefault(emptyList())
    }
}

/**
 * Wykrywa nieodebrane połączenia: `TelephonyCallback` (stan dzwonienia → bezczynność bez zestawienia rozmowy,
 * wymaga `READ_PHONE_STATE`), następnie dopytanie dziennika połączeń o numer.
 */
class CallMonitor(
    private val context: Context,
    private val scope: CoroutineScope,
    private val reader: CallLogReader,
    private val onMissed: suspend (MissedCallRecord) -> Unit,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private var callback: TelephonyCallback? = null
    private var ringing = false
    private var answered = false
    private var ringStartedAt = 0L

    fun canMonitor(): Boolean = hasPermission(context, Manifest.permission.READ_PHONE_STATE)

    @Synchronized
    fun start() {
        if (callback != null || !canMonitor()) return
        val manager = context.getSystemService(TelephonyManager::class.java)
        val cb = object : TelephonyCallback(), TelephonyCallback.CallStateListener {
            override fun onCallStateChanged(state: Int) = handle(state)
        }
        manager.registerTelephonyCallback(context.mainExecutor, cb)
        callback = cb
    }

    @Synchronized
    fun stop() {
        val cb = callback ?: return
        context.getSystemService(TelephonyManager::class.java).unregisterTelephonyCallback(cb)
        callback = null
    }

    @Synchronized
    private fun handle(state: Int) {
        when (state) {
            TelephonyManager.CALL_STATE_RINGING -> {
                ringing = true
                answered = false
                ringStartedAt = clock()
            }
            TelephonyManager.CALL_STATE_OFFHOOK -> if (ringing) answered = true
            TelephonyManager.CALL_STATE_IDLE -> {
                val missed = ringing && !answered
                val since = ringStartedAt - 5_000
                ringing = false
                answered = false
                if (missed) scope.launch { checkLog(since) }
            }
        }
    }

    /** Dziennik systemowy uzupełnia się z opóźnieniem — ponawiamy krótko. */
    suspend fun checkLog(sinceMs: Long) {
        repeat(4) {
            delay(1_500)
            val found = reader.missedSince(sinceMs)
            if (found.isNotEmpty()) {
                found.forEach { onMissed(it) }
                return
            }
        }
        // Bez dostępu do dziennika: zdarzenie bez numeru.
        if (!reader.canRead()) onMissed(MissedCallRecord("unknown", null, clock()))
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
