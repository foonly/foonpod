package dev.foonly.foonpod.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VersionCompatTest {
    @Test
    fun parseMajorVersion_handlesStandardAndPrefixed() {
        assertEquals(1, VersionCompat.parseMajorVersion("1.2.3"))
        assertEquals(2, VersionCompat.parseMajorVersion("v2.0.0"))
        assertEquals(3, VersionCompat.parseMajorVersion("3.1.0-rc1"))
        assertEquals(0, VersionCompat.parseMajorVersion("0.15.0"))
        assertNull(VersionCompat.parseMajorVersion("dev"))
        assertNull(VersionCompat.parseMajorVersion(""))
    }

    @Test
    fun isServerMajorNewer_onlyTriggersOnHigherMajor() {
        assertTrue(VersionCompat.isServerMajorNewer("1.1.1", "2.0.0"))
        assertTrue(VersionCompat.isServerMajorNewer("v1.0.0", "v3.2.1"))
        assertTrue(VersionCompat.isServerMajorNewer("0.15.0", "1.0.0"))

        assertFalse(VersionCompat.isServerMajorNewer("1.1.1", "1.9.0"))
        assertFalse(VersionCompat.isServerMajorNewer("2.0.0", "2.0.0"))
        assertFalse(VersionCompat.isServerMajorNewer("2.0.0", "1.5.0"))
        assertFalse(VersionCompat.isServerMajorNewer("1.0.0", "dev"))
        assertFalse(VersionCompat.isServerMajorNewer("dev", "2.0.0"))
    }
}
