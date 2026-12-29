package com.corbin.pocketagent

import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/** Piece 47: shared words and pure rules for the Approval Inbox. Desktop mirrors this file. */
object ApprovalInboxRules {
    const val TITLE = "Approvals"
    const val INBOX_TITLE = "Approval Inbox"
    const val WAITING_TITLE = "Waiting on you"
    const val HISTORY_TITLE = "History"
    const val EMPTY = "Nothing is waiting on you."
    const val HISTORY_EMPTY = "No decisions yet."
    const val OFF_LINE = "Approvals: off"
    const val OFF_BODY = "Abliterated mode: approvals list is off. The Approve button in chat still works."
    const val LEAD = "Everything waiting on you from every bot. Approve or deny here acts on the real card."

    const val APPROVE = "Approve"
    const val DENY = "Deny"
    const val DISMISS = "Dismiss"
    const val SNOOZE_15 = "Snooze 15 min"
    const val SNOOZE_1H = "Snooze 1 hour"
    const val SNOOZE_TOMORROW = "Snooze Tomorrow"

    const val SNOOZE_15_KEY = "15m"
    const val SNOOZE_1H_KEY = "1h"
    const val SNOOZE_TOMORROW_KEY = "tomorrow"
    val SNOOZE_CHOICES = listOf(SNOOZE_15_KEY, SNOOZE_1H_KEY, SNOOZE_TOMORROW_KEY)

    const val BOT_PREFIX = "Bot: "
    const val CHAT_PREFIX = "Chat: "
    const val ASKED_PREFIX = "Asked: "
    const val RISK_HIGH = "High risk"
    const val RISK_MEDIUM = "Medium risk"
    const val RISK_LOW = "Low risk"

    const val STATUS_WAITING = "waiting"
    const val STATUS_APPROVED = "approved"
    const val STATUS_DENIED = "denied"
    const val STATUS_SNOOZED = "snoozed"
    const val STATUS_DISMISSED = "dismissed"

    const val APPROVED = "Approved"
    const val DENIED = "Denied"
    const val SNOOZED = "Snoozed"
    const val DISMISSED = "Dismissed"

    fun riskFor(tool: String, action: String = ""): String {
        val t = tool.trim().lowercase(Locale.US)
        val a = action.trim().lowercase(Locale.US)
        val high = setOf("request_payment", "stripe_payment_link", "stripe_refund", "delete_task", "calendar_delete", "gcal_delete", "github_close_issue", "github_delete_issue", "web_action", "booking_confirm", "booking_cancel", "payment_use", "payment_handoff")
        if (t in high) return "high"
        if (a.contains("delete") || a.contains("refund") || a.contains("pay ") || a.startsWith("pay ")) return "high"
        val medium = setOf("gmail_send", "send_sms", "open_sms_draft", "share_message", "calendar_create", "calendar_update", "gcal_create", "gcal_update", "drive_upload", "github_create_issue", "github_comment", "request_payment", "mail_send", "stripe_payment_link", "stripe_refund", "mcp_call", "open_url", "run_command", "open_app", "slack_send", "slack_reply", "slack_dm", "teams_send", "x_post", "x_reply")
        if (t in medium) return "medium"
        return "low"
    }

    fun riskLabel(risk: String): String = when (risk.trim().lowercase(Locale.US)) {
        "high" -> RISK_HIGH
        "medium" -> RISK_MEDIUM
        else -> RISK_LOW
    }

    fun badgeSuffix(count: Int): String = if (count <= 0) "" else " · $count waiting"

    fun waitingTitle(count: Int): String = WAITING_TITLE + badgeSuffix(count)

    fun snoozeLabel(choice: String): String = when (choice) {
        SNOOZE_15_KEY -> SNOOZE_15
        SNOOZE_1H_KEY -> SNOOZE_1H
        SNOOZE_TOMORROW_KEY -> SNOOZE_TOMORROW
        else -> ""
    }

    /** 15 min or 1 hour from now. Tomorrow means the next local day at 09:00. */
    fun snoozeUntil(now: Long, choice: String): Long {
        val cal = Calendar.getInstance()
        cal.timeInMillis = now
        return when (choice) {
            SNOOZE_15_KEY -> now + 15L * 60_000L
            SNOOZE_1H_KEY -> now + 60L * 60_000L
            SNOOZE_TOMORROW_KEY -> {
                cal.add(Calendar.DAY_OF_YEAR, 1)
                cal.set(Calendar.HOUR_OF_DAY, 9)
                cal.set(Calendar.MINUTE, 0)
                cal.set(Calendar.SECOND, 0)
                cal.set(Calendar.MILLISECOND, 0)
                cal.timeInMillis
            }
            else -> now + 15L * 60_000L
        }
    }

