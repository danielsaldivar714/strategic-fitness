package com.strategicfitness

import org.junit.Assert.*
import org.junit.Test

class HealthSessionTest {
    @Test fun onlyFinishedPositiveIntervalsWithinOneHourCanBeShared() {
        assertTrue(HealthSession.isValid(100, 3_600_100, 3_600_100))
        assertFalse(HealthSession.isValid(100, 3_600_101, 4_000_000))
        assertFalse(HealthSession.isValid(100, 100, 200))
        assertFalse(HealthSession.isValid(100, 99, 200))
        assertFalse(HealthSession.isValid(100, 200, 199))
        assertFalse(HealthSession.isValid(Long.MIN_VALUE, Long.MAX_VALUE, Long.MAX_VALUE))
    }

    @Test fun theSameWorkoutRetainsItsLegacyClientRecordIdentityOnRetry() {
        assertEquals("sf-42", HealthSession.recordId(42))
        assertNotEquals(HealthSession.recordId(42), HealthSession.recordId(43))
    }

    @Test fun sleepDurationExcludesRecordedAwakeTimeAndKeepsFractionalHours() {
        assertEquals(7.5, HealthSession.hoursExcludingAwake(28_800_000, 1_800_000), 0.00001)
        assertEquals(8.0, HealthSession.hoursExcludingAwake(28_800_000, 0), 0.00001)
        assertEquals(0.0, HealthSession.hoursExcludingAwake(10, 15), 0.00001)
    }
}
