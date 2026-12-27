package com.corbin.pocketagent

import android.content.Context
import java.util.Locale

/** One Auto Review rule. `actionType` is one of ACTION_SEND_EMAIL etc.; `outcome` is approve or deny. */
data class AutoRule(
    val id: Long,
    val name: String,
    val enabled: Boolean,
    val actionType: String,
    val match: String,
    val outcome: String,
    val createdAt: Long = 0L,
    val updatedAt: Long = 0L
)

/** One line in the simple Auto Review run log (last 50 kept). */
data class AutoRunEntry(
    val id: Long,
    val at: Long,
    val rule: String,
    val action: String,
    val outcome: String,
    val source: String = AutoReviewRules.GLOBAL_SOURCE
)

/** Storage contract for rules and the run log. MemoryDb implements it; tests use a fake. */
interface AutoRuleStore {
    fun autoRules(): List<AutoRule>
    fun addAutoRunLog(at: Long, rule: String, action: String, outcome: String): Long
    /** Piece 49: records which Auto Review decided. Old test stores keep the 4-argument method. */
    fun addAutoRunLog(at: Long, source: String, rule: String, action: String, outcome: String): Long =
        addAutoRunLog(at, rule, action, outcome)
    /** Per-bot Auto Review mode: off (default) or reviewer. */
    fun autoReviewMode(botId: Long): String = AutoReviewRules.MODE_OFF
}

/** What the approval gate decided, including the rule name when a rule decided it. */
data class ApprovalDecision(
    val allowed: Boolean,
    val rule: String = "",
    val auto: Boolean = false,
    val source: String = ""
)

/** Pure Auto Review rules: matching, precedence, restricted actions, labels and the step line. */
object AutoReviewRules {
    const val SEND_EMAIL = "send_email"
    const val SEND_SMS = "send_sms"
    const val MCP_WRITE = "mcp_write"
    const val DELETE = "delete"
    const val CLOUD_RUN = "cloud_run"
    const val PUBLIC_PAGE_PUBLISH = "public_page_publish"
    const val PAYMENT = "payment"

    const val APPROVE = "approve"
    const val DENY = "deny"

    const val MAX_NAME = 60
    const val MAX_MATCH = 140
    const val MAX_LOG = 50

    const val OFF_LINE = "Rules: off"
    const val OFF_BODY = "Abliterated mode: no rules and no auto-approval. Everything asks."
    const val NO_RULES_LINE = "No rules yet. With no rules, every action asks as today."

    // Piece 49: per-bot Auto Review that fails closed.
    const val MODE_OFF = "off"
    const val MODE_REVIEWER = "reviewer"
    const val GLOBAL_SOURCE = "Auto Review (global)"
    const val BOT_SOURCE = "Auto Review (this bot)"
    const val REVIEW_TITLE = "Auto Review"
    const val REVIEW_OPTION_OFF = "Off"
    const val REVIEW_OPTION_ON = "Reviewer for this bot"
    const val REVIEW_OFF_HELP = "Off means this bot asks as today. Global Auto Review rules still apply."
    const val REVIEW_ON_HELP = "Low-risk actions from this bot can be approved by the reviewer. Medium and high risk actions still wait for you. If the reviewer model is missing, fails, times out or gives an unclear answer, the action waits for you."
    const val REVIEW_SOURCE_HELP = "Decisions show as Auto Review (global) or Auto Review (this bot) in the run log and the Approval Inbox history."
    const val REVIEW_TIMEOUT_MS = 12_000L
    const val REVIEWER_RULE_NAME = "Reviewer"
    const val REVIEW_APPROVED_LINE = "Auto-approved by Auto Review (this bot)"
    const val REVIEW_DENIED_LINE = "Auto-denied by Auto Review (this bot)"

    fun normalizeMode(value: String?): String = if (value?.trim()?.lowercase(Locale.US) == MODE_REVIEWER) MODE_REVIEWER else MODE_OFF
    fun isReviewer(bot: Bot?): Boolean = normalizeMode(bot?.autoReview) == MODE_REVIEWER
    fun sourceLabel(source: String): String = when (source) {
        BOT_SOURCE -> BOT_SOURCE
        GLOBAL_SOURCE -> GLOBAL_SOURCE
        else -> ""
    }
    /** Only low-risk actions are eligible. Medium and high risk always wait for Corbin. */
    fun reviewerEligible(risk: String): Boolean = risk.trim().lowercase(Locale.US) == "low"
    fun reviewerSystem(): String =
        "You are the Auto Review reviewer for one bot. Decide only whether the listed low-risk action may run without asking Corbin. " +
        "Reply with exactly one word: APPROVE or DENY. If you are unsure, reply DENY."
    fun reviewerPrompt(req: ApprovalRequest): String {
        val detail = req.detail.replace(Regex("\\s+"), " ").trim().take(1200)
        return "Bot: ${req.botName.ifBlank { "Rook" }}\nAction: ${req.action}\nTool: ${req.tool}\nTarget: ${req.target}\nDetail: $detail\nApprove this low-risk action? Reply APPROVE or DENY."
    }
    /** Exact single word only. Anything else is unclear and fails closed (returns empty). */
    fun parseReviewerReply(reply: String?): String {
        val clean = reply?.trim()?.trimEnd('.')?.trim()?.uppercase(Locale.US) ?: return ""
        return when (clean) {
            "APPROVE" -> APPROVE
            "DENY" -> DENY
            else -> ""
        }
    }
    fun reviewerLine(outcome: String): String = if (outcome == APPROVE) REVIEW_APPROVED_LINE else REVIEW_DENIED_LINE