    fun formatTime(at: Long): String =
        if (at <= 0L) "" else SimpleDateFormat("MMM d, HH:mm", Locale.US).format(Date(at))

    fun historyTitle(action: String): String = when (action) {
        STATUS_APPROVED -> APPROVED
        STATUS_DENIED -> DENIED
        STATUS_SNOOZED -> SNOOZED
        STATUS_DISMISSED -> DISMISSED
        else -> action
    }

    fun historyLine(e: ApprovalHistoryEntry): String {
        val whenText = formatTime(e.at)
        val snooze = if (e.action == STATUS_SNOOZED && e.snoozeUntil > 0L) " until ${formatTime(e.snoozeUntil)}" else ""
        val src = AutoReviewRules.sourceLabel(e.source)
        val auto = if (src.isNotEmpty()) " · $src" else ""
        return "${historyTitle(e.action)}$snooze$auto · ${BOT_PREFIX}${e.botName} · ${CHAT_PREFIX}${e.chat} · $whenText"
    }
}

class InboxResult(val ok: Boolean, val text: String)

/**
 * Drives the real approval gate from the inbox. Approve and Deny resolve a live waiter in
 * ApprovalRegistry (so the original caller runs or stops the action), or replay a restored
 * approval through ToolRunner. Snooze hides a row until its time; Dismiss cancels it and keeps history.
 */
class ApprovalInboxController(
    private val store: ApprovalStore?,
    private val registry: ApprovalRegistry? = null,
    private val incognito: () -> Boolean = { false },
    private val clock: () -> Long = { System.currentTimeMillis() },
    private val replay: (suspend (ApprovalRecord) -> String)? = null
) {
    fun waiting(now: Long = clock()): List<ApprovalRecord> =
        if (incognito() || store == null) emptyList() else store.waitingApprovalsAt(now)

    fun history(): List<ApprovalHistoryEntry> =
        if (incognito() || store == null) emptyList() else store.approvalHistory().sortedWith(compareByDescending<ApprovalHistoryEntry> { it.at }.thenByDescending { it.id })

    suspend fun approve(id: Long): InboxResult = decide(id, true)
    suspend fun deny(id: Long): InboxResult = decide(id, false)

    private suspend fun decide(id: Long, approve: Boolean): InboxResult {
        if (incognito() || store == null) return InboxResult(false, ApprovalInboxRules.OFF_LINE)
        val rec = store.approvals().firstOrNull { it.id == id } ?: return InboxResult(false, "That approval no longer exists.")
        if (rec.status != ApprovalInboxRules.STATUS_WAITING && rec.status != ApprovalInboxRules.STATUS_SNOOZED) {
            return InboxResult(false, "That approval was already decided.")
        }
        val now = clock()
        val status = if (approve) ApprovalInboxRules.STATUS_APPROVED else ApprovalInboxRules.STATUS_DENIED
        store.setApprovalStatus(id, status, now)
        store.addApprovalHistory(historyEntry(rec, status, now, 0L))
        val live = registry?.decide(id, approve) ?: false
        val action = ApprovalPayload.action(rec.payload).ifBlank { rec.what }
        if (!approve) return InboxResult(true, "Denied: cancelled — $action.")
        if (!live && replay != null) {
            val out = try {
                replay(rec.copy(status = status, decided = now))
            } catch (e: Exception) {
                "Error: " + (e.message ?: "the approved action failed.")
            }
            return InboxResult(true, out.ifBlank { "Approved: $action" })
        }
        return InboxResult(true, if (live) "Approved: $action" else "Approved: $action.")
    }

    fun snooze(id: Long, choice: String, now: Long = clock()): Boolean {
        if (incognito() || store == null) return false
        val rec = store.approvals().firstOrNull { it.id == id } ?: return false
        if (rec.status != ApprovalInboxRules.STATUS_WAITING && rec.status != ApprovalInboxRules.STATUS_SNOOZED) return false
        val until = ApprovalInboxRules.snoozeUntil(now, choice)
        store.setApprovalSnooze(id, until, now)
        store.addApprovalHistory(historyEntry(rec, ApprovalInboxRules.STATUS_SNOOZED, now, until))
        return true
    }

    fun dismiss(id: Long, now: Long = clock()): Boolean {
        if (incognito() || store == null) return false
        val rec = store.approvals().firstOrNull { it.id == id } ?: return false
        if (rec.status != ApprovalInboxRules.STATUS_WAITING && rec.status != ApprovalInboxRules.STATUS_SNOOZED) return false
        store.setApprovalStatus(id, ApprovalInboxRules.STATUS_DISMISSED, now)
        store.addApprovalHistory(historyEntry(rec, ApprovalInboxRules.STATUS_DISMISSED, now, 0L))
        registry?.decide(id, false)
        return true
    }

    private fun historyEntry(rec: ApprovalRecord, action: String, at: Long, until: Long) = ApprovalHistoryEntry(
        id = 0L,
        approvalId = rec.id,
        what = ApprovalPayload.action(rec.payload).ifBlank { rec.what },
        target = rec.target,
        botId = rec.botId,
        botName = rec.botName,
        chat = rec.chat,
        risk = rec.risk,
        action = action,
        at = at,
        snoozeUntil = until
    )
}

