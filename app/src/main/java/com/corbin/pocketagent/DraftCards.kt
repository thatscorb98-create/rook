package com.corbin.pocketagent

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.TimeUnit

/**
 * Piece 81: draft cards on the phone. Same card fields and plain lines as desktop.
 * A card is the only way email, Slack or calendar content leaves Rook: a model's direct
 * send call becomes a waiting card, and only Corbin's Send tap runs the real action.
 */
data class DraftCard(
    val id: String,
    val botId: Long = 1L,
    val sessionId: Long = 0L,
    val kind: String,
    val status: String = DraftCards.STATUS_DRAFT,
    val target: String = "",
    val subject: String = "",
    val body: String = "",
    val actionJson: String = "{}",
    val receipt: String = "",
    val hint: String = "",
    val raw: String = "",
    val createdAt: Long = 0L,
    val updatedAt: Long = 0L,
    val channelId: Long = ChannelRules.DEFAULT_ID
)

object DraftCards {
    const val KIND_EMAIL = "email"
    const val KIND_SLACK = "slack"
    const val KIND_CALENDAR = "calendar"
    const val KIND_SECRET = "secret"

    const val STATUS_DRAFT = "draft"
    const val STATUS_SENT = "sent"
    const val STATUS_DISCARDED = "discarded"
    const val STATUS_SAVED = "saved"
    const val STATUS_ERROR = "error"

    const val WAITING_LINE = "Draft card is waiting for your tap. Nothing was sent yet."
    const val SECRET_WAITING_LINE = "Secret card is waiting for your tap. Nothing was saved yet."
    const val DISCARD_LINE = "Discarded. Nothing was sent."
    const val SECRET_INSTRUCTION = "Type the value below. It is saved in Vault and never shown in chat."
    const val SECRET_EMPTY_LINE = "Enter a value first."
    const val SECRET_SAVE_FAIL = "Could not save that value. Try again."

    val OUTBOUND_TOOLS = setOf(
        "gmail_send", "mail_send", "gmail_draft",
        "slack_send", "slack_reply", "slack_dm",
        "calendar_create", "gcal_create"
    )

    private val SECRET_WORDS = Regex("(?i)\\b(password|passcode|api[ -]?key|signing key|private key|access token|secret|token|key)\\b")

    fun isOutboundTool(name: String): Boolean = name.trim().lowercase(Locale.US) in OUTBOUND_TOOLS

    /** Plain validation before a card is made. Invalid tool args never create a waiting card. */
    fun validationError(tool: String, args: JSONObject): String? {
        val name = tool.trim().lowercase(Locale.US)
        return when (name) {
            "gmail_send", "mail_send", "gmail_draft" -> {
                val to = args.optString("to", "").trim()
                val subject = args.optString("subject", "").trim()
                val body = args.optString("body", args.optString("text", "")).trim()
                GmailRules.validateDraft(to, subject, body)
            }
            "slack_send", "slack_reply", "slack_dm" -> {
                val text = args.optString("text", args.optString("message", "")).trim()
                if (name == "slack_dm") {
                    if (args.optString("person", args.optString("to", "")).trim().isEmpty()) "slack_dm needs the person's name."
                    else if (text.isEmpty()) "slack_dm needs the message text."
                    else null
                } else if (args.optString("channel", "").trim().isEmpty()) "$name needs a channel."
                else if (name == "slack_reply" && args.optString("ts", "").trim().isEmpty()) "slack_reply needs the thread timestamp (ts) from the message."
                else if (text.isEmpty()) "$name needs the message text."
                else null
            }
            "calendar_create", "gcal_create" -> {
                val title = args.optString("title", "").trim()
                val start = args.optString("start", "")
                val end = args.optString("end", "")
                CalendarRules.validate(title, CalendarRules.parseDateTime(start), CalendarRules.parseDateTime(end), start, end)
            }
            else -> null
        }
    }

