package com.corbin.pocketagent

import android.app.AlertDialog
import android.os.Bundle
import android.view.View
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.Toast
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * Piece 76: proactive follow-ups. A follow-up is made only from a real event:
 * a failed run or step limit, an approval waiting over an hour, an accepted draft
 * that was never sent, a missed reminder, or a bot message saying it could not finish.
 * Rules are mirrored in desktop/src/lib/follow-ups.js.
 */
object FollowUpRules {
    const val TITLE = "Follow-ups"
    const val LEAD = "Rook notices things left half done. Do it, Not now or Drop."
    const val OFF_LINE = "Follow-ups: off"
    const val OFF_BODY = "Abliterated mode: follow-ups are off. Nothing is written or shown."
    const val EMPTY = "Nothing is waiting. Rook only makes a follow-up from a real event."
    const val MAX_OPEN_PER_BOT = 2
    const val DAILY_MAX = 3
    const val DEFAULT_QUIET_ENABLED = false
    const val DEFAULT_QUIET_START = 22
    const val DEFAULT_QUIET_END = 7
    const val APPROVAL_WAITING_MS = 60L * 60L * 1000L
    const val REMINDER_MISSED_MS = 60L * 60L * 1000L

    const val TYPE_RUN_FAILED = "run_failed"
    const val TYPE_STEP_LIMIT = "step_limit"
    const val TYPE_APPROVAL_WAITING = "approval_waiting"
    const val TYPE_DRAFT_UNSENT = "draft_unsent"
    const val TYPE_REMINDER_MISSED = "reminder_missed"
    const val TYPE_TASK_UNFINISHED = "task_unfinished"

    const val STATUS_OPEN = "open"
    const val STATUS_SNOOZED = "snoozed"
    const val STATUS_DROPPED = "dropped"
    const val STATUS_DONE = "done"

    const val BUTTON_DO = "Do it"
    const val BUTTON_NOT_NOW = "Not now"
    const val BUTTON_DROP = "Drop"
    const val SNOOZE_15 = "Snooze 15 min"
    const val SNOOZE_1H = "Snooze 1 hour"
    const val SNOOZE_TOMORROW = "Snooze Tomorrow"
    const val SNOOZE_15_KEY = "15m"
    const val SNOOZE_1H_KEY = "1h"
    const val SNOOZE_TOMORROW_KEY = "tomorrow"

    fun oneLine(text: String?, max: Int = 120): String {
        val clean = (text ?: "").replace(Regex("\\s+"), " ").trim()
        if (clean.length <= max) return clean
        return clean.take(max - 1).trimEnd() + "…"
    }

    fun dedupeKey(type: String, botId: Long, sourceId: Long): String = "$type:${if (botId <= 0L) 1L else botId}:$sourceId"

    fun typeLabel(type: String): String = when (type) {
        TYPE_RUN_FAILED -> "A run failed"
        TYPE_STEP_LIMIT -> "A run hit its step limit"
        TYPE_APPROVAL_WAITING -> "An approval is still waiting after an hour"
        TYPE_DRAFT_UNSENT -> "You said yes to a draft that was never sent"
        TYPE_REMINDER_MISSED -> "A reminder came and went with no answer"
        TYPE_TASK_UNFINISHED -> "The bot said it could not finish a task"
        else -> "A real event"
    }

    fun defaultNextStep(type: String): String = when (type) {
        TYPE_RUN_FAILED -> "Run it again."
        TYPE_STEP_LIMIT -> "Continue from where I stopped."
        TYPE_APPROVAL_WAITING -> "Approve or deny it."
        TYPE_DRAFT_UNSENT -> "Send the draft now."
        TYPE_REMINDER_MISSED -> "Deal with the reminder now."
        TYPE_TASK_UNFINISHED -> "Pick up where I stopped."
        else -> "Take the next step."
    }

