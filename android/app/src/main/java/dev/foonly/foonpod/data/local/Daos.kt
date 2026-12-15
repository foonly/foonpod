package dev.foonly.foonpod.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Transaction
import kotlinx.coroutines.flow.Flow

@Dao
interface FoonpodDao {
    // Podcasts
    @Query("SELECT * FROM podcasts WHERE unsubscribedAt IS NULL ORDER BY title COLLATE NOCASE ASC")
    fun observeSubscribedPodcasts(): Flow<List<PodcastEntity>>

    @Query("SELECT * FROM podcasts WHERE unsubscribedAt IS NULL ORDER BY title COLLATE NOCASE ASC")
    suspend fun getSubscribedPodcasts(): List<PodcastEntity>

    @Query("SELECT * FROM podcasts WHERE id = :podcastId LIMIT 1")
    suspend fun getPodcast(podcastId: String): PodcastEntity?

    @Query("SELECT * FROM podcasts WHERE id = :podcastId LIMIT 1")
    fun observePodcast(podcastId: String): Flow<PodcastEntity?>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertPodcasts(podcasts: List<PodcastEntity>)

    @Query("UPDATE podcasts SET unsubscribedAt = :now, updatedAt = :now WHERE id = :podcastId")
    suspend fun markUnsubscribed(podcastId: String, now: String)

    @Query("UPDATE podcasts SET includeFilter = :includeFilter, excludeFilter = :excludeFilter, updatedAt = :now WHERE id = :podcastId")
    suspend fun updatePodcastFilters(podcastId: String, includeFilter: String, excludeFilter: String, now: String)

    // Episodes
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertEpisodes(episodes: List<EpisodeEntity>)

    @Query(
        """
        SELECT e.*,
               p.title AS podcastTitle,
               p.author AS podcastAuthor,
               p.imageUrl AS podcastImageUrl,
               ps.positionSec AS positionSec,
               ps.durationSec AS stateDurationSec,
               ps.played AS played,
               d.localPath AS localPath,
               d.status AS downloadStatus,
               d.progress AS downloadProgress,
               (SELECT COUNT(1) FROM episode_segments s WHERE s.episodeId = e.id AND s.kind = 'ad') AS adSegmentCount
        FROM episodes e
        JOIN podcasts p ON p.id = e.podcastId AND p.unsubscribedAt IS NULL
        LEFT JOIN playback_states ps ON ps.episodeId = e.id
        LEFT JOIN downloads d ON d.episodeId = e.id
        ORDER BY e.publishedAt DESC
        LIMIT :limit
        """
    )
    fun observeRecentEpisodes(limit: Int = 8): Flow<List<EpisodeWithDetails>>

    @Query(
        """
        SELECT e.*,
               p.title AS podcastTitle,
               p.author AS podcastAuthor,
               p.imageUrl AS podcastImageUrl,
               ps.positionSec AS positionSec,
               ps.durationSec AS stateDurationSec,
               ps.played AS played,
               d.localPath AS localPath,
               d.status AS downloadStatus,
               d.progress AS downloadProgress,
               (SELECT COUNT(1) FROM episode_segments s WHERE s.episodeId = e.id AND s.kind = 'ad') AS adSegmentCount
        FROM episodes e
        LEFT JOIN podcasts p ON p.id = e.podcastId
        LEFT JOIN playback_states ps ON ps.episodeId = e.id
        LEFT JOIN downloads d ON d.episodeId = e.id
        WHERE e.podcastId = :podcastId
        ORDER BY e.publishedAt DESC
        """
    )
    fun observePodcastEpisodes(podcastId: String): Flow<List<EpisodeWithDetails>>

    @Query(
        """
        SELECT e.*,
               p.title AS podcastTitle,
               p.author AS podcastAuthor,
               p.imageUrl AS podcastImageUrl,
               ps.positionSec AS positionSec,
               ps.durationSec AS stateDurationSec,
               ps.played AS played,
               d.localPath AS localPath,
               d.status AS downloadStatus,
               d.progress AS downloadProgress
        FROM episodes e
        LEFT JOIN podcasts p ON p.id = e.podcastId
        LEFT JOIN playback_states ps ON ps.episodeId = e.id
        LEFT JOIN downloads d ON d.episodeId = e.id
        WHERE e.podcastId = :podcastId
        ORDER BY e.publishedAt DESC
        LIMIT 100
        """
    )
    suspend fun getPodcastEpisodes(podcastId: String): List<EpisodeWithDetails>

