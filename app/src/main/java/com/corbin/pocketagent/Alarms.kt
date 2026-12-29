package com.corbin.pocketagent

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.provider.Settings
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/** Piece 64: an alarm, reminder, timer or bot wake-up. Plain fields only. */
data class AlarmItem(
    val id: Long = 0,
    val type: String = "alarm", // alarm, reminder, timer
    val label: String = "wake up",
    val kind: String = "once", // once, daily, weekdays, weekly
    val hour: Int = 0,
    val minute: Int = 0,
    val dayOfWeek: Int = 0, // 1 = Monday .. 7 = Sunday
    val fireAt: Long = 0,
    val nextFireAt: Long = 0,
    val whenText: String = "",
    val durationMinutes: Int = 0,
    val durationSeconds: Int = 0,
    val enabled: Boolean = true,
    val createdAt: Long = 0,
    val lastRangAt: Long = 0,
    val snoozeUntil: Long = 0,
    val ringingAt: Long = 0,
    val botId: Long = 1,
    val botName: String = "Rook",
    val wakePrompt: String = "",
    val lastWakeAt: Long = 0,
    val lastWakeResult: String = "",
    val lastWakeError: String = "",
    val exactBlocked: Boolean = false,
    val channelId: Long = ChannelRules.DEFAULT_ID
)

data class AlarmBot(val id: Long, val name: String)

data class AlarmSpec(
    val type: String,
    val label: String,
    val kind: String = "once",
    val hour: Int = 0,
    val minute: Int = 0,
    val dayOfWeek: Int = 0,
    val fireAt: Long = 0,
    val nextFireAt: Long = 0,
    val whenText: String = "",
    val durationMinutes: Int = 0,
    val durationSeconds: Int = 0,
    val wakePrompt: String = "",
    val botId: Long = 1,
    val botName: String = "Rook",
    val channelId: Long = 0L
)

data class PendingAlarmAsk(
    val type: String,
    val label: String,
    val kind: String,
    val dayOfWeek: Int,
    val wakePrompt: String,
    val botId: Long,
    val botName: String,
    val amAt: Long,
    val pmAt: Long,
    val hour: Int,
    val minute: Int
)

sealed class AlarmChatParse {
    data class Create(val spec: AlarmSpec, val reply: String) : AlarmChatParse()
    data class Ask(val question: String, val pending: PendingAlarmAsk) : AlarmChatParse()
    data class Error(val message: String) : AlarmChatParse()
}

data class AlarmResult(
    val ok: Boolean,
    val alarm: AlarmItem? = null,
    val message: String = "",
    val error: String = "",
    val exactBlocked: Boolean = false
)

data class AlarmRingEvent(
    val alarm: AlarmItem,
    val dueAt: Long,
    val dueLine: String,
    val catchUp: Boolean,
    val wakeStatus: String,
    val wakeError: String
)

data class AlarmStateView(
    val incognito: Boolean,
    val alarms: List<AlarmItem>,
    val zoneName: String,
    val now: Long,
    val canExact: Boolean,
    val canNotify: Boolean,
    val exactBlockedLine: String,
    val ringing: List<AlarmItem>
)

interface AlarmStoreLike {
    fun loadAll(): List<AlarmItem>
    fun saveAll(alarms: List<AlarmItem>)
}

interface AlarmScheduleOps {
    fun schedule(at: Long, id: Long): Boolean // true when the exact alarm was armed
    fun cancel(id: Long)
    fun canExact(): Boolean
}

object AlarmRules {
    const val ABL_REFUSAL = "Not saved: Abliterated mode never sets alarms."
    const val ABL_OFF = "Abliterated mode: alarms are off. Nothing was changed."
    const val CLOSED_LINE = "Alarms ring on this phone even when Rook is closed. Do not force-stop Rook, or the phone cancels its alarms."
    const val EXACT_BLOCKED_LINE = "exact alarms are blocked by the phone, so this alarm may ring a little late."
    const val EXACT_CARD_LINE = "Exact alarms are blocked by the phone. Alarms still ring, but they may be a little late."
    const val NOTIFY_CARD_LINE = "Notifications are off. An alarm can only ring on this phone when notifications are allowed."
    const val SNOOZE_CHOICES = "5,10"

    private val DAY_NAMES = arrayOf("sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday")
    private val DAY_NUM = mapOf("sunday" to 7, "monday" to 1, "tuesday" to 2, "wednesday" to 3, "thursday" to 4, "friday" to 5, "saturday" to 6)

    fun clean(text: String?): String = (text ?: "").replace(Regex("\\s+"), " ").trim()
    fun lower(text: String?): String = clean(text).lowercase(Locale.US).trimEnd('.', '!', '?')
    fun capFirst(text: String): String { val s = clean(text); return if (s.isEmpty()) s else s.substring(0, 1).uppercase(Locale.US) + s.substring(1) }

    fun pad(n: Int): String = n.toString().padStart(2, '0')

    fun formatClock(hour: Int, minute: Int): String {
        val h24 = ((hour % 24) + 24) % 24
        val m = minute.coerceIn(0, 59)
        val mer = if (h24 >= 12) "pm" else "am"
        var h = h24 % 12
        if (h == 0) h = 12
        return "$h:${pad(m)} $mer"
    }