    fun messageFor(type: String, title: String?): String {
        val t = oneLine(title, 90).ifBlank { "this item" }
        return when (type) {
            TYPE_RUN_FAILED -> "I couldn't finish \"$t\". Next step: run it again."
            TYPE_STEP_LIMIT -> "I hit my step limit while working on \"$t\". Next step: continue from where I stopped."
            TYPE_APPROVAL_WAITING -> "\"$t\" has waited on your answer for over an hour. Next step: approve or deny it."
            TYPE_DRAFT_UNSENT -> "You said yes to this draft, but it was never sent: \"$t\". Next step: send it now."
            TYPE_REMINDER_MISSED -> "Your reminder came and went with no answer: \"$t\". Next step: deal with it now."
            TYPE_TASK_UNFINISHED -> "I said I couldn't finish this: \"$t\". Next step: pick up where I stopped."
            else -> "There is one thing left half done: \"$t\". Next step: take it now."
        }
    }

    fun snoozeUntil(now: Long, choice: String): Long = when (choice) {
        SNOOZE_15_KEY -> now + 15L * 60L * 1000L
        SNOOZE_TOMORROW_KEY -> {
            val c = Calendar.getInstance().apply {
                timeInMillis = now
                add(Calendar.DAY_OF_YEAR, 1)
                set(Calendar.HOUR_OF_DAY, 9)
                set(Calendar.MINUTE, 0)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }
            c.timeInMillis
        }
        else -> now + 60L * 60L * 1000L
    }

    fun snoozeLabel(choice: String): String = when (choice) {
        SNOOZE_15_KEY -> SNOOZE_15
        SNOOZE_TOMORROW_KEY -> SNOOZE_TOMORROW
        else -> SNOOZE_1H
    }

