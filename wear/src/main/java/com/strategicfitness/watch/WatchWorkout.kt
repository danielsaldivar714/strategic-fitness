package com.strategicfitness.watch

import com.strategicfitness.link.WearProtocol
import org.json.JSONObject
import java.util.UUID

internal data class WatchTime(val wall: Long, val elapsed: Long, val boot: Int)

/** Wall time labels the workout. Monotonic time governs all logging and rest deadlines. */
internal object WatchWorkout {
    fun start(plan: JSONObject, now: WatchTime): JSONObject =
        JSONObject(WearProtocol.plan(plan).toString()).put("id", UUID.randomUUID().toString())
            .put("start", now.wall).put("boot", now.boot).put("origin", now.elapsed)
            .put("sets", JSONObject()).put("restUntil", 0L).put("lastConfirmed", 0L)

    fun elapsed(active: JSONObject, now: WatchTime): Long {
        val sinceStart = now.elapsed - active.getLong("origin")
        if (now.boot != active.getInt("boot") || sinceStart < 0) return WearProtocol.HOUR
        return sinceStart.coerceAtMost(WearProtocol.HOUR)
    }

    fun remaining(active: JSONObject, now: WatchTime): Long = WearProtocol.HOUR - elapsed(active, now)

    fun rest(active: JSONObject, now: WatchTime) {
        val left = remaining(active, now)
        require(left > 0)
        active.put("restUntil", now.elapsed + minOf(left, 90_000L)).put("lastConfirmed", elapsed(active, now))
    }

    fun saveSet(active: JSONObject, index: Int, set: Int, weight: Double, reps: Int, now: WatchTime, variant: String? = null) {
        check(remaining(active, now) > 0)
        require(weight in 0.0..5000.0 && reps in 1..200)
        val exercise = active.getJSONArray("exercises").getJSONObject(index)
        require(set in 0 until exercise.getInt("sets"))
        val equipment = variant ?: exercise.getString("name")
        val alternatives = exercise.getJSONArray("alternatives")
        require(equipment == exercise.getString("name") || (0 until alternatives.length()).any { alternatives.getString(it) == equipment })
        val log = JSONObject().put("exercise", equipment).put("group", exercise.getString("group"))
            .put("w", weight).put("r", reps)
        active.getJSONObject("sets").put("$index-$set", log)
        active.put("lastConfirmed", elapsed(active, now))
    }

    fun finish(active: JSONObject, now: WatchTime): JSONObject {
        val result = JSONObject(active.toString())
        val duration = if (now.boot == active.getInt("boot") && now.elapsed >= active.getLong("origin")) {
            elapsed(active, now)
        } else {
            active.optLong("lastConfirmed").coerceIn(0L, WearProtocol.HOUR)
        }
        result.put("end", active.getLong("start") + duration)
        listOf("boot", "origin", "restUntil", "lastConfirmed").forEach { result.remove(it) }
        return WearProtocol.workout(result.getString("id"), result)
    }
}
