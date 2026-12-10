// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/AppContainer.kt
// Responsibility:   Implements AppContainer.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too

import android.content.Context
import androidx.fragment.app.FragmentActivity
import java.io.File
import java.lang.ref.WeakReference
import java.util.UUID
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import pl.danaco.too.assistant.AndroidSpeaker
import pl.danaco.too.assistant.AssistantStore
import pl.danaco.too.assistant.AndroidMicrophone
import pl.danaco.too.assistant.AssistantPrefs
import pl.danaco.too.assistant.VoiceConversation
import pl.danaco.too.assistant.TooServer
import pl.danaco.too.audit.ActionLog
import pl.danaco.too.core.IdentityStore
import pl.danaco.too.core.KeystoreSeedWrapper
import pl.danaco.too.core.LegacyStorageMigration
import pl.danaco.too.core.MigrationOutcome
import pl.danaco.too.core.PrefsMigrationStore
import pl.danaco.too.core.TooSession
import pl.danaco.too.notify.CoreNotifier
import pl.danaco.too.calls.CallLogReader
import pl.danaco.too.calls.CallMonitor
import pl.danaco.too.client.OkHttpSocketConnector
import pl.danaco.too.client.ReconnectingCoreClient
import pl.danaco.too.data.FakeCoreRepository
import pl.danaco.too.data.FileDecisionSource
import pl.danaco.too.data.SharedPrefsSettingsStore
import pl.danaco.too.data.SwitchableCoreRepository
import pl.danaco.too.data.TransportCoreRepository
import pl.danaco.too.device.AndroidDeviceKeyStore
import pl.danaco.too.device.AndroidDeviceToolkit
import pl.danaco.too.device.AndroidSmsGateway
import pl.danaco.too.device.DeviceActionExecutor
import pl.danaco.too.device.DeviceCoordinator
import pl.danaco.too.device.DeviceKeyStore
import pl.danaco.too.device.FileActionLogStore
import pl.danaco.too.device.FileOutgoingSmsStore
import pl.danaco.too.device.VoiceInput
import pl.danaco.too.domain.CoreRepository
import pl.danaco.too.domain.SettingsStore
import pl.danaco.too.notify.AndroidDeviceNotifier
import pl.danaco.too.notify.AndroidLocalSpeaker
import pl.danaco.too.notify.AndroidSessionNotifier
import pl.danaco.too.notify.SessionNotifier
import pl.danaco.too.security.BiometricCriticalActionGuard
import pl.danaco.too.security.CriticalActionGuard
import pl.danaco.too.voice.AudioRecordCapture
import pl.danaco.too.voice.AudioTrackSink
import pl.danaco.too.voice.CoreVoiceInput

/** Uruchamia [LegacyStorageMigration] na plikach SharedPreferences aplikacji i usuwa puste pliki wersji 0.1.4. */
private fun migrateLegacyStorage(context: Context): MigrationOutcome {
    fun prefs(name: String) = PrefsMigrationStore(context.getSharedPreferences(name, Context.MODE_PRIVATE))
    val outcome = LegacyStorageMigration(
        legacyIdentity = prefs(LegacyStorageMigration.LEGACY_IDENTITY_FILE),
        identity = prefs("identity"),
        legacySettings = prefs(LegacyStorageMigration.LEGACY_SETTINGS_FILE),
        settings = prefs("settings"),
        legacySession = prefs(LegacyStorageMigration.LEGACY_SESSION_FILE),
        session = prefs("session"),
        legacyWrapper = KeystoreSeedWrapper(LegacyStorageMigration.LEGACY_SEED_ALIAS),
        wrapper = KeystoreSeedWrapper(),
        dropLegacyKey = LegacyStorageMigration::deleteLegacyKeystoreEntry,
        legacyAssistant = prefs(LegacyStorageMigration.LEGACY_ASSISTANT_FILE),
        assistant = prefs("assistant"),
    ).run()
    listOf(
        LegacyStorageMigration.LEGACY_IDENTITY_FILE,
        LegacyStorageMigration.LEGACY_SETTINGS_FILE,
        LegacyStorageMigration.LEGACY_SESSION_FILE,
        LegacyStorageMigration.LEGACY_WIDGET_FILE,
        LegacyStorageMigration.LEGACY_ASSISTANT_FILE,
    ).forEach { runCatching { context.deleteSharedPreferences(it) } }
    return outcome
}

/** Ręczne wstrzykiwanie zależności (bez frameworka — aplikacja jest mała). */
class AppContainer(context: Context) {
    private val appContext = context.applicationContext
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    /** Przeniesienie zapisu wersji 0.1.4 (polskie nazwy plików, kluczy i aliasu Keystore) przed pierwszym odczytem tożsamości. */
    private val legacyMigration: MigrationOutcome = migrateLegacyStorage(appContext)

    /**
     * Sesja wobec prawdziwego rdzenia (parowanie Ed25519, `/api/…`, WebSocket `/ws` z zapasem SSE) — rozmowa, Dzień,
     * Pamięć, Dostępy, powiadomienia i widżet.
     */
    /** Współdzielona tożsamość urządzenia (klucz Ed25519 + rejestracja) — używana przez sesję i transport urządzeń. */
    private val identity = IdentityStore(appContext.getSharedPreferences("identity", Context.MODE_PRIVATE), KeystoreSeedWrapper())

    val session: TooSession = TooSession(
        identity = identity,
        prefs = appContext.getSharedPreferences("session", Context.MODE_PRIVATE),
        scope = scope,
    ).also {
        it.observer = CoreNotifier(appContext)
        // Klucza wersji 0.1.4 nie dało się odszyfrować: urządzenie trzeba sparować ponownie, a ekran parowania mówi dlaczego.
        if (legacyMigration.identityLost) {
            it.forget("Po aktualizacji aplikacji nie udało się odtworzyć klucza tego telefonu. Sparuj go ponownie nowym kodem.")
        }
    }

