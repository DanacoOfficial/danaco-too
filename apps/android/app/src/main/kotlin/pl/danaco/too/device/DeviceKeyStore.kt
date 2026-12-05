// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/device/DeviceKeyStore.kt
// Responsibility:   Implements DeviceKeyStore.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.device

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import java.security.KeyFactory
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Gdzie fizycznie leży klucz urządzenia. */
enum class KeySecurityLevel { STRONGBOX, TEE, SOFTWARE, UNKNOWN }

/**
 * Algorytm podpisu klucza urządzenia. [ED25519] jest próbowany jako pierwszy; gdy Keystore urządzenia go nie
 * obsługuje, używany jest [ES256] (ECDSA P-256 / SHA-256, decyzja „Uwierzytelnienie urządzeń”) — algorytm jest deklarowany w rejestracji
 * urządzenia (zgłoszenie zmiany kontraktu: pole `keyAlgorithm`).
 */
enum class KeyAlgorithm(val wire: String, val signatureName: String) {
    ED25519("Ed25519", "Ed25519"),
    ES256("ES256", "SHA256withECDSA"),
}

/** Klucz publiczny (X.509 DER) i łańcuch atestacji (certyfikaty DER) do rejestracji urządzenia (decyzja „Uwierzytelnienie urządzeń”). */
class DeviceKeyInfo(
    val publicKey: ByteArray,
    val attestation: List<ByteArray>,
    val securityLevel: KeySecurityLevel,
    val algorithm: KeyAlgorithm = KeyAlgorithm.ES256,
)

/**
 * Klucz urządzenia do podpisywania żądań (decyzja „Uwierzytelnienie urządzeń”, nieeksportowalny).
 * Podpis: Ed25519 (64 B) albo ECDSA w formacie DER — format do potwierdzenia w kontrakcie.
 */
interface DeviceKeyStore {
    suspend fun hasKey(): Boolean

    /** Tworzy parę kluczy (nadpisuje istniejącą) i zwraca dane do rejestracji. */
    suspend fun createKey(attestationChallenge: ByteArray): DeviceKeyInfo

    suspend fun sign(data: ByteArray): ByteArray

    suspend fun deleteKey()

    /** Informacje o istniejącym kluczu (bez tworzenia), albo null. */
    suspend fun info(): DeviceKeyInfo? = null
}

/** Implementacja w Android Keystore: Ed25519 jeśli obsługiwany (próba z podpisem), inaczej EC P-256; StrongBox → TEE. */
class AndroidDeviceKeyStore(private val alias: String = DEFAULT_ALIAS) : DeviceKeyStore {

    private fun keyStore(): KeyStore = KeyStore.getInstance(PROVIDER).apply { load(null) }

    override suspend fun hasKey(): Boolean = withContext(Dispatchers.IO) { keyStore().containsAlias(alias) }

    override suspend fun createKey(attestationChallenge: ByteArray): DeviceKeyInfo = withContext(Dispatchers.IO) {
        deleteInternal()
        val (pair, algorithm) = generateBest(attestationChallenge)
        val chain = keyStore().getCertificateChain(alias).orEmpty().map { it.encoded }
        DeviceKeyInfo(pair.public.encoded, chain, levelOf(pair.private), algorithm)
    }

    override suspend fun info(): DeviceKeyInfo? = withContext(Dispatchers.IO) {
        val store = keyStore()
        if (!store.containsAlias(alias)) return@withContext null
        val certificate = store.getCertificate(alias) ?: return@withContext null
        val key = store.getKey(alias, null) as? PrivateKey ?: return@withContext null
        val publicKey = certificate.publicKey.encoded
        DeviceKeyInfo(
            publicKey,
            store.getCertificateChain(alias).orEmpty().map { it.encoded },
            levelOf(key),
            if (publicKey.size <= ED25519_SPKI_SIZE) KeyAlgorithm.ED25519 else KeyAlgorithm.ES256,
        )
    }

    override suspend fun sign(data: ByteArray): ByteArray = withContext(Dispatchers.IO) {
        val key = keyStore().getKey(alias, null) as? PrivateKey ?: error("Brak klucza urządzenia")
        val algorithm = info()?.algorithm ?: KeyAlgorithm.ES256
        signWith(algorithm, key, data)
    }

    override suspend fun deleteKey() = withContext(Dispatchers.IO) { deleteInternal() }

    private fun deleteInternal() {
        val store = keyStore()
        if (store.containsAlias(alias)) store.deleteEntry(alias)
    }

