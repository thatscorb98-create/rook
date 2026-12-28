package com.corbin.pocketagent

import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import org.json.JSONObject

/** One side effect Rook wants to do. The approval card shows action, target and detail (exact text or amount). */
data class ApprovalRequest(
    val tool: String,
    val action: String,
    val target: String,
    val detail: String,
    val argsJson: String,
    val botId: Long = 1L,
    val botName: String = "Rook",
    val chat: String = "Chat"
) {
    fun payloadJson(): String = JSONObject().apply {
        put("tool", tool)
        put("args", JSONObject(argsJson))
        put("action", action)
        put("target", target)
        put("detail", detail)
        put("botId", botId)
        put("botName", botName)
        put("chat", chat)
    }.toString()

    /** Plain one-line record saved in the approvals table. */
    fun oneLine(): String {
        val flat = detail.replace(Regex("\\s+"), " ").trim()
        val line = if (flat.isEmpty()) "$action — $target" else "$action — $target — $flat"
        return if (line.length <= 200) line else line.take(197) + "..."
    }
}

/** One row of the approvals table. status is waiting, snoozed, approved, denied or dismissed. */
data class ApprovalRecord(
    val id: Long,
    val what: String,
    val target: String,
    val payload: String,
    val status: String,
    val made: Long,
    val decided: Long,
    val botId: Long = 1L,
    val botName: String = "Rook",
    val chat: String = "Chat",
    val risk: String = "medium",
    val snoozeUntil: Long = 0L
)

data class ApprovalHistoryEntry(
    val id: Long,
    val approvalId: Long,
    val what: String,
    val target: String,
    val botId: Long,
    val botName: String,
    val chat: String,
    val risk: String,
    val action: String,
    val at: Long,
    val snoozeUntil: Long = 0L,
    val source: String = ""
)

/** Storage contract for approvals. MemoryDb implements it; tests use a fake. */
interface ApprovalStore {
    fun addApproval(what: String, target: String, payload: String, made: Long): Long
    fun addApprovalFull(what: String, target: String, payload: String, made: Long, botId: Long, botName: String, chat: String, risk: String): Long =
        addApproval(what, target, payload, made)
    fun setApprovalStatus(id: Long, status: String, decided: Long)
    fun setApprovalSnooze(id: Long, until: Long, decided: Long) = setApprovalStatus(id, "snoozed", decided)
    fun waitingApprovals(): List<ApprovalRecord>
    fun waitingApprovalsAt(now: Long): List<ApprovalRecord> = waitingApprovals()
    fun approvals(): List<ApprovalRecord>
    fun approvalHistory(): List<ApprovalHistoryEntry> = emptyList()
    fun addApprovalHistory(entry: ApprovalHistoryEntry): Long = 0L
}

/** Helpers to read a saved payload back after a restart. */
object ApprovalPayload {
    fun action(payload: String): String = try { JSONObject(payload).optString("action", "Action") } catch (e: Exception) { "Action" }
    fun target(payload: String): String = try { JSONObject(payload).optString("target", "") } catch (e: Exception) { "" }
    fun detail(payload: String): String = try { JSONObject(payload).optString("detail", "") } catch (e: Exception) { "" }
    fun tool(payload: String): String = try { JSONObject(payload).optString("tool", "") } catch (e: Exception) { "" }
    fun args(payload: String): JSONObject = try { JSONObject(payload).optJSONObject("args") ?: JSONObject() } catch (e: Exception) { JSONObject() }
    fun botId(payload: String): Long = try { JSONObject(payload).optLong("botId", 1L) } catch (e: Exception) { 1L }
    fun botName(payload: String): String = try { JSONObject(payload).optString("botName", "Rook") } catch (e: Exception) { "Rook" }
    fun chat(payload: String): String = try { JSONObject(payload).optString("chat", "Chat") } catch (e: Exception) { "Chat" }
}

/**
 * The approval gate. Nothing runs until show() returns true (Approve).
 * Normal mode saves the request in the approvals table before showing it and updates the status after.
 * Abliterated mode never saves anything and never restores old approvals.
 */
