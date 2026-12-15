package dev.foonly.foonpod.playback

import android.net.Uri
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import dev.foonly.foonpod.data.local.EpisodeWithDetails
import dev.foonly.foonpod.data.local.PodcastEntity
import java.io.File

object AutoBrowseTree {
    const val ROOT_ID = "foonpod_root"
    const val TAB_QUEUE = "tab_queue"
    const val TAB_IN_PROGRESS = "tab_in_progress"
    const val TAB_SUBSCRIPTIONS = "tab_subscriptions"
    const val TAB_DOWNLOADS = "tab_downloads"
    const val PODCAST_PREFIX = "podcast:"
    const val EPISODE_PREFIX = "episode:"

    fun rootItem(): MediaItem =
        browsableItem(ROOT_ID, "Foonpod", null, MediaMetadata.MEDIA_TYPE_FOLDER_MIXED)

    fun topLevelTabs(): List<MediaItem> = listOf(
        browsableItem(TAB_QUEUE, "Up Next", "Synced queue", MediaMetadata.MEDIA_TYPE_FOLDER_PLAYLISTS),
        browsableItem(TAB_IN_PROGRESS, "Continue", "Resume listening", MediaMetadata.MEDIA_TYPE_FOLDER_PLAYLISTS),
        browsableItem(TAB_SUBSCRIPTIONS, "Library", "Subscribed podcasts", MediaMetadata.MEDIA_TYPE_FOLDER_PODCASTS),
        browsableItem(TAB_DOWNLOADS, "Downloaded", "Offline ready", MediaMetadata.MEDIA_TYPE_FOLDER_PLAYLISTS)
    )

    fun podcastItem(podcast: PodcastEntity): MediaItem {
        val meta = MediaMetadata.Builder()
            .setTitle(podcast.title)
            .setArtist(podcast.author)
            .setIsBrowsable(true)
            .setIsPlayable(false)
            .setMediaType(MediaMetadata.MEDIA_TYPE_PODCAST)
            .apply {
                if (podcast.imageUrl.isNotBlank()) {
                    setArtworkUri(Uri.parse(upgradeArtworkScheme(podcast.imageUrl)))
                }
            }
            .build()
        return MediaItem.Builder()
            .setMediaId("$PODCAST_PREFIX${podcast.id}")
            .setMediaMetadata(meta)
            .build()
    }

    fun episodeItem(details: EpisodeWithDetails, streamUrl: String? = null): MediaItem {
        val localFile = details.localPath?.let { File(it) }
        val mediaUri = if (details.isDownloaded && localFile?.exists() == true) {
            Uri.fromFile(localFile)
        } else {
            Uri.parse(streamUrl?.takeIf { it.isNotBlank() } ?: details.episode.audioUrl)
        }

        val subtitle = buildString {
            append(details.podcastTitle.orEmpty())
            if (details.isDownloaded) {
                if (isNotEmpty()) append(" · ")
                append("Local")
            }
        }

        val meta = MediaMetadata.Builder()
            .setTitle(details.episode.title)
            .setArtist(subtitle.ifBlank { details.podcastAuthor.orEmpty() })
            .setAlbumTitle(details.podcastTitle.orEmpty())
            .setIsBrowsable(false)
            .setIsPlayable(true)
            .setMediaType(MediaMetadata.MEDIA_TYPE_PODCAST_EPISODE)
            .apply {
                if (details.artworkUrl.isNotBlank()) {
                    setArtworkUri(Uri.parse(upgradeArtworkScheme(details.artworkUrl)))
                }
            }
            .build()

        return MediaItem.Builder()
            .setMediaId("$EPISODE_PREFIX${details.episode.id}")
            .setUri(mediaUri)
            .setMediaMetadata(meta)
            .build()
    }

    private fun upgradeArtworkScheme(url: String): String =
        if (url.startsWith("http://", ignoreCase = true)) "https://" + url.substring(7) else url

    fun extractEpisodeId(mediaId: String): String =
        mediaId.removePrefix(EPISODE_PREFIX)

    fun extractPodcastId(mediaId: String): String =
        mediaId.removePrefix(PODCAST_PREFIX)

    private fun browsableItem(
        id: String,
        title: String,
        subtitle: String?,
        mediaType: Int
    ): MediaItem {
        val meta = MediaMetadata.Builder()
            .setTitle(title)
            .setSubtitle(subtitle)
            .setIsBrowsable(true)
            .setIsPlayable(false)
            .setMediaType(mediaType)
            .build()
        return MediaItem.Builder()
            .setMediaId(id)
            .setMediaMetadata(meta)
            .build()
    }
}