/** Piece 47: one place for every bot's waiting approvals, plus the kept history. */
class ApprovalInboxActivity : RookScreen(ApprovalInboxRules.TITLE) {
    private lateinit var db: MemoryDb
    private lateinit var controller: ApprovalInboxController
    private var statusMessage = ""

    override fun onCreateScreen() {
        db = MemoryDb(this)
        val docsDir = getExternalFilesDir(android.os.Environment.DIRECTORY_DOCUMENTS) ?: File(filesDir, "documents")
        val fileStore = FileStore(docsDir, File(cacheDir, "incognito_files")) { mode == Mode.ABLITERATED }
        val lrwStore = LrwStore(File(filesDir, "lrw"), incognito = { mode == Mode.ABLITERATED })
        controller = ApprovalInboxController(
            store = db,
            registry = ApprovalBridge.registry,
            incognito = { mode == Mode.ABLITERATED },
            replay = { rec ->
                val botMemory = MemoryService(db, incognito = { mode == Mode.ABLITERATED }, botId = rec.botId)
                val tool = ApprovalPayload.tool(rec.payload)
                if (tool.isBlank()) "Error: this approval has no saved action." else {
                    val tools = ToolRunner(
                        memory = botMemory,
                        files = fileStore,
                        agentName = "inbox",
                        depth = 0,
                        libraryAdd = { b, k, t, r, p, at -> db.addLibrary(b, k, t, r, p, at).also { SyncHooks.saved() } },
                        lrwStore = lrwStore,
                        incognito = { mode == Mode.ABLITERATED }
                    )
                    withContext(Dispatchers.IO) {
                        ApprovalBridge.replayApproved { tools.run(ToolCall(tool, ApprovalPayload.args(rec.payload))).text }
                    }
                }
            }
        )
        renderNow()
    }

    override fun onResume() {
        super.onResume()
        if (created) renderNow()
    }

