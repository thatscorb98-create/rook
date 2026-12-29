package com.corbin.pocketagent

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit

/** A routine: a named background job with a clock or event trigger, run by one bot. */
data class Routine(
    val id: Long,
    val name: String,
    val what: String,
    val trigger: String, // MINUTES, HOURLY, DAILY, WEEKDAYS, GMAIL, WATCH
    val everyMinutes: Long = 0,
    val atHour: Int = 9,
    val atMinute: Int = 0,
    val botId: Long = 1,
    val enabled: Boolean = true,
    val filter: String = "",
    val watchUrl: String = "",
    val watchNeedle: String = "",
    val nextRunAt: Long = 0,
    val lastSnapshot: String = "",
    val lastTriggerAt: Long = 0,
    val createdAt: Long = 0
)

data class RoutineRun(
    val id: Long,
    val routineId: Long,
    val routineName: String,
    val botId: Long,
    val scheduledAt: Long,
    val ranAt: Long,
    val late: Boolean,
    val triggerNote: String,
    val result: String,
    val shown: Boolean
)

data class Suggestion(
    val id: Long,
    val text: String,
    val kind: String, // routine or followup
    val payload: String, // JSON prefill for the routine form
    val status: String, // pending, added, dismissed
    val createdAt: Long
)

/** Routine storage. MemoryDb implements it; tests use a fake. */
interface RoutineStore {
    fun routines(): List<Routine>
    fun routine(id: Long): Routine?
    fun addRoutine(r: Routine): Long
    fun updateRoutine(r: Routine)
    fun deleteRoutine(id: Long)
    fun setRoutineEnabled(id: Long, enabled: Boolean)
    fun updateRoutineNext(id: Long, nextRunAt: Long)
    fun setRoutineSnapshot(id: Long, snapshot: String)
    fun setRoutineTriggerAt(id: Long, at: Long)
    fun addRoutineRun(run: RoutineRun): Long
    fun routineRuns(limit: Int): List<RoutineRun>
    fun routineRunsFor(routineId: Long, limit: Int): List<RoutineRun>
    fun unshownRoutineRuns(): List<RoutineRun>
    fun markRoutineRunShown(id: Long)
    fun markRoutineRunsShownForBot(botId: Long)
    fun suggestions(): List<Suggestion>
    fun addSuggestion(s: Suggestion): Long
    fun setSuggestionStatus(id: Long, status: String)
    fun suggestionMadeSince(since: Long): Boolean
    fun recentUserTexts(botId: Long, limit: Int): List<String>
    fun openTasksForBot(botId: Long): List<TaskItem>
    fun recordFileOpen(name: String, at: Long)
    fun fileOpenCount(name: String, since: Long): Int
    fun botName(id: Long): String
    fun addBotMessage(botId: Long, role: String, content: String, at: Long)
    fun recentMessagesForBot(botId: Long, limit: Int): List<ChatMessage>
    fun isBotPaused(botId: Long): Boolean = false
}

/** Pure rules: intervals, next-run maths, limits and the trigger guard. */
object RoutineRules {
    const val MIN_MINUTES = 5L
    const val MIN_WATCH_MINUTES = 15L
    const val MAX_WATCH_ROUTINES = 5
    const val TRIGGER_GUARD_MS = 10 * 60 * 1000L
    const val ACTIVE_WARN = 10
    const val RUN_HISTORY = 20
    const val LATE_TOLERANCE_MS = 60_000L
    const val WAIT_ABLITERATED_MS = 15 * 60 * 1000L
    const val MAX_STEPS = 5
    const val TIME_CAP_MS = 90_000L

    val TRIGGERS = listOf("MINUTES", "HOURLY", "DAILY", "WEEKDAYS", "GMAIL", "WATCH")

    fun label(trigger: String): String = when (trigger) {
        "MINUTES" -> "Every N minutes"
        "HOURLY" -> "Hourly"
        "DAILY" -> "Daily at a time"
        "WEEKDAYS" -> "Weekdays at a time"
        "GMAIL" -> "New Gmail message"
        "WATCH" -> "Watch a web page"
        else -> trigger
    }

    /** Returns a plain error line, or null when the routine is valid. */
    fun validate(
        name: String, what: String, trigger: String, everyMinutes: Long, hour: Int, minute: Int,
        filter: String, watchUrl: String, existing: List<Routine> = emptyList(), editingId: Long = -1L
    ): String? {
        val n = name.trim()
        if (n.isEmpty()) return "A routine needs a name."
        if (n.length > 60) return "Keep the routine name to 60 letters or less."
        if (what.trim().isEmpty()) return "A routine needs something to do, in plain words."
        if (what.trim().length > 600) return "Keep the routine job short (600 letters or less)."
        if (existing.any { it.id != editingId && it.name.equals(n, ignoreCase = true) }) return "A routine named $n already exists."
        if (trigger !in TRIGGERS) return "Pick a trigger."
        if (trigger == "MINUTES" && everyMinutes < MIN_MINUTES) return "The shortest repeat is every $MIN_MINUTES minutes."
        if ((trigger == "MINUTES" || trigger == "WATCH") && everyMinutes > 7 * 24 * 60) return "Keep the repeat under 7 days."
        if (trigger == "DAILY" || trigger == "WEEKDAYS") {
            if (hour !in 0..23 || minute !in 0..59) return "That time is not valid. Use HH:MM like 08:30."
        }
        if (trigger == "GMAIL" && filter.trim().isEmpty()) return "Add a Gmail filter, like from:boss@example.com or subject:invoice."
        if (trigger == "WATCH") {
            val u = watchUrl.trim()
            if (!u.startsWith("http://") && !u.startsWith("https://")) return "A web page watch needs a full http or https link."
            if (everyMinutes < MIN_WATCH_MINUTES) return "A web page watch checks every $MIN_WATCH_MINUTES minutes or more."
            if (existing.count { it.id != editingId && it.trigger == "WATCH" } >= MAX_WATCH_ROUTINES) {
                return "You can watch at most $MAX_WATCH_ROUTINES web pages. Delete or pause one first."
            }
        }
        return null
    }

