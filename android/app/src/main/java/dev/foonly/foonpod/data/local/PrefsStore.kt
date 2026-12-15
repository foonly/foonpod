package dev.foonly.foonpod.data.local

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.floatPreferencesKey
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

private val Context.dataStore by preferencesDataStore(name = "foonpod_prefs")

data class UserSession(
    val serverUrl: String,
    val token: String,
    val deviceId: String,
    val username: String
)

data class AppPrefs(
    val autoSkipAds: Boolean = true,
    val skipHostRead: Boolean = true,
    val skipInsertedAd: Boolean = true,
    val skipSelfSponsor: Boolean = true,
    val adSkipSound: Boolean = true,
    val autoDownloadQueueWifi: Boolean = true,
    val autoDeletePlayed: Boolean = true,
    val playbackSpeed: Float = 1.0f,
    val lastSyncedAt: String = "",
    val themeMode: String = "system",
    val activityRetentionDays: Int = 30
)

class PrefsStore(private val context: Context) {
    private object Keys {
        val SERVER_URL = stringPreferencesKey("server_url")
        val TOKEN = stringPreferencesKey("token")
        val DEVICE_ID = stringPreferencesKey("device_id")
        val USERNAME = stringPreferencesKey("username")
        val SYNC_CURSOR = stringPreferencesKey("sync_cursor")
        val PENDING_QUEUE_UPDATED_AT = stringPreferencesKey("pending_queue_updated_at")
        val PENDING_SETTINGS_UPDATED_AT = stringPreferencesKey("pending_settings_updated_at")
        val AUTO_SKIP_ADS = booleanPreferencesKey("auto_skip_ads")
        val SKIP_HOST_READ = booleanPreferencesKey("skip_host_read")
        val SKIP_INSERTED_AD = booleanPreferencesKey("skip_inserted_ad")
        val SKIP_SELF_SPONSOR = booleanPreferencesKey("skip_self_sponsor")
        val AD_SKIP_SOUND = booleanPreferencesKey("ad_skip_sound")
        val AUTO_DOWNLOAD_QUEUE_WIFI = booleanPreferencesKey("auto_download_queue_wifi")
        val AUTO_DELETE_PLAYED = booleanPreferencesKey("auto_delete_played")
        val PLAYBACK_SPEED = floatPreferencesKey("playback_speed")
        val LAST_SYNCED_AT = stringPreferencesKey("last_synced_at")
        val THEME_MODE = stringPreferencesKey("theme_mode")
        val ACTIVITY_RETENTION_DAYS = intPreferencesKey("activity_retention_days")
    }

    val sessionFlow: Flow<UserSession?> = context.dataStore.data.map { p ->
        val token = p[Keys.TOKEN].orEmpty()
        val serverUrl = p[Keys.SERVER_URL].orEmpty()
        if (token.isBlank() || serverUrl.isBlank()) null
        else UserSession(
            serverUrl = serverUrl,
            token = token,
            deviceId = p[Keys.DEVICE_ID].orEmpty(),
            username = p[Keys.USERNAME].orEmpty()
        )
    }

    val prefsFlow: Flow<AppPrefs> = context.dataStore.data.map { p ->
        val rawTheme = p[Keys.THEME_MODE]
        val themeMode = if (rawTheme == "system" || rawTheme == "dark" || rawTheme == "light") {
            rawTheme
        } else {
            "system"
        }
        AppPrefs(
            autoSkipAds = p[Keys.AUTO_SKIP_ADS] ?: true,
            skipHostRead = p[Keys.SKIP_HOST_READ] ?: true,
            skipInsertedAd = p[Keys.SKIP_INSERTED_AD] ?: true,
            skipSelfSponsor = p[Keys.SKIP_SELF_SPONSOR] ?: true,
            adSkipSound = p[Keys.AD_SKIP_SOUND] ?: true,
            autoDownloadQueueWifi = p[Keys.AUTO_DOWNLOAD_QUEUE_WIFI] ?: true,
            autoDeletePlayed = p[Keys.AUTO_DELETE_PLAYED] ?: true,
            playbackSpeed = p[Keys.PLAYBACK_SPEED] ?: 1.0f,
            lastSyncedAt = p[Keys.LAST_SYNCED_AT].orEmpty(),
            themeMode = themeMode,
            activityRetentionDays = (p[Keys.ACTIVITY_RETENTION_DAYS] ?: 30).coerceIn(1, 3650)
        )
    }