class ApprovalGate(
    private val store: ApprovalStore?,
    private val incognito: () -> Boolean,
    private val clock: () -> Long = { System.currentTimeMillis() },
    private val ruleStore: AutoRuleStore? = null,
    private val onAuto: ((String, String) -> Unit)? = null,
    private val reviewer: (suspend (ApprovalRequest) -> String?)? = null,
    private val reviewTimeoutMs: Long = AutoReviewRules.REVIEW_TIMEOUT_MS,
    private val show: suspend (ApprovalRequest, ApprovalRecord) -> Boolean
) {
    /** Records an automatic decision in the Approval Inbox history with its source label. */
    private fun recordAutoHistory(req: ApprovalRequest, risk: String, outcome: String, source: String, now: Long) {
        if (store == null) return
        try {
            val status = if (outcome == AutoReviewRules.APPROVE) ApprovalInboxRules.STATUS_APPROVED else ApprovalInboxRules.STATUS_DENIED
            val botId = if (req.botId > 0L) req.botId else 1L
            store.addApprovalHistory(ApprovalHistoryEntry(0L, 0L, req.action, req.target, botId, req.botName.ifBlank { "Rook" }, req.chat.ifBlank { "Chat" }, risk, status, now, 0L, source))
        } catch (e: Exception) { }
    }

    /** Global Auto Review first, then this bot's reviewer for low-risk actions only. Anything else asks on the card as before. */
    suspend fun decide(req: ApprovalRequest): ApprovalDecision {
        val now = clock()
        val inc = incognito()
        val risk = ApprovalInboxRules.riskFor(req.tool, req.action)
        val botId = if (req.botId > 0L) req.botId else 1L
        val neverAuto = req.tool == BookingRules.PAYMENT_TOOL || req.tool == "payment_handoff"
        if (!inc && ruleStore != null && !neverAuto) {
            val hit = try { AutoReviewRules.evaluate(ruleStore.autoRules(), req) } catch (e: Exception) { null }
            if (hit != null) {
                val outcome = if (hit.outcome == AutoReviewRules.APPROVE) AutoReviewRules.APPROVE else AutoReviewRules.DENY
                try { ruleStore.addAutoRunLog(now, AutoReviewRules.GLOBAL_SOURCE, hit.name, req.action, AutoReviewRules.logOutcome(outcome)) } catch (e: Exception) { }
                recordAutoHistory(req, risk, outcome, AutoReviewRules.GLOBAL_SOURCE, now)
                val line = AutoReviewRules.stepLine(hit.name, outcome)
                try { onAuto?.invoke(line, outcome) } catch (e: Exception) { }
                return ApprovalDecision(outcome == AutoReviewRules.APPROVE, hit.name, true, AutoReviewRules.GLOBAL_SOURCE)
            }
            // Piece 49: per-bot reviewer. Only low-risk actions; failure, timeout, missing model or unclear reply means wait.
            val mode = try { AutoReviewRules.normalizeMode(ruleStore.autoReviewMode(botId)) } catch (e: Exception) { AutoReviewRules.MODE_OFF }
            if (mode == AutoReviewRules.MODE_REVIEWER && AutoReviewRules.reviewerEligible(risk) && reviewer != null) {
                val reply = try {
                    kotlinx.coroutines.withTimeoutOrNull(reviewTimeoutMs.coerceAtLeast(1L)) { reviewer.invoke(req) }
                } catch (e: Exception) { null }
                val outcome = AutoReviewRules.parseReviewerReply(reply)
                if (outcome.isNotEmpty()) {
                    try { ruleStore.addAutoRunLog(now, AutoReviewRules.BOT_SOURCE, AutoReviewRules.REVIEWER_RULE_NAME, req.action, AutoReviewRules.logOutcome(outcome)) } catch (e: Exception) { }
                    recordAutoHistory(req, risk, outcome, AutoReviewRules.BOT_SOURCE, now)
                    val line = AutoReviewRules.reviewerLine(outcome)
                    try { onAuto?.invoke(line, outcome) } catch (e: Exception) { }
                    return ApprovalDecision(outcome == AutoReviewRules.APPROVE, AutoReviewRules.REVIEWER_RULE_NAME, true, AutoReviewRules.BOT_SOURCE)
                }
            }
        }
        val payload = req.payloadJson()
        val botName = req.botName.ifBlank { "Rook" }
        val chat = req.chat.ifBlank { "Chat" }
        val id = if (!inc && store != null) store.addApprovalFull(req.oneLine(), req.target, payload, now, botId, botName, chat, risk) else 0L
        val rec = ApprovalRecord(id, req.oneLine(), req.target, payload, "waiting", now, 0L, botId, botName, chat, risk, 0L)
        val ok = show(req, rec)
        if (!inc && id > 0 && store != null) {
            // Inbox actions already set posted status and history. Do not overwrite snooze, dismiss or a decision.
            val current = try { store.approvals().firstOrNull { it.id == id }?.status } catch (e: Exception) { null }
            if (current == null || current == ApprovalInboxRules.STATUS_WAITING) {
                val at = clock()
                val status = if (ok) ApprovalInboxRules.STATUS_APPROVED else ApprovalInboxRules.STATUS_DENIED
                store.setApprovalStatus(id, status, at)
                store.addApprovalHistory(ApprovalHistoryEntry(0L, id, req.action, req.target, botId, botName, chat, risk, status, at))
            }
        }
        return ApprovalDecision(ok)
    }

    /** Team rules: always show a real approval card, never auto-approve. Reuses the same inbox row and card. */
    suspend fun requestCard(req: ApprovalRequest): Boolean {
        val now = clock()
        val inc = incognito()
        val risk = ApprovalInboxRules.riskFor(req.tool, req.action)
        val botId = if (req.botId > 0L) req.botId else 1L
        val payload = req.payloadJson()
        val botName = req.botName.ifBlank { "Rook" }
        val chat = req.chat.ifBlank { "Chat" }
        val id = if (!inc && store != null) store.addApprovalFull(req.oneLine(), req.target, payload, now, botId, botName, chat, risk) else 0L
        val rec = ApprovalRecord(id, req.oneLine(), req.target, payload, "waiting", now, 0L, botId, botName, chat, risk, 0L)
        val ok = show(req, rec)
        if (!inc && id > 0 && store != null) {
            val current = try { store.approvals().firstOrNull { it.id == id }?.status } catch (e: Exception) { null }
            if (current == null || current == ApprovalInboxRules.STATUS_WAITING) {
                val at = clock()
                val status = if (ok) ApprovalInboxRules.STATUS_APPROVED else ApprovalInboxRules.STATUS_DENIED
                store.setApprovalStatus(id, status, at)
                store.addApprovalHistory(ApprovalHistoryEntry(0L, id, req.action, req.target, botId, botName, chat, risk, status, at))
            }
        }
        return ok
    }

    suspend fun request(req: ApprovalRequest): Boolean = decide(req).allowed

    /** Runs effect only after Approve. Deny returns one plain line and never runs effect. */
    suspend fun runEffect(req: ApprovalRequest, effect: suspend () -> String): String {
        if (request(req)) return effect()
        return "Denied: cancelled — ${req.action}."
    }

    /** Waiting approvals to show again on opening the chat. Empty in Abliterated mode. */
    fun restoreWaiting(): List<ApprovalRecord> = if (incognito()) emptyList() else store?.waitingApprovals().orEmpty()

    /** Marks a restored approval approved or denied. */
    fun decideRestored(rec: ApprovalRecord, approve: Boolean): ApprovalRecord {
        val now = clock()
        if (rec.id > 0 && store != null) {
            val status = if (approve) ApprovalInboxRules.STATUS_APPROVED else ApprovalInboxRules.STATUS_DENIED
            val current = try { store.approvals().firstOrNull { it.id == rec.id }?.status } catch (e: Exception) { null }
            if (current == null || current == ApprovalInboxRules.STATUS_WAITING) {
                store.setApprovalStatus(rec.id, status, now)
                store.addApprovalHistory(ApprovalHistoryEntry(0L, rec.id, ApprovalPayload.action(rec.payload), rec.target, rec.botId, rec.botName, rec.chat, rec.risk, status, now))
            }
            return rec.copy(status = store.approvals().firstOrNull { it.id == rec.id }?.status ?: status, decided = now)
        }
        return rec.copy(status = if (approve) ApprovalInboxRules.STATUS_APPROVED else ApprovalInboxRules.STATUS_DENIED, decided = now)
    }
}

