package dev.foonly.foonpod.playback

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.CommandButton
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import dev.foonly.foonpod.FoonpodApp
import dev.foonly.foonpod.MainActivity
import dev.foonly.foonpod.R
import dev.foonly.foonpod.data.FoonpodRepository
import dev.foonly.foonpod.widget.FoonpodWidgetUpdater
import dev.foonly.foonpod.widget.WidgetPlaybackState
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.guava.future
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.time.Instant
import kotlin.math.abs

@OptIn(UnstableApi::class)
class FoonpodMediaLibraryService : MediaLibraryService() {

    private val serviceExceptionHandler = CoroutineExceptionHandler { _, throwable ->
        Log.e(TAG, "Unhandled coroutine error in FoonpodMediaLibraryService", throwable)
    }
    private val serviceScope = CoroutineScope(
        SupervisorJob() + Dispatchers.Main.immediate + serviceExceptionHandler
    )
    private lateinit var repository: FoonpodRepository
    private lateinit var player: ExoPlayer
    private var mediaLibrarySession: MediaLibrarySession? = null
    private val adSkipper = AdSegmentSkipper()
    private var remoteStateObserverJob: Job? = null
    private var lastLocalUpdatedAt: String = ""
    private var isApplyingRemoteSeek: Boolean = false
    private var activeEpisodeId: String? = null
    private var activePositionMs: Long = 0L
    private var activeDurationMs: Long = 0L
    private var wasActivelyPlaying: Boolean = false
    private var lastRecordedEpisodeId: String? = null
    private var lastTriggerSource: String? = null
    private var lastTriggerSourceAtMs: Long = 0L

    private val cmdRewind15 = SessionCommand(ACTION_REWIND_15, Bundle.EMPTY)
    private val cmdForward30 = SessionCommand(ACTION_FORWARD_30, Bundle.EMPTY)
    private val cmdCycleSpeed = SessionCommand(ACTION_CYCLE_SPEED, Bundle.EMPTY)
    private val cmdWidgetPlayPause = SessionCommand(ACTION_WIDGET_PLAY_PAUSE, Bundle.EMPTY)

    override fun onCreate() {
        super.onCreate()
        repository = (application as FoonpodApp).repository

        val audioAttrs = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_SPEECH)
            .build()

        player = ExoPlayer.Builder(this)
            .setAudioAttributes(audioAttrs, true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .setSeekBackIncrementMs(15_000L)
            .setSeekForwardIncrementMs(30_000L)
            .build()

        player.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                if (isPlaying && !wasActivelyPlaying) {
                    wasActivelyPlaying = true
                    val epId = currentEpisodeId()
                    if (epId != null) {
                        lastRecordedEpisodeId = epId
                        val posMs = player.currentPosition.coerceAtLeast(0L)
                        repository.recordActivityEvent(
                            episodeId = epId,
                            eventType = "play_start",
                            positionSec = posMs / 1000.0,
                            source = detectPlaybackSource()
                        )
                    }
                } else if (!isPlaying && wasActivelyPlaying) {
                    wasActivelyPlaying = false
                    val epId = currentEpisodeId() ?: lastRecordedEpisodeId
                    if (epId != null) {
                        val posMs = player.currentPosition.coerceAtLeast(0L)
                        repository.recordActivityEvent(
                            episodeId = epId,
                            eventType = "play_stop",
                            positionSec = posMs / 1000.0,
                            source = detectPlaybackSource()
                        )
                    }
                    persistCurrentPosition(played = false, triggerSync = true)
                } else if (!isPlaying) {
                    persistCurrentPosition(played = false, triggerSync = true)
                }
                pushWidgetUpdate()
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                if (playbackState == Player.STATE_ENDED) {
                    persistCurrentPosition(played = true, triggerSync = true)
                }
                pushWidgetUpdate()
            }

            override fun onPlayerError(error: PlaybackException) {
                Log.w(TAG, "ExoPlayer error (${error.errorCodeName}): ${error.message}", error)
                persistCurrentPosition(played = false, triggerSync = true)
                pushWidgetUpdate(forcePlaying = false)
            }

