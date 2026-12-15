package dev.foonly.foonpod.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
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
import dev.foonly.foonpod.data.hasEpisodeFilter
import dev.foonly.foonpod.data.matchesEpisodeFilter
import dev.foonly.foonpod.data.local.*
import dev.foonly.foonpod.data.remote.SearchResultDto
import dev.foonly.foonpod.playback.AdSkipSoundPlayer
import dev.foonly.foonpod.playback.NowPlayingState
import kotlinx.coroutines.launch

@Composable
fun LibraryScreen(
    podcasts: List<PodcastEntity>,
    nowPlaying: NowPlayingState,
    repository: FoonpodRepository,
    syncing: Boolean,
    onSyncNow: () -> Unit,
    onOpenPodcast: (PodcastEntity) -> Unit,
    onPlayOrToggle: (EpisodeWithDetails) -> Unit,
    onSeekOrPlayAt: (EpisodeWithDetails, Double) -> Unit
) {
    val rawRecentEpisodes by repository.dao.observeRecentEpisodes(limit = 50).collectAsState(initial = emptyList())
    val podcastsById = remember(podcasts) { podcasts.associateBy { it.id } }
    val recentEpisodes = remember(rawRecentEpisodes, podcastsById) {
        rawRecentEpisodes.filter { ep ->
            val pod = podcastsById[ep.episode.podcastId]
            pod != null && matchesEpisodeFilter(ep.episode.title, pod.includeFilter, pod.excludeFilter)
        }.take(8)
    }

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
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                contentPadding = PaddingValues(bottom = 16.dp)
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

                if (recentEpisodes.isNotEmpty()) {
                    item(key = "hdr_recent", span = { GridItemSpan(maxLineSpan) }) {
                        Column(modifier = Modifier.padding(top = 12.dp)) {
                            Text(
                                "Recent Episodes",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text(
                                "Latest ${recentEpisodes.size} releases from your subscribed feeds",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }

                    items(
                        recentEpisodes,
                        key = { "recent_${it.episode.id}" },
                        span = { GridItemSpan(maxLineSpan) }
                    ) { ep ->
                        EpisodeCard(
                            ep = ep,
                            nowPlaying = nowPlaying,
                            repository = repository,
                            showPodcastTitle = true,
                            onPlayOrToggle = onPlayOrToggle,
                            onSeekOrPlayAt = onSeekOrPlayAt
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun PodcastDetailScreen(
    podcast: PodcastEntity,
    nowPlaying: NowPlayingState,
    repository: FoonpodRepository,
    onBack: () -> Unit,
    onPlayOrToggle: (EpisodeWithDetails) -> Unit,
    onSeekOrPlayAt: (EpisodeWithDetails, Double) -> Unit
) {
    val scope = rememberCoroutineScope()
    val livePodcast by repository.dao.observePodcast(podcast.id).collectAsState(initial = podcast)
    val currentPodcast = livePodcast ?: podcast
    val episodes by repository.dao.observePodcastEpisodes(podcast.id).collectAsState(initial = emptyList())
    var filter by remember { mutableStateOf("all") }
    var showFilterDialog by remember { mutableStateOf(false) }
    var showHidden by remember { mutableStateOf(false) }

    val filterActive = hasEpisodeFilter(currentPodcast.includeFilter, currentPodcast.excludeFilter)
    val matchingSubFilter = remember(episodes, currentPodcast.includeFilter, currentPodcast.excludeFilter) {
        episodes.filter {
            matchesEpisodeFilter(it.episode.title, currentPodcast.includeFilter, currentPodcast.excludeFilter)
        }
    }
    val hiddenCount = episodes.size - matchingSubFilter.size
    val visiblePool = if (showHidden) episodes else matchingSubFilter

    val filtered = remember(visiblePool, filter) {
        when (filter) {
            "unplayed" -> visiblePool.filter { !it.isPlayed }
            "downloaded" -> visiblePool.filter { it.isDownloaded }
            else -> visiblePool
        }
    }

    if (showFilterDialog) {
        var includeDraft by remember(currentPodcast.includeFilter) { mutableStateOf(currentPodcast.includeFilter) }
        var excludeDraft by remember(currentPodcast.excludeFilter) { mutableStateOf(currentPodcast.excludeFilter) }
        var saving by remember { mutableStateOf(false) }
        AlertDialog(
            onDismissRequest = { if (!saving) showFilterDialog = false },
            title = { Text("Episode Filter") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        "Comma-separated, case-insensitive title matches.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    OutlinedTextField(
                        value = includeDraft,
                        onValueChange = { includeDraft = it },
                        label = { Text("Only show matching") },
                        placeholder = { Text("e.g. Full Episode, Q&A") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = excludeDraft,
                        onValueChange = { excludeDraft = it },
                        label = { Text("Hide matching") },
                        placeholder = { Text("e.g. Trailer, Bonus") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    enabled = !saving,
                    onClick = {
                        scope.launch {
                            saving = true
                            runCatching {
                                repository.updatePodcastFilters(podcast.id, includeDraft, excludeDraft)
                            }
                            saving = false
                            showFilterDialog = false
                        }
                    }
                ) {
                    Text(if (saving) "Saving..." else "Save")
                }
            },
            dismissButton = {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    if (filterActive || includeDraft.isNotBlank() || excludeDraft.isNotBlank()) {
                        TextButton(
                            enabled = !saving,
                            onClick = {
                                scope.launch {
                                    saving = true
                                    runCatching {
                                        repository.updatePodcastFilters(podcast.id, "", "")
                                    }
                                    saving = false
                                    showFilterDialog = false
                                }
                            }
                        ) {
                            Text("Clear")
                        }
                    }
                    TextButton(enabled = !saving, onClick = { showFilterDialog = false }) {
                        Text("Cancel")
                    }
                }
            }
        )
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
                currentPodcast.title,
                style = MaterialTheme.typography.titleMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f)
            )
            IconButton(onClick = { showFilterDialog = true }) {
                Icon(
                    Icons.Default.FilterList,
                    contentDescription = "Episode Filter",
                    tint = if (filterActive) MaterialTheme.colorScheme.primary else LocalContentColor.current
                )
            }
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
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            listOf("all" to "All", "unplayed" to "Unplayed", "downloaded" to "Downloaded").forEach { (key, label) ->
                FilterChip(
                    selected = filter == key,
                    onClick = { filter = key },
                    label = { Text(label) }
                )
            }
            if (hiddenCount > 0) {
                Spacer(Modifier.weight(1f))
                TextButton(onClick = { showHidden = !showHidden }) {
                    Text(
                        if (showHidden) "Apply filter" else "$hiddenCount hidden",
                        style = MaterialTheme.typography.labelSmall
                    )
                }
            }
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            items(filtered, key = { it.episode.id }) { ep ->
                EpisodeCard(
                    ep = ep,
                    nowPlaying = nowPlaying,
                    repository = repository,
                    showPodcastTitle = false,
                    onPlayOrToggle = onPlayOrToggle,
                    onSeekOrPlayAt = onSeekOrPlayAt
                )
            }
        }
    }
}

@Composable
fun QueueScreen(
    nowPlaying: NowPlayingState,
    repository: FoonpodRepository,
    onPlayOrToggle: (EpisodeWithDetails) -> Unit,
    onSeekOrPlayAt: (EpisodeWithDetails, Double) -> Unit
) {
    val scope = rememberCoroutineScope()
    val queue by repository.dao.observeQueueEpisodes().collectAsState(initial = emptyList())
    val inProgressAll by repository.dao.observeInProgressEpisodes().collectAsState(initial = emptyList())

    val queueIds = remember(queue) { queue.map { it.episode.id } }
    val queueSet = remember(queueIds) { queueIds.toSet() }
    val inProgress = remember(inProgressAll, queueSet, nowPlaying.episodeId) {
        inProgressAll
            .filterNot { queueSet.contains(it.episode.id) }
            .sortedByDescending { it.episode.id == nowPlaying.episodeId }
    }

    fun moveQueue(idx: Int, delta: Int) {
        val target = idx + delta
        if (target !in queueIds.indices) return
        val next = queueIds.toMutableList()
        val item = next.removeAt(idx)
        next.add(target, item)
        scope.launch { repository.updateQueue(next) }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item(key = "hdr_queue") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text("Up Next", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                    Text(
                        "Synced queue (also available in Android Auto)",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                if (queue.isNotEmpty()) {
                    TextButton(onClick = { scope.launch { repository.updateQueue(emptyList()) } }) {
                        Text("Clear")
                    }
                }
            }
        }

        if (queue.isEmpty()) {
            item(key = "empty_queue") {
                Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Box(
                        modifier = Modifier.fillMaxWidth().padding(20.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text("Queue is empty", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        } else {
            items(queue.size, key = { "q_${queue[it].episode.id}" }) { idx ->
                val ep = queue[idx]
                EpisodeCard(
                    ep = ep,
                    nowPlaying = nowPlaying,
                    repository = repository,
                    showPodcastTitle = true,
                    queueControls = QueueRowControls(
                        canMoveUp = idx > 0,
                        canMoveDown = idx < queue.lastIndex,
                        onMoveUp = { moveQueue(idx, -1) },
                        onMoveDown = { moveQueue(idx, 1) },
                        onRemove = { scope.launch { repository.removeFromQueue(ep.episode.id) } }
                    ),
                    onPlayOrToggle = onPlayOrToggle,
                    onSeekOrPlayAt = onSeekOrPlayAt
                )
            }
        }

        item(key = "hdr_continue") {
            Spacer(Modifier.height(8.dp))
            Text(
                "Continue Listening (${inProgress.size})",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold
            )
            Text(
                "Started episodes not yet finished",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        if (inProgress.isEmpty()) {
            item(key = "empty_continue") {
                Text(
                    "No other episodes in progress.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        } else {
            items(inProgress, key = { "ip_${it.episode.id}" }) { ep ->
                EpisodeCard(
                    ep = ep,
                    nowPlaying = nowPlaying,
                    repository = repository,
                    showPodcastTitle = true,
                    onPlayOrToggle = onPlayOrToggle,
                    onSeekOrPlayAt = onSeekOrPlayAt
                )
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
    val downloadedEpisodes by repository.dao.observeDownloadedEpisodes().collectAsState(initial = emptyList())
    val completedDownloads by repository.dao.observeCompletedDownloads().collectAsState(initial = emptyList())
    val sizeByEp = remember(completedDownloads) { completedDownloads.associate { it.episodeId to it.sizeBytes } }
    val totalMb = remember(completedDownloads) {
        completedDownloads.sumOf { it.sizeBytes } / (1024.0 * 1024.0)
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item(key = "hdr") {
            Text("Settings", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
        }

        item(key = "account") {
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                Column(modifier = Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("Account", style = MaterialTheme.typography.titleSmall)
                    Text("User: ${session.username}", style = MaterialTheme.typography.bodySmall)
                    Text("Server: ${session.serverUrl}", style = MaterialTheme.typography.bodySmall)
                    Text("Last synced: ${prefs.lastSyncedAt.ifBlank { "Never" }}", style = MaterialTheme.typography.bodySmall)
                    Text("Version: v${BuildConfig.VERSION_NAME}", style = MaterialTheme.typography.bodySmall)
                }
            }
        }

        item(key = "appearance") {
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text("Appearance", style = MaterialTheme.typography.titleSmall)
                    Text(
                        "Follow system theme (defaults to dark), or pick a mode manually.",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        listOf(
                            Triple("system", "System", Icons.Default.BrightnessAuto),
                            Triple("light", "Light", Icons.Default.LightMode),
                            Triple("dark", "Dark", Icons.Default.DarkMode)
                        ).forEach { (mode, label, icon) ->
                            FilterChip(
                                selected = prefs.themeMode == mode,
                                onClick = { scope.launch { repository.prefs.setThemeMode(mode) } },
                                label = { Text(label) },
                                leadingIcon = {
                                    Icon(
                                        imageVector = icon,
                                        contentDescription = null,
                                        modifier = Modifier.size(16.dp)
                                    )
                                }
                            )
                        }
                    }
                }
            }
        }

        item(key = "ad_skip") {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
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

                if (prefs.autoSkipAds) {
                    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                        Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text("Host-read ads", style = MaterialTheme.typography.bodySmall)
                                Checkbox(
                                    checked = prefs.skipHostRead,
                                    onCheckedChange = { scope.launch { repository.prefs.setSkipHostRead(it) } }
                                )
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text("Inserted ads & promos", style = MaterialTheme.typography.bodySmall)
                                Checkbox(
                                    checked = prefs.skipInsertedAd,
                                    onCheckedChange = { scope.launch { repository.prefs.setSkipInsertedAd(it) } }
                                )
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text("Self-sponsors", style = MaterialTheme.typography.bodySmall)
                                Checkbox(
                                    checked = prefs.skipSelfSponsor,
                                    onCheckedChange = { scope.launch { repository.prefs.setSkipSelfSponsor(it) } }
                                )
                            }
                            HorizontalDivider(
                                modifier = Modifier.padding(vertical = 4.dp),
                                color = MaterialTheme.colorScheme.surfaceVariant
                            )
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text("Play chime on skip", style = MaterialTheme.typography.bodySmall)
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    TextButton(
                                        onClick = { AdSkipSoundPlayer.play() },
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp)
                                    ) {
                                        Text("Test", style = MaterialTheme.typography.labelSmall)
                                    }
                                    Checkbox(
                                        checked = prefs.adSkipSound,
                                        onCheckedChange = { scope.launch { repository.prefs.setAdSkipSound(it) } }
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        item(key = "wifi_dl") {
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
        }

        item(key = "auto_del") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Auto-delete download when played", style = MaterialTheme.typography.bodyMedium)
                    Text(
                        "Frees phone storage when an episode finishes",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Switch(
                    checked = prefs.autoDeletePlayed,
                    onCheckedChange = { scope.launch { repository.prefs.setAutoDeletePlayed(it) } }
                )
            }
        }

        item(key = "activity_retention") {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Playback activity retention", style = MaterialTheme.typography.bodyMedium)
                Text(
                    "Automatically delete synced start/stop markers after ${prefs.activityRetentionDays} ${if (prefs.activityRetentionDays == 1) "day" else "days"}",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(7, 14, 30, 90, 365).forEach { days ->
                        FilterChip(
                            selected = prefs.activityRetentionDays == days,
                            onClick = { scope.launch { repository.updateActivityRetentionDays(days) } },
                            label = { Text("${days}d") }
                        )
                    }
                }
            }
        }

        item(key = "dl_header") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        "Downloaded Episodes (${downloadedEpisodes.size})",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold
                    )
                    Text(
                        "%.1f MB used locally".format(totalMb),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                if (downloadedEpisodes.isNotEmpty()) {
                    TextButton(onClick = { scope.launch { repository.clearAllDownloads() } }) {
                        Text("Clear All")
                    }
                }
            }
        }

        if (downloadedEpisodes.isEmpty()) {
            item(key = "dl_empty") {
                Text(
                    "No downloaded episodes on this device.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        } else {
            items(downloadedEpisodes, key = { "dl_${it.episode.id}" }) { ep ->
                val bytes = sizeByEp[ep.episode.id] ?: ep.episode.audioBytes
                val mb = bytes / (1024.0 * 1024.0)
                Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                ep.episode.title,
                                style = MaterialTheme.typography.bodySmall,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                buildString {
                                    append(ep.podcastTitle.orEmpty())
                                    if (mb > 0.05) {
                                        if (isNotEmpty()) append(" · ")
                                        append("%.1f MB".format(mb))
                                    }
                                    if (ep.isPlayed) append(" · Played")
                                },
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        IconButton(onClick = { scope.launch { repository.deleteDownload(ep.episode.id) } }) {
                            Icon(Icons.Default.DeleteOutline, contentDescription = "Delete Download")
                        }
                    }
                }
            }
        }

        item(key = "signout") {
            Spacer(Modifier.height(8.dp))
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
}
