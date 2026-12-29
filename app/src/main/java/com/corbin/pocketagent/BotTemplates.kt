package com.corbin.pocketagent

import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/** Piece 48: ready-made bot templates, duplicate, pause and .rookbot export/import. */
data class BotTemplate(
    val key: String,
    val label: String,
    val job: String,
    val instructions: String,
    val color: String,
    val model: String,
    val denyApps: List<String> = emptyList(),
    val denyVault: List<String> = emptyList(),
    val denyTools: List<String> = emptyList(),
    val notify: Boolean = true
)

object BotTemplates {
    const val FORMAT = "rook-bot"
    const val VERSION = 1
    const val EXTENSION = ".rookbot"
    const val MAX_INSTRUCTIONS = 2000
    const val NO_SECRETS_LINE = "No keys, no chats, no memory and no Vault values are in the file."

    private val PHONE_AND_SEND = listOf(
        "send_sms", "gmail_send", "mail_send", "request_payment", "stripe_payment_link", "stripe_refund",
        "read_screen", "tap_text", "tap_xy", "swipe", "open_app", "back", "home", "recents"
    )

    val ALL: List<BotTemplate> = listOf(
        BotTemplate(
            key = "blank", label = "Blank", job = "", instructions = "", color = "blue", model = "",
            denyApps = emptyList(), denyVault = emptyList(), denyTools = emptyList()
        ),
        BotTemplate(
            key = "researcher", label = "Researcher", job = "Finds facts and real sources",
            instructions = "Research questions carefully. Search for real sources and open the pages. Quote exact facts and links. Say clearly what is confirmed and what is a guess. Never invent a source, number or date. Save useful findings when asked.",
            color = "violet", model = "gemini", denyTools = PHONE_AND_SEND
        ),
        BotTemplate(
            key = "writer", label = "Writer", job = "Writes clear drafts and edits",
            instructions = "Write clear, short drafts in Corbin's voice. Ask for the audience and goal if they are missing. Keep sentences plain and show the full draft. Never send anything without approval.",
            color = "amber", model = "gemini", denyApps = listOf("calendar", "contacts"), denyTools = PHONE_AND_SEND
        ),
        BotTemplate(
            key = "coder", label = "Coder", job = "Writes and checks code",
            instructions = "Write working code and explain each change briefly. Read the real files first when they exist. Prefer small, checked changes. Never invent commands or results. Do not push, deploy or delete anything without approval.",
            color = "teal", model = "nvidia", denyTools = PHONE_AND_SEND
        ),
        BotTemplate(
            key = "planner", label = "Planner", job = "Turns goals into short plans",
            instructions = "Turn a goal into a short step-by-step plan with dates when needed. Name the next real action and keep the plan plain. Do not claim a step is done until a tool confirms it.",
            color = "blue", model = "gemini", denyTools = PHONE_AND_SEND
        ),
        BotTemplate(
            key = "errand", label = "Errand runner", job = "Handles everyday errands and reminders",
            instructions = "Handle everyday errands: calendar events, reminders, messages and web tasks. Check the exact details before sending or paying. Use tools to do the work and report what really happened. Nothing is sent or paid without approval.",
            color = "green", model = "gemini", denyTools = listOf("stripe_refund", "request_payment", "stripe_payment_link", "mail_send")
        )
    )

    fun byKey(key: String): BotTemplate = ALL.firstOrNull { it.key == key } ?: ALL.first()

    fun uniqueCopyName(sourceName: String, existing: List<Bot>): String {
        val base = sourceName.trim().ifBlank { "Bot" }
        val lower = existing.map { it.name.trim().lowercase(Locale.US) }.toSet()
        fun fit(suffix: String): String {
            val room = (BotRules.MAX_NAME - suffix.length).coerceAtLeast(1)
            return base.take(room).trimEnd() + suffix
        }
        var n = 1
        while (true) {
            val suffix = if (n == 1) " copy" else " copy $n"
            val name = fit(suffix)
            if (name.lowercase(Locale.US) !in lower) return name
            n++
        }
    }

    /** A copy keeps settings, permissions and instructions only. It has no id until saved, and no chats or memory are copied. */
    fun duplicate(source: Bot, existing: List<Bot>, now: Long = System.currentTimeMillis()): Bot = Bot(
        id = 0L,
        name = uniqueCopyName(source.name, existing),
        job = source.job,
        color = source.color,
        archived = false,
        createdAt = now,
        notify = source.notify,
        lead = false,
        model = source.model,
        denyApps = source.denyApps,
        denyVault = source.denyVault,
        denyTools = source.denyTools,
        instructions = source.instructions,
        paused = false,
        autoReview = AutoReviewRules.normalizeMode(source.autoReview),
        followUpAutoSend = source.followUpAutoSend,
        peerOpen = source.peerOpen
    )