    fun formatTime(ms: Long, zone: TimeZone = TimeZone.getDefault()): String {
        if (ms <= 0L) return ""
        val c = Calendar.getInstance(zone, Locale.US); c.timeInMillis = ms
        return formatClock(c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE))
    }

    fun formatDayTime(ms: Long, now: Long = System.currentTimeMillis(), zone: TimeZone = TimeZone.getDefault()): String {
        if (ms <= 0L) return ""
        val c = Calendar.getInstance(zone, Locale.US); c.timeInMillis = ms
        val n = Calendar.getInstance(zone, Locale.US); n.timeInMillis = now
        val d0 = Calendar.getInstance(zone, Locale.US).apply { timeInMillis = now; set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis
        val c0 = Calendar.getInstance(zone, Locale.US).apply { timeInMillis = ms; set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis
        val diff = Math.round((c0 - d0).toDouble() / 86400000.0).toInt()
        val clock = formatClock(c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE))
        if (diff == 0) return "today at $clock"
        if (diff == 1) return "tomorrow at $clock"
        if (diff in 2..6) {
            val dow = isoDay(c)
            return DAY_NAMES[(if (dow == 7) 0 else dow) % 7].replaceFirstChar { it.uppercase() } + " at $clock"
        }
        val mon = arrayOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")[c.get(Calendar.MONTH)]
        return "$mon ${c.get(Calendar.DAY_OF_MONTH)} at $clock"
    }

    fun formatStamp(ms: Long, zone: TimeZone = TimeZone.getDefault()): String {
        if (ms <= 0L) return ""
        val c = Calendar.getInstance(zone, Locale.US); c.timeInMillis = ms
        val mon = arrayOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")[c.get(Calendar.MONTH)]
        return "$mon ${c.get(Calendar.DAY_OF_MONTH)}, ${formatClock(c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE))}"
    }

    fun isoDay(c: Calendar): Int = ((c.get(Calendar.DAY_OF_WEEK) + 5) % 7) + 1

    fun clockAt(now: Long, offset: Int, hour: Int, minute: Int, zone: TimeZone): Long {
        val c = Calendar.getInstance(zone, Locale.US); c.timeInMillis = now
        c.add(Calendar.DAY_OF_YEAR, offset)
        c.set(Calendar.HOUR_OF_DAY, hour); c.set(Calendar.MINUTE, minute); c.set(Calendar.SECOND, 0); c.set(Calendar.MILLISECOND, 0)
        return c.timeInMillis
    }

    fun nextDaily(now: Long, hour: Int, minute: Int, zone: TimeZone): Long {
        var at = clockAt(now, 0, hour, minute, zone)
        if (at <= now) at = clockAt(now, 1, hour, minute, zone)
        return at
    }

    fun nextWeekday(now: Long, hour: Int, minute: Int, zone: TimeZone): Long {
        for (i in 0..8) {
            val c = Calendar.getInstance(zone, Locale.US); c.timeInMillis = now; c.add(Calendar.DAY_OF_YEAR, i)
            val dow = c.get(Calendar.DAY_OF_WEEK)
            if (dow == Calendar.SATURDAY || dow == Calendar.SUNDAY) continue
            val at = clockAt(now, i, hour, minute, zone)
            if (at > now) return at
        }
        return clockAt(now, 8, hour, minute, zone)
    }

    fun nextWeekly(now: Long, dayOfWeek: Int, hour: Int, minute: Int, zone: TimeZone): Long {
        val want = if (dayOfWeek == 7) 7 else if (dayOfWeek < 1) 1 else dayOfWeek
        for (i in 0..7) {
            val c = Calendar.getInstance(zone, Locale.US); c.timeInMillis = now; c.add(Calendar.DAY_OF_YEAR, i)
            if (isoDay(c) != want) continue
            val at = clockAt(now, i, hour, minute, zone)
            if (at > now) return at
        }
        return clockAt(now, 7, hour, minute, zone)
    }

    fun nextFire(alarm: AlarmItem, now: Long, zone: TimeZone = TimeZone.getDefault()): Long = when (alarm.kind) {
        "daily" -> nextDaily(now, alarm.hour, alarm.minute, zone)
        "weekdays" -> nextWeekday(now, alarm.hour, alarm.minute, zone)
        "weekly" -> nextWeekly(now, alarm.dayOfWeek, alarm.hour, alarm.minute, zone)
        else -> if (alarm.fireAt > 0) alarm.fireAt else alarm.nextFireAt
    }

    fun repeatText(a: AlarmItem): String = when {
        a.type == "timer" -> "one time"
        a.kind == "daily" -> "every day"
        a.kind == "weekdays" -> "every weekday"
        a.kind == "weekly" -> "every " + DAY_NAMES[(if (a.dayOfWeek == 7) 0 else a.dayOfWeek.coerceIn(1, 7)) % 7].replaceFirstChar { it.uppercase() }
        else -> "one time"
    }

    fun repeatSuffix(a: AlarmItem): String = when (a.kind) {
        "daily" -> " every day"
        "weekdays" -> " every weekday"
        "weekly" -> " every " + DAY_NAMES[(if (a.dayOfWeek == 7) 0 else a.dayOfWeek.coerceIn(1, 7)) % 7].replaceFirstChar { it.uppercase() }
        else -> ""
    }

    fun timeText(a: AlarmItem): String {
        if (a.type == "timer") {
            val mins = a.durationMinutes
            if (mins >= 60) {
                val h = mins / 60; val m = mins % 60
                return "$h hour" + (if (h == 1) "" else "s") + if (m > 0) " $m minute" + (if (m == 1) "" else "s") else ""
            }
            if (mins > 0) return "$mins minute" + (if (mins == 1) "" else "s")
            return "${((a.durationSeconds.coerceAtLeast(60)) / 60)} minutes"
        }
        return formatClock(a.hour, a.minute)
    }

    fun confirmLine(a: AlarmItem): String {
        if (a.type == "timer") {
            val defaultish = Regex("^\\d+\\s+(second|minute|hour)s?\\s+timer$", RegexOption.IGNORE_CASE).matches(a.label)
            val forWhat = if (a.label.isNotBlank() && !defaultish) " for ${a.label}" else ""
            return "timer set for ${timeText(a)}$forWhat, i'll ring when it's done"
        }
        val whenText = formatClock(a.hour, a.minute) + repeatSuffix(a)
        if (a.type == "reminder") return "reminder set for $whenText, i'll remind you: ${a.label}"
        if (a.wakePrompt.isNotBlank()) return "alarm set for $whenText, i'll wake ${a.botName} and have the answer ready"
        return "alarm set for $whenText, i'll wake you"
    }

    fun dueLine(dueAt: Long, zone: TimeZone = TimeZone.getDefault()): String = "this was due at ${formatTime(dueAt, zone)} while rook was closed"

    fun remainingText(ms: Long): String {
        val total = ((ms.coerceAtLeast(0) + 999) / 1000)
        val h = total / 3600; val m = (total % 3600) / 60; val s = total % 60
        return if (h > 0) "$h:${pad(m.toInt())}:${pad(s.toInt())}" else "${pad(m.toInt())}:${pad(s.toInt())}"
    }

    fun describe(a: AlarmItem): String = if (a.type == "timer") "timer for ${timeText(a)}" else "${formatClock(a.hour, a.minute)} ${repeatText(a)}"

    fun uiList(alarms: List<AlarmItem>, now: Long, zone: TimeZone = TimeZone.getDefault()): List<AlarmItem> {
        return alarms.sortedWith(compareBy({ if (it.enabled) (if (it.snoozeUntil > 0) it.snoozeUntil else it.nextFireAt).let { x -> if (x <= 0) Long.MAX_VALUE else x } else Long.MAX_VALUE }, { it.id }))
    }

    fun nextText(a: AlarmItem, now: Long, zone: TimeZone = TimeZone.getDefault()): String {
        if (!a.enabled) return ""
        val due = if (a.snoozeUntil > 0) a.snoozeUntil else a.nextFireAt
        if (due <= 0) return ""
        if (a.type == "timer" && due > now) return "${remainingText(due - now)} left"
        return formatDayTime(due, now, zone)
    }

    fun upsert(list: List<AlarmItem>, alarm: AlarmItem): List<AlarmItem> =
        if (alarm.id > 0 && list.any { it.id == alarm.id }) list.map { if (it.id == alarm.id) alarm else it } else list + alarm

    private data class ParsedClock(val hour: Int, val minute: Int, val explicit: Boolean)

    private fun parseClockToken(raw: String): ParsedClock? {
        val text = clean(raw)
        val m = Regex("^(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?$", RegexOption.IGNORE_CASE).matchEntire(text) ?: return null
        var h = m.groupValues[1].toIntOrNull() ?: return null
        val hasColon = m.groupValues[2].isNotEmpty()
        val min = if (hasColon) m.groupValues[2].toIntOrNull() ?: return null else 0
        val mer = m.groupValues[3].lowercase(Locale.US)
        if (min !in 0..59) return null
        var explicit = false
        if (mer.isNotEmpty()) {
            if (h !in 1..12) return null
            explicit = true
            h = when { mer == "am" && h == 12 -> 0; mer == "pm" && h != 12 -> h + 12; else -> h }
        } else if (hasColon) {
            if (h > 23) return null
            explicit = h > 12 || h == 0 || Regex("^0\\d").containsMatchIn(m.groupValues[1])
        } else {
            if (h > 23) return null
            explicit = h > 12 || h == 0
        }
        return ParsedClock(h, min, explicit)
    }

    private fun durationWords(n: Long, unit: String): String = when (unit) {
        "sec" -> "$n second" + (if (n == 1L) "" else "s")
        "min" -> "$n minute" + (if (n == 1L) "" else "s")
        else -> "$n hour" + (if (n == 1L) "" else "s")
    }

    private fun timerNoun(n: Long, unit: String): String = when (unit) {
        "sec" -> "$n second timer"
        "min" -> "$n minute timer"
        else -> "$n hour timer"
    }

    private fun unitOf(word: String): String = when {
        word.startsWith("sec") -> "sec"
        word.startsWith("min") -> "min"
        else -> "hour"
    }

    private fun unitMs(unit: String): Long = when (unit) { "sec" -> 1000L; "min" -> 60_000L; else -> 3_600_000L }

    private fun keepCase(original: String, lowPart: String): String {
        val src = clean(original)
        val i = src.lowercase(Locale.US).indexOf(lowPart.lowercase(Locale.US))
        if (i < 0) return lowPart
        return src.substring(i, i + lowPart.length)
    }

    private fun cleanAction(raw: String): String {
        var s = Regex("^(?:to|that|and ask(?:ing)?(?: for)?|ask(?:ing)?(?: for)?|and tell me|tell me|to ask(?: for)?|have(?: [a-z]+)?)\\s+", RegexOption.IGNORE_CASE).replace(clean(raw), "")
        return clean(s).trimEnd('.', '!', '?')
    }

    private fun looksLikeWakePrompt(action: String): Boolean =
        Regex("\\b(?:ask|tell me|give me|check|find|prepare|summari[sz]e|look up|see what|report|pull)\\b", RegexOption.IGNORE_CASE).containsMatchIn(action)

    private fun askBareHour(type: String, hour: Int, minute: Int, now: Long, zone: TimeZone, label: String, kind: String, dayOfWeek: Int, wakePrompt: String, botId: Long, botName: String): AlarmChatParse? {
        val amHour = hour % 12
        val pmHour = amHour + 12
        if (type == "alarm" && hour in 7..11) {
            if (clockAt(now, 0, amHour, minute, zone) > now) return null
        }
        var amAt = clockAt(now, 0, amHour, minute, zone)
        if (amAt <= now) amAt = clockAt(now, 1, amHour, minute, zone)
        var pmAt = clockAt(now, 0, pmHour, minute, zone)
        if (pmAt <= now) pmAt = clockAt(now, 1, pmHour, minute, zone)
        val q = "did you mean ${formatClock(amHour, minute)} or ${formatClock(pmHour, minute)}?"
        return AlarmChatParse.Ask(q, PendingAlarmAsk(type, label, kind, dayOfWeek, wakePrompt, botId, botName, amAt, pmAt, hour, minute))
    }

    private sealed class TimeParsed {
        data class Ok(val hour: Int, val minute: Int, val fireAt: Long, val whenText: String, val durationMinutes: Int = 0, val durationSeconds: Int = 0) : TimeParsed()
        data class Ask(val result: AlarmChatParse.Ask) : TimeParsed()
        data class Err(val message: String) : TimeParsed()
    }

    private fun parseTimePhrase(phraseRaw: String, now: Long, type: String, zone: TimeZone, opts: PendingBase = PendingBase()): TimeParsed {
        var raw = lower(phraseRaw).replace(Regex("^at\\s+"), "")
        if (raw.isEmpty()) return TimeParsed.Err("Say when, for example \"at 7:00 am\" or \"in 20 minutes\".")
        val rel = Regex("^in\\s+(\\d+)\\s*(second|seconds|sec|secs|minute|minutes|min|mins|hour|hours|hr|hrs)$", RegexOption.IGNORE_CASE).matchEntire(raw)
        if (rel != null) {
            val n = rel.groupValues[1].toLongOrNull() ?: 0L
            if (n <= 0L) return TimeParsed.Err("Pick a time in the future.")
            val unit = unitOf(rel.groupValues[2].lowercase(Locale.US))
            val ms = n * unitMs(unit)
            val fireAt = now + ms
            val c = Calendar.getInstance(zone, Locale.US).apply { timeInMillis = fireAt }
            val mins = if (unit == "min") n.toInt() else Math.max(1, Math.round(ms / 60000.0).toInt())
            return TimeParsed.Ok(c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE), fireAt, "in ${durationWords(n, unit)}", mins, if (unit == "sec") n.toInt() else Math.round(ms / 1000.0).toInt())
        }
        var dayQualifier = ""
        val trailing = Regex("^(.+?)\\s+(today|tomorrow)$", RegexOption.IGNORE_CASE).matchEntire(raw)
        if (trailing != null) { raw = trailing.groupValues[1]; dayQualifier = trailing.groupValues[2].lowercase(Locale.US) }
        else {
            val leading = Regex("^(today|tomorrow)(?:\\s+at)?\\s+(.+)$", RegexOption.IGNORE_CASE).matchEntire(raw)
            if (leading != null) { dayQualifier = leading.groupValues[1].lowercase(Locale.US); raw = leading.groupValues[2].replace(Regex("^at\\s+", RegexOption.IGNORE_CASE), "") }
        }
        val t = parseClockToken(raw) ?: return TimeParsed.Err("That time is not clear. Try 7:00 am, 7:00 pm or 19:00.")
        val repeat = opts.repeat
        var resolvedHour = t.hour
        var fireAt = 0L
        if (!t.explicit) {
            val morningType = type == "alarm" || repeat
            if (morningType) {
                if (dayQualifier == "today") {
                    val at = clockAt(now, 0, t.hour % 12, t.minute, zone)
                    if (at <= now) return TimeParsed.Err("That time has already passed today. Pick a later time.")
                    resolvedHour = t.hour % 12; fireAt = at
                } else if (dayQualifier == "tomorrow") {
                    resolvedHour = if (t.hour == 12) 12 else t.hour % 12
                    fireAt = clockAt(now, 1, resolvedHour, t.minute, zone)
                } else if (repeat) {
                    resolvedHour = if (t.hour == 12) 12 else t.hour % 12
                } else if (t.hour == 12) {
                    var at = clockAt(now, 0, 12, t.minute, zone)
                    if (at <= now) at = clockAt(now, 1, 12, t.minute, zone)
                    resolvedHour = 12; fireAt = at
                } else {
                    val ask = askBareHour("alarm", t.hour, t.minute, now, zone, opts.label, opts.kind, opts.dayOfWeek, opts.wakePrompt, opts.botId, opts.botName)
                    if (ask != null) return TimeParsed.Ask(ask as AlarmChatParse.Ask)
                    resolvedHour = t.hour; fireAt = clockAt(now, 0, t.hour, t.minute, zone)
                }
            } else {
                if (dayQualifier == "tomorrow") {
                    resolvedHour = if (t.hour == 12) 12 else (t.hour % 12) + 12
                    fireAt = clockAt(now, 1, resolvedHour, t.minute, zone)
                } else if (t.hour == 12) {
                    var at = clockAt(now, 0, 12, t.minute, zone)
                    if (at <= now) at = clockAt(now, 1, 12, t.minute, zone)
                    resolvedHour = 12; fireAt = at
                } else {
                    resolvedHour = (t.hour % 12) + 12
                    fireAt = clockAt(now, 0, resolvedHour, t.minute, zone)
                    if (fireAt <= now) fireAt = clockAt(now, 1, resolvedHour, t.minute, zone)
                }
            }
        } else {
            val offset = if (dayQualifier == "tomorrow") 1 else 0
            fireAt = clockAt(now, offset, t.hour, t.minute, zone)
            if (dayQualifier == "today" && fireAt <= now) return TimeParsed.Err("That time has already passed today. Pick a later time.")
            if (!repeat && dayQualifier.isEmpty() && fireAt <= now) fireAt = clockAt(now, 1, t.hour, t.minute, zone)
            if (repeat) fireAt = 0L
        }
        return TimeParsed.Ok(resolvedHour, t.minute, if (repeat) 0L else fireAt, "at ${formatClock(resolvedHour, t.minute)}")
    }

    private data class PendingBase(
        val repeat: Boolean = false,
        val label: String = "",
        val kind: String = "once",
        val dayOfWeek: Int = 0,
        val wakePrompt: String = "",
        val botId: Long = 1,
        val botName: String = "Rook"
    )

    private fun buildSpec(type: String, labelRaw: String, kind: String, hour: Int, minute: Int, dayOfWeek: Int, fireAt: Long, whenText: String, durationMinutes: Int, durationSeconds: Int, wakePrompt: String, botId: Long, botName: String, now: Long, zone: TimeZone): AlarmSpec {
        val label = clean(labelRaw).ifEmpty { if (type == "alarm") "wake up" else if (type == "timer") "timer" else "reminder" }
        var next = 0L
        if (kind == "once") next = fireAt else {
            val tmp = AlarmItem(kind = kind, hour = hour, minute = minute, dayOfWeek = dayOfWeek)
            next = nextFire(tmp, now, zone)
        }
        return AlarmSpec(type, label, kind, hour, minute, dayOfWeek, if (kind == "once") fireAt else 0, next, whenText, durationMinutes, durationSeconds, clean(wakePrompt), botId, botName)
    }

    fun findBot(original: String, bots: List<AlarmBot>): Pair<AlarmBot, String>? {
        val low = original.lowercase(Locale.US)
        for (b in bots) {
            val name = clean(b.name)
            if (name.isEmpty()) continue
            val lname = name.lowercase(Locale.US)
            for (prefix in listOf("wake $lname ", "wake up $lname ")) {
                if (low.startsWith(prefix)) {
                    val fullPrefix = if (prefix.startsWith("wake up")) "wake up $name" else "wake $name"
                    if (original.length > fullPrefix.length) return b to original.substring(fullPrefix.length).trim()
                }
            }
        }
        return null
    }

    /** Reads one plain chat line. Returns null when it is not an alarm request. */
    fun parseChat(rawText: String?, now: Long, zone: TimeZone = TimeZone.getDefault(), bots: List<AlarmBot> = emptyList()): AlarmChatParse? {
        val original = clean(rawText)
        val low = lower(original)
        if (low.isEmpty()) return null

        // Timers: set a 20 minute timer / set a timer for 20 minutes called tea
        var m = Regex("^(?:set\\s+|start\\s+)?(?:a\\s+|an\\s+)?(\\d+)\\s*(second|seconds|sec|secs|minute|minutes|min|mins|hour|hours|hr|hrs)\\s+timer(?:\\s+(?:for|called|named|labelled|labeled)\\s+(.+))?$").matchEntire(low)
        if (m == null) m = Regex("^(?:set\\s+|start\\s+)?(?:a\\s+|an\\s+)?timer\\s+(?:for\\s+)?(\\d+)\\s*(second|seconds|sec|secs|minute|minutes|min|mins|hour|hours|hr|hrs)(?:\\s+(?:called|named|labelled|labeled|for)\\s+(.+))?$").matchEntire(low)
        if (m != null) {
            val n = m.groupValues[1].toLongOrNull() ?: 0L
            if (n <= 0L) return AlarmChatParse.Error("Pick a time in the future.")
            val unit = unitOf(m.groupValues[2].lowercase(Locale.US))
            val ms = n * unitMs(unit)
            val extra = clean(m.groupValues[3])
            val label = extra.ifEmpty { timerNoun(n, unit) }
            val mins = if (unit == "min") n.toInt() else Math.max(1, Math.round(ms / 60000.0).toInt())
            val spec = buildSpec("timer", label, "once", 0, 0, 0, now + ms, "in ${durationWords(n, unit)}", mins, if (unit == "sec") n.toInt() else Math.round(ms / 1000.0).toInt(), "", 1, "Rook", now, zone)
            val c = Calendar.getInstance(zone, Locale.US).apply { timeInMillis = spec.fireAt }
            val fixed = spec.copy(hour = c.get(Calendar.HOUR_OF_DAY), minute = c.get(Calendar.MINUTE))
            return AlarmChatParse.Create(fixed, confirmLine(AlarmItem(type = "timer", label = fixed.label, durationMinutes = fixed.durationMinutes, durationSeconds = fixed.durationSeconds)))
        }

        val wakeBotFound = findBot(original, bots)
        var wakeBot: AlarmBot? = wakeBotFound?.first
        var restForBot = wakeBotFound?.second ?: original

        // in 20 minutes remind me the oven is on / in 20 minutes wake me
        m = Regex("^in\\s+(\\d+)\\s*(second|seconds|sec|secs|minute|minutes|min|mins|hour|hours|hr|hrs)\\s+(remind me|tell me|wake me)(?:\\s+(?:to|that))?\\s*(.*)$").matchEntire(low)
        if (m != null) {
            val n = m.groupValues[1].toLongOrNull() ?: 0L
            if (n <= 0L) return AlarmChatParse.Error("Pick a time in the future.")
            val unit = unitOf(m.groupValues[2].lowercase(Locale.US))
            val verb = m.groupValues[3]
            val action = keepCase(original, clean(m.groupValues[4]))
            if (verb == "remind me" && action.isEmpty()) return AlarmChatParse.Error("Say what you want me to remind you about.")
            val type = if (verb == "wake me") "alarm" else "reminder"
            val label = if (verb == "wake me") action.ifEmpty { "wake up" } else action
            val wake = if (type == "reminder" && looksLikeWakePrompt(action)) action else ""
            val spec0 = buildSpec(type, label, "once", 0, 0, 0, now + n * unitMs(unit), "in ${durationWords(n, unit)}", 0, 0, wake, 1, "Rook", now, zone)
            val c = Calendar.getInstance(zone, Locale.US).apply { timeInMillis = spec0.fireAt }
            val spec = spec0.copy(hour = c.get(Calendar.HOUR_OF_DAY), minute = c.get(Calendar.MINUTE))
            return AlarmChatParse.Create(spec, confirmLine(AlarmItem(type = spec.type, label = spec.label, hour = spec.hour, minute = spec.minute, kind = "once")))
        }
        // remind me in 20 minutes ...
        m = Regex("^remind me\\s+in\\s+(\\d+)\\s*(second|seconds|sec|secs|minute|minutes|min|mins|hour|hours|hr|hrs)\\s+(?:to\\s+|that\\s+)?(.+)$").matchEntire(low)
        if (m != null) {
            val n = m.groupValues[1].toLongOrNull() ?: 0L
            if (n <= 0L) return AlarmChatParse.Error("Pick a time in the future.")
            val unit = unitOf(m.groupValues[2].lowercase(Locale.US))
            val action = keepCase(original, clean(m.groupValues[3]))
            if (action.isEmpty()) return AlarmChatParse.Error("Say what I should remind you about.")
            val spec0 = buildSpec("reminder", action, "once", 0, 0, 0, now + n * unitMs(unit), "in ${durationWords(n, unit)}", 0, 0, if (looksLikeWakePrompt(action)) action else "", 1, "Rook", now, zone)
            val c = Calendar.getInstance(zone, Locale.US).apply { timeInMillis = spec0.fireAt }
            val spec = spec0.copy(hour = c.get(Calendar.HOUR_OF_DAY), minute = c.get(Calendar.MINUTE))
            return AlarmChatParse.Create(spec, confirmLine(AlarmItem(type = "reminder", label = spec.label, hour = spec.hour, minute = spec.minute, kind = "once")))
        }

        var type = ""
        var rest = ""
        var wakePrompt = ""
        var botId = 1L; var botName = "Rook"
        var wakeTarget = ""
        if (wakeBot != null) {
            type = "alarm"; rest = restForBot; botId = wakeBot.id; botName = wakeBot.name
        } else if (Regex("^wake me(?: up)?\\b").containsMatchIn(low) || Regex("^set (?:an )?alarm\\b").containsMatchIn(low) || Regex("^alarm\\b").containsMatchIn(low)) {
            type = "alarm"
            rest = Regex("^(?:wake me(?: up)?|set (?:an )?alarm(?:\\s+for)?|alarm(?:\\s+for)?)\\s*", RegexOption.IGNORE_CASE).replace(original, "").trim()
        } else if (Regex("^remind me\\b").containsMatchIn(low)) {
            type = "reminder"
            rest = Regex("^remind me\\s*", RegexOption.IGNORE_CASE).replace(original, "").trim()
            val mm = Regex("^(at\\s+.+?|in\\s+\\d+\\s+\\w+|tomorrow(?:\\s+at)?\\s+.+?|today(?:\\s+at)?\\s+.+?)\\s+(?:to|that)\\s+(.+)$", RegexOption.IGNORE_CASE).matchEntire(rest)
            if (mm != null) rest = "${mm.groupValues[2]} ${mm.groupValues[1]}"
        } else if (Regex("^at\\s+.+?\\s+remind me\\b").containsMatchIn(low)) {
            val mm = Regex("^at\\s+(.+?)\\s+remind me(?:\\s+(?:to|that))?\\s+(.+)$", RegexOption.IGNORE_CASE).matchEntire(original)
            if (mm != null) { type = "reminder"; rest = "${mm.groupValues[2]} at ${mm.groupValues[1]}" }
        } else if (Regex("^(every\\b|daily\\b|weekdays\\b)").containsMatchIn(low)) {
            type = ""
        } else return null

        var kind = "once"; var dayOfWeek = 0
        val repeatSource = if (wakeBot != null) rest else if (type.isNotEmpty()) rest else original
        var repeatAfter = repeatSource
        var rm = Regex("^(?:every weekday|every weekdays|weekdays)\\s+(?:at\\s+)?(.+)$", RegexOption.IGNORE_CASE).matchEntire(repeatSource)
        if (rm != null) { kind = "weekdays"; repeatAfter = rm.groupValues[1] }
        else {
            rm = Regex("^(?:every day|daily)\\s+(?:at\\s+)?(.+)$", RegexOption.IGNORE_CASE).matchEntire(repeatSource)
            if (rm != null) { kind = "daily"; repeatAfter = rm.groupValues[1] }
            else {
                rm = Regex("^every\\s+([a-z]+)\\s+(?:at\\s+)?(.+)$", RegexOption.IGNORE_CASE).matchEntire(repeatSource)
                if (rm != null && DAY_NUM[rm.groupValues[1].lowercase(Locale.US)] != null) { kind = "weekly"; dayOfWeek = DAY_NUM[rm.groupValues[1].lowercase(Locale.US)]!!; repeatAfter = rm.groupValues[2] }
            }
        }

        if (kind != "once") {
            val after = repeatAfter.trim()
            var timePart = ""; var tail = ""
            val tm1 = Regex("^at\\s+(.+?)\\s+(?=(?:tell|ask|remind|give|check|find|prepare|summari[sz]e|look|report|pull|to)\\b)(.+)$", RegexOption.IGNORE_CASE).matchEntire(after)
            if (tm1 != null) { timePart = tm1.groupValues[1]; tail = tm1.groupValues[2] }
            else {
                val tm2 = Regex("^(at\\s+\\S+(?:\\s+(?:am|pm))?)\\s+(.+)$", RegexOption.IGNORE_CASE).matchEntire(after)
                if (tm2 != null) { timePart = tm2.groupValues[1]; tail = tm2.groupValues[2] }
                else if (Regex("^at\\s+", RegexOption.IGNORE_CASE).containsMatchIn(after)) timePart = after
                else if (Regex("^(?:today|tomorrow)\\b|^\\d").containsMatchIn(after)) {
                    val tokens = after.split(" ").filter { it.isNotEmpty() }
                    var take = 1
                    if (tokens.size > 1 && Regex("^(am|pm)$", RegexOption.IGNORE_CASE).matches(tokens[1])) take = 2
                    if (tokens.isNotEmpty() && tokens[0].equals("tomorrow", true)) take = if (tokens.size > 2 && tokens[1].equals("at", true)) 3 else 2
                    take = take.coerceAtMost(tokens.size)
                    timePart = tokens.take(take).joinToString(" ")
                    tail = tokens.drop(take).joinToString(" ")
                }
            }
            if (timePart.isEmpty()) return AlarmChatParse.Error("Say the time, for example \"every weekday at 8:00 am\".")
            if (type.isEmpty()) {
                type = if (tail.isNotEmpty() && (looksLikeWakePrompt(tail) || Regex("tell me|ask|remind|check|find|give|prepare", RegexOption.IGNORE_CASE).containsMatchIn(tail))) "reminder" else "alarm"
            }
            val actionText = clean(tail)
            val tp = parseTimePhrase(timePart, now, type, zone, PendingBase(repeat = true, wakePrompt = wakePrompt, botId = botId, botName = botName))
            if (tp is TimeParsed.Ask) return tp.result
            if (tp is TimeParsed.Err) return AlarmChatParse.Error(tp.message)
            tp as TimeParsed.Ok
            var label = ""
            if (type == "reminder") {
                val rawAct = clean(actionText).trimEnd('.', '!', '?')
                val act = cleanAction(actionText)
                if (act.isEmpty() && rawAct.isEmpty() && wakePrompt.isEmpty()) return AlarmChatParse.Error("Say what I should remind you about.")
                if (wakePrompt.isEmpty() && looksLikeWakePrompt(rawAct)) wakePrompt = rawAct
                label = wakePrompt.ifEmpty { act.ifEmpty { rawAct } }
            } else {
                label = if (wakePrompt.isNotEmpty()) "wake $botName" else "alarm"
                if (wakePrompt.isEmpty() && actionText.isNotEmpty() && !actionText.startsWith("at", true)) label = cleanAction(actionText)
            }
            val spec = buildSpec(type, label, kind, tp.hour, tp.minute, dayOfWeek, 0, "at ${formatClock(tp.hour, tp.minute)}${repeatSuffix(AlarmItem(kind = kind, dayOfWeek = dayOfWeek))}".replace(Regex("\\s+"), " ").trim(), 0, 0, wakePrompt, botId, botName, now, zone)
            val c = AlarmItem(type = spec.type, label = spec.label, kind = kind, hour = tp.hour, minute = tp.minute, dayOfWeek = dayOfWeek, wakePrompt = wakePrompt, botName = botName)
            return AlarmChatParse.Create(spec, confirmLine(c))
        }

        // One-shot remainder.
        var phrase = rest
        if (wakeBot != null) {
            val mm = Regex("^(at\\s+\\S+(?:\\s+(?:am|pm))?|tomorrow(?:\\s+at)?\\s+\\S+(?:\\s+(?:am|pm))?|in\\s+\\d+\\s+\\w+)\\s+(?:and\\s+)?(.*)$", RegexOption.IGNORE_CASE).matchEntire(phrase)
            if (mm != null) { phrase = mm.groupValues[1]; wakeTarget = clean(mm.groupValues[2]).trimEnd('.', '!', '?') }
        }
        var leadAction = ""
        var timePhrase = phrase
        if (!Regex("^(at\\s+.+|tomorrow(?:\\s+at)?\\s+.+|today(?:\\s+at)?\\s+.+|in\\s+\\d+\\s+\\w+)$", RegexOption.IGNORE_CASE).matches(phrase)) {
            val mm = Regex("^(.*?)\\s+(at\\s+.+|tomorrow(?:\\s+at)?\\s+.+|in\\s+\\d+\\s+\\w+)$", RegexOption.IGNORE_CASE).matchEntire(phrase)
            if (mm != null) { leadAction = clean(mm.groupValues[1]); timePhrase = mm.groupValues[2] }
        }
        val pbase = PendingBase(false, clean(wakeTarget.ifEmpty { leadAction }.ifEmpty { wakePrompt }), "once", 0, clean(wakeTarget.ifEmpty { leadAction }.ifEmpty { wakePrompt }), botId, botName)
        var tp = parseTimePhrase(timePhrase, now, if (type == "alarm") "alarm" else "reminder", zone, pbase)
        if (tp is TimeParsed.Ask) return tp.result
        if (tp is TimeParsed.Err) {
            if (type == "alarm" && !Regex("^(at|in|today|tomorrow)\\b", RegexOption.IGNORE_CASE).containsMatchIn(timePhrase)) {
                val stars = Regex("^(\\S+(?:\\s+(?:am|pm))?)\\s+(.*)$", RegexOption.IGNORE_CASE).matchEntire(timePhrase)
                if (stars != null) {
                    val tp2 = parseTimePhrase(stars.groupValues[1], now, "alarm", zone)
                    if (tp2 is TimeParsed.Ok) { tp = tp2; if (leadAction.isEmpty()) leadAction = clean(stars.groupValues[2]) }
                }
            }
        }
        if (tp is TimeParsed.Err) return AlarmChatParse.Error(tp.message)
        tp as TimeParsed.Ok

        if (type == "alarm") {
            val labelText = clean(wakeTarget.ifEmpty { leadAction }).ifEmpty { "wake up" }
            val wakeTxt = if (wakeBot != null && wakeTarget.isNotEmpty()) wakeTarget else ""
            val label = if (wakeBot != null) "wake $botName" else labelText
            val spec = buildSpec("alarm", label, "once", tp.hour, tp.minute, 0, tp.fireAt, tp.whenText, tp.durationMinutes, tp.durationSeconds, wakeTxt, botId, botName, now, zone)
            return AlarmChatParse.Create(spec, confirmLine(AlarmItem(type = "alarm", label = label, hour = tp.hour, minute = tp.minute, botName = botName, wakePrompt = wakeTxt)))
        }
        var action = cleanAction(leadAction.ifEmpty { wakeTarget }.ifEmpty { wakePrompt })
        if (action.isEmpty()) return AlarmChatParse.Error("Say what I should remind you about.")
        val shouldWake = wakePrompt.isNotEmpty() || wakeBot != null || looksLikeWakePrompt(action)
        val label = cleanAction(Regex("^remind me\\s+", RegexOption.IGNORE_CASE).replace(action, ""))
        val finalLabel = if (label.isEmpty()) action else label
        val wakeFinal = if (wakeBot != null) action else if (shouldWake) action else ""
        val spec = buildSpec("reminder", finalLabel, "once", tp.hour, tp.minute, 0, tp.fireAt, tp.whenText, tp.durationMinutes, tp.durationSeconds, wakeFinal, botId, botName, now, zone)
        return AlarmChatParse.Create(spec, confirmLine(AlarmItem(type = "reminder", label = finalLabel, hour = tp.hour, minute = tp.minute, botName = botName, wakePrompt = wakeFinal)))
    }

    /** Parses the free time field on the Alarms screen: 7, 7:00, 7 am, 6:30 pm, 19:00, tomorrow 6:30. */
    fun parseUserTime(text: String?, now: Long, zone: TimeZone = TimeZone.getDefault()): Long? {
        var low = lower(text)
        if (low.isEmpty()) return null
        var dayOffset = 0
        if (low.startsWith("tomorrow ")) { dayOffset = 1; low = low.removePrefix("tomorrow").trim().replace(Regex("^at\\s+"), "") }
        else if (low.startsWith("today ")) { low = low.removePrefix("today").trim().replace(Regex("^at\\s+"), "") }
        low = low.replace(Regex("^at\\s+"), "")
        val t = parseClockToken(low) ?: return null
        if (dayOffset == 1) return clockAt(now, 1, t.hour, t.minute, zone)
        if (t.explicit) {
            val at = clockAt(now, 0, t.hour, t.minute, zone)
            return if (at > now) at else clockAt(now, 1, t.hour, t.minute, zone)
        }
        if (t.hour == 12) return nextDaily(now, 12, t.minute, zone)
        if (t.hour in 1..11) {
            val am = clockAt(now, 0, t.hour, t.minute, zone)
            if (am > now) return am
            val pm = clockAt(now, 0, t.hour + 12, t.minute, zone)
            return if (pm > now) pm else clockAt(now, 1, t.hour, t.minute, zone)
        }
        return null
    }

    fun resolvePending(pending: PendingAlarmAsk, rawText: String?, now: Long, zone: TimeZone): AlarmChatParse.Create? {
        val low = lower(rawText)
        val am = Regex("^(?:am|a\\.?m\\.?|morning|in the morning|the morning|(?:at )?\\d{1,2}(?::\\d{2})?\\s*a\\.?m\\.?)$").matches(low)
        val pm = Regex("^(?:pm|p\\.?m\\.?|afternoon|evening|tonight|in the evening|in the afternoon|(?:at )?\\d{1,2}(?::\\d{2})?\\s*p\\.?m\\.?)$").matches(low)
        if (!am && !pm) return null
        val at = if (am) pending.amAt else pending.pmAt
        val c = Calendar.getInstance(zone, Locale.US).apply { timeInMillis = at }
        val spec = buildSpec(pending.type, pending.label.ifEmpty { if (pending.type == "alarm") "wake up" else "reminder" },
            if (pending.kind.isEmpty()) "once" else pending.kind, c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE), pending.dayOfWeek, at,
            "at ${formatClock(c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE))}", 0, 0, pending.wakePrompt, pending.botId, pending.botName, now, zone)
        val a = AlarmItem(type = spec.type, label = spec.label, kind = spec.kind, hour = spec.hour, minute = spec.minute, wakePrompt = spec.wakePrompt, botName = spec.botName)
        return AlarmChatParse.Create(spec, confirmLine(a))
    }

    fun looksLikeAlarmRequest(rawText: String?): Boolean {
        val low = lower(rawText)
        return Regex("\\b(?:wake me|remind me|alarm|timer)\\b").containsMatchIn(low) ||
            Regex("^every (?:weekday|day|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\\b").containsMatchIn(low)
    }
}