    private fun addButton(row: LinearLayout, text: String, primary: Boolean = false, onClick: () -> Unit): Button {
        val b = Button(this).apply {
            this.text = text
            isAllCaps = false
            textSize = 13f
            minHeight = dp(44)
            minWidth = 0
            stateListAnimator = null
            setOnClickListener { onClick() }
        }
        if (primary) Ui.primaryButton(b, palette, d, 13f) else Ui.quietButton(b, palette, d, 13f)
        row.addView(b, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
            marginStart = if (row.childCount == 0) 0 else dp(6)
        })
        return b
    }

    private fun buttonRow(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        layoutParams = gapTop(8)
    }

    override fun renderNow() {
        column.removeAllViews()
        if (mode == Mode.ABLITERATED) {
            setScreenTitle(ApprovalInboxRules.TITLE)
            statusCard(ApprovalInboxRules.OFF_LINE)
            column.addView(label(ApprovalInboxRules.OFF_BODY, 14f, palette.textSecondary).apply { layoutParams = gapTop(8) })
            return
        }
        setScreenTitle(ApprovalInboxRules.TITLE)
        column.addView(label(ApprovalInboxRules.LEAD, 14f, palette.textSecondary))
        if (statusMessage.isNotBlank()) {
            column.addView(label(statusMessage, 13.5f, palette.textSecondary).apply { layoutParams = gapTop(8) })
        }
        val waiting = controller.waiting()
        column.addView(label(ApprovalInboxRules.waitingTitle(waiting.size), 16f, palette.textPrimary, true).apply { layoutParams = gapTop(16) })
        if (waiting.isEmpty()) {
            val box = Ui.emptyState(this, palette, d, ApprovalInboxRules.EMPTY, "Open chat") {
                startActivity(android.content.Intent(this, MainActivity::class.java).putExtra("mode", mode.name))
            }
            column.addView(box, gapTop(10))
        } else {
            for (rec in waiting) addWaitingCard(rec)
        }
        column.addView(label(ApprovalInboxRules.HISTORY_TITLE, 16f, palette.textPrimary, true).apply { layoutParams = gapTop(20) })
        val history = controller.history()
        if (history.isEmpty()) {
            val c = card()
            c.addView(label(ApprovalInboxRules.HISTORY_EMPTY, 14f, palette.textOnCard))
            addCard(c)
        } else {
            for (e in history) addHistoryCard(e)
        }
    }

    private fun addWaitingCard(rec: ApprovalRecord) {
        val c = card()
        val action = ApprovalPayload.action(rec.payload).ifBlank { rec.what }
        c.addView(label(action, 16f, palette.textPrimary, true))
        val target = ApprovalPayload.target(rec.payload).ifBlank { rec.target }
        if (target.isNotBlank()) c.addView(label("Where: $target", 13f, palette.textSecondary).apply { layoutParams = gapTop(4) })
        val detail = ApprovalPayload.detail(rec.payload)
        if (detail.isNotBlank()) c.addView(label(detail, 14f, palette.textOnCard).apply { layoutParams = gapTop(6) })
        val meta = "${ApprovalInboxRules.BOT_PREFIX}${rec.botName} · ${ApprovalInboxRules.CHAT_PREFIX}${rec.chat} · ${ApprovalInboxRules.ASKED_PREFIX}${ApprovalInboxRules.formatTime(rec.made)} · ${ApprovalInboxRules.riskLabel(rec.risk)}"
        c.addView(label(meta, 12.5f, palette.textSecondary).apply { layoutParams = gapTop(8) })

        val row1 = buttonRow()
        addButton(row1, ApprovalInboxRules.APPROVE, primary = true) {
            lifecycleScope.launch {
                val r = controller.approve(rec.id)
                statusMessage = r.text
                renderNow()
            }
        }
        addButton(row1, ApprovalInboxRules.DENY) {
            lifecycleScope.launch {
                val r = controller.deny(rec.id)
                statusMessage = r.text
                renderNow()
            }
        }
        c.addView(row1)

        val row2 = buttonRow()
        addButton(row2, ApprovalInboxRules.SNOOZE_15) {
            controller.snooze(rec.id, ApprovalInboxRules.SNOOZE_15_KEY)
            statusMessage = "Snoozed until ${ApprovalInboxRules.formatTime(ApprovalInboxRules.snoozeUntil(System.currentTimeMillis(), ApprovalInboxRules.SNOOZE_15_KEY))}."
            renderNow()
        }
        addButton(row2, ApprovalInboxRules.SNOOZE_1H) {
            controller.snooze(rec.id, ApprovalInboxRules.SNOOZE_1H_KEY)
            statusMessage = "Snoozed until ${ApprovalInboxRules.formatTime(ApprovalInboxRules.snoozeUntil(System.currentTimeMillis(), ApprovalInboxRules.SNOOZE_1H_KEY))}."
            renderNow()
        }
        val row3 = buttonRow()
        addButton(row3, ApprovalInboxRules.SNOOZE_TOMORROW) {
            controller.snooze(rec.id, ApprovalInboxRules.SNOOZE_TOMORROW_KEY)
            statusMessage = "Snoozed until ${ApprovalInboxRules.formatTime(ApprovalInboxRules.snoozeUntil(System.currentTimeMillis(), ApprovalInboxRules.SNOOZE_TOMORROW_KEY))}."
            renderNow()
        }
        c.addView(row2)

        addButton(row3, ApprovalInboxRules.DISMISS) {
            controller.dismiss(rec.id)
            statusMessage = "Dismissed: cancelled — $action."
            renderNow()
        }
        c.addView(row3)
        addCard(c)
    }

    private fun addHistoryCard(e: ApprovalHistoryEntry) {
        val c = card()
        c.addView(label(e.what.ifBlank { e.target }, 14.5f, palette.textPrimary, true))
        c.addView(label(ApprovalInboxRules.historyLine(e), 12.5f, palette.textSecondary).apply { layoutParams = gapTop(4) })
        c.addView(label(ApprovalInboxRules.riskLabel(e.risk), 12.5f, palette.textSecondary).apply { layoutParams = gapTop(2) })
        addCard(c)
    }
}
