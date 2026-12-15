package dev.foonly.foonpod.data.remote

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

@Serializable
data class AuthRequestDto(
    val username: String,
    val password: String,
    @SerialName("device_name") val deviceName: String,
    val platform: String = "android",
    @SerialName("invite_code") val inviteCode: String = ""
)

@Serializable
data class UserDto(
    val id: String,
    val username: String
)

@Serializable
data class AuthResponseDto(
    val token: String,
    @SerialName("device_id") val deviceId: String,
    val user: UserDto
)

@Serializable
data class HealthDto(
    val status: String = "",
    val version: String = "",
    @SerialName("server_time") val serverTime: String = ""
)

@Serializable
data class AuthStatusDto(
    @SerialName("needs_setup") val needsSetup: Boolean = false,
    @SerialName("allow_registration") val allowRegistration: Boolean = false
)

@Serializable
data class PodcastDto(
    val id: String,
    @SerialName("feed_url") val feedUrl: String,
    val title: String,
    val author: String = "",
    val description: String = "",
    @SerialName("image_url") val imageUrl: String = "",
    @SerialName("last_fetched_at") val lastFetchedAt: String? = null,
    @SerialName("unsubscribed_at") val unsubscribedAt: String? = null,
    @SerialName("updated_at") val updatedAt: String = "",
    @SerialName("include_filter") val includeFilter: String = "",
    @SerialName("exclude_filter") val excludeFilter: String = ""
)

@Serializable
data class PlaybackStateDto(
    @SerialName("episode_id") val episodeId: String,
    @SerialName("position_sec") val positionSec: Double,
    @SerialName("duration_sec") val durationSec: Double = 0.0,
    val played: Boolean,
    @SerialName("updated_at") val updatedAt: String
)

@Serializable
data class SegmentDto(
    val id: String,
    @SerialName("episode_id") val episodeId: String,
    @SerialName("start_sec") val startSec: Double,
    @SerialName("end_sec") val endSec: Double,
    val kind: String,
    val category: String = "host_read",
    val label: String = "",
    @SerialName("start_quote") val startQuote: String = "",
    @SerialName("end_quote") val endQuote: String = "",
    val source: String = "manual",
    val confidence: Double = 1.0
)

@Serializable
data class TranscriptUtteranceDto(
    @SerialName("start_sec") val startSec: Double,
    @SerialName("end_sec") val endSec: Double,
    val text: String
)

@Serializable
data class EpisodeTranscriptDto(
    @SerialName("episode_id") val episodeId: String,
    val source: String = "whisper",
    val utterances: List<TranscriptUtteranceDto> = emptyList()
)

@Serializable
data class EpisodeDto(
    val id: String,
    @SerialName("podcast_id") val podcastId: String,
    val guid: String,
    val title: String,
    val description: String = "",
    @SerialName("audio_url") val audioUrl: String,
    @SerialName("audio_mime") val audioMime: String = "audio/mpeg",
    @SerialName("audio_bytes") val audioBytes: Long = 0,
    @SerialName("duration_sec") val durationSec: Int = 0,
    @SerialName("image_url") val imageUrl: String = "",
    @SerialName("published_at") val publishedAt: String = ""
)

@Serializable
data class QueueUpdateDto(
    @SerialName("episode_ids") val episodeIds: List<String>,
    @SerialName("updated_at") val updatedAt: String
)

@Serializable
data class UserSettingsDto(
    @SerialName("activity_retention_days") val activityRetentionDays: Int = 30,
    @SerialName("updated_at") val updatedAt: String = ""
)

@Serializable
data class ActivityEventDto(
    val id: String,
    @SerialName("episode_id") val episodeId: String,
    @SerialName("podcast_id") val podcastId: String = "",
    @SerialName("episode_title") val episodeTitle: String = "",
    @SerialName("podcast_title") val podcastTitle: String = "",
    @SerialName("event_type") val eventType: String,
    @SerialName("position_sec") val positionSec: Double,
    @SerialName("occurred_at") val occurredAt: String,
    @SerialName("device_id") val deviceId: String = "",
    @SerialName("device_name") val deviceName: String = "",
    val platform: String = "",
    val source: String = "",
    @SerialName("created_at") val createdAt: String = ""
)