    private fun signWith(algorithm: KeyAlgorithm, key: PrivateKey, data: ByteArray): ByteArray =
        Signature.getInstance(algorithm.signatureName).run {
            initSign(key)
            update(data)
            sign()
        }

    /** Próba Ed25519 z podpisem kontrolnym; każda niepowodzenie → ES256 (z StrongBox albo TEE). */
    private fun generateBest(challenge: ByteArray): Pair<KeyPair, KeyAlgorithm> {
        for (strongBox in listOf(true, false)) {
            val ed = runCatching {
                val pair = generate(challenge, strongBox, KeyAlgorithm.ED25519)
                signWith(KeyAlgorithm.ED25519, pair.private, PROBE)
                pair
            }
            if (ed.isSuccess) return ed.getOrThrow() to KeyAlgorithm.ED25519
            runCatching { deleteInternal() }
        }
        val pair = try {
            generate(challenge, strongBox = true, algorithm = KeyAlgorithm.ES256)
        } catch (_: StrongBoxUnavailableException) {
            generate(challenge, strongBox = false, algorithm = KeyAlgorithm.ES256)
        }
        return pair to KeyAlgorithm.ES256
    }

    private fun generate(challenge: ByteArray, strongBox: Boolean, algorithm: KeyAlgorithm): KeyPair {
        val builder = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN)
            .setAttestationChallenge(challenge)
            .setIsStrongBoxBacked(strongBox)
            // Klucz codziennych podpisów nie wymaga biometrii; działania krytyczne używają osobnego klucza (patrz CriticalKey).
            .setUserAuthenticationRequired(false)
        when (algorithm) {
            KeyAlgorithm.ED25519 -> builder.setAlgorithmParameterSpec(ECGenParameterSpec("ed25519")).setDigests(KeyProperties.DIGEST_NONE)
            KeyAlgorithm.ES256 -> builder.setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1")).setDigests(KeyProperties.DIGEST_SHA256)
        }
        return KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, PROVIDER).run {
            initialize(builder.build())
            generateKeyPair()
        }
    }

    private fun levelOf(key: PrivateKey): KeySecurityLevel {
        // Dla Ed25519 nazwa algorytmu klucza ("EdDSA") nie jest znana fabryce Keystore — próbujemy też "EC".
        val info = listOf(key.algorithm, KeyProperties.KEY_ALGORITHM_EC).firstNotNullOfOrNull { name ->
            runCatching { KeyFactory.getInstance(name, PROVIDER).getKeySpec(key, KeyInfo::class.java) }.getOrNull()
        } ?: return KeySecurityLevel.UNKNOWN
        return when (info.securityLevel) {
            KeyProperties.SECURITY_LEVEL_STRONGBOX -> KeySecurityLevel.STRONGBOX
            KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT -> KeySecurityLevel.TEE
            else -> KeySecurityLevel.SOFTWARE
        }
    }

    companion object {
        const val PROVIDER: String = "AndroidKeyStore"
        const val DEFAULT_ALIAS: String = "danaco-too-device-key"

        /** Rozmiar SubjectPublicKeyInfo Ed25519 to 44 B (P-256: 91 B). */
        private const val ED25519_SPKI_SIZE = 64
        private val PROBE = "danaco-too-probe".toByteArray()
    }
}

/** Atrapa w pamięci procesu (JVM) — testy i podglądy; klucz programowy, nie do użytku produkcyjnego. */
class FakeDeviceKeyStore : DeviceKeyStore {
    private var pair: KeyPair? = null

    override suspend fun hasKey(): Boolean = pair != null

    override suspend fun createKey(attestationChallenge: ByteArray): DeviceKeyInfo {
        val generated = KeyPairGenerator.getInstance("EC").run {
            initialize(ECGenParameterSpec("secp256r1"))
            generateKeyPair()
        }
        pair = generated
        return DeviceKeyInfo(generated.public.encoded, emptyList(), KeySecurityLevel.SOFTWARE)
    }

    override suspend fun sign(data: ByteArray): ByteArray {
        val key = pair?.private ?: error("Brak klucza urządzenia")
        return Signature.getInstance("SHA256withECDSA").run {
            initSign(key)
            update(data)
            sign()
        }
    }

    override suspend fun deleteKey() {
        pair = null
    }

    override suspend fun info(): DeviceKeyInfo? =
        pair?.let { DeviceKeyInfo(it.public.encoded, emptyList(), KeySecurityLevel.SOFTWARE) }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