class PrefsAlarmStore(context: Context) : AlarmStoreLike {
    private val prefs = context.applicationContext.getSharedPreferences("rook_alarms", Context.MODE_PRIVATE)

    override fun loadAll(): List<AlarmItem> {
        val out = ArrayList<AlarmItem>()
        try {
            val raw = prefs.getString("alarms_v1", "[]") ?: "[]"
            val arr = JSONArray(raw)
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                out.add(AlarmItem(
                    id = o.optLong("id"), type = o.optString("type", "alarm"), label = o.optString("label", "wake up"),
                    kind = o.optString("kind", "once"), hour = o.optInt("hour"), minute = o.optInt("minute"),
                    dayOfWeek = o.optInt("dayOfWeek"), fireAt = o.optLong("fireAt"), nextFireAt = o.optLong("nextFireAt"),
                    whenText = o.optString("whenText"), durationMinutes = o.optInt("durationMinutes"), durationSeconds = o.optInt("durationSeconds"),
                    enabled = o.optBoolean("enabled", true), createdAt = o.optLong("createdAt"), lastRangAt = o.optLong("lastRangAt"),
                    snoozeUntil = o.optLong("snoozeUntil"), ringingAt = o.optLong("ringingAt"), botId = o.optLong("botId", 1),
                    botName = o.optString("botName", "Rook"), wakePrompt = o.optString("wakePrompt"), lastWakeAt = o.optLong("lastWakeAt"),
                    lastWakeResult = o.optString("lastWakeResult"), lastWakeError = o.optString("lastWakeError"), exactBlocked = o.optBoolean("exactBlocked", false),
                    channelId = o.optLong("channelId", ChannelRules.DEFAULT_ID).takeIf { it > 0L } ?: ChannelRules.DEFAULT_ID
                ))
            }
        } catch (e: Exception) { Log.i("RookAlarms", "load failed: ${e.message}") }
        return out
    }

    override fun saveAll(alarms: List<AlarmItem>) {
        try {
            val arr = JSONArray()
            for (a in alarms) {
                arr.put(JSONObject().apply {
                    put("id", a.id); put("type", a.type); put("label", a.label); put("kind", a.kind)
                    put("hour", a.hour); put("minute", a.minute); put("dayOfWeek", a.dayOfWeek)
                    put("fireAt", a.fireAt); put("nextFireAt", a.nextFireAt); put("whenText", a.whenText)
                    put("durationMinutes", a.durationMinutes); put("durationSeconds", a.durationSeconds)
                    put("enabled", a.enabled); put("createdAt", a.createdAt); put("lastRangAt", a.lastRangAt)
                    put("snoozeUntil", a.snoozeUntil); put("ringingAt", a.ringingAt); put("botId", a.botId)
                    put("botName", a.botName); put("wakePrompt", a.wakePrompt); put("lastWakeAt", a.lastWakeAt)
                    put("lastWakeResult", a.lastWakeResult); put("lastWakeError", a.lastWakeError); put("exactBlocked", a.exactBlocked)
                    put("channelId", a.channelId.takeIf { it > 0L } ?: ChannelRules.DEFAULT_ID)
                })
            }
            prefs.edit().putString("alarms_v1", arr.toString()).commit()
        } catch (e: Exception) { Log.i("RookAlarms", "save failed: ${e.message}") }
    }
}

