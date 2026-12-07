package dev.foonly.foonpod.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Forward30
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay10
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import dev.foonly.foonpod.data.local.SegmentEntity
import dev.foonly.foonpod.playback.NowPlayingState

@Composable
fun MiniPlayerBar(
    state: NowPlayingState,
    adSegments: List<SegmentEntity> = emptyList(),
    onOpenSheet: () -> Unit,
    onTogglePlay: () -> Unit,
    onRewind15: () -> Unit,
    onForward30: () -> Unit,
    onCycleSpeed: () -> Unit
) {
    if (state.episodeId == null) return

    val progress = if (state.durationMs > 0) {
        (state.positionMs.toFloat() / state.durationMs.toFloat()).coerceIn(0f, 1f)
    } else 0f
    val durSec = (state.durationMs / 1000.0).coerceAtLeast(1.0)
    val trackColor = MaterialTheme.colorScheme.surfaceVariant
    val activeColor = MaterialTheme.colorScheme.primary
    val adColor = MaterialTheme.colorScheme.secondary

    Surface(
        color = MaterialTheme.colorScheme.surface,
        tonalElevation = 6.dp
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            Canvas(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(3.dp)
            ) {
                drawRect(color = trackColor)
                drawRect(
                    color = activeColor,
                    size = Size(size.width * progress, size.height)
                )
                val minSegWidth = 2.dp.toPx()
                for (seg in adSegments) {
                    val left = ((seg.startSec / durSec).toFloat().coerceIn(0f, 1f)) * size.width
                    val right = ((seg.endSec / durSec).toFloat().coerceIn(0f, 1f)) * size.width
                    val segWidth = (right - left).coerceAtLeast(minSegWidth).coerceAtMost(size.width - left)
                    if (segWidth > 0f) {
                        drawRect(
                            color = adColor.copy(alpha = 0.8f),
                            topLeft = Offset(left, 0f),
                            size = Size(segWidth, size.height)
                        )
                    }
                }
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onOpenSheet() }
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                AsyncImage(
                    model = state.artworkUrl,
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .size(44.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(MaterialTheme.colorScheme.surfaceVariant)
                )
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = state.title,
                        style = MaterialTheme.typography.bodyMedium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = "${formatDuration(state.positionMs / 1000.0)} / ${formatDuration(state.durationMs / 1000.0)}",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                TextButton(
                    onClick = onCycleSpeed,
                    contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp)
                ) {
                    Text("${state.speed}x", style = MaterialTheme.typography.labelSmall)
                }
                IconButton(onClick = onRewind15) {
                    Icon(Icons.Default.Replay10, contentDescription = "Back 15s")
                }
                IconButton(onClick = onTogglePlay) {
                    Icon(
                        imageVector = if (state.isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                        contentDescription = "Play or Pause"
                    )
                }
                IconButton(onClick = onForward30) {
                    Icon(Icons.Default.Forward30, contentDescription = "Forward 30s")
                }
            }
        }
    }
}
