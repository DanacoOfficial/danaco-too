// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.ui

/** Podekrany otwierane z Ustawień, rozmowy i powiadomień (poza dolnym paskiem). */
enum class SubScreen(val key: String) {
    Car("car"),
    Sms("sms"),
    Log("log"),
    Notifications("notifications"),
    Security("security"),
    ;

    companion object {
        fun fromKey(key: String?): SubScreen? = entries.firstOrNull { it.key == key }
    }
}
