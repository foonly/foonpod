package dev.foonly.foonpod

import android.app.Application
import dev.foonly.foonpod.data.FoonpodRepository
import dev.foonly.foonpod.data.local.FoonpodDatabase
import dev.foonly.foonpod.data.local.PrefsStore
import dev.foonly.foonpod.data.remote.FoonpodApi
import dev.foonly.foonpod.work.SyncWorker

class FoonpodApp : Application() {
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
}
