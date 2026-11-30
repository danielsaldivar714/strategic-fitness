package com.strategicfitness

import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.BodyFatRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.ZoneId

internal object HealthRecords {
    val writePermission = HealthPermission.getWritePermission(ExerciseSessionRecord::class)
    val requested = setOf(
        HealthPermission.getReadPermission(SleepSessionRecord::class),
        HealthPermission.getReadPermission(WeightRecord::class),
        HealthPermission.getReadPermission(RestingHeartRateRecord::class),
        HealthPermission.getReadPermission(BodyFatRecord::class),
        writePermission
    )

    private suspend inline fun <reified T : Record> latest(
        client: HealthConnectClient, granted: Set<String>, range: TimeRangeFilter
    ): T? {
        if (HealthPermission.getReadPermission(T::class) !in granted) return null
        return client.readRecords(ReadRecordsRequest(T::class, range, ascendingOrder = false, pageSize = 1))
            .records.firstOrNull()
    }

    suspend fun snapshot(client: HealthConnectClient, granted: Set<String>, now: Instant): JSONObject {
        val range = TimeRangeFilter.between(now.minus(Duration.ofDays(7)), now)
        val details = JSONObject().put("canWrite", writePermission in granted)
            .put("granted", requested.intersect(granted).size).put("requested", requested.size)
        var measurements = 0
        latest<SleepSessionRecord>(client, granted, range)?.let { sleep ->
            if (!sleep.endTime.isAfter(now)) {
                val awake = sleep.stages.filter {
                    it.stage == SleepSessionRecord.STAGE_TYPE_AWAKE ||
                        it.stage == SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED ||
                        it.stage == SleepSessionRecord.STAGE_TYPE_OUT_OF_BED
                }.sumOf { Duration.between(it.startTime, it.endTime).toMillis() }
                val interval = Duration.between(sleep.startTime, sleep.endTime).toMillis()
                details.put("sleepHoursLatestSession", HealthSession.hoursExcludingAwake(interval, awake))
                    .put("sleepEnd", sleep.endTime.toString())
                    .put("sleepBasis", if (sleep.stages.isEmpty()) "Session duration" else "Session duration minus recorded awake time")
                measurements++
            }
        }
        latest<WeightRecord>(client, granted, range)?.let {
            details.put("weightKg", it.weight.inKilograms).put("weightTime", it.time.toString())
            measurements++
        }
        latest<RestingHeartRateRecord>(client, granted, range)?.let {
            details.put("restingBpm", it.beatsPerMinute).put("restingTime", it.time.toString())
            measurements++
        }
        latest<BodyFatRecord>(client, granted, range)?.let {
            details.put("bodyFatPercent", it.percentage.value).put("bodyFatTime", it.time.toString())
            measurements++
        }
        val message = when {
            granted.intersect(requested).isEmpty() -> "No Health Connect permissions granted. Select Connect to choose what to share."
            measurements == 0 -> "No shared measurements from the last seven days. Check Samsung Health sharing and read permissions."
            else -> "Latest shared measurements from the last seven days."
        }
        val count = granted.intersect(requested).size
        return details.put("status", if (count == requested.size) "ready" else "partial")
            .put("message", "$message Access granted for $count of ${requested.size} permissions.")
    }

    fun exercise(start: Long, end: Long): ExerciseSessionRecord {
        val from = Instant.ofEpochMilli(start)
        val to = Instant.ofEpochMilli(end)
        val zone = ZoneId.systemDefault().rules
        return ExerciseSessionRecord(
            startTime = from, startZoneOffset = zone.getOffset(from),
            endTime = to, endZoneOffset = zone.getOffset(to),
            exerciseType = ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING,
            title = "Strategic Fitness",
            metadata = Metadata.manualEntry(clientRecordId = HealthSession.recordId(start), clientRecordVersion = 1L)
        )
    }
}

internal object HealthSession {
    fun isValid(start: Long, end: Long, now: Long) =
        start > 0 && end > start && end <= now && end - start <= 3_600_000L
    fun recordId(start: Long) = "sf-$start"
    fun hoursExcludingAwake(interval: Long, awake: Long): Double =
        (interval - awake.coerceIn(0, interval)).toDouble() / 3_600_000
}
