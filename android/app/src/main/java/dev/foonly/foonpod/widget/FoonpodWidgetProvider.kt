package dev.foonly.foonpod.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.drawable.BitmapDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import androidx.media3.session.MediaController
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionToken
import coil.Coil
import coil.request.ImageRequest
import coil.request.SuccessResult
import com.google.common.util.concurrent.ListenableFuture
import dev.foonly.foonpod.FoonpodApp
import dev.foonly.foonpod.MainActivity
import dev.foonly.foonpod.R
import dev.foonly.foonpod.playback.FoonpodMediaLibraryService
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicBoolean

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
        val sessionAction = when (intent.action) {
            ACTION_PLAY_PAUSE -> FoonpodMediaLibraryService.ACTION_WIDGET_PLAY_PAUSE
            ACTION_REWIND_15 -> FoonpodMediaLibraryService.ACTION_REWIND_15
            ACTION_FORWARD_30 -> FoonpodMediaLibraryService.ACTION_FORWARD_30
            else -> return
        }
        val appCtx = context.applicationContext
        val pendingResult = goAsync()
        dispatchToMediaService(appCtx, sessionAction, pendingResult)
    }

    private fun dispatchToMediaService(
        appCtx: Context,
        sessionAction: String,
        pendingResult: PendingResult
    ) {
        val mainHandler = Handler(Looper.getMainLooper())
        val mainExecutor = ContextCompat.getMainExecutor(appCtx)
        val finished = AtomicBoolean(false)
        var controllerFuture: ListenableFuture<MediaController>? = null

        fun finishOnce() {
            if (!finished.compareAndSet(false, true)) return
            mainHandler.removeCallbacksAndMessages(null)
            controllerFuture?.let { future ->
                runCatching { MediaController.releaseFuture(future) }
            }
            controllerFuture = null
            runCatching { pendingResult.finish() }
        }

        // Safety timeout so BroadcastReceiver never hits the 10s ANR window
        mainHandler.postDelayed({ finishOnce() }, 6_000L)

        try {
            val token = SessionToken(
                appCtx,
                ComponentName(appCtx, FoonpodMediaLibraryService::class.java)
            )
            val future = MediaController.Builder(appCtx, token).buildAsync()
            controllerFuture = future
            future.addListener({
                if (finished.get()) return@addListener
                val controller = try {
                    future.get()
                } catch (e: Exception) {
                    Log.w(TAG, "Failed to connect MediaController from widget", e)
                    finishOnce()
                    return@addListener
                }
                val cmdFuture = controller.sendCustomCommand(
                    SessionCommand(sessionAction, Bundle.EMPTY),
                    Bundle.EMPTY
                )
                cmdFuture.addListener({
                    // If playback just started, keep the controller bound briefly so
                    // Media3's MediaNotificationManager finishes promoting to foreground
                    // before this temporary client unbinds.
                    val needsHandoff = sessionAction == FoonpodMediaLibraryService.ACTION_WIDGET_PLAY_PAUSE &&
                        controller.playWhenReady
                    if (needsHandoff) {
                        mainHandler.postDelayed({ finishOnce() }, 500L)
                    } else {
                        finishOnce()
                    }
                }, mainExecutor)
            }, mainExecutor)
        } catch (e: Exception) {
            Log.w(TAG, "Widget command dispatch failed", e)
            finishOnce()
        }
    }

    companion object {
        private const val TAG = "FoonpodWidgetProvider"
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
    private val exceptionHandler = CoroutineExceptionHandler { _, throwable ->
        Log.w("FoonpodWidgetUpdater", "Widget update failed", throwable)
    }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO + exceptionHandler)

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
            val loader = Coil.imageLoader(context)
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
