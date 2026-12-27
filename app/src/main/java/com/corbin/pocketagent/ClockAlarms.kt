package com.corbin.pocketagent

import android.app.AlarmManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.provider.AlarmClock
import android.util.Log
import org.json.JSONObject
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/** A clock alarm or timer request; never saved by Rook. */
data class ClockRequest(
    val type: String, // "alarm" or "timer"
    val hour: Int = 0,
    val minute: Int = 0,
    val durationSeconds: Int = 0,
    val label: String = ""
)

sealed class ClockParse {
    data class Ok(val request: ClockRequest) : ClockParse()
    /** One short question to ask instead of guessing. */
    data class Ask(val question: String) : ClockParse()
}

/** Pure description of the Android Clock intent, so tests can check extras without Android. */
data class ClockIntentSpec(
    val action: String,
    val hour: Int? = null,
    val minute: Int? = null,
    val lengthSeconds: Int? = null,
    val message: String,
    val skipUi: Boolean
)

enum class ClockLaunchStatus { STARTED, REFUSED, NO_HANDLER, FAILED }
data class ClockLaunchResult(val status: ClockLaunchStatus, val reason: String = "")

/** Android seam for launching the Clock app and checking whether the alarm was created. */
interface ClockLauncher {
    fun canResolve(action: String): Boolean
    fun start(spec: ClockIntentSpec): ClockLaunchResult
    /** True when the alarm is in the system's next alarm clock. Android exposes no public timer list. */
    fun alarmAccepted(request: ClockRequest): Boolean = true
}

data class ClockOutcome(
    val ok: Boolean,
    val cardText: String? = null,
    val toolText: String,
    val usedFallback: Boolean = false,
    val noClockApp: Boolean = false
)

/** Pure clock rules: parsing, readable labels, intent specs and the fallback order. */
object ClockAlarmRules {
    const val ACTION_SET_ALARM = "android.intent.action.SET_ALARM"
    const val ACTION_SET_TIMER = "android.intent.action.SET_TIMER"
    const val EXTRA_HOUR = "android.intent.extra.alarm.HOUR"
    const val EXTRA_MINUTES = "android.intent.extra.alarm.MINUTES"
    const val EXTRA_LENGTH = "android.intent.extra.alarm.LENGTH"
    const val EXTRA_MESSAGE = "android.intent.extra.alarm.MESSAGE"
    const val EXTRA_SKIP_UI = "android.intent.extra.alarm.SKIP_UI"

    const val TYPE_QUESTION = "Do you want an alarm or a timer?"
    const val ALARM_TIME_QUESTION = "What time should I set the alarm for?"
    const val DURATION_QUESTION = "How long should the timer run?"
    const val NO_CLOCK_LINE = "This phone has no Clock app for this. I can set a Rook reminder instead if you want."
    const val NO_CLOCK_ABLITERATED = "This phone has no Clock app for this. Rook reminders are off in Abliterated mode."
    const val LIST_LINE = "The phone does not let an app list the alarms in your Clock app."

    private const val MAX_LABEL_CHARS = 80

    private fun cleanLabel(raw: String): String =
        raw.trim().replace(Regex("\\s+"), " ").take(MAX_LABEL_CHARS)

    private fun toLong(v: Any?): Long? = when (v) {
        is Number -> v.toLong()
        is String -> v.trim().toLongOrNull()
        else -> null
    }

    /** Reads whole duration text like "10 minutes", "1 hour 30 minutes" or "45 seconds". */
    fun parseDurationText(text: String): Int? {
        val raw = text.trim().lowercase(Locale.US).replace(Regex("\\s+"), " ")
        if (raw.isEmpty()) return null
        raw.toLongOrNull()?.let { n -> return if (n in 1..Int.MAX_VALUE) n.toInt() else null }
        val seg = Regex("(\\d+)\\s*(hours?|hrs?|hr|h|minutes?|mins?|min|m|seconds?|secs?|sec|s)\\b")
        val matches = seg.findAll(raw).toList()
        if (matches.isEmpty()) return null
        var rest = raw
        var total = 0L
        for (m in matches) {
            rest = rest.replaceFirst(m.value, " ")
            val n = m.groupValues[1].toLongOrNull() ?: return null
            val unit = m.groupValues[2]
            val mult = when {
                unit.startsWith("h") -> 3600L
                unit.startsWith("m") -> 60L
                else -> 1L
            }
            if (n > Int.MAX_VALUE / mult) return null
            total += n * mult
            if (total > Int.MAX_VALUE) return null
        }
        rest = rest.replace(Regex("\\band\\b"), " ").replace(Regex("[\\s,]+"), "")
        if (rest.isNotEmpty()) return null
        return if (total in 1..Int.MAX_VALUE) total.toInt() else null
    }

