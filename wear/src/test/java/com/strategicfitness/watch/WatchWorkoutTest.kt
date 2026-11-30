package com.strategicfitness.watch

import com.strategicfitness.link.WearProtocol
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class WatchWorkoutTest {
    private val now = WatchTime(2_000_000L, 100_000L, 1)

    private fun plan(): JSONObject {
        val row = JSONObject().put("name", "Test press").put("sets", 3)
            .put("minReps", 5).put("maxReps", 8).put("group", "Quadriceps")
            .put("instructions", "Practice movement.").put("alternatives", JSONArray().put("Test sled"))
        return JSONObject().put("plan", "A").put("exercises", JSONArray().put(row))
    }

    @Test fun elapsedClockEnforcesLimitDuringWallTimeChanges() {
        val active = WatchWorkout.start(plan(), now)
        val finalSecond = now.copy(wall = 1000L, elapsed = now.elapsed + WearProtocol.HOUR - 1000)
        WatchWorkout.rest(active, finalSecond)
        assertEquals(finalSecond.elapsed + 1000, active.getLong("restUntil"))
        WatchWorkout.saveSet(active, 0, 0, 5000.0, 200, finalSecond, "Test sled")
        val limit = finalSecond.copy(elapsed = finalSecond.elapsed + 1000)
        assertThrows(IllegalStateException::class.java) { WatchWorkout.saveSet(active, 0, 1, 1.0, 1, limit) }
        val record = WatchWorkout.finish(active, limit)
        assertEquals(now.wall + WearProtocol.HOUR, record.getLong("end"))
        assertEquals("Test sled", record.getJSONObject("sets").getJSONObject("0-0").getString("exercise"))
        assertFalse(record.has("origin"))
    }

    @Test fun rebootAndClockResetCloseDraft() {
        val active = WatchWorkout.start(plan(), now)
        assertEquals(0L, WatchWorkout.remaining(active, now.copy(boot = 2)))
        assertEquals(0L, WatchWorkout.remaining(active, now.copy(elapsed = 1)))
        WatchWorkout.saveSet(active, 0, 0, 40.0, 6, now.copy(elapsed = now.elapsed + 300_000))
        val ended = WatchWorkout.finish(active, now.copy(boot = 2, elapsed = 500))
        assertEquals(now.wall + 300_000, ended.getLong("end"))
        assertEquals(1, ended.getJSONObject("sets").length())
    }

    @Test fun persistedDraftAndRetryKeepSameIdentity() {
        val active = WatchWorkout.start(plan(), now)
        WatchWorkout.saveSet(active, 0, 0, 30.0, 7, now)
        val restored = JSONObject(active.toString())
        WatchWorkout.saveSet(restored, 0, 0, 32.5, 8, now)
        val record = WatchWorkout.finish(restored, now.copy(elapsed = now.elapsed + 5_000))
        val id = record.getString("id")
        val retry = WearProtocol.decode(WearProtocol.encode(record))
        assertEquals(id, WearProtocol.workout(WearProtocol.itemId(WearProtocol.WORKOUT + id, WearProtocol.WORKOUT), retry).getString("id"))
        assertEquals(1, retry.getJSONObject("sets").length())
        assertEquals(32.5, retry.getJSONObject("sets").getJSONObject("0-0").getDouble("w"), 0.0)
    }

    @Test fun rejectMalformedPathsSetsAndDurations() {
        val active = WatchWorkout.start(plan(), now)
        assertThrows(IllegalArgumentException::class.java) { WearProtocol.itemId(WearProtocol.WORKOUT + "bad", WearProtocol.WORKOUT) }
        assertThrows(IllegalArgumentException::class.java) { WatchWorkout.saveSet(active, 0, 3, 2.0, 8, now) }
        assertThrows(IllegalArgumentException::class.java) { WatchWorkout.saveSet(active, 0, 0, Double.NaN, 8, now) }
        assertThrows(IllegalArgumentException::class.java) { WatchWorkout.saveSet(active, 0, 0, 2.0, 8, now, "unknown") }
        WatchWorkout.saveSet(active, 0, 0, 2.0, 8, now)
        val record = WatchWorkout.finish(active, now)
        record.put("end", now.wall + WearProtocol.HOUR + 1)
        assertThrows(IllegalArgumentException::class.java) { WearProtocol.workout(record.getString("id"), record) }
        assertThrows(IllegalArgumentException::class.java) { WearProtocol.decode(ByteArray(WearProtocol.LIMIT + 1)) }
    }

    @Test fun rejectImpossiblePlanBudgetAndOversizedDecodedInput() {
        val plan = plan()
        val rows = plan.getJSONArray("exercises")
        rows.getJSONObject(0).put("sets", 12)
        rows.put(JSONObject(rows.getJSONObject(0).toString()).put("name", "Second press"))
        assertThrows(IllegalArgumentException::class.java) { WearProtocol.plan(plan) }
        assertThrows(IllegalArgumentException::class.java) { WearProtocol.encode(JSONObject().put("large", "x".repeat(241_000))) }
    }
}
