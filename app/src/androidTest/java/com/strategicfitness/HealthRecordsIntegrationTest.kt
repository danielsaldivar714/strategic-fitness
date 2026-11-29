package com.strategicfitness

import android.annotation.SuppressLint
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.response.ReadRecordsResponse
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.health.connect.client.units.Mass
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.lang.reflect.Proxy
import java.time.Instant
import java.time.ZoneOffset

@RunWith(AndroidJUnit4::class)
class HealthRecordsIntegrationTest {
    private val now = Instant.parse("2025-02-11T12:00:00Z")

    @Test fun partialGrantQueriesOnlyPermittedTypeAndReportsUnitsAndTime() = runBlocking {
        val measured = now.minusSeconds(120)
        val sample = WeightRecord(
            time = measured, zoneOffset = ZoneOffset.UTC, weight = Mass.kilograms(75.25),
            metadata = Metadata.manualEntry()
        )
        val requests = mutableListOf<ReadRecordsRequest<*>>()
        // Exercise the actual Health Connect request and response classes with a synthetic provider.
        val provider = Proxy.newProxyInstance(
            HealthConnectClient::class.java.classLoader, arrayOf(HealthConnectClient::class.java)
        ) { _, method, args ->
            check(method.name == "readRecords")
            requests.add(args[0] as ReadRecordsRequest<*>)
            syntheticResponse(sample)
        } as HealthConnectClient
        val result = HealthRecords.snapshot(provider, setOf(HealthPermission.getReadPermission(WeightRecord::class)), now)
        val expected = ReadRecordsRequest(
            WeightRecord::class, TimeRangeFilter.between(now.minusSeconds(7 * 86400L), now),
            ascendingOrder = false, pageSize = 1
        )
        assertEquals(expected, requests.single())
        assertEquals(75.25, result.getDouble("weightKg"), 0.0)
        assertEquals(measured.toString(), result.getString("weightTime"))
        assertEquals("partial", result.getString("status"))
        assertFalse(result.getBoolean("canWrite"))
        assertFalse(result.has("bodyFatPercent"))

        requests.clear()
        val revoked = HealthRecords.snapshot(provider, emptySet(), now)
        assertTrue(requests.isEmpty())
        assertEquals(0, revoked.getInt("granted"))
        assertFalse(revoked.has("weightKg"))
    }

    // Health Connect normally constructs responses internally when crossing the provider boundary.
    @SuppressLint("RestrictedApi")
    private fun syntheticResponse(weight: WeightRecord) = ReadRecordsResponse(listOf(weight), null)

    @Test fun repeatedExportBuildsTheSameMinimalExerciseRecord() {
        val end = now.toEpochMilli()
        val start = end - 1_200_000
        val record = HealthRecords.exercise(start, end)
        val retry = HealthRecords.exercise(start, end)
        assertEquals(record.metadata.clientRecordId, retry.metadata.clientRecordId)
        assertEquals(record.metadata.clientRecordVersion, retry.metadata.clientRecordVersion)
        assertEquals(ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING, record.exerciseType)
        assertEquals(Instant.ofEpochMilli(start), record.startTime)
        assertEquals(now, record.endTime)
        assertNull(record.notes)
        assertTrue(record.segments.isEmpty())
    }

    @Test fun installedManifestResolvesBothPermissionRationales() {
        val context: Context = ApplicationProvider.getApplicationContext()
        val manager = context.packageManager
        val legacy = Intent("androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE").setPackage(context.packageName)
        val rationale = manager.resolveActivity(legacy, PackageManager.MATCH_DEFAULT_ONLY)
        assertEquals(HealthPrivacyActivity::class.java.name, rationale?.activityInfo?.name)
        val alias = manager.getActivityInfo(ComponentName(context, "${context.packageName}.ViewPermissionUsageActivity"), 0)
        assertEquals(HealthPrivacyActivity::class.java.name, alias.targetActivity)
        assertEquals("android.permission.START_VIEW_PERMISSION_USAGE", alias.permission)
    }
}
