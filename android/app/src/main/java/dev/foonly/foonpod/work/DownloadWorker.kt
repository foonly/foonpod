package dev.foonly.foonpod.work

import android.content.Context
import androidx.work.*
import dev.foonly.foonpod.FoonpodApp
import dev.foonly.foonpod.data.local.DownloadEntity
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Request
import java.io.FileOutputStream

class DownloadWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val repo = (applicationContext as FoonpodApp).repository
        val singleEpisodeId = inputData.getString(KEY_EPISODE_ID)

        val targetIds = if (!singleEpisodeId.isNullOrBlank()) {
            listOf(singleEpisodeId)
        } else {
            // Auto-download episodes in the synced queue
            repo.dao.getQueueIds()
        }

        var hadFailure = false
        for (epId in targetIds) {
            val existing = repo.dao.getDownload(epId)
            if (existing?.status == "completed" && repo.episodeFile(epId).exists()) {
                continue
            }
            val details = repo.dao.getEpisodeWithDetails(epId) ?: continue
            val destFile = repo.episodeFile(epId)
            val tmpFile = repo.episodeFile("$epId.part")

            repo.dao.upsertDownload(
                DownloadEntity(
                    episodeId = epId,
                    localPath = destFile.absolutePath,
                    status = "downloading",
                    progress = 0,
                    sizeBytes = 0
                )
            )

            try {
                // Prefer server pass-through stream so DAI audio matches server ad-skip timestamps
                val session = repo.prefs.getSession()
                val reqBuilder = if (session != null) {
                    Request.Builder()
                        .url("${session.serverUrl.trimEnd('/')}/api/v1/episodes/$epId/stream")
                        .header("Authorization", "Bearer ${session.token}")
                } else {
                    Request.Builder().url(details.episode.audioUrl)
                }
                val req = reqBuilder
                    .header("User-Agent", "Foonpod-Android/1.0")
                    .build()

                repo.api.httpClient.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) {
                        throw IllegalStateException("HTTP ${resp.code}")
                    }
                    val body = resp.body ?: throw IllegalStateException("Empty body")
                    val total = body.contentLength().takeIf { it > 0 } ?: details.episode.audioBytes
                    var downloaded = 0L
                    var lastPct = -1

                    body.byteStream().use { input ->
                        FileOutputStream(tmpFile).use { output ->
                            val buf = ByteArray(16 * 1024)
                            while (true) {
                                val read = input.read(buf)
                                if (read == -1) break
                                output.write(buf, 0, read)
                                downloaded += read
                                if (total > 0) {
                                    val pct = ((downloaded * 100) / total).toInt().coerceIn(0, 99)
                                    if (pct >= lastPct + 5) {
                                        lastPct = pct
                                        repo.dao.upsertDownload(
                                            DownloadEntity(
                                                episodeId = epId,
                                                localPath = destFile.absolutePath,
                                                status = "downloading",
                                                progress = pct,
                                                sizeBytes = downloaded
                                            )
                                        )
                                    }
                                }
                            }
                        }
                    }

                    if (destFile.exists()) destFile.delete()
                    tmpFile.renameTo(destFile)
                    repo.dao.upsertDownload(
                        DownloadEntity(
                            episodeId = epId,
                            localPath = destFile.absolutePath,
                            status = "completed",
                            progress = 100,
                            sizeBytes = destFile.length()
                        )
                    )
                }
            } catch (_: Exception) {
                tmpFile.delete()
                repo.dao.upsertDownload(
                    DownloadEntity(
                        episodeId = epId,
                        localPath = destFile.absolutePath,
                        status = "failed",
                        progress = 0,
                        sizeBytes = 0
                    )
                )
                hadFailure = true
            }
        }

        if (hadFailure && !singleEpisodeId.isNullOrBlank()) Result.retry() else Result.success()
    }

    companion object {
        private const val KEY_EPISODE_ID = "episode_id"
        private const val QUEUE_DOWNLOAD_WORK = "foonpod_queue_wifi_downloads"

        fun enqueueEpisode(context: Context, episodeId: String) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = OneTimeWorkRequestBuilder<DownloadWorker>()
                .setConstraints(constraints)
                .setInputData(workDataOf(KEY_EPISODE_ID to episodeId))
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(
                "download_$episodeId",
                ExistingWorkPolicy.KEEP,
                req
            )
        }

        fun enqueueQueueAutoDownload(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.UNMETERED)
                .build()
            val req = OneTimeWorkRequestBuilder<DownloadWorker>()
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(
                QUEUE_DOWNLOAD_WORK,
                ExistingWorkPolicy.KEEP,
                req
            )
        }
    }
}
