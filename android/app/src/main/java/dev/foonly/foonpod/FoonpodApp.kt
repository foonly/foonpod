package dev.foonly.foonpod

import android.app.Application
import android.net.Uri
import coil.ImageLoader
import coil.ImageLoaderFactory
import coil.intercept.Interceptor
import dev.foonly.foonpod.data.FoonpodRepository
import dev.foonly.foonpod.data.local.FoonpodDatabase
import dev.foonly.foonpod.data.local.PrefsStore
import dev.foonly.foonpod.data.remote.FoonpodApi
import dev.foonly.foonpod.work.SyncWorker

class FoonpodApp : Application(), ImageLoaderFactory {
    lateinit var repository: FoonpodRepository
        private set

    override fun onCreate() {
        super.onCreate()
        repository = FoonpodRepository(
            context = this,
            db = FoonpodDatabase.getInstance(this),
            prefs = PrefsStore(this),
            api = FoonpodApi()
        )
        SyncWorker.schedulePeriodic(this)
    }

    override fun newImageLoader(): ImageLoader {
        val upgradeHttpToHttps = Interceptor { chain ->
            val data = chain.request.data
            val upgraded: Any? = when {
                data is String && data.startsWith("http://", ignoreCase = true) ->
                    "https://" + data.substring(7)
                data is Uri && data.scheme.equals("http", ignoreCase = true) ->
                    data.buildUpon().scheme("https").build()
                else -> null
            }
            if (upgraded != null) {
                chain.proceed(chain.request.newBuilder().data(upgraded).build())
            } else {
                chain.proceed(chain.request)
            }
        }
        return ImageLoader.Builder(this)
            .components {
                add(upgradeHttpToHttps)
            }
            .build()
    }
}
