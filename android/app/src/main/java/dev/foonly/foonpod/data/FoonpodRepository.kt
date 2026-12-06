package dev.foonly.foonpod.data

import android.content.Context
import android.os.Build
import dev.foonly.foonpod.data.local.*
import dev.foonly.foonpod.data.remote.*
import dev.foonly.foonpod.work.DownloadWorker
import dev.foonly.foonpod.work.SyncWorker
import java.io.File
import java.time.Instant

class FoonpodRepository(
    private val context: Context,
    val db: FoonpodDatabase,
    val prefs: PrefsStore,
    val api: FoonpodApi
) {
    val dao: FoonpodDao = db.dao()

    suspend fun login(
        serverUrl: String,
        username: String,
        password: String,
        register: Boolean,
        inviteCode: String = ""
    ): UserSession {
        val deviceName = "${Build.MANUFACTURER} ${Build.MODEL}".trim().ifBlank { "Android" }
        val req = AuthRequestDto(
            username = username.trim(),
            password = password,
            deviceName = deviceName,
            platform = "android",
            inviteCode = inviteCode.trim()
        )
        val res = if (register) api.register(serverUrl, req) else api.login(serverUrl, req)
        val session = UserSession(
            serverUrl = serverUrl.trim().trimEnd('/'),
            token = res.token,
            deviceId = res.deviceId,
            username = res.user.username
        )
        prefs.saveSession(session)
        SyncWorker.schedulePeriodic(context)
        syncNow(full = true)
        return session
    }

    suspend fun signOut() {
        clearAllDownloads()
        dao.clearAllUserData()
        prefs.clearSession()
    }

    suspend fun syncNow(full: Boolean = false): Boolean {
        val session = prefs.getSession() ?: return false
        val pendingPlayback = dao.getPendingPlayback().map {
            PlaybackStateDto(
                episodeId = it.episodeId,
                positionSec = it.positionSec,
                durationSec = it.durationSec,
                played = it.played,
                updatedAt = it.updatedAt
            )
        }
        val pendingQueueTs = prefs.getPendingQueueUpdatedAt()
        val queueUpdate = if (pendingQueueTs != null) {
            QueueUpdateDto(episodeIds = dao.getQueueIds(), updatedAt = pendingQueueTs)
        } else null

        val since = if (full) "" else prefs.getSyncCursor()
        val delta = api.sync(
            serverUrl = session.serverUrl,
            token = session.token,
            req = SyncRequestDto(
                since = since,
                playbackUpdates = pendingPlayback,
                queueUpdate = queueUpdate
            )
        )

        if (delta.podcasts.isNotEmpty()) {
            dao.upsertPodcasts(
                delta.podcasts.map {
                    PodcastEntity(
                        id = it.id,
                        feedUrl = it.feedUrl,
                        title = it.title,
                        author = it.author,
                        description = it.description,
                        imageUrl = it.imageUrl,
                        lastFetchedAt = it.lastFetchedAt,
                        unsubscribedAt = it.unsubscribedAt,
                        updatedAt = it.updatedAt,
                        includeFilter = it.includeFilter,
                        excludeFilter = it.excludeFilter
                    )
                }
            )
        }
        if (delta.episodes.isNotEmpty()) {
            dao.upsertEpisodes(
                delta.episodes.map {
                    EpisodeEntity(
                        id = it.id,
                        podcastId = it.podcastId,
                        guid = it.guid,
                        title = it.title,
                        description = it.description,
                        audioUrl = it.audioUrl,
                        audioMime = it.audioMime,
                        audioBytes = it.audioBytes,
                        durationSec = it.durationSec,
                        imageUrl = it.imageUrl,
                        publishedAt = it.publishedAt
                    )
                }
            )
        }
        if (delta.playbackStates.isNotEmpty()) {
            dao.upsertPlaybackStates(
                delta.playbackStates.map {
                    PlaybackStateEntity(
                        episodeId = it.episodeId,
                        positionSec = it.positionSec,
                        durationSec = it.durationSec,
                        played = it.played,
                        updatedAt = it.updatedAt
                    )
                }
            )
        }
        if (delta.segments.isNotEmpty()) {
            dao.upsertSegments(
                delta.segments.map {
                    SegmentEntity(
                        id = it.id,
                        episodeId = it.episodeId,
                        startSec = it.startSec,
                        endSec = it.endSec,
                        kind = it.kind,
                        category = it.category.ifBlank { "host_read" },
                        label = it.label,
                        startQuote = it.startQuote,
                        endQuote = it.endQuote,
                        source = it.source,
                        confidence = it.confidence
                    )
                }
            )
        }

        dao.replaceQueue(delta.queue)
        dao.clearPendingPlayback()
        prefs.setPendingQueueUpdatedAt(null)
        prefs.saveSyncCursor(delta.serverTime)

        if (prefs.getPrefs().autoDownloadQueueWifi && delta.queue.isNotEmpty()) {
            DownloadWorker.enqueueQueueAutoDownload(context)
        }
        return true
    }

    suspend fun savePlaybackProgress(
        episodeId: String,
        positionSec: Double,
        durationSec: Double,
        played: Boolean,
        triggerSync: Boolean = false
    ) {
        val now = Instant.now().toString()
        dao.upsertPlaybackState(
            PlaybackStateEntity(
                episodeId = episodeId,
                positionSec = positionSec.coerceAtLeast(0.0),
                durationSec = durationSec.coerceAtLeast(0.0),
                played = played,
                updatedAt = now
            )
        )
        dao.upsertPendingPlayback(
            PendingPlaybackEntity(
                episodeId = episodeId,
                positionSec = positionSec.coerceAtLeast(0.0),
                durationSec = durationSec.coerceAtLeast(0.0),
                played = played,
                updatedAt = now
            )
        )
        if (played) {
            if (prefs.getPrefs().autoDeletePlayed) {
                deleteDownload(episodeId)
            }
            removeFromQueue(episodeId)
        }
        if (triggerSync) {
            SyncWorker.enqueueOneShot(context)
        }
    }

    suspend fun updateQueue(episodeIds: List<String>) {
        val deduped = episodeIds.distinct()
        dao.replaceQueue(deduped)
        prefs.setPendingQueueUpdatedAt(Instant.now().toString())
        SyncWorker.enqueueOneShot(context)
        if (prefs.getPrefs().autoDownloadQueueWifi && deduped.isNotEmpty()) {
            DownloadWorker.enqueueQueueAutoDownload(context)
        }
    }

    suspend fun addToQueue(episodeId: String) {
        val current = dao.getQueueIds()
        if (!current.contains(episodeId)) {
            updateQueue(current + episodeId)
        }
    }

    suspend fun removeFromQueue(episodeId: String) {
        val current = dao.getQueueIds()
        if (current.contains(episodeId)) {
            updateQueue(current.filterNot { it == episodeId })
        }
    }

    suspend fun subscribe(feedUrl: String) {
        val session = prefs.getSession() ?: return
        api.subscribe(session.serverUrl, session.token, feedUrl)
        syncNow(full = false)
    }

    suspend fun unsubscribe(podcastId: String) {
        val session = prefs.getSession() ?: return
        api.unsubscribe(session.serverUrl, session.token, podcastId)
        dao.markUnsubscribed(podcastId, Instant.now().toString())
    }

    suspend fun updatePodcastFilters(podcastId: String, includeFilter: String, excludeFilter: String) {
        val inc = includeFilter.trim()
        val exc = excludeFilter.trim()
        val session = prefs.getSession() ?: return
        api.updatePodcastFilters(session.serverUrl, session.token, podcastId, inc, exc)
        dao.updatePodcastFilters(podcastId, inc, exc, Instant.now().toString())
    }

    suspend fun refreshPodcast(podcastId: String) {
        val session = prefs.getSession() ?: return
        api.refreshPodcast(session.serverUrl, session.token, podcastId)
        syncNow(full = false)
    }

    suspend fun triggerAdDetect(episodeId: String, force: Boolean = false) {
        val session = prefs.getSession() ?: return
        api.triggerAdDetect(session.serverUrl, session.token, episodeId, force)
    }

    suspend fun deleteSegment(segmentId: String) {
        val session = prefs.getSession() ?: return
        api.deleteSegment(session.serverUrl, session.token, segmentId)
        dao.deleteSegment(segmentId)
    }

    suspend fun getTranscript(episodeId: String): EpisodeTranscriptDto? {
        val session = prefs.getSession() ?: return null
        return api.getTranscript(session.serverUrl, session.token, episodeId)
    }

    suspend fun searchPodcasts(query: String): List<SearchResultDto> {
        val session = prefs.getSession() ?: return emptyList()
        return api.search(session.serverUrl, session.token, query)
    }

    fun enqueueDownload(episodeId: String) {
        DownloadWorker.enqueueEpisode(context, episodeId)
    }

    suspend fun deleteDownload(episodeId: String) {
        val existing = dao.getDownload(episodeId)
        if (existing != null) {
            runCatching { File(existing.localPath).delete() }
            dao.deleteDownload(episodeId)
        }
    }

    suspend fun clearAllDownloads() {
        val dir = File(context.filesDir, "episodes")
        if (dir.exists()) {
            dir.listFiles()?.forEach { it.delete() }
        }
        dao.clearDownloads()
    }

    fun episodeFile(episodeId: String): File {
        val dir = File(context.filesDir, "episodes")
        if (!dir.exists()) dir.mkdirs()
        return File(dir, "$episodeId.audio")
    }
}