    val ACTION_TYPES: List<Pair<String, String>> = listOf(
        SEND_EMAIL to "Send email",
        SEND_SMS to "Send SMS",
        MCP_WRITE to "MCP write tool",
        DELETE to "Delete",
        CLOUD_RUN to "Cloud run",
        PUBLIC_PAGE_PUBLISH to "Public page publish",
        PAYMENT to "Payment / charge"
    )

    /** These actions can never be auto-approved: rules may only deny them. */
    val DENY_ONLY: Set<String> = setOf(PAYMENT, DELETE, PUBLIC_PAGE_PUBLISH)

    fun actionLabel(type: String): String = ACTION_TYPES.firstOrNull { it.first == type }?.second ?: type
    fun outcomeLabel(outcome: String): String = if (outcome == APPROVE) "Auto-approve" else "Auto-deny"
    fun isRestricted(type: String): Boolean = type in DENY_ONLY
    fun isActionType(type: String): Boolean = ACTION_TYPES.any { it.first == type }

    fun matchHint(type: String): String = when (type) {
        SEND_EMAIL -> "Exact email address (name@example.com) or domain (example.com)"
        SEND_SMS -> "Exact phone number"
        MCP_WRITE -> "Exact MCP tool name or mcp_call:tool_name"
        DELETE -> "Exact tool or action name (for example delete_task)"
        CLOUD_RUN -> "Exact tool or action name (cloud_run)"
        PUBLIC_PAGE_PUBLISH -> "Exact tool or action name (share_page)"
        PAYMENT -> "Exact tool or action name (request_payment, stripe_payment_link, stripe_refund)"
        else -> "Exact tool or action name"
    }

    fun matchSummary(rule: AutoRule): String {
        val m = rule.match.trim()
        return when (rule.actionType) {
            SEND_EMAIL -> if (m.contains("@")) "Exact address: $m" else "Domain: ${m.removePrefix("@")}"
            SEND_SMS -> "Exact number: $m"
            else -> "Tool or action: $m"
        }
    }

    fun validate(
        name: String,
        actionType: String,
        match: String,
        outcome: String,
        existing: List<AutoRule>,
        editingId: Long = -1L
    ): String? {
        val n = name.trim()
        val m = match.trim()
        if (n.isEmpty()) return "A rule needs a name."
        if (n.length > MAX_NAME) return "Keep the rule name to $MAX_NAME letters or less."
        if (!isActionType(actionType)) return "Pick what the rule applies to."
        if (m.isEmpty()) return "A rule needs an exact match."
        if (m.length > MAX_MATCH) return "Keep the match to $MAX_MATCH letters or less."
        if (m.contains('*') || m.contains('?')) return "Exact match only: no * or ? wildcards."
        if (m.any { it.isWhitespace() }) return "Exact match only: no spaces in the match."
        if (outcome != APPROVE && outcome != DENY) return "Pick auto-approve or auto-deny."
        if (outcome == APPROVE && isRestricted(actionType)) {
            return "Payment, delete and public page publish rules can only auto-deny."
        }
        if (existing.any { it.id != editingId && it.name.equals(n, ignoreCase = true) }) {
            return "A rule named $n already exists."
        }
        return null
    }

    fun stepLine(ruleName: String, outcome: String): String =
        (if (outcome == APPROVE) "Auto-approved by rule " else "Auto-denied by rule ") + ruleName.trim()

    fun denyLine(ruleName: String, why: String): String {
        val clean = why.trim()
        return "Denied by rule \"${ruleName.trim()}\"" + (if (clean.isEmpty()) "." else ": $clean")
    }

    fun logOutcome(outcome: String): String = if (outcome == APPROVE) "approved" else "denied"

    /** Maps an approval request tool to one Auto Review action type, or null when no rule type applies. */
    fun actionTypeFor(req: ApprovalRequest): String? {
        val t = req.tool.trim().lowercase(Locale.US)
        return when {
            t == "gmail_send" || t == "mail_send" -> SEND_EMAIL
            t == "send_sms" -> SEND_SMS
            t == "mcp_call" -> MCP_WRITE
            t == "cloud_run" -> CLOUD_RUN
            t == "request_payment" || t.startsWith("stripe_") || t.contains("pay") ||
                t.contains("charge") || t.contains("refund") -> PAYMENT
            t.contains("delete") || t.contains("remove") || t.contains("trash") -> DELETE
            else -> null
        }
    }

