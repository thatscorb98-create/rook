package com.corbin.pocketagent

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * In-app update check and APK handoff for Android.
 * Reads the public GitHub releases API with no key. Nothing installs until Update is tapped.
 */
object Updater {
    const val REPO = "thatscorb98-create/rook"
    const val RELEASES_PATH = "/repos/$REPO/releases?per_page=30"
    const val APK_NAME = "pocket-agent.apk"

    data class Release(val version: String, val size: Long, val apkUrl: String, val sha256: String = "", val assetId: Long = 0L)

    sealed class Check {
        data class Available(val release: Release) : Check()
        object None : Check()
        data class Failed(val error: String) : Check()
    }

    private fun oneLine(text: String): String =
        text.replace(Regex("\\s+"), " ").trim().take(300)

    private fun digestHex(value: String?): String {
        val m = Regex("^sha256:([0-9a-fA-F]{64})$").find((value ?: "").trim()) ?: return ""
        return m.groupValues[1].lowercase()
    }

    fun releaseUrl(version: String): String = "https://github.com/$REPO/releases/tag/v${version.trim().removePrefix("v")}"

    fun sha256(file: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buf = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                md.update(buf, 0, n)
            }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    fun verify(file: File, expected: String): Boolean {
        if (!file.exists() || file.length() <= 0L) return false
        val want = expected.trim().lowercase().removePrefix("sha256:")
        if (want.length != 64) return false
        return try { sha256(file) == want } catch (e: Exception) { false }
    }

    fun parts(version: String): IntArray? {
        val m = Regex("^v?(\\d+)\\.(\\d+)\\.(\\d+)(?:[-+].*)?$").find(version.trim()) ?: return null
        return intArrayOf(m.groupValues[1].toInt(), m.groupValues[2].toInt(), m.groupValues[3].toInt())
    }

    fun isNewer(latest: String, current: String): Boolean {
        val a = parts(latest) ?: return false
        val b = parts(current) ?: return false
        for (i in 0..2) {
            if (a[i] != b[i]) return a[i] > b[i]
        }
        return false
    }

