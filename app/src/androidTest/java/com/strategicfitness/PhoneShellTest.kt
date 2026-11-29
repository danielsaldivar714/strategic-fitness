package com.strategicfitness

import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit

@RunWith(AndroidJUnit4::class)
class PhoneShellTest {
    @Test fun trustedAssetsLoadWithNativeStorageAndBackNavigation() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            val deadline = android.os.SystemClock.elapsedRealtime() + 15_000
            var ready = false
            while (!ready && android.os.SystemClock.elapsedRealtime() < deadline) {
                ready = script(scenario, """
                    document.readyState === 'complete' &&
                    document.querySelector('#train-content button') !== null &&
                    typeof NativeStore.read === 'function' &&
                    typeof NativeWatch === 'object' && typeof NativeHealth.connect === 'function' &&
                    NativeClock.elapsedMs() > 0
                """.trimIndent()) == "true"
                if (!ready) Thread.sleep(100)
            }
            assertTrue("Bundled application did not initialize on Android WebView", ready)
            assertEquals("true", script(scenario, "JSON.parse(NativeStore.read()).ok"))
            assertEquals("true", script(scenario, """
                document.querySelector('[data-page=data]').click();
                !document.getElementById('page-data').hidden
            """.trimIndent()))
            assertEquals("true", script(scenario, "window.handleSystemBack()"))
            assertEquals("true", script(scenario, "!document.getElementById('page-train').hidden"))
        }
    }

    @Suppress("DEPRECATION")
    @Test fun webViewDisablesExternalAccess() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity { activity ->
                val web = checkNotNull(findWeb(activity.window.decorView))
                assertTrue(web.settings.blockNetworkLoads)
                assertFalse(web.settings.allowFileAccess)
                assertFalse(web.settings.allowContentAccess)
                assertFalse(web.settings.allowFileAccessFromFileURLs)
                assertFalse(web.settings.allowUniversalAccessFromFileURLs)
                assertFalse(web.settings.javaScriptCanOpenWindowsAutomatically)
            }
        }
    }

    private fun script(scenario: ActivityScenario<MainActivity>, source: String): String {
        val result = ArrayBlockingQueue<String>(1)
        scenario.onActivity { activity ->
            checkNotNull(findWeb(activity.window.decorView)).evaluateJavascript(source) { result.offer(it) }
        }
        return checkNotNull(result.poll(8, TimeUnit.SECONDS)) { "WebView did not answer" }
    }

    private fun findWeb(view: View): WebView? {
        if (view is WebView) return view
        if (view is ViewGroup) {
            for (index in 0 until view.childCount) findWeb(view.getChildAt(index))?.let { return it }
        }
        return null
    }
}
