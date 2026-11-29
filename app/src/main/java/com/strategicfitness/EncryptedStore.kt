package com.strategicfitness

import android.content.ContentValues
import android.content.Context
import android.database.DatabaseErrorHandler
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteDatabaseCorruptException
import android.database.sqlite.SQLiteOpenHelper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The database holds authenticated ciphertext only. Chunks avoid Android's CursorWindow
 * row limit. A single SQLite transaction commits every chunk and its revision together.
 */
internal class EncryptedStore(context: Context, name: String = "fitness.db", private val alias: String = "strategic-fitness.state.v1") :
    SQLiteOpenHelper(context, name, null, 1, DatabaseErrorHandler {
        throw SQLiteDatabaseCorruptException("Encrypted database requires recovery")
    }) {

    data class Snapshot(val revision: Long, val state: String?)
    class StaleRevision : Exception()

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE meta (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, iv BLOB NOT NULL)")
        db.execSQL("CREATE TABLE chunks (position INTEGER PRIMARY KEY, ciphertext BLOB NOT NULL)")
    }
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        error("Unsupported database version")
    }

    fun load(): Snapshot = transaction { db ->
        db.rawQuery("SELECT revision, iv FROM meta WHERE id=1", null).use { meta ->
            if (!meta.moveToFirst()) {
                check(android.database.DatabaseUtils.queryNumEntries(db, "chunks") == 0L)
                return@transaction Snapshot(0, null)
            }
            val revision = meta.getLong(0)
            val iv = meta.getBlob(1)
            require(revision > 0 && iv.size == 12)
            val bytes = ByteArrayOutputStream()
            db.rawQuery("SELECT ciphertext FROM chunks ORDER BY position", null).use { rows ->
                while (rows.moveToNext()) {
                    val chunk = rows.getBlob(0)
                    require(bytes.size() + chunk.size <= PortableBackup.MAX_STATE_BYTES + 16)
                    bytes.write(chunk)
                }
            }
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, getKey(false), GCMParameterSpec(128, iv))
            cipher.updateAAD(associatedData(revision))
            Snapshot(revision, cipher.doFinal(bytes.toByteArray()).toString(Charsets.UTF_8))
        }
    }

    fun save(state: String, expectedRevision: Long): Long {
        require(state.length in 1..PortableBackup.MAX_STATE_BYTES)
        val bytes = state.toByteArray(Charsets.UTF_8)
        require(bytes.size <= PortableBackup.MAX_STATE_BYTES)
        return transaction { db ->
            val previous = android.database.DatabaseUtils.longForQuery(db, "SELECT COALESCE(MAX(revision),0) FROM meta", null)
            if (expectedRevision != previous) throw StaleRevision()
            val revision = Math.addExact(previous, 1L)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, getKey(previous == 0L))
            cipher.updateAAD(associatedData(revision))
            val encrypted = cipher.doFinal(bytes)
            db.delete("chunks", null, null)
            for (offset in encrypted.indices step CHUNK_SIZE) {
                val values = ContentValues().apply {
                    put("position", offset / CHUNK_SIZE)
                    put("ciphertext", encrypted.copyOfRange(offset, minOf(offset + CHUNK_SIZE, encrypted.size)))
                }
                db.insertOrThrow("chunks", null, values)
            }
            val meta = ContentValues().apply {
                put("id", 1)
                put("revision", revision)
                put("iv", cipher.iv)
            }
            check(db.replaceOrThrow("meta", null, meta) == 1L)
            revision
        }
    }

    private fun getKey(create: Boolean): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        check(create) { "Encryption key unavailable" }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build())
            generateKey()
        }
    }

    private fun associatedData(revision: Long): ByteArray =
        "strategic-fitness/state/v1".toByteArray(Charsets.US_ASCII) + ByteBuffer.allocate(8).putLong(revision).array()

    private fun <T> transaction(block: (SQLiteDatabase) -> T): T {
        val db = writableDatabase
        db.beginTransaction()
        try {
            val result = block(db)
            db.setTransactionSuccessful()
            return result
        } finally {
            db.endTransaction()
        }
    }

    private companion object {
        const val CHUNK_SIZE = 128 * 1024
    }
}
