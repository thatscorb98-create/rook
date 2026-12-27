package com.corbin.pocketagent

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Normal mode keeps full provider health and recent calls. Abliterated keeps only its own cooldown record. */
enum class ModelTracking { NORMAL, ABLITERATED }

/** The four model status dots shown on the Models screen. */
enum class HealthStatus(val label: String) {
    WORKING("Working"),
    BUSY("Busy"),
    OUT_OF_QUOTA("Out of quota"),
    NOT_CHECKED("Not checked")
}

/** Small local record for one provider (piece 38). Never holds a prompt or a key. */
data class ProviderHealth(
    val lastOkAt: Long = 0L,
    val lastFailAt: Long = 0L,
    val failStreak: Int = 0,
    val cooldownUntil: Long = 0L,
    val lastKind: String = "",
    val successCount: Int = 0,
    val latencySumMs: Long = 0L,
    val failDay: String = "",
    val failsToday: Int = 0
)

/** One line in the recent calls list. No prompt text and no keys. */
data class RecentCall(
    val at: Long,
    val provider: String,
    val purpose: String,
    val latencyMs: Long,
    val outcome: String
)

/** Pure health rules, so they can be unit-tested without Android. */
object ProviderHealthRules {
    /** Short cooldown after two failures in a row. */
    const val COOLDOWN_MS = 5 * 60_000L
    const val COOLDOWN_AFTER = 2

    fun kind(message: String?): String {
        val m = (message ?: "").lowercase()
        return if (listOf("429", "rate limit", "rate-limit", "quota", "too many requests", "resource exhausted").any { m.contains(it) }) "quota"
        else "busy"
    }

    fun day(now: Long): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(now))

    fun afterSuccess(h: ProviderHealth, now: Long, latencyMs: Long): ProviderHealth = h.copy(
        lastOkAt = now,
        failStreak = 0,
        cooldownUntil = 0L,
        lastKind = "ok",
        successCount = h.successCount + 1,
        latencySumMs = h.latencySumMs + latencyMs.coerceAtLeast(0L)
    )

    fun afterFailure(h: ProviderHealth, now: Long, message: String?): ProviderHealth {
        val streak = h.failStreak + 1
        val cooldown = if (streak >= COOLDOWN_AFTER) now + COOLDOWN_MS else 0L
        val today = day(now)
        val fails = if (h.failDay == today) h.failsToday + 1 else 1
        return h.copy(
            lastFailAt = now,
            failStreak = streak,
            cooldownUntil = cooldown,
            lastKind = kind(message),
            failDay = today,
            failsToday = fails
        )
    }

    fun status(h: ProviderHealth, now: Long): HealthStatus {
        if (h.lastOkAt == 0L && h.lastFailAt == 0L) return HealthStatus.NOT_CHECKED
        if (h.cooldownUntil > now) return if (h.lastKind == "quota") HealthStatus.OUT_OF_QUOTA else HealthStatus.BUSY
        if (h.lastOkAt >= h.lastFailAt) return HealthStatus.WORKING
        return if (h.lastKind == "quota") HealthStatus.OUT_OF_QUOTA else HealthStatus.BUSY
    }

    fun failsToday(h: ProviderHealth, now: Long): Int = if (h.failDay == day(now)) h.failsToday else 0

    fun avgLatencyMs(h: ProviderHealth): Long = if (h.successCount > 0) h.latencySumMs / h.successCount else 0L

    /** Short outcome for one recent call row. Plain words only. */
    fun outcome(ok: Boolean, message: String?): String =
        if (ok) "answered" else FallbackRules.plainReason(message)

    /** Plain error for a failed Test models call. */
    fun testErrorLine(message: String?): String {
        val reason = FallbackRules.plainReason(message)
        val hint = if (kind(message) == "quota") " It is out of quota or rate limited. Try again later." else " Try again later."
        return "Failed: $reason.$hint"
    }
}

/** Local health record and recent calls. Stored in SharedPreferences on the phone only. */
object ModelHealth {
    private const val NORMAL_PREFS = "model_health_v1"
    private const val ABL_PREFS = "model_health_abl_v1"
    private const val K_RECENT = "recent_calls"
    private const val PREFIX = "rec_"
    const val MAX_RECENT = 20

