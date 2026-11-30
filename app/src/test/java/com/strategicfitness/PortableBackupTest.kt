package com.strategicfitness

import java.security.GeneralSecurityException
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Test

class PortableBackupTest {
    private val password = "sample password for testing".toCharArray()
    private val state = """{"version":2,"history":[]}""".toByteArray()

    @Test fun portableAcrossKeysAndNonDeterministic() {
        val first = PortableBackup.encrypt(state, password)
        val second = PortableBackup.encrypt(state, password)
        assertFalse(first.contentEquals(second))
        assertArrayEquals(state, PortableBackup.decrypt(first, password))
        assertArrayEquals(state, PortableBackup.decrypt(second, password))
    }

    @Test fun wrongPasswordAndEditedFilesFailAuthentication() {
        val encrypted = PortableBackup.encrypt(state, password)
        assertThrows(GeneralSecurityException::class.java) {
            PortableBackup.decrypt(encrypted, "different long password".toCharArray())
        }
        encrypted[8] = (encrypted[8].toInt() xor 1).toByte()
        assertThrows(GeneralSecurityException::class.java) { PortableBackup.decrypt(encrypted, password) }
        encrypted[8] = (encrypted[8].toInt() xor 1).toByte()
        encrypted[encrypted.lastIndex] = (encrypted.last().toInt() xor 1).toByte()
        assertThrows(GeneralSecurityException::class.java) { PortableBackup.decrypt(encrypted, password) }
    }

    @Test fun rejectsUnknownFormatsAndWeakOrUnboundedInputs() {
        assertThrows(IllegalArgumentException::class.java) { PortableBackup.decrypt(ByteArray(60), password) }
        assertThrows(IllegalArgumentException::class.java) { PortableBackup.encrypt(state, "short".toCharArray()) }
        assertThrows(IllegalArgumentException::class.java) {
            PortableBackup.encrypt(ByteArray(PortableBackup.MAX_STATE_BYTES + 1), password)
        }
    }
}