    /** True when a model asks Corbin for a password or key. Plain choices and signs are not secrets. */
    fun isSecretCall(name: String, args: JSONObject): Boolean {
        if (name.trim().equals("ask_secret", true)) return true
        if (!name.trim().equals("ask", true)) return false
        val q = args.optString("text", args.optString("question", args.optString("prompt", ""))).trim()
        return q.isNotBlank() && SECRET_WORDS.containsMatchIn(q)
    }

    fun kindLabel(kind: String): String = when (kind) {
        KIND_EMAIL -> "Email draft"
        KIND_SLACK -> "Slack message"
        KIND_CALENDAR -> "Calendar event"
        KIND_SECRET -> "Secret"
        else -> "Draft"
    }

    fun newId(now: Long, seq: Int): String = "draft-$now-$seq"

    /** Builds a waiting card from a model's outbound tool call. Never executes the tool. */
    fun fromToolCall(
        id: String,
        botId: Long,
        sessionId: Long,
        tool: String,
        args: JSONObject,
        now: Long,
        raw: String = ""
    ): DraftCard? {
        val name = tool.trim().lowercase(Locale.US)
        if (name !in OUTBOUND_TOOLS) return null
        val action = JSONObject().put("tool", name).put("args", JSONObject(args.toString()))
        return when (name) {
            "gmail_send", "mail_send", "gmail_draft" -> {
                val to = args.optString("to", "").trim()
                val subject = args.optString("subject", "").trim()
                val body = args.optString("body", args.optString("text", "")).trim()
                DraftCard(
                    id = id, botId = botId, sessionId = sessionId, kind = KIND_EMAIL,
                    status = STATUS_DRAFT, target = to, subject = subject, body = body,
                    actionJson = action.toString(), raw = raw, createdAt = now, updatedAt = now
                )
            }
            "slack_send", "slack_reply", "slack_dm" -> {
                val text = args.optString("text", args.optString("message", "")).trim()
                val target = when (name) {
                    "slack_dm" -> "DM to " + args.optString("person", args.optString("to", "")).trim()
                    "slack_reply" -> {
                        val ch = args.optString("channel", "").trim().trimStart('#')
                        "#$ch thread"
                    }
                    else -> {
                        val ch = args.optString("channel", "").trim()
                        if (ch.startsWith("#")) ch else "#$ch"
                    }
                }
                DraftCard(
                    id = id, botId = botId, sessionId = sessionId, kind = KIND_SLACK,
                    status = STATUS_DRAFT, target = target, subject = "", body = text,
                    actionJson = action.toString(), raw = raw, createdAt = now, updatedAt = now
                )
            }
            "calendar_create", "gcal_create" -> {
                val title = args.optString("title", "").trim()
                val start = args.optString("start", "").trim()
                val end = args.optString("end", "").trim()
                val location = args.optString("location", "").trim()
                val description = args.optString("description", "").trim()
                val timeLine = when {
                    start.isNotBlank() && end.isNotBlank() -> "$start to $end"
                    start.isNotBlank() -> start
                    else -> ""
                }
                val body = when {
                    description.isNotBlank() -> if (location.isNotBlank()) "$description\nLocation: $location" else description
                    location.isNotBlank() -> "Location: $location"
                    else -> title
                }
                DraftCard(
                    id = id, botId = botId, sessionId = sessionId, kind = KIND_CALENDAR,
                    status = STATUS_DRAFT, target = timeLine, subject = title, body = body,
                    actionJson = action.toString(), raw = raw, createdAt = now, updatedAt = now
                )
            }
            else -> null
        }
    }

