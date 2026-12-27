package com.corbin.pocketagent

import android.content.Context
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit

/** Lead bot check-in setting: off by default, optional daily hour/minute and target group. */
data class LeadCheckinConfig(
    val enabled: Boolean = false,
    val hour: Int = 8,
    val minute: Int = 0,
    val threadId: Long = -1L,
    val updatedAt: Long = 0L
)

/** Small SharedPreferences store for the lead check-in setting. Abliterated mode ignores it. */
object LeadCheckinPrefs {
    private const val PREFS = "lead_checkin"
    private const val K_ENABLED = "enabled"
    private const val K_HOUR = "hour"
    private const val K_MINUTE = "minute"
    private const val K_THREAD = "thread_id"
    private const val K_AT = "updated_at"

    fun load(context: Context): LeadCheckinConfig {
        val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return LeadCheckinConfig(
            enabled = p.getBoolean(K_ENABLED, false),
            hour = p.getInt(K_HOUR, 8),
            minute = p.getInt(K_MINUTE, 0),
            threadId = p.getLong(K_THREAD, -1L),
            updatedAt = p.getLong(K_AT, 0L)
        )
    }

    fun save(context: Context, config: LeadCheckinConfig) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putBoolean(K_ENABLED, config.enabled)
            .putInt(K_HOUR, config.hour)
            .putInt(K_MINUTE, config.minute)
            .putLong(K_THREAD, config.threadId)
            .putLong(K_AT, config.updatedAt)
            .apply()
    }
}

object LeadCheckinRules {
    const val WORK_NAME = "lead_checkin"
    const val ABLITERATED_OFF = "Abliterated mode has no groups and no lead check-ins."

    fun canRun(abliterated: Boolean, enabled: Boolean): Boolean = enabled && !abliterated

    fun validate(hour: Int, minute: Int): String? {
        if (hour !in 0..23) return "Hour must be 0 to 23."
        if (minute !in 0..59) return "Minute must be 0 to 59."
        return null
    }

    /** Next local time at hour:minute strictly after now. */
    fun nextRunAt(hour: Int, minute: Int, now: Long = System.currentTimeMillis(), zone: TimeZone = TimeZone.getDefault()): Long {
        val c = Calendar.getInstance(zone)
        c.timeInMillis = now
        c.set(Calendar.HOUR_OF_DAY, hour)
        c.set(Calendar.MINUTE, minute)
        c.set(Calendar.SECOND, 0)
        c.set(Calendar.MILLISECOND, 0)
        if (c.timeInMillis <= now) c.add(Calendar.DAY_OF_YEAR, 1)
        return c.timeInMillis
    }

    fun formatTime(at: Long, zone: TimeZone = TimeZone.getDefault()): String {
        val fmt = SimpleDateFormat("MMM d HH:mm", Locale.US)
        fmt.timeZone = zone
        return fmt.format(Date(at))
    }

    fun triggerLabel(r: Routine): String = when (r.trigger) {
        "MINUTES" -> if (r.everyMinutes > 0) "every ${r.everyMinutes} min" else "every few minutes"
        "HOURLY" -> "every hour"
        "DAILY" -> String.format(Locale.US, "daily at %02d:%02d", r.atHour, r.atMinute)
        "WEEKDAYS" -> String.format(Locale.US, "weekdays at %02d:%02d", r.atHour, r.atMinute)
        "GMAIL" -> "Gmail trigger"
        "WATCH" -> "page watch"
        else -> r.trigger.lowercase(Locale.US)
    }

    /** One real-state line for a bot: its job, its routines, next run and last real run result. */
    fun botStateLine(bot: Bot, routines: List<Routine>, lastRuns: Map<Long, RoutineRun?>, zone: TimeZone = TimeZone.getDefault()): String {
        val job = bot.job.trim().ifBlank { "no job set" }
        val rs = if (routines.isEmpty()) "no routines yet" else routines.joinToString("; ") { r ->
            val last = lastRuns[r.id]
            val state = if (r.enabled) "on" else "off"
            val next = if (r.enabled && r.nextRunAt > 0) ", next ${formatTime(r.nextRunAt, zone)}" else ""
            val lastTxt = if (last == null) ", no runs yet" else {
                val res = last.result.trim().replace(Regex("\\s+"), " ").take(60).ifBlank { "no result" }
                ", last ${formatTime(last.ranAt, zone)}: $res"
            }
            "${r.name} ($state, ${triggerLabel(r)}$next$lastTxt)"
        }
        return "${bot.name}: job = $job; routines: $rs"
    }

    fun openerText(leadName: String, stateLines: List<String>): String {
        val sb = StringBuilder("$leadName check-in: please share your status and one next step.\n")
        for (line in stateLines) sb.append("- ").append(line).append("\n")
        return sb.toString().trim()
    }