class AlarmSystemOps(private val context: Context) : AlarmScheduleOps {
    private fun manager(): AlarmManager? = try { context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager } catch (e: Exception) { null }

    private fun pending(id: Long): PendingIntent {
        val i = Intent(context, AlarmRingReceiver::class.java).apply {
            action = AlarmRingReceiver.ACTION_RING
            putExtra("alarm_id", id)
        }
        return PendingIntent.getBroadcast(context, (9700 + id).toInt(), i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    override fun canExact(): Boolean {
        if (Build.VERSION.SDK_INT < 31) return true
        return try { manager()?.canScheduleExactAlarms() == true } catch (e: Exception) { false }
    }

    override fun schedule(at: Long, id: Long): Boolean {
        val am = manager() ?: return false
        val pi = pending(id)
        val exact = canExact()
        try {
            if (exact) {
                if (Build.VERSION.SDK_INT >= 23) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
                else am.setExact(AlarmManager.RTC_WAKEUP, at, pi)
            } else {
                if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
                else am.set(AlarmManager.RTC_WAKEUP, at, pi)
            }
        } catch (e: SecurityException) {
            try { am.set(AlarmManager.RTC_WAKEUP, at, pi) } catch (e2: Exception) { return false }
            return false
        } catch (e: Exception) { return false }
        return exact
    }

    override fun cancel(id: Long) {
        try { manager()?.cancel(pending(id)) } catch (e: Exception) { }
    }
}

class AlarmEngine(
    private val store: AlarmStoreLike,
    private val ops: AlarmScheduleOps,
    private val clock: () -> Long = { System.currentTimeMillis() },
    private val zone: () -> TimeZone = { TimeZone.getDefault() },
    private val abliterated: () -> Boolean = { false }
) {
    var pendingAsk: PendingAlarmAsk? = null
    /** Piece 85: alarms created and listed in the active channel. Ringing still works for every channel. */
    var activeChannelId: Long = ChannelRules.DEFAULT_ID

    fun isOff(): Boolean = abliterated()
    fun alarms(): List<AlarmItem> = if (isOff()) emptyList() else store.loadAll()
    fun alarmsForChannel(channelId: Long = activeChannelId): List<AlarmItem> = alarms().filter { (it.channelId.takeIf { c -> c > 0L } ?: ChannelRules.DEFAULT_ID) == channelId }
    fun alarm(id: Long): AlarmItem? = store.loadAll().firstOrNull { it.id == id }

    private fun schedule(a: AlarmItem): Boolean {
        if (!a.enabled || isOff()) return false
        val due = if (a.snoozeUntil > 0) a.snoozeUntil else a.nextFireAt
        if (due <= 0) return false
        return ops.schedule(due, a.id)
    }

    private fun save(list: List<AlarmItem>) = store.saveAll(list)

    fun state(now: Long = clock()): AlarmStateView {
        val z = zone()
        val all = alarmsForChannel()
        return AlarmStateView(
            isOff(), AlarmRules.uiList(all, now, z), z.id, now, ops.canExact(), true,
            AlarmRules.EXACT_BLOCKED_LINE, all.filter { it.ringingAt > 0 }
        )
    }

    fun create(spec: AlarmSpec, now: Long = clock()): AlarmResult {
        if (isOff()) return AlarmResult(false, error = AlarmRules.ABL_REFUSAL)
        val z = zone()
        val list = store.loadAll()
        val id = (list.maxOfOrNull { it.id } ?: 0L) + 1L
        val type = if (spec.type in listOf("alarm", "reminder", "timer")) spec.type else "alarm"
        val kind = if (spec.kind in listOf("once", "daily", "weekdays", "weekly")) spec.kind else "once"
        val label = AlarmRules.clean(spec.label).ifEmpty { if (type == "alarm") "wake up" else if (type == "timer") "timer" else "reminder" }
        if (label.length > 200) return AlarmResult(false, error = "Keep the label short (200 letters or less).")
        var fireAt = spec.fireAt
        var next = spec.nextFireAt
        if (kind == "once") {
            if (fireAt <= 0L) return AlarmResult(false, error = "Say when the alarm should ring.")
            if (fireAt <= now - 500L) return AlarmResult(false, error = "That time has already passed. Pick a time in the future.")
            next = fireAt
        } else {
            fireAt = 0L
            next = AlarmRules.nextFire(AlarmItem(kind = kind, hour = spec.hour, minute = spec.minute, dayOfWeek = spec.dayOfWeek), now, z)
        }
        var a = AlarmItem(id, type, label, kind, spec.hour, spec.minute, spec.dayOfWeek, fireAt, next, spec.whenText, spec.durationMinutes, spec.durationSeconds, true, now, 0, 0, 0, spec.botId, spec.botName.ifBlank { "Rook" }, AlarmRules.clean(spec.wakePrompt), channelId = spec.channelId.takeIf { it > 0L } ?: activeChannelId)
        val exact = schedule(a)
        if (!exact) a = a.copy(exactBlocked = true)
        save(list + a)
        val msg = AlarmRules.confirmLine(a) + if (!exact) " " + AlarmRules.EXACT_BLOCKED_LINE else ""
        return AlarmResult(true, a, msg, exactBlocked = !exact)
    }

    fun handleChat(text: String, now: Long = clock(), bots: List<AlarmBot> = emptyList()): AlarmResult? {
        val z = zone()
        val pending = pendingAsk
        if (pending != null) {
            val ans = AlarmRules.resolvePending(pending, text, now, z)
            if (ans != null) {
                pendingAsk = null
                return create(ans.spec, now).let { if (it.ok) it.copy(message = it.message) else it }
            }
            pendingAsk = null
        }
        val parsed = AlarmRules.parseChat(text, now, z, bots) ?: return null
        return when (parsed) {
            is AlarmChatParse.Ask -> { pendingAsk = parsed.pending; AlarmResult(true, null, parsed.question) }
            is AlarmChatParse.Error -> AlarmResult(false, null, "", parsed.message)
            is AlarmChatParse.Create -> {
                if (isOff()) AlarmResult(false, error = AlarmRules.ABL_REFUSAL)
                else create(parsed.spec, now).let { if (it.ok) it.copy(message = it.message) else it }
            }
        }
    }

    fun toggle(id: Long, enabled: Boolean, now: Long = clock()): AlarmResult {
        if (isOff()) return AlarmResult(false, error = AlarmRules.ABL_OFF)
        val list = store.loadAll().toMutableList()
        val i = list.indexOfFirst { it.id == id }
        if (i < 0) return AlarmResult(false, error = "That alarm no longer exists.")
        val a = list[i]
        if ((a.channelId.takeIf { c -> c > 0L } ?: ChannelRules.DEFAULT_ID) != activeChannelId) return AlarmResult(false, error = "That alarm is in another channel.")
        if (!enabled) {
            ops.cancel(id)
            list[i] = a.copy(enabled = false, snoozeUntil = 0, ringingAt = 0)
            save(list)
            return AlarmResult(true, list[i], "alarm off.")
        }
        val z = zone()
        if (a.kind == "once") {
            val at = if (a.fireAt > 0) a.fireAt else if (a.snoozeUntil > 0) a.snoozeUntil else a.nextFireAt
            if (at <= now) return AlarmResult(false, error = "that one-time alarm's time has passed. Set a new one.")
            val next = a.copy(enabled = true, fireAt = at, nextFireAt = at, snoozeUntil = 0, ringingAt = 0)
            val exact = schedule(next)
            list[i] = next.copy(exactBlocked = !exact)
            save(list)
            return AlarmResult(true, list[i], "alarm on." + if (!exact) " " + AlarmRules.EXACT_BLOCKED_LINE else "", exactBlocked = !exact)
        }
        val next = a.copy(enabled = true, snoozeUntil = 0, ringingAt = 0, nextFireAt = AlarmRules.nextFire(a, now, z))
        val exact = schedule(next)
        list[i] = next.copy(exactBlocked = !exact)
        save(list)
        return AlarmResult(true, list[i], "alarm on." + if (!exact) " " + AlarmRules.EXACT_BLOCKED_LINE else "", exactBlocked = !exact)
    }

    fun remove(id: Long): AlarmResult {
        if (isOff()) return AlarmResult(false, error = AlarmRules.ABL_OFF)
        val list = store.loadAll()
        val found = list.firstOrNull { it.id == id } ?: return AlarmResult(false, error = "That alarm no longer exists.")
        if ((found.channelId.takeIf { c -> c > 0L } ?: ChannelRules.DEFAULT_ID) != activeChannelId) return AlarmResult(false, error = "That alarm is in another channel.")
        ops.cancel(id)
        save(list.filter { it.id != id })
        return AlarmResult(true, message = "alarm deleted.")
    }

    fun ring(id: Long, now: Long = clock(), catchUp: Boolean = false, dueAtOverride: Long = 0): AlarmRingEvent? {
        if (isOff()) return null
        val list = store.loadAll().toMutableList()
        val i = list.indexOfFirst { it.id == id }
        if (i < 0) return null
        val a = list[i]
        if (!a.enabled) return null
        val z = zone()
        val effective = if (a.snoozeUntil > 0) a.snoozeUntil else a.nextFireAt
        val dueAt = if (dueAtOverride > 0) dueAtOverride else effective
        if (!catchUp && effective > now + 1500L) { schedule(a); return null }
        val wasSnooze = a.snoozeUntil > 0 && dueAt == a.snoozeUntil
        var b = a.copy(lastRangAt = now, ringingAt = now, snoozeUntil = 0, exactBlocked = false)
        if (a.kind == "once") b = b.copy(enabled = false, nextFireAt = 0)
        else if (!wasSnooze) b = b.copy(nextFireAt = AlarmRules.nextFire(a, now, z))
        if (a.wakePrompt.isNotBlank()) b = b.copy(lastWakeAt = now, lastWakeResult = "", lastWakeError = "")
        list[i] = b
        save(list)
        if (b.enabled) schedule(b)
        return AlarmRingEvent(b, dueAt, if (catchUp) AlarmRules.dueLine(dueAt, z) else "", catchUp, if (a.wakePrompt.isNotBlank()) "running" else "", "")
    }

    fun snooze(id: Long, minutes: Int = 5, now: Long = clock()): AlarmResult {
        if (isOff()) return AlarmResult(false, error = AlarmRules.ABL_OFF)
        val list = store.loadAll().toMutableList()
        val i = list.indexOfFirst { it.id == id }
        if (i < 0) return AlarmResult(false, error = "That alarm no longer exists.")
        val mins = if (minutes in listOf(5, 10)) minutes else 5
        val at = now + mins * 60_000L
        val a = list[i]
        var b = a.copy(enabled = true, snoozeUntil = at, ringingAt = 0)
        if (a.kind == "once") b = b.copy(nextFireAt = at)
        val exact = schedule(b)
        list[i] = b.copy(exactBlocked = !exact)
        save(list)
        return AlarmResult(true, list[i], "snoozed for $mins minutes.", exactBlocked = !exact)
    }

    fun dismiss(id: Long, now: Long = clock()): AlarmResult {
        if (isOff()) return AlarmResult(false, error = AlarmRules.ABL_OFF)
        val list = store.loadAll().toMutableList()
        val i = list.indexOfFirst { it.id == id }
        if (i < 0) return AlarmResult(false, error = "That alarm no longer exists.")
        ops.cancel(id)
        val a = list[i]
        var b = a.copy(ringingAt = 0, snoozeUntil = 0)
        if (a.kind == "once") b = b.copy(enabled = false, nextFireAt = 0)
        else if (b.nextFireAt <= now) b = b.copy(nextFireAt = AlarmRules.nextFire(a, now, zone()))
        if (b.enabled) schedule(b)
        list[i] = b
        save(list)
        return AlarmResult(true, b, "dismissed.")
    }

    fun completeWake(id: Long, ok: Boolean, text: String): AlarmResult {
        val list = store.loadAll().toMutableList()
        val i = list.indexOfFirst { it.id == id }
        if (i < 0) return AlarmResult(false, error = "That alarm no longer exists.")
        val cleaned = AlarmRules.clean(text).ifEmpty { if (ok) "the bot finished." else "the bot could not finish." }
        val line = if (ok) cleaned else "i could not finish that wake-up: $cleaned"
        val a = list[i]
        list[i] = a.copy(lastWakeResult = if (ok) cleaned else "", lastWakeError = if (ok) "" else line)
        save(list)
        return AlarmResult(true, list[i], line)
    }

    fun onTimeZoneChanged(now: Long = clock()): Int {
        if (isOff()) return 0
        val z = zone()
        val list = store.loadAll().toMutableList()
        var changed = 0
        for (i in list.indices) {
            val a = list[i]
            if (!a.enabled || a.kind == "once") continue
            val next = AlarmRules.nextFire(a, now, z)
            val b = a.copy(nextFireAt = next)
            val exact = schedule(b)
            list[i] = b.copy(exactBlocked = !exact)
            changed++
        }
        if (changed > 0) save(list)
        return changed
    }

    data class RearmPlan(val due: List<AlarmItem>, val scheduled: List<AlarmItem>)

    /** Re-arms saved alarms. An alarm whose time passed while the phone was off comes back as due. */
    fun rearm(now: Long = clock()): RearmPlan {
        if (isOff()) return RearmPlan(emptyList(), emptyList())
        val z = zone()
        val list = store.loadAll().toMutableList()
        val due = ArrayList<AlarmItem>()
        val scheduled = ArrayList<AlarmItem>()
        for (i in list.indices) {
            val a = list[i]
            if (!a.enabled) continue
            val wasDue = if (a.snoozeUntil > 0) a.snoozeUntil else a.nextFireAt
            var b = a
            if (a.kind != "once") b = b.copy(nextFireAt = AlarmRules.nextFire(a, now - 1, z))
            if (wasDue > 0 && wasDue <= now) {
                val dueAlarm = b.copy(nextFireAt = wasDue, snoozeUntil = 0, fireAt = if (b.kind == "once") wasDue else b.fireAt)
                due.add(dueAlarm)
                list[i] = dueAlarm
            } else {
                val exact = schedule(b)
                list[i] = b.copy(exactBlocked = !exact)
                scheduled.add(list[i])
            }
        }
        if (due.isNotEmpty() || scheduled.isNotEmpty()) save(list)
        return RearmPlan(due, scheduled)
    }
}

/** Android side helpers: SharedPreferences, AlarmManager, notification and the wake run. */
object AlarmBridge {
    const val TAG = "RookAlarms"
    const val ACTION_RING = "com.corbin.pocketagent.ALARM_RING"
    const val ACTION_SYSTEM = "com.corbin.pocketagent.ALARM_SYSTEM"

    fun engine(context: Context): AlarmEngine {
        val app = context.applicationContext
        return AlarmEngine(PrefsAlarmStore(app), AlarmSystemOps(app), abliterated = { ModePrefs.isAbliterated(app) })
    }

    fun bots(context: Context): List<AlarmBot> {
        return try {
            MemoryDb(context).bots().filter { !it.archived }.map { AlarmBot(it.id, it.name) }
        } catch (e: Exception) { listOf(AlarmBot(1, "Rook")) }
    }

    fun canNotify(context: Context): Boolean = Notifier.canNotify(context)

    fun state(context: Context): AlarmStateView {
        val st = engine(context).state()
        return st.copy(canNotify = canNotify(context))
    }

    fun postRing(context: Context, event: AlarmRingEvent) {
        val app = context.applicationContext
        AlarmNotifier.postAlarm(app, event.alarm, event.dueLine, event.alarm.ringingAt)
        if (event.alarm.wakePrompt.isNotBlank() && !ModePrefs.isAbliterated(app)) {
            try {
                val db = MemoryDb(app)
                val runId = db.addRun(event.alarm.botId, event.alarm.botName, event.alarm.wakePrompt, "alarm:${event.alarm.id}", event.alarm.ringingAt)
                RunWorker.enqueue(app, runId)
                Log.i(TAG, "wake run enqueued alarm=${event.alarm.id} run=$runId")
            } catch (e: Exception) {
                Log.i(TAG, "wake run failed alarm=${event.alarm.id}: ${e.message}")
                engine(app).completeWake(event.alarm.id, false, "the run did not start.")
            }
        }
    }

    fun ringById(context: Context, id: Long, catchUp: Boolean = false, now: Long = System.currentTimeMillis()): Boolean {
        val eng = engine(context)
        val a = eng.alarm(id) ?: return false
        val dueAt = if (a.snoozeUntil > 0) a.snoozeUntil else a.nextFireAt
        if (!catchUp && dueAt > now + 1500L) return false
        val ev = eng.ring(id, now, catchUp, dueAt) ?: return false
        postRing(context, ev)
        return true
    }

    fun rearmAll(context: Context) {
        val app = context.applicationContext
        if (ModePrefs.isAbliterated(app)) return
        val eng = engine(app)
        val plan = eng.rearm()
        for (a in plan.scheduled) {
            Log.i(TAG, "rearmed alarm=${a.id} next=${AlarmRules.formatTime(a.nextFireAt)} exact=${!a.exactBlocked}")
        }
        for (a in plan.due) {
            try { ringById(app, a.id, catchUp = true) } catch (e: Exception) { Log.i(TAG, "catch-up failed alarm=${a.id}: ${e.message}") }
        }
    }

    fun onRunFinished(context: Context, source: String, ok: Boolean, result: String) {
        if (!source.startsWith("alarm:")) return
        val id = source.removePrefix("alarm:").toLongOrNull() ?: return
        try { engine(context).completeWake(id, ok, result) } catch (e: Exception) { Log.i(TAG, "wake complete failed: ${e.message}") }
    }
}

class AlarmRingReceiver : BroadcastReceiver() {
    companion object { const val ACTION_RING = AlarmBridge.ACTION_RING }

    override fun onReceive(context: Context, intent: Intent) {
        JobApp.context = context.applicationContext
        val id = intent.getLongExtra("alarm_id", -1L)
        if (id <= 0L) return
        try {
            val ok = AlarmBridge.ringById(context, id, catchUp = false)
            Log.i(AlarmBridge.TAG, "receiver fired alarm=$id ring=$ok")
        } catch (e: Exception) {
            Log.i(AlarmBridge.TAG, "receiver failed alarm=$id: ${e.message}")
        }
    }
}

/** Re-arms alarms after boot, app update, clock change and time zone change. */
class AlarmSystemReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        JobApp.context = context.applicationContext
        val action = intent.action ?: return
        Log.i(AlarmBridge.TAG, "system event $action")
        val pending = goAsync()
        Thread {
            try {
                val app = context.applicationContext
                when (action) {
                    Intent.ACTION_TIMEZONE_CHANGED, Intent.ACTION_TIME_CHANGED -> {
                        val n = AlarmBridge.engine(app).onTimeZoneChanged()
                        Log.i(AlarmBridge.TAG, "recomputed $n repeating alarms after $action")
                    }
                    else -> AlarmBridge.rearmAll(app)
                }
            } catch (e: Exception) {
                Log.i(AlarmBridge.TAG, "system receiver failed: ${e.message}")
            } finally { try { pending.finish() } catch (e: Exception) { } }
        }.start()
    }
}