    /** Builds a locked secret card. The card never contains the secret value. */
    fun secretFromCall(
        id: String,
        botId: Long,
        sessionId: Long,
        tool: String,
        args: JSONObject,
        now: Long,
        raw: String = ""
    ): DraftCard {
        val name = tool.trim().lowercase(Locale.US)
        val question = if (name == "ask_secret") "" else args.optString("text", args.optString("question", "")).trim()
        val label = args.optString("label", args.optString("name", args.optString("what", "")))
            .trim().ifBlank { if (question.isNotBlank()) question.take(80) else "Secret value" }
        val site = args.optString("site", args.optString("service", "")).trim().ifBlank { label }
        val username = args.optString("username", args.optString("email", "")).trim()
        val kind = args.optString("kind", "").trim().lowercase(Locale.US).ifBlank {
            if (label.lowercase(Locale.US).let { it.contains("key") || it.contains("token") }) "key" else "login"
        }
        val argsOut = JSONObject().apply {
            put("label", label); put("site", site); put("username", username); put("kind", if (kind == "key") "key" else "login")
        }
        val action = JSONObject().put("tool", "ask_secret").put("args", argsOut)
        return DraftCard(
            id = id, botId = botId, sessionId = sessionId, kind = KIND_SECRET,
            status = STATUS_DRAFT, target = site, subject = label, body = SECRET_INSTRUCTION,
            actionJson = action.toString(), raw = raw, createdAt = now, updatedAt = now
        )
    }

    fun edit(card: DraftCard, newBody: String, now: Long): DraftCard {
        if (card.status != STATUS_DRAFT && card.status != STATUS_ERROR) return card
        return card.copy(body = newBody, status = STATUS_DRAFT, receipt = "", updatedAt = now)
    }

    fun discard(card: DraftCard, now: Long): DraftCard {
        if (card.status == STATUS_SENT || card.status == STATUS_DISCARDED || card.status == STATUS_SAVED) return card
        return card.copy(status = STATUS_DISCARDED, receipt = DISCARD_LINE, updatedAt = now)
    }

    fun timeLabel(at: Long): String = SimpleDateFormat("h:mm a", Locale.US).format(Date(at))

    /** Plain receipt line after Send. No JSON, markers or raw tool output. */
    fun receipt(card: DraftCard, at: Long): String = when (card.kind) {
        KIND_EMAIL, KIND_SLACK -> "sent to ${card.target} at ${timeLabel(at)}"
        KIND_CALENDAR -> "added ${card.target} at ${timeLabel(at)}"
        else -> "done at ${timeLabel(at)}"
    }

    fun withSent(card: DraftCard, at: Long): DraftCard =
        card.copy(status = STATUS_SENT, receipt = receipt(card, at), updatedAt = at)

    fun withError(card: DraftCard, errorText: String, at: Long): DraftCard =
        card.copy(status = STATUS_ERROR, receipt = plainError(errorText), updatedAt = at)

    /** Real error in plain words: strips markers, stack traces and JSON containers. */
    fun plainError(raw: String): String {
        var text = raw.trim().replace(Regex("(?i)^error:\\s*"), "")
        if (text.isEmpty()) return "That did not work. Try again."
        try {
            if (text.startsWith("{")) {
                val o = JSONObject(text)
                val err = o.opt("error")
                text = when (err) {
                    is JSONObject -> err.optString("message", err.optString("code", text))
                    is String -> err
                    else -> o.optString("message", text)
                }
            }
        } catch (e: Exception) { }
        text = text.lineSequence().map { it.trim() }.firstOrNull { it.isNotEmpty() }.orEmpty()
        text = text.replace(Regex("(?i)^error:\\s*"), "")
            .replace(Regex("\\s*\\{.*$"), "")
            .replace(Regex("\\s+"), " ")
            .trim()
        if (text.isEmpty() || text.startsWith("<")) return "That did not work. Try again."
        return text.take(220)
    }

    fun secretHint(value: String): String {
        val clean = value.trim()
        if (clean.isEmpty()) return ""
        return "ends in " + clean.takeLast(4)
    }

    /** Saves a secret through the injected Vault saver and keeps only the masked hint on the card. */
    fun saveSecret(card: DraftCard, value: String, now: Long, saver: (DraftCard, String) -> Boolean): DraftCard {
        val clean = value.trim()
        if (clean.isEmpty()) return card.copy(status = STATUS_ERROR, receipt = SECRET_EMPTY_LINE, updatedAt = now)
        val ok = try { saver(card, clean) } catch (e: Exception) { false }
        if (!ok) return card.copy(status = STATUS_ERROR, receipt = SECRET_SAVE_FAIL, updatedAt = now)
        val hint = secretHint(clean)
        return card.copy(
            status = STATUS_SAVED,
            hint = hint,
            receipt = "Saved. It ${hint}.",
            updatedAt = now
        )
    }

