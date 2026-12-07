package dev.foonly.foonpod.playback

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin

/**
 * Plays a short, gentle two-note rising chime (C5 -> G5) without requesting audio focus,
 * so it mixes cleanly over podcast speech when an ad segment is auto-skipped.
 */
object AdSkipSoundPlayer {
    private const val SAMPLE_RATE = 44_100
    private const val TOTAL_DURATION_MS = 180
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    private val pcmSamples: ShortArray by lazy { generateChimePcm() }

    fun play() {
        scope.launch {
            runCatching {
                val samples = pcmSamples
                val bufferBytes = samples.size * 2
                val attrs = AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
                val format = AudioFormat.Builder()
                    .setSampleRate(SAMPLE_RATE)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()

                val track = AudioTrack.Builder()
                    .setAudioAttributes(attrs)
                    .setAudioFormat(format)
                    .setBufferSizeInBytes(bufferBytes)
                    .setTransferMode(AudioTrack.MODE_STATIC)
                    .build()

                try {
                    track.write(samples, 0, samples.size)
                    track.play()
                    delay(TOTAL_DURATION_MS + 60L)
                } finally {
                    runCatching { track.stop() }
                    track.release()
                }
            }
        }
    }

    private fun generateChimePcm(): ShortArray {
        val totalSamples = (SAMPLE_RATE * TOTAL_DURATION_MS) / 1000
        val out = ShortArray(totalSamples)
        val peakAmplitude = 0.22 * Short.MAX_VALUE

        // Note 1: C5 (523.25 Hz) from 0ms to 85ms
        // Note 2: G5 (783.99 Hz) from 65ms to 180ms
        val note1Start = 0.0
        val note1Dur = 0.085
        val note2Start = 0.065
        val note2Dur = 0.115

        for (i in 0 until totalSamples) {
            val t = i.toDouble() / SAMPLE_RATE
            var sample = 0.0

            if (t >= note1Start && t < note1Start + note1Dur) {
                val localT = t - note1Start
                val env = envelope(localT, note1Dur, decayRate = 28.0)
                sample += sin(2.0 * PI * 523.25 * localT) * env * 0.85
            }
            if (t >= note2Start && t < note2Start + note2Dur) {
                val localT = t - note2Start
                val env = envelope(localT, note2Dur, decayRate = 22.0)
                sample += sin(2.0 * PI * 783.99 * localT) * env
            }

            val scaled = (sample * peakAmplitude).toInt().coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt())
            out[i] = scaled.toShort()
        }
        return out
    }

    private fun envelope(localT: Double, duration: Double, decayRate: Double): Double {
        val attack = 0.008
        val release = 0.015
        val attackGain = if (localT < attack) localT / attack else 1.0
        val releaseGain = if (localT > duration - release) ((duration - localT) / release).coerceAtLeast(0.0) else 1.0
        return attackGain * releaseGain * exp(-decayRate * localT)
    }
}