    /**
     * Uwierzytelnienie gniazda urządzeń wyzwaniem `auth.challenge` (decyzja „Uwierzytelnienie urządzeń”) — ten sam podpis co EventChannel/CoreApi
     * (NIE HandshakeAuth.None). Zwraca null, gdy urządzenie nie jest sparowane.
     */
    private val challengeAuth = pl.danaco.too.client.WsChallengeAuth { nonce ->
        val device = session.device.value ?: return@WsChallengeAuth null
        pl.danaco.too.client.WsSignature(
            deviceId = device.deviceId,
            signatureBase64 = identity.key().signBase64(pl.danaco.too.core.Signing.challengeText(nonce, device.deviceId)),
        )
    }

    /** Zgłaszanie zdarzeń telefonu do rdzenia (phone.event) przez uwierzytelniony CoreApi sesji. */
    private val phoneEventSink = pl.danaco.too.device.PhoneEventSink { events ->
        runCatching { session.core.phoneEvents(events) }.isSuccess
    }

    /**
     * Funkcje telefonu (głos w trybie samochodowym, SMS, połączenia) używają osobnego protokołu zdarzeń urządzenia,
     * którego rdzeń jeszcze nie ma (zgłoszenia zmian kontraktu 7–10) — domyślnie działają na atrapie rdzenia.
     */
    val settings: SettingsStore = SharedPrefsSettingsStore(
        prefs = appContext.getSharedPreferences("settings", Context.MODE_PRIVATE),
        // decyzja „Model wykonuje działania (pełna autonomia na polecenie właściciela)”/zad.1: domyślnie prawdziwy rdzeń (atrapa tylko po jawnym włączeniu w ustawieniach).
        defaultUseMockCore = false,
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
                challengeAuth = challengeAuth,
            )
            // Odwołanie urządzenia wykryte na gnieździe urządzeń → skasuj tożsamość (jak w sesji).
            scope.launch {
                transport.rejections.collect { rejection ->
                    if (rejection.revoked) {
                        session.forget("To urządzenie zostało odwołane przez Danaco Official. Sparuj je ponownie nowym kodem.")
                    }
                }
            }
            TransportCoreRepository(
                transport = transport,
                sessionId = sessionId,
                decisions = FileDecisionSource(File(appContext.filesDir, "decisions-export.json")),
            )
        }
    }

    val notifier: SessionNotifier = AndroidSessionNotifier(appContext)

    /** Dziennik działań telefonu (ekran „Dziennik”). */
    val actionLog: ActionLog = ActionLog(FileActionLogStore(File(appContext.filesDir, "action-log.json")), System::currentTimeMillis)

    val smsGateway = AndroidSmsGateway(appContext)

    /** Głos, SMS i połączenia spięte z rdzeniem. */
    val coordinator: DeviceCoordinator = DeviceCoordinator(
        repository = repository,
        sessionId = sessionId,
        scope = scope,
        log = actionLog,
        smsGateway = smsGateway,
        smsStore = FileOutgoingSmsStore(File(appContext.filesDir, "sms-queue.json")),
        sink = AudioTrackSink(),
        notifier = AndroidDeviceNotifier(appContext),
        speaker = AndroidLocalSpeaker(appContext),
        settings = { settings.settings.value },
        phoneEvents = phoneEventSink,
    )

    /**
     * Wykonawca narzędzi urządzeń target=android (decyzja „Model wykonuje działania”, punkt „Wykonanie narzędzi”): odbiera device.action z rdzenia (sms.send,
     * phone.call, ustawienia, aplikacje, usługa dostępności) i odsyła device.action.result. Działa tylko w turach
     * właściciela (rdzeń tak gwarantuje) i gdy urządzenie jest sparowane.
     */
    val deviceActions: DeviceActionExecutor = DeviceActionExecutor(
        repository = repository,
        sessionId = sessionId,
        scope = scope,
        toolkit = AndroidDeviceToolkit(appContext, smsGateway),
        log = actionLog,
        paired = { session.device.value != null },
    ).also { it.start() }

    val capture = AudioRecordCapture(appContext)
    val voiceInput = CoreVoiceInput(coordinator.voice, capture)
    val voice: VoiceInput = voiceInput

    val callMonitor = CallMonitor(appContext, scope, CallLogReader(appContext), { coordinator.onMissedCall(it) })

    val deviceKeys: DeviceKeyStore = AndroidDeviceKeyStore()

    /** Ustawienia asystenta systemowego i nakładki krawędzi. */
    val assistant: AssistantStore = AssistantPrefs(appContext.getSharedPreferences("assistant", Context.MODE_PRIVATE))

    /** Rozmowa głosowa asystenta (panel z przycisku bocznego, kafelka, nakładki) z prawdziwym serwerem Too. */
    val conversation: VoiceConversation = VoiceConversation(
        scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate),
        microphone = AndroidMicrophone(capture),
        server = TooServer(session),
        speaker = AndroidSpeaker(appContext),
        settings = { assistant.state.value },
    )

    private var activityRef: WeakReference<FragmentActivity>? = null

    /** Potwierdzanie działań krytycznych (BiometricPrompt wymaga bieżącej aktywności). */
    val guard: CriticalActionGuard = BiometricCriticalActionGuard(appContext) { activityRef?.get() }

    fun attachActivity(activity: FragmentActivity?) {
        activityRef = activity?.let { WeakReference(it) }
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