    fun triggerTimes(trigger: String, now: Long, zone: TimeZone = TimeZone.getDefault()): Pair<Int, Int> {
        val cal = Calendar.getInstance(zone, Locale.US)
        cal.timeInMillis = now
        return cal.get(Calendar.HOUR_OF_DAY) to cal.get(Calendar.MINUTE)
    }

    /** Next run time for a clock or watch routine. Gmail routines are checked every 15 minutes. */
    fun nextRun(trigger: String, now: Long, everyMinutes: Long, hour: Int, minute: Int, zone: TimeZone = TimeZone.getDefault()): Long =
        when (trigger) {
            "MINUTES" -> now + everyMinutes.coerceAtLeast(MIN_MINUTES) * 60_000L
            "HOURLY" -> {
                val cal = Calendar.getInstance(zone, Locale.US)
                cal.timeInMillis = now
                cal.set(Calendar.MINUTE, 0); cal.set(Calendar.SECOND, 0); cal.set(Calendar.MILLISECOND, 0)
                cal.add(Calendar.HOUR_OF_DAY, 1)
                cal.timeInMillis
            }
            "DAILY" -> nextClock(now, zone, hour, minute, weekdaysOnly = false)
            "WEEKDAYS" -> nextClock(now, zone, hour, minute, weekdaysOnly = true)
            "WATCH" -> now + everyMinutes.coerceAtLeast(MIN_WATCH_MINUTES) * 60_000L
            else -> now + 15 * 60_000L
        }

    private fun nextClock(now: Long, zone: TimeZone, hour: Int, minute: Int, weekdaysOnly: Boolean): Long {
        val cal = Calendar.getInstance(zone, Locale.US)
        cal.timeInMillis = now
        for (i in 0..8) {
            val c = Calendar.getInstance(zone, Locale.US)
            c.timeInMillis = now
            c.add(Calendar.DAY_OF_YEAR, i)
            c.set(Calendar.HOUR_OF_DAY, hour); c.set(Calendar.MINUTE, minute)
            c.set(Calendar.SECOND, 0); c.set(Calendar.MILLISECOND, 0)
            if (c.timeInMillis <= now) continue
            val dow = c.get(Calendar.DAY_OF_WEEK)
            if (weekdaysOnly && (dow == Calendar.SATURDAY || dow == Calendar.SUNDAY)) continue
            return c.timeInMillis
        }
        return now + 24 * 60 * 60_000L
    }

    /** Same trigger may not fire twice inside ten minutes. */
    fun allowTrigger(lastTriggerAt: Long, now: Long): Boolean = lastTriggerAt <= 0L || now - lastTriggerAt >= TRIGGER_GUARD_MS

    /** True when the system delayed the run by more than a minute. */
    fun isLate(scheduledAt: Long, ranAt: Long): Boolean = scheduledAt > 0L && ranAt - scheduledAt > LATE_TOLERANCE_MS

    fun whenText(r: Routine): String = when (r.trigger) {
        "MINUTES" -> "Every ${r.everyMinutes} minutes"
        "HOURLY" -> "Every hour"
        "DAILY" -> "Every day at %02d:%02d".format(Locale.US, r.atHour, r.atMinute)
        "WEEKDAYS" -> "Weekdays at %02d:%02d".format(Locale.US, r.atHour, r.atMinute)
        "GMAIL" -> "New Gmail: ${r.filter}"
        "WATCH" -> "Watch ${r.watchUrl} every ${r.everyMinutes} minutes" + (if (r.watchNeedle.isBlank()) "" else " for \"${r.watchNeedle}\"")
        else -> r.trigger
    }

    fun oneLine(text: String, max: Int = 120): String {
        val clean = text.replace(Regex("\\s+"), " ").trim()
        if (clean.isEmpty()) return "(no answer)"
        return if (clean.length <= max) clean else clean.take(max - 1).trimEnd() + "\u2026"
    }

    fun formatTime(at: Long): String = SimpleDateFormat("MMM d, HH:mm", Locale.US).format(Date(at))

    fun formatRunTime(at: Long): String = SimpleDateFormat("MMM d, HH:mm:ss", Locale.US).format(Date(at))

    fun lateWarning(active: Int): String =
        if (active > ACTIVE_WARN) "More than $ACTIVE_WARN routines are on ($active). Each run costs model calls." else ""
}

/** WorkManager and alarm operations behind an interface so scheduling can be tested. */
interface RoutineWorkOps {
    fun enqueueOnce(uniqueName: String, routineId: Long, delayMs: Long, force: Boolean = false)
    fun cancel(uniqueName: String)
    fun alarm(routineId: Long, at: Long) {}
}

object RoutineWorkManagerOps : RoutineWorkOps {
    override fun enqueueOnce(uniqueName: String, routineId: Long, delayMs: Long, force: Boolean) {
        val ctx = JobApp.context ?: return
        val req = OneTimeWorkRequestBuilder<RoutineWorker>()
            .setInitialDelay(delayMs.coerceAtLeast(0L), TimeUnit.MILLISECONDS)
            .setInputData(workDataOf("routine_id" to routineId, "force" to force))
            .build()
        WorkManager.getInstance(ctx).enqueueUniqueWork(uniqueName, ExistingWorkPolicy.REPLACE, req)
        try { ExactAlarm.set(ctx, routineId, System.currentTimeMillis() + delayMs.coerceAtLeast(0L)) } catch (e: Exception) { }
    }