/** Holds the approval cards waiting for a tap on Approve or Deny in the open chat. */
class ApprovalRegistry {
    private val pending = ConcurrentHashMap<Long, CompletableDeferred<Boolean>>()

    @Synchronized
    fun newTransientId(): Long = --transientSeed

    fun register(id: Long): CompletableDeferred<Boolean> {
        val d = CompletableDeferred<Boolean>()
        pending[id] = d
        return d
    }

    suspend fun await(id: Long): Boolean {
        val d = pending[id] ?: return false
        return try {
            d.await()
        } finally {
            pending.remove(id)
        }
    }

    /** Returns true if a live waiter got the decision; false when the card was restored after a restart. */
    fun decide(id: Long, approve: Boolean): Boolean {
        val d = pending.remove(id) ?: return false
        return d.complete(approve)
    }

    fun cancelAll() {
        val all = pending.values.toList()
        pending.clear()
        for (d in all) if (!d.isCompleted) d.completeExceptionally(CancellationException("approval cancelled"))
    }

    fun waitingCount(): Int = pending.size

    private var transientSeed = 0L
}

/** Plain rules: which tools need an approval card, and the fixed plain lines. */
object ApprovalRules {
    val WRITE_TOOL_LABELS: Map<String, String> = mapOf(
        "slack_send" to "Send Slack message",
        "slack_reply" to "Reply in Slack thread",
        "slack_dm" to "Send Slack DM",
        "teams_send" to "Send Teams message",
        "x_post" to "Post on X",
        "x_reply" to "Reply on X",
        "gmail_send" to "Send email",
        "send_sms" to "Send SMS",
        "open_sms_draft" to "Open SMS draft",
        "share_message" to "Share text",
        "calendar_create" to "Create calendar event",
        "calendar_update" to "Update calendar event",
        "calendar_delete" to "Delete calendar event",
        "gcal_create" to "Create Google Calendar event",
        "gcal_update" to "Update Google Calendar event",
        "gcal_delete" to "Delete Google Calendar event",
        "drive_upload" to "Upload file to Google Drive",
        "drive_create_folder" to "Create Google Drive folder",
        "delete_task" to "Delete task",
        "github_create_issue" to "Create GitHub issue",
        "github_comment" to "Post GitHub comment",
        "github_close_issue" to "Close GitHub issue",
        "request_payment" to "Pay"
    )

