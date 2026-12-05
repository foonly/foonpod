package dev.foonly.foonpod.playback

import dev.foonly.foonpod.data.local.SegmentEntity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AdSegmentSkipperTest {

    private val adSegment = SegmentEntity(
        id = "seg-1",
        episodeId = "ep-1",
        startSec = 30.0,
        endSec = 75.0,
        kind = "ad",
        label = "Sponsor",
        source = "manual",
        confidence = 1.0
    )

    private val chapterSegment = SegmentEntity(
        id = "seg-2",
        episodeId = "ep-1",
        startSec = 100.0,
        endSec = 200.0,
        kind = "chapter",
        label = "Intro",
        source = "chapter",
        confidence = 1.0
    )

    @Test
    fun skipsAdOnceAndDoesNotLoop() {
        val skipper = AdSegmentSkipper()
        val segments = listOf(adSegment, chapterSegment)

        // Before ad -> no skip
        assertNull(skipper.findSkipTargetMs("ep-1", 10_000L, segments, autoSkipEnabled = true))

        // Inside ad -> skips to 75_000ms
        assertEquals(75_000L, skipper.findSkipTargetMs("ep-1", 35_000L, segments, autoSkipEnabled = true))

        // Re-entering same ad (e.g. user rewound) -> does not skip a second time
        assertNull(skipper.findSkipTargetMs("ep-1", 40_000L, segments, autoSkipEnabled = true))

        // Chapter segment is never auto-skipped
        assertNull(skipper.findSkipTargetMs("ep-1", 120_000L, segments, autoSkipEnabled = true))
    }

    @Test
    fun respectsDisabledFlag() {
        val skipper = AdSegmentSkipper()
        assertNull(skipper.findSkipTargetMs("ep-1", 35_000L, listOf(adSegment), autoSkipEnabled = false))
    }

    @Test
    fun respectsPerCategoryToggles() {
        val skipper = AdSegmentSkipper()
        val selfPromo = adSegment.copy(id = "seg-promo", category = "self_sponsor")
        assertNull(
            skipper.findSkipTargetMs(
                episodeId = "ep-1",
                positionMs = 35_000L,
                segments = listOf(selfPromo),
                autoSkipEnabled = true,
                skipSelfSponsor = false
            )
        )
        assertEquals(
            75_000L,
            skipper.findSkipTargetMs(
                episodeId = "ep-1",
                positionMs = 35_000L,
                segments = listOf(selfPromo),
                autoSkipEnabled = true,
                skipSelfSponsor = true
            )
        )
    }
}