    private fun durationSeconds(durationRaw: Any?, secondsRaw: Any?, minutesRaw: Any?): Int? {
        toLong(secondsRaw)?.let { n -> return if (n in 1..Int.MAX_VALUE) n.toInt() else null }
        toLong(minutesRaw)?.let { n ->
            if (n < 1 || n > Int.MAX_VALUE / 60) return null
            return (n * 60).toInt()
        }
        return when (durationRaw) {
            null -> null
            is Number -> {
                val n = durationRaw.toLong()
                if (n in 1..Int.MAX_VALUE) n.toInt() else null
            }
            is String -> durationRaw.trim().toLongOrNull()?.let { n ->
                if (n in 1..Int.MAX_VALUE) n.toInt() else null
            } ?: parseDurationText(durationRaw)
            else -> null
        }
    }

    /** Reads model args. Missing or wrong time gives one short question, never a guess. */
    fun parse(
        typeRaw: String,
        hourRaw: Any?,
        minuteRaw: Any?,
        durationRaw: Any?,
        secondsRaw: Any?,
        minutesRaw: Any?,
        labelRaw: String
    ): ClockParse {
        val type = typeRaw.trim().lowercase(Locale.US)
        val label = cleanLabel(labelRaw)
        return when (type) {
            "alarm" -> {
                val hour = toLong(hourRaw)
                val minute = if (minuteRaw == null || minuteRaw.toString().isBlank()) 0L else toLong(minuteRaw)
                if (hour == null || minute == null || hour !in 0..23 || minute !in 0..59) {
                    ClockParse.Ask(ALARM_TIME_QUESTION)
                } else {
                    ClockParse.Ok(ClockRequest("alarm", hour = hour.toInt(), minute = minute.toInt(), label = label))
                }
            }
            "timer" -> {
                val secs = durationSeconds(durationRaw, secondsRaw, minutesRaw)
                if (secs == null || secs <= 0) ClockParse.Ask(DURATION_QUESTION)
                else ClockParse.Ok(ClockRequest("timer", durationSeconds = secs, label = label))
            }
            else -> ClockParse.Ask(TYPE_QUESTION)
        }
    }

    fun parseArgs(a: JSONObject): ClockParse = parse(
        typeRaw = a.optString("type", a.optString("kind", "")),
        hourRaw = a.opt("hour"),
        minuteRaw = a.opt("minute"),
        durationRaw = a.opt("duration"),
        secondsRaw = a.opt("duration_seconds").takeUnless { it == null || it == JSONObject.NULL } ?: a.opt("seconds"),
        minutesRaw = a.opt("minutes"),
        labelRaw = a.optString("label", a.optString("message", a.optString("what", "")))
    )

    fun formatClock(hour: Int, minute: Int): String {
        val suffix = if (hour < 12) "am" else "pm"
        var h = hour % 12
        if (h == 0) h = 12
        return "%d:%02d %s".format(Locale.US, h, minute, suffix)
    }

    private fun units(seconds: Int, plural: Boolean): List<String> {
        val h = seconds / 3600
        val m = (seconds % 3600) / 60
        val s = seconds % 60
        val out = mutableListOf<String>()
        if (h > 0) out.add("$h " + (if (!plural) "hour" else if (h == 1) "hour" else "hours"))
        if (m > 0) out.add("$m " + (if (!plural) "minute" else if (m == 1) "minute" else "minutes"))
        if (s > 0) out.add("$s " + (if (!plural) "second" else if (s == 1) "second" else "seconds"))
        if (out.isEmpty()) out.add(if (!plural) "0 minute" else "0 minutes")
        return out
    }

    /** Card and final wording: "10 minutes", "1 hour 30 minutes". */
    fun formatDuration(seconds: Int): String = units(seconds, plural = true).joinToString(" ")

    /** Step wording: "10 minute", "1 hour 30 minute". */
    fun durationNoun(seconds: Int): String = units(seconds, plural = false).joinToString(" ")

    fun stepLabel(request: ClockRequest): String = when (request.type) {
        "alarm" -> "Setting a ${formatClock(request.hour, request.minute)} alarm in the Clock app"
        "timer" -> "Setting a ${durationNoun(request.durationSeconds)} timer in the Clock app"
        else -> "Setting a Clock alarm or timer"
    }

