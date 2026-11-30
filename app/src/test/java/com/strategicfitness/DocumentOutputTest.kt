package com.strategicfitness

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class DocumentOutputTest {
    @Test fun compactHistoryHasRoomForFullDatabaseAndPlanTemplate() {
        val bytes = PortableBackup.MAX_STATE_BYTES
        val fullHistoryEnvelope = "x".repeat(bytes * 2 + 2048)
        assertEquals(fullHistoryEnvelope.length, DocumentOutput.encode("history", fullHistoryEnvelope).size)
        assertThrows(IllegalArgumentException::class.java) { DocumentOutput.encode("backup", fullHistoryEnvelope) }
        val oversizedEncodedBytes = "水".repeat(DocumentOutput.byteLimit("history") / 3 + 1)
        assertThrows(IllegalArgumentException::class.java) { DocumentOutput.encode("history", oversizedEncodedBytes) }
    }

    @Test fun recoveryFileMustMatchOriginalLengthAndEveryByte() {
        val source = ByteArray(35_000) { (it % 127).toByte() }
        DocumentOutput.verify(source, source.inputStream())
        assertThrows(IllegalStateException::class.java) { DocumentOutput.verify(source, source.copyOf(34_999).inputStream()) }
        assertThrows(IllegalArgumentException::class.java) { DocumentOutput.verify(source, source.copyOf(35_001).inputStream()) }
        val altered = source.clone().also { it[20_000] = -1 }
        assertThrows(IllegalStateException::class.java) { DocumentOutput.verify(source, altered.inputStream()) }
    }
}