    fun toJson(card: DraftCard): JSONObject = JSONObject().apply {
        put("id", card.id); put("botId", card.botId); put("sessionId", card.sessionId)
        put("kind", card.kind); put("status", card.status); put("target", card.target)
        put("subject", card.subject); put("body", card.body); put("actionJson", card.actionJson)
        put("receipt", card.receipt); put("hint", card.hint); put("raw", card.raw)
        put("createdAt", card.createdAt); put("updatedAt", card.updatedAt)
    }

    fun fromJson(o: JSONObject): DraftCard = DraftCard(
        id = o.optString("id"),
        botId = o.optLong("botId", 1L),
        sessionId = o.optLong("sessionId", 0L),
        kind = o.optString("kind", KIND_EMAIL),
        status = o.optString("status", STATUS_DRAFT),
        target = o.optString("target", ""),
        subject = o.optString("subject", ""),
        body = o.optString("body", ""),
        actionJson = o.optString("actionJson", "{}"),
        receipt = o.optString("receipt", ""),
        hint = o.optString("hint", ""),
        raw = o.optString("raw", ""),
        createdAt = o.optLong("createdAt", 0L),
        updatedAt = o.optLong("updatedAt", 0L)
    )

    fun fromJsonString(raw: String): DraftCard? = try {
        fromJson(JSONObject(raw))
    } catch (e: Exception) { null }
}