    fun stateLines(bots: List<Bot>, members: List<Long>, leadId: Long, routines: List<Routine>, lastRuns: Map<Long, RoutineRun?>, zone: TimeZone = TimeZone.getDefault()): List<String> {
        val byId = bots.associateBy { it.id }
        return members.filter { it != leadId }.mapNotNull { id ->
            val b = byId[id] ?: return@mapNotNull null
            val mine = routines.filter { it.botId == id }
            botStateLine(b, mine, lastRuns, zone)
        }
    }
}

object LeadCheckinRunner {
    /** Posts one real check-in message from the lead bot into the chosen (or first lead) group thread. */
    suspend fun runNow(context: Context, config: LeadCheckinConfig = LeadCheckinPrefs.load(context)): String {
        if (ModePrefs.isAbliterated(context)) return LeadCheckinRules.ABLITERATED_OFF
        val db = MemoryDb(context)
        val bots = db.bots()
        val lead = BotRules.leadOf(bots) ?: return "No lead bot is set."
        if (lead.paused) return BotPauseRules.blockedLine(lead.name) + " The lead check-in did not run."
        val threads = db.threads().filter { it.botIds.contains(lead.id) && it.botIds.size >= GroupRules.MIN_BOTS }
        val thread = threads.firstOrNull { it.id == config.threadId } ?: threads.firstOrNull()
            ?: return "No group chat with ${lead.name} and another bot. Create one in Bots first."
        val members = thread.botIds.mapNotNull { id -> bots.firstOrNull { it.id == id } }.filter { !it.archived }
        if (members.size < GroupRules.MIN_BOTS) return "The group needs at least ${GroupRules.MIN_BOTS} active bots."
        if (members.none { it.id == lead.id }) return "The group must include the lead bot ${lead.name}."
        val routines = db.routines()
        val lastRuns = mutableMapOf<Long, RoutineRun?>()
        for (b in members) for (r in routines.filter { it.botId == b.id }) {
            lastRuns[r.id] = db.routineRunsFor(r.id, 1).firstOrNull()
        }
        val lines = LeadCheckinRules.stateLines(bots, thread.botIds, lead.id, routines, lastRuns)
        val opener = LeadCheckinRules.openerText(lead.name, lines)
        val now = System.currentTimeMillis()
        db.addGroupMessage(thread.id, lead.id, lead.name, lead.color, opener, false, now)
        MemoryService(db, incognito = { false }, botId = lead.id)
            .remember("In group \"${thread.name}\" I said: " + opener.replace(Regex("\\s+"), " ").take(120), "group")
        return "Check-in posted in ${thread.name}."
    }
}

/** WorkManager worker for the scheduled lead check-in. It reschedules the next day's run. */
class LeadCheckinWorker(appContext: Context, params: WorkerParameters) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result {
        JobApp.context = applicationContext
        val cfg = LeadCheckinPrefs.load(applicationContext)
        if (LeadCheckinRules.canRun(ModePrefs.isAbliterated(applicationContext), cfg.enabled)) {
            try {
                val msg = LeadCheckinRunner.runNow(applicationContext, cfg)
                Log.i("RookLead", "LEAD CHECKIN $msg")
            } catch (e: Exception) {
                Log.i("RookLead", "LEAD CHECKIN FAILED ${e.message}")
            }
        }
        LeadCheckinScheduler.scheduleNext(applicationContext)
        return Result.success()
    }
}

object LeadCheckinScheduler {
    /** Schedules or cancels the check-in from the saved setting. */
    fun leadPaused(context: Context): Boolean {
        return try {
            val db = MemoryDb(context)
            val lead = BotRules.leadOf(db.bots()) ?: return false
            lead.paused
        } catch (e: Exception) { false }
    }

    fun apply(context: Context) {
        val cfg = LeadCheckinPrefs.load(context)
        if (!LeadCheckinRules.canRun(ModePrefs.isAbliterated(context), cfg.enabled) || leadPaused(context)) cancel(context) else scheduleNext(context)
    }

    fun cancel(context: Context) {
        try {
            WorkManager.getInstance(context).cancelUniqueWork(LeadCheckinRules.WORK_NAME)
        } catch (e: Exception) { }
    }

    fun scheduleNext(context: Context) {
        val cfg = LeadCheckinPrefs.load(context)
        if (!LeadCheckinRules.canRun(ModePrefs.isAbliterated(context), cfg.enabled) || leadPaused(context)) {
            cancel(context)
            return
        }
        val now = System.currentTimeMillis()
        val delay = (LeadCheckinRules.nextRunAt(cfg.hour, cfg.minute, now) - now).coerceAtLeast(0L)
        try {
            val req = OneTimeWorkRequestBuilder<LeadCheckinWorker>()
                .setInitialDelay(delay, TimeUnit.MILLISECONDS)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(LeadCheckinRules.WORK_NAME, ExistingWorkPolicy.REPLACE, req)
        } catch (e: Exception) { }
    }
}
