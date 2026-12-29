package com.corbin.pocketagent

import java.util.concurrent.ConcurrentHashMap
import java.util.Locale
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import org.json.JSONArray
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

/** Piece 78: per-bot lookup of the rules made with Always allow this. */
interface AlwaysAllowStore {
    fun alwaysAllowRaw(botId: Long): String = ""
}

/** One remembered narrow rule: same bot + same tool + same scope. Never a whole risky tool. */
data class AlwaysAllowRule(
    val tool: String,
    val scope: String,
    val actionPhrase: String,
    val shortPhrase: String
) {
    val key: String get() = AlwaysAllowRules.key(tool, scope)
}

/**
 * Piece 78: pure rules shared in meaning by phone and desktop (desktop/src/lib/always-allow.js).
 * Only narrow, harmless kinds can be remembered. Sending, posting, deleting, paying, installing,
 * changing settings, running commands and anything high risk always asks.
 */
object AlwaysAllowRules {
    const val TITLE = "Always allowed"
    const val BUTTON = "Always allow this"
    const val REMOVE = "Remove"
    const val CLEAR_ALL = "Clear all"
    const val EMPTY_LINE = "No always-allowed rules yet."
    const val OPTIONS_HELP = "Rules you chose with Always allow this. Remove one to make the bot ask again from the next step."
    const val ABL_OFF = "Always allowed: off"
    const val ABL_OFF_BODY = "Abliterated mode keeps no always-allowed rules and shows none. Every action asks."

    val ALLOWED_TOOLS: Set<String> = setOf("calendar_create", "gcal_create", "read_file", "list_folder")

    /** One place for every kind that can never be remembered. Mirrors desktop/src/lib/always-allow.js. */
    val NEVER_TOOLS: Set<String> = setOf(
        // Email and messages
        "gmail_send", "mail_send", "send_sms", "open_sms_draft", "share_message",
        "lrw_send_draft", "lrw_send_follow_up", "slack_send", "slack_reply", "slack_dm", "teams_send",
        // Posting
        "x_post", "x_reply", "github_create_issue", "github_comment", "publish", "share_page",
        // Deleting
        "delete_task", "calendar_delete", "gcal_delete", "github_close_issue", "github_delete_issue",
        "booking_cancel", "delete_file", "drive_delete", "cancel_timer", "cancel_alarm", "delete_timer",
        // Paying and spending
        "request_payment", "stripe_payment_link", "stripe_refund", "payment_use", "payment_handoff",
        "booking_confirm", "booking_fill",
        // Installing, settings, shell and high-risk actions
        "install_tool", "install_app", "change_settings", "update_settings", "set_settings", "settings_update",
        "run_command", "run_shell", "shell", "terminal", "mcp_call", "cloud_run", "vault_use", "web_action"
    )

    private val NEVER_WORDS = listOf("delete", "remove", "refund", "send", "post", "reply", "publish", "share", "install", "settings", "config", "shell", "terminal", "command", "payment", "vault", "web_action")

    fun key(tool: String, scope: String): String =
        tool.trim().lowercase(Locale.US) + "|" + scope.trim().lowercase(Locale.US)

    fun isNever(tool: String, action: String = ""): Boolean {
        val t = tool.trim().lowercase(Locale.US)
        val a = action.trim().lowercase(Locale.US)
        if (t.isBlank()) return true
        if (t in NEVER_TOOLS) return true
        if (!t.contains("calendar_create") && !t.contains("read_file") && !t.contains("list_folder")) {
            if (NEVER_WORDS.any { t.contains(it) }) return true
            if (t.startsWith("payment_") || t.startsWith("stripe_") || t.startsWith("install_") || t.startsWith("set_") || t.startsWith("update_")) return true
        }
        if (a.contains("delete") || a.contains("refund") || a.contains("pay ") || a.startsWith("pay ") || a.contains("install") || a.contains("settings")) return true
        return try { ApprovalInboxRules.riskFor(tool, action) == "high" } catch (e: Exception) { false }
    }

    /** Turns a path into a plain folder name. Documents stays Documents, never a raw full path. */
    fun folderName(rawPath: String): String {
        val p = rawPath.trim().replace('\\', '/').trimEnd('/')
        if (p.isBlank()) return ""
        val parts = p.split('/').filter { it.isNotBlank() && it != "." }
        val docs = parts.firstOrNull { it.equals("Documents", ignoreCase = true) }
        if (docs != null) return "Documents"
        val last = parts.lastOrNull().orEmpty().substringAfterLast(':')
        return last.trim()
    }

