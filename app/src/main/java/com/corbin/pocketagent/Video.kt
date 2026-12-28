package com.corbin.pocketagent

import android.content.Context
import android.util.Base64
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Locale
import java.util.concurrent.TimeUnit

/** Piece 69: real short video clips through documented provider APIs. Same words as desktop video.js. */
object VideoRules {
    const val NO_PROVIDER = "no video provider set up"
    const val PROGRESS = "making the clip now, this takes a minute"
    const val DONE = "the clip is ready"
    const val FAILED = "the clip failed"
    const val REFUSED = "this video provider key has no video access"
    const val ABL_OFF = "Abliterated mode: video is off and no video provider is called"
    const val ABL_BODY = "No video provider is used in Abliterated mode. Clips are only made in Normal mode."
    const val ONE_AT_A_TIME = "one clip at a time per bot"
    const val LIMIT_LINE = "This bot is already making a clip. One clip at a time per bot unless you raise the limit in Settings."
    const val MAX_LINE = "Max 8 seconds for Google Gemini / Veo, 12 seconds for OpenAI-compatible video."
    const val COST_UNKNOWN = "Cost: not reported by provider"
    const val NO_PROMPT = "Error: make_video needs a prompt that describes the clip."
    const val NO_SOURCE = "Error: that source picture is not in Rook's folder."
    const val CAP_LINE = "One clip at a time per bot unless you change it in Settings."
    const val LIBRARY_OFF = "Library is off in Abliterated mode."
    const val GEMINI = "gemini"
    const val OPENAI = "openai"
    const val GEMINI_MODEL = "veo-2.0-generate-001"
    const val OPENAI_MODEL = "sora-2"
    const val GEMINI_MAX_SECONDS = 8
    const val GEMINI_MIN_SECONDS = 5
    const val OPENAI_MAX_SECONDS = 12
    val OPENAI_SECONDS = listOf(4, 8, 12)
    const val MAX_VIDEO_BYTES = 100 * 1024 * 1024
    val providers = listOf(
        Pair(GEMINI, "Google Gemini / Veo"),
        Pair(OPENAI, "OpenAI-compatible video (Sora shape)")
    )
    fun providerNote(provider: String): String = if (provider == GEMINI) "Veo predictLongRunning, 5 to 8 seconds, 16:9 720p" else "POST /videos then poll GET /videos/{id}, 4, 8 or 12 seconds"
    fun providerLabel(provider: String): String = providers.firstOrNull { it.first == provider }?.second ?: ""
    fun normalizeProvider(key: String): String = key.trim().lowercase(Locale.US).let { if (it == GEMINI || it == OPENAI) it else "" }
    fun defaultModel(provider: String): String = if (normalizeProvider(provider) == GEMINI) GEMINI_MODEL else OPENAI_MODEL
    fun defaultBaseUrl(provider: String): String = if (normalizeProvider(provider) == OPENAI) "https://api.openai.com/v1" else "https://generativelanguage.googleapis.com/v1beta"
    fun normalizeLimit(value: Int): Int = value.coerceIn(1, 5)
    fun maxSecondsFor(provider: String): Int = if (normalizeProvider(provider) == GEMINI) GEMINI_MAX_SECONDS else OPENAI_MAX_SECONDS
    fun sizeFor(provider: String): String = if (normalizeProvider(provider) == GEMINI) "16:9 · 720p" else "1280x720"
    fun planSeconds(provider: String, requested: Int): Int {
        val n = if (requested > 0) requested else 5
        if (normalizeProvider(provider) == GEMINI) return n.coerceIn(GEMINI_MIN_SECONDS, GEMINI_MAX_SECONDS)
        return OPENAI_SECONDS.minByOrNull { kotlin.math.abs(it - n) } ?: OPENAI_MAX_SECONDS
    }
    fun lengthLine(seconds: Int): String = "$seconds second" + (if (seconds == 1) "" else "s")
    fun limitLine(provider: String, perBotLimit: Int): String {
        val n = normalizeLimit(perBotLimit)
        return "Max ${maxSecondsFor(provider)} seconds · $n clip" + (if (n == 1) "" else "s") + " at a time per bot"
    }
    fun oneLine(text: String, max: Int = 160): String {
        val clean = text.replace(Regex("\\s+"), " ").trim()
        if (clean.length <= max) return clean
        val cut = clean.take(max)
        val end = cut.lastIndexOf(' ')
        return cut.take(if (end > max / 2) end else max).trimEnd().trimEnd('.', ',', ';', ':') + "…"
    }
    fun cleanPrompt(text: String): String = text.replace(Regex("\\s+"), " ").trim().take(2000)
    fun costFrom(o: JSONObject?): String {
        if (o == null) return ""
        var v: Any? = null
        for (k in listOf("cost", "cost_usd", "estimatedCost", "estimated_cost")) if (o.has(k) && !o.isNull(k)) { v = o.opt(k); break }
        if (v == null) o.optJSONObject("usage")?.let { u -> for (k in listOf("cost", "cost_usd")) if (u.has(k) && !u.isNull(k)) { v = u.opt(k); break } }
        if (v == null) o.optJSONObject("billing")?.let { b -> for (k in listOf("cost", "estimated_cost")) if (b.has(k) && !b.isNull(k)) { v = b.opt(k); break } }
        if (v == null) return ""
        if (v is JSONObject) {
            val amount = v.opt("amount") ?: v.opt("value") ?: return ""
            val currency = v.optString("currency", "USD")
            return "Cost: $amount $currency".trim()
        }
        val s = v.toString().trim()
        return if (s.isEmpty()) "" else "Cost: $s".take(120)
    }
    fun costLineFor(cost: String): String = cost.trim().ifEmpty { COST_UNKNOWN }
    fun cardLine(status: String, error: String = ""): String = when (status) {
        "queued", "running" -> PROGRESS
        "done" -> DONE
        "failed" -> if (error.isNotBlank()) oneLine(error) else FAILED
        else -> status
    }
    fun statusWord(raw: String): String = raw.trim().lowercase(Locale.US).let {
        when (it) {
            "queued", "pending", "submitted", "starting" -> "queued"
            "running", "in_progress", "processing", "started" -> "running"
            "done", "completed", "complete", "succeeded", "success" -> "done"
            "failed", "failure", "error", "cancelled", "canceled", "rejected" -> "failed"
            else -> ""
        }
    }
    fun isRefusalStatus(status: Int): Boolean = status == 401 || status == 403
    fun isRefusalText(text: String): Boolean = Regex("no video access|not allowed to use|not authorized|permission denied|does not have permission|video.*not.*(enabled|available)|does not have access|unauthorized|invalid api key|api key.*(invalid|not valid)", RegexOption.IGNORE_CASE).containsMatchIn(text)
    fun looksLikeVideo(bytes: ByteArray, mime: String = ""): Boolean {
        if (bytes.size < 16) return false
        val mp4 = bytes[4] == 'f'.code.toByte() && bytes[5] == 't'.code.toByte() && bytes[6] == 'y'.code.toByte() && bytes[7] == 'p'.code.toByte()
        val webm = bytes[0] == 0x1a.toByte() && bytes[1] == 0x45.toByte() && bytes[2] == 0xdf.toByte() && bytes[3] == 0xa3.toByte()
        val m = mime.lowercase(Locale.US)
        return mp4 || webm || m == "video/mp4" || m == "video/webm"
    }
    /** Parses documented submit responses: Gemini {name} and OpenAI video {id,status}. */
    fun parseSubmitResponse(provider: String, json: JSONObject): VideoParse {
        if (provider == GEMINI) {
            if (json.has("error") && !json.isNull("error")) return VideoParse(ok = false, error = json.optJSONObject("error")?.optString("message") ?: "provider error")
            val name = json.optString("name")
            if (name.isBlank()) return VideoParse(ok = false, error = "The provider did not return an operation name.")
            return VideoParse(ok = true, status = if (json.optBoolean("done", false)) "done" else "queued", operationId = name, cost = costFrom(json))
        }
        if (json.has("error") && !json.isNull("error")) return VideoParse(ok = false, error = json.optJSONObject("error")?.optString("message") ?: "provider error")
        val id = json.optString("id")
        if (id.isBlank()) return VideoParse(ok = false, error = "The provider did not return a video id.")
        val status = statusWord(json.optString("status"))
        if (status.isBlank()) return VideoParse(ok = false, error = "The provider reported an unknown status: " + oneLine(json.optString("status").ifBlank { "blank" }))
        val err = if (status == "failed") json.optJSONObject("error")?.optString("message") ?: "the provider failed the clip" else ""
        return VideoParse(ok = true, status = status, operationId = id, error = oneLine(err), cost = costFrom(json))
    }