    override fun cancel(uniqueName: String) {
        val ctx = JobApp.context ?: return
        WorkManager.getInstance(ctx).cancelUniqueWork(uniqueName)
        try {
            val id = uniqueName.removePrefix("routine_").toLongOrNull()
            if (id != null) ExactAlarm.cancel(ctx, id)
        } catch (e: Exception) { }
    }
}

/** Exact alarms only when Android allows them without a special permission; otherwise a plain inexact alarm. */
object ExactAlarm {
    fun set(context: Context, routineId: Long, at: Long) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val pi = pending(context, routineId)
        if (android.os.Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        } else {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        }
    }

    fun cancel(context: Context, routineId: Long) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        am.cancel(pending(context, routineId))
    }

    private fun pending(context: Context, routineId: Long): PendingIntent {
        val i = Intent(context, RoutineAlarmReceiver::class.java).putExtra("routine_id", routineId)
        return PendingIntent.getBroadcast(context, routineId.toInt(), i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
}

class RoutineAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        JobApp.context = context.applicationContext
        val id = intent.getLongExtra("routine_id", -1L)
        if (id <= 0) return
        val db = MemoryDb(context)
        val r = db.routine(id) ?: return
        if (!r.enabled) return
        if (db.isBotPaused(r.botId)) return
        val delay = (r.nextRunAt - System.currentTimeMillis()).coerceAtLeast(0L)
        try {
            val req = OneTimeWorkRequestBuilder<RoutineWorker>()
                .setInitialDelay(delay, TimeUnit.MILLISECONDS)
                .setInputData(workDataOf("routine_id" to id))
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork("routine_$id", ExistingWorkPolicy.REPLACE, req)
        } catch (e: Exception) { }
    }
}

/** Saved mode flag so a background worker knows Abliterated is on while the app is not open. */
object ModePrefs {
    private const val PREFS = "pocket_mode"
    private const val K_ABL = "abliterated"

    fun setAbliterated(context: Context, on: Boolean) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(K_ABL, on).apply()
    }

    fun isAbliterated(context: Context): Boolean =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(K_ABL, false)
}

/** Create, edit, pause, resume, run now and delete routines. */
class RoutineScheduler(
    private val store: RoutineStore,
    private val work: RoutineWorkOps = RoutineWorkManagerOps,
    private val clock: () -> Long = { System.currentTimeMillis() },
    private val zone: TimeZone = TimeZone.getDefault(),
    private val abliterated: () -> Boolean = { false },
    private val gmailReady: () -> Boolean = { true }
) {
    suspend fun save(input: Routine): String {
        if (abliterated()) return "Not saved: Abliterated mode never creates or changes a routine."
        val existing = store.routines()
        val err = RoutineRules.validate(input.name, input.what, input.trigger, input.everyMinutes, input.atHour, input.atMinute, input.filter, input.watchUrl, existing, input.id)
        if (err != null) return "Error: $err"
        if (input.trigger == "GMAIL" && !gmailReady()) {
            return "Gmail is not connected, so this routine stays off. Open Tools > Mail and tap Connect Google first."
        }
        val now = clock()
        val next = RoutineRules.nextRun(input.trigger, now, input.everyMinutes, input.atHour, input.atMinute, zone)
        val clean = input.copy(
            name = input.name.trim(), what = input.what.trim().replace(Regex("\\s+"), " "),
            filter = input.filter.trim(), watchUrl = input.watchUrl.trim(), watchNeedle = input.watchNeedle.trim(),
            nextRunAt = next, enabled = true
        )
        if (clean.id <= 0) {
            val id = store.addRoutine(clean)
            val saved = clean.copy(id = id)
            if (!store.isBotPaused(clean.botId)) work.enqueueOnce("routine_$id", id, next - now)
            val active = store.routines().count { it.enabled }
            val warn = RoutineRules.lateWarning(active)
            return "Saved routine \"${saved.name}\". Next run: ${RoutineRules.formatTime(next)}." + (if (warn.isBlank()) "" else " $warn")
        }
        val old = store.routine(clean.id) ?: return "Error: that routine no longer exists."
        store.updateRoutine(clean)
        work.cancel("routine_${clean.id}")
        if (!store.isBotPaused(clean.botId)) work.enqueueOnce("routine_${clean.id}", clean.id, next - now)
        val active = store.routines().count { it.enabled }
        val warn = RoutineRules.lateWarning(active)
        return "Updated routine \"${clean.name}\". Next run: ${RoutineRules.formatTime(next)}." + (if (warn.isBlank()) "" else " $warn")
    }

    fun pause(r: Routine): String {
        if (abliterated()) return "Abliterated mode: nothing changed."
        store.setRoutineEnabled(r.id, false)
        work.cancel("routine_${r.id}")
        return "Paused \"${r.name}\". It will not run until you resume it."
    }

    fun resume(r: Routine): String {
        if (abliterated()) return "Abliterated mode: nothing changed."
        val now = clock()
        val next = RoutineRules.nextRun(r.trigger, now, r.everyMinutes, r.atHour, r.atMinute, zone)
        store.setRoutineEnabled(r.id, true)
        store.updateRoutineNext(r.id, next)
        work.enqueueOnce("routine_${r.id}", r.id, next - now)
        val active = store.routines().count { it.enabled }
        val warn = RoutineRules.lateWarning(active)
        return "Resumed \"${r.name}\". Next run: ${RoutineRules.formatTime(next)}." + (if (warn.isBlank()) "" else " $warn")
    }

    fun delete(r: Routine): String {
        if (abliterated()) return "Abliterated mode: nothing changed."
        work.cancel("routine_${r.id}")
        store.deleteRoutine(r.id)
        return "Deleted \"${r.name}\"."
    }

    fun runNow(r: Routine): String {
        if (abliterated()) return "Abliterated mode: routines do not run."
        if (store.isBotPaused(r.botId)) return "This bot is paused. Resume it before running a routine."
        work.enqueueOnce("routine_now_${r.id}", r.id, 0L, force = true)
        return "Running \"${r.name}\" now. It will show in its chat and in the run history."
    }
}