    fun stepLabelFor(args: JSONObject): String = when (val p = parseArgs(args)) {
        is ClockParse.Ok -> stepLabel(p.request)
        is ClockParse.Ask -> {
            val type = args.optString("type", args.optString("kind", "")).trim().lowercase(Locale.US)
            if (type == "timer") "Setting a timer in the Clock app" else "Setting an alarm in the Clock app"
        }
    }

    /** Example: "Alarm set for 7:00 am, 'wake up'". */
    fun cardText(request: ClockRequest): String {
        val label = request.label.trim()
        val quoted = if (label.isEmpty()) "" else ", '$label'"
        return when (request.type) {
            "alarm" -> "Alarm set for ${formatClock(request.hour, request.minute)}$quoted"
            "timer" -> "Timer set for ${formatDuration(request.durationSeconds)}$quoted"
            else -> ""
        }
    }

    fun buildIntentSpec(request: ClockRequest, skipUi: Boolean): ClockIntentSpec = when (request.type) {
        "alarm" -> ClockIntentSpec(
            action = ACTION_SET_ALARM,
            hour = request.hour,
            minute = request.minute,
            message = request.label,
            skipUi = skipUi
        )
        else -> ClockIntentSpec(
            action = ACTION_SET_TIMER,
            lengthSeconds = request.durationSeconds,
            message = request.label,
            skipUi = skipUi
        )
    }

    /** Next local occurrence of hour:minute, used only to check whether the alarm landed. */
    fun nextAlarmAt(hour: Int, minute: Int, now: Long, zone: TimeZone = TimeZone.getDefault()): Long {
        val c = Calendar.getInstance(zone, Locale.US)
        c.timeInMillis = now
        c.set(Calendar.HOUR_OF_DAY, hour)
        c.set(Calendar.MINUTE, minute)
        c.set(Calendar.SECOND, 0)
        c.set(Calendar.MILLISECOND, 0)
        if (c.timeInMillis <= now) c.add(Calendar.DAY_OF_YEAR, 1)
        return c.timeInMillis
    }

    /** True when Corbin asks to see the clock's alarms or timers; Android has no public list API. */
    fun isListRequest(text: String): Boolean {
        val t = text.trim().lowercase(Locale.US)
        if (t.isEmpty()) return false
        if (!Regex("\\b(alarms?|timers?)\\b").containsMatchIn(t)) return false
        if (Regex("\\b(set|cancel|delete|remove|turn off|stop|create|make|start|remind)\\b").containsMatchIn(t)) return false
        return Regex("\\b(show|list|read|view|see|what|which|check|tell me|display)\\b").containsMatchIn(t)
    }

    /** Cards fit the chat; long labels are already capped. */
    fun isAlarm(request: ClockRequest): Boolean = request.type == "alarm"
}

object ClockAlarmRunner {
    fun run(request: ClockRequest, launcher: ClockLauncher, abliterated: Boolean = false): ClockOutcome {
        val action = if (request.type == "alarm") ClockAlarmRules.ACTION_SET_ALARM else ClockAlarmRules.ACTION_SET_TIMER
        fun noClock() = ClockOutcome(
            ok = false,
            toolText = if (abliterated) ClockAlarmRules.NO_CLOCK_ABLITERATED else ClockAlarmRules.NO_CLOCK_LINE,
            noClockApp = true
        )
        if (!launcher.canResolve(action)) return noClock()

        var result = launcher.start(ClockAlarmRules.buildIntentSpec(request, skipUi = true))
        if (result.status == ClockLaunchStatus.NO_HANDLER) return noClock()
        if (result.status == ClockLaunchStatus.STARTED && !launcher.alarmAccepted(request)) {
            result = ClockLaunchResult(ClockLaunchStatus.REFUSED, "SKIP_UI was not honored")
        }
        var usedFallback = false
        if (result.status == ClockLaunchStatus.REFUSED) {
            usedFallback = true
            result = launcher.start(ClockAlarmRules.buildIntentSpec(request, skipUi = false))
            if (result.status == ClockLaunchStatus.NO_HANDLER) return noClock()
        }
        if (result.status == ClockLaunchStatus.STARTED) {
            val card = ClockAlarmRules.cardText(request)
            val note = if (usedFallback) ". The Clock app is open so you can check it." else "."
            return ClockOutcome(ok = true, cardText = card, toolText = card + note, usedFallback = usedFallback)
        }
        val reason = result.reason.trim()
        return ClockOutcome(
            ok = false,
            toolText = if (reason.isEmpty()) "Could not open the Clock app. Try again." else "Could not open the Clock app: $reason",
            usedFallback = usedFallback
        )
    }
}