            override fun onPositionDiscontinuity(
                oldPosition: Player.PositionInfo,
                newPosition: Player.PositionInfo,
                reason: Int
            ) {
                if (reason == Player.DISCONTINUITY_REASON_SEEK && !isApplyingRemoteSeek) {
                    val posMs = newPosition.positionMs.coerceAtLeast(0L)
                    activePositionMs = posMs
                    persistCurrentPosition(played = false, triggerSync = true)
                    pushWidgetUpdate()
                }
            }

            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                val prevEpId = activeEpisodeId
                val prevPos = activePositionMs
                val prevDur = activeDurationMs
                val epId = mediaItem?.mediaId?.let(AutoBrowseTree::extractEpisodeId)

                // Record play_stop for previous episode if transitioning while playing
                if (wasActivelyPlaying && prevEpId != null && prevEpId != epId) {
                    val src = detectPlaybackSource()
                    repository.recordActivityEvent(
                        episodeId = prevEpId,
                        eventType = "play_stop",
                        positionSec = prevPos.coerceAtLeast(0L) / 1000.0,
                        source = src
                    )
                    if (epId != null && player.isPlaying) {
                        lastRecordedEpisodeId = epId
                        repository.recordActivityEvent(
                            episodeId = epId,
                            eventType = "play_start",
                            positionSec = player.currentPosition.coerceAtLeast(0L) / 1000.0,
                            source = src
                        )
                    } else {
                        wasActivelyPlaying = false
                    }
                }

                // If switching away from an episode within 3 minutes of its end, mark it played
                if (prevEpId != null && prevEpId != epId && prevDur > 0L) {
                    val nearEnd = prevPos >= prevDur / 2L && (prevDur - prevPos) <= 180_000L
                    serviceScope.launch {
                        repository.savePlaybackProgress(
                            episodeId = prevEpId,
                            positionSec = (if (nearEnd) prevDur else prevPos) / 1000.0,
                            durationSec = prevDur / 1000.0,
                            played = nearEnd,
                            triggerSync = true
                        )
                    }
                }