    fun offerFor(tool: String, action: String, target: String = "", argsJson: String = ""): AlwaysAllowRule? {
        val t = tool.trim().lowercase(Locale.US)
        if (isNever(t, action)) return null
        if (t !in ALLOWED_TOOLS) return null
        if (t == "calendar_create" || t == "gcal_create") {
            val args = try { JSONObject(argsJson) } catch (e: Exception) { JSONObject() }
            val rawTarget = target.trim()
            val isGoogle = t == "gcal_create" || rawTarget.contains("Google", ignoreCase = true) || action.contains("Google", ignoreCase = true) || args.optString("account", "").contains("Google", ignoreCase = true)
            val scope = if (isGoogle) "Google Calendar" else "Phone calendar"
            return AlwaysAllowRule(t, scope, "create calendar events in $scope", "create calendar events in $scope")
        }
        val args = try { JSONObject(argsJson) } catch (e: Exception) { JSONObject() }
        var rawPath = args.optString("path", "").ifBlank { args.optString("file", "") }
        if (rawPath.isBlank()) {
            val idx = action.indexOf(':')
            if (idx >= 0) rawPath = action.substring(idx + 1).trim()
        }
        val folder = folderName(rawPath)
        if (folder.isBlank()) return null
        if (t == "read_file") return AlwaysAllowRule(t, folder, "read files in $folder", "read $folder")
        return AlwaysAllowRule(t, folder, "list folders in $folder", "list $folder")
    }

    fun offerForRequest(req: ApprovalRequest): AlwaysAllowRule? =
        offerFor(req.tool, req.action, req.target, req.argsJson)

    fun cardLine(botName: String, rule: AlwaysAllowRule): String = "always allow ${botName.ifBlank { "Rook" }} to ${rule.actionPhrase}"

    fun chatLine(botName: String, rule: AlwaysAllowRule): String =
        "${botName.ifBlank { "Rook" }} can ${rule.shortPhrase} without asking now. Change that in Options."

    fun optionsLine(botName: String, rule: AlwaysAllowRule): String =
        "${botName.ifBlank { "Rook" }} can ${rule.actionPhrase}"

    /** Stored as a short JSON array of "tool|scope" strings. Unknown or never kinds are dropped. */
    fun parse(raw: String): List<AlwaysAllowRule> {
        val out = mutableListOf<AlwaysAllowRule>()
        val seen = mutableSetOf<String>()
        try {
            val arr = JSONArray(raw.ifBlank { "[]" })
            for (i in 0 until arr.length()) {
                val line = arr.optString(i, "")
                val cut = line.indexOf('|')
                if (cut <= 0) continue
                val tool = line.substring(0, cut).trim()
                val scope = line.substring(cut + 1).trim()
                if (isNever(tool)) continue
                val rule = when (tool.lowercase(Locale.US)) {
                    "calendar_create", "gcal_create" -> {
                        val calScope = if (tool.equals("gcal_create", true)) "Google Calendar" else scope.ifBlank { "Phone calendar" }
                        if (calScope != "Google Calendar" && calScope != "Phone calendar") null
                        else AlwaysAllowRule(tool.lowercase(Locale.US), calScope, "create calendar events in $calScope", "create calendar events in $calScope")
                    }
                    "read_file", "list_folder" -> {
                        val sc = if (scope.equals("documents", ignoreCase = true)) "Documents" else scope
                        if (sc.isBlank()) null
                        else if (tool.equals("read_file", true)) AlwaysAllowRule("read_file", sc, "read files in $sc", "read $sc")
                        else AlwaysAllowRule("list_folder", sc, "list folders in $sc", "list $sc")
                    }
                    else -> null
                } ?: continue
                if (rule.key !in seen) { seen.add(rule.key); out.add(rule) }
            }
        } catch (e: Exception) { }
        return out
    }

    fun encode(rules: List<AlwaysAllowRule>): String {
        val arr = JSONArray()
        val seen = mutableSetOf<String>()
        for (r in rules) {
            val tool = r.tool.trim().lowercase(Locale.US)
            val scope = r.scope.trim()
            if (r.key in seen || isNever(tool) || scope.isBlank()) continue
            seen.add(r.key); arr.put(tool + "|" + scope)
        }
        return arr.toString()
    }

    fun matches(raw: String, tool: String, action: String = "", target: String = "", argsJson: String = ""): Boolean {
        val offer = offerFor(tool, action, target, argsJson) ?: return false
        return parse(raw).any { it.key == offer.key }
    }

    fun matchesRule(raw: String, offer: AlwaysAllowRule?): Boolean =
        offer != null && parse(raw).any { it.key == offer.key }

    fun addRule(raw: String, rule: AlwaysAllowRule): String = encode(parse(raw) + rule)

    fun removeRule(raw: String, key: String): String = encode(parse(raw).filter { it.key != key })
}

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
    private val alwaysAllowStore: AlwaysAllowStore? = null,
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
        // Piece 78: a remembered narrow rule skips the card for this bot only. Never in Abliterated.
        if (!inc && alwaysAllowStore != null && !neverAuto) {
            val offer = AlwaysAllowRules.offerForRequest(req)
            val raw = try { alwaysAllowStore.alwaysAllowRaw(botId) } catch (e: Exception) { "" }
            if (AlwaysAllowRules.matchesRule(raw, offer)) {
                return ApprovalDecision(true, "Always allowed", true, "Always allowed")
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
