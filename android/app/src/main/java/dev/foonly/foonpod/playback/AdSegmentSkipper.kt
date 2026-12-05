package dev.foonly.foonpod.playback

import dev.foonly.foonpod.data.local.SegmentEntity

/**
 * Pure, stateful helper that determines whether the current playback position
 * has entered an unskipped "ad" segment and returns the target end position in ms.
 */
class AdSegmentSkipper {
    private var currentEpisodeId: String? = null
    private val skippedIds = mutableSetOf<String>()

    fun resetForEpisode(episodeId: String?) {
        if (currentEpisodeId != episodeId) {
            currentEpisodeId = episodeId
            skippedIds.clear()
        }
    }

    fun findSkipTargetMs(
        episodeId: String,
        positionMs: Long,
        segments: List<SegmentEntity>,
        autoSkipEnabled: Boolean
    ): Long? {
        if (!autoSkipEnabled || segments.isEmpty()) return null
        resetForEpisode(episodeId)

        val posSec = positionMs / 1000.0
        val hit = segments.firstOrNull { seg ->
            seg.kind == "ad" &&
                posSec >= seg.startSec &&
                posSec < seg.endSec - 0.5 &&
                !skippedIds.contains(seg.id)
        } ?: return null

        skippedIds.add(hit.id)
        return (hit.endSec * 1000.0).toLong()
    }
}
