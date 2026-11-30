package com.strategicfitness

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.webkit.JavascriptInterface
import androidx.activity.ComponentActivity
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.time.Instant

class HealthBridge(private val activity: ComponentActivity, private val report: (String) -> Unit) {
    private val permissionRequest = activity.registerForActivityResult(
        PermissionController.createRequestPermissionResultContract()
    ) { sync() }

    private fun reply(status: String, message: String) {
        report(JSONObject().put("status", status).put("message", message).toString())
    }

    private fun withClient(action: suspend (HealthConnectClient, Set<String>) -> Unit) {
        activity.lifecycleScope.launch {
            try {
                when (HealthConnectClient.getSdkStatus(activity)) {
                    HealthConnectClient.SDK_AVAILABLE -> {
                        val client = HealthConnectClient.getOrCreate(activity)
                        action(client, client.permissionController.getGrantedPermissions())
                    }
                    HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED ->
                        reply("update", "Install or update Health Connect using Manage Health Connect, then try again.")
                    else -> reply("unavailable", "Health Connect is unavailable on this device or profile. You can log wellness manually.")
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: SecurityException) {
                reply("permissions", "Health Connect access changed. Review permissions, then refresh.")
            } catch (e: Exception) {
                reply("error", "Health Connect could not finish this request. Check availability and permissions, then retry.")
            }
        }
    }

    @JavascriptInterface
    fun connect() = withClient { client, granted ->
        val missing = HealthRecords.requested - granted
        if (missing.isEmpty()) readLatest(client, granted) else permissionRequest.launch(missing)
    }

    @JavascriptInterface
    fun sync() = withClient(::readLatest)

    private suspend fun readLatest(client: HealthConnectClient, granted: Set<String>) {
        report(HealthRecords.snapshot(client, granted, Instant.now()).toString())
    }

    @JavascriptInterface
    fun writeSession(start: Long, end: Long) = withClient { client, granted ->
        if (HealthRecords.writePermission !in granted) {
            reply("permissions", "Allow exercise write access in Health Connect to share this session.")
        } else if (!HealthSession.isValid(start, end, System.currentTimeMillis())) {
            reply("invalid", "Choose a finished workout lasting up to 60 minutes.")
        } else {
            client.insertRecords(listOf(HealthRecords.exercise(start, end)))
            reply("exported", "Workout shared with Health Connect.")
        }
    }

    @JavascriptInterface
    fun manage() {
        activity.runOnUiThread {
            try {
                val intent = when (HealthConnectClient.getSdkStatus(activity)) {
                    HealthConnectClient.SDK_AVAILABLE -> Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS)
                    HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> {
                        if (Build.VERSION.SDK_INT >= 34) Intent(android.provider.Settings.ACTION_SETTINGS)
                        else Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.apps.healthdata"))
                            .setPackage("com.android.vending")
                    }
                    else -> {
                        reply("unavailable", "Health Connect is unavailable on this device or profile.")
                        return@runOnUiThread
                    }
                }
                activity.startActivity(intent)
            } catch (e: ActivityNotFoundException) {
                reply("unavailable", "Open Health Connect from system settings or update it through Google Play.")
            } catch (e: SecurityException) {
                reply("unavailable", "Open Health Connect from system settings.")
            }
        }
    }
}
