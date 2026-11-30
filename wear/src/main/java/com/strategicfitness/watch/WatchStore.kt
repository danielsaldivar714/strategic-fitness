package com.strategicfitness.watch

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import org.json.JSONObject
import java.io.File
import java.io.FileNotFoundException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** A single process owns this vault. A workout moves from draft to outbox in one atomic write. */
internal class WatchStore(context: Context) {
    private val file = AtomicFile(File(context.noBackupFilesDir, "workouts.v1"))
    private val alias = "strategic_fitness_watch_v1"
    private val maxBytes = 8 * 1024 * 1024
    private val magic = byteArrayOf(0x53, 0x46, 0x57, 1)

    private fun key(create: Boolean): SecretKey {
        val keys = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = keys.getKey(alias, null)
        if (existing != null) return existing as SecretKey
        check(create) { "Watch key unavailable" }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
        return generator.generateKey()
    }

    fun load(): JSONObject {
        val bytes = try {
            file.openRead().use { input ->
                check(input.channel.size() in 32L..(maxBytes + 32L))
                input.readBytes()
            }
        } catch (_: FileNotFoundException) {
            check(!file.baseFile.exists())
            return JSONObject().put("version", 1).put("pending", JSONObject()).put("selected", "A")
        }
        require(bytes.copyOfRange(0, 4).contentEquals(magic))
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, bytes, 4, 12))
        cipher.updateAAD(magic)
        val raw = cipher.doFinal(bytes, 16, bytes.size - 16)
        return JSONObject(String(raw, Charsets.UTF_8)).also { require(it.getInt("version") == 1) }
    }

    fun save(state: JSONObject) {
        val bytes = state.toString().toByteArray(Charsets.UTF_8)
        require(bytes.size <= maxBytes)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key(!file.baseFile.exists()))
        cipher.updateAAD(magic)
        val iv = cipher.iv
        check(iv.size == 12)
        val encrypted = cipher.doFinal(bytes)
        val out = file.startWrite()
        try {
            out.write(magic)
            out.write(iv)
            out.write(encrypted)
            file.finishWrite(out)
        } catch (error: Exception) {
            file.failWrite(out)
            throw error
        }
    }
}