    /** Parses documented poll responses: Gemini done/response.generateVideoResponse.generatedSamples and OpenAI video status/error. */
    fun parsePollResponse(provider: String, json: JSONObject): VideoParse {
        if (provider == GEMINI) {
            if (json.has("error") && !json.isNull("error")) return VideoParse(ok = true, failed = true, status = "failed", error = oneLine(json.optJSONObject("error")?.optString("message") ?: "provider error"), cost = costFrom(json))
            val resp = json.optJSONObject("response")
            val gen = resp?.optJSONObject("generateVideoResponse")
            val samples = gen?.optJSONArray("generatedSamples") ?: resp?.optJSONArray("generatedVideos") ?: resp?.optJSONArray("videos")
            val sample = samples?.optJSONObject(0)
            val vid = sample?.optJSONObject("video") ?: sample
            val uri = vid?.optString("uri").orEmpty()
            val b64 = vid?.optString("bytesBase64Encoded").orEmpty()
            val done = json.optBoolean("done", false) || uri.isNotBlank() || b64.isNotBlank()
            if (!done) return VideoParse(ok = true, status = "running", cost = costFrom(json))
            if (uri.isBlank() && b64.isBlank()) return VideoParse(ok = true, failed = true, status = "failed", error = "The provider said the clip was done but returned no video.", cost = costFrom(json))
            return VideoParse(ok = true, done = true, status = "done", uri = uri, base64 = b64, cost = costFrom(json))
        }
        val status = statusWord(json.optString("status"))
        if (json.has("error") && !json.isNull("error") || status == "failed") {
            val err = json.optJSONObject("error")?.optString("message") ?: "the provider failed the clip"
            return VideoParse(ok = true, failed = true, status = "failed", error = oneLine(err), cost = costFrom(json))
        }
        if (status.isBlank()) return VideoParse(ok = false, error = "The provider reported an unknown status: " + oneLine(json.optString("status").ifBlank { "blank" }))
        return VideoParse(ok = true, done = status == "done", status = status, cost = costFrom(json))
    }