    fun dayKey(now: Long): String {
        val c = Calendar.getInstance().apply { timeInMillis = now }
        return String.format(Locale.US, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH))
    }

    fun quietNow(settings: FollowUpSettings, now: Long): Boolean {
        if (!settings.quietEnabled) return false
        val c = Calendar.getInstance().apply { timeInMillis = now }
        val hour = c.get(Calendar.HOUR_OF_DAY)
        val start = ((settings.quietStart % 24) + 24) % 24
        val end = ((settings.quietEnd % 24) + 24) % 24
        if (start == end) return false
        return if (start < end) hour >= start && hour < end else hour >= start || hour < end
    }

    fun formatTime(ms: Long): String {
        if (ms <= 0L) return ""
        return try { SimpleDateFormat("MMM d, HH:mm", Locale.US).format(Date(ms)) } catch (e: Exception) { "" }
    }

    /** Build follow-up events from real records only. Never invents one from nothing. */
    fun eventsFrom(
        runs: List<RunRecord>,
        approvals: List<ApprovalRecord>,
        alarms: List<AlarmItem>,
        messages: List<FollowUpMessage>,
        now: Long
    ): List<FollowUpEvent> {
        val out = mutableListOf<FollowUpEvent>()
        for (r in runs) {
            if (r.id <= 0L) continue
            val low = r.result.lowercase(Locale.US)
            val title = oneLine(r.prompt.ifBlank { "a background run" }, 90)
            val started = if (r.finishedAt > 0L) r.finishedAt else if (r.startedAt > 0L) r.startedAt else now
            if (r.status == RunQueueStatus.FAILED) {
                out.add(FollowUpEvent(TYPE_RUN_FAILED, dedupeKey(TYPE_RUN_FAILED, r.botId, r.id), r.botId, r.botName.ifBlank { "Rook" }, r.id, title, defaultNextStep(TYPE_RUN_FAILED), started, "Chat", "run:${r.id}"))
            } else if (low.contains("step limit")) {
                out.add(FollowUpEvent(TYPE_STEP_LIMIT, dedupeKey(TYPE_STEP_LIMIT, r.botId, r.id), r.botId, r.botName.ifBlank { "Rook" }, r.id, title, defaultNextStep(TYPE_STEP_LIMIT), started, "Chat", "run:${r.id}"))
            }
        }
        for (a in approvals) {
            if (a.id <= 0L || a.status != "waiting" || a.made <= 0L || now - a.made < APPROVAL_WAITING_MS) continue
            val botId = if (a.botId <= 0L) 1L else a.botId
            out.add(FollowUpEvent(TYPE_APPROVAL_WAITING, dedupeKey(TYPE_APPROVAL_WAITING, botId, a.id), botId, a.botName.ifBlank { "Rook" }, a.id, oneLine(a.what.ifBlank { a.target.ifBlank { "an approval" } }, 90), defaultNextStep(TYPE_APPROVAL_WAITING), a.made, a.chat.ifBlank { "Chat" }, "approval:${a.id}"))
        }
        for (a in alarms) {
            if (a.id <= 0L || a.type != "reminder" || a.lastRangAt <= 0L || now - a.lastRangAt < REMINDER_MISSED_MS) continue
            val botId = if (a.botId <= 0L) 1L else a.botId
            out.add(FollowUpEvent(TYPE_REMINDER_MISSED, dedupeKey(TYPE_REMINDER_MISSED, botId, a.id), botId, a.botName.ifBlank { "Rook" }, a.id, oneLine(a.label.ifBlank { "a reminder" }, 90), defaultNextStep(TYPE_REMINDER_MISSED), a.lastRangAt, "Chat", "reminder:${a.id}"))
        }
        val sorted = messages.sortedWith(compareBy<FollowUpMessage> { it.createdAt }.thenBy { it.id })
        val byBot = sorted.groupBy { if (it.botId <= 0L) 1L else it.botId }
        for ((botId, rows) in byBot) {
            for (i in rows.indices) {
                val m = rows[i]
                val role = m.role.lowercase(Locale.US)
                if (role != "assistant" && role != "bot") continue
                if (Regex("\\b(could not|couldn't|cannot|can't)\\s+finish\\b", RegexOption.IGNORE_CASE).containsMatchIn(m.content)) {
                    if (m.id > 0L) out.add(FollowUpEvent(TYPE_TASK_UNFINISHED, dedupeKey(TYPE_TASK_UNFINISHED, botId, m.id), botId, m.botName.ifBlank { "Rook" }, m.id, oneLine(m.content, 90), defaultNextStep(TYPE_TASK_UNFINISHED), m.createdAt, "Chat", "chat:$botId"))
                }
                if (Regex("\\bdraft\\b", RegexOption.IGNORE_CASE).containsMatchIn(m.content)) {
                    val next = rows.drop(i + 1).firstOrNull { it.role.lowercase(Locale.US) == "user" && it.createdAt - m.createdAt <= 24L * 60L * 60L * 1000L }
                    if (next != null && Regex("^(yes|yeah|yep|sure|ok(ay)?|send it|go ahead|do it)\\b", RegexOption.IGNORE_CASE).containsMatchIn(next.content.trim())) {
                        if (m.id > 0L) out.add(FollowUpEvent(TYPE_DRAFT_UNSENT, dedupeKey(TYPE_DRAFT_UNSENT, botId, m.id), botId, m.botName.ifBlank { "Rook" }, m.id, oneLine(m.content, 90), defaultNextStep(TYPE_DRAFT_UNSENT), if (next.createdAt > 0L) next.createdAt else m.createdAt, "Chat", "chat:$botId"))
                    }
                }
            }
        }
        return out.sortedWith(compareBy<FollowUpEvent> { it.startedAt }.thenBy { it.dedupeKey })
    }
}

data class FollowUpSettings(
    val quietEnabled: Boolean = FollowUpRules.DEFAULT_QUIET_ENABLED,
    val quietStart: Int = FollowUpRules.DEFAULT_QUIET_START,
    val quietEnd: Int = FollowUpRules.DEFAULT_QUIET_END,
    val dailyMax: Int = FollowUpRules.DAILY_MAX
)

data class FollowUpRow(
    val id: Long = 0L,
    val dedupeKey: String,
    val type: String,
    val botId: Long,
    val botName: String,
    val sourceId: Long,
    val title: String,
    val nextStep: String,
    val message: String,
    val status: String = FollowUpRules.STATUS_OPEN,
    val createdAt: Long = 0L,
    val startedAt: Long = 0L,
    val snoozedUntil: Long = 0L,
    val decidedAt: Long = 0L,
    val doneAt: Long = 0L,
    val droppedAt: Long = 0L,
    val resultLine: String = "",
    val chat: String = "Chat",
    val action: String = "",
    val channelId: Long = ChannelRules.DEFAULT_ID
) {
    val whyLabel: String get() = FollowUpRules.typeLabel(type)
    val startedText: String get() = FollowUpRules.formatTime(startedAt)
    val timeText: String get() = FollowUpRules.formatTime(createdAt)
}