    fun prefsName(tracking: ModelTracking): String =
        if (tracking == ModelTracking.ABLITERATED) ABL_PREFS else NORMAL_PREFS

    /** Abliterated never writes usage stats or the recent calls list. It keeps its own cooldown only. */
    fun tracksUsage(tracking: ModelTracking): Boolean = tracking == ModelTracking.NORMAL

    private fun prefs(tracking: ModelTracking): SharedPreferences? =
        JobApp.context?.getSharedPreferences(prefsName(tracking), Context.MODE_PRIVATE)

    private fun recKey(ep: Endpoint): String = PREFIX + FallbackRules.key(ep)

    private fun read(p: SharedPreferences, key: String): ProviderHealth {
        val raw = p.getString(key, null) ?: return ProviderHealth()
        return try {
            val o = JSONObject(raw)
            ProviderHealth(
                lastOkAt = o.optLong("okAt", 0L),
                lastFailAt = o.optLong("failAt", 0L),
                failStreak = o.optInt("streak", 0),
                cooldownUntil = o.optLong("cd", 0L),
                lastKind = o.optString("kind", ""),
                successCount = o.optInt("succ", 0),
                latencySumMs = o.optLong("lat", 0L),
                failDay = o.optString("day", ""),
                failsToday = o.optInt("fails", 0)
            )
        } catch (e: Exception) {
            ProviderHealth()
        }
    }

    private fun encode(h: ProviderHealth): String = JSONObject()
        .put("okAt", h.lastOkAt)
        .put("failAt", h.lastFailAt)
        .put("streak", h.failStreak)
        .put("cd", h.cooldownUntil)
        .put("kind", h.lastKind)
        .put("succ", h.successCount)
        .put("lat", h.latencySumMs)
        .put("day", h.failDay)
        .put("fails", h.failsToday)
        .toString()

    /** Abliterated keeps only its own short cooldown fields. */
    private fun encodeCooldown(h: ProviderHealth): String = JSONObject()
        .put("failAt", h.lastFailAt)
        .put("streak", h.failStreak)
        .put("cd", h.cooldownUntil)
        .put("kind", h.lastKind)
        .toString()

    @Synchronized
    fun health(ep: Endpoint, tracking: ModelTracking = ModelTracking.NORMAL): ProviderHealth {
        val p = prefs(tracking) ?: return ProviderHealth()
        return read(p, recKey(ep))
    }

    @Synchronized
    fun cooldownKeys(tracking: ModelTracking = ModelTracking.NORMAL, now: Long = System.currentTimeMillis()): Set<String> {
        val p = prefs(tracking) ?: return emptySet()
        val out = mutableSetOf<String>()
        for ((k, v) in p.all) {
            if (!k.startsWith(PREFIX) || v !is String) continue
            try {
                val o = JSONObject(v)
                if (o.optLong("cd", 0L) > now) out.add(k.removePrefix(PREFIX))
            } catch (e: Exception) {
            }
        }
        return out
    }

    @Synchronized
    fun recordSuccess(ep: Endpoint, purpose: String, latencyMs: Long, tracking: ModelTracking = ModelTracking.NORMAL) {
        val p = prefs(tracking) ?: return
        val now = System.currentTimeMillis()
        val key = recKey(ep)
        if (!tracksUsage(tracking)) {
            val old = read(p, key)
            p.edit().putString(key, encodeCooldown(old.copy(failStreak = 0, cooldownUntil = 0L, lastKind = "ok"))).apply()
            return
        }
        val h = ProviderHealthRules.afterSuccess(read(p, key), now, latencyMs)
        p.edit()
            .putString(key, encode(h))
            .putString(K_RECENT, appendRecent(p, RecentCall(now, ep.displayName, cleanPurpose(purpose), latencyMs, ProviderHealthRules.outcome(true, null))))
            .apply()
    }