    fun videoMetaLine(seconds: Int, size: String, provider: String, bytes: Long): String {
        val bits = mutableListOf(lengthLine(seconds), size, providerLabel(provider).ifBlank { provider })
        if (bytes > 0) bits.add(if (bytes >= 1024 * 1024) String.format(Locale.US, "%.1f MB", bytes / (1024.0 * 1024.0)) else String.format(Locale.US, "%.1f KB", bytes / 1024.0))
        return bits.filter { it.isNotBlank() }.joinToString(" · ")
    }
}

data class VideoParse(val ok: Boolean, val done: Boolean = false, val failed: Boolean = false, val status: String = "", val operationId: String = "", val uri: String = "", val base64: String = "", val error: String = "", val cost: String = "")

data class VideoSettings(
    val provider: String = "",
    val key: String = "",
    val baseUrl: String = "",
    val model: String = "",
    val perBotLimit: Int = 1
)

/** Encrypted settings in vault_meta (video_key_enc holds only AES-GCM ciphertext). Never in shared memory. */
class VideoSettingsStore(private val db: MemoryDb, private val cipher: VaultCipher = AndroidVaultCipher()) {
    fun load(): VideoSettings {
        val provider = VideoRules.normalizeProvider(db.vaultMeta("video_provider") ?: "")
        val enc = db.vaultMeta("video_key_enc") ?: ""
        val key = if (enc.isNotBlank()) try { cipher.decrypt(enc) } catch (e: Exception) { "" } else ""
        val base = (db.vaultMeta("video_base_url") ?: "").trim().trimEnd('/')
        val model = (db.vaultMeta("video_model") ?: "").trim()
        val limit = (db.vaultMeta("video_limit") ?: "1").toIntOrNull() ?: 1
        return VideoSettings(provider, key.trim(), base.ifBlank { if (provider.isNotEmpty()) VideoRules.defaultBaseUrl(provider) else "" }, model.ifBlank { if (provider.isNotEmpty()) VideoRules.defaultModel(provider) else "" }, VideoRules.normalizeLimit(limit))
    }
    fun state(mode: Mode): JSONObject {
        val o = JSONObject()
        o.put("ok", true)
        if (mode == Mode.ABLITERATED) {
            o.put("off", true); o.put("line", VideoRules.ABL_OFF); o.put("body", VideoRules.ABL_BODY)
            return o
        }
        val s = load()
        o.put("off", false); o.put("provider", s.provider); o.put("providerLabel", VideoRules.providerLabel(s.provider))
        o.put("hasKey", s.key.isNotBlank()); o.put("keyHint", if (s.key.isNotBlank()) "ends in ${s.key.takeLast(4)}" else "")
        o.put("baseUrl", s.baseUrl); o.put("model", s.model); o.put("perBotLimit", s.perBotLimit)
        o.put("maxLine", VideoRules.limitLine(s.provider.ifBlank { VideoRules.GEMINI }, s.perBotLimit))
        o.put("maxSeconds", VideoRules.maxSecondsFor(s.provider.ifBlank { VideoRules.GEMINI }))
        o.put("costLine", VideoRules.COST_UNKNOWN)
        o.put("maxNote", VideoRules.MAX_LINE); o.put("capNote", VideoRules.CAP_LINE)
        val provs = JSONArray()
        for ((k, label) in VideoRules.providers) provs.put(JSONObject().put("key", k).put("label", label).put("note", VideoRules.providerNote(k)))
        o.put("providers", provs)
        o.put("line", if (s.provider.isNotBlank() && s.key.isNotBlank()) "${VideoRules.providerLabel(s.provider)} · key set (ends in ${s.key.takeLast(4)})" else if (s.provider.isNotBlank()) "${VideoRules.providerLabel(s.provider)} · paste a key to make clips" else VideoRules.NO_PROVIDER)
        return o
    }
    fun save(mode: Mode, payload: JSONObject): JSONObject {
        if (mode == Mode.ABLITERATED) return JSONObject().put("ok", false).put("error", VideoRules.ABL_OFF)
        val cur = load()
        val provider = if (payload.has("provider")) VideoRules.normalizeProvider(payload.optString("provider")) else cur.provider
        val clear = payload.optBoolean("clearKey", false)
        val newKey = payload.optString("key", "").trim()
        val key = if (clear) "" else newKey.ifBlank { cur.key }
        val base = if (payload.has("baseUrl")) payload.optString("baseUrl").trim().trimEnd('/') else cur.baseUrl
        val model = if (payload.has("model")) payload.optString("model").trim() else cur.model
        val limit = VideoRules.normalizeLimit(if (payload.has("perBotLimit")) payload.optInt("perBotLimit", 1) else cur.perBotLimit)
        db.setVaultMeta("video_provider", provider)
        if (key.isNotBlank()) db.setVaultMeta("video_key_enc", cipher.encrypt(key)) else db.setVaultMeta("video_key_enc", "")
        db.setVaultMeta("video_base_url", base.ifBlank { if (provider.isNotEmpty()) VideoRules.defaultBaseUrl(provider) else "" })
        db.setVaultMeta("video_model", model.ifBlank { if (provider.isNotEmpty()) VideoRules.defaultModel(provider) else "" })
        db.setVaultMeta("video_limit", limit.toString())
        return state(mode).put("ok", true)
    }
}

