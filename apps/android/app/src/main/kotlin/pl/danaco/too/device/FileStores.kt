// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/device/FileStores.kt
// Responsibility:   Implements FileStores.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.device

import java.io.File
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import pl.danaco.too.audit.ActionEntry
import pl.danaco.too.audit.ActionLogStore
import pl.danaco.too.messaging.OutgoingSms
import pl.danaco.too.messaging.OutgoingSmsStore

private val storeJson = Json { ignoreUnknownKeys = true; encodeDefaults = true }

private fun File.writeAtomically(text: String) {
    val tmp = File(parentFile, "$name.tmp")
    tmp.writeText(text)
    if (!tmp.renameTo(this)) {
        writeText(text)
        tmp.delete()
    }
}

/** Kolejka SMS w pliku JSON (przeżywa restart procesu; wysyłka zaplanowana nie ginie). */
class FileOutgoingSmsStore(private val file: File) : OutgoingSmsStore {
    private val serializer = ListSerializer(OutgoingSms.serializer())

    override fun load(): List<OutgoingSms> =
        runCatching { storeJson.decodeFromString(serializer, file.readText()) }.getOrDefault(emptyList())

    override fun save(items: List<OutgoingSms>) {
        runCatching { file.writeAtomically(storeJson.encodeToString(serializer, items)) }
    }
}

/** Dziennik działań w pliku JSON. */
class FileActionLogStore(private val file: File) : ActionLogStore {
    private val serializer = ListSerializer(ActionEntry.serializer())

    override fun load(): List<ActionEntry> =
        runCatching { storeJson.decodeFromString(serializer, file.readText()) }.getOrDefault(emptyList())

    override fun save(entries: List<ActionEntry>) {
        runCatching { file.writeAtomically(storeJson.encodeToString(serializer, entries)) }
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