/** Piece 48: stops or re-arms every automation owned by one bot without deleting anything. */
object BotAutomationOps {
    fun applyPause(context: Context, db: MemoryDb, botId: Long, paused: Boolean) {
        val now = System.currentTimeMillis()
        for (r in db.routines().filter { it.botId == botId && it.enabled }) {
            if (paused) {
                RoutineWorkManagerOps.cancel("routine_${r.id}")
            } else {
                val next = RoutineRules.nextRun(r.trigger, now, r.everyMinutes, r.atHour, r.atMinute)
                db.updateRoutineNext(r.id, next)
                RoutineWorkManagerOps.enqueueOnce("routine_${r.id}", r.id, (next - now).coerceAtLeast(0L))
            }
        }
        if (botId == BotRules.ROOK_ID) {
            for (job in db.activeJobs()) {
                if (paused) {
                    RoutineWorkManagerOps.cancel(job.uniqueName)
                } else {
                    try {
                        if (job.periodic) {
                            val req = androidx.work.PeriodicWorkRequestBuilder<JobWorker>(job.intervalMinutes, TimeUnit.MINUTES).build()
                            WorkManager.getInstance(context).enqueueUniquePeriodicWork(job.uniqueName, androidx.work.ExistingPeriodicWorkPolicy.REPLACE, req)
                        } else {
                            val req = OneTimeWorkRequestBuilder<JobWorker>().setInitialDelay((job.nextRunAt - now).coerceAtLeast(0L), TimeUnit.MILLISECONDS).build()
                            WorkManager.getInstance(context).enqueueUniqueWork(job.uniqueName, ExistingWorkPolicy.REPLACE, req)
                        }
                    } catch (e: Exception) { }
                }
            }
            if (paused) LrwAlarmScheduler.cancel(context) else LrwAlarmScheduler.schedule(context)
        }
        LeadCheckinScheduler.apply(context)
    }
}

/** One run of a routine. Kept separate from Android so tests can call it with fakes. */
class RoutineEngine(
    private val store: RoutineStore,
    private val work: RoutineWorkOps,
    private val clock: () -> Long = { System.currentTimeMillis() },
    private val zone: TimeZone = TimeZone.getDefault(),
    private val abliterated: () -> Boolean = { false },
    private val runModel: suspend (Routine) -> String = { "(no model)" },
    private val watchFetch: suspend (String) -> PageInfo = { url -> BackgroundWeb.fetchPage(url) },
    private val gmailIds: suspend (String) -> List<String>? = { emptyList() }
) {
    sealed class Outcome {
        data class Done(val ran: Boolean, val note: String) : Outcome()
        data object Waiting : Outcome()
    }

    suspend fun execute(routineId: Long, force: Boolean = false, now: Long = clock()): Outcome {
        val r = store.routine(routineId) ?: return Outcome.Done(false, "missing")
        if (!r.enabled && !force) return Outcome.Done(false, "off")
        // Piece 48: a paused bot does not start runs. Nothing is deleted; resume re-arms it.
        if (store.isBotPaused(r.botId)) return Outcome.Done(false, "paused")
        // Abliterated: nothing runs and nothing is saved. The routine waits and runs later in Normal.
        if (abliterated()) {
            work.enqueueOnce("routine_${r.id}", r.id, RoutineRules.WAIT_ABLITERATED_MS)
            return Outcome.Waiting
        }
        if (!force && now + 30_000L < r.nextRunAt) {
            work.enqueueOnce("routine_${r.id}", r.id, r.nextRunAt - now)
            return Outcome.Done(false, "not due")
        }
        var note = ""
        var fire = true
        when (r.trigger) {
            "WATCH" -> {
                val info = watchFetch(r.watchUrl)
                if (info.error != null) {
                    note = ""; fire = false
                } else {
                    val seen = snapshotOf(info, r.watchNeedle)
                    val old = r.lastSnapshot
                    store.setRoutineSnapshot(r.id, seen)
                    if (old.isEmpty()) { fire = false; note = "first look saved" }
                    else if (old == seen) { fire = false } else note = "page changed"
                }
            }
            "GMAIL" -> {
                val ids = gmailIds(r.filter)
                if (ids == null) {
                    // Not connected: say so in one plain line, stay off, save nothing else.
                    store.addBotMessage(r.botId, "assistant", "Routine \"${r.name}\" did not run: Gmail is not connected. The routine stays off.", now)
                    store.setRoutineEnabled(r.id, false)
                    work.cancel("routine_${r.id}")
                    return Outcome.Done(false, "gmail not connected")
                }
                val top = ids.firstOrNull().orEmpty()
                val old = r.lastSnapshot
                if (top.isNotEmpty()) store.setRoutineSnapshot(r.id, top)
                if (old.isEmpty() || top.isEmpty() || old == top) { fire = false } else note = "new Gmail message"
            }
        }
        val event = r.trigger == "WATCH" || r.trigger == "GMAIL"
        if (!fire) {
            val next = RoutineRules.nextRun(r.trigger, now, r.everyMinutes, r.atHour, r.atMinute, zone)
            store.updateRoutineNext(r.id, next)
            work.enqueueOnce("routine_${r.id}", r.id, (next - now).coerceAtLeast(0L))
            return Outcome.Done(false, "no trigger")
        }
        if (event) {
            if (!RoutineRules.allowTrigger(r.lastTriggerAt, now)) {
                val next = RoutineRules.nextRun(r.trigger, now, r.everyMinutes, r.atHour, r.atMinute, zone)
                store.updateRoutineNext(r.id, next)
                work.enqueueOnce("routine_${r.id}", r.id, (next - now).coerceAtLeast(0L))
                return Outcome.Done(false, "trigger guard")
            }
            store.setRoutineTriggerAt(r.id, now)
        }
        val late = !event && !force && RoutineRules.isLate(r.nextRunAt, now)
        val triggerNote = if (note.isNotBlank() && event) "Trigger: \"${r.name}\" fired ($note)." else ""
        if (triggerNote.isNotBlank()) {
            store.addBotMessage(r.botId, "assistant", triggerNote, now)
        }
        val result = try {
            runModel(r).trim().ifBlank { "The routine finished but gave no answer." }
        } catch (e: Exception) {
            "Error: ${e.message ?: "the routine failed"}"
        }
        // Writes into the bot's own chat as a normal turn.
        store.addBotMessage(r.botId, "user", "Routine: ${r.name} \u2014 ${r.what}", now)
        store.addBotMessage(r.botId, "assistant", "Routine \"${r.name}\"\n\n$result", now)
        store.addRoutineRun(
            RoutineRun(
                id = 0, routineId = r.id, routineName = r.name, botId = r.botId,
                scheduledAt = if (event) now else r.nextRunAt, ranAt = now, late = late,
                triggerNote = triggerNote, result = RoutineRules.oneLine(result, 200), shown = false
            )
        )
        val next = RoutineRules.nextRun(r.trigger, now, r.everyMinutes, r.atHour, r.atMinute, zone)
        store.updateRoutineNext(r.id, next)
        if (!r.enabled) work.cancel("routine_${r.id}") else work.enqueueOnce("routine_${r.id}", r.id, (next - now).coerceAtLeast(0L))
        return Outcome.Done(true, if (late) "late" else "ran")
    }

    fun snapshotOf(info: PageInfo, needle: String): String {
        val text = info.text
        if (needle.isBlank()) return text.take(4000)
        val lines = text.lines().filter { it.contains(needle, ignoreCase = true) }
        return lines.joinToString("\n").take(4000)
    }
}