data class FollowUpMessage(val id: Long, val botId: Long, val botName: String, val role: String, val content: String, val createdAt: Long)

data class FollowUpEvent(
    val type: String,
    val dedupeKey: String,
    val botId: Long,
    val botName: String,
    val sourceId: Long,
    val title: String,
    val nextStep: String,
    val startedAt: Long,
    val chat: String,
    val action: String
)

interface FollowUpStore {
    fun allFollowUps(): List<FollowUpRow>
    fun insertFollowUp(row: FollowUpRow): FollowUpRow
    fun updateFollowUp(row: FollowUpRow): FollowUpRow?
    fun followUpSettings(): FollowUpSettings
    fun saveFollowUpSettings(settings: FollowUpSettings)
}

class FollowUpController(
    private val store: FollowUpStore?,
    private val incognito: () -> Boolean = { false },
    private val clock: () -> Long = { System.currentTimeMillis() },
    private val events: (Long) -> List<FollowUpEvent> = { emptyList() },
    var channelId: Long = ChannelRules.DEFAULT_ID
) {
    fun isOff(): Boolean = incognito()

    fun sync(now: Long = clock()): Int {
        if (isOff() || store == null) return 0
        val settings = store.followUpSettings()
        due(now)
        if (FollowUpRules.quietNow(settings, now)) return 0
        val existing = store.allFollowUps()
        val keys = existing.map { it.dedupeKey }.toMutableSet()
        val today = FollowUpRules.dayKey(now)
        var dailyUsed = existing.count { FollowUpRules.dayKey(it.createdAt) == today }
        val openByBot = mutableMapOf<Long, Int>()
        for (r in existing) {
            if (r.status == FollowUpRules.STATUS_OPEN || r.status == FollowUpRules.STATUS_SNOOZED) {
                val b = if (r.botId <= 0L) 1L else r.botId
                openByBot[b] = (openByBot[b] ?: 0) + 1
            }
        }
        var created = 0
        for (ev in events(now)) {
            if (keys.contains(ev.dedupeKey)) continue
            if (dailyUsed >= FollowUpRules.DAILY_MAX) break
            val botId = if (ev.botId <= 0L) 1L else ev.botId
            if ((openByBot[botId] ?: 0) >= FollowUpRules.MAX_OPEN_PER_BOT) continue
            val row = FollowUpRow(
                dedupeKey = ev.dedupeKey, type = ev.type, botId = botId, botName = ev.botName.ifBlank { "Rook" },
                sourceId = ev.sourceId, title = ev.title, nextStep = ev.nextStep,
                message = FollowUpRules.messageFor(ev.type, ev.title), status = FollowUpRules.STATUS_OPEN,
                createdAt = now, startedAt = if (ev.startedAt > 0L) ev.startedAt else now,
                chat = ev.chat, action = ev.action, channelId = channelId
            )
            val saved = store.insertFollowUp(row)
            keys.add(saved.dedupeKey)
            openByBot[botId] = (openByBot[botId] ?: 0) + 1
            dailyUsed++
            created++
        }
        return created
    }

    private fun due(now: Long) {
        if (isOff() || store == null) return
        for (r in store.allFollowUps()) {
            if (r.status == FollowUpRules.STATUS_SNOOZED && r.snoozedUntil > 0L && r.snoozedUntil <= now) {
                store.updateFollowUp(r.copy(status = FollowUpRules.STATUS_OPEN, snoozedUntil = 0L))
            }
        }
    }

    fun state(botId: Long = 0L, now: Long = clock()): FollowUpState {
        if (isOff() || store == null) return FollowUpState(off = true, title = FollowUpRules.TITLE, line = FollowUpRules.OFF_LINE, body = FollowUpRules.OFF_BODY, botId = botId)
        due(now)
        val all = store.allFollowUps()
        val settings = store.followUpSettings()
        val inChannel = all.filter { (it.channelId.takeIf { c -> c > 0L } ?: ChannelRules.DEFAULT_ID) == channelId }
        val filtered = if (botId > 0L) inChannel.filter { it.botId == botId } else inChannel
        val open = filtered.filter { it.status == FollowUpRules.STATUS_OPEN }
            .sortedWith(compareByDescending<FollowUpRow> { it.startedAt }.thenByDescending { it.id })
        val today = FollowUpRules.dayKey(now)
        val dailyUsed = inChannel.count { FollowUpRules.dayKey(it.createdAt) == today }
        val capLine = if (dailyUsed >= FollowUpRules.DAILY_MAX) "Daily limit: $dailyUsed of ${FollowUpRules.DAILY_MAX} used today across all bots. More follow-ups wait until tomorrow."
        else "Daily limit: $dailyUsed of ${FollowUpRules.DAILY_MAX} used today across all bots."
        return FollowUpState(
            off = false, title = FollowUpRules.TITLE, lead = FollowUpRules.LEAD,
            items = open,
            openCount = open.size,
            snoozedCount = filtered.count { it.status == FollowUpRules.STATUS_SNOOZED },
            droppedCount = filtered.count { it.status == FollowUpRules.STATUS_DROPPED },
            dailyUsed = dailyUsed, dailyMax = FollowUpRules.DAILY_MAX, capLine = capLine,
            quietEnabled = settings.quietEnabled, quietStart = settings.quietStart, quietEnd = settings.quietEnd,
            botId = botId
        )
    }

    fun setQuiet(enabled: Boolean): Boolean {
        if (isOff() || store == null) return false
        store.saveFollowUpSettings(store.followUpSettings().copy(quietEnabled = enabled))
        return true
    }

    fun snooze(id: Long, choice: String, now: Long = clock()): FollowUpResult {
        if (isOff() || store == null) return FollowUpResult(false, FollowUpRules.OFF_LINE)
        val row = store.allFollowUps().firstOrNull { it.id == id } ?: return FollowUpResult(false, "Follow-up not found.")
        if ((row.channelId.takeIf { c -> c > 0L } ?: ChannelRules.DEFAULT_ID) != channelId) return FollowUpResult(false, "That follow-up is in another channel.")
        if (row.status != FollowUpRules.STATUS_OPEN && row.status != FollowUpRules.STATUS_SNOOZED) return FollowUpResult(false, "This follow-up is closed.")
        val until = FollowUpRules.snoozeUntil(now, choice)
        val updated = store.updateFollowUp(row.copy(status = FollowUpRules.STATUS_SNOOZED, snoozedUntil = until, decidedAt = now))
        return FollowUpResult(true, "Snoozed until ${FollowUpRules.formatTime(until)}.", updated = updated, until = until)
    }

    fun drop(id: Long, now: Long = clock()): FollowUpResult {
        if (isOff() || store == null) return FollowUpResult(false, FollowUpRules.OFF_LINE)
        val row = store.allFollowUps().firstOrNull { it.id == id } ?: return FollowUpResult(false, "Follow-up not found.")
        if ((row.channelId.takeIf { c -> c > 0L } ?: ChannelRules.DEFAULT_ID) != channelId) return FollowUpResult(false, "That follow-up is in another channel.")
        val updated = store.updateFollowUp(row.copy(status = FollowUpRules.STATUS_DROPPED, droppedAt = now, decidedAt = now))
        return FollowUpResult(true, "Dropped. It will not come back.", updated = updated)
    }

    fun doIt(id: Long, now: Long = clock(), resultLine: String? = null): FollowUpResult {
        if (isOff() || store == null) return FollowUpResult(false, FollowUpRules.OFF_LINE)
        val row = store.allFollowUps().firstOrNull { it.id == id } ?: return FollowUpResult(false, "Follow-up not found.")
        if ((row.channelId.takeIf { c -> c > 0L } ?: ChannelRules.DEFAULT_ID) != channelId) return FollowUpResult(false, "That follow-up is in another channel.")
        if (row.status != FollowUpRules.STATUS_OPEN && row.status != FollowUpRules.STATUS_SNOOZED) return FollowUpResult(false, "This follow-up is closed.")
        val line = resultLine?.trim().orEmpty().ifBlank { row.nextStep.ifBlank { "Done." } }
        val updated = store.updateFollowUp(row.copy(status = FollowUpRules.STATUS_DONE, doneAt = now, decidedAt = now, resultLine = line))
        return FollowUpResult(true, line, updated = updated)
    }
}

