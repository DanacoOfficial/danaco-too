package pl.danaco.too.device

import java.time.LocalTime
import pl.danaco.too.domain.AppSettings
import pl.danaco.too.messaging.SmsPolicySettings
import pl.danaco.too.notify.QuietSettings

/** Przeliczenie ustawień aplikacji na zasady SMS. */
fun AppSettings.smsPolicy(): SmsPolicySettings = SmsPolicySettings(
    autonomy = autonomy,
    consentedCategories = smsConsentCategories,
    gatewayEnabled = smsGatewayEnabled,
)

/** Przeliczenie ustawień aplikacji na ustawienia ciszy. */
fun AppSettings.quiet(): QuietSettings = QuietSettings(
    doNotDisturb = doNotDisturb,
    quietHoursEnabled = quietHoursEnabled,
    quietStart = LocalTime.of(quietStartMinutes / 60, quietStartMinutes % 60),
    quietEnd = LocalTime.of(quietEndMinutes / 60, quietEndMinutes % 60),
    urgentPassesQuiet = urgentPassesQuiet,
    quickQuietUntilEpochMs = quickQuietUntilEpochMs,
)