    @Synchronized
    fun recordFailure(ep: Endpoint, purpose: String, latencyMs: Long, message: String?, tracking: ModelTracking = ModelTracking.NORMAL) {
        val p = prefs(tracking) ?: return
        val now = System.currentTimeMillis()
        val key = recKey(ep)
        if (!tracksUsage(tracking)) {
            val old = read(p, key)
            val fail = ProviderHealthRules.afterFailure(old, now, message)
            p.edit().putString(key, encodeCooldown(fail.copy(lastFailAt = now))).apply()
            return
        }
        val h = ProviderHealthRules.afterFailure(read(p, key), now, message)
        p.edit()
            .putString(key, encode(h))
            .putString(K_RECENT, appendRecent(p, RecentCall(now, ep.displayName, cleanPurpose(purpose), latencyMs, ProviderHealthRules.outcome(false, message))))
            .apply()
    }

    /** Records the one-time action-claim retry in the Normal recent calls list. No prompt text or keys. */
    @Synchronized
    fun recordActionRetry(ep: Endpoint, purpose: String, tracking: ModelTracking = ModelTracking.NORMAL) {
        if (!tracksUsage(tracking)) return
        val p = prefs(tracking) ?: return
        val now = System.currentTimeMillis()
        p.edit()
            .putString(
                K_RECENT,
                appendRecent(
                    p,
                    RecentCall(now, ep.displayName, cleanPurpose(purpose), 0L, "action retry: no tool call")
                )
            )
            .apply()
    }

    /** Recent calls for Normal mode, newest first, at most 20. */
    @Synchronized
    fun recent(limit: Int = MAX_RECENT): List<RecentCall> {
        val p = prefs(ModelTracking.NORMAL) ?: return emptyList()
        val raw = p.getString(K_RECENT, "[]") ?: "[]"
        val out = mutableListOf<RecentCall>()
        try {
            val arr = JSONArray(raw)
            for (i in 0 until arr.length()) {
                if (out.size >= limit) break
                val o = arr.optJSONObject(i) ?: continue
                out.add(
                    RecentCall(
                        at = o.optLong("at", 0L),
                        provider = o.optString("provider", ""),
                        purpose = o.optString("purpose", ""),
                        latencyMs = o.optLong("ms", 0L),
                        outcome = o.optString("outcome", "")
                    )
                )
            }
        } catch (e: Exception) {
        }
        return out
    }

    private fun cleanPurpose(p: String): String {
        val t = p.replace(Regex("\\s+"), " ").trim()
        return if (t.isBlank()) "Chat" else t.take(24)
    }

    private fun appendRecent(p: SharedPreferences, call: RecentCall): String {
        val old = try {
            JSONArray(p.getString(K_RECENT, "[]") ?: "[]")
        } catch (e: Exception) {
            JSONArray()
        }
        val arr = JSONArray()
        arr.put(
            JSONObject()
                .put("at", call.at)
                .put("provider", call.provider)
                .put("purpose", call.purpose)
                .put("ms", call.latencyMs)
                .put("outcome", call.outcome)
        )
        for (i in 0 until old.length()) {
            if (i >= MAX_RECENT - 1) break
            arr.put(old.get(i))
        }
        return arr.toString()
    }
}

/** Runs one model call with a hard timeout and records the real outcome. */
object ModelCalls {
    suspend fun call(
        client: ModelClient,
        endpoint: Endpoint,
        system: String,
        messages: List<ChatMessage>,
        purpose: String,
        tracking: ModelTracking,
        timeoutMs: Long = FallbackRules.CALL_TIMEOUT_MS
    ): String {
        val started = System.currentTimeMillis()
        val reply: String
        try {
            val r = kotlinx.coroutines.withTimeoutOrNull(timeoutMs.coerceAtLeast(1L)) {
                client.chat(endpoint, system, messages)
            }
            if (r == null) {
                val secs = (timeoutMs / 1000L).coerceAtLeast(1L)
                throw ModelException("${endpoint.displayName} timed out after $secs s.")
            }
            reply = r
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            val msg = e.message ?: "unknown error"
            ModelHealth.recordFailure(endpoint, purpose, System.currentTimeMillis() - started, msg, tracking)
            if (e is ModelException) throw e
            throw ModelException(msg)
        }
        ModelHealth.recordSuccess(endpoint, purpose, System.currentTimeMillis() - started, tracking)
        return reply
    }
}
