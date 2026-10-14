package pl.danaco.too

import android.content.Context
import java.io.File
import java.util.UUID
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import pl.danaco.too.client.OkHttpSocketConnector
import pl.danaco.too.client.ReconnectingCoreClient
import pl.danaco.too.data.FakeCoreRepository
import pl.danaco.too.data.FileDecisionSource
import pl.danaco.too.data.SharedPrefsSettingsStore
import pl.danaco.too.data.SwitchableCoreRepository
import pl.danaco.too.data.TransportCoreRepository
import pl.danaco.too.device.AndroidDeviceKeyStore
import pl.danaco.too.device.DeviceKeyStore
import pl.danaco.too.device.SmsGateway
import pl.danaco.too.device.UnavailableSmsGateway
import pl.danaco.too.device.UnavailableVoiceInput
import pl.danaco.too.device.VoiceInput
import pl.danaco.too.domain.CoreRepository
import pl.danaco.too.domain.SettingsStore
import pl.danaco.too.notify.AndroidSessionNotifier
import pl.danaco.too.notify.SessionNotifier

/** Ręczne wstrzykiwanie zależności (bez frameworka — aplikacja jest mała). */
class AppContainer(context: Context) {
    private val appContext = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    val settings: SettingsStore = SharedPrefsSettingsStore(
        prefs = appContext.getSharedPreferences("ustawienia", Context.MODE_PRIVATE),
        defaultUseMockCore = BuildConfig.DEBUG,
    )

    /** Identyfikator sesji połączenia — nowy przy każdym uruchomieniu procesu. */
    private val sessionId: String = UUID.randomUUID().toString()

    val repository: CoreRepository = SwitchableCoreRepository(settings, scope) { current ->
        if (current.useMockCore) {
            FakeCoreRepository(scope)
        } else {
            val transport = ReconnectingCoreClient(
                scope = scope,
                connector = OkHttpSocketConnector(),
                baseUrl = { current.coreUrl },
            )
            TransportCoreRepository(
                transport = transport,
                sessionId = sessionId,
                decisions = FileDecisionSource(File(appContext.filesDir, "decisions-export.json")),
            )
        }
    }

    val notifier: SessionNotifier = AndroidSessionNotifier(appContext)

    // Interfejsy z implementacją w „C2 ciąg dalszy” — na razie niedostępne albo bez podłączenia do rdzenia.
    val voice: VoiceInput = UnavailableVoiceInput
    val sms: SmsGateway = UnavailableSmsGateway
    val deviceKeys: DeviceKeyStore = AndroidDeviceKeyStore()
}
