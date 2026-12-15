package dev.foonly.foonpod.data

import android.content.Context
import android.os.Build
import dev.foonly.foonpod.data.local.*
import dev.foonly.foonpod.data.remote.*
import dev.foonly.foonpod.work.DownloadWorker
import dev.foonly.foonpod.work.SyncWorker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.File
import java.time.Instant
import java.time.temporal.ChronoUnit
import java.util.UUID

class FoonpodRepository(
    private val context: Context,
    val db: FoonpodDatabase,
    val prefs: PrefsStore,
    val api: FoonpodApi
) {
    val dao: FoonpodDao = db.dao()
    private val appScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val syncMutex = Mutex()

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

    suspend fun fetchServerVersion(): String? {
        val session = prefs.getSession() ?: return null
        return runCatching { api.health(session.serverUrl).version.takeIf { it.isNotBlank() } }.getOrNull()
    }

    suspend fun signOut() {
        clearAllDownloads()
        dao.clearAllUserData()
        prefs.clearSession()
    }

    suspend fun syncNow(full: Boolean = false): Boolean = syncMutex.withLock {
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
        val pendingActivity = dao.getPendingActivityEvents()
        val pendingActivityDtos = pendingActivity.map {
            ActivityEventDto(
                id = it.id,
                episodeId = it.episodeId,
                podcastId = it.podcastId,
                episodeTitle = it.episodeTitle,
                podcastTitle = it.podcastTitle,
                eventType = it.eventType,
                positionSec = it.positionSec,
                occurredAt = it.occurredAt,
                deviceId = it.deviceId,
                deviceName = it.deviceName,
                platform = it.platform,
                source = it.source
            )
        }
        val pendingSettingsTs = prefs.getPendingSettingsUpdatedAt()
        val pendingSettings = if (pendingSettingsTs != null) {
            UserSettingsDto(
                activityRetentionDays = prefs.getPrefs().activityRetentionDays,
                updatedAt = pendingSettingsTs
            )
        } else null

        val since = if (full) "" else prefs.getSyncCursor()
        val delta = api.sync(
            serverUrl = session.serverUrl,
            token = session.token,
            req = SyncRequestDto(
                since = since,
                playbackUpdates = pendingPlayback,
                queueUpdate = queueUpdate,
                activityEvents = pendingActivityDtos,
                userSettings = pendingSettings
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
            val statesToUpsert = delta.playbackStates.mapNotNull { remote ->
                val local = dao.getPlaybackState(remote.episodeId)
                val remoteInstant = runCatching { Instant.parse(remote.updatedAt) }.getOrNull()
                val localInstant = local?.let { runCatching { Instant.parse(it.updatedAt) }.getOrNull() }
                if (localInstant != null && remoteInstant != null && remoteInstant.isBefore(localInstant)) {
                    null
                } else {
                    PlaybackStateEntity(
                        episodeId = remote.episodeId,
                        positionSec = remote.positionSec,
                        durationSec = remote.durationSec,
                        played = remote.played,
                        updatedAt = remote.updatedAt
                    )
                }
            }
            if (statesToUpsert.isNotEmpty()) {
                dao.upsertPlaybackStates(statesToUpsert)
            }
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

        // Only clear pending items that haven't been superseded while the request was in flight
        for (sent in pendingPlayback) {
            dao.deletePendingPlaybackIfMatching(sent.episodeId, sent.updatedAt)
        }
        if (pendingQueueTs != null && prefs.getPendingQueueUpdatedAt() == pendingQueueTs) {
            prefs.setPendingQueueUpdatedAt(null)
        }
        if (pendingActivity.isNotEmpty()) {
            dao.markActivityEventsSynced(pendingActivity.map { it.id })
        }
        if (pendingSettingsTs != null && prefs.getPendingSettingsUpdatedAt() == pendingSettingsTs) {
            prefs.clearPendingSettingsUpdatedAt()
        }
        if (delta.userSettings != null && delta.userSettings.activityRetentionDays > 0 && prefs.getPendingSettingsUpdatedAt() == null) {
            prefs.setActivityRetentionDays(delta.userSettings.activityRetentionDays)
        }
        if (delta.activityEvents.isNotEmpty()) {
            dao.upsertActivityEvents(
                delta.activityEvents.map {
                    ActivityEventEntity(
                        id = it.id,
                        episodeId = it.episodeId,
                        podcastId = it.podcastId,
                        episodeTitle = it.episodeTitle,
                        podcastTitle = it.podcastTitle,
                        eventType = it.eventType,
                        positionSec = it.positionSec,
                        occurredAt = it.occurredAt,
                        deviceId = it.deviceId,
                        deviceName = it.deviceName,
                        platform = it.platform,
                        source = it.source,
                        synced = true
                    )
                }
            )
        }
        val retentionDays = prefs.getPrefs().activityRetentionDays
        val cutoffIso = Instant.now().minus(retentionDays.toLong(), ChronoUnit.DAYS).toString()
        dao.pruneActivityBefore(cutoffIso)

        if (prefs.getPendingQueueUpdatedAt() == null) {
            dao.replaceQueue(delta.queue)
        }
        prefs.saveSyncCursor(delta.serverTime)

        if (prefs.getPrefs().autoDownloadQueueWifi && delta.queue.isNotEmpty()) {
            DownloadWorker.enqueueQueueAutoDownload(context)
        }
        true
    }

    fun recordActivityEvent(
        episodeId: String,
        eventType: String,
        positionSec: Double,
        source: String = "app"
    ) {
        val now = Instant.now().toString()
        val id = UUID.randomUUID().toString()
        val deviceName = "${Build.MANUFACTURER} ${Build.MODEL}".trim().ifBlank { "Android" }
        val pos = (kotlin.math.round(positionSec.coerceAtLeast(0.0) * 10.0) / 10.0)
        appScope.launch {
            val session = prefs.getSession()
            val details = dao.getEpisodeWithDetails(episodeId)
            val entity = ActivityEventEntity(
                id = id,
                episodeId = episodeId,
                podcastId = details?.episode?.podcastId.orEmpty(),
                episodeTitle = details?.episode?.title.orEmpty(),
                podcastTitle = details?.podcastTitle.orEmpty(),
                eventType = eventType,
                positionSec = pos,
                occurredAt = now,
                deviceId = session?.deviceId.orEmpty(),
                deviceName = deviceName,
                platform = "android",
                source = source,
                synced = false
            )
            dao.upsertActivityEvent(entity)
            if (session != null) {
                runCatching {
                    api.createActivity(
                        serverUrl = session.serverUrl,
                        token = session.token,
                        events = listOf(
                            ActivityEventDto(
                                id = entity.id,
                                episodeId = entity.episodeId,
                                podcastId = entity.podcastId,
                                episodeTitle = entity.episodeTitle,
                                podcastTitle = entity.podcastTitle,
                                eventType = entity.eventType,
                                positionSec = entity.positionSec,
                                occurredAt = entity.occurredAt,
                                deviceId = entity.deviceId,
                                deviceName = entity.deviceName,
                                platform = entity.platform,
                                source = entity.source
                            )
                        )
                    )
                    dao.markActivityEventsSynced(listOf(entity.id))
                }
            }
        }
    }

    suspend fun updateActivityRetentionDays(days: Int) {
        val clamped = days.coerceIn(1, 3650)
        val now = Instant.now().toString()
        prefs.setActivityRetentionDays(clamped, pendingUpdatedAt = now)
        val cutoffIso = Instant.now().minus(clamped.toLong(), ChronoUnit.DAYS).toString()
        dao.pruneActivityBefore(cutoffIso)
        val session = prefs.getSession() ?: return
        runCatching {
            api.updateSettings(
                serverUrl = session.serverUrl,
                token = session.token,
                settings = UserSettingsDto(activityRetentionDays = clamped, updatedAt = now)
            )
            if (prefs.getPendingSettingsUpdatedAt() == now) {
                prefs.clearPendingSettingsUpdatedAt()
            }
        }
    }

    suspend fun clearActivityHistory() {
        dao.clearActivityEvents()
        val session = prefs.getSession() ?: return
        runCatching { api.clearActivity(session.serverUrl, session.token) }
    }

    suspend fun savePlaybackProgress(
        episodeId: String,
        positionSec: Double,
        durationSec: Double,
        played: Boolean,
        triggerSync: Boolean = false,
        updatedAt: String = Instant.now().toString()
    ) {
        val pos = positionSec.coerceAtLeast(0.0)
        val dur = durationSec.coerceAtLeast(0.0)
        dao.upsertPlaybackState(
            PlaybackStateEntity(
                episodeId = episodeId,
                positionSec = pos,
                durationSec = dur,
                played = played,
                updatedAt = updatedAt
            )
        )
        dao.upsertPendingPlayback(
            PendingPlaybackEntity(
                episodeId = episodeId,
                positionSec = pos,
                durationSec = dur,
                played = played,
                updatedAt = updatedAt
            )
        )
        if (played) {
            if (prefs.getPrefs().autoDeletePlayed) {
                deleteDownload(episodeId)
            }
            removeFromQueue(episodeId)
        }
        if (triggerSync) {
            pushPlaybackStateOrEnqueue(
                PlaybackStateDto(
                    episodeId = episodeId,
                    positionSec = pos,
                    durationSec = dur,
                    played = played,
                    updatedAt = updatedAt
                )
            )
        }
    }

    /**
     * Persists playback progress on the application-scoped coroutine scope so it survives
     * service/activity destruction, and also enqueues an expedited WorkManager sync in case
     * the OS terminates the process before the direct HTTP push completes.
     */
    fun savePlaybackProgressDetached(
        episodeId: String,
        positionSec: Double,
        durationSec: Double,
        played: Boolean,
        updatedAt: String = Instant.now().toString()
    ) {
        appScope.launch {
            runCatching {
                val pos = positionSec.coerceAtLeast(0.0)
                val dur = durationSec.coerceAtLeast(0.0)
                dao.upsertPlaybackState(
                    PlaybackStateEntity(
                        episodeId = episodeId,
                        positionSec = pos,
                        durationSec = dur,
                        played = played,
                        updatedAt = updatedAt
                    )
                )
                dao.upsertPendingPlayback(
                    PendingPlaybackEntity(
                        episodeId = episodeId,
                        positionSec = pos,
                        durationSec = dur,
                        played = played,
                        updatedAt = updatedAt
                    )
                )
                SyncWorker.enqueueOneShot(context)
                pushPlaybackStateOrEnqueue(
                    PlaybackStateDto(
                        episodeId = episodeId,
                        positionSec = pos,
                        durationSec = dur,
                        played = played,
                        updatedAt = updatedAt
                    ),
                    enqueueOnFailure = false
                )
            }
        }
    }

    private suspend fun pushPlaybackStateOrEnqueue(
        state: PlaybackStateDto,
        enqueueOnFailure: Boolean = true
    ) {
        val session = prefs.getSession() ?: return
        val pushed = runCatching {
            val res = api.updateEpisodeState(session.serverUrl, session.token, state)
            dao.deletePendingPlaybackIfMatching(state.episodeId, state.updatedAt)
            // If server rejected our write because another device had a newer state, adopt it locally
            val serverState = res.playbackState
            if (!res.applied && serverState != null) {
                val local = dao.getPlaybackState(state.episodeId)
                val remoteInstant = runCatching { Instant.parse(serverState.updatedAt) }.getOrNull()
                val localInstant = local?.let { runCatching { Instant.parse(it.updatedAt) }.getOrNull() }
                if (localInstant == null || (remoteInstant != null && remoteInstant.isAfter(localInstant))) {
                    dao.upsertPlaybackState(
                        PlaybackStateEntity(
                            episodeId = serverState.episodeId,
                            positionSec = serverState.positionSec,
                            durationSec = serverState.durationSec,
                            played = serverState.played,
                            updatedAt = serverState.updatedAt
                        )
                    )
                }
            }
            true
        }.getOrDefault(false)

        if (!pushed && enqueueOnFailure) {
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