    private fun digits(s: String): String = s.filter { it.isDigit() }

    private fun requestTarget(req: ApprovalRequest): String {
        val args = try { org.json.JSONObject(req.argsJson) } catch (e: Exception) { org.json.JSONObject() }
        val raw = args.optString("to", args.optString("recipient", args.optString("number", ""))).trim()
        if (raw.isNotEmpty()) return raw
        val prefix = when (req.tool) {
            "send_sms" -> "Send SMS to "
            else -> "Send email to "
        }
        return if (req.action.startsWith(prefix)) req.action.removePrefix(prefix).trim() else req.action.trim()
    }

    private fun mcpToolName(req: ApprovalRequest): String =
        req.action.removePrefix("Call MCP tool ").substringBefore(" ").trim()

    private fun candidates(req: ApprovalRequest, type: String): List<String> {
        if (type == SEND_EMAIL || type == SEND_SMS) return listOf(requestTarget(req))
        val out = mutableListOf(req.tool, req.action)
        if (type == MCP_WRITE) {
            val name = mcpToolName(req)
            if (name.isNotEmpty()) {
                out.add(name)
                out.add("mcp_call:$name")
            }
        }
        return out
    }

    private fun ruleMatches(rule: AutoRule, type: String, targets: List<String>): Boolean {
        val m = rule.match.trim().lowercase(Locale.US)
        if (m.isEmpty()) return false
        return when (type) {
            SEND_EMAIL -> {
                val target = targets.firstOrNull().orEmpty().trim().lowercase(Locale.US)
                if (!target.contains("@")) return false
                if (m.startsWith("@")) target.substringAfterLast("@") == m.removePrefix("@")
                else if (m.contains("@")) target == m
                else target.substringAfterLast("@") == m
            }
            SEND_SMS -> {
                val target = targets.firstOrNull().orEmpty().trim()
                if (m.contains("@")) target.equals(m, ignoreCase = true)
                else {
                    val td = digits(target)
                    val md = digits(m)
                    td.isNotEmpty() && td == md
                }
            }
            else -> targets.any { it.trim().equals(rule.match.trim(), ignoreCase = true) }
        }
    }

    /** Winning rule: any matching deny wins over any matching approve. Restricted actions never approve. */
    fun evaluate(rules: List<AutoRule>, req: ApprovalRequest): AutoRule? {
        val type = actionTypeFor(req) ?: return null
        val targets = candidates(req, type)
        val hits = rules.filter { it.enabled && it.actionType == type && ruleMatches(it, type, targets) }
            .sortedWith(compareBy<AutoRule> { it.id }.thenBy { it.name.lowercase(Locale.US) })
        hits.firstOrNull { it.outcome == DENY }?.let { return it }
        if (isRestricted(type)) return null
        return hits.firstOrNull { it.outcome == APPROVE }
    }

    /** Public page publishing is not an approval card. Any matching enabled deny rule blocks it; approve rules never apply. */
    fun evaluatePublicPage(rules: List<AutoRule>): AutoRule? {
        val targets = listOf(PUBLIC_PAGE_PUBLISH, "share_page", "publish", "public page publish", "Share page")
        return rules.filter {
            it.enabled && it.actionType == PUBLIC_PAGE_PUBLISH && it.outcome == DENY &&
                targets.any { t -> t.equals(it.match.trim(), ignoreCase = true) }
        }.sortedWith(compareBy<AutoRule> { it.id }.thenBy { it.name.lowercase(Locale.US) }).firstOrNull()
    }
}

/** Pure per-bot notification gate: Abliterated never posts; a bot with Notify me off never posts. */
object BotNotifyRules {
    const val RESULT = "result"
    const val QUESTION = "question"
    const val APPROVAL = "approval"
    val EVENTS = listOf(RESULT, QUESTION, APPROVAL)

    fun shouldNotify(mode: Mode, incognito: Boolean, notifyEnabled: Boolean): Boolean =
        mode == Mode.NORMAL && !incognito && notifyEnabled

    /** Pure event check used by tests and by the live notification paths. */
    fun allowsForTest(event: String, mode: Mode, incognito: Boolean, notifyEnabled: Boolean): Boolean =
        event in EVENTS && shouldNotify(mode, incognito, notifyEnabled)

    /** Reads the Abliterated flag and the bot's Notify me value from storage. */
    fun allows(context: Context, botId: Long): Boolean {
        if (ModePrefs.isAbliterated(context)) return false
        val bot = try { MemoryDb(context).bot(botId) } catch (e: Exception) { null }
        return bot?.notify ?: true
    }

    fun allows(context: Context, botId: Long, event: String): Boolean =
        event in EVENTS && allows(context, botId)
}