/** WorkManager worker for one routine. */
class RoutineWorker(appContext: Context, params: WorkerParameters) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result {
        JobApp.context = applicationContext
        val id = inputData.getLong("routine_id", -1L)
        val force = inputData.getBoolean("force", false)
        val db = MemoryDb(applicationContext)
        val routine = db.routine(id) ?: return Result.success()
        Log.i(TAG, "ROUTINE START id=$id name=${routine.name.take(60)} trigger=${routine.trigger}")
        val engine = RoutineEngine(
            store = db,
            work = RoutineWorkManagerOps,
            abliterated = { ModePrefs.isAbliterated(applicationContext) },
            runModel = { r -> runRoutineModel(applicationContext, db, r) },
            watchFetch = { url -> BackgroundWeb.fetchPage(url) },
            gmailIds = { filter ->
                val st = GoogleAuth.status(applicationContext)
                if (!st.connected || !st.hasGmail) null
                else try {
                    GmailClient.forContext(applicationContext).search(filter, 3).map { it.id }
                } catch (e: Exception) {
                    null
                }
            }
        )
        try {
            val outcome = engine.execute(id, force = force)
            Log.i(TAG, "ROUTINE DONE id=$id outcome=$outcome")
        } catch (e: Exception) {
            Log.i(TAG, "ROUTINE FAILED id=$id ${e.message}")
        }
        return Result.success()
    }

    private suspend fun runRoutineModel(context: Context, db: MemoryDb, r: Routine): String {
        val bot = db.bot(r.botId) ?: Bot(BotRules.ROOK_ID, "Rook", "", "blue")
        val policy = BotModelAllowlist.resolve(BuiltInKeys.normalEndpoints(), bot, false)
        if (policy.stopped.isNotBlank()) return policy.stopped
        val endpoints = policy.endpoints
        if (endpoints.isEmpty()) return "This build has no built-in model key, so the routine could not run."
        val overrideOn = endpoints.firstOrNull()?.botOverride == true
        val docsDir = context.getExternalFilesDir(android.os.Environment.DIRECTORY_DOCUMENTS) ?: File(context.filesDir, "documents")
        val files = FileStore(docsDir, File(context.cacheDir, "incognito_files"))
        val memory = MemoryService(db, incognito = { false }, botId = r.botId)
        val tools = ToolRunner(
            memory = memory,
            files = files,
            web = BackgroundWeb(),
            chatLabel = "Routine",
            jobs = object : JobOps {
                override suspend fun schedule(whenText: String, what: String): String = "Error: a routine cannot create another routine."
            },
            background = true
        )
        val base = if (bot.id == BotRules.ROOK_ID) AgentPrompt.jobPrompt(r.what, memory.promptBlock(r.what))
            else BotPrompt.single(bot, memory.promptBlock(r.what), db.skills(r.botId))
        val system = base + "\n\nYou are running routine \"${r.name}\" in the background. The app may be closed. Do this now:\n${r.what}\n\n" +
            "Rules for routines: web reading, memory and readable file tools only. No screen control, microphone, chat ask cards or helper agents. make_file is not allowed. At most 5 tool steps and 90 seconds. Your final plain-text answer is saved in ${bot.name}'s chat and its first line is the run history row. Never invent a result."
        val agent = Agent(ModelClient())
        val raw = agent.run(
            endpoints = endpoints,
            maxSteps = RoutineRules.MAX_STEPS,
            history = listOf(ChatMessage("user", r.what)),
            tools = tools,
            system = system,
            purpose = if (overrideOn) BotModelRules.purpose("Routine", bot.name, bot.model) else "Routine",
            onModelSwitch = { line -> Log.i(TAG, "ROUTINE SWITCH: ${line.take(160)}") },
            onStepStart = { label -> Log.i(TAG, "ROUTINE STEP: ${label.take(140)}") },
            onStepEnd = { label, ok, snippet ->
                Log.i(TAG, "ROUTINE STEP END ok=$ok: ${label.take(140)}")
                if (snippet.isNotBlank()) Log.i(TAG, "ROUTINE RESULT: ${snippet.take(220).replace("\n", " | ")}")
            }
        )
        LastModelUsed.set(context, bot.id, agent.lastUsed)
        return BotModelAllowlist.unattendedResult(policy, raw)
    }

    companion object { const val TAG = "FixerRoutine" }
}