data class FollowUpState(
    val off: Boolean,
    val title: String,
    val line: String = "",
    val body: String = "",
    val lead: String = "",
    val items: List<FollowUpRow> = emptyList(),
    val openCount: Int = 0,
    val snoozedCount: Int = 0,
    val droppedCount: Int = 0,
    val dailyUsed: Int = 0,
    val dailyMax: Int = FollowUpRules.DAILY_MAX,
    val capLine: String = "",
    val quietEnabled: Boolean = false,
    val quietStart: Int = FollowUpRules.DEFAULT_QUIET_START,
    val quietEnd: Int = FollowUpRules.DEFAULT_QUIET_END,
    val botId: Long = 0L
)

data class FollowUpResult(val ok: Boolean, val text: String, val updated: FollowUpRow? = null, val until: Long = 0L)

/** Piece 76: the Follow-ups screen. Combined list, or per bot when bot_id is passed. */
class FollowUpsActivity : RookScreen("Follow-ups") {
    private lateinit var db: MemoryDb
    private var controller: FollowUpController? = null
    private var botId: Long = 0L

    override fun onCreate(savedInstanceState: Bundle?) {
        botId = intent.getLongExtra("bot_id", 0L)
        super.onCreate(savedInstanceState)
    }

    override fun onCreateScreen() {
        db = MemoryDb(this)
        controller = FollowUpController(
            store = db,
            incognito = { mode == Mode.ABLITERATED },
            channelId = ChannelPrefs.current(this),
            events = { now ->
                val ch = ChannelPrefs.current(this)
                FollowUpRules.eventsFrom(
                    runs = if (mode == Mode.ABLITERATED) emptyList() else db.runs(100),
                    approvals = if (mode == Mode.ABLITERATED) emptyList() else db.approvals(),
                    alarms = if (mode == Mode.ABLITERATED) emptyList() else PrefsAlarmStore(this).loadAll().filter { it.channelId == ch },
                    messages = if (mode == Mode.ABLITERATED) emptyList() else db.followUpMessages(),
                    now = now
                )
            }
        )
        renderNow()
    }

