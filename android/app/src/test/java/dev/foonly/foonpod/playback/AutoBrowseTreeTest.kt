package dev.foonly.foonpod.playback

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AutoBrowseTreeTest {

    @Test
    fun topLevelTabsHaveExpectedFourCategories() {
        val tabs = AutoBrowseTree.topLevelTabs()
        assertEquals(4, tabs.size)
        assertEquals(
            listOf(
                AutoBrowseTree.TAB_QUEUE,
                AutoBrowseTree.TAB_IN_PROGRESS,
                AutoBrowseTree.TAB_SUBSCRIPTIONS,
                AutoBrowseTree.TAB_DOWNLOADS
            ),
            tabs.map { it.mediaId }
        )
        assertTrue(tabs.all { it.mediaMetadata.isBrowsable == true })
        assertTrue(tabs.all { it.mediaMetadata.isPlayable == false })
    }

    @Test
    fun extractsEpisodeAndPodcastIds() {
        assertEquals("abc-123", AutoBrowseTree.extractEpisodeId("${AutoBrowseTree.EPISODE_PREFIX}abc-123"))
        assertEquals("pod-9", AutoBrowseTree.extractPodcastId("${AutoBrowseTree.PODCAST_PREFIX}pod-9"))
    }
}