data class VideoStartResult(val ok: Boolean, val kind: String, val line: String, val text: String, val cardJson: String = "", val jobId: Long = 0L)

data class HttpOut(val ok: Boolean, val code: Int, val json: JSONObject?, val bytes: ByteArray? = null, val contentType: String = "", val error: String = "")

class VideoService(
    private val settingsStore: VideoSettingsStore,
    private val db: MemoryDb,
    private val files: FileStore,
    private val mode: () -> Mode = { Mode.NORMAL },
    private val http: OkHttpClient = defaultHttp(),
    private val clock: () -> Long = { System.currentTimeMillis() }
) {
    companion object {
        fun defaultHttp(): OkHttpClient = OkHttpClient.Builder().connectTimeout(20, TimeUnit.SECONDS).readTimeout(90, TimeUnit.SECONDS).writeTimeout(60, TimeUnit.SECONDS).build()
    }

    private fun request(url: String, headers: Map<String, String>, body: String? = null, maxBytes: Int = 2 * 1024 * 1024): HttpOut {
        try {
            val b = Request.Builder().url(url)
            for ((k, v) in headers) b.header(k, v)
            if (body != null) b.post(body.toRequestBody("application/json; charset=utf-8".toMediaType())) else b.get()
            http.newCall(b.build()).execute().use { res ->
                val code = res.code
                val ct = res.header("Content-Type").orEmpty()
                val all = res.body?.bytes() ?: ByteArray(0)
                if (code !in 200..299) {
                    val text = String(all, Charsets.UTF_8)
                    val json = runCatching { JSONObject(text) }.getOrNull()
                    val msg = providerError(json, "provider returned HTTP $code")
                    return HttpOut(false, code, json, error = msg)
                }
                if (maxBytes > 0 && all.size > maxBytes) return HttpOut(false, code, null, error = "The provider response was too large.")
                val json = if (ct.contains("json", true) || all.toString(Charsets.UTF_8).trimStart().startsWith("{")) runCatching { JSONObject(String(all, Charsets.UTF_8)) }.getOrNull() else null
                return HttpOut(true, code, json, all, ct)
            }
        } catch (e: Exception) {
            return HttpOut(false, 0, null, error = VideoRules.oneLine("Could not reach the video provider: ${e.message ?: "network error"}"))
        }
    }

    private fun providerError(json: JSONObject?, fallback: String): String {
        if (json != null) {
            val e = json.opt("error")
            if (e is JSONObject) return VideoRules.oneLine(e.optString("message").ifBlank { e.optString("status").ifBlank { e.optString("code").ifBlank { fallback } } })
            if (e is String && e.isNotBlank()) return VideoRules.oneLine(e)
            val m = json.optString("message").ifBlank { json.optString("detail") }
            if (m.isNotBlank()) return VideoRules.oneLine(m)
        }
        return VideoRules.oneLine(fallback)
    }

    fun cardJson(row: RunRecord): JSONObject {
        val v = runCatching { JSONObject(row.videoJson) }.getOrNull() ?: JSONObject()
        val status = v.optString("status", "queued").let { if (it in listOf("queued", "running", "done", "failed")) it else "queued" }
        val error = v.optString("error", "")
        val o = JSONObject()
        o.put("type", "videoCard"); o.put("jobId", row.id); o.put("botId", row.botId)
        o.put("prompt", row.prompt)
        o.put("provider", v.optString("provider")); o.put("providerLabel", VideoRules.providerLabel(v.optString("provider")))
        o.put("size", v.optString("size")); o.put("seconds", v.optInt("seconds", 5))
        o.put("lengthLine", VideoRules.lengthLine(v.optInt("seconds", 5)))
        o.put("status", status); o.put("statusLabel", status)
        o.put("line", VideoRules.cardLine(status, error)); o.put("voiceLine", VideoRules.cardLine(status, error))
        o.put("error", error); o.put("costLine", VideoRules.costLineFor(v.optString("cost")))
        o.put("maxLine", VideoRules.limitLine(v.optString("provider").ifBlank { VideoRules.GEMINI }, settingsStore.load().perBotLimit))
        o.put("file", v.optString("file")); o.put("saved", v.optBoolean("saved", false))
        o.put("libraryId", v.optString("libraryId")); o.put("progress", if (v.has("progress")) v.optDouble("progress", 0.0) else JSONObject.NULL)
        o.put("missingProvider", false); o.put("abliterated", false); o.put("refused", false)
        return o
    }

    private fun blockedCard(prompt: String, seconds: Int, kind: String, line: String): JSONObject {
        val st = settingsStore.load()
        val prov = st.provider
        val secs = VideoRules.planSeconds(prov.ifBlank { VideoRules.GEMINI }, seconds)
        val o = JSONObject()
        o.put("type", "videoCard"); o.put("jobId", 0); o.put("botId", 1)
        o.put("prompt", VideoRules.cleanPrompt(prompt).ifBlank { "Video clip" })
        o.put("provider", prov); o.put("providerLabel", VideoRules.providerLabel(prov))
        o.put("size", if (prov.isNotBlank()) VideoRules.sizeFor(prov) else ""); o.put("seconds", secs)
        o.put("lengthLine", VideoRules.lengthLine(secs))
        val s = if (kind == "abliterated") "abliterated" else "blocked"
        o.put("status", s); o.put("statusLabel", kind)
        o.put("line", line); o.put("voiceLine", line); o.put("error", "")
        o.put("costLine", VideoRules.COST_UNKNOWN)
        o.put("maxLine", VideoRules.limitLine(prov.ifBlank { VideoRules.GEMINI }, st.perBotLimit))
        o.put("missingProvider", kind == "no_provider"); o.put("abliterated", kind == "abliterated"); o.put("refused", kind == "refused")
        o.put("file", ""); o.put("saved", false); o.put("libraryId", ""); o.put("progress", JSONObject.NULL)
        return o
    }

    fun start(prompt: String, seconds: Int = 5, sourceName: String = "", botId: Long = 1L, botName: String = "Rook"): VideoStartResult {
        if (mode() == Mode.ABLITERATED) return VideoStartResult(false, "abliterated", VideoRules.ABL_OFF, VideoRules.ABL_OFF, blockedCard(prompt, seconds, "abliterated", VideoRules.ABL_OFF).toString())
        val clean = VideoRules.cleanPrompt(prompt)
        if (clean.isEmpty()) return VideoStartResult(false, "error", VideoRules.NO_PROMPT, VideoRules.NO_PROMPT)
        val st = settingsStore.load()
        if (st.provider.isEmpty() || st.key.isEmpty()) return VideoStartResult(false, "no_provider", VideoRules.NO_PROVIDER, VideoRules.NO_PROVIDER, blockedCard(clean, seconds, "no_provider", VideoRules.NO_PROVIDER).toString())
        val active = db.activeVideoRuns().count { it.botId == botId }
        if (active >= VideoRules.normalizeLimit(st.perBotLimit)) return VideoStartResult(false, "limit", VideoRules.LIMIT_LINE, VideoRules.LIMIT_LINE, blockedCard(clean, seconds, "limit", VideoRules.LIMIT_LINE).toString())
        val secs = VideoRules.planSeconds(st.provider, seconds)
        val size = VideoRules.sizeFor(st.provider)
        var sourceB64 = ""
        var sourceMime = ""
        if (sourceName.isNotBlank()) {
            val f = files.find(sourceName) ?: return VideoStartResult(false, "error", VideoRules.NO_SOURCE, VideoRules.NO_SOURCE)
            if (!f.exists() || f.length() == 0L) return VideoStartResult(false, "error", VideoRules.NO_SOURCE, VideoRules.NO_SOURCE)
            sourceB64 = Base64.encodeToString(f.readBytes(), Base64.NO_WRAP)
            val ext = f.extension.lowercase(Locale.US)
            sourceMime = when (ext) { "png" -> "image/png"; "webp" -> "image/webp"; else -> "image/jpeg" }
        }
        val base = if (st.provider == VideoRules.OPENAI) (st.baseUrl.ifBlank { VideoRules.defaultBaseUrl(st.provider) }).trimEnd('/') else VideoRules.defaultBaseUrl(st.provider).trimEnd('/')
        val model = st.model.ifBlank { VideoRules.defaultModel(st.provider) }
        val url: String
        val headers: MutableMap<String, String>
        val body: String
        if (st.provider == VideoRules.GEMINI) {
            url = "$base/models/${model}:predictLongRunning"
            headers = mutableMapOf("x-goog-api-key" to st.key)
            val inst = JSONObject().put("prompt", clean)
            if (sourceB64.isNotBlank()) inst.put("image", JSONObject().put("imageBytes", sourceB64).put("mimeType", sourceMime))
            val params = JSONObject().put("aspectRatio", "16:9").put("durationSeconds", secs)
            body = JSONObject().put("instances", JSONArray().put(inst)).put("parameters", params).toString()
        } else {
            url = "$base/videos"
            headers = mutableMapOf("Authorization" to "Bearer ${st.key}")
            body = JSONObject().put("model", model).put("prompt", clean).put("seconds", secs.toString()).put("size", "1280x720").toString()
        }
        val out = request(url, headers, body)
        if (!out.ok) {
            val refused = VideoRules.isRefusalStatus(out.code) || VideoRules.isRefusalText(out.error)
            val line = if (refused) VideoRules.REFUSED else VideoRules.oneLine(out.error)
            return VideoStartResult(false, if (refused) "refused" else "error", line, if (refused) line else "Error: $line", blockedCard(clean, seconds, if (refused) "refused" else "error", line).toString())
        }
        val json = out.json ?: return VideoStartResult(false, "error", "The provider returned an empty response.", "Error: The provider returned an empty response.", blockedCard(clean, seconds, "error", "The provider returned an empty response.").toString())
        val opId = if (st.provider == VideoRules.GEMINI) json.optString("name") else json.optString("id")
        if (opId.isBlank()) {
            val line = providerError(json, "The provider did not return a video operation.")
            val refused = VideoRules.isRefusalText(line)
            return VideoStartResult(false, if (refused) "refused" else "error", if (refused) VideoRules.REFUSED else line, if (refused) VideoRules.REFUSED else "Error: $line", blockedCard(clean, seconds, if (refused) "refused" else "error", line).toString())
        }
        val status = if (st.provider == VideoRules.GEMINI) (if (json.optBoolean("done", false)) "running" else "queued") else VideoRules.statusWord(json.optString("status")).ifBlank { "queued" }
        if (status == "failed") {
            val line = providerError(json, "the provider failed the clip")
            return VideoStartResult(false, "error", VideoRules.oneLine(line), "Error: ${VideoRules.oneLine(line)}", blockedCard(clean, seconds, "error", VideoRules.oneLine(line)).toString())
        }
        val cost = VideoRules.costFrom(json).ifBlank { VideoRules.costFrom(json.optJSONObject("response")) }
        val video = JSONObject()
            .put("provider", st.provider).put("model", model).put("operationId", opId)
            .put("status", status).put("seconds", secs).put("size", if (st.provider == VideoRules.GEMINI) "16:9 · 720p" else "1280x720")
            .put("baseUrl", if (st.provider == VideoRules.OPENAI) base else "")
            .put("cost", cost).put("sourceName", sourceName).put("startedAt", clock()).put("startedClock", clock())
        val now = clock()
        val id = db.addVideoRun(botId, botName, clean, "video", now, status, video.toString())
        val row = db.run(id) ?: return VideoStartResult(false, "error", "Could not save the video job.", "Error: could not save the video job.")
        val card = cardJson(row)
        card.put("requestedSeconds", seconds)
        card.put("preStartLine", "${VideoRules.lengthLine(secs)} · ${video.optString("size")} · ${VideoRules.providerLabel(st.provider)} · ${VideoRules.costLineFor(cost)}")
        val text = "${VideoRules.PROGRESS}. ${VideoRules.lengthLine(secs)} · ${video.optString("size")} · ${VideoRules.providerLabel(st.provider)} · ${VideoRules.costLineFor(cost)}. The clip will land in the Library."
        return VideoStartResult(true, "video", VideoRules.PROGRESS, text, card.toString(), id)
    }

    fun pollAll(): List<RunRecord> {
        if (mode() == Mode.ABLITERATED) return emptyList()
        val changed = ArrayList<RunRecord>()
        for (row in db.activeVideoRuns()) {
            try { pollRow(row)?.let { changed.add(it) } } catch (e: Exception) { /* retry next time */ }
        }
        return changed
    }

    fun pollRow(row: RunRecord): RunRecord? {
        val v = runCatching { JSONObject(row.videoJson) }.getOrNull() ?: return null
        val provider = v.optString("provider")
        val st = settingsStore.load()
        if (st.key.isBlank()) {
            v.put("status", "failed"); v.put("error", VideoRules.NO_PROVIDER)
            db.updateVideoJob(row.id, "failed", VideoRules.NO_PROVIDER, clock(), VideoRules.NO_PROVIDER, v.toString())
            return db.run(row.id)
        }
        val base = when {
            provider == VideoRules.GEMINI -> VideoRules.defaultBaseUrl(provider).trimEnd('/')
            v.optString("baseUrl").isNotBlank() -> v.optString("baseUrl").trimEnd('/')
            else -> (st.baseUrl.ifBlank { VideoRules.defaultBaseUrl(VideoRules.OPENAI) }).trimEnd('/')
        }
        val url = if (provider == VideoRules.GEMINI) "$base/${v.optString("operationId").trimStart('/')}" else "$base/videos/${v.optString("operationId")}"
        val headers = if (provider == VideoRules.GEMINI) mapOf("x-goog-api-key" to st.key) else mapOf("Authorization" to "Bearer ${st.key}")
        val out = request(url, headers, null)
        if (!out.ok) {
            val refused = VideoRules.isRefusalStatus(out.code) || VideoRules.isRefusalText(out.error)
            if (refused) {
                v.put("status", "failed"); v.put("error", VideoRules.REFUSED)
                db.updateVideoJob(row.id, "failed", VideoRules.REFUSED, clock(), VideoRules.REFUSED, v.toString())
                return db.run(row.id)
            }
            db.updateVideoLastNote(row.id, VideoRules.oneLine(out.error))
            return row
        }
        val json = out.json ?: return row
        val cost = VideoRules.costFrom(json).ifBlank { v.optString("cost") }
        if (cost.isNotBlank()) v.put("cost", cost)
        var done = false
        var failed = false
        var err = ""
        var status = "running"
        var uri = ""
        var b64 = ""
        if (provider == VideoRules.GEMINI) {
            if (json.has("error") && !json.isNull("error")) { failed = true; err = providerError(json, "provider error") }
            val resp = json.optJSONObject("response")
            val gen = resp?.optJSONObject("generateVideoResponse")
            val samples = gen?.optJSONArray("generatedSamples") ?: resp?.optJSONArray("generatedVideos") ?: resp?.optJSONArray("videos")
            val sample = samples?.optJSONObject(0)
            val vid = sample?.optJSONObject("video") ?: sample
            uri = vid?.optString("uri").orEmpty()
            b64 = vid?.optString("bytesBase64Encoded").orEmpty()
            done = json.optBoolean("done", false) || uri.isNotBlank() || b64.isNotBlank()
            if (done && !failed && uri.isBlank() && b64.isBlank()) { failed = true; err = "The provider said the clip was done but returned no video." }
            if (!done) status = "running"
        } else {
            status = VideoRules.statusWord(json.optString("status"))
            if (json.has("error") && !json.isNull("error") || status == "failed") { failed = true; err = providerError(json, "the provider failed the clip") }
            if (status.isBlank() && !failed) return row
            done = status == "done"
        }
        val now = clock()
        if (failed) {
            val refused = VideoRules.isRefusalText(err)
            val line = if (refused) VideoRules.REFUSED else VideoRules.oneLine(err.ifBlank { VideoRules.FAILED })
            v.put("status", "failed"); v.put("error", line); v.put("updatedAt", now)
            db.updateVideoJob(row.id, "failed", line, now, line, v.toString())
            return db.run(row.id)
        }
        if (!done) {
            v.put("status", status); v.put("updatedAt", now)
            json.opt("progress")?.let { if (it is Number) v.put("progress", it.toDouble()) }
            db.updateVideoJob(row.id, "running", row.result, 0L, VideoRules.PROGRESS, v.toString())
            return db.run(row.id)
        }
        val bytes: ByteArray
        var mime = "video/mp4"
        if (b64.isNotBlank()) bytes = Base64.decode(b64, Base64.DEFAULT)
        else {
            val dlUrl = if (provider == VideoRules.GEMINI) uri else "$base/videos/${v.optString("operationId")}/content"
            val dlHeaders = if (provider == VideoRules.GEMINI) mapOf("x-goog-api-key" to st.key) else mapOf("Authorization" to "Bearer ${st.key}")
            val dl = request(dlUrl, dlHeaders, null, maxBytes = VideoRules.MAX_VIDEO_BYTES + 1)
            if (!dl.ok) {
                val line = if (VideoRules.isRefusalStatus(dl.code)) VideoRules.REFUSED else VideoRules.oneLine(if (dl.code > 0 && dl.json == null) "Could not download the clip (HTTP ${dl.code})." else dl.error)
                v.put("status", "failed"); v.put("error", line); v.put("updatedAt", now)
                db.updateVideoJob(row.id, "failed", line, now, line, v.toString())
                return db.run(row.id)
            }
            bytes = dl.bytes ?: ByteArray(0)
            mime = if (dl.contentType.contains("webm", true)) "video/webm" else "video/mp4"
        }
        if (bytes.isEmpty() || !VideoRules.looksLikeVideo(bytes, mime)) {
            val line = if (bytes.isEmpty()) "The provider returned an empty video file." else "The provider did not return a real video file. No clip was saved."
            v.put("status", "failed"); v.put("error", line); v.put("updatedAt", now)
            db.updateVideoJob(row.id, "failed", line, now, line, v.toString())
            return db.run(row.id)
        }
        val ext = if (mime == "video/webm") "webm" else "mp4"
        val saved = files.saveVideoBytes("clip-${row.id}-${provider}.$ext", bytes)
        if (!saved.ok || saved.file == null) {
            val line = VideoRules.oneLine(saved.message.ifBlank { "Could not save the clip." })
            v.put("status", "failed"); v.put("error", line); v.put("updatedAt", now)
            db.updateVideoJob(row.id, "failed", line, now, line, v.toString())
            return db.run(row.id)
        }
        val savedName = saved.file.name
        val preview = VideoRules.videoMetaLine(v.optInt("seconds", 5), v.optString("size"), provider, bytes.size.toLong())
        val libId = try { db.addLibrary(row.botId, LibraryRules.VIDEO, VideoRules.cleanPrompt(row.prompt).ifBlank { "Video clip" }, savedName, preview, now, source = "video", bytes = bytes.size.toLong(), mime = mime, chatTitle = row.botName.ifBlank { "Rook" }, turnText = row.prompt.take(120)) } catch (e: Exception) { 0L }
        val doneText = "Made a ${VideoRules.lengthLine(v.optInt("seconds", 5))} video of ${VideoRules.cleanPrompt(row.prompt)} with ${VideoRules.providerLabel(provider)}. Saved to the Library."
        v.put("status", "done"); v.put("file", savedName); v.put("filePath", saved.file.absolutePath); v.put("libraryId", libId.toString()); v.put("saved", true); v.put("error", ""); v.put("updatedAt", now)
        db.updateVideoJob(row.id, "done", doneText, now, VideoRules.DONE, v.toString())
        return db.run(row.id)
    }

    fun cards(): List<JSONObject> = db.videoRuns(20).map { cardJson(it) }
}

