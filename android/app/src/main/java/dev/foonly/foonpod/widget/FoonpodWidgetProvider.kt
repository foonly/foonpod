package dev.foonly.foonpod.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.drawable.BitmapDrawable
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import coil.ImageLoader
import coil.request.ImageRequest
import coil.request.SuccessResult
import dev.foonly.foonpod.FoonpodApp
import dev.foonly.foonpod.MainActivity
import dev.foonly.foonpod.R
import dev.foonly.foonpod.playback.FoonpodMediaLibraryService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

class FoonpodWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        FoonpodWidgetUpdater.refreshFromDb(context.applicationContext)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            ACTION_PLAY_PAUSE,
            ACTION_REWIND_15,
            ACTION_FORWARD_30 -> {
                val svcIntent = Intent(context, FoonpodMediaLibraryService::class.java).apply {
                    action = intent.action
                }
                if (intent.action == ACTION_PLAY_PAUSE) {
                    ContextCompat.startForegroundService(context, svcIntent)
                } else {
                    try {
                        context.startService(svcIntent)
                    } catch (_: IllegalStateException) {
                        ContextCompat.startForegroundService(context, svcIntent)
                    }
                }
            }
        }
    }

    companion object {
        const val ACTION_PLAY_PAUSE = "dev.foonly.foonpod.widget.PLAY_PAUSE"
        const val ACTION_REWIND_15 = "dev.foonly.foonpod.widget.REWIND_15"
        const val ACTION_FORWARD_30 = "dev.foonly.foonpod.widget.FORWARD_30"
    }
}

data class WidgetPlaybackState(
    val episodeTitle: String,
    val podcastTitle: String,
    val artworkUrl: String,
    val positionMs: Long,
    val durationMs: Long,
    val isPlaying: Boolean
)

object FoonpodWidgetUpdater {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    @Volatile
    private var cachedArtUrl: String = ""

    @Volatile
    private var cachedArtBitmap: Bitmap? = null

    fun hasWidgets(context: Context): Boolean {
        val mgr = AppWidgetManager.getInstance(context)
        val ids = mgr.getAppWidgetIds(ComponentName(context, FoonpodWidgetProvider::class.java))
        return ids.isNotEmpty()
    }

    fun update(context: Context, state: WidgetPlaybackState) {
        val appCtx = context.applicationContext
        if (!hasWidgets(appCtx)) return

        scope.launch {
            val bitmap = loadArtworkBitmap(appCtx, state.artworkUrl)
            applyRemoteViews(appCtx, state, bitmap)
        }
    }

    fun refreshFromDb(context: Context) {
        val appCtx = context.applicationContext
        if (!hasWidgets(appCtx)) return

        scope.launch {
            val repo = (appCtx as? FoonpodApp)?.repository ?: return@launch
            val ep = repo.dao.getInProgressEpisodes().firstOrNull()
                ?: repo.dao.getQueueEpisodes().firstOrNull()
            if (ep == null) {
                applyRemoteViews(
                    appCtx,
                    WidgetPlaybackState(
                        episodeTitle = "Foonpod",
                        podcastTitle = "Open app to pick an episode",
                        artworkUrl = "",
                        positionMs = 0L,
                        durationMs = 0L,
                        isPlaying = false
                    ),
                    null
                )
                return@launch
            }
            val artUrl = ep.episode.imageUrl.ifBlank { ep.podcastImageUrl.orEmpty() }
            val state = WidgetPlaybackState(
                episodeTitle = ep.episode.title,
                podcastTitle = ep.podcastTitle.orEmpty(),
                artworkUrl = artUrl,
                positionMs = ((ep.resumePositionSec ?: 0.0) * 1000.0).toLong().coerceAtLeast(0L),
                durationMs = (ep.episode.durationSec * 1000.0).toLong().coerceAtLeast(0L),
                isPlaying = false
            )
            val bitmap = loadArtworkBitmap(appCtx, artUrl)
            applyRemoteViews(appCtx, state, bitmap)
        }
    }

