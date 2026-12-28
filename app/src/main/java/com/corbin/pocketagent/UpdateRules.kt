package com.corbin.pocketagent

import android.content.Context
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** Pure rules for update checks and the one-time What's new card (piece 26, piece 71b). */
object UpdateRules {
    const val CHECK_EVERY_MS = 10 * 60 * 1000L
    const val AWAY_MS = 30 * 1000L

    /** Check when never checked, or 10 min passed, or the app was away 30 s or more. Never during work. */
    fun shouldCheck(now: Long, lastCheckAt: Long, leftAt: Long, busy: Boolean, updateBusy: Boolean): Boolean {
        if (busy || updateBusy) return false
        if (lastCheckAt <= 0L) return true
        // Piece 60: at most one check every 10 minutes, even after a short return to the app.
        return now - lastCheckAt >= CHECK_EVERY_MS
    }

    /** Remembers Skip for one version until a newer version appears. */
    fun isSkipped(version: String, skippedVersion: String): Boolean {
        val a = Updater.parts(version) ?: return false
        val b = Updater.parts(skippedVersion) ?: return false
        for (i in 0..2) {
            if (a[i] != b[i]) return a[i] < b[i]
        }
        return true
    }

    /**
     * What's new appears once per version after an update, only in Normal mode.
     * A blank seen version means a fresh install or an upgrade from a build that did not save it,
     * so the card shows once on that first start too and then never again for the same version.
     */
    fun shouldShowWhatsNew(lastSeenVersion: String, currentVersion: String, abliterated: Boolean): Boolean {
        return shouldShowWhatsNew(if (lastSeenVersion.isBlank()) emptySet() else setOf(lastSeenVersion.trim()), currentVersion, abliterated)
    }

    /** Shows once for each exact version; any version already seen suppresses it (also on downgrade). */
    fun shouldShowWhatsNew(seenVersions: Set<String>, currentVersion: String, abliterated: Boolean): Boolean {
        if (abliterated) return false
        val cur = currentVersion.trim()
        if (cur.isEmpty()) return false
        return seenVersions.none { it.trim() == cur }
    }

    fun isFailedVersion(candidate: String, failedVersion: String): Boolean {
        val a = Updater.parts(candidate) ?: return false
        val b = Updater.parts(failedVersion) ?: return false
        return a.contentEquals(b)
    }

    /** A failed install card is due once; after it was shown, automatic checks stay quiet. */
    fun failureCardDue(candidate: String, failedVersion: String, noticeShown: Boolean): Boolean =
        isFailedVersion(candidate, failedVersion) && !noticeShown

    fun failureCardSuppressed(candidate: String, failedVersion: String, noticeShown: Boolean): Boolean =
        isFailedVersion(candidate, failedVersion) && noticeShown

    fun formatCheckedAt(at: Long): String {
        if (at <= 0L) return "never"
        val fmt = SimpleDateFormat("yyyy-MM-dd HH:mm 'UTC'", Locale.US)
        fmt.timeZone = TimeZone.getTimeZone("UTC")
        return fmt.format(Date(at))
    }

    /** One plain state line for Settings > About. */
    fun aboutLine(currentVersion: String, latestVersion: String, lastCheckAt: Long, failedError: String): String {
        val cur = currentVersion.trim().ifEmpty { "unknown" }
        val latest = latestVersion.trim().ifEmpty { "not checked yet" }
        var line = "Your version: $cur · Latest version: $latest · Last checked: ${formatCheckedAt(lastCheckAt)}"
        val err = failedError.trim()
        if (err.isNotEmpty()) line += " · Last update failed: $err"
        return line
    }

    /** Reads the notes for one version from a CHANGELOG.md body. Empty when not found. */
    fun notesFromChangelog(markdown: String, version: String): List<String> {
        val versionRe = Regex("(?i)(^|[^0-9])v?" + Regex.escape(version.trim()) + "([^0-9]|$)")
        val lines = markdown.lines()
        var start = -1
        for (i in lines.indices) {
            val line = lines[i].trim()
            if (line.startsWith("## ") && versionRe.containsMatchIn(line)) { start = i; break }
        }
        if (start < 0) return emptyList()
        val notes = mutableListOf<String>()
        for (i in start + 1 until lines.size) {
            val raw = lines[i].trim()
            if (raw.startsWith("## ")) break
            if (!raw.startsWith("- ")) continue
            val text = cleanNote(raw.removePrefix("- ").trim())
            if (text.isEmpty()) continue
            notes.add(text)
            if (notes.size >= 6) break
        }
        return notes
    }

    fun cleanNote(raw: String): String {
        return raw
            .replace(Regex("\\*\\*"), "")
            .replace(Regex("`"), "")
            .replace(Regex("\\[([^\\]]+)\\]\\([^)]+\\)"), "$1")
            .replace(Regex("\\s+"), " ")
            .trim()
    }
}

data class PendingInstall(val release: Updater.Release, val at: Long)

