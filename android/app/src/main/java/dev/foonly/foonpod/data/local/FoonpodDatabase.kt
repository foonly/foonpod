package dev.foonly.foonpod.data.local

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

@Database(
    entities = [
        PodcastEntity::class,
        EpisodeEntity::class,
        PlaybackStateEntity::class,
        PendingPlaybackEntity::class,
        QueueItemEntity::class,
        SegmentEntity::class,
        DownloadEntity::class,
        ActivityEventEntity::class
    ],
    version = 4,
    exportSchema = false
)
abstract class FoonpodDatabase : RoomDatabase() {
    abstract fun dao(): FoonpodDao

    companion object {
        @Volatile
        private var INSTANCE: FoonpodDatabase? = null

        fun getInstance(context: Context): FoonpodDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    FoonpodDatabase::class.java,
                    "foonpod.db"
                ).fallbackToDestructiveMigration().build().also { INSTANCE = it }
            }
        }
    }
}