/** Pure suggestion rules: at most one a day, never an action. */
object SuggestionRules {
    const val KIND_ROUTINE = "routine"
    const val KIND_FOLLOWUP = "followup"

    data class Draft(val text: String, val kind: String, val payload: String)

    /** Picks at most one suggestion for this bot. Returns null when one was already made today. */
    fun pick(store: RoutineStore, botId: Long, now: Long, abliterated: Boolean = false): Draft? {
        if (abliterated) return null
        if (store.suggestionMadeSince(startOfDay(now))) return null
        // A routine that failed twice in a row.
        store.routines().firstOrNull { r ->
            val runs = store.routineRunsFor(r.id, 2)
            runs.size >= 2 && runs.take(2).all { it.result.startsWith("Error") || it.result.startsWith("Could not") }
        }?.let { r ->
            return Draft(
                "Routine \"${r.name}\" failed twice. Want to change it?",
                KIND_ROUTINE,
                prefill(r.name, r.what, r.trigger, r.everyMinutes, r.atHour, r.atMinute, r.filter, r.watchUrl, r.watchNeedle)
            )
        }
        // The same request repeated three times.
        val repeated = store.recentUserTexts(botId, 60)
            .map { it.replace(Regex("\\s+"), " ").trim().lowercase(Locale.US) }
            .filter { it.length >= 8 && !it.startsWith("routine:") }
            .groupingBy { it }.eachCount()
            .entries.sortedByDescending { it.value }.firstOrNull { it.value >= 3 }
        if (repeated != null) {
            val original = store.recentUserTexts(botId, 60).firstOrNull { it.replace(Regex("\\s+"), " ").trim().equals(repeated.key, ignoreCase = true) } ?: repeated.key
            return Draft(
                "You asked \"${RoutineRules.oneLine(original, 48)}\" ${repeated.value} times. Want a daily routine for it?",
                KIND_ROUTINE,
                prefill("Daily: ${RoutineRules.oneLine(original, 36)}", original, "DAILY", 0, 9, 0, "", "", "")
            )
        }
        // An unfinished task left open.
        store.openTasksForBot(botId).firstOrNull { now - it.updatedAt > 24 * 60 * 60_000L }?.let { t ->
            return Draft(
                "Task \"${RoutineRules.oneLine(t.text, 48)}\" is still open. Want a routine to follow it up?",
                KIND_FOLLOWUP,
                prefill("Follow up: ${RoutineRules.oneLine(t.text, 32)}", "Check on this task and tell me what is left: ${t.text}", "DAILY", 0, 9, 0, "", "", "")
            )
        }
        // A file opened over and over.
        val week = now - 7 * 24 * 60 * 60_000L
        store.recentUserTexts(botId, 60) // touch store so fake stores work the same
        store.fileNamesKnown(week).firstOrNull { store.fileOpenCount(it, week) >= 3 }?.let { n ->
            return Draft(
                "You opened $n ${store.fileOpenCount(n, week)} times this week. Want a routine about it?",
                KIND_FOLLOWUP,
                prefill("Check $n", "Open $n, read it and tell me what changed.", "DAILY", 0, 9, 0, "", "", "")
            )
        }
        return null
    }

    fun startOfDay(now: Long): Long {
        val cal = Calendar.getInstance(Locale.US)
        cal.timeInMillis = now
        cal.set(Calendar.HOUR_OF_DAY, 0); cal.set(Calendar.MINUTE, 0); cal.set(Calendar.SECOND, 0); cal.set(Calendar.MILLISECOND, 0)
        return cal.timeInMillis
    }

    fun prefill(name: String, what: String, trigger: String, everyMinutes: Long, hour: Int, minute: Int, filter: String, url: String, needle: String): String {
        val o = JSONObject()
        o.put("name", name); o.put("what", what); o.put("trigger", trigger)
        o.put("every", everyMinutes); o.put("hour", hour); o.put("minute", minute)
        o.put("filter", filter); o.put("url", url); o.put("needle", needle)
        return o.toString()
    }
}

private fun RoutineStore.fileNamesKnown(since: Long): List<String> = if (this is MemoryDb) fileNamesOpenedSince(since) else emptyList()

// =====================================================================================
// Piece 87: teach by recording. A taught routine is a fixed ordered list of tool steps,
// saved in its bot and channel. It does not understand the job; replay follows the list.
// =====================================================================================

data class RoutineStep(
    val id: String,
    val tool: String,
    val args: JSONObject = JSONObject(),
    val result: String = "",
    val line: String = "",
    val ask: JSONObject = JSONObject()
) {
    fun copyDeep(): RoutineStep = RoutineStep(
        id = id, tool = tool,
        args = JSONObject(args.toString()),
        result = result, line = line,
        ask = JSONObject(ask.toString())
    )

    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id); put("tool", tool); put("args", JSONObject(args.toString()))
        put("result", result); put("line", line); put("ask", JSONObject(ask.toString()))
    }

    companion object {
        fun fromJson(o: JSONObject?): RoutineStep? {
            if (o == null) return null
            val tool = o.optString("tool", "").trim()
            if (tool.isBlank()) return null
            val args = o.optJSONObject("args") ?: JSONObject()
            val ask = o.optJSONObject("ask") ?: JSONObject()
            return RoutineStep(
                id = o.optString("id", "").trim(), tool = tool,
                args = JSONObject(args.toString()), result = o.optString("result", ""),
                line = o.optString("line", ""), ask = JSONObject(ask.toString())
            )
        }
    }
}

