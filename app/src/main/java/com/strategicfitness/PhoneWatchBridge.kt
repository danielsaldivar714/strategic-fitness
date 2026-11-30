package com.strategicfitness

import android.app.Activity
import android.net.Uri
import android.webkit.JavascriptInterface
import android.webkit.WebView
import com.google.android.gms.wearable.DataClient
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataItem
import com.google.android.gms.wearable.PutDataRequest
import com.google.android.gms.wearable.Wearable
import com.strategicfitness.link.WearProtocol
import org.json.JSONObject

/** Only the phone UI commits to the phone database. It sends an ack after durable commit. */
class PhoneWatchBridge(private val activity: Activity, private val web: WebView) : DataClient.OnDataChangedListener {
    private val client by lazy { Wearable.getDataClient(activity) }
    private val origins = mutableMapOf<String, String>()
    private var active = false
    private var ready = false

    fun start() {
        active = true
        client.addListener(this).addOnFailureListener { status("Watch connection unavailable.") }
        if (ready) scan()
    }

    fun stop() {
        active = false
        client.removeListener(this)
    }

    @JavascriptInterface
    fun refresh() = activity.runOnUiThread {
        ready = true
        if (active) scan()
    }

    private fun status(message: String) {
        if (active && ready) web.evaluateJavascript("window.watchResult && window.watchResult(" + JSONObject.quote(message) + ")", null)
    }

    private fun scan() {
        val allWorkouts = Uri.parse("wear://*" + WearProtocol.WORKOUT)
        client.getDataItems(allWorkouts, DataClient.FILTER_PREFIX).addOnSuccessListener { items ->
            try {
                if (active) {
                    if (items.count == 0) status("No watch workouts waiting.")
                    for (item in items) receive(item)
                }
            } finally { items.release() }
        }.addOnFailureListener { status("Watch unavailable. Workouts stay queued until the devices reconnect.") }
    }

    override fun onDataChanged(events: DataEventBuffer) {
        if (ready && active) for (event in events) {
            if (event.type == DataEvent.TYPE_CHANGED) receive(event.dataItem)
        }
    }

    private fun receive(item: DataItem) {
        val path = item.uri.path ?: return
        if (!path.startsWith(WearProtocol.WORKOUT)) return
        try {
            val id = WearProtocol.itemId(path, WearProtocol.WORKOUT)
            val record = WearProtocol.workout(id, WearProtocol.decode(item.data))
            origins[id] = requireNotNull(item.uri.host)
            val script = "window.watchWorkout && window.watchWorkout(" + JSONObject.quote(id) +
                ", JSON.parse(" + JSONObject.quote(record.toString()) + "))"
            web.evaluateJavascript(script, null)
        } catch (_: Exception) { status("A watch workout could not be read.") }
    }

    @JavascriptInterface
    fun ack(id: String) = activity.runOnUiThread {
        val owner = origins[id] ?: return@runOnUiThread
        val receipt = JSONObject().put("owner", owner)
        val request = PutDataRequest.create(WearProtocol.RECEIPT + id).setData(WearProtocol.encode(receipt)).setUrgent()
        client.putDataItem(request).addOnSuccessListener { origins.remove(id) }
            .addOnFailureListener { status("Workout saved. Receipt will be retried on the next refresh.") }
    }

    @JavascriptInterface
    fun sendPlan(raw: String) = activity.runOnUiThread {
        try {
            require(raw.length <= WearProtocol.LIMIT)
            val plan = WearProtocol.plan(JSONObject(raw)).put("revision", java.util.UUID.randomUUID().toString())
            val payload = WearProtocol.encode(plan)
            val request = PutDataRequest.create(WearProtocol.PLAN).setData(payload).setUrgent()
            client.putDataItem(request).addOnSuccessListener { status("Plan queued for your paired watch.") }
                .addOnFailureListener { status("Unable to send the plan. Check your paired watch connection.") }
        } catch (_: Exception) { status("This plan exceeds the watch format or transfer limit.") }
    }
}
