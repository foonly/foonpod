package dev.foonly.foonpod.data

object VersionCompat {
    /**
     * Extracts the leading numeric major version from a semver-like string
     * (e.g. "2.0.0", "v2.1.3-beta", "1.0"). Returns null for non-numeric strings like "dev".
     */
    fun parseMajorVersion(version: String): Int? {
        val cleaned = version.trim().removePrefix("v").removePrefix("V")
        if (cleaned.isEmpty()) return null
        val majorPart = cleaned.substringBefore('.').substringBefore('-').substringBefore('+')
        return majorPart.toIntOrNull()
    }

    /**
     * Returns true when the server's major version is strictly greater than the client's major version,
     * indicating a breaking backend upgrade that requires updating the Android app.
     */
    fun isServerMajorNewer(clientVersion: String, serverVersion: String): Boolean {
        val clientMajor = parseMajorVersion(clientVersion) ?: return false
        val serverMajor = parseMajorVersion(serverVersion) ?: return false
        return serverMajor > clientMajor
    }
}
