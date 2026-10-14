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
enum class KeySecurityLevel { STRONGBOX, TEE, SOFTWARE }

/** Klucz publiczny (X.509 DER) i łańcuch atestacji (certyfikaty DER) do rejestracji urządzenia (ADR-12). */
class DeviceKeyInfo(
    val publicKey: ByteArray,
    val attestation: List<ByteArray>,
    val securityLevel: KeySecurityLevel,
)

/**
 * Klucz urządzenia do podpisywania żądań (ADR-12: ES256, nieeksportowalny).
 * Podpis w formacie DER (ECDSA); format oczekiwany przez rdzeń do potwierdzenia w kontrakcie.
 */
interface DeviceKeyStore {
    suspend fun hasKey(): Boolean

    /** Tworzy parę kluczy (nadpisuje istniejącą) i zwraca dane do rejestracji. */
    suspend fun createKey(attestationChallenge: ByteArray): DeviceKeyInfo

    suspend fun sign(data: ByteArray): ByteArray

    suspend fun deleteKey()
}

/** Implementacja w Android Keystore: EC P-256 (ES256), StrongBox jeśli dostępny, inaczej TEE. */
class AndroidDeviceKeyStore(private val alias: String = DEFAULT_ALIAS) : DeviceKeyStore {

    private fun keyStore(): KeyStore = KeyStore.getInstance(PROVIDER).apply { load(null) }

    override suspend fun hasKey(): Boolean = withContext(Dispatchers.IO) { keyStore().containsAlias(alias) }

    override suspend fun createKey(attestationChallenge: ByteArray): DeviceKeyInfo = withContext(Dispatchers.IO) {
        val pair = try {
            generate(attestationChallenge, strongBox = true)
        } catch (_: StrongBoxUnavailableException) {
            generate(attestationChallenge, strongBox = false)
        }
        val chain = keyStore().getCertificateChain(alias).orEmpty().map { it.encoded }
        DeviceKeyInfo(pair.public.encoded, chain, levelOf(pair.private))
    }

    override suspend fun sign(data: ByteArray): ByteArray = withContext(Dispatchers.IO) {
        val key = keyStore().getKey(alias, null) as? PrivateKey ?: error("Brak klucza urządzenia")
        Signature.getInstance("SHA256withECDSA").run {
            initSign(key)
            update(data)
            sign()
        }
    }

    override suspend fun deleteKey() = withContext(Dispatchers.IO) {
        val store = keyStore()
        if (store.containsAlias(alias)) store.deleteEntry(alias)
    }

    private fun generate(challenge: ByteArray, strongBox: Boolean): KeyPair {
        val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN)
            .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
            .setDigests(KeyProperties.DIGEST_SHA256)
            .setAttestationChallenge(challenge)
            .setIsStrongBoxBacked(strongBox)
            // Biometria dla działań krytycznych dojdzie w C2 ciąg dalszy (BiometricPrompt + CryptoObject).
            .setUserAuthenticationRequired(false)
            .build()
        return KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, PROVIDER).run {
            initialize(spec)
            generateKeyPair()
        }
    }

    private fun levelOf(key: PrivateKey): KeySecurityLevel {
        val info = KeyFactory.getInstance(key.algorithm, PROVIDER).getKeySpec(key, KeyInfo::class.java)
        return when (info.securityLevel) {
            KeyProperties.SECURITY_LEVEL_STRONGBOX -> KeySecurityLevel.STRONGBOX
            KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT -> KeySecurityLevel.TEE
            else -> KeySecurityLevel.SOFTWARE
        }
    }

    companion object {
        const val PROVIDER: String = "AndroidKeyStore"
        const val DEFAULT_ALIAS: String = "danaco-too-device-key"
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
}