/** Tool-facing scheduler. MainActivity sets these; tests pass a fake AlarmEngine through AlarmBridge.testEngine. */
object AlarmBridgeTools {
    @Volatile var engineOverride: AlarmEngine? = null
    @Volatile var notifyLine: () -> String = { "" }

    fun engine(context: Context): AlarmEngine = engineOverride ?: AlarmBridge.engine(context)

    suspend fun set(context: Context, whenText: String, what: String, type: String = "alarm", bot: String = ""): String {
        val eng = engine(context)
        val bots = AlarmBridge.bots(context)
        val w = whenText.trim()
        val whenPhrase = if (Regex("^(at|in|today|tomorrow|every|daily|weekdays)\\b", RegexOption.IGNORE_CASE).containsMatchIn(w)) w else "at $w"
        val phrase = when (type) {
            "reminder" -> if (w.startsWith("in ", true)) "$w remind me $what" else "remind me to $what $whenPhrase"
            "timer" -> "set a ${w.replace(Regex("^in\\s+", RegexOption.IGNORE_CASE), "")} timer" + if (what.isBlank()) "" else " for $what"
            else -> if (bot.isNotBlank() && !bot.equals("Rook", true) && !bot.equals("me", true)) "wake $bot $whenPhrase" + if (what.isBlank()) "" else " and $what" else "wake me $whenPhrase"
        }
        val res = eng.handleChat(phrase, bots = bots)
            ?: return "Error: could not read that alarm time. Try 7:00 am, 6:30 tomorrow or in 20 minutes."
        if (!res.ok && res.message.isBlank()) return "Error: ${res.error}"
        val extra = notifyLine()
        return res.message + if (extra.isNotBlank() && res.ok) " $extra" else ""
    }

