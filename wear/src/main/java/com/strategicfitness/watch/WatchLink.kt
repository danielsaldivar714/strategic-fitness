package com.strategicfitness.watch

import android.app.Activity
import android.net.Uri
import com.google.android.gms.wearable.DataClient
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataItem
import com.google.android.gms.wearable.PutDataRequest
import com.google.android.gms.wearable.Wearable
import com.strategicfitness.link.WearProtocol
import org.json.JSONObject

/** The encrypted outbox is released only when the phone confirms its local database commit. */
internal class WatchLink(
    activity: Activity,
    private val pending: () -> JSONObject,
    private val onPlan: (JSONObject) -> Unit,
    private val onReceipt: (String) -> Unit,
    private val status: (String) -> Unit,
) : DataClient.OnDataChangedListener {
    private val client = Wearable.getDataClient(activity)
    private val nodes = Wearable.getNodeClient(activity)
    private var ownNode: String? = null
    private var active = false
    private val publishing = mutableSetOf<String>()
    private val acknowledging = mutableSetOf<String>()

    fun start() {
        active = true
        client.addListener(this).addOnFailureListener { failed() }
        refresh()
    }

    fun stop() {
        active = false
        client.removeListener(this)
    }

    private fun failed() {
        if (active) status("Pairing unavailable. Your saved workouts remain on the watch.")
    }

    fun refresh() {
        nodes.localNode.addOnSuccessListener { node ->
            if (!active) return@addOnSuccessListener
            ownNode = node.id
            client.dataItems.addOnSuccessListener { items ->
                try {
                    if (active) {
                        for (item in items) receive(item)
                        sendPending()
                    }
                } finally { items.release() }
            }.addOnFailureListener { failed() }
        }.addOnFailureListener { failed() }
    }

    override fun onDataChanged(events: DataEventBuffer) {
        if (active) for (event in events) {
            if (event.type == DataEvent.TYPE_CHANGED) receive(event.dataItem)
        }
    }

    private fun receive(item: DataItem) {
        val path = item.uri.path ?: return
        try {
            when {
                path == WearProtocol.PLAN -> onPlan(WearProtocol.plan(WearProtocol.decode(item.data)))
                path.startsWith(WearProtocol.RECEIPT) -> {
                    val id = WearProtocol.itemId(path, WearProtocol.RECEIPT)
                    if (WearProtocol.decode(item.data).getString("owner") != ownNode || !acknowledging.add(id)) return
                    try {
                        onReceipt(id) // Removing from the encrypted outbox must succeed before deleting receipt.
                        val workoutUri = Uri.Builder().scheme("wear").authority(ownNode).path(WearProtocol.WORKOUT + id).build()
                        val receiptUri = item.uri
                        client.deleteDataItems(workoutUri).onSuccessTask { client.deleteDataItems(receiptUri) }
                            .addOnCompleteListener { acknowledging.remove(id) }
                    } catch (error: Exception) {
                        acknowledging.remove(id)
                        throw error
                    }
                }
            }
        } catch (_: Exception) {
            if (active) status("Watch data could not be read or saved. Retry after unlocking.")
        }
    }

    fun sendPending() {
        val outbox = pending()
        for (id in outbox.keys()) {
            if (!publishing.add(id)) continue
            try {
                val item = WearProtocol.workout(id, outbox.getJSONObject(id))
                val request = PutDataRequest.create(WearProtocol.WORKOUT + id).setData(WearProtocol.encode(item)).setUrgent()
                client.putDataItem(request).addOnFailureListener { failed() }.addOnCompleteListener { publishing.remove(id) }
            } catch (_: Exception) {
                publishing.remove(id)
                if (active) status("Workout remains saved. Transfer could not be prepared.")
            }
        }
    }
}