    @Query(
        """
        SELECT e.*,
               p.title AS podcastTitle,
               p.author AS podcastAuthor,
               p.imageUrl AS podcastImageUrl,
               ps.positionSec AS positionSec,
               ps.durationSec AS stateDurationSec,
               ps.played AS played,
               d.localPath AS localPath,
               d.status AS downloadStatus,
               d.progress AS downloadProgress
        FROM episodes e
        LEFT JOIN podcasts p ON p.id = e.podcastId
        LEFT JOIN playback_states ps ON ps.episodeId = e.id
        LEFT JOIN downloads d ON d.episodeId = e.id
        WHERE e.id = :episodeId
        LIMIT 1
        """
    )
    suspend fun getEpisodeWithDetails(episodeId: String): EpisodeWithDetails?

    @Query(
        """
        SELECT e.*,
               p.title AS podcastTitle,
               p.author AS podcastAuthor,
               p.imageUrl AS podcastImageUrl,
               ps.positionSec AS positionSec,
               ps.durationSec AS stateDurationSec,
               ps.played AS played,
               d.localPath AS localPath,
               d.status AS downloadStatus,
               d.progress AS downloadProgress,
               (SELECT COUNT(1) FROM episode_segments s WHERE s.episodeId = e.id AND s.kind = 'ad') AS adSegmentCount
        FROM queue_items q
        JOIN episodes e ON e.id = q.episodeId
        LEFT JOIN podcasts p ON p.id = e.podcastId
        LEFT JOIN playback_states ps ON ps.episodeId = e.id
        LEFT JOIN downloads d ON d.episodeId = e.id
        ORDER BY q.position ASC
        """
    )
    fun observeQueueEpisodes(): Flow<List<EpisodeWithDetails>>

    @Query(
        """
        SELECT e.*,
               p.title AS podcastTitle,
               p.author AS podcastAuthor,
               p.imageUrl AS podcastImageUrl,
               ps.positionSec AS positionSec,
               ps.durationSec AS stateDurationSec,
               ps.played AS played,
               d.localPath AS localPath,
               d.status AS downloadStatus,
               d.progress AS downloadProgress
        FROM queue_items q
        JOIN episodes e ON e.id = q.episodeId
        LEFT JOIN podcasts p ON p.id = e.podcastId
        LEFT JOIN playback_states ps ON ps.episodeId = e.id
        LEFT JOIN downloads d ON d.episodeId = e.id
        ORDER BY q.position ASC
        """
    )
    suspend fun getQueueEpisodes(): List<EpisodeWithDetails>

    @Query(
        """
        SELECT e.*,
               p.title AS podcastTitle,
               p.author AS podcastAuthor,
               p.imageUrl AS podcastImageUrl,
               ps.positionSec AS positionSec,
               ps.durationSec AS stateDurationSec,
               ps.played AS played,
               d.localPath AS localPath,
               d.status AS downloadStatus,
               d.progress AS downloadProgress,
               (SELECT COUNT(1) FROM episode_segments s WHERE s.episodeId = e.id AND s.kind = 'ad') AS adSegmentCount
        FROM playback_states ps
        JOIN episodes e ON e.id = ps.episodeId
        LEFT JOIN podcasts p ON p.id = e.podcastId
        LEFT JOIN downloads d ON d.episodeId = e.id
        WHERE ps.played = 0 AND ps.positionSec > 5.0
        ORDER BY ps.updatedAt DESC
        LIMIT 50
        """
    )
    fun observeInProgressEpisodes(): Flow<List<EpisodeWithDetails>>

