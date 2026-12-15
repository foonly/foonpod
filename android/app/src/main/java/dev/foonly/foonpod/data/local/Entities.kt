package dev.foonly.foonpod.data.local

import androidx.room.Embedded
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(tableName = "podcasts")
data class PodcastEntity(
    @PrimaryKey val id: String,
    val feedUrl: String,
    val title: String,
    val author: String,
    val description: String,
    val imageUrl: String,
    val lastFetchedAt: String?,
    val unsubscribedAt: String?,
    val updatedAt: String,
    val includeFilter: String = "",
    val excludeFilter: String = ""
)

@Entity(
    tableName = "episodes",
    indices = [Index("podcastId"), Index("publishedAt")]
)
data class EpisodeEntity(
    @PrimaryKey val id: String,
    val podcastId: String,
    val guid: String,
    val title: String,
    val description: String,
    val audioUrl: String,
    val audioMime: String,
    val audioBytes: Long,
    val durationSec: Int,
    val imageUrl: String,
    val publishedAt: String
)

@Entity(tableName = "playback_states")
data class PlaybackStateEntity(
    @PrimaryKey val episodeId: String,
    val positionSec: Double,
    val durationSec: Double,
    val played: Boolean,
    val updatedAt: String
)

@Entity(tableName = "pending_playback")
data class PendingPlaybackEntity(
    @PrimaryKey val episodeId: String,
    val positionSec: Double,
    val durationSec: Double,
    val played: Boolean,
    val updatedAt: String
)

@Entity(tableName = "queue_items")
data class QueueItemEntity(
    @PrimaryKey val episodeId: String,
    val position: Int
)

@Entity(
    tableName = "episode_segments",
    indices = [Index("episodeId")]
)
data class SegmentEntity(
    @PrimaryKey val id: String,
    val episodeId: String,
    val startSec: Double,
    val endSec: Double,
    val kind: String,
    val category: String = "host_read",
    val label: String,
    val startQuote: String = "",
    val endQuote: String = "",
    val source: String,
    val confidence: Double
)

@Entity(tableName = "downloads")
data class DownloadEntity(
    @PrimaryKey val episodeId: String,
    val localPath: String,
    val status: String, // "queued", "downloading", "completed", "failed"
    val progress: Int,
    val sizeBytes: Long
)

@Entity(
    tableName = "activity_events",
    indices = [Index("episodeId"), Index("occurredAt"), Index("synced")]
)
data class ActivityEventEntity(
    @PrimaryKey val id: String,
    val episodeId: String,
    val podcastId: String = "",
    val episodeTitle: String = "",
    val podcastTitle: String = "",
    val eventType: String, // "play_start" | "play_stop"
    val positionSec: Double,
    val occurredAt: String,
    val deviceId: String = "",
    val deviceName: String = "",
    val platform: String = "",
    val source: String = "",
    val synced: Boolean = true
)

data class EpisodeWithDetails(
    @Embedded val episode: EpisodeEntity,
    val podcastTitle: String?,
    val podcastAuthor: String?,
    val podcastImageUrl: String?,
    val positionSec: Double?,
    val stateDurationSec: Double?,
    val played: Boolean?,
    val localPath: String?,
    val downloadStatus: String?,
    val downloadProgress: Int?,
    val adSegmentCount: Int? = 0
) {
    val effectiveDurationSec: Double
        get() = (stateDurationSec?.takeIf { it > 0.0 } ?: episode.durationSec.toDouble())

    val isDownloaded: Boolean
        get() = downloadStatus == "completed" && !localPath.isNullOrBlank()

    val isPlayed: Boolean
        get() = played == true

    val resumePositionSec: Double
        get() = if (isPlayed) 0.0 else (positionSec ?: 0.0)

    val artworkUrl: String
        get() = episode.imageUrl.ifBlank { podcastImageUrl.orEmpty() }
}
