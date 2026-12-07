package dev.foonly.foonpod.ui

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.res.Configuration
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat

@Immutable
data class FoonpodSemanticColors(
    val activeEpisodeContainer: Color,
    val localBadgeBg: Color,
    val localBadgeFg: Color,
    val adBadgeBg: Color,
    val adBadgeFg: Color,
    val insertedBadgeBg: Color,
    val insertedBadgeFg: Color,
    val selfPromoBadgeBg: Color,
    val selfPromoBadgeFg: Color,
    val downloadedIconTint: Color,
    val segmentsOpenTint: Color
)

private val DarkSemanticColors = FoonpodSemanticColors(
    activeEpisodeContainer = Color(0xFF1E1B4B),
    localBadgeBg = Color(0xFF064E3B),
    localBadgeFg = Color(0xFF6EE7B7),
    adBadgeBg = Color(0xFF451A03),
    adBadgeFg = Color(0xFFFCD34D),
    insertedBadgeBg = Color(0xFF4C0519),
    insertedBadgeFg = Color(0xFFFDA4AF),
    selfPromoBadgeBg = Color(0xFF2E1065),
    selfPromoBadgeFg = Color(0xFFC4B5FD),
    downloadedIconTint = Color(0xFF34D399),
    segmentsOpenTint = Color(0xFFFBBF24)
)

private val LightSemanticColors = FoonpodSemanticColors(
    activeEpisodeContainer = Color(0xFFEEF2FF),
    localBadgeBg = Color(0xFFD1FAE5),
    localBadgeFg = Color(0xFF065F46),
    adBadgeBg = Color(0xFFFEF3C7),
    adBadgeFg = Color(0xFF92400E),
    insertedBadgeBg = Color(0xFFFFE4E6),
    insertedBadgeFg = Color(0xFF9F1239),
    selfPromoBadgeBg = Color(0xFFEDE9FE),
    selfPromoBadgeFg = Color(0xFF5B21B6),
    downloadedIconTint = Color(0xFF059669),
    segmentsOpenTint = Color(0xFFD97706)
)

val LocalFoonpodColors = staticCompositionLocalOf { DarkSemanticColors }

private val FoonpodDarkColors = darkColorScheme(
    primary = Color(0xFF6366F1),
    onPrimary = Color.White,
    primaryContainer = Color(0xFF1E1B4B),
    onPrimaryContainer = Color(0xFFE0E7FF),
    secondary = Color(0xFFF59E0B),
    onSecondary = Color.Black,
    background = Color(0xFF09090B),
    onBackground = Color(0xFFF4F4F5),
    surface = Color(0xFF18181B),
    onSurface = Color(0xFFF4F4F5),
    surfaceVariant = Color(0xFF27272A),
    onSurfaceVariant = Color(0xFFA1A1AA),
    outline = Color(0xFF3F3F46),
    outlineVariant = Color(0xFF27272A)
)

private val FoonpodLightColors = lightColorScheme(
    primary = Color(0xFF4F46E5),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFE0E7FF),
    onPrimaryContainer = Color(0xFF312E81),
    secondary = Color(0xFFD97706),
    onSecondary = Color.White,
    background = Color(0xFFFAFAFA),
    onBackground = Color(0xFF18181B),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF18181B),
    surfaceVariant = Color(0xFFF4F4F5),
    onSurfaceVariant = Color(0xFF52525B),
    outline = Color(0xFFD4D4D8),
    outlineVariant = Color(0xFFE4E4E7)
)

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

@Composable
fun FoonpodTheme(
    themeMode: String = "system",
    content: @Composable () -> Unit
) {
    val nightModeMask = LocalConfiguration.current.uiMode and Configuration.UI_MODE_NIGHT_MASK
    // Follow system setting, falling back to dark when night mode is unspecified
    val systemDark = nightModeMask != Configuration.UI_MODE_NIGHT_NO
    val darkTheme = when (themeMode) {
        "dark" -> true
        "light" -> false
        else -> systemDark
    }

    val colorScheme = if (darkTheme) FoonpodDarkColors else FoonpodLightColors
    val semanticColors = if (darkTheme) DarkSemanticColors else LightSemanticColors

    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val activity = view.context.findActivity()
            if (activity != null) {
                val window = activity.window
                val barColor = colorScheme.background.toArgb()
                @Suppress("DEPRECATION")
                window.statusBarColor = barColor
                @Suppress("DEPRECATION")
                window.navigationBarColor = barColor
                val controller = WindowCompat.getInsetsController(window, view)
                controller.isAppearanceLightStatusBars = !darkTheme
                controller.isAppearanceLightNavigationBars = !darkTheme
            }
        }
    }

    CompositionLocalProvider(LocalFoonpodColors provides semanticColors) {
        MaterialTheme(
            colorScheme = colorScheme,
            content = content
        )
    }
}

fun formatDuration(seconds: Double): String {
    if (seconds <= 0.0 || seconds.isNaN()) return "0:00"
    val total = seconds.toLong()
    val h = total / 3600
    val m = (total % 3600) / 60
    val s = total % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}
