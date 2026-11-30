package com.strategicfitness

import android.net.Uri
import android.webkit.JavascriptInterface
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.lifecycleScope
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** Bound only to the packaged, navigation-isolated WebView. File transfers require a system picker. */
class StorageBridge(private val activity: ComponentActivity, private val evaluate: (String) -> Unit) {
    private val database = EncryptedStore(activity.applicationContext)
    private data class Request(val id: Int, val op: String, val payload: String, val password: CharArray)
    private var pending: Request? = null
    private var resultId = -1
    private var result: String? = null
    private var closed = false
    private val open = activity.registerForActivityResult(ActivityResultContracts.OpenDocument(), ::selected)
    private val createBackup = activity.registerForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream"), ::selected)
    private val createHistory = activity.registerForActivityResult(ActivityResultContracts.CreateDocument("application/json"), ::selected)

    @JavascriptInterface
    @Synchronized
    fun read(): String = try {
        check(!closed)
        val data = database.load()
        JSONObject().put("ok", true).put("revision", data.revision)
            .put("state", data.state ?: JSONObject.NULL).toString()
    } catch (_: Exception) {
        failure("Encrypted data could not be opened. Keep this installation and its data intact.")
    }

    @JavascriptInterface
    @Synchronized
    fun save(json: String, expectedRevision: Long): String = try {
        check(!closed)
        val revision = database.save(json, expectedRevision)
        JSONObject().put("ok", true).put("revision", revision).toString()
    } catch (_: EncryptedStore.StaleRevision) {
        failure("Data changed in another window. Reopen the app before editing.")
    } catch (_: Exception) {
        failure("Changes could not be saved. Check available device storage and try again.")
    }

    @JavascriptInterface
    @Synchronized
    fun pick(op: String, payload: String, passphrase: String, requestId: Int): String {
        if (closed || pending != null || result != null) return failure("Finish the current file selection first.")
        if (op !in setOf("backup", "restore", "history", "plan", "legacy", "recovery") || requestId < 1 ||
            payload.length > DocumentOutput.byteLimit(op) || passphrase.length > 256) return failure("Invalid file request.")
        if (op in setOf("backup", "restore") && passphrase.length < 12) return failure("Use at least 12 characters for the backup passphrase.")
        val request = Request(requestId, op, payload, passphrase.toCharArray())
        pending = request
        activity.runOnUiThread {
            if (!isPending(request)) return@runOnUiThread
            try {
                when (op) {
                    "backup" -> createBackup.launch("strategic-fitness-backup-${System.currentTimeMillis()}.sfb")
                    "history" -> createHistory.launch("strategic-fitness-history.json")
                    "recovery" -> createHistory.launch("strategic-fitness-prototype-recovery.json")
                    else -> open.launch(arrayOf("*/*"))
                }
            } catch (_: Exception) {
                complete(request, failure("The system file picker is unavailable."))
            }
        }
        return JSONObject().put("ok", true).toString()
    }

    @Synchronized private fun isPending(request: Request) = !closed && pending === request

    @JavascriptInterface
    @Synchronized
    fun takeResult(requestId: Int): String {
        if (requestId != resultId) return failure("File result expired. Select the file again.")
        val response = result ?: return failure("File result expired. Select the file again.")
        result = null
        resultId = -1
        return response
    }

    private fun selected(uri: Uri?) {
        val request = synchronized(this) { pending } ?: return
        if (uri == null || uri.scheme != "content") {
            complete(request, failure("File selection cancelled."))
            return
        }
        activity.lifecycleScope.launch {
            val outcome = try {
                val value = withContext(Dispatchers.IO) {
                    // onDestroy may clear the pending picker request concurrently with the worker.
                    val password = synchronized(this@StorageBridge) {
                        if (!isPending(request)) throw CancellationException()
                        request.password.copyOf().also { request.password.fill('\u0000') }
                    }
                    try {
                        transfer(request, uri, password)
                    } finally {
                        password.fill('\u0000')
                    }
                }
                JSONObject().put("ok", true).put("value", value).toString()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                failure(if (request.op == "restore") "Could not open encrypted backup. Check the passphrase and file."
                    else "Could not transfer the file. Check the file, its size and available space.")
            }
            complete(request, outcome)
        }
    }

    private fun transfer(request: Request, uri: Uri, password: CharArray): String {
        val resolver = activity.contentResolver
        if (request.op in setOf("backup", "history", "recovery")) {
            val bytes = DocumentOutput.encode(request.op, request.payload)
            val output = if (request.op == "backup") PortableBackup.encrypt(bytes, password) else bytes
            checkNotNull(resolver.openOutputStream(uri, "wt")).use { it.write(output) }
            if (request.op == "recovery") {
                // A successful return allows the user to retire the original plaintext keys.
                // Verify the exact file bytes through the provider before enabling that action.
                checkNotNull(resolver.openInputStream(uri)).use { DocumentOutput.verify(output, it) }
            }
            return ""
        }
        val limit = when (request.op) {
            "restore" -> PortableBackup.maxFileBytes
            "legacy" -> DocumentOutput.byteLimit("recovery")
            else -> PortableBackup.MAX_STATE_BYTES
        }
        val bytes = checkNotNull(resolver.openInputStream(uri)).use { input ->
            val out = ByteArrayOutputStream()
            val buffer = ByteArray(16_384)
            while (true) {
                val n = input.read(buffer)
                if (n < 0) break
                require(n > 0 && out.size() + n <= limit)
                out.write(buffer, 0, n)
            }
            out.toByteArray()
        }
        val text = if (request.op == "restore") PortableBackup.decrypt(bytes, password) else bytes
        return Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(text)).toString()
    }

    private fun complete(request: Request, response: String) {
        synchronized(this) {
            request.password.fill('\u0000')
            if (!isPending(request)) return
            pending = null
            resultId = request.id
            result = response
        }
        // Only a generated integer ever crosses into executable JavaScript.
        evaluate("window.FitnessStore.documentResult(${request.id})")
    }

    @Synchronized
    fun close() {
        closed = true
        pending?.password?.fill('\u0000')
        pending = null
        result = null
        database.close()
    }

    private fun failure(message: String): String = JSONObject().put("ok", false).put("error", message).toString()
}
