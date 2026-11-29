package com.strategicfitness

import java.nio.ByteBuffer
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/** Binary envelope v1: magic/version, 16-byte salt, 12-byte nonce, ciphertext and 16-byte tag. */
internal object PortableBackup {
    const val MAX_STATE_BYTES = 8 * 1024 * 1024
    private val magic = byteArrayOf(0x53, 0x46, 0x42, 0x4b, 1)
    private const val saltSize = 16
    private const val ivSize = 12
    private val headerSize = magic.size + saltSize + ivSize
    val maxFileBytes = MAX_STATE_BYTES + headerSize + 16
    private val random = SecureRandom()

    fun encrypt(data: ByteArray, password: CharArray): ByteArray {
        require(data.size in 1..MAX_STATE_BYTES)
        val salt = ByteArray(saltSize).also(random::nextBytes)
        val nonce = ByteArray(ivSize).also(random::nextBytes)
        val header = magic + salt + nonce
        val cipher = cipher(Cipher.ENCRYPT_MODE, password, salt, nonce)
        cipher.updateAAD(header)
        return header + cipher.doFinal(data)
    }

    fun decrypt(file: ByteArray, password: CharArray): ByteArray {
        require(file.size in (headerSize + 17)..maxFileBytes)
        val input = ByteBuffer.wrap(file)
        require(ByteArray(magic.size).also { input.get(it) }.contentEquals(magic))
        val salt = ByteArray(saltSize).also { input.get(it) }
        val nonce = ByteArray(ivSize).also { input.get(it) }
        val cipher = cipher(Cipher.DECRYPT_MODE, password, salt, nonce)
        cipher.updateAAD(file, 0, headerSize)
        return cipher.doFinal(file, headerSize, file.size - headerSize)
    }

    private fun cipher(mode: Int, password: CharArray, salt: ByteArray, nonce: ByteArray): Cipher {
        require(password.size in 12..256)
        val spec = PBEKeySpec(password, salt, 600_000, 256)
        val keyBytes = try {
            SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
        } finally {
            spec.clearPassword()
        }
        return try {
            Cipher.getInstance("AES/GCM/NoPadding").apply {
                init(mode, SecretKeySpec(keyBytes, "AES"), GCMParameterSpec(128, nonce))
            }
        } finally {
            keyBytes.fill(0)
        }
    }
}