    override fun onResume() {
        super.onResume()
        if (created) renderNow()
    }

    override fun renderNow() {
        val ctrl = controller ?: return
        column.removeAllViews()
        val now = System.currentTimeMillis()
        ctrl.sync(now)
        val st = ctrl.state(botId, now)
        val botName = if (botId > 0L) try { db.bot(botId)?.name ?: "this bot" } catch (e: Exception) { "this bot" } else ""
        setScreenTitle(if (botId > 0L) "Follow-ups for $botName" else FollowUpRules.TITLE)
        if (st.off) {
            val off = card()
            off.tag = "followups_off"
            off.addView(label(st.line, 16f, palette.textPrimary, true))
            off.addView(label(st.body, 13.5f, palette.textSecondary).apply { layoutParams = gapTop(4) })
            addCard(off)
            return
        }
        column.addView(label(st.lead, 14f, palette.textSecondary))
        if (message.isNotBlank()) {
            val m = card()
            m.tag = "followups_status"
            m.addView(label(message, 13.5f, palette.textOnCard))
            addCard(m)
        }
        val settings = card()
        settings.tag = "followups_settings"
        val quietLabel = if (mode == Mode.ABLITERATED) "Quiet hours" else "Quiet hours (22:00 to 07:00)"
        val quiet = CheckBox(this).apply {
            text = quietLabel
            textSize = 14f
            setTextColor(palette.textPrimary)
            isChecked = st.quietEnabled
            tag = "followups_quiet"
            contentDescription = "Quiet hours"
            setOnCheckedChangeListener { _, on ->
                if (ctrl.setQuiet(on)) {
                    message = if (on) "Quiet hours on: 22:00 to 07:00." else "Quiet hours off."
                    renderNow()
                }
            }
        }
        settings.addView(quiet, gapTop(2))
        settings.addView(label(st.capLine, 12.5f, palette.textSecondary).apply {
            tag = "followups_cap"
            contentDescription = st.capLine
        }, gapTop(2))
        settings.addView(label("Open: ${st.openCount} · Snoozed: ${st.snoozedCount} · Dropped: ${st.droppedCount}", 12f, palette.textSecondary).apply { tag = "followups_stats" }, gapTop(2))
        addCard(settings)
        if (st.items.isEmpty()) {
            val empty = card()
            empty.tag = "followups_empty"
            empty.addView(label(FollowUpRules.EMPTY, 13.5f, palette.textSecondary))
            addCard(empty)
            return
        }
        for (item in st.items) addFollowUpCard(item)
    }