@Serializable
data class SyncRequestDto(
    val since: String = "",
    @SerialName("playback_updates") val playbackUpdates: List<PlaybackStateDto> = emptyList(),
    @SerialName("queue_update") val queueUpdate: QueueUpdateDto? = null,
    @SerialName("activity_events") val activityEvents: List<ActivityEventDto> = emptyList(),
    @SerialName("user_settings") val userSettings: UserSettingsDto? = null
)

@Serializable
data class SyncResponseDto(
    @SerialName("server_time") val serverTime: String,
    val podcasts: List<PodcastDto> = emptyList(),
    val episodes: List<EpisodeDto> = emptyList(),
    @SerialName("playback_states") val playbackStates: List<PlaybackStateDto> = emptyList(),
    val queue: List<String> = emptyList(),
    val segments: List<SegmentDto> = emptyList(),
    @SerialName("activity_events") val activityEvents: List<ActivityEventDto> = emptyList(),
    @SerialName("user_settings") val userSettings: UserSettingsDto? = null
)

@Serializable
data class SearchResultDto(
    @SerialName("feed_url") val feedUrl: String,
    val title: String,
    val author: String = "",
    @SerialName("artwork_url") val artworkUrl: String = "",
    val genre: String = ""
)

@Serializable
private data class SearchResponseDto(val results: List<SearchResultDto> = emptyList())

@Serializable
private data class SubscribeRequestDto(@SerialName("feed_url") val feedUrl: String)

@Serializable
private data class UpdateFiltersRequestDto(
    @SerialName("include_filter") val includeFilter: String,
    @SerialName("exclude_filter") val excludeFilter: String
)

@Serializable
private data class UpdateEpisodeStateRequestDto(
    @SerialName("position_sec") val positionSec: Double,
    @SerialName("duration_sec") val durationSec: Double,
    val played: Boolean,
    @SerialName("updated_at") val updatedAt: String
)

@Serializable
data class UpdateEpisodeStateResponseDto(
    val applied: Boolean = false,
    @SerialName("playback_state") val playbackState: PlaybackStateDto? = null
)

@Serializable
private data class CreateActivityRequestDto(val events: List<ActivityEventDto>)

@Serializable
private data class ErrorDto(val error: String = "Request failed")

class FoonpodApi {
    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

    val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    suspend fun health(serverUrl: String): HealthDto =
        executeJson(serverUrl, "/api/v1/health", "GET", null, null)

    suspend fun authStatus(serverUrl: String): AuthStatusDto =
        executeJson(serverUrl, "/api/v1/auth/status", "GET", null, null)

    suspend fun login(serverUrl: String, req: AuthRequestDto): AuthResponseDto =
        executeJson(serverUrl, "/api/v1/auth/login", "POST", null, json.encodeToString(req))

    suspend fun register(serverUrl: String, req: AuthRequestDto): AuthResponseDto =
        executeJson(serverUrl, "/api/v1/auth/register", "POST", null, json.encodeToString(req))

    suspend fun sync(serverUrl: String, token: String, req: SyncRequestDto): SyncResponseDto =
        executeJson(serverUrl, "/api/v1/sync", "POST", token, json.encodeToString(req))

    suspend fun createActivity(serverUrl: String, token: String, events: List<ActivityEventDto>) {
        val body = json.encodeToString(CreateActivityRequestDto(events))
        executeRaw(serverUrl, "/api/v1/activity", "POST", token, body)
    }

    suspend fun clearActivity(serverUrl: String, token: String) {
        executeRaw(serverUrl, "/api/v1/activity", "DELETE", token, null)
    }

    suspend fun updateSettings(serverUrl: String, token: String, settings: UserSettingsDto) {
        val body = json.encodeToString(settings)
        executeRaw(serverUrl, "/api/v1/settings", "PUT", token, body)
    }