    suspend fun list(context: Context): String {
        val eng = engine(context)
        if (eng.isOff()) return "Abliterated mode: alarms are off. Nothing is read or written."
        val st = eng.state()
        if (st.alarms.isEmpty()) return "No alarms saved."
        return st.alarms.joinToString("\n") { a ->
            val n = if (a.enabled) "next " + AlarmRules.formatDayTime(if (a.snoozeUntil > 0) a.snoozeUntil else a.nextFireAt, st.now) else "off"
            "#${a.id}: ${a.label} — ${AlarmRules.describe(a)} — $n"
        }
    }

    suspend fun cancel(context: Context, id: Long): String {
        val r = engine(context).remove(id)
        return if (r.ok) "alarm deleted." else "Error: ${r.error}"
    }
}

/** Android notification with full-screen intent for an alarm. */
object AlarmNotifier {
    const val CHANNEL_ALARMS = "rook_alarms"
    const val CHANNEL_ALARMS_NAME = "Rook alarms"

    fun notifyId(alarmId: Long): Int = (9700 + alarmId).toInt()

    fun postAlarm(context: Context, alarm: AlarmItem, dueLine: String = "", ringingAt: Long = System.currentTimeMillis()): Boolean {
        if (ModePrefs.isAbliterated(context)) return false
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return false
        if (Build.VERSION.SDK_INT >= 26) {
            val ch = NotificationChannel(CHANNEL_ALARMS, CHANNEL_ALARMS_NAME, NotificationManager.IMPORTANCE_HIGH)
            ch.description = "Alarms and timers from Rook ring on this channel"
            ch.lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
            try {
                val alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM) ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
                if (alarmUri != null) {
                    ch.setSound(alarmUri, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                }
            } catch (e: Exception) { }
            ch.enableVibration(true)
            ch.vibrationPattern = longArrayOf(0, 600, 500, 600, 500)
            manager.createNotificationChannel(ch)
        }
        val body = alarm.label.ifBlank { if (alarm.type == "timer") "Timer" else "Alarm" }.take(500)
        val sub = if (dueLine.isNotBlank()) dueLine else if (alarm.wakePrompt.isNotBlank()) "waking ${alarm.botName} and getting the answer ready" else if (alarm.type == "timer") "your timer is done" else "it is time"
        val full = Intent(context, AlarmRingActivity::class.java).apply {
            action = AlarmRingReceiver.ACTION_RING
            putExtra("alarm_id", alarm.id)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val fullPi = PendingIntent.getActivity(context, notifyId(alarm.id), full, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(context, CHANNEL_ALARMS)
            .setSmallIcon(R.drawable.ic_stat_fixer)
            .setContentTitle(if (alarm.type == "timer") "Timer" else if (alarm.type == "reminder") "Reminder" else "Alarm")
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(if (sub.isNotBlank()) "$body\n$sub" else body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setFullScreenIntent(fullPi, true)
            .setContentIntent(fullPi)
            .setAutoCancel(false)
            .setOngoing(true)
            .build()
        if (!Notifier.canNotify(context)) return false
        return try {
            manager.notify(notifyId(alarm.id), n)
            true
        } catch (e: SecurityException) { false } catch (e: Exception) { false }
    }

    fun cancel(context: Context, alarmId: Long) {
        try {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            manager?.cancel(notifyId(alarmId))
        } catch (e: Exception) { }
    }
}

/** Used by AlarmRingActivity to load saved settings or open the exact-alarm settings page. */
object AlarmSystemSettings {
    fun exactSettingsIntent(context: Context): Intent? {
        if (Build.VERSION.SDK_INT < 31) return null
        return try { Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, android.net.Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) } catch (e: Exception) { null }
    }
}