    /** Picks the newest published v* release with an APK that is newer than currentVersion. */
    fun pick(releasesJson: String, currentVersion: String): Check {
        return try {
            val arr = JSONArray(releasesJson)
            var bestVersion = ""
            var best: JSONObject? = null
            var bestAsset: JSONObject? = null
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                if (o.optBoolean("draft", false) || o.optBoolean("prerelease", false)) continue
                val tag = o.optString("tag_name", "")
                val version = Regex("^v(\\d+\\.\\d+\\.\\d+)$").find(tag)?.groupValues?.get(1) ?: continue
                val assets = o.optJSONArray("assets") ?: JSONArray()
                var candidate: JSONObject? = null
                for (k in 0 until assets.length()) {
                    val a = assets.optJSONObject(k) ?: continue
                    if (a.optString("name", "") == APK_NAME) { candidate = a; break }
                }
                if (candidate == null) {
                    for (k in 0 until assets.length()) {
                        val a = assets.optJSONObject(k) ?: continue
                        if (a.optString("name", "").endsWith(".apk")) { candidate = a; break }
                    }
                }
                if (candidate == null) continue
                if (best == null || isNewer(version, bestVersion)) {
                    best = o
                    bestAsset = candidate
                    bestVersion = version
                }
            }
            if (best == null || bestAsset == null || !isNewer(bestVersion, currentVersion)) return Check.None
            val url = bestAsset.optString("browser_download_url", "")
            if (url.isBlank()) return Check.Failed("Update v$bestVersion is missing its APK link.")
            val digest = digestHex(bestAsset.optString("digest", ""))
            Check.Available(Release(bestVersion, bestAsset.optLong("size", 0L), url, digest, bestAsset.optLong("id", 0L)))
        } catch (e: Exception) {
            Check.Failed("Update check failed: could not read the release list.")
        }
    }

    private fun httpGet(url: String): Pair<Int, String> {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 15000
        c.readTimeout = 20000
        c.setRequestProperty("Accept", "application/vnd.github+json")
        c.setRequestProperty("User-Agent", "Rook-Android/${BuildConfig.VERSION_NAME}")
        return try {
            val code = c.responseCode
            val stream = if (code in 200..299) c.inputStream else c.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            code to text
        } finally {
            c.disconnect()
        }
    }

    fun checkForUpdate(
        currentVersion: String = BuildConfig.VERSION_NAME,
        apiBase: String = BuildConfig.UPDATE_API_BASE,
        http: (String) -> Pair<Int, String> = ::httpGet
    ): Check {
        val base = apiBase.trim().trimEnd('/')
        return try {
            val (code, body) = http(base + RELEASES_PATH)
            if (code !in 200..299) return Check.Failed("Update check failed: GitHub answered HTTP $code.")
            val picked = pick(body, currentVersion)
            if (picked is Check.Available && picked.release.sha256.isBlank()) {
                val id = picked.release.assetId
                if (id <= 0L) return Check.Failed("Update check failed: GitHub did not publish a sha256 for the APK.")
                val (assetCode, assetBody) = http(base + "/repos/$REPO/releases/assets/$id")
                if (assetCode !in 200..299) return Check.Failed("Update check failed: GitHub asset API answered HTTP $assetCode.")
                val digest = digestHex(JSONObject(assetBody).optString("digest", ""))
                if (digest.isBlank()) return Check.Failed("Update check failed: GitHub did not publish a sha256 for the APK.")
                return Check.Available(picked.release.copy(sha256 = digest))
            }
            picked
        } catch (e: Exception) {
            Check.Failed("Update check failed: " + oneLine(e.message ?: "network error"))
        }
    }

    /** Downloads the APK into dest. Returns null on success, or one plain error line. */
    fun download(url: String, dest: File, expectedSha256: String = "", onProgress: (Long, Long) -> Unit = { _, _ -> }): String? {
        val tmp = File(dest.parentFile, dest.name + ".part")
        var conn: HttpURLConnection? = null
        try {
            dest.parentFile?.mkdirs()
            conn = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 15000
                readTimeout = 30000
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", "Rook-Android/${BuildConfig.VERSION_NAME}")
            }
            val code = conn.responseCode
            if (code !in 200..299) return "Download failed: GitHub answered HTTP $code."
            val total = conn.contentLengthLong
            val startedAt = System.currentTimeMillis()
            var got = 0L
            conn.inputStream.use { input ->
                tmp.outputStream().use { out ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        got += n
                        if (System.currentTimeMillis() - startedAt > 300000L) {
                            tmp.delete()
                            return "Download failed: the download took too long and was stopped."
                        }
                        onProgress(got, total)
                    }
                }
            }
            if (got <= 0L) {
                tmp.delete()
                return "Download failed: the file was empty."
            }
            if (expectedSha256.isNotBlank() && !verify(tmp, expectedSha256)) {
                tmp.delete()
                return "Update failed: the downloaded file did not match the published sha256."
            }
            if (dest.exists()) dest.delete()
            if (!tmp.renameTo(dest)) {
                tmp.delete()
                return "Download failed: could not save the APK."
            }
            return null
        } catch (e: Exception) {
            tmp.delete()
            return "Download failed: " + oneLine(e.message ?: "network error")
        } finally {
            try { conn?.disconnect() } catch (e: Exception) { }
        }
    }

    fun needsInstallPermission(context: Context): Boolean =
        Build.VERSION.SDK_INT >= 26 && !context.packageManager.canRequestPackageInstalls()

    /** Opens the exact "install unknown apps" page for Rook. */
    fun openInstallPermission(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < 26) return false
        return try {
            val intent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            true
        } catch (e: Exception) {
            false
        }
    }

    /**
     * Opens the system installer for the cached APK. Returns null when the installer opened,
     * or one plain message when the user must allow installs first or the installer failed.
     */
    fun openInstaller(context: Context, apk: File): String? {
        if (!apk.exists() || apk.length() <= 0L) return "Download failed: the APK is missing."
        if (needsInstallPermission(context)) {
            return if (openInstallPermission(context)) "Allow Rook to install unknown apps, then tap Update again."
            else "Could not open the install permission page."
        }
        return try {
            val uri = FileProvider.getUriForFile(context, context.packageName + ".files", apk)
            val intent = Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            null
        } catch (e: Exception) {
            "Could not open the Android installer: " + oneLine(e.message ?: "unknown error")
        }
    }

    fun formatSize(bytes: Long): String {
        if (bytes <= 0L) return "size unknown"
        if (bytes >= 1024L * 1024L) return String.format("%.1f MB", bytes / (1024.0 * 1024.0))
        if (bytes >= 1024L) return "${bytes / 1024L} KB"
        return "$bytes bytes"
    }
}
