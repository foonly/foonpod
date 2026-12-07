package dev.foonly.foonpod

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.QueueMusic
import androidx.compose.material.icons.filled.Explore
import androidx.compose.material.icons.filled.Podcasts
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.lifecycle.lifecycleScope
import dev.foonly.foonpod.data.local.AppPrefs
import dev.foonly.foonpod.data.local.PodcastEntity
import dev.foonly.foonpod.playback.PlayerControllerBridge
import dev.foonly.foonpod.ui.*
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {

    private lateinit var playerBridge: PlayerControllerBridge

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val repository = (application as FoonpodApp).repository
        playerBridge = PlayerControllerBridge(this, lifecycleScope)
        playerBridge.connect()

        setContent {
            val prefs by repository.prefs.prefsFlow.collectAsState(initial = AppPrefs())
            FoonpodTheme(themeMode = prefs.themeMode) {
                val session by repository.prefs.sessionFlow.collectAsState(initial = null)
                val nowPlaying by playerBridge.state.collectAsState()
                val podcasts by repository.dao.observeSubscribedPodcasts().collectAsState(initial = emptyList())

                val scope = rememberCoroutineScope()
                var currentTab by remember { mutableStateOf(0) }
                var selectedPodcast by remember { mutableStateOf<PodcastEntity?>(null) }
                var syncing by remember { mutableStateOf(false) }
                var showPlayerSheet by remember { mutableStateOf(false) }

                fun playOrToggle(ep: dev.foonly.foonpod.data.local.EpisodeWithDetails) {
                    if (nowPlaying.episodeId == ep.episode.id) {
                        playerBridge.togglePlayPause()
                    } else {
                        playerBridge.playEpisode(ep)
                    }
                }

                fun seekOrPlayAt(ep: dev.foonly.foonpod.data.local.EpisodeWithDetails, sec: Double) {
                    if (nowPlaying.episodeId == ep.episode.id) {
                        playerBridge.seekTo((sec * 1000.0).toLong())
                    } else {
                        playerBridge.playEpisode(ep, startAtSec = sec)
                    }
                }

                LaunchedEffect(session?.token) {
                    if (session != null) {
                        syncing = true
                        runCatching { repository.syncNow(full = false) }
                        syncing = false
                    }
                }

                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = MaterialTheme.colorScheme.background
                ) {
                    if (session == null) {
                        AuthScreen(
                            repository = repository,
                            onSignedIn = { currentTab = 0 }
                        )
                    } else {
                        Scaffold(
                            bottomBar = {
                                Column {
                                    MiniPlayerBar(
                                        state = nowPlaying,
                                        onOpenSheet = { showPlayerSheet = true },
                                        onTogglePlay = { playerBridge.togglePlayPause() },
                                        onRewind15 = { playerBridge.rewind15() },
                                        onForward30 = { playerBridge.forward30() },
                                        onCycleSpeed = { playerBridge.cycleSpeed() }
                                    )
                                    NavigationBar(
                                        containerColor = MaterialTheme.colorScheme.surface
                                    ) {
                                        NavigationBarItem(
                                            selected = currentTab == 0 && selectedPodcast == null,
                                            onClick = { selectedPodcast = null; currentTab = 0 },
                                            icon = { Icon(Icons.Default.Podcasts, contentDescription = null) },
                                            label = { Text("Library") }
                                        )
                                        NavigationBarItem(
                                            selected = currentTab == 1 && selectedPodcast == null,
                                            onClick = { selectedPodcast = null; currentTab = 1 },
                                            icon = { Icon(Icons.AutoMirrored.Filled.QueueMusic, contentDescription = null) },
                                            label = { Text("Queue") }
                                        )
                                        NavigationBarItem(
                                            selected = currentTab == 2 && selectedPodcast == null,
                                            onClick = { selectedPodcast = null; currentTab = 2 },
                                            icon = { Icon(Icons.Default.Explore, contentDescription = null) },
                                            label = { Text("Discover") }
                                        )
                                        NavigationBarItem(
                                            selected = currentTab == 3 && selectedPodcast == null,
                                            onClick = { selectedPodcast = null; currentTab = 3 },
                                            icon = { Icon(Icons.Default.Settings, contentDescription = null) },
                                            label = { Text("Settings") }
                                        )
                                    }
                                }
                            }
                        ) { innerPadding ->
                            Box(modifier = Modifier.fillMaxSize().padding(innerPadding)) {
                                val opened = selectedPodcast
                                when {
                                    opened != null -> PodcastDetailScreen(
                                        podcast = opened,
                                        nowPlaying = nowPlaying,
                                        repository = repository,
                                        onBack = { selectedPodcast = null },
                                        onPlayOrToggle = { playOrToggle(it) },
                                        onSeekOrPlayAt = { ep, sec -> seekOrPlayAt(ep, sec) }
                                    )
                                    currentTab == 0 -> LibraryScreen(
                                        podcasts = podcasts,
                                        nowPlaying = nowPlaying,
                                        repository = repository,
                                        syncing = syncing,
                                        onSyncNow = {
                                            scope.launch {
                                                syncing = true
                                                runCatching { repository.syncNow(full = false) }
                                                syncing = false
                                            }
                                        },
                                        onOpenPodcast = { selectedPodcast = it },
                                        onPlayOrToggle = { playOrToggle(it) },
                                        onSeekOrPlayAt = { ep, sec -> seekOrPlayAt(ep, sec) }
                                    )
                                    currentTab == 1 -> QueueScreen(
                                        nowPlaying = nowPlaying,
                                        repository = repository,
                                        onPlayOrToggle = { playOrToggle(it) },
                                        onSeekOrPlayAt = { ep, sec -> seekOrPlayAt(ep, sec) }
                                    )
                                    currentTab == 2 -> DiscoverScreen(repository = repository)
                                    else -> SettingsScreen(
                                        session = session!!,
                                        prefs = prefs,
                                        repository = repository,
                                        onSignedOut = { selectedPodcast = null }
                                    )
                                }
                            }
                        }

                        if (showPlayerSheet && nowPlaying.episodeId != null) {
                            NowPlayingSheet(
                                state = nowPlaying,
                                repository = repository,
                                onTogglePlay = { playerBridge.togglePlayPause() },
                                onRewind15 = { playerBridge.rewind15() },
                                onForward30 = { playerBridge.forward30() },
                                onCycleSpeed = { playerBridge.cycleSpeed() },
                                onSeekTo = { playerBridge.seekTo(it) },
                                onDismiss = { showPlayerSheet = false }
                            )
                        }
                    }
                }
            }
        }
    }

    override fun onDestroy() {
        playerBridge.release()
        super.onDestroy()
    }
}