    const val PAYMENT_LINE =
        "Rook cannot pay itself and never stores a card number. A payment request stops with an approval card and opens the payment page in the phone browser for you."

    const val MCP_WRITE_NOTE =
        "Tools that write through MCP go through the same approval card as email, SMS and GitHub."

    const val GOOGLE_LINE =
        "Google (Gmail, Calendar, Drive, Docs, Sheets) uses the connect flow already in Mail and Calendar. It stays blocked until you turn on Google 2-step verification yourself."

    const val NOT_BUILT_LINE =
        "Not built in this release: Notion. It needs your own app sign-up or a token from you."

    fun needsApproval(tool: String): Boolean = tool in WRITE_TOOL_LABELS || tool == "mcp_call"

    fun label(tool: String): String = WRITE_TOOL_LABELS[tool] ?: tool
}

object ApprovalBridge {
    @Volatile
    var gate: ApprovalGate? = null

    /** Live cards waiting in the open chat. The Approval Inbox uses this to drive the real gate. */
    @Volatile
    var registry: ApprovalRegistry? = null

    @Volatile
    var autoApprove: Boolean = false

    /** Returns null when no approval UI is ready (unit tests and background jobs). */
    suspend fun decide(req: ApprovalRequest): ApprovalDecision? {
        if (autoApprove) return ApprovalDecision(true)
        val g = gate ?: return null
        return g.decide(req)
    }

    suspend fun request(req: ApprovalRequest): Boolean? = decide(req)?.allowed

    suspend fun <T> replayApproved(block: suspend () -> T): T {
        val old = autoApprove
        autoApprove = true
        try {
            return block()
        } finally {
            autoApprove = old
        }
    }
}

/** Builds approval requests with the exact side effect and its arguments. */
object ApprovalTexts {
    fun email(to: String, subject: String, body: String, argsJson: String) = ApprovalRequest(
        tool = "gmail_send",
        action = "Send email to $to",
        target = "Gmail",
        detail = "Subject: $subject\n$body",
        argsJson = argsJson
    )

    fun sms(to: String, message: String, argsJson: String) = ApprovalRequest(
        tool = "send_sms",
        action = "Send SMS to $to",
        target = "Phone SMS",
        detail = message,
        argsJson = argsJson
    )

    fun smsDraft(to: String, message: String, argsJson: String) = ApprovalRequest(
        tool = "open_sms_draft",
        action = "Open SMS draft to $to",
        target = "Phone SMS app",
        detail = message,
        argsJson = argsJson
    )

    fun share(text: String, argsJson: String) = ApprovalRequest(
        tool = "share_message",
        action = "Share text",
        target = "Android share sheet",
        detail = text,
        argsJson = argsJson
    )

    fun calendarEvent(tool: String, action: String, title: String, whenText: String, argsJson: String) = ApprovalRequest(
        tool = tool,
        action = action,
        target = if (tool.startsWith("gcal")) "Google Calendar" else "Phone calendar",
        detail = "$title\n$whenText",
        argsJson = argsJson
    )

    fun deleteTask(title: String, argsJson: String) = ApprovalRequest(
        tool = "delete_task",
        action = "Delete task: $title",
        target = "Tasks",
        detail = "The task and its schedule will be removed.",
        argsJson = argsJson
    )

    fun github(tool: String, action: String, repo: String, detail: String, argsJson: String) = ApprovalRequest(
        tool = tool,
        action = action,
        target = "GitHub · $repo",
        detail = detail,
        argsJson = argsJson
    )

    fun mcp(toolName: String, detail: String, argsJson: String) = ApprovalRequest(
        tool = "mcp_call",
        action = "Call MCP tool $toolName",
        target = "Custom MCP server",
        detail = detail,
        argsJson = argsJson
    )

    fun payment(what: String, amount: String, url: String, argsJson: String) = ApprovalRequest(
        tool = "request_payment",
        action = "Pay $amount for $what",
        target = url,
        detail = "Amount: $amount\nRook cannot pay itself. Approve opens this payment page in the phone browser for you to pay.",
        argsJson = argsJson
    )
}
