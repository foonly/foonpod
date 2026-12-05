package dev.foonly.foonpod.playback

import android.content.ComponentName
import android.content.Context
import android.os.Bundle
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionToken
import dev.foonly.foonpod.data.local.EpisodeWithDetails
import com.google.common.util.concurrent.MoreExecutors
import kotlinx.coroutines.CoroutineScope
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
    private var controller: MediaController? = null
    private val _state = MutableStateFlow(NowPlayingState())
    val state: StateFlow<NowPlayingState> = _state.asStateFlow()

    fun connect() {
        val token = SessionToken(context, ComponentName(context, FoonpodMediaLibraryService::class.java))
        val future = MediaController.Builder(context, token).buildAsync()
        future.addListener(
            {
                runCatching {
                    val ctrl = future.get()
                    controller = ctrl
                    ctrl.addListener(object : Player.Listener {
                        override fun onEvents(player: Player, events: Player.Events) {
                            snapshot(player)
                        }
                    })
                    snapshot(ctrl)
                    startPolling()
                }
            },
            MoreExecutors.directExecutor()
        )
    }

    fun release() {
        controller?.release()
        controller = null
    }

    fun playEpisode(details: EpisodeWithDetails, startAtSec: Double? = null) {
        val ctrl = controller ?: return
        val item = AutoBrowseTree.episodeItem(details)
        ctrl.setMediaItem(item)
        ctrl.prepare()
        val resumeMs = ((startAtSec ?: details.resumePositionSec) * 1000.0).toLong()
        if (resumeMs > 1000L) {
            ctrl.seekTo(resumeMs)
        }
        ctrl.play()
    }

    fun togglePlayPause() {
        val ctrl = controller ?: return
        if (ctrl.isPlaying) ctrl.pause() else ctrl.play()
    }

    fun rewind15() {
        controller?.sendCustomCommand(
            SessionCommand(FoonpodMediaLibraryService.ACTION_REWIND_15, Bundle.EMPTY),
            Bundle.EMPTY
        )
    }

    fun forward30() {
        controller?.sendCustomCommand(
            SessionCommand(FoonpodMediaLibraryService.ACTION_FORWARD_30, Bundle.EMPTY),
            Bundle.EMPTY
        )
    }

    fun cycleSpeed() {
        controller?.sendCustomCommand(
            SessionCommand(FoonpodMediaLibraryService.ACTION_CYCLE_SPEED, Bundle.EMPTY),
            Bundle.EMPTY
        )
    }

    fun seekTo(ms: Long) {
        controller?.seekTo(ms.coerceAtLeast(0L))
    }

    private fun startPolling() {
        scope.launch {
            while (isActive) {
                delay(500L)
                controller?.let { if (it.isPlaying) snapshot(it) }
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
