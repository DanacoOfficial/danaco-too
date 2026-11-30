// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
package pl.danaco.too.device

import java.security.KeyFactory
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.test.runTest

class DeviceInterfacesTest {

    @Test
    fun atrapaKluczaPodpisujeIPodpisDaSieZweryfikowacKluczemPublicznym() = runTest {
        val store: DeviceKeyStore = FakeDeviceKeyStore()
        assertFalse(store.hasKey())
        val info = store.createKey("wyzwanie".toByteArray())
        assertTrue(store.hasKey())
        assertEquals(KeySecurityLevel.SOFTWARE, info.securityLevel)

        val data = "GET /v1/ws 1760000000 nonce".toByteArray()
        val signature = store.sign(data)
        val publicKey = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(info.publicKey))
        val verified = Signature.getInstance("SHA256withECDSA").run {
            initVerify(publicKey)
            update(data)
            verify(signature)
        }
        assertTrue(verified)

        val other = Signature.getInstance("SHA256withECDSA").run {
            initVerify(publicKey)
            update("inne dane".toByteArray())
            verify(signature)
        }
        assertFalse(other)

        store.deleteKey()
        assertFalse(store.hasKey())
    }

    @Test
    fun podpisBezKluczaToBlad() = runTest {
        val result = runCatching { FakeDeviceKeyStore().sign(byteArrayOf(1)) }
        assertTrue(result.isFailure)
    }

    @Test
    fun glosIDomyslnieNiedostepnyAtrapyDzialaja() = runTest {
        assertFalse(UnavailableVoiceInput.isAvailable)
        assertEquals(VoiceResult.Unavailable, UnavailableVoiceInput.listenOnce())
        assertEquals("tekst", assertIs<VoiceResult.Transcript>(FakeVoiceInput("tekst").listenOnce()).text)

        assertFalse(UnavailableSmsGateway.canSend)
        assertEquals(SmsSendResult.Unavailable, UnavailableSmsGateway.send("+48500100200", "x"))
        assertTrue(UnavailableSmsGateway.incoming.toList().isEmpty())
        val fake = FakeSmsGateway()
        assertEquals(SmsSendResult.Sent, fake.send("+48500100200", "Potwierdzam"))
        assertEquals(listOf("+48500100200" to "Potwierdzam"), fake.sent)
    }
}
