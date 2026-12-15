package dev.foonly.foonpod.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.DragInteraction
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Forward30
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay10
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import dev.foonly.foonpod.data.FoonpodRepository
import dev.foonly.foonpod.data.local.SegmentEntity
import dev.foonly.foonpod.data.remote.TranscriptUtteranceDto
import dev.foonly.foonpod.playback.NowPlayingState

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NowPlayingSheet(
    state: NowPlayingState,
    repository: FoonpodRepository,
    onTogglePlay: () -> Unit,
    onRewind15: () -> Unit,
    onForward30: () -> Unit,
    onCycleSpeed: () -> Unit,
    onSeekTo: (Long) -> Unit,
    onDismiss: () -> Unit
) {
    val episodeId = state.episodeId ?: return
    var utterances by remember(episodeId) { mutableStateOf<List<TranscriptUtteranceDto>>(emptyList()) }
    var searchQuery by remember(episodeId) { mutableStateOf("") }
    val allSegments by repository.dao
        .observeSegmentsForEpisode(episodeId)
        .collectAsState(initial = emptyList())
    val episodeActivity by repository.dao
        .observeEpisodeActivity(episodeId, 100)
        .collectAsState(initial = emptyList())
    var activeSection by remember(episodeId) { mutableStateOf("transcript") }
    var activityStartsOnly by remember(episodeId) { mutableStateOf(true) }
    val adSegments = remember(allSegments) {
        allSegments.filter { it.kind == "ad" }
    }

    LaunchedEffect(episodeId) {
        utterances = runCatching { repository.getTranscript(episodeId)?.utterances.orEmpty() }
            .getOrDefault(emptyList())
    }

    val currentSec = state.positionMs / 1000.0
    val activeIdx = remember(utterances, currentSec) {
        utterances.indexOfLast { currentSec >= it.startSec }
    }
    val filtered = remember(utterances, searchQuery) {
        val q = searchQuery.trim().lowercase()
        if (q.isEmpty()) utterances.mapIndexed { idx, u -> idx to u }
        else utterances.mapIndexedNotNull { idx, u ->
            if (u.text.lowercase().contains(q)) idx to u else null
        }
    }

    val listState = rememberLazyListState()
    var autoScroll by remember(episodeId) { mutableStateOf(true) }
    var didInitialScroll by remember(episodeId) { mutableStateOf(false) }

    // Pause live auto-scroll when the user manually drags the transcript list
    LaunchedEffect(listState.interactionSource) {
        listState.interactionSource.interactions.collect { interaction ->
            if (interaction is DragInteraction.Start) {
                autoScroll = false
            }
        }
    }

    // Keep the active utterance scrolled into view while live-following
    LaunchedEffect(activeIdx, searchQuery, autoScroll, utterances.size) {
        if (searchQuery.isNotBlank() || !autoScroll || activeIdx < 0 || activeIdx >= utterances.size) {
            return@LaunchedEffect
        }
        val viewportHeight = listState.layoutInfo.viewportSize.height
        val scrollOffset = if (viewportHeight > 0) -(viewportHeight / 3) else 0
        if (!didInitialScroll) {
            didInitialScroll = true
            listState.scrollToItem(activeIdx, scrollOffset)
        } else {
            listState.animateScrollToItem(activeIdx, scrollOffset)
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = MaterialTheme.colorScheme.surface
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .fillMaxHeight(0.85f)
                .padding(horizontal = 20.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                AsyncImage(
                    model = state.artworkUrl,
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .size(64.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(MaterialTheme.colorScheme.surfaceVariant)
                )
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        state.title,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        state.subtitle,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            // Seek Slider with ad-segment overlays
            val durMs = state.durationMs.coerceAtLeast(1L)
            val durSec = (durMs / 1000.0).coerceAtLeast(1.0)
            var dragPos by remember { mutableStateOf<Float?>(null) }
            val sliderVal = dragPos ?: (state.positionMs.toFloat() / durMs.toFloat()).coerceIn(0f, 1f)
            val displaySec = (sliderVal * durMs) / 1000.0
            val activeOrNextAd = remember(adSegments, displaySec) {
                adSegments.firstOrNull { it.endSec > displaySec }
            }

            Column {
                val trackColor = MaterialTheme.colorScheme.surfaceVariant
                val activeColor = MaterialTheme.colorScheme.primary
                val adColor = MaterialTheme.colorScheme.secondary

                Slider(
                    value = sliderVal,
                    onValueChange = { dragPos = it },
                    onValueChangeFinished = {
                        dragPos?.let { onSeekTo((it * durMs).toLong()) }
                        dragPos = null
                    },
                    track = { sliderState ->
                        val fraction = if (sliderState.valueRange.endInclusive > sliderState.valueRange.start) {
                            ((sliderState.value - sliderState.valueRange.start) /
                                (sliderState.valueRange.endInclusive - sliderState.valueRange.start))
                                .coerceIn(0f, 1f)
                        } else 0f

                        Canvas(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(6.dp)
                                .clip(RoundedCornerShape(3.dp))
                        ) {
                            drawRect(color = trackColor)
                            drawRect(
                                color = activeColor,
                                size = Size(size.width * fraction, size.height)
                            )
                            val minSegWidth = 3.dp.toPx()
                            for (seg in adSegments) {
                                val left = ((seg.startSec / durSec).toFloat().coerceIn(0f, 1f)) * size.width
                                val right = ((seg.endSec / durSec).toFloat().coerceIn(0f, 1f)) * size.width
                                val segWidth = (right - left).coerceAtLeast(minSegWidth).coerceAtMost(size.width - left)
                                if (segWidth > 0f) {
                                    val isUpcoming = seg.endSec > displaySec
                                    drawRect(
                                        color = adColor.copy(alpha = if (isUpcoming) 0.9f else 0.55f),
                                        topLeft = Offset(left, 0f),
                                        size = Size(segWidth, size.height)
                                    )
                                }
                            }
                        }
                    }
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        formatDuration(displaySec),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    if (activeOrNextAd != null) {
                        val adLabel = if (displaySec >= activeOrNextAd.startSec) {
                            "In ad (${formatDuration(activeOrNextAd.startSec)}–${formatDuration(activeOrNextAd.endSec)})"
                        } else {
                            "Next ad ${formatDuration(activeOrNextAd.startSec)}"
                        }
                        Text(
                            adLabel,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.secondary
                        )
                    } else if (adSegments.isNotEmpty()) {
                        Text(
                            "${adSegments.size} ${if (adSegments.size == 1) "ad" else "ads"} passed",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Text(
                        formatDuration(durSec),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            // Transport Controls
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceEvenly,
                verticalAlignment = Alignment.CenterVertically
            ) {
                TextButton(onClick = onCycleSpeed) {
                    Text("${state.speed}x", style = MaterialTheme.typography.labelLarge)
                }
                IconButton(onClick = onRewind15) {
                    Icon(Icons.Default.Replay10, contentDescription = "Back 15s", modifier = Modifier.size(30.dp))
                }
                FilledIconButton(
                    onClick = onTogglePlay,
                    modifier = Modifier.size(56.dp)
                ) {
                    Icon(
                        imageVector = if (state.isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                        contentDescription = "Play or Pause",
                        modifier = Modifier.size(32.dp)
                    )
                }
                IconButton(onClick = onForward30) {
                    Icon(Icons.Default.Forward30, contentDescription = "Forward 30s", modifier = Modifier.size(30.dp))
                }
                Spacer(Modifier.width(44.dp))
            }

            HorizontalDivider(color = MaterialTheme.colorScheme.surfaceVariant)

            // Section Toggle: Transcript vs Activity
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                FilterChip(
                    selected = activeSection == "transcript",
                    onClick = { activeSection = "transcript" },
                    label = { Text("Transcript") }
                )
                FilterChip(
                    selected = activeSection == "activity",
                    onClick = { activeSection = "activity" },
                    label = {
                        val startsCount = episodeActivity.count { it.eventType == "play_start" }
                        Text(if (startsCount > 0) "Activity ($startsCount)" else "Activity")
                    },
                    leadingIcon = {
                        Icon(
                            Icons.Default.History,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp)
                        )
                    }
                )
                if (activeSection == "activity") {
                    Spacer(Modifier.weight(1f))
                    TextButton(onClick = { activityStartsOnly = !activityStartsOnly }) {
                        Text(
                            if (activityStartsOnly) "Starts only" else "All",
                            style = MaterialTheme.typography.labelSmall
                        )
                    }
                }
            }

            if (activeSection == "activity") {
                val visibleActivity = remember(episodeActivity, activityStartsOnly) {
                    if (activityStartsOnly) episodeActivity.filter { it.eventType == "play_start" }
                    else episodeActivity
                }
                if (visibleActivity.isEmpty()) {
                    Box(
                        modifier = Modifier.fillMaxWidth().weight(1f),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            "No playback markers recorded for this episode yet.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                } else {
                    LazyColumn(
                        modifier = Modifier.fillMaxWidth().weight(1f),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        items(visibleActivity, key = { it.id }) { ev ->
                            val isStart = ev.eventType == "play_start"
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.4f))
                                    .clickable { onSeekTo((ev.positionSec * 1000.0).toLong()) }
                                    .padding(horizontal = 10.dp, vertical = 8.dp),
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(28.dp)
                                        .clip(CircleShape)
                                        .background(
                                            if (isStart) MaterialTheme.colorScheme.primary.copy(alpha = 0.16f)
                                            else MaterialTheme.colorScheme.surfaceVariant
                                        ),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(
                                        imageVector = if (isStart) Icons.Default.PlayArrow else Icons.Default.Pause,
                                        contentDescription = null,
                                        modifier = Modifier.size(16.dp),
                                        tint = if (isStart) MaterialTheme.colorScheme.primary
                                        else MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        "${if (isStart) "Started" else "Stopped"} at ${formatDuration(ev.positionSec)}",
                                        style = MaterialTheme.typography.bodySmall,
                                        fontWeight = FontWeight.Medium
                                    )
                                    Text(
                                        "${formatActivitySource(ev)} · ${formatActivityTime(ev.occurredAt)}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                Text(
                                    "Jump",
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.SemiBold,
                                    color = MaterialTheme.colorScheme.primary
                                )
                            }
                        }
                    }
                }
            } else if (utterances.isEmpty()) {
                Box(
                    modifier = Modifier.fillMaxWidth().weight(1f),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        "No transcript yet. Run Detect Ads to generate subtitles.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            } else {
                OutlinedTextField(
                    value = searchQuery,
                    onValueChange = { searchQuery = it },
                    placeholder = { Text("Search transcript...") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f)
                ) {
                    LazyColumn(
                        state = listState,
                        modifier = Modifier.fillMaxSize(),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        itemsIndexed(filtered, key = { _, (origIdx, u) -> "$origIdx-${u.startSec}" }) { _, (origIdx, u) ->
                            val isActive = origIdx == activeIdx
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(
                                        if (isActive) MaterialTheme.colorScheme.primary.copy(alpha = 0.18f)
                                        else MaterialTheme.colorScheme.surface
                                    )
                                    .clickable {
                                        autoScroll = true
                                        onSeekTo((u.startSec * 1000.0).toLong())
                                    }
                                    .padding(horizontal = 10.dp, vertical = 8.dp),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Text(
                                    formatDuration(u.startSec),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.primary
                                )
                                Text(
                                    u.text,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = if (isActive) MaterialTheme.colorScheme.onSurface
                                    else MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                    }

                    if (!autoScroll && searchQuery.isBlank() && activeIdx >= 0) {
                        SmallFloatingActionButton(
                            onClick = { autoScroll = true },
                            modifier = Modifier
                                .align(Alignment.BottomEnd)
                                .padding(8.dp),
                            containerColor = MaterialTheme.colorScheme.primary,
                            contentColor = MaterialTheme.colorScheme.onPrimary
                        ) {
                            Icon(
                                imageVector = Icons.Default.MyLocation,
                                contentDescription = "Follow live transcript",
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }
            }
        }
    }
}
