package dev.foonly.foonpod.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.QueueMusic
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import dev.foonly.foonpod.data.FoonpodRepository
import dev.foonly.foonpod.data.local.EpisodeWithDetails
import dev.foonly.foonpod.playback.NowPlayingState
import kotlinx.coroutines.launch

data class QueueRowControls(
    val canMoveUp: Boolean,
    val canMoveDown: Boolean,
    val onMoveUp: () -> Unit,
    val onMoveDown: () -> Unit,
    val onRemove: () -> Unit
)

@Composable
fun EpisodeCard(
    ep: EpisodeWithDetails,
    nowPlaying: NowPlayingState,
    repository: FoonpodRepository,
    showPodcastTitle: Boolean = false,
    queueControls: QueueRowControls? = null,
    onPlayOrToggle: (EpisodeWithDetails) -> Unit,
    onSeekOrPlayAt: (EpisodeWithDetails, Double) -> Unit
) {
    val scope = rememberCoroutineScope()
    var segmentsOpen by remember { mutableStateOf(false) }
    var statusBanner by remember { mutableStateOf<String?>(null) }

    val segments by remember(ep.episode.id, segmentsOpen) {
        if (segmentsOpen) repository.dao.observeSegmentsForEpisode(ep.episode.id)
        else kotlinx.coroutines.flow.flowOf(emptyList())
    }.collectAsState(initial = emptyList())

    val isCurrent = nowPlaying.episodeId == ep.episode.id
    val posSec = if (isCurrent) nowPlaying.positionMs / 1000.0 else ep.resumePositionSec
    val durSec = ep.effectiveDurationSec
    val progress = if (durSec > 0.0 && !ep.isPlayed) (posSec / durSec).toFloat().coerceIn(0f, 1f) else 0f
    val remainingSec = (durSec - posSec).coerceAtLeast(0.0)

    val semanticColors = LocalFoonpodColors.current
    val cardColor = if (isCurrent) semanticColors.activeEpisodeContainer else MaterialTheme.colorScheme.surface
    val border = if (isCurrent) BorderStroke(1.dp, MaterialTheme.colorScheme.primary) else null

    Card(
        colors = CardDefaults.cardColors(containerColor = cardColor),
        border = border
    ) {
        Column(modifier = Modifier.fillMaxWidth().padding(12.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth().clickable { onPlayOrToggle(ep) },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                if (showPodcastTitle && ep.artworkUrl.isNotBlank()) {
                    AsyncImage(
                        model = ep.artworkUrl,
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier
                            .size(44.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(MaterialTheme.colorScheme.surfaceVariant)
                    )
                }

                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Text(
                            ep.episode.title,
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = if (isCurrent) FontWeight.SemiBold else FontWeight.Medium,
                            color = if (ep.isPlayed && !isCurrent) MaterialTheme.colorScheme.onSurfaceVariant
                            else MaterialTheme.colorScheme.onSurface,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false)
                        )
                    }

                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        if (isCurrent) {
                            BadgePill(
                                text = if (nowPlaying.isPlaying) "Now Playing" else "Active",
                                bg = MaterialTheme.colorScheme.primary,
                                fg = MaterialTheme.colorScheme.onPrimary
                            )
                        }
                        if (ep.isDownloaded) {
                            BadgePill(
                                text = "Local",
                                bg = semanticColors.localBadgeBg,
                                fg = semanticColors.localBadgeFg
                            )
                        }
                        val adCount = ep.adSegmentCount ?: 0
                        if (adCount > 0) {
                            BadgePill(
                                text = "$adCount ad skip",
                                bg = semanticColors.adBadgeBg,
                                fg = semanticColors.adBadgeFg,
                                onClick = { segmentsOpen = !segmentsOpen }
                            )
                        }
                    }

                    val meta = buildString {
                        if (showPodcastTitle && !ep.podcastTitle.isNullOrBlank()) {
                            append(ep.podcastTitle)
                        }
                        if (durSec > 0) {
                            if (isNotEmpty()) append(" · ")
                            append(formatDuration(durSec))
                        }
                        if (posSec > 5 && !ep.isPlayed) {
                            if (isNotEmpty()) append(" · ")
                            append("At ${formatDuration(posSec)}")
                            if (remainingSec > 5) append(" (${formatDuration(remainingSec)} left)")
                        } else if (ep.downloadStatus == "downloading") {
                            if (isNotEmpty()) append(" · ")
                            append("Downloading ${ep.downloadProgress ?: 0}%")
                        }
                    }
                    if (meta.isNotBlank()) {
                        Text(
                            meta,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

                IconButton(onClick = { onPlayOrToggle(ep) }) {
                    Icon(
                        imageVector = if (isCurrent && nowPlaying.isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                        contentDescription = "Play or Pause",
                        tint = if (isCurrent) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface
                    )
                }
            }

            if (progress > 0f && !ep.isPlayed) {
                Spacer(Modifier.height(6.dp))
                LinearProgressIndicator(
                    progress = { progress },
                    modifier = Modifier.fillMaxWidth().height(3.dp).clip(RoundedCornerShape(2.dp))
                )
            }

            if (statusBanner != null) {
                Spacer(Modifier.height(4.dp))
                Text(
                    statusBanner!!,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.primary
                )
            }

            // Action bar
            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (queueControls != null) {
                    IconButton(onClick = queueControls.onMoveUp, enabled = queueControls.canMoveUp) {
                        Icon(Icons.Default.KeyboardArrowUp, contentDescription = "Move Up", modifier = Modifier.size(20.dp))
                    }
                    IconButton(onClick = queueControls.onMoveDown, enabled = queueControls.canMoveDown) {
                        Icon(Icons.Default.KeyboardArrowDown, contentDescription = "Move Down", modifier = Modifier.size(20.dp))
                    }
                } else {
                    IconButton(onClick = { scope.launch { repository.addToQueue(ep.episode.id) } }) {
                        Icon(Icons.AutoMirrored.Filled.QueueMusic, contentDescription = "Add to Queue", modifier = Modifier.size(20.dp))
                    }
                }

                if (ep.isDownloaded) {
                    IconButton(onClick = { scope.launch { repository.deleteDownload(ep.episode.id) } }) {
                        Icon(
                            Icons.Default.DownloadDone,
                            contentDescription = "Delete Download",
                            tint = semanticColors.downloadedIconTint,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                } else {
                    IconButton(onClick = { repository.enqueueDownload(ep.episode.id) }) {
                        Icon(Icons.Default.Download, contentDescription = "Download", modifier = Modifier.size(20.dp))
                    }
                }

                IconButton(
                    onClick = {
                        scope.launch {
                            val nextPlayed = !ep.isPlayed
                            repository.savePlaybackProgress(
                                episodeId = ep.episode.id,
                                positionSec = if (nextPlayed) durSec else 0.0,
                                durationSec = durSec,
                                played = nextPlayed,
                                triggerSync = true
                            )
                        }
                    }
                ) {
                    Icon(
                        Icons.Default.CheckCircleOutline,
                        contentDescription = "Toggle Played",
                        tint = if (ep.isPlayed) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(20.dp)
                    )
                }

                IconButton(
                    onClick = {
                        scope.launch {
                            statusBanner = "Detecting ads..."
                            runCatching { repository.triggerAdDetect(ep.episode.id, force = false) }
                                .onSuccess { statusBanner = "Ad detection queued (syncing soon)" }
                                .onFailure { statusBanner = it.message ?: "Detect failed" }
                        }
                    }
                ) {
                    Icon(Icons.Default.AutoFixHigh, contentDescription = "Detect Ads", modifier = Modifier.size(20.dp))
                }

                IconButton(onClick = { segmentsOpen = !segmentsOpen }) {
                    Icon(
                        Icons.Default.ContentCut,
                        contentDescription = "Manage Segments",
                        tint = if (segmentsOpen) semanticColors.segmentsOpenTint else MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(20.dp)
                    )
                }

                if (queueControls != null) {
                    IconButton(onClick = queueControls.onRemove) {
                        Icon(Icons.Default.Close, contentDescription = "Remove from Queue", modifier = Modifier.size(20.dp))
                    }
                }
            }

            // Expandable Ad Segment Manager
            if (segmentsOpen) {
                HorizontalDivider(modifier = Modifier.padding(vertical = 6.dp), color = MaterialTheme.colorScheme.surfaceVariant)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        "Ad Segments (${segments.size})",
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.SemiBold
                    )
                    TextButton(
                        onClick = {
                            scope.launch {
                                statusBanner = "Re-detecting ads..."
                                runCatching { repository.triggerAdDetect(ep.episode.id, force = true) }
                                    .onSuccess { statusBanner = "Force re-detect queued" }
                                    .onFailure { statusBanner = it.message ?: "Re-detect failed" }
                            }
                        }
                    ) {
                        Text("Re-detect (Force)", style = MaterialTheme.typography.labelSmall)
                    }
                }

                if (segments.isEmpty()) {
                    Text(
                        "No ad segments yet.",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        segments.forEach { seg ->
                            val (catLabel, catBg, catFg) = when (seg.category) {
                                "inserted_ad" -> Triple("Inserted", semanticColors.insertedBadgeBg, semanticColors.insertedBadgeFg)
                                "self_sponsor" -> Triple("Self-promo", semanticColors.selfPromoBadgeBg, semanticColors.selfPromoBadgeFg)
                                else -> Triple("Host-read", semanticColors.adBadgeBg, semanticColors.adBadgeFg)
                            }
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(MaterialTheme.colorScheme.background.copy(alpha = 0.6f))
                                    .clickable { onSeekOrPlayAt(ep, seg.startSec) }
                                    .padding(8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        Text(
                                            "${formatDuration(seg.startSec)} – ${formatDuration(seg.endSec)}",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.primary
                                        )
                                        BadgePill(text = catLabel, bg = catBg, fg = catFg)
                                        Text(
                                            "${(seg.confidence * 100).toInt()}%",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    Text(
                                        seg.label,
                                        style = MaterialTheme.typography.bodySmall,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    if (seg.startQuote.isNotBlank() || seg.endQuote.isNotBlank()) {
                                        Text(
                                            "\"${seg.startQuote}\" … \"${seg.endQuote}\"",
                                            style = MaterialTheme.typography.labelSmall,
                                            fontStyle = FontStyle.Italic,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }
                                IconButton(
                                    onClick = { scope.launch { runCatching { repository.deleteSegment(seg.id) } } }
                                ) {
                                    Icon(Icons.Default.DeleteOutline, contentDescription = "Delete Segment", modifier = Modifier.size(18.dp))
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun BadgePill(
    text: String,
    bg: Color,
    fg: Color,
    onClick: (() -> Unit)? = null
) {
    val mod = Modifier
        .clip(RoundedCornerShape(4.dp))
        .background(bg)
        .let { if (onClick != null) it.clickable(onClick = onClick) else it }
        .padding(horizontal = 6.dp, vertical = 2.dp)
    Box(modifier = mod) {
        Text(text = text, style = MaterialTheme.typography.labelSmall, color = fg)
    }
}