    @Query(
        """
        SELECT e.*,
               p.title AS podcastTitle,
               p.author AS podcastAuthor,
               p.imageUrl AS podcastImageUrl,
               ps.positionSec AS positionSec,
               ps.durationSec AS stateDurationSec,
               ps.played AS played,
               d.localPath AS localPath,
               d.status AS downloadStatus,
               d.progress AS downloadProgress
        FROM playback_states ps
        JOIN episodes e ON e.id = ps.episodeId
        LEFT JOIN podcasts p ON p.id = e.podcastId
        LEFT JOIN downloads d ON d.episodeId = e.id
        WHERE ps.played = 0 AND ps.positionSec > 5.0
        ORDER BY ps.updatedAt DESC
        LIMIT 50
        """
    )
    suspend fun getInProgressEpisodes(): List<EpisodeWithDetails>

    @Query(
        """
        SELECT e.*,
               p.title AS podcastTitle,
               p.author AS podcastAuthor,
               p.imageUrl AS podcastImageUrl,
               ps.positionSec AS positionSec,
               ps.durationSec AS stateDurationSec,
               ps.played AS played,
               d.localPath AS localPath,
               d.status AS downloadStatus,
               d.progress AS downloadProgress,
               (SELECT COUNT(1) FROM episode_segments s WHERE s.episodeId = e.id AND s.kind = 'ad') AS adSegmentCount
        FROM downloads d
        JOIN episodes e ON e.id = d.episodeId
        LEFT JOIN podcasts p ON p.id = e.podcastId
        LEFT JOIN playback_states ps ON ps.episodeId = e.id
        WHERE d.status = 'completed'
        ORDER BY e.publishedAt DESC
        """
    )
    fun observeDownloadedEpisodes(): Flow<List<EpisodeWithDetails>>

    @Query("SELECT * FROM downloads WHERE status = 'completed'")
    fun observeCompletedDownloads(): Flow<List<DownloadEntity>>

    @Query(
        """
        SELECT e.*,
               p.title AS podcastTitle,
               p.author AS podcastAuthor,
               p.imageUrl AS podcastImageUrl,
               ps.positionSec AS positionSec,
               ps.durationSec AS stateDurationSec,
               ps.played AS played,
               d.localPath AS localPath,
               d.status AS downloadStatus,
               d.progress AS downloadProgress
        FROM downloads d
        JOIN episodes e ON e.id = d.episodeId
        LEFT JOIN podcasts p ON p.id = e.podcastId
        LEFT JOIN playback_states ps ON ps.episodeId = e.id
        WHERE d.status = 'completed'
        ORDER BY e.publishedAt DESC
        """
    )
    suspend fun getDownloadedEpisodes(): List<EpisodeWithDetails>

    @Query(
        """
        SELECT e.*,
               p.title AS podcastTitle,
               p.author AS podcastAuthor,
               p.imageUrl AS podcastImageUrl,
               ps.positionSec AS positionSec,
               ps.durationSec AS stateDurationSec,
               ps.played AS played,
               d.localPath AS localPath,
               d.status AS downloadStatus,
               d.progress AS downloadProgress
        FROM episodes e
        LEFT JOIN podcasts p ON p.id = e.podcastId
        LEFT JOIN playback_states ps ON ps.episodeId = e.id
        LEFT JOIN downloads d ON d.episodeId = e.id
        WHERE e.title LIKE '%' || :query || '%' OR p.title LIKE '%' || :query || '%'
        ORDER BY e.publishedAt DESC
        LIMIT 25
        """
    )
    suspend fun searchLocalEpisodes(query: String): List<EpisodeWithDetails>

    // Playback state & outbox
    @Query("SELECT * FROM playback_states WHERE episodeId = :episodeId LIMIT 1")
    fun observePlaybackState(episodeId: String): Flow<PlaybackStateEntity?>

