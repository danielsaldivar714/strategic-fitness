package com.strategicfitness

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.security.KeyStore
import java.util.UUID
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class EncryptedStoreTest {
    private val context: Context = InstrumentationRegistry.getInstrumentation().targetContext
    private val name = "test-${UUID.randomUUID()}.db"
    private val alias = "test-${UUID.randomUUID()}"
    private lateinit var db: EncryptedStore

    @Before fun open() { db = EncryptedStore(context, name, alias) }
    @After fun cleanUp() {
        db.close()
        context.deleteDatabase(name)
        KeyStore.getInstance("AndroidKeyStore").apply { load(null); deleteEntry(alias) }
    }

    @Test fun commitIsPrivateAtomicAcrossReopenAndRejectsStaleCopies() {
        val marker = "generated-test-payload".repeat(110_000)
        assertNull(db.load().state)
        assertEquals(1L, db.save(marker, 0))
        assertThrows(EncryptedStore.StaleRevision::class.java) { db.save("stale", 0) }
        db.close()
        assertFalse(context.getDatabasePath(name).readBytes().toString(Charsets.ISO_8859_1).contains("generated-test-payload"))
        db = EncryptedStore(context, name, alias)
        assertEquals(marker, db.load().state)
        assertEquals(1L, db.load().revision)
    }

    @Test fun corruptedCiphertextFailsAuthenticationAndIsKept() {
        db.save("synthetic", 0)
        db.close()
        SQLiteDatabase.openDatabase(context.getDatabasePath(name).path, null, SQLiteDatabase.OPEN_READWRITE).use {
            it.execSQL("UPDATE chunks SET ciphertext=zeroblob(32) WHERE position=0")
        }
        db = EncryptedStore(context, name, alias)
        assertThrows(Exception::class.java) { db.load() }
        assertTrue(context.getDatabasePath(name).isFile)
    }

    @Test fun missingKeyNeverReplacesUnreadableData() {
        db.save("synthetic", 0)
        KeyStore.getInstance("AndroidKeyStore").apply { load(null); deleteEntry(alias) }
        assertThrows(IllegalStateException::class.java) { db.load() }
        assertThrows(IllegalStateException::class.java) { db.save("replacement", 1) }
    }
}