data class TaughtRoutine(
    val id: Long,
    val name: String,
    val description: String = "",
    val botId: Long = BotRules.ROOK_ID,
    val channelId: Long = ChannelRules.DEFAULT_ID,
    val steps: List<RoutineStep> = emptyList(),
    val createdAt: Long = 0L,
    val updatedAt: Long = 0L
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id); put("name", name); put("description", description)
        put("botId", botId); put("channelId", channelId)
        put("steps", org.json.JSONArray().apply { for (s in steps) put(s.toJson()) })
        put("createdAt", createdAt); put("updatedAt", updatedAt)
    }

    companion object {
        fun fromJson(o: JSONObject): TaughtRoutine? {
            val name = o.optString("name", "").trim()
            if (name.isBlank()) return null
            val arr = o.optJSONArray("steps") ?: org.json.JSONArray()
            val steps = mutableListOf<RoutineStep>()
            for (i in 0 until arr.length()) RoutineStep.fromJson(arr.optJSONObject(i))?.let { steps.add(it) }
            return TaughtRoutine(
                id = o.optLong("id", 0L), name = name, description = o.optString("description", "").trim(),
                botId = o.optLong("botId", BotRules.ROOK_ID).takeIf { it > 0L } ?: BotRules.ROOK_ID,
                channelId = o.optLong("channelId", ChannelRules.DEFAULT_ID).takeIf { it > 0L } ?: ChannelRules.DEFAULT_ID,
                steps = steps, createdAt = o.optLong("createdAt", 0L), updatedAt = o.optLong("updatedAt", 0L)
            )
        }
    }
}

object TaughtRoutineRules {
    const val LIMIT_LINE = "A recorded routine is a fixed list of steps with fixed inputs. It does not understand the job. Change a value here before a run, or mark an input as asked-for at run time."
    const val APPROVAL_LINE = "Payments, sends, deletes, posts, uploads, writes, commands and any action that changes something always need a fresh approval on replay."
    const val ABL_OFF = "Routines are off in Abliterated mode. Nothing is read or written."
    const val MAX_STEPS = 40
    const val MAX_RESULT = 600

    fun cleanLine(raw: String): String {
        var s = raw.replace(Regex("\\s+"), " ").trim()
        if (s.isEmpty()) return "running the step"
        if (s.length > 90) s = s.take(89).trimEnd() + "…"
        return s.replaceFirstChar { it.lowercase(Locale.US) }
    }

    fun stepLine(index: Int, total: Int, step: RoutineStep): String =
        "step $index of $total: ${cleanLine(step.line)}"

    fun approvalMessage(index: Int, total: Int, step: RoutineStep): String =
        "Replay stopped at step $index of $total: ${cleanLine(step.line)} always needs a fresh approval. Nothing was done."

    fun failureMessage(index: Int, total: Int, step: RoutineStep, result: String): String {
        val why = StepRules.resultLine(step.tool, false, "Error: " + result.lineSequence().firstOrNull().orEmpty().removePrefix("Error:").trim())
            .ifBlank { "That step failed." }
        return "Replay stopped at step $index of $total: ${cleanLine(step.line)} failed. $why"
    }

    fun missingInputMessage(index: Int, total: Int, step: RoutineStep, key: String): String {
        val prompt = step.ask.optString(key, "").trim().ifBlank { key }
        return "Replay stopped at step $index of $total: ${cleanLine(step.line)} needs a value for $prompt. Open Routines and enter it, then run the routine again."
    }

    /** Only clearly read-only tools may run on replay. Everything else needs a fresh approval. */
    fun isReadOnlyTool(tool: String): Boolean {
        val t = tool.trim().lowercase(Locale.US)
        if (t in setOf("web_search", "recall", "open_url", "open_file", "describe_screen", "which_machine", "peer_bot", "read_inbox", "plan_run", "use_skill")) return true
        return t.startsWith("list_") || t.startsWith("read_") || t.startsWith("get_") || t.startsWith("search") ||
            t.startsWith("check_") || t.startsWith("find_") || t.startsWith("lookup_")
    }

    fun needsFreshApproval(tool: String): Boolean = !isReadOnlyTool(tool)

    fun newStep(call: ToolCall, result: String, index: Int): RoutineStep = RoutineStep(
        id = "s$index", tool = call.name, args = JSONObject(call.args.toString()),
        result = result.replace(Regex("\\s+"), " ").trim().take(MAX_RESULT),
        line = cleanLine(StepRules.label(call)), ask = JSONObject()
    )

    fun validate(name: String, description: String, steps: List<RoutineStep>): String? {
        if (name.trim().isEmpty()) return "A routine needs a name."
        if (name.trim().length > 60) return "Keep the routine name to 60 letters or less."
        if (description.trim().isEmpty()) return "Add one short line that says what this routine does."
        if (description.trim().length > 140) return "Keep the description to 140 letters or less."
        if (steps.isEmpty()) return "Record at least one step first."
        if (steps.size > MAX_STEPS) return "A routine can hold at most $MAX_STEPS steps."
        if (steps.any { it.tool.isBlank() }) return "Every step needs a tool."
        return null
    }