/** Android launcher for AlarmClock intents. Logs extras (never secrets) under RookClock. */
class AndroidClockLauncher(context: Context) : ClockLauncher {
    private val app = context.applicationContext
    @Volatile
    private var lastNextAlarmBefore: Long? = null

    private fun alarmManager(): AlarmManager? =
        try { app.getSystemService(Context.ALARM_SERVICE) as? AlarmManager } catch (e: Exception) { null }

    private fun nextAlarmTime(): Long? =
        try { alarmManager()?.nextAlarmClock?.triggerTime } catch (e: Exception) { null }

    override fun canResolve(action: String): Boolean =
        try { Intent(action).resolveActivity(app.packageManager) != null } catch (e: Exception) { false }

    private fun toIntent(spec: ClockIntentSpec): Intent {
        val i = Intent(spec.action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (spec.action == ClockAlarmRules.ACTION_SET_ALARM) {
            i.putExtra(AlarmClock.EXTRA_HOUR, spec.hour ?: 0)
            i.putExtra(AlarmClock.EXTRA_MINUTES, spec.minute ?: 0)
        } else {
            i.putExtra(AlarmClock.EXTRA_LENGTH, spec.lengthSeconds ?: 0)
        }
        i.putExtra(AlarmClock.EXTRA_MESSAGE, spec.message)
        i.putExtra(AlarmClock.EXTRA_SKIP_UI, spec.skipUi)
        return i
    }

    override fun start(spec: ClockIntentSpec): ClockLaunchResult {
        lastNextAlarmBefore = nextAlarmTime()
        val label = spec.message.take(80)
        return try {
            app.startActivity(toIntent(spec))
            Log.i(
                "RookClock",
                "start action=${spec.action} hour=${spec.hour ?: -1} minute=${spec.minute ?: -1} " +
                    "length=${spec.lengthSeconds ?: -1} message=$label skip_ui=${spec.skipUi}"
            )
            ClockLaunchResult(ClockLaunchStatus.STARTED)
        } catch (e: SecurityException) {
            Log.i("RookClock", "refused action=${spec.action} skip_ui=${spec.skipUi} ${e.javaClass.simpleName}")
            ClockLaunchResult(ClockLaunchStatus.REFUSED, "the Clock app refused the request")
        } catch (e: ActivityNotFoundException) {
            Log.i("RookClock", "no handler action=${spec.action} skip_ui=${spec.skipUi}")
            ClockLaunchResult(ClockLaunchStatus.NO_HANDLER)
        } catch (e: Exception) {
            Log.i("RookClock", "failed action=${spec.action} skip_ui=${spec.skipUi} ${e.javaClass.simpleName}")
            ClockLaunchResult(ClockLaunchStatus.FAILED, e.message ?: "unknown error")
        }
    }

    override fun alarmAccepted(request: ClockRequest): Boolean {
        if (request.type != "alarm") return true
        val expected = ClockAlarmRules.nextAlarmAt(request.hour, request.minute, System.currentTimeMillis())
        val before = lastNextAlarmBefore
        // An earlier alarm exists, so nextAlarmClock cannot show whether this one landed. Do not guess.
        if (before != null && before < expected - 60_000L) return true
        // A cold Clock app start can take several seconds before AlarmManager shows the alarm.
        val deadline = System.currentTimeMillis() + 8_000L
        while (System.currentTimeMillis() < deadline) {
            val now = nextAlarmTime()
            if (now != null && kotlin.math.abs(now - expected) <= 90_000L) return true
            try { Thread.sleep(100) } catch (e: InterruptedException) { Thread.currentThread().interrupt(); break }
        }
        Log.i("RookClock", "skip_ui alarm not confirmed in AlarmManager; retrying normal")
        return false
    }
}

data class ClockSetResult(val text: String, val ok: Boolean, val cardText: String? = null)

/** Tool-facing Clock bridge. MainActivity wires the real Android launcher; tests pass a fake. */
interface ClockAlarmOps {
    suspend fun set(request: ClockRequest, abliterated: Boolean): ClockSetResult
}

object ClockAlarmBridge : ClockAlarmOps {
    @Volatile
    var setFn: (suspend (ClockRequest, Boolean) -> ClockSetResult)? = null

    override suspend fun set(request: ClockRequest, abliterated: Boolean): ClockSetResult =
        setFn?.invoke(request, abliterated)
            ?: ClockSetResult("Error: the Clock app is not ready. Go back to the chat and try again.", false)
}
