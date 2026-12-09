package dev.foonly.foonpod.playback

import android.content.ComponentName
import android.content.Context
import android.os.Bundle
import androidx.core.content.ContextCompat
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import dev.foonly.foonpod.data.local.EpisodeWithDetails
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

data class NowPlayingState(
    val episodeId: String? = null,
    val title: String = "",
    val subtitle: String = "",
    val artworkUrl: String = "",
    val isPlaying: Boolean = false,
    val positionMs: Long = 0L,
    val durationMs: Long = 0L,
    val speed: Float = 1.0f
)

class PlayerControllerBridge(
    private val context: Context,
    private val scope: CoroutineScope
) {
    private var controllerFuture: ListenableFuture<MediaController>? = null
    private var controller: MediaController? = null
    private var pollingJob: Job? = null
    private var released: Boolean = false
    private val pendingActions = mutableListOf<(MediaController) -> Unit>()
    private val _state = MutableStateFlow(NowPlayingState())
    val state: StateFlow<NowPlayingState> = _state.asStateFlow()

    fun connect() {
        if (released) return
        if (controller?.isConnected == true || controllerFuture != null) return
        val appCtx = context.applicationContext
        val token = SessionToken(appCtx, ComponentName(appCtx, FoonpodMediaLibraryService::class.java))
        val future = MediaController.Builder(appCtx, token)
            .setListener(object : MediaController.Listener {
                override fun onDisconnected(controller: MediaController) {
                    if (this@PlayerControllerBridge.controller === controller) {
                        this@PlayerControllerBridge.controller = null
                    }
                    controllerFuture = null
                    pollingJob?.cancel()
                    pollingJob = null
                }
            })
            .buildAsync()
        controllerFuture = future
        future.addListener(
            {
                if (released) {
                    runCatching { MediaController.releaseFuture(future) }
                    return@addListener
                }
                val ctrl = runCatching { future.get() }.getOrNull()
                if (ctrl == null) {
                    if (controllerFuture === future) controllerFuture = null
                    pendingActions.clear()
                    return@addListener
                }
                controller = ctrl
                ctrl.addListener(object : Player.Listener {
                    override fun onEvents(player: Player, events: Player.Events) {
                        snapshot(player)
                    }
                })
                snapshot(ctrl)
                startPolling()
                if (pendingActions.isNotEmpty()) {
                    val queued = pendingActions.toList()
                    pendingActions.clear()
                    queued.forEach { action -> runCatching { action(ctrl) } }
                }
            },
            ContextCompat.getMainExecutor(appCtx)
        )
    }

    fun release() {
        released = true
        pendingActions.clear()
        pollingJob?.cancel()
        pollingJob = null
        controllerFuture?.let { future ->
            runCatching { MediaController.releaseFuture(future) }
        }
        controllerFuture = null
        controller = null
    }

    private fun withController(action: (MediaController) -> Unit) {
        val ctrl = controller
        if (ctrl != null && ctrl.isConnected) {
            action(ctrl)
            return
        }
        if (released) return
        pendingActions.add(action)
        connect()
    }

    fun playEpisode(details: EpisodeWithDetails, startAtSec: Double? = null) {
        withController { ctrl ->
            val item = AutoBrowseTree.episodeItem(details)
            ctrl.setMediaItem(item)
            ctrl.prepare()
            val resumeMs = ((startAtSec ?: details.resumePositionSec) * 1000.0).toLong()
            if (resumeMs > 1000L) {
                ctrl.seekTo(resumeMs)
            }
            ctrl.play()
        }
    }

    fun togglePlayPause() {
        withController { ctrl ->
            if (ctrl.isPlaying) {
                ctrl.pause()
            } else {
                if (ctrl.playbackState == Player.STATE_IDLE && ctrl.currentMediaItem != null) {
                    ctrl.prepare()
                }
                ctrl.play()
            }
        }
    }

    fun rewind15() {
        withController { ctrl ->
            ctrl.sendCustomCommand(
                SessionCommand(FoonpodMediaLibraryService.ACTION_REWIND_15, Bundle.EMPTY),
                Bundle.EMPTY
            )
        }
    }

    fun forward30() {
        withController { ctrl ->
            ctrl.sendCustomCommand(
                SessionCommand(FoonpodMediaLibraryService.ACTION_FORWARD_30, Bundle.EMPTY),
                Bundle.EMPTY
            )
        }
    }

    fun cycleSpeed() {
        withController { ctrl ->
            ctrl.sendCustomCommand(
                SessionCommand(FoonpodMediaLibraryService.ACTION_CYCLE_SPEED, Bundle.EMPTY),
                Bundle.EMPTY
            )
        }
    }

    fun seekTo(ms: Long) {
        withController { ctrl ->
            ctrl.seekTo(ms.coerceAtLeast(0L))
        }
    }

    private fun startPolling() {
        pollingJob?.cancel()
        pollingJob = scope.launch {
            while (isActive) {
                delay(500L)
                controller?.let { if (it.isConnected && it.isPlaying) snapshot(it) }
            }
        }
    }

    private fun snapshot(player: Player) {
        val item: MediaItem? = player.currentMediaItem
        val meta = item?.mediaMetadata
        val dur = player.duration.takeIf { it > 0 && it != C.TIME_UNSET } ?: 0L
        _state.value = NowPlayingState(
            episodeId = item?.mediaId?.let(AutoBrowseTree::extractEpisodeId),
            title = meta?.title?.toString().orEmpty(),
            subtitle = meta?.artist?.toString().orEmpty(),
            artworkUrl = meta?.artworkUri?.toString().orEmpty(),
            isPlaying = player.isPlaying,
            positionMs = player.currentPosition.coerceAtLeast(0L),
            durationMs = dur,
            speed = player.playbackParameters.speed
        )
    }
}