    @Query("SELECT * FROM playback_states WHERE episodeId = :episodeId LIMIT 1")
    suspend fun getPlaybackState(episodeId: String): PlaybackStateEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertPlaybackStates(states: List<PlaybackStateEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertPlaybackState(state: PlaybackStateEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertPendingPlayback(pending: PendingPlaybackEntity)

    @Query("SELECT * FROM pending_playback")
    suspend fun getPendingPlayback(): List<PendingPlaybackEntity>

    @Query("DELETE FROM pending_playback WHERE episodeId = :episodeId AND updatedAt = :updatedAt")
    suspend fun deletePendingPlaybackIfMatching(episodeId: String, updatedAt: String)

    @Query("DELETE FROM pending_playback")
    suspend fun clearPendingPlayback()

    // Queue
    @Query("SELECT episodeId FROM queue_items ORDER BY position ASC")
    suspend fun getQueueIds(): List<String>

    @Query("DELETE FROM queue_items")
    suspend fun clearQueue()

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertQueueItems(items: List<QueueItemEntity>)

    @Transaction
    suspend fun replaceQueue(episodeIds: List<String>) {
        clearQueue()
        val items = episodeIds.distinct().mapIndexed { idx, id -> QueueItemEntity(id, idx) }
        if (items.isNotEmpty()) {
            insertQueueItems(items)
        }
    }

    // Segments (ads/chapters)
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertSegments(segments: List<SegmentEntity>)

    @Query("SELECT * FROM episode_segments WHERE episodeId = :episodeId ORDER BY startSec ASC")
    suspend fun getSegmentsForEpisode(episodeId: String): List<SegmentEntity>

    @Query("SELECT * FROM episode_segments WHERE episodeId = :episodeId ORDER BY startSec ASC")
    fun observeSegmentsForEpisode(episodeId: String): Flow<List<SegmentEntity>>

    @Query("DELETE FROM episode_segments WHERE id = :segmentId")
    suspend fun deleteSegment(segmentId: String)

    // Downloads
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertDownload(download: DownloadEntity)

    @Query("SELECT * FROM downloads WHERE episodeId = :episodeId LIMIT 1")
    suspend fun getDownload(episodeId: String): DownloadEntity?

    @Query("DELETE FROM downloads WHERE episodeId = :episodeId")
    suspend fun deleteDownload(episodeId: String)

    @Query("SELECT * FROM downloads WHERE status = 'completed'")
    suspend fun getCompletedDownloads(): List<DownloadEntity>

    @Query("DELETE FROM downloads")
    suspend fun clearDownloads()

    // Activity events
    @Query("SELECT * FROM activity_events ORDER BY occurredAt DESC LIMIT :limit")
    fun observeRecentActivity(limit: Int = 200): Flow<List<ActivityEventEntity>>

    @Query("SELECT * FROM activity_events WHERE episodeId = :episodeId ORDER BY occurredAt DESC LIMIT :limit")
    fun observeEpisodeActivity(episodeId: String, limit: Int = 100): Flow<List<ActivityEventEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertActivityEvents(events: List<ActivityEventEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertActivityEvent(event: ActivityEventEntity)

    @Query("SELECT * FROM activity_events WHERE synced = 0 ORDER BY occurredAt ASC")
    suspend fun getPendingActivityEvents(): List<ActivityEventEntity>

    @Query("UPDATE activity_events SET synced = 1 WHERE id IN (:ids)")
    suspend fun markActivityEventsSynced(ids: List<String>)

    @Query("DELETE FROM activity_events WHERE occurredAt < :cutoffIso")
    suspend fun pruneActivityBefore(cutoffIso: String)

    @Query("DELETE FROM activity_events")
    suspend fun clearActivityEvents()

    @Transaction
    suspend fun clearAllUserData() {
        clearPendingPlayback()
        clearQueue()
        clearDownloads()
        clearActivityEvents()
        deleteAllSegments()
        deleteAllPlaybackStates()
        deleteAllEpisodes()
        deleteAllPodcasts()
    }

    @Query("DELETE FROM episode_segments")
    suspend fun deleteAllSegments()

    @Query("DELETE FROM playback_states")
    suspend fun deleteAllPlaybackStates()

    @Query("DELETE FROM episodes")
    suspend fun deleteAllEpisodes()

    @Query("DELETE FROM podcasts")
    suspend fun deleteAllPodcasts()
}
