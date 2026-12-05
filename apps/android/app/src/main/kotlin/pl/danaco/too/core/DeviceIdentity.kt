// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
//
// Module:           apps/android/app/src/main/kotlin/pl/danaco/too/core/DeviceIdentity.kt
// Responsibility:   Implements DeviceIdentity.
// Dependencies:     none
// Author:           Danaco Official
// Version:          1.0.0, 2026-12-05
// License:          see the LICENSE file or https://www.danaco-group.pl
package pl.danaco.too.core

import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.bouncycastle.crypto.params.Ed25519PrivateKeyParameters
import org.bouncycastle.crypto.signers.Ed25519Signer

/** Para kluczy Ed25519 urządzenia (rdzeń przyjmuje wyłącznie Ed25519: 32 bajty klucza publicznego w Base64). */
class Ed25519Key(private val seed: ByteArray) {
    init {
        require(seed.size == Ed25519PrivateKeyParameters.KEY_SIZE) { "Ziarno Ed25519 musi mieć 32 bajty" }
    }

    private val privateKey = Ed25519PrivateKeyParameters(seed, 0)

    val publicKeyBase64: String = Base64.getEncoder().encodeToString(privateKey.generatePublicKey().encoded)

    fun sign(data: ByteArray): ByteArray = Ed25519Signer().run {
        init(true, privateKey)
        update(data, 0, data.size)
        generateSignature()
    }

    fun signBase64(text: String): String = Base64.getEncoder().encodeToString(sign(text.toByteArray(Charsets.UTF_8)))

    internal fun seedCopy(): ByteArray = seed.copyOf()

    companion object {
        fun generate(random: SecureRandom = SecureRandom()): Ed25519Key =
            Ed25519Key(ByteArray(Ed25519PrivateKeyParameters.KEY_SIZE).also(random::nextBytes))
    }
}

/** Zarejestrowane urządzenie: identyfikator nadany przez rdzeń, nazwa, poziom (full/browser) i adres rdzenia. */
data class PairedDevice(
    val deviceId: String,
    val name: String,
    val level: String,
    val coreUrl: String,
)

/** Szyfrowanie ziarna klucza urządzenia (AES-GCM w Android Keystore; klucz AES nie opuszcza Keystore). */
interface SeedWrapper {
    fun wrap(seed: ByteArray): String

    fun unwrap(wrapped: String): ByteArray
}

class KeystoreSeedWrapper(private val alias: String = "danaco-too-device-seed") : SeedWrapper {
    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(spec)
            generateKey()
        }
    }

    override fun wrap(seed: ByteArray): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        val encrypted = cipher.doFinal(seed)
        val enc = Base64.getEncoder()
        return enc.encodeToString(cipher.iv) + ":" + enc.encodeToString(encrypted)
    }

    override fun unwrap(wrapped: String): ByteArray {
        val (iv, data) = wrapped.split(":", limit = 2).map { Base64.getDecoder().decode(it) }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv)) }
        return cipher.doFinal(data)
    }
}

/**
 * Trwała tożsamość urządzenia: zaszyfrowane ziarno Ed25519 i dane rejestracji w prywatnych ustawieniach aplikacji
 * (kopia zapasowa wyłączona w manifeście). Klucz powstaje raz i jest używany do kolejnych prób parowania.
 */
class IdentityStore(private val prefs: SharedPreferences, private val wrapper: SeedWrapper) {

    @Volatile
    private var cachedKey: Ed25519Key? = null

    /** Klucz urządzenia; tworzy go przy pierwszym użyciu. */
    @Synchronized
    fun key(): Ed25519Key {
        cachedKey?.let { return it }
        val stored = prefs.getString(KEY_SEED, null)
        val key = if (stored != null) {
            runCatching { Ed25519Key(wrapper.unwrap(stored)) }.getOrNull()
        } else {
            null
        } ?: Ed25519Key.generate().also { prefs.edit().putString(KEY_SEED, wrapper.wrap(it.seedCopy())).apply() }
        cachedKey = key
        return key
    }

    fun device(): PairedDevice? {
        val id = prefs.getString(KEY_DEVICE_ID, null) ?: return null
        return PairedDevice(
            deviceId = id,
            name = prefs.getString(KEY_NAME, null).orEmpty(),
            level = prefs.getString(KEY_LEVEL, null).orEmpty(),
            coreUrl = prefs.getString(KEY_CORE_URL, null) ?: DEFAULT_CORE_URL,
        )
    }

    fun lastCoreUrl(): String = prefs.getString(KEY_CORE_URL, null) ?: DEFAULT_CORE_URL

    fun save(device: PairedDevice) {
        prefs.edit()
            .putString(KEY_DEVICE_ID, device.deviceId)
            .putString(KEY_NAME, device.name)
            .putString(KEY_LEVEL, device.level)
            .putString(KEY_CORE_URL, device.coreUrl)
            .apply()
    }

    /** Zapomina rejestrację i klucz (nowe parowanie utworzy nową parę kluczy). */
    @Synchronized
    fun forget() {
        cachedKey = null
        prefs.edit().remove(KEY_DEVICE_ID).remove(KEY_NAME).remove(KEY_LEVEL).remove(KEY_SEED).apply()
    }

    companion object {
        const val DEFAULT_CORE_URL = "https://too.danaco-group.pl"
        private const val KEY_SEED = "seed"
        private const val KEY_DEVICE_ID = "deviceId"
        private const val KEY_NAME = "name"
        private const val KEY_LEVEL = "level"
        private const val KEY_CORE_URL = "coreAddress"
    }
}

// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// Support: support@danaco-group.pl
