package dev.foonly.foonpod.data

private fun splitFilterTerms(raw: String): List<String> {
    if (raw.isBlank()) return emptyList()
    return raw.split(',', '\n', '\r')
        .map { it.trim().lowercase() }
        .filter { it.isNotEmpty() }
}

fun hasEpisodeFilter(includeFilter: String, excludeFilter: String): Boolean =
    splitFilterTerms(includeFilter).isNotEmpty() || splitFilterTerms(excludeFilter).isNotEmpty()

fun matchesEpisodeFilter(title: String, includeFilter: String, excludeFilter: String): Boolean {
    val inc = splitFilterTerms(includeFilter)
    val exc = splitFilterTerms(excludeFilter)
    if (inc.isEmpty() && exc.isEmpty()) return true

    val lower = title.lowercase()
    if (inc.isNotEmpty() && inc.none { lower.contains(it) }) {
        return false
    }
    if (exc.any { lower.contains(it) }) {
        return false
    }
    return true
}