/** Runs the real send for a card, only from the UI Send tap. */
class DraftCardSender(
    private val gmailOps: GmailOps = RealGmailOps,
    private val calendarOps: CalendarOps = RealCalendarOps,
    private val slackRunner: (suspend (String, JSONObject) -> ToolResult)? = null,
    private val mockSender: (suspend (DraftCard) -> String)? = null,
    private val secretSaver: (suspend (DraftCard, String) -> Boolean)? = null,
    private val clock: () -> Long = { System.currentTimeMillis() }
) {
    private fun action(card: DraftCard): Pair<String, JSONObject> {
        return try {
            val o = JSONObject(card.actionJson)
            val tool = o.optString("tool", "")
            val args = o.optJSONObject("args") ?: JSONObject()
            tool to args
        } catch (e: Exception) { "" to JSONObject() }
    }

    private fun isFailure(line: String): Boolean {
        val t = line.trim()
        return t.startsWith("Error", true) || t.startsWith("Denied", true) || t.startsWith("Not sent", true)
    }

    /** Never sends a discarded, saved or already sent card. Errors can retry. */
    suspend fun send(card: DraftCard): DraftCard {
        val now = clock()
        if (card.status != DraftCards.STATUS_DRAFT && card.status != DraftCards.STATUS_ERROR) return card
        if (card.kind == DraftCards.KIND_SECRET) return card
        val line = try {
            if (mockSender != null) {
                mockSender.invoke(card)
            } else {
                val (tool, args) = action(card)
                when (card.kind) {
                    DraftCards.KIND_EMAIL -> gmailOps.sendFor("", card.target, card.subject, card.body)
                    DraftCards.KIND_SLACK -> runSlack(tool, args)
                    DraftCards.KIND_CALENDAR -> runCalendar(tool, args, card)
                    else -> "Error: unknown draft kind."
                }
            }
        } catch (e: Exception) {
            "Error: " + (e.message ?: "that did not work.")
        }
        return if (isFailure(line)) DraftCards.withError(card, line, now)
        else DraftCards.withSent(card, now)
    }

    private suspend fun runSlack(tool: String, args: JSONObject): String {
        val t = tool.ifBlank { "slack_send" }
        val r = if (slackRunner != null) slackRunner.invoke(t, args) else try {
            ConnectionsRuntime.service().runTool(t, args, { true }, false)
        } catch (e: Exception) {
            ToolResult("Error: Slack is not connected.", false)
        }
        return if (r.ok) r.text else "Error: " + r.text.removePrefix("Error:").trim()
    }

    private suspend fun runCalendar(tool: String, args: JSONObject, card: DraftCard): String {
        val title = args.optString("title", card.subject).trim()
        val startRaw = args.optString("start", "").trim()
        val endRaw = args.optString("end", "").trim()
        val startMs = CalendarRules.parseDateTime(startRaw)
        val endMs = CalendarRules.parseDateTime(endRaw)
        val err = CalendarRules.validate(title, startMs, endMs, startRaw, endRaw)
        if (err != null) return "Error: $err"
        val location = args.optString("location", "").trim()
        val originalDesc = args.optString("description", "").trim()
        val originalBody = when {
            originalDesc.isNotBlank() -> if (location.isNotBlank()) "$originalDesc\nLocation: $location" else originalDesc
            location.isNotBlank() -> "Location: $location"
            else -> title
        }
        // If the body was edited on the card, the edited words are what get sent.
        val description = if (card.body != originalBody) card.body else originalDesc
        return if (tool == "gcal_create") {
            calendarOps.googleCreate(title, startMs!!, endMs!!, location, description)
        } else {
            calendarOps.phoneCreate(title, startMs!!, endMs!!, location, description)
        }
    }

    /** Saves the secret value through the Vault callback; the card keeps only the hint. */
    suspend fun saveSecret(card: DraftCard, value: String): DraftCard {
        val now = clock()
        if (card.kind != DraftCards.KIND_SECRET) return card
        val saver: suspend (DraftCard, String) -> Boolean = secretSaver ?: { c, secret ->
            val ctx = JobApp.context
            if (ctx == null) false else {
                try {
                    val (_, args) = action(c)
                    val site = c.target.trim().ifBlank { "Secret" }
                    val username = args.optString("username", "")
                    val kind = args.optString("kind", "login")
                    VaultStore(MemoryDb(ctx.applicationContext)).addEntry(
                        name = c.subject.trim().ifBlank { site },
                        site = site, url = "", username = username, secret = secret,
                        note = "Saved from chat card", at = now, botId = c.botId,
                        kind = if (kind == "key") "key" else "login"
                    )
                    true
                } catch (e: Exception) { false }
            }
        }
        val ok = if (value.trim().isEmpty()) true else try { saver(card, value.trim()) } catch (e: Exception) { false }
        return if (value.trim().isEmpty()) card.copy(status = DraftCards.STATUS_ERROR, receipt = DraftCards.SECRET_EMPTY_LINE, updatedAt = now)
        else if (!ok) card.copy(status = DraftCards.STATUS_ERROR, receipt = DraftCards.SECRET_SAVE_FAIL, updatedAt = now)
        else {
            val hint = DraftCards.secretHint(value)
            card.copy(status = DraftCards.STATUS_SAVED, hint = hint, receipt = "Saved. It $hint.", updatedAt = now)
        }
    }
}

/** Proof-only sender: posts the card to the local scripted server. Never used with a live key. */
class MockDraftSender(private val baseUrl: String, private val clock: () -> Long = { System.currentTimeMillis() }) {
    private val http = OkHttpClient.Builder().connectTimeout(10, TimeUnit.SECONDS).readTimeout(20, TimeUnit.SECONDS).build()

    suspend fun send(card: DraftCard): String = withContext(Dispatchers.IO) {
        try {
            val url = baseUrl.trim().trimEnd('/') + "/draft-send"
            val payload = JSONObject().apply {
                put("id", card.id); put("kind", card.kind); put("target", card.target)
                put("subject", card.subject); put("body", card.body); put("actionJson", card.actionJson)
            }
            val req = Request.Builder().url(url)
                .post(payload.toString().toRequestBody("application/json".toMediaType())).build()
            http.newCall(req).execute().use { res ->
                val text = res.body?.string().orEmpty()
                val o = try { JSONObject(text) } catch (e: Exception) { JSONObject() }
                if (res.isSuccessful && o.optBoolean("ok", false)) "Sent" else "Error: " + (o.optString("error", "the local proof server did not accept it."))
            }
        } catch (e: Exception) {
            "Error: the local proof server could not be reached."
        }
    }
}
