package com.strategicfitness.watch

import android.content.ContextWrapper
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.nio.file.Files

@RunWith(AndroidJUnit4::class)
class WatchVaultTest {
    @Test fun keystorePersistsCiphertextAndRejectsTampering() {
        val base = InstrumentationRegistry.getInstrumentation().targetContext
        val folder = Files.createTempDirectory(base.cacheDir.toPath(), "vault-test").toFile()
        val scoped = object : ContextWrapper(base) {
            override fun getNoBackupFilesDir(): File = folder
        }
        try {
            val vault = WatchStore(scoped)
            val original = vault.load().put("test", "synthetic test record")
            vault.save(original)
            val file = File(folder, "workouts.v1")
            val bytes = file.readBytes()
            assertFalse(String(bytes, Charsets.ISO_8859_1).contains("synthetic test record"))
            assertEquals("synthetic test record", WatchStore(scoped).load().getString("test"))
            bytes[bytes.lastIndex] = (bytes.last().toInt() xor 1).toByte()
            file.writeBytes(bytes)
            var rejected = false
            try { vault.load() } catch (_: Exception) { rejected = true }
            assertTrue(rejected)
            assertArrayEquals(bytes, file.readBytes())
        } finally { folder.deleteRecursively() }
    }
}