    fun normalize(routine: TaughtRoutine): TaughtRoutine {
        val seen = HashSet<String>()
        val steps = routine.steps.mapIndexedNotNull { i, s ->
            if (s.tool.isBlank()) null
            else {
                var id = s.id.trim().ifBlank { "s${i + 1}" }
                while (!seen.add(id)) id = "s${i + 1}_${seen.size}"
                s.copy(id = id)
            }
        }
        return routine.copy(name = routine.name.trim().take(60), description = routine.description.trim().take(140), steps = steps)
    }

    fun editStepArgs(step: RoutineStep, args: JSONObject): RoutineStep =
        step.copy(args = JSONObject(args.toString()))

    fun editStep(step: RoutineStep, newLine: String, newAsk: JSONObject): RoutineStep =
        step.copy(line = cleanLine(newLine), ask = JSONObject(newAsk.toString()))

    fun setAsk(step: RoutineStep, key: String, prompt: String): RoutineStep {
        val ask = JSONObject(step.ask.toString())
        if (prompt.trim().isEmpty()) ask.remove(key) else ask.put(key, prompt.trim().take(80))
        return step.copy(ask = ask)
    }

    fun deleteStep(steps: List<RoutineStep>, stepId: String): List<RoutineStep> =
        steps.filter { it.id != stepId }

    fun moveStep(steps: List<RoutineStep>, stepId: String, delta: Int): List<RoutineStep> {
        val list = steps.toMutableList()
        val i = list.indexOfFirst { it.id == stepId }
        if (i < 0) return list
        val j = (i + delta).coerceIn(0, list.size - 1)
        if (i == j) return list
        val item = list.removeAt(i)
        list.add(j, item)
        return list
    }

    fun argsWithAsk(step: RoutineStep): Map<String, String> {
        val out = LinkedHashMap<String, String>()
        val keys = step.args.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            out[k] = step.args.optString(k, "")
        }
        return out
    }

    fun missingInputs(step: RoutineStep, inputs: Map<String, String>): List<Pair<String, String>> {
        val out = mutableListOf<Pair<String, String>>()
        val keys = step.ask.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            if (inputs[k].orEmpty().isBlank()) out.add(k to step.ask.optString(k, k))
        }
        return out
    }

    fun resolveArgs(step: RoutineStep, inputs: Map<String, String>): JSONObject {
        val args = JSONObject(step.args.toString())
        val keys = step.ask.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            val v = inputs[k].orEmpty()
            if (v.isNotBlank()) args.put(k, v)
        }
        return args
    }

    fun channelRoutines(all: List<TaughtRoutine>, botId: Long, channelId: Long): List<TaughtRoutine> =
        all.filter { it.botId == botId && it.channelId == channelId }.sortedWith(compareByDescending<TaughtRoutine> { it.updatedAt }.thenByDescending { it.id })

    private val PHRASES = listOf(
        "do the thing i showed you", "do the thing i showed", "do the thing you showed me",
        "run the routine", "run my routine", "do my routine", "do the routine"
    )

    fun matchesRequest(text: String, all: List<TaughtRoutine>, botId: Long, channelId: Long): List<TaughtRoutine> {
        val routines = channelRoutines(all, botId, channelId)
        if (routines.isEmpty()) return emptyList()
        val low = text.lowercase(Locale.US).replace(Regex("\\s+"), " ").trim()
        if (low.isBlank()) return emptyList()
        val named = routines.filter { low.contains(it.name.lowercase(Locale.US)) }
        if (named.isNotEmpty()) return named
        if (PHRASES.any { low == it || low.contains(it) }) return routines
        return emptyList()
    }

    fun findAskedRoutine(text: String, all: List<TaughtRoutine>, botId: Long, channelId: Long): TaughtRoutine? {
        val m = matchesRequest(text, all, botId, channelId)
        return m.singleOrNull()
    }
}

data class RoutineReplayResult(
    val ok: Boolean,
    val lines: List<String>,
    val message: String,
    val stoppedAt: Int = 0,
    val needsApproval: Boolean = false
)

object RoutineReplay {
    /** Runs the fixed steps in order through the app's own ToolRunner. Stops on missing input, approval or failure. */
    suspend fun run(
        routine: TaughtRoutine,
        steps: List<RoutineStep> = routine.steps,
        inputs: Map<String, String> = emptyMap(),
        tools: ToolRunner,
        onLine: (String) -> Unit = {}
    ): RoutineReplayResult {
        val list = steps.map { it.copyDeep() }
        if (list.isEmpty()) return RoutineReplayResult(false, emptyList(), "Routine \"${routine.name}\" has no steps to run.")
        val lines = mutableListOf<String>()
        for ((idx, step) in list.withIndex()) {
            val i = idx + 1; val total = list.size
            val line = TaughtRoutineRules.stepLine(i, total, step)
            lines.add(line)
            try { onLine(line) } catch (e: Exception) { }
            val missing = TaughtRoutineRules.missingInputs(step, inputs)
            if (missing.isNotEmpty()) {
                val msg = TaughtRoutineRules.missingInputMessage(i, total, step, missing.first().first)
                return RoutineReplayResult(false, lines, msg, i, false)
            }
            if (TaughtRoutineRules.needsFreshApproval(step.tool)) {
                val msg = TaughtRoutineRules.approvalMessage(i, total, step)
                return RoutineReplayResult(false, lines, msg, i, true)
            }
            val args = TaughtRoutineRules.resolveArgs(step, inputs)
            val res = try {
                tools.run(ToolCall(step.tool, args))
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                ToolResult("Error: " + (e.message ?: "the step failed"), false)
            }
            if (!res.ok) {
                val msg = TaughtRoutineRules.failureMessage(i, total, step, res.text)
                return RoutineReplayResult(false, lines, msg, i, false)
            }
        }
        return RoutineReplayResult(true, lines, "Ran ${list.size} step(s) from \"${routine.name}\". Done.")
    }
}