    private suspend fun loadArtworkBitmap(context: Context, url: String): Bitmap? {
        if (url.isBlank()) return null
        if (url == cachedArtUrl && cachedArtBitmap != null && !cachedArtBitmap!!.isRecycled) {
            return cachedArtBitmap
        }
        return try {
            val loader = ImageLoader(context)
            val req = ImageRequest.Builder(context)
                .data(url)
                .size(512, 256)
                .allowHardware(false)
                .build()
            val result = loader.execute(req)
            val bmp = (result as? SuccessResult)?.drawable?.let { (it as? BitmapDrawable)?.bitmap }
            if (bmp != null) {
                cachedArtUrl = url
                cachedArtBitmap = bmp
            }
            bmp
        } catch (_: Exception) {
            null
        }
    }

    private fun applyRemoteViews(
        context: Context,
        state: WidgetPlaybackState,
        artwork: Bitmap?
    ) {
        val mgr = AppWidgetManager.getInstance(context)
        val component = ComponentName(context, FoonpodWidgetProvider::class.java)
        val ids = mgr.getAppWidgetIds(component)
        if (ids.isEmpty()) return

        val views = RemoteViews(context.packageName, R.layout.widget_player)
        views.setTextViewText(R.id.widget_episode_title, state.episodeTitle.ifBlank { "Foonpod" })
        views.setTextViewText(R.id.widget_podcast_title, state.podcastTitle)
        views.setTextViewText(
            R.id.widget_time,
            if (state.durationMs > 0L) {
                "${formatTime(state.positionMs)} / ${formatTime(state.durationMs)}"
            } else {
                formatTime(state.positionMs)
            }
        )

        val progress = if (state.durationMs > 0L) {
            ((state.positionMs.coerceIn(0L, state.durationMs) * 1000L) / state.durationMs).toInt()
        } else {
            0
        }
        views.setProgressBar(R.id.widget_progress, 1000, progress, false)

        views.setImageViewResource(
            R.id.widget_btn_play_pause,
            if (state.isPlaying) R.drawable.ic_pause else R.drawable.ic_play
        )

        if (artwork != null && !artwork.isRecycled) {
            views.setImageViewBitmap(R.id.widget_artwork_bg, artwork)
        } else {
            views.setImageViewResource(R.id.widget_artwork_bg, R.drawable.widget_bg)
        }

        // Tap info area to open Foonpod
        val openAppIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK
        }
        val openPending = PendingIntent.getActivity(
            context,
            100,
            openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        views.setOnClickPendingIntent(R.id.widget_info_container, openPending)

        views.setOnClickPendingIntent(
            R.id.widget_btn_rewind,
            broadcastActionPendingIntent(context, FoonpodWidgetProvider.ACTION_REWIND_15, 101)
        )
        views.setOnClickPendingIntent(
            R.id.widget_btn_play_pause,
            broadcastActionPendingIntent(context, FoonpodWidgetProvider.ACTION_PLAY_PAUSE, 102)
        )
        views.setOnClickPendingIntent(
            R.id.widget_btn_forward,
            broadcastActionPendingIntent(context, FoonpodWidgetProvider.ACTION_FORWARD_30, 103)
        )

        mgr.updateAppWidget(ids, views)
    }

    private fun broadcastActionPendingIntent(
        context: Context,
        action: String,
        requestCode: Int
    ): PendingIntent {
        val intent = Intent(context, FoonpodWidgetProvider::class.java).apply {
            this.action = action
        }
        return PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun formatTime(ms: Long): String {
        val totalSec = (ms / 1000L).coerceAtLeast(0L)
        val hours = totalSec / 3600L
        val mins = (totalSec % 3600L) / 60L
        val secs = totalSec % 60L
        return if (hours > 0L) {
            String.format("%d:%02d:%02d", hours, mins, secs)
        } else {
            String.format("%d:%02d", mins, secs)
        }
    }
}