    suspend fun getSession(): UserSession? = sessionFlow.first()

    suspend fun saveSession(session: UserSession) {
        context.dataStore.edit { p ->
            p[Keys.SERVER_URL] = session.serverUrl.trimEnd('/')
            p[Keys.TOKEN] = session.token
            p[Keys.DEVICE_ID] = session.deviceId
            p[Keys.USERNAME] = session.username
            p[Keys.SYNC_CURSOR] = ""
        }
    }

    suspend fun clearSession() {
        context.dataStore.edit { p ->
            p.remove(Keys.TOKEN)
            p.remove(Keys.DEVICE_ID)
            p.remove(Keys.USERNAME)
            p.remove(Keys.SYNC_CURSOR)
            p.remove(Keys.PENDING_QUEUE_UPDATED_AT)
            p.remove(Keys.PENDING_SETTINGS_UPDATED_AT)
            p.remove(Keys.LAST_SYNCED_AT)
        }
    }

    suspend fun getSyncCursor(): String = context.dataStore.data.first()[Keys.SYNC_CURSOR].orEmpty()

    suspend fun saveSyncCursor(cursor: String) {
        context.dataStore.edit { p ->
            p[Keys.SYNC_CURSOR] = cursor
            p[Keys.LAST_SYNCED_AT] = cursor
        }
    }

    suspend fun getPendingQueueUpdatedAt(): String? =
        context.dataStore.data.first()[Keys.PENDING_QUEUE_UPDATED_AT]?.takeIf { it.isNotBlank() }

    suspend fun setPendingQueueUpdatedAt(ts: String?) {
        context.dataStore.edit { p ->
            if (ts == null) p.remove(Keys.PENDING_QUEUE_UPDATED_AT)
            else p[Keys.PENDING_QUEUE_UPDATED_AT] = ts
        }
    }

    suspend fun setAutoSkipAds(enabled: Boolean) {
        context.dataStore.edit { it[Keys.AUTO_SKIP_ADS] = enabled }
    }

    suspend fun setSkipHostRead(enabled: Boolean) {
        context.dataStore.edit { it[Keys.SKIP_HOST_READ] = enabled }
    }

    suspend fun setSkipInsertedAd(enabled: Boolean) {
        context.dataStore.edit { it[Keys.SKIP_INSERTED_AD] = enabled }
    }

    suspend fun setSkipSelfSponsor(enabled: Boolean) {
        context.dataStore.edit { it[Keys.SKIP_SELF_SPONSOR] = enabled }
    }

    suspend fun setAdSkipSound(enabled: Boolean) {
        context.dataStore.edit { it[Keys.AD_SKIP_SOUND] = enabled }
    }

    suspend fun setAutoDownloadQueueWifi(enabled: Boolean) {
        context.dataStore.edit { it[Keys.AUTO_DOWNLOAD_QUEUE_WIFI] = enabled }
    }

    suspend fun setAutoDeletePlayed(enabled: Boolean) {
        context.dataStore.edit { it[Keys.AUTO_DELETE_PLAYED] = enabled }
    }

    suspend fun setPlaybackSpeed(speed: Float) {
        context.dataStore.edit { it[Keys.PLAYBACK_SPEED] = speed }
    }

    suspend fun setThemeMode(mode: String) {
        val normalized = if (mode == "dark" || mode == "light" || mode == "system") mode else "system"
        context.dataStore.edit { it[Keys.THEME_MODE] = normalized }
    }

    suspend fun setActivityRetentionDays(days: Int, pendingUpdatedAt: String? = null) {
        val clamped = days.coerceIn(1, 3650)
        context.dataStore.edit { p ->
            p[Keys.ACTIVITY_RETENTION_DAYS] = clamped
            if (pendingUpdatedAt != null) {
                p[Keys.PENDING_SETTINGS_UPDATED_AT] = pendingUpdatedAt
            }
        }
    }

    suspend fun getPendingSettingsUpdatedAt(): String? =
        context.dataStore.data.first()[Keys.PENDING_SETTINGS_UPDATED_AT]?.takeIf { it.isNotBlank() }

    suspend fun clearPendingSettingsUpdatedAt() {
        context.dataStore.edit { it.remove(Keys.PENDING_SETTINGS_UPDATED_AT) }
    }

    suspend fun getPrefs(): AppPrefs = prefsFlow.first()
}