                activeEpisodeId = epId
                activePositionMs = 0L
                activeDurationMs = 0L
                adSkipper.resetForEpisode(epId)
                observeRemotePositionForEpisode(epId)
                pushWidgetUpdate()
            }
        })

        setListener(object : Listener {
            override fun onForegroundServiceStartNotAllowedException() {
                Log.w(TAG, "Foreground service start not allowed from background")
                pushWidgetUpdate(forcePlaying = false)
            }
        })

        // Apply saved playback speed
        serviceScope.launch {
            val prefs = repository.prefs.getPrefs()
            player.setPlaybackSpeed(prefs.playbackSpeed)
        }

        val sessionActivityIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP
            },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val customButtons = buildCustomButtons()
        val session = MediaLibrarySession.Builder(this, player, LibraryCallback())
            .setSessionActivity(sessionActivityIntent)
            .setCustomLayout(customButtons)
            .build()
        mediaLibrarySession = session
        addSession(session)

        startPlaybackMonitorLoop()
    }

    private suspend fun loadResumableEpisode(): Pair<MediaItem, Long>? {
        val details = repository.dao.getInProgressEpisodes().firstOrNull()
            ?: repository.dao.getQueueEpisodes().firstOrNull()
            ?: return null
        val session = repository.prefs.getSession()
        val epId = details.episode.id
        val streamUrl = session?.let {
            "${it.serverUrl.trimEnd('/')}/api/v1/episodes/$epId/stream?token=${android.net.Uri.encode(it.token)}"
        }
        val item = AutoBrowseTree.episodeItem(details, streamUrl)
        val resumeMs = (details.resumePositionSec * 1000.0).toLong().coerceAtLeast(0L)
        return item to resumeMs
    }

    private suspend fun handleWidgetPlayPause() {
        lastTriggerSource = "widget"
        lastTriggerSourceAtMs = SystemClock.elapsedRealtime()
        if (player.currentMediaItem != null) {
            if (player.isPlaying) {
                player.pause()
            } else {
                if (player.playbackState == Player.STATE_IDLE) {
                    player.prepare()
                }
                player.play()
            }
            pushWidgetUpdate()
            return
        }
        // Cold start from widget: resume latest in-progress episode or top of Up Next
        val (item, resumeMs) = loadResumableEpisode() ?: return
        player.setMediaItem(item)
        player.prepare()
        if (resumeMs > 2000L) {
            player.seekTo(resumeMs)
        }
        player.play()
        pushWidgetUpdate(forcePlaying = true)
    }

    private fun pushWidgetUpdate(forcePlaying: Boolean? = null) {
        if (!FoonpodWidgetUpdater.hasWidgets(this)) return
        val item = player.currentMediaItem
        if (item == null) {
            FoonpodWidgetUpdater.refreshFromDb(this)
            return
        }
        val meta = item.mediaMetadata
        val durMs = player.duration.takeIf { it > 0L && it != C.TIME_UNSET } ?: activeDurationMs
        val posMs = player.currentPosition.coerceAtLeast(0L)
        FoonpodWidgetUpdater.update(
            this,
            WidgetPlaybackState(
                episodeTitle = meta.title?.toString().orEmpty(),
                podcastTitle = meta.artist?.toString()?.ifBlank { meta.albumTitle?.toString().orEmpty() }.orEmpty(),
                artworkUrl = meta.artworkUri?.toString().orEmpty(),
                positionMs = posMs,
                durationMs = durMs,
                isPlaying = forcePlaying ?: player.isPlaying
            )
        )
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? =
        mediaLibrarySession

    override fun onTaskRemoved(rootIntent: Intent?) {
        persistCurrentPositionDetached(played = false)
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        persistCurrentPositionDetached(played = false)
        pushWidgetUpdate(forcePlaying = false)
        mediaLibrarySession?.let { session ->
            removeSession(session)
            session.release()
        }
        mediaLibrarySession = null
        clearListener()
        player.release()
        serviceScope.cancel()
        super.onDestroy()
    }

    private fun buildCustomButtons(): ImmutableList<CommandButton> = ImmutableList.of(
        CommandButton.Builder()
            .setDisplayName("Back 15s")
            .setIconResId(R.drawable.ic_replay_15)
            .setSessionCommand(cmdRewind15)
            .build(),
        CommandButton.Builder()
            .setDisplayName("Forward 30s")
            .setIconResId(R.drawable.ic_forward_30)
            .setSessionCommand(cmdForward30)
            .build(),
        CommandButton.Builder()
            .setDisplayName("Speed")
            .setIconResId(R.drawable.ic_speed)
            .setSessionCommand(cmdCycleSpeed)
            .build()
    )

    private fun startPlaybackMonitorLoop() {
        serviceScope.launch {
            var ticks = 0
            while (isActive) {
                delay(500L)
                try {
                    if (!player.isPlaying) continue
                    val epId = currentEpisodeId() ?: continue
                    activeEpisodeId = epId
                    activePositionMs = player.currentPosition.coerceAtLeast(0L)
                    val dur = player.duration
                    if (dur > 0L && dur != C.TIME_UNSET) {
                        activeDurationMs = dur
                    }

                    // Check ad-segment auto-skip
                    val prefs = repository.prefs.getPrefs()
                    if (prefs.autoSkipAds) {
                        val segments = repository.dao.getSegmentsForEpisode(epId)
                        val targetMs = adSkipper.findSkipTargetMs(
                            episodeId = epId,
                            positionMs = player.currentPosition,
                            segments = segments,
                            autoSkipEnabled = true,
                            skipHostRead = prefs.skipHostRead,
                            skipInsertedAd = prefs.skipInsertedAd,
                            skipSelfSponsor = prefs.skipSelfSponsor
                        )
                        if (targetMs != null) {
                            player.seekTo(targetMs)
                            if (prefs.adSkipSound) {
                                AdSkipSoundPlayer.play()
                            }
                            pushWidgetUpdate()
                        }
                    }

                    // Update widget every 5s, persist to Room every 15s, and push to server every 30s while playing
                    ticks++
                    if (ticks % 10 == 0) {
                        pushWidgetUpdate()
                    }
                    if (ticks % 30 == 0) {
                        val shouldPush = (ticks % 60 == 0)
                        if (ticks >= 60) ticks = 0
                        persistCurrentPosition(played = false, triggerSync = shouldPush)
                    }
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    Log.w(TAG, "Playback monitor tick failed", e)
                }
            }
        }
    }

    private fun currentEpisodeId(): String? =
        player.currentMediaItem?.mediaId?.let(AutoBrowseTree::extractEpisodeId)

    private fun detectPlaybackSource(): String {
        val trigger = lastTriggerSource
        if (trigger != null && (SystemClock.elapsedRealtime() - lastTriggerSourceAtMs) < 5_000L) {
            lastTriggerSource = null
            return trigger
        }
        val controllers = mediaLibrarySession?.connectedControllers.orEmpty()
        if (controllers.any { it.packageName.contains("gearhead", ignoreCase = true) }) {
            return "android_auto"
        }
        val audioManager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        if (audioManager != null) {
            val outputs = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
            val hasBt = outputs.any { dev ->
                dev.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                    dev.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                    (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                        (dev.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
                            dev.type == AudioDeviceInfo.TYPE_BLE_SPEAKER))
            }
            if (hasBt) return "bluetooth"
        }
        return "app"
    }

    private fun observeRemotePositionForEpisode(episodeId: String?) {
        remoteStateObserverJob?.cancel()
        lastLocalUpdatedAt = ""
        if (episodeId == null) return
        remoteStateObserverJob = serviceScope.launch {
            val initial = repository.dao.getPlaybackState(episodeId)
            if (initial != null && lastLocalUpdatedAt.isEmpty()) {
                lastLocalUpdatedAt = initial.updatedAt
            }
            repository.dao.observePlaybackState(episodeId).collect { state ->
                if (state == null || player.isPlaying) return@collect
                if (currentEpisodeId() != episodeId) return@collect
                val remoteInstant = runCatching { Instant.parse(state.updatedAt) }.getOrNull() ?: return@collect
                val localInstant = runCatching { Instant.parse(lastLocalUpdatedAt) }.getOrNull()
                if (localInstant == null || remoteInstant.isAfter(localInstant)) {
                    lastLocalUpdatedAt = state.updatedAt
                    val targetMs = if (state.played) 0L else (state.positionSec * 1000.0).toLong()
                    if (abs(player.currentPosition - targetMs) > 1500L) {
                        isApplyingRemoteSeek = true
                        try {
                            player.seekTo(targetMs)
                            activePositionMs = targetMs
                        } finally {
                            isApplyingRemoteSeek = false
                        }
                        pushWidgetUpdate()
                    }
                }
            }
        }
    }

    private fun persistCurrentPosition(played: Boolean, triggerSync: Boolean) {
        val epId = currentEpisodeId() ?: return
        val durMs = player.duration.takeIf { it > 0 && it != C.TIME_UNSET } ?: activeDurationMs
        val posMs = if (played && durMs > 0) durMs else player.currentPosition.coerceAtLeast(0L)
        val now = Instant.now().toString()
        lastLocalUpdatedAt = now
        serviceScope.launch {
            repository.savePlaybackProgress(
                episodeId = epId,
                positionSec = posMs / 1000.0,
                durationSec = durMs / 1000.0,
                played = played,
                triggerSync = triggerSync,
                updatedAt = now
            )
        }
    }

    private fun persistCurrentPositionDetached(played: Boolean) {
        val currentEpId = currentEpisodeId()
        val epId = currentEpId ?: activeEpisodeId ?: return
        val durMs = player.duration.takeIf { it > 0 && it != C.TIME_UNSET } ?: activeDurationMs
        val rawPos = if (currentEpId != null) player.currentPosition.coerceAtLeast(0L) else activePositionMs
        val posMs = if (played && durMs > 0) durMs else rawPos
        val now = Instant.now().toString()
        lastLocalUpdatedAt = now
        repository.savePlaybackProgressDetached(
            episodeId = epId,
            positionSec = posMs / 1000.0,
            durationSec = durMs / 1000.0,
            played = played,
            updatedAt = now
        )
    }

    private inner class LibraryCallback : MediaLibrarySession.Callback {
        override fun onConnect(
            session: MediaSession,
            controller: MediaSession.ControllerInfo
        ): MediaSession.ConnectionResult {
            val sessionCommands = MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS
                .buildUpon()
                .add(cmdRewind15)
                .add(cmdForward30)
                .add(cmdCycleSpeed)
                .add(cmdWidgetPlayPause)
                .build()
            return MediaSession.ConnectionResult.AcceptedResultBuilder(session)
                .setAvailableSessionCommands(sessionCommands)
                .build()
        }

        override fun onCustomCommand(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
            customCommand: SessionCommand,
            args: Bundle
        ): ListenableFuture<SessionResult> {
            when (customCommand.customAction) {
                ACTION_WIDGET_PLAY_PAUSE -> {
                    return serviceScope.future {
                        handleWidgetPlayPause()
                        SessionResult(SessionResult.RESULT_SUCCESS)
                    }
                }
                ACTION_REWIND_15 -> {
                    if (player.currentMediaItem != null) {
                        player.seekTo((player.currentPosition - 15_000L).coerceAtLeast(0L))
                        persistCurrentPosition(played = false, triggerSync = true)
                        pushWidgetUpdate()
                    }
                }
                ACTION_FORWARD_30 -> {
                    if (player.currentMediaItem != null) {
                        val maxDur = player.duration.takeIf { it > 0 && it != C.TIME_UNSET } ?: Long.MAX_VALUE
                        player.seekTo((player.currentPosition + 30_000L).coerceAtMost(maxDur))
                        persistCurrentPosition(played = false, triggerSync = true)
                        pushWidgetUpdate()
                    }
                }
                ACTION_CYCLE_SPEED -> {
                    val speeds = listOf(1.0f, 1.25f, 1.5f, 1.75f, 2.0f)
                    val cur = player.playbackParameters.speed
                    val next = speeds.firstOrNull { it > cur + 0.05f } ?: speeds.first()
                    player.setPlaybackSpeed(next)
                    serviceScope.launch { repository.prefs.setPlaybackSpeed(next) }
                }
            }
            return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
        }

        override fun onPlaybackResumption(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo
        ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> = serviceScope.future {
            val (item, resumeMs) = loadResumableEpisode()
                ?: throw UnsupportedOperationException("No resumable episode available")
            MediaSession.MediaItemsWithStartPosition(
                listOf(item),
                0,
                if (resumeMs > 2000L) resumeMs else 0L
            )
        }

        override fun onGetLibraryRoot(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            params: LibraryParams?
        ): ListenableFuture<LibraryResult<MediaItem>> =
            Futures.immediateFuture(LibraryResult.ofItem(AutoBrowseTree.rootItem(), params))

        override fun onGetChildren(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            parentId: String,
            page: Int,
            pageSize: Int,
            params: LibraryParams?
        ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> = serviceScope.future {
            val items: List<MediaItem> = when {
                parentId == AutoBrowseTree.ROOT_ID -> AutoBrowseTree.topLevelTabs()
                parentId == AutoBrowseTree.TAB_QUEUE ->
                    repository.dao.getQueueEpisodes().map(AutoBrowseTree::episodeItem)
                parentId == AutoBrowseTree.TAB_IN_PROGRESS ->
                    repository.dao.getInProgressEpisodes().map(AutoBrowseTree::episodeItem)
                parentId == AutoBrowseTree.TAB_SUBSCRIPTIONS ->
                    repository.dao.getSubscribedPodcasts().map(AutoBrowseTree::podcastItem)
                parentId == AutoBrowseTree.TAB_DOWNLOADS ->
                    repository.dao.getDownloadedEpisodes().map(AutoBrowseTree::episodeItem)
                parentId.startsWith(AutoBrowseTree.PODCAST_PREFIX) -> {
                    val podcastId = AutoBrowseTree.extractPodcastId(parentId)
                    repository.dao.getPodcastEpisodes(podcastId).map(AutoBrowseTree::episodeItem)
                }
                else -> emptyList()
            }
            LibraryResult.ofItemList(ImmutableList.copyOf(items), params)
        }

        override fun onGetItem(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            mediaId: String
        ): ListenableFuture<LibraryResult<MediaItem>> = serviceScope.future {
            val item = when {
                mediaId.startsWith(AutoBrowseTree.EPISODE_PREFIX) -> {
                    val epId = AutoBrowseTree.extractEpisodeId(mediaId)
                    repository.dao.getEpisodeWithDetails(epId)?.let(AutoBrowseTree::episodeItem)
                }
                mediaId.startsWith(AutoBrowseTree.PODCAST_PREFIX) -> {
                    val podId = AutoBrowseTree.extractPodcastId(mediaId)
                    repository.dao.getPodcast(podId)?.let(AutoBrowseTree::podcastItem)
                }
                else -> null
            }
            if (item != null) LibraryResult.ofItem(item, null)
            else LibraryResult.ofError(LibraryResult.RESULT_ERROR_BAD_VALUE)
        }

        override fun onAddMediaItems(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo,
            mediaItems: MutableList<MediaItem>
        ): ListenableFuture<List<MediaItem>> = serviceScope.future {
            val session = repository.prefs.getSession()
            val resolved = mediaItems.mapNotNull { req ->
                val epId = AutoBrowseTree.extractEpisodeId(req.mediaId)
                val details = repository.dao.getEpisodeWithDetails(epId) ?: return@mapNotNull null
                val streamUrl = session?.let {
                    "${it.serverUrl.trimEnd('/')}/api/v1/episodes/$epId/stream?token=${android.net.Uri.encode(it.token)}"
                }
                AutoBrowseTree.episodeItem(details, streamUrl)
            }
            // Schedule resume seek for the first item if it has saved progress
            resolved.firstOrNull()?.let { first ->
                val epId = AutoBrowseTree.extractEpisodeId(first.mediaId)
                val details = repository.dao.getEpisodeWithDetails(epId)
                val resumeMs = ((details?.resumePositionSec ?: 0.0) * 1000.0).toLong()
                if (resumeMs > 2000L) {
                    serviceScope.launch {
                        delay(250L)
                        if (currentEpisodeId() == epId && player.currentPosition < 2000L) {
                            player.seekTo(resumeMs)
                        }
                    }
                }
            }
            resolved
        }

        override fun onSearch(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            query: String,
            params: LibraryParams?
        ): ListenableFuture<LibraryResult<Void>> = serviceScope.future {
            val matches = repository.dao.searchLocalEpisodes(query)
            session.notifySearchResultChanged(browser, query, matches.size, params)
            LibraryResult.ofVoid(params)
        }

        override fun onGetSearchResult(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            query: String,
            page: Int,
            pageSize: Int,
            params: LibraryParams?
        ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> = serviceScope.future {
            val matches = repository.dao.searchLocalEpisodes(query).map(AutoBrowseTree::episodeItem)
            LibraryResult.ofItemList(ImmutableList.copyOf(matches), params)
        }
    }

    companion object {
        private const val TAG = "FoonpodMediaService"
        const val ACTION_REWIND_15 = "dev.foonly.foonpod.REWIND_15"
        const val ACTION_FORWARD_30 = "dev.foonly.foonpod.FORWARD_30"
        const val ACTION_CYCLE_SPEED = "dev.foonly.foonpod.CYCLE_SPEED"
        const val ACTION_WIDGET_PLAY_PAUSE = "dev.foonly.foonpod.WIDGET_PLAY_PAUSE"
    }
}