    private fun addFollowUpCard(item: FollowUpRow) {
        val c = card()
        c.tag = "followup_card_${item.id}"
        c.contentDescription = "Follow-up: ${item.title}"
        c.addView(label(item.message, 14.5f, palette.textPrimary, true).apply { tag = "followup_message" })
        c.addView(label("Why: ${item.whyLabel}", 12.5f, palette.textSecondary).apply { tag = "followup_why" }, gapTop(4))
        c.addView(label("Started: ${item.startedText}", 12.5f, palette.textSecondary).apply { tag = "followup_started" }, gapTop(2))
        c.addView(label("Next step: ${item.nextStep}", 12.5f, palette.textSecondary).apply { tag = "followup_next" }, gapTop(2))
        val doBtn = button(FollowUpRules.BUTTON_DO, true).apply {
            tag = "followup_do${item.id}"
            contentDescription = "${FollowUpRules.BUTTON_DO}: ${item.title}"
            setOnClickListener { doItem(item) }
        }
        val notBtn = button(FollowUpRules.BUTTON_NOT_NOW, false).apply {
            tag = "followup_not${item.id}"
            contentDescription = "${FollowUpRules.BUTTON_NOT_NOW}: ${item.title}"
            setOnClickListener { showSnoozeChoices(item) }
        }
        val dropBtn = button(FollowUpRules.BUTTON_DROP, false).apply {
            tag = "followup_drop${item.id}"
            contentDescription = "${FollowUpRules.BUTTON_DROP}: ${item.title}"
            setOnClickListener {
                val r = controller?.drop(item.id)
                message = r?.text ?: "Dropped. It will not come back."
                renderNow()
            }
        }
        c.addView(buttonRow(doBtn, notBtn, dropBtn))
        addCard(c)
    }

    private fun showSnoozeChoices(item: FollowUpRow) {
        val labels = arrayOf(FollowUpRules.SNOOZE_15, FollowUpRules.SNOOZE_1H, FollowUpRules.SNOOZE_TOMORROW)
        val keys = arrayOf(FollowUpRules.SNOOZE_15_KEY, FollowUpRules.SNOOZE_1H_KEY, FollowUpRules.SNOOZE_TOMORROW_KEY)
        AlertDialog.Builder(this)
            .setTitle("Not now: when should I come back?")
            .setItems(labels) { _, which ->
                val r = controller?.snooze(item.id, keys[which])
                message = r?.text ?: "Snoozed."
                renderNow()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun doItem(item: FollowUpRow) {
        val action = item.action
        when {
            action.startsWith("run:") -> {
                val newId = db.addRun(item.botId, item.botName, item.title, "followup", System.currentTimeMillis())
                RunWorker.enqueue(this, newId)
                val line = "Started again. The result will land in chat."
                controller?.doIt(item.id, resultLine = line)
                message = "$line Follow-up closed."
                renderNow()
            }
            action.startsWith("approval:") -> {
                val aid = action.substringAfter(':').toLongOrNull() ?: 0L
                lifecycleScope.launch {
                    val inbox = ApprovalInboxController(db, incognito = { mode == Mode.ABLITERATED })
                    val r = inbox.approve(aid)
                    val line = if (r.ok) r.text else "The approval could not be completed."
                    controller?.doIt(item.id, resultLine = line)
                    message = "$line Follow-up closed."
                    renderNow()
                }
            }
            else -> {
                val line = item.nextStep.ifBlank { "Done." }
                controller?.doIt(item.id, resultLine = line)
                message = "$line Follow-up closed."
                renderNow()
            }
        }
    }
}
