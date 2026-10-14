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
