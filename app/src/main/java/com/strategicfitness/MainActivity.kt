package com.strategicfitness

import android.annotation.SuppressLint
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.TextView
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import java.io.ByteArrayInputStream

class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    private lateinit var storage: StorageBridge
    private lateinit var watch: PhoneWatchBridge

    @SuppressLint("SetJavaScriptEnabled")
    @Suppress("DEPRECATION")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val provider = WebView.getCurrentWebViewPackage()
        val engineVersion = provider?.versionName?.substringBefore('.')?.toIntOrNull()
        if (engineVersion == null || engineVersion < 86) {
            setContentView(TextView(this).apply {
                val inset = (24 * resources.displayMetrics.density).toInt()
                setPadding(inset, inset, inset, inset)
                textSize = 20f
                text = "Strategic Fitness needs an updated Android System WebView. " +
                    "Update Android System WebView and Chrome in Google Play, then reopen the app. " +
                    "Keep this installation to preserve your training records."
            })
            return
        }
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WebView.setWebContentsDebuggingEnabled(false)
        val frame = FrameLayout(this)
        web = WebView(this)
        frame.addView(web, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        ViewCompat.setOnApplyWindowInsetsListener(frame) { view, insets ->
            val edges = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
            view.setPadding(edges.left, edges.top, edges.right, edges.bottom)
            WindowInsetsCompat.CONSUMED
        }
        setContentView(frame)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true // Read the previous version's storage on the original asset origin.
            allowFileAccess = false
            allowContentAccess = false
            allowFileAccessFromFileURLs = false
            allowUniversalAccessFromFileURLs = false
            blockNetworkLoads = true
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
        }
        web.webViewClient = BundledAssetsClient()
        web.webChromeClient = WebChromeClient()
        storage = StorageBridge(this) { script -> web.evaluateJavascript(script, null) }
        watch = PhoneWatchBridge(this, web)
        val health = HealthBridge(this) { result ->
            web.evaluateJavascript("window.healthResult?.(" + JSONObject.quote(result) + ")", null)
        }
        web.addJavascriptInterface(storage, "NativeStore")
        web.addJavascriptInterface(watch, "NativeWatch")
        web.addJavascriptInterface(health, "NativeHealth")
        web.addJavascriptInterface(SessionClock(), "NativeClock")
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                web.evaluateJavascript("window.handleSystemBack?.() === true") { handled ->
                    if (handled != "true" && !isFinishing) finish()
                }
            }
        })
        web.loadUrl(BundledAssetsClient.INDEX)
    }

    override fun onStart() {
        super.onStart()
        if (::watch.isInitialized) watch.start()
    }

    override fun onStop() {
        if (::watch.isInitialized) watch.stop()
        super.onStop()
    }

    override fun onDestroy() {
        if (!::web.isInitialized) {
            super.onDestroy()
            return
        }
        storage.close()
        for (bridge in listOf("NativeStore", "NativeWatch", "NativeHealth", "NativeClock")) {
            web.removeJavascriptInterface(bridge)
        }
        (web.parent as? ViewGroup)?.removeView(web)
        web.destroy()
        super.onDestroy()
    }

    inner class SessionClock {
        @JavascriptInterface fun elapsedMs(): Long = SystemClock.elapsedRealtime()
        @JavascriptInterface fun bootId(): Int =
            Settings.Global.getInt(contentResolver, Settings.Global.BOOT_COUNT, -1)
    }
}

internal class BundledAssetsClient : WebViewClient() {
    companion object {
        private const val ROOT = "file:///android_asset/"
        const val INDEX = ROOT + "index.html"
        private val files = setOf("index.html", "training.js", "storage.js", "app.js", "app.css")
            .map { ROOT + it }.toSet()
    }

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true

    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        if (request.method == "GET" && request.url.toString() in files) return null
        return WebResourceResponse(
            "text/plain", "UTF-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(byteArrayOf())
        )
    }
}