/** Durable Worker poll: keeps polling after the phone closes, saves the clip and Library item. */
class VideoPollWorker(appContext: Context, params: WorkerParameters) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        if (ModePrefs.isAbliterated(applicationContext)) return@withContext Result.success()
        val db = MemoryDb(applicationContext)
        val docsDir = applicationContext.getExternalFilesDir(android.os.Environment.DIRECTORY_DOCUMENTS) ?: File(applicationContext.filesDir, "documents")
        val files = FileStore(docsDir, File(applicationContext.cacheDir, "incognito_files")) { false }
        val service = VideoService(VideoSettingsStore(db), db, files, mode = { Mode.NORMAL })
        var loops = 0
        while (loops < 100) {
            val active = db.activeVideoRuns()
            if (active.isEmpty()) return@withContext Result.success()
            val changed = service.pollAll()
            if (changed.any { it.status == "done" || it.status == "failed" }) {
                try { SyncHooks.saved() } catch (e: Exception) { }
            }
            if (db.activeVideoRuns().isEmpty()) return@withContext Result.success()
            delay(3000)
            loops++
        }
        Result.retry()
    }

    companion object {
        fun enqueue(context: Context) {
            try {
                val req = OneTimeWorkRequestBuilder<VideoPollWorker>().build()
                WorkManager.getInstance(context).enqueueUniqueWork("rook-video-poll", ExistingWorkPolicy.KEEP, req)
            } catch (e: Exception) { }
        }
    }
}