/** Small saved values for updates. Local only; Abliterated never writes here. */
object UpdatePrefs {
    private const val FILE = "pocket_updates"
    private const val K_SKIPPED = "skipped_version"
    private const val K_SEEN = "seen_version"
    private const val K_SEEN_SET = "seen_versions"
    private const val K_LAST_CHECK = "last_check_at"
    private const val K_LATEST = "latest_version"
    private const val K_LAST_ERROR = "last_check_error"
    private const val K_FAILED_VERSION = "failed_version"
    private const val K_FAILED_ERROR = "failed_error"
    private const val K_FAILED_SHOWN = "failed_notice_shown"
    private const val K_PENDING_INSTALL = "pending_install"
    private const val K_MANUAL_PENDING = "manual_check_pending"

    private fun prefs(context: Context) = context.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun skipped(context: Context): String = prefs(context).getString(K_SKIPPED, "") ?: ""

    fun setSkipped(context: Context, version: String) {
        prefs(context).edit().putString(K_SKIPPED, version.trim()).commit()
    }

    fun seen(context: Context): String = prefs(context).getString(K_SEEN, "") ?: ""

    fun seenVersions(context: Context): Set<String> {
        val p = prefs(context)
        val out = (p.getStringSet(K_SEEN_SET, emptySet()) ?: emptySet()).map { it.trim() }.filter { it.isNotEmpty() }.toMutableSet()
        val old = p.getString(K_SEEN, "")?.trim().orEmpty()
        if (old.isNotEmpty()) out.add(old)
        return out
    }

    fun setSeen(context: Context, version: String) {
        val v = version.trim()
        if (v.isEmpty()) return
        val set = seenVersions(context).toMutableSet()
        set.add(v)
        prefs(context).edit().putStringSet(K_SEEN_SET, set).putString(K_SEEN, v).commit()
    }

    fun lastCheck(context: Context): Long = prefs(context).getLong(K_LAST_CHECK, 0L)

    fun setLastCheck(context: Context, at: Long) {
        prefs(context).edit().putLong(K_LAST_CHECK, at).commit()
    }

    fun latestVersion(context: Context): String = prefs(context).getString(K_LATEST, "") ?: ""

    fun setLatestVersion(context: Context, version: String) {
        prefs(context).edit().putString(K_LATEST, version.trim()).commit()
    }

    fun lastCheckError(context: Context): String = prefs(context).getString(K_LAST_ERROR, "") ?: ""

    fun setLastCheckError(context: Context, error: String) {
        prefs(context).edit().putString(K_LAST_ERROR, error.trim()).commit()
    }

    fun failedVersion(context: Context): String = prefs(context).getString(K_FAILED_VERSION, "") ?: ""

    fun failedError(context: Context): String = prefs(context).getString(K_FAILED_ERROR, "") ?: ""

    fun failedNoticeShown(context: Context): Boolean = prefs(context).getBoolean(K_FAILED_SHOWN, false)

    fun setFailed(context: Context, version: String, error: String, shown: Boolean) {
        prefs(context).edit()
            .putString(K_FAILED_VERSION, version.trim())
            .putString(K_FAILED_ERROR, error.trim())
            .putBoolean(K_FAILED_SHOWN, shown)
            .commit()
    }

    fun setFailedNoticeShown(context: Context, shown: Boolean) {
        prefs(context).edit().putBoolean(K_FAILED_SHOWN, shown).commit()
    }

    fun clearFailed(context: Context) {
        prefs(context).edit()
            .remove(K_FAILED_VERSION).remove(K_FAILED_ERROR).remove(K_FAILED_SHOWN)
            .commit()
    }

    fun setPendingInstall(context: Context, release: Updater.Release, at: Long) {
        val o = JSONObject()
            .put("version", release.version).put("size", release.size).put("url", release.apkUrl)
            .put("sha256", release.sha256).put("at", at)
        prefs(context).edit().putString(K_PENDING_INSTALL, o.toString()).commit()
    }

    fun pendingInstall(context: Context): PendingInstall? {
        val raw = prefs(context).getString(K_PENDING_INSTALL, "") ?: return null
        if (raw.isBlank()) return null
        return try {
            val o = JSONObject(raw)
            val version = o.optString("version", "").trim()
            if (version.isEmpty()) null
            else PendingInstall(
                Updater.Release(version, o.optLong("size", 0L), o.optString("url", ""), o.optString("sha256", "")),
                o.optLong("at", 0L)
            )
        } catch (e: Exception) { null }
    }

    fun clearPendingInstall(context: Context) {
        prefs(context).edit().remove(K_PENDING_INSTALL).commit()
    }

    fun manualCheckPending(context: Context): Boolean = prefs(context).getBoolean(K_MANUAL_PENDING, false)

    fun setManualCheckPending(context: Context, pending: Boolean) {
        prefs(context).edit().putBoolean(K_MANUAL_PENDING, pending).commit()
    }
}
