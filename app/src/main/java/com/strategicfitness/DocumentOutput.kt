package com.strategicfitness

import java.io.InputStream
import java.security.MessageDigest

internal object DocumentOutput {
    fun byteLimit(operation: String): Int = when (operation) {
        // Compact history JSON repeats the plans in its import template and includes a short prompt.
        "history" -> 2 * PortableBackup.MAX_STATE_BYTES + 8192
        "recovery" -> 32 * 1024 * 1024 // Lossless JSON escaping of prototype DOM storage.
        else -> PortableBackup.MAX_STATE_BYTES
    }

    fun encode(operation: String, text: String): ByteArray {
        val limit = byteLimit(operation)
        require(text.length in 1..limit)
        return text.toByteArray(Charsets.UTF_8).also { require(it.size <= limit) }
    }

    fun verify(output: ByteArray, input: InputStream) {
        val digest = MessageDigest.getInstance("SHA-256")
        val expected = digest.digest(output)
        val chunk = ByteArray(16_384)
        var total = 0
        while (true) {
            val count = input.read(chunk)
            if (count < 0) break
            require(count > 0 && total + count <= output.size)
            digest.update(chunk, 0, count)
            total += count
        }
        check(total == output.size && MessageDigest.isEqual(expected, digest.digest()))
    }
}