    suspend fun updateEpisodeState(
        serverUrl: String,
        token: String,
        state: PlaybackStateDto
    ): UpdateEpisodeStateResponseDto {
        val body = json.encodeToString(
            UpdateEpisodeStateRequestDto(
                positionSec = state.positionSec,
                durationSec = state.durationSec,
                played = state.played,
                updatedAt = state.updatedAt
            )
        )
        return executeJson(
            serverUrl,
            "/api/v1/episodes/${state.episodeId}/state",
            "PUT",
            token,
            body
        )
    }

    suspend fun search(serverUrl: String, token: String, query: String): List<SearchResultDto> {
        val encoded = URLEncoder.encode(query, "UTF-8")
        val res: SearchResponseDto =
            executeJson(serverUrl, "/api/v1/search?q=$encoded", "GET", token, null)
        return res.results
    }

    suspend fun subscribe(serverUrl: String, token: String, feedUrl: String) {
        val body = json.encodeToString(SubscribeRequestDto(feedUrl))
        executeRaw(serverUrl, "/api/v1/podcasts", "POST", token, body)
    }

    suspend fun unsubscribe(serverUrl: String, token: String, podcastId: String) {
        executeRaw(serverUrl, "/api/v1/podcasts/$podcastId", "DELETE", token, null)
    }

    suspend fun updatePodcastFilters(
        serverUrl: String,
        token: String,
        podcastId: String,
        includeFilter: String,
        excludeFilter: String
    ) {
        val body = json.encodeToString(UpdateFiltersRequestDto(includeFilter, excludeFilter))
        executeRaw(serverUrl, "/api/v1/podcasts/$podcastId/filters", "PUT", token, body)
    }

    suspend fun refreshPodcast(serverUrl: String, token: String, podcastId: String) {
        executeRaw(serverUrl, "/api/v1/podcasts/$podcastId/refresh", "POST", token, "{}")
    }

    suspend fun triggerAdDetect(serverUrl: String, token: String, episodeId: String, force: Boolean = false) {
        val q = if (force) "?force=true" else ""
        executeRaw(serverUrl, "/api/v1/episodes/$episodeId/detect-ads$q", "POST", token, "{}")
    }

    suspend fun deleteSegment(serverUrl: String, token: String, segmentId: String) {
        executeRaw(serverUrl, "/api/v1/segments/$segmentId", "DELETE", token, null)
    }

    suspend fun getTranscript(serverUrl: String, token: String, episodeId: String): EpisodeTranscriptDto? {
        return try {
            executeJson(serverUrl, "/api/v1/episodes/$episodeId/transcript", "GET", token, null)
        } catch (_: IOException) {
            null
        }
    }

    private suspend inline fun <reified T> executeJson(
        serverUrl: String,
        path: String,
        method: String,
        token: String?,
        body: String?
    ): T {
        val raw = executeRaw(serverUrl, path, method, token, body)
        return json.decodeFromString(raw)
    }

    private suspend fun executeRaw(
        serverUrl: String,
        path: String,
        method: String,
        token: String?,
        body: String?
    ): String = withContext(Dispatchers.IO) {
        val url = serverUrl.trimEnd('/') + path
        val builder = Request.Builder().url(url)
        if (!token.isNullOrBlank()) {
            builder.header("Authorization", "Bearer $token")
        }
        when (method) {
            "GET" -> builder.get()
            "DELETE" -> builder.delete()
            "POST" -> builder.post((body ?: "").toRequestBody(jsonMediaType))
            "PUT" -> builder.put((body ?: "").toRequestBody(jsonMediaType))
        }
        httpClient.newCall(builder.build()).execute().use { resp ->
            val text = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) {
                val msg = runCatching { json.decodeFromString<ErrorDto>(text).error }
                    .getOrDefault("HTTP ${resp.code}")
                throw IOException(msg)
            }
            text
        }
    }
}