    fun exportFileName(name: String): String {
        val clean = name.trim().replace(Regex("[^A-Za-z0-9._-]+"), "-").trim('-', '.', '_').ifBlank { "bot" }
        return clean.take(60) + EXTENSION
    }

    /** Writes one bot's settings, permissions and instructions. Never keys, chats, memory or Vault values. */
    fun exportJson(bot: Bot): String {
        val perms = JSONObject().apply {
            put("denyApps", JSONArray(BotPermissions.parseDeny(bot.denyApps).sorted()))
            put("denyVault", JSONArray(BotPermissions.parseDeny(bot.denyVault).sorted()))
            put("denyTools", JSONArray(BotPermissions.parseDeny(bot.denyTools).sorted()))
        }
        return JSONObject().apply {
            put("format", FORMAT)
            put("version", VERSION)
            put("name", bot.name)
            put("job", bot.job)
            put("instructions", bot.instructions)
            put("color", bot.color)
            put("model", bot.model)
            put("notify", bot.notify)
            put("lead", bot.lead)
            put("paused", bot.paused)
            put("autoReview", AutoReviewRules.normalizeMode(bot.autoReview))
            put("followUpAutoSend", bot.followUpAutoSend)
            put("peerOpen", bot.peerOpen)
            put("permissions", perms)
        }.toString(2)
    }

    data class ImportResult(val bot: Bot? = null, val error: String = "")

    fun importBot(text: String, existing: List<Bot>, now: Long = System.currentTimeMillis()): ImportResult {
        val o = try { JSONObject(text) } catch (e: Exception) { return ImportResult(error = "That file is not a valid .rookbot file.") }
        if (o.optString("format") != FORMAT) return ImportResult(error = "That file is not a Rook bot file.")
        if (o.optInt("version", 0) != VERSION) return ImportResult(error = "That .rookbot file uses a version this app does not read.")
        val rawName = o.optString("name").trim()
        if (rawName.isEmpty()) return ImportResult(error = "A bot needs a name.")
        val name = if (existing.any { it.name.equals(rawName, ignoreCase = true) }) uniqueCopyName(rawName, existing) else rawName
        val job = o.optString("job").trim()
        val instructions = o.optString("instructions").trim()
        if (instructions.length > MAX_INSTRUCTIONS) return ImportResult(error = "Keep the instructions to $MAX_INSTRUCTIONS letters or less.")
        val err = BotRules.validate(name, job, existing, -1L)
        if (err != null) return ImportResult(error = err)
        val color = o.optString("color").lowercase(Locale.US).let { if (it in BotColors.keys) it else "blue" }
        val p = o.optJSONObject("permissions") ?: JSONObject()
        fun deny(key: String): String {
            val v = p.opt(key) ?: return ""
            return when (v) {
                is JSONArray -> BotPermissions.encodeDeny((0 until v.length()).map { v.optString(it).trim() })
                is String -> BotPermissions.encodeDeny(BotPermissions.parseDeny(v))
                else -> ""
            }
        }
        val bot = Bot(
            id = 0L,
            name = name,
            job = job,
            color = color,
            archived = false,
            createdAt = now,
            notify = o.optBoolean("notify", true),
            lead = false,
            model = o.optString("model").trim(),
            denyApps = deny("denyApps"),
            denyVault = deny("denyVault"),
            denyTools = deny("denyTools"),
            instructions = instructions,
            paused = o.optBoolean("paused", false),
            autoReview = AutoReviewRules.normalizeMode(o.optString("autoReview", "off")),
            followUpAutoSend = o.optBoolean("followUpAutoSend", false),
            peerOpen = o.optBoolean("peerOpen", true)
        )
        return ImportResult(bot = bot)
    }

    fun exportLine(botName: String, fileName: String): String =
        "Exported $botName to $fileName. $NO_SECRETS_LINE"

    fun importedLine(bot: Bot): String =
        "Imported ${bot.name}. $NO_SECRETS_LINE"
}

/** Piece 48: pause is a bot field; paused bots do not start runs. */
object BotPauseRules {
    const val CHAT_LINE = "This bot is paused."
    const val PAUSE = "Pause bot"
    const val RESUME = "Resume"
    const val TAG = "Paused"
    const val LINE = "Paused. Its schedules, triggers, workflows and lead check-ins do not start until you resume it."
    const val BLOCKED = "is paused. Nothing started."

    fun isPaused(bots: List<Bot>, botId: Long): Boolean = bots.firstOrNull { it.id == botId }?.paused == true

    fun blockedLine(name: String): String = "$name $BLOCKED"

    fun pauseLine(name: String): String = "Paused $name. Its automations will not start until you resume it."

    fun resumeLine(name: String): String = "Resumed $name. Its automations can start again."
}
