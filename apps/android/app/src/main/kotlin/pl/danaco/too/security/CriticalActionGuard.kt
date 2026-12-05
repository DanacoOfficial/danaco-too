// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/security/CriticalActionGuard.kt
// Responsibility:   Implements CriticalActionGuard.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.security

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine

/** Wynik potwierdzenia działania krytycznego. */
sealed interface GuardResult {
    /** Potwierdzono; [signature] to podpis wyzwania kluczem wymagającym uwierzytelnienia przy każdym użyciu. */
    class Confirmed(val signature: ByteArray) : GuardResult

    data object Cancelled : GuardResult

    /** Brak biometrii/blokady ekranu albo klucz unieważniony. */
    data class Unavailable(val reason: String) : GuardResult

    data class Failed(val reason: String) : GuardResult
}

/** Potwierdzenie działań krytycznych (zatwierdzenie wysyłki SMS, podniesienie autonomii). */
interface CriticalActionGuard {
    suspend fun confirm(title: String, subtitle: String, challenge: ByteArray): GuardResult
}

/** Atrapa do testów: zwraca zadany wynik i zapamiętuje prośby. */
class FakeCriticalActionGuard(var result: GuardResult = GuardResult.Confirmed(byteArrayOf(1))) : CriticalActionGuard {
    val requests: MutableList<String> = mutableListOf()

    override suspend fun confirm(title: String, subtitle: String, challenge: ByteArray): GuardResult {
        requests += title
        return result
    }
}

/**
 * BiometricPrompt z CryptoObject: klucz ECDSA P-256 w Keystore (`setUserAuthenticationRequired`, uwierzytelnienie
 * przy każdym użyciu, biometria klasy 3 albo PIN/wzór/hasło urządzenia). Bez blokady ekranu klucz nie powstanie
 * — wtedy wynik to [GuardResult.Unavailable].
 */
class BiometricCriticalActionGuard(
    private val context: Context,
    private val activity: () -> FragmentActivity?,
) : CriticalActionGuard {

    private val authenticators = BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL

    override suspend fun confirm(title: String, subtitle: String, challenge: ByteArray): GuardResult {
        val host = activity() ?: return GuardResult.Unavailable("Ekran niedostępny.")
        when (BiometricManager.from(context).canAuthenticate(authenticators)) {
            BiometricManager.BIOMETRIC_SUCCESS -> Unit
            BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED ->
                return GuardResult.Unavailable("Ustaw blokadę ekranu lub odcisk palca, aby potwierdzać działania krytyczne.")
            else -> return GuardResult.Unavailable("Uwierzytelnianie biometryczne jest niedostępne na tym urządzeniu.")
        }
        val signature = try {
            prepareSignature()
        } catch (e: KeyPermanentlyInvalidatedException) {
            runCatching { KeyStore.getInstance(PROVIDER).apply { load(null) }.deleteEntry(ALIAS) }
            return GuardResult.Unavailable("Zmieniono biometrię urządzenia — potwierdź ponownie.")
        } catch (e: Exception) {
            return GuardResult.Unavailable(e.message ?: "Nie udało się przygotować klucza potwierdzeń.")
        }
        return suspendCancellableCoroutine { cont ->
            val prompt = BiometricPrompt(
                host,
                ContextCompat.getMainExecutor(context),
                object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                        val bound = result.cryptoObject?.signature
                        val value = runCatching { bound!!.apply { update(challenge) }.sign() }
                        if (cont.isActive) {
                            cont.resume(value.fold({ GuardResult.Confirmed(it) }, { GuardResult.Failed(it.message ?: "Błąd podpisu.") }))
                        }
                    }

                    override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                        val cancelled = errorCode == BiometricPrompt.ERROR_USER_CANCELED ||
                            errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON ||
                            errorCode == BiometricPrompt.ERROR_CANCELED
                        if (cont.isActive) cont.resume(if (cancelled) GuardResult.Cancelled else GuardResult.Failed(errString.toString()))
                    }
                },
            )
            val info = BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setSubtitle(subtitle)
                .setAllowedAuthenticators(authenticators)
                .build()
            prompt.authenticate(info, BiometricPrompt.CryptoObject(signature))
            cont.invokeOnCancellation { runCatching { prompt.cancelAuthentication() } }
        }
    }

    private fun prepareSignature(): Signature {
        val store = KeyStore.getInstance(PROVIDER).apply { load(null) }
        if (!store.containsAlias(ALIAS)) {
            val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN)
                .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_SHA256)
                .setUserAuthenticationRequired(true)
                .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG or KeyProperties.AUTH_DEVICE_CREDENTIAL)
                .setInvalidatedByBiometricEnrollment(true)
                .build()
            KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, PROVIDER).apply { initialize(spec) }.generateKeyPair()
        }
        val key = store.getKey(ALIAS, null) as PrivateKey
        return Signature.getInstance("SHA256withECDSA").apply { initSign(key) }
    }

    private companion object {
        const val PROVIDER = "AndroidKeyStore"
        const val ALIAS = "danaco-too-critical-key"
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
