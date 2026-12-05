package dev.foonly.foonpod.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.QueueMusic
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import dev.foonly.foonpod.BuildConfig
import dev.foonly.foonpod.data.FoonpodRepository
import dev.foonly.foonpod.data.local.*
import dev.foonly.foonpod.data.remote.SearchResultDto
import kotlinx.coroutines.launch

@Composable
fun LibraryScreen(
    podcasts: List<PodcastEntity>,
    syncing: Boolean,
    onSyncNow: () -> Unit,
    onOpenPodcast: (PodcastEntity) -> Unit
) {
    Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("Library", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            IconButton(onClick = onSyncNow, enabled = !syncing) {
                if (syncing) CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                else Icon(Icons.Default.Refresh, contentDescription = "Sync")
            }
        }
        Spacer(Modifier.height(12.dp))
        if (podcasts.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(
                    "No podcasts yet. Open Discover to add feeds.",
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        } else {
            LazyVerticalGrid(
                columns = GridCells.Adaptive(140.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                items(podcasts, key = { it.id }) { podcast ->
                    Card(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onOpenPodcast(podcast) },
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                    ) {
                        Column(modifier = Modifier.padding(10.dp)) {
                            AsyncImage(
                                model = podcast.imageUrl,
                                contentDescription = podcast.title,
                                contentScale = ContentScale.Crop,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .aspectRatio(1f)
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(MaterialTheme.colorScheme.surfaceVariant)
                            )
                            Spacer(Modifier.height(8.dp))
                            Text(
                                podcast.title,
                                style = MaterialTheme.typography.bodyMedium,
                                fontWeight = FontWeight.Medium,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                podcast.author,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun PodcastDetailScreen(
    podcast: PodcastEntity,
    repository: FoonpodRepository,
    onBack: () -> Unit,
    onPlayEpisode: (EpisodeWithDetails) -> Unit
) {
    val scope = rememberCoroutineScope()
    val episodes by repository.dao.observePodcastEpisodes(podcast.id).collectAsState(initial = emptyList())
    var filter by remember { mutableStateOf("all") }

    val filtered = remember(episodes, filter) {
        when (filter) {
            "unplayed" -> episodes.filter { !it.isPlayed }
            "downloaded" -> episodes.filter { it.isDownloaded }
            else -> episodes
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
            }
            Text(
                podcast.title,
                style = MaterialTheme.typography.titleMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f)
            )
            IconButton(onClick = { scope.launch { runCatching { repository.refreshPodcast(podcast.id) } } }) {
                Icon(Icons.Default.Refresh, contentDescription = "Refresh")
            }
            IconButton(onClick = {
                scope.launch {
                    runCatching { repository.unsubscribe(podcast.id) }
                    onBack()
                }
            }) {
                Icon(Icons.Default.DeleteOutline, contentDescription = "Unsubscribe")
            }
        }

        Row(
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            listOf("all" to "All", "unplayed" to "Unplayed", "downloaded" to "Downloaded").forEach { (key, label) ->
                FilterChip(
                    selected = filter == key,
                    onClick = { filter = key },
                    label = { Text(label) }
                )
            }
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            items(filtered, key = { it.episode.id }) { ep ->
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onPlayEpisode(ep) }
                            .padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                ep.episode.title,
                                style = MaterialTheme.typography.bodyMedium,
                                color = if (ep.isPlayed) MaterialTheme.colorScheme.onSurfaceVariant
                                else MaterialTheme.colorScheme.onSurface,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                            val meta = buildString {
                                if (ep.effectiveDurationSec > 0) append(formatDuration(ep.effectiveDurationSec))
                                if (ep.resumePositionSec > 5 && !ep.isPlayed) {
                                    if (isNotEmpty()) append(" · ")
                                    append("Resume ${formatDuration(ep.resumePositionSec)}")
                                }
                                if (ep.isDownloaded) {
                                    if (isNotEmpty()) append(" · ")
                                    append("Local")
                                } else if (ep.downloadStatus == "downloading") {
                                    if (isNotEmpty()) append(" · ")
                                    append("Downloading ${ep.downloadProgress ?: 0}%")
                                }
                            }
                            if (meta.isNotBlank()) {
                                Text(
                                    meta,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }

                        IconButton(onClick = { scope.launch { runCatching { repository.triggerAdDetect(ep.episode.id) } } }) {
                            Icon(Icons.Default.AutoFixHigh, contentDescription = "Detect Ads")
                        }
                        IconButton(onClick = { scope.launch { repository.addToQueue(ep.episode.id) } }) {
                            Icon(Icons.AutoMirrored.Filled.QueueMusic, contentDescription = "Add to Queue")
                        }
                        if (ep.isDownloaded) {
                            IconButton(onClick = { scope.launch { repository.deleteDownload(ep.episode.id) } }) {
                                Icon(Icons.Default.DownloadDone, contentDescription = "Remove Download")
                            }
                        } else {
                            IconButton(onClick = { repository.enqueueDownload(ep.episode.id) }) {
                                Icon(Icons.Default.Download, contentDescription = "Download")
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun QueueScreen(
    repository: FoonpodRepository,
    onPlayEpisode: (EpisodeWithDetails) -> Unit
) {
    val scope = rememberCoroutineScope()
    val queue by repository.dao.observeQueueEpisodes().collectAsState(initial = emptyList())

    Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
        Text("Up Next", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        Text(
            "Synced queue (also available in Android Auto)",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Spacer(Modifier.height(12.dp))
        if (queue.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("Queue is empty", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(queue, key = { it.episode.id }) { ep ->
                    Card(
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { onPlayEpisode(ep) }
                                .padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(ep.episode.title, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(
                                    ep.podcastTitle.orEmpty(),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            IconButton(onClick = { scope.launch { repository.removeFromQueue(ep.episode.id) } }) {
                                Icon(Icons.Default.Close, contentDescription = "Remove")
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun DiscoverScreen(repository: FoonpodRepository) {
    val scope = rememberCoroutineScope()
    var query by remember { mutableStateOf("") }
    var rssUrl by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<SearchResultDto>>(emptyList()) }
    var status by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text("Discover", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = rssUrl,
                onValueChange = { rssUrl = it },
                label = { Text("Direct RSS URL") },
                singleLine = true,
                modifier = Modifier.weight(1f)
            )
            Button(
                enabled = !busy && rssUrl.isNotBlank(),
                onClick = {
                    scope.launch {
                        busy = true
                        status = null
                        try {
                            repository.subscribe(rssUrl.trim())
                            rssUrl = ""
                            status = "Subscribed!"
                        } catch (e: Exception) {
                            status = e.message ?: "Subscribe failed"
                        } finally {
                            busy = false
                        }
                    }
                }
            ) { Text("Add") }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                label = { Text("Search podcasts") },
                singleLine = true,
                modifier = Modifier.weight(1f)
            )
            Button(
                enabled = !busy && query.isNotBlank(),
                onClick = {
                    scope.launch {
                        busy = true
                        status = null
                        try {
                            results = repository.searchPodcasts(query.trim())
                        } catch (e: Exception) {
                            status = e.message ?: "Search failed"
                        } finally {
                            busy = false
                        }
                    }
                }
            ) { Text("Go") }
        }

        if (status != null) {
            Text(status!!, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
        }

        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(results, key = { it.feedUrl }) { item ->
                Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        AsyncImage(
                            model = item.artworkUrl,
                            contentDescription = null,
                            modifier = Modifier.size(48.dp).clip(RoundedCornerShape(8.dp))
                        )
                        Column(modifier = Modifier.weight(1f)) {
                            Text(item.title, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(
                                item.author,
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1
                            )
                        }
                        FilledTonalButton(
                            onClick = {
                                scope.launch {
                                    status = "Subscribing to ${item.title}..."
                                    runCatching { repository.subscribe(item.feedUrl) }
                                        .onSuccess { status = "Subscribed to ${item.title}" }
                                        .onFailure { status = it.message }
                                }
                            }
                        ) { Text("Add") }
                    }
                }
            }
        }
    }
}

@Composable
fun SettingsScreen(
    session: UserSession,
    prefs: AppPrefs,
    repository: FoonpodRepository,
    onSignedOut: () -> Unit
) {
    val scope = rememberCoroutineScope()

    Column(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text("Settings", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)

        Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
            Column(modifier = Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Account", style = MaterialTheme.typography.titleSmall)
                Text("User: ${session.username}", style = MaterialTheme.typography.bodySmall)
                Text("Server: ${session.serverUrl}", style = MaterialTheme.typography.bodySmall)
                Text("Last synced: ${prefs.lastSyncedAt.ifBlank { "Never" }}", style = MaterialTheme.typography.bodySmall)
                Text("Version: v${BuildConfig.VERSION_NAME}", style = MaterialTheme.typography.bodySmall)
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text("Auto-skip ad segments", style = MaterialTheme.typography.bodyMedium)
                Text(
                    "Works on phone & Android Auto",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            Switch(
                checked = prefs.autoSkipAds,
                onCheckedChange = { scope.launch { repository.prefs.setAutoSkipAds(it) } }
            )
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text("Auto-download Queue on Wi-Fi", style = MaterialTheme.typography.bodyMedium)
                Text(
                    "Keeps Up Next ready for offline driving",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            Switch(
                checked = prefs.autoDownloadQueueWifi,
                onCheckedChange = { scope.launch { repository.prefs.setAutoDownloadQueueWifi(it) } }
            )
        }

        OutlinedButton(
            onClick = { scope.launch { repository.clearAllDownloads() } },
            modifier = Modifier.fillMaxWidth()
        ) {
            Text("Clear Local Downloads")
        }

        Button(
            onClick = {
                scope.launch {
                    repository.signOut()
                    onSignedOut()
                }
            },
            colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
            modifier = Modifier.fillMaxWidth()
        ) {
            Text("Sign Out")
        }
    }
}
