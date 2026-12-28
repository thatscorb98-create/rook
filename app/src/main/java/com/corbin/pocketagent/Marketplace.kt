package com.corbin.pocketagent

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Locale

/** Piece 71: portable bot and team packs shared with desktop marketplace.js. */
data class PackSkill(val name: String, val whenToUse: String, val steps: String)

data class PackRoutine(
    val name: String,
    val what: String,
    val trigger: String,
    val everyMinutes: Long = 0,
    val atHour: Int = 9,
    val atMinute: Int = 0,
    val enabled: Boolean = true,
    val filter: String = "",
    val watchUrl: String = "",
    val watchNeedle: String = ""
)

data class PackBot(
    val name: String,
    val purpose: String,
    val color: String,
    val prompt: String,
    val model: String,
    val allowedTools: List<String>,
    val skills: List<PackSkill> = emptyList(),
    val routines: List<PackRoutine> = emptyList()
)

data class PreviewBot(
    val name: String,
    val originalName: String,
    val kind: String,
    val purpose: String,
    val color: String,
    val model: String,
    val allowedTools: List<String> = emptyList(),
    val skills: List<PackSkill> = emptyList(),
    val routines: List<PackRoutine> = emptyList(),
    val bots: List<PreviewBot> = emptyList(),
    val handoff: String = ""
) {
    val toolsLine: String get() = MarketplaceRules.toolsLine(allowedTools)
    val skillNames: List<String> get() = skills.map { it.name }
    val routineNames: List<String> get() = routines.map { it.name }
    val botNames: List<String> get() = bots.map { it.name }
}

data class PackResult(
    val ok: Boolean,
    val kind: String = "",
    val teamName: String = "",
    val handoff: String = "",
    val bots: List<PackBot> = emptyList(),
    val preview: PreviewBot? = null,
    val error: String = "",
    val field: String = "",
    val refused: Boolean = false,
    val settings: JSONObject? = null
)

data class ExportPackResult(
    val ok: Boolean,
    val text: String = "",
    val fileName: String = "",
    val error: String = "",
    val field: String = "",
    val refused: Boolean = false
)

data class TeamPackMember(val bot: Bot, val skills: List<Skill>, val routines: List<Routine>)

data class GalleryBot(
    val key: String,
    val label: String,
    val purpose: String,
    val color: String,
    val prompt: String,
    val model: String,
    val allowedTools: List<String>,
    val skills: List<PackSkill>,
    val routines: List<PackRoutine> = emptyList()
)

object MarketplaceRules {
    const val FORMAT = "rook-pack"
    const val LEGACY_FORMAT = "rook-bot"
    const val VERSION = 1
    const val EXTENSION = ".rookpack"
    const val OLD_EXTENSION = ".rookbot"
    const val MIN_TEAM = 2
    const val MAX_TEAM = 6
    const val MAX_PROMPT = 2000
    const val MAX_SKILL_NAME = 60
    const val MAX_SKILL_WHEN = 300
    const val MAX_SKILL_STEPS = 4000
    const val MAX_TEAM_NAME = 80
    const val MAX_HANDOFF = 1000
    const val NO_SECRETS_LINE = "No keys, no memory, no chats, no files and no Vault entries are in this pack."
    const val NO_LINK_LINE = "No share link service is built in Rook, so the pack file is the handoff."
    const val ABLITERATED_LINE = "Marketplace: off"
    const val ABLITERATED_BODY = "Abliterated mode never saves or imports packs."

    val TRIGGERS = listOf("MINUTES", "HOURLY", "DAILY", "WEEKDAYS", "GMAIL", "WATCH")

    private val RESOURCE_TOOLS = listOf("web_search", "open_url", "read_page", "make_file", "write_file", "remember", "recall", "create_task", "list_tasks")
    private val NOTE_TOOLS = listOf("make_file", "write_file", "remember", "recall", "create_task", "list_tasks", "web_search", "open_url", "read_page")

    val GALLERY: List<GalleryBot> = listOf(
        GalleryBot(
            "researcher", "Researcher", "Finds facts and real sources", "violet",
            "Research questions carefully. Search for real sources and open the pages. Quote exact facts and links. Say clearly what is confirmed and what is a guess. Never invent a source, number or date. Save useful findings when asked.",
            "gemini", RESOURCE_TOOLS + listOf("read_image", "extract_text"),
            listOf(
                PackSkill("Source check", "Before trusting a claim from a web page", "1. Open the real page.\n2. Quote the exact fact and link.\n3. Mark anything not confirmed on the page as a guess."),
                PackSkill("Research brief", "When Corbin asks for a research summary", "1. List the question.\n2. List confirmed facts with links.\n3. List open questions and the next step.")
            )
        ),
        GalleryBot(
            "writer", "Writer", "Writes clear drafts and edits", "amber",
            "Write clear, short drafts in Corbin's voice. Ask for the audience and goal if they are missing. Keep sentences plain and show the full draft. Never send anything without approval.",
            "gemini", NOTE_TOOLS,
            listOf(
                PackSkill("Short draft", "When Corbin needs a first draft", "1. Confirm the audience and goal.\n2. Write a short draft.\n3. List what still needs Corbin's decision."),
                PackSkill("Tight edit", "When Corbin asks to shorten or clean up text", "1. Keep the meaning.\n2. Cut filler and repeated words.\n3. Show the edited text in full.")
            )
        ),
        GalleryBot(
            "money-tracker", "Money tracker", "Tracks spending and reviews the week", "green",
            "Track spending and income from the sheets and notes Corbin shares. Show exact amounts, dates and totals only from real rows. Never guess a number and never move money. List what is missing before giving a total.",
            "gemini", listOf("read_sheet", "summarize_sheet") + NOTE_TOOLS,
            listOf(
                PackSkill("Spending check", "When Corbin asks where money went", "1. Read the real sheet or notes.\n2. List each amount with date and merchant.\n3. Give the exact total and name anything missing."),
                PackSkill("Weekly money review", "At the weekly review", "1. Compare this week with the last saved week.\n2. Name the top three changes.\n3. Suggest one small next step without moving money.")
            ),
            listOf(PackRoutine("Weekly money review", "Review this week's spending from saved sheets and notes and list the top three changes.", "WEEKDAYS", 0, 17, 0, true))
        ),
        GalleryBot(
            "lead-finder", "Lead finder", "Finds local leads and keeps notes honest", "teal",
            "Find local businesses that match Corbin's service and area. Open the real pages and quote only what is shown. Save a lead only with a real business name and source link. Never invent contact details or reviews.",
            "gemini", listOf("web_search", "open_url", "read_page", "lrw_save_lead", "lrw_note") + NOTE_TOOLS,
            listOf(
                PackSkill("Qualify a lead", "Before saving a lead", "1. Open the business page.\n2. Check the service area and what they offer.\n3. Save only the real name, page and one reason it fits."),
                PackSkill("Lead list", "When Corbin asks for a short lead list", "1. Pick at most five real businesses.\n2. Give one source link for each.\n3. Say plainly if a detail was not shown.")
            )
        ),
        GalleryBot(
            "meeting-notes", "Meeting notes", "Turns meeting notes into decisions and next steps", "blue",
            "Turn meeting notes Corbin pastes in into decisions, owners and next steps. Do not invent a decision or an owner. Keep names and dates exactly as written. Ask for the missing notes if there are none.",
            "gemini", NOTE_TOOLS,
            listOf(
                PackSkill("Meeting summary", "After a meeting when Corbin shares notes", "1. List decisions exactly as written.\n2. List owners and next steps.\n3. Mark anything missing as not stated."),
                PackSkill("Follow-up list", "When Corbin needs tasks from a meeting", "1. Make one short task per real next step.\n2. Include the owner and date only when written.\n3. Ask before creating tasks if the notes are unclear.")
            )
        ),
        GalleryBot(
            "code-helper", "Code helper", "Writes and checks code changes", "teal",
            "Write working code and explain each change briefly. Read the real files first when they exist. Prefer small, checked changes. Never invent commands or results. Do not push, deploy or delete anything without approval.",
            "nvidia", listOf("list_files", "write_file", "make_file", "github_list_repos", "github_read_file", "github_list_issues", "github_read_issue", "github_read_pull") + NOTE_TOOLS,
            listOf(
                PackSkill("Check a change", "Before saying a code change works", "1. Read the changed files.\n2. Run the smallest real check.\n3. Report exactly what passed and what could not be checked."),
                PackSkill("Small fix", "When Corbin reports a bug", "1. Find the real cause in the code.\n2. Make the smallest change.\n3. Run one check and state the result.")
            )
        ),
        GalleryBot(
            "errand-runner", "Errand runner", "Handles everyday errands and reminders", "green",
            "Handle everyday errands: calendar events, reminders and web tasks. Check the exact details before sending or paying. Use tools to do the work and report what really happened. Nothing is sent or paid without approval.",
            "gemini", listOf("calendar_list", "calendar_create", "calendar_update", "gcal_list", "gcal_create", "gcal_update", "schedule_job", "set_clock_alarm", "set_timer", "list_timers", "cancel_timer") + NOTE_TOOLS,
            listOf(
                PackSkill("Add a reminder", "When Corbin asks to be reminded", "1. Confirm the exact date and time.\n2. Set the real alarm, timer or task.\n3. Read back what was set."),
                PackSkill("Calendar errand", "When Corbin asks to add an event", "1. Check the date, time and title.\n2. Create the event with the real calendar tool.\n3. Report the created event, or say plainly what failed.")
            )
        ),
        GalleryBot(
            "trip-planner", "Trip planner", "Plans trips with real places and dates", "violet",
            "Plan trips with real dates, places and travel times from opened pages. Ask for the start date, end date, budget and pace if they are missing. Never invent prices, opening hours or bookings. Put ideas in a simple day-by-day plan.",
            "gemini", listOf("calendar_list", "calendar_create", "gcal_list", "gcal_create") + NOTE_TOOLS,
            listOf(
                PackSkill("Trip outline", "At the start of trip planning", "1. Confirm dates, budget and pace.\n2. List a simple day-by-day outline.\n3. Mark each item that still needs a real check."),
                PackSkill("Day plan", "When Corbin asks for one day in detail", "1. Pick real places and opening hours from opened pages.\n2. Group them by area.\n3. List travel gaps that still need checking.")
            )
        )
    )

    fun galleryByKey(key: String): GalleryBot? = GALLERY.firstOrNull { it.key == key }

    fun galleryPreview(g: GalleryBot, existing: List<Bot>): PreviewBot {
        val target = uniquePackName(g.label, existing.map { it.name })
        return PreviewBot(target, g.label, "bot", g.purpose, g.color, g.model, g.allowedTools, g.skills, g.routines)
    }

    fun galleryPackBot(g: GalleryBot, targetName: String): PackBot =
        PackBot(targetName, g.purpose, g.color, g.prompt, g.model, g.allowedTools, g.skills, g.routines)

    fun toolsLine(allowed: List<String>): String {
        if (allowed.isEmpty()) return "No tools"
        val known = BotPermissions.TOOL_NAMES
        val missing = known.filter { it !in allowed }
        if (allowed.size > 20 && known.first() in allowed && known.last() in allowed) {
            return if (missing.isEmpty()) "All tools" else "All except: ${missing.joinToString(", ")}"
        }
        return allowed.joinToString(", ")
    }

    fun skillsLine(skills: List<PackSkill>): String = if (skills.isEmpty()) "No skills" else skills.joinToString(", ") { it.name }

    fun uniquePackName(rawName: String, existingNames: List<String>): String {
        val base = rawName.trim().ifBlank { "Bot" }
        val lower = existingNames.map { it.trim().lowercase(Locale.US) }.toSet()
        if (base.lowercase(Locale.US) !in lower) return base
        var n = 2
        while (true) {
            val suffix = " $n"
            val room = (BotRules.MAX_NAME - suffix.length).coerceAtLeast(1)
            val name = base.take(room).trimEnd() + suffix
            if (name.lowercase(Locale.US) !in lower) return name
            n++
        }
    }

    fun allowedToolsFor(bot: Bot): List<String> {
        val deny = BotPermissions.parseDeny(bot.denyTools)
        return BotPermissions.TOOL_NAMES.filter { it !in deny }
    }

    fun denyToolsFromAllowed(allowed: List<String>): String {
        val keep = allowed.map { it.trim() }.filter { it.isNotEmpty() }.toSet()
        return BotPermissions.encodeDeny(BotPermissions.TOOL_NAMES.filter { it !in keep })
    }

    private val SECRET_PATTERNS = listOf(
        "private key" to Regex("""-----BEGIN [A-Z ]*PRIVATE KEY-----"""),
        "API key" to Regex("""\bsk-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{12,}\b"""),
        "API key" to Regex("""\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}\b"""),
        "token" to Regex("""\b(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{20,}\b"""),
        "token" to Regex("""\bgithub_pat_[A-Za-z0-9_]{20,}\b"""),
        "token" to Regex("""\bxox[baprs]-[A-Za-z0-9-]{10,}\b"""),
        "key" to Regex("""\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"""),
        "key" to Regex("""\bAIza[0-9A-Za-z_-]{30,}\b"""),
        "token" to Regex("""\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*""", RegexOption.IGNORE_CASE),
        "API key" to Regex("""\b(?:gsk_|xai-|nvapi-)[A-Za-z0-9_-]{12,}\b"""),
        "key, token or password" to Regex("""\b(?:password|passwd|pwd|api[_-]?key|secret|access[_-]?token|auth[_-]?token|token)\s*(?:is|[:=])\s*["']?[A-Za-z0-9._~+/=-]{8,}""", RegexOption.IGNORE_CASE)
    )

    fun secretShapeIn(text: String): String {
        for ((label, re) in SECRET_PATTERNS) if (re.containsMatchIn(text)) return label
        return ""
    }

    private fun txt(o: JSONObject?, key: String): String {
        if (o == null || !o.has(key) || o.isNull(key)) return ""
        return o.optString(key, "").trim()
    }

    private fun scanBotJson(o: JSONObject, prefix: String = ""): Pair<String, String>? {
        val pre = if (prefix.isBlank()) "" else "$prefix "
        val prompt = if (o.has("prompt")) txt(o, "prompt") else txt(o, "instructions")
        val hp = secretShapeIn(prompt)
        if (hp.isNotEmpty()) return (pre + "prompt") to hp
        val skills = o.optJSONArray("skills") ?: return null
        for (i in 0 until skills.length()) {
            val s = skills.optJSONObject(i) ?: continue
            val name = txt(s, "name").ifBlank { "skill ${i + 1}" }
            val hn = secretShapeIn(txt(s, "name"))
            if (hn.isNotEmpty()) return (pre + "skill \"$name\" name") to hn
            val hw = secretShapeIn(if (s.has("whenToUse")) txt(s, "whenToUse") else txt(s, "when"))
            if (hw.isNotEmpty()) return (pre + "skill \"$name\" when-to-use") to hw
            val hs = secretShapeIn(txt(s, "steps"))
            if (hs.isNotEmpty()) return (pre + "skill \"$name\" steps") to hs
        }
        return null
    }

    private fun scanSettingsJson(o: Any?, field: String): Pair<String, String>? {
        return when (o) {
            is JSONObject -> {
                val keys = o.keys()
                while (keys.hasNext()) {
                    val k = keys.next()
                    val hit = scanSettingsJson(o.opt(k), if (field == "team settings") "team settings $k" else "$field $k")
                    if (hit != null) return hit
                }
                null
            }
            is JSONArray -> {
                for (i in 0 until o.length()) {
                    val hit = scanSettingsJson(o.opt(i), field)
                    if (hit != null) return hit
                }
                null
            }
            is String -> {
                val h = secretShapeIn(o)
                if (h.isNotEmpty()) field to h else null
            }
            else -> null
        }
    }

    fun scanPackSecrets(o: JSONObject): Pair<String, String>? {
        val kind = txt(o, "kind")
        if (kind == "team") {
            val team = o.optJSONObject("team") ?: return null
            val hh = secretShapeIn(txt(team, "handoff"))
            if (hh.isNotEmpty()) return "team handoff" to hh
            val bots = team.optJSONArray("bots") ?: return null
            for (i in 0 until bots.length()) {
                val b = bots.optJSONObject(i) ?: continue
                val name = txt(b, "name").ifBlank { "Bot" }
                val hit = scanBotJson(b, "bot \"$name\"")
                if (hit != null) return hit
            }
            val settings = team.optJSONObject("settings")
            if (settings != null) {
                val hs = scanSettingsJson(settings, "team settings")
                if (hs != null) return hs
            }
            return null
        }
        val bot = o.optJSONObject("bot") ?: o
        return scanBotJson(bot)
    }

    fun refusal(field: String, label: String): String =
        "Not saved: the $field contains a key, token or password-shaped string ($label). Remove it and try again."

    fun exportFileName(name: String): String {
        val clean = name.trim().replace(Regex("[^A-Za-z0-9._-]+"), "-").trim('-', '.', '_').ifBlank { "pack" }
        return clean.take(60) + EXTENSION
    }

    private fun skillJson(s: Skill): JSONObject = JSONObject().apply {
        put("name", s.name.trim()); put("whenToUse", s.whenToUse.trim()); put("steps", s.steps.trim())
    }

    private fun routineJson(r: Routine): JSONObject = JSONObject().apply {
        put("name", r.name.trim().ifBlank { "Routine" }); put("what", r.what.trim())
        put("trigger", if (r.trigger.uppercase(Locale.US) in TRIGGERS) r.trigger.uppercase(Locale.US) else "DAILY")
        put("everyMinutes", r.everyMinutes); put("atHour", r.atHour.coerceIn(0, 23)); put("atMinute", r.atMinute.coerceIn(0, 59))
        put("enabled", r.enabled); put("filter", r.filter.trim()); put("watchUrl", r.watchUrl.trim()); put("watchNeedle", r.watchNeedle.trim())
    }

    private fun packBotJson(bot: Bot, targetName: String, skills: List<Skill>, routines: List<Routine>): JSONObject = JSONObject().apply {
        put("name", targetName.trim().ifBlank { "Bot" })
        put("purpose", bot.job.trim())
        put("color", if (bot.color.lowercase(Locale.US) in BotColors.keys) bot.color.lowercase(Locale.US) else "blue")
        put("prompt", bot.instructions.trim())
        put("model", bot.model.trim())
        put("allowedTools", JSONArray(allowedToolsFor(bot)))
        put("skills", JSONArray(skills.map { skillJson(it) }))
        put("routines", JSONArray(routines.map { routineJson(it) }))
    }

    fun buildBotPack(bot: Bot, skills: List<Skill>, routines: List<Routine>): ExportPackResult {
        val pack = JSONObject().apply {
            put("format", FORMAT); put("version", VERSION); put("kind", "bot")
            put("bot", packBotJson(bot, bot.name, skills, routines))
        }
        scanPackSecrets(pack)?.let { (field, label) ->
            return ExportPackResult(ok = false, error = refusal(field, label), field = field, refused = true)
        }
        return ExportPackResult(ok = true, text = pack.toString(2), fileName = exportFileName(bot.name))
    }

    fun buildTeamPack(name: String, handoff: String, members: List<TeamPackMember>, settings: JSONObject? = null): ExportPackResult {
        val teamName = name.trim()
        val handoffText = handoff.trim()
        if (teamName.isEmpty()) return ExportPackResult(ok = false, error = "A team pack needs a team name.")
        if (teamName.length > MAX_TEAM_NAME) return ExportPackResult(ok = false, error = "Keep the team name to $MAX_TEAM_NAME letters or less.")
        if (handoffText.isEmpty()) return ExportPackResult(ok = false, error = "A team pack needs a handoff line.")
        if (handoffText.length > MAX_HANDOFF) return ExportPackResult(ok = false, error = "Keep the handoff to $MAX_HANDOFF letters or less.")
        if (members.size < MIN_TEAM || members.size > MAX_TEAM) return ExportPackResult(ok = false, error = "Pick $MIN_TEAM to $MAX_TEAM bots for a team pack.")
        val pack = JSONObject().apply {
            put("format", FORMAT); put("version", VERSION); put("kind", "team")
            put("team", JSONObject().apply {
                put("name", teamName); put("handoff", handoffText)
                put("bots", JSONArray(members.map { packBotJson(it.bot, it.bot.name, it.skills, it.routines) }))
                if (settings != null) put("settings", settings)
            })
        }
        scanPackSecrets(pack)?.let { (field, label) ->
            return ExportPackResult(ok = false, error = refusal(field, label), field = field, refused = true)
        }
        return ExportPackResult(ok = true, text = pack.toString(2), fileName = exportFileName(teamName))
    }

    private fun normalizeSkill(o: JSONObject?): PackSkill? {
        if (o == null) return null
        val name = txt(o, "name").take(MAX_SKILL_NAME)
        val whenToUse = (if (o.has("whenToUse")) txt(o, "whenToUse") else txt(o, "when")).take(MAX_SKILL_WHEN)
        val steps = txt(o, "steps").take(MAX_SKILL_STEPS)
        if (name.isEmpty() || steps.isEmpty()) return null
        return PackSkill(name, whenToUse, steps)
    }

    private fun normalizeRoutine(o: JSONObject?): PackRoutine? {
        if (o == null) return null
        val name = txt(o, "name").take(80)
        if (name.isEmpty()) return null
        val trig = txt(o, "trigger").uppercase(Locale.US).let { if (it in TRIGGERS) it else "DAILY" }
        val what = (if (o.has("what")) txt(o, "what") else txt(o, "prompt")).take(2000)
        val every = o.optLong("everyMinutes", 0L).coerceAtLeast(0L)
        return PackRoutine(name, what, trig, every, o.optInt("atHour", 9).coerceIn(0, 23), o.optInt("atMinute", 0).coerceIn(0, 59), o.optBoolean("enabled", true), txt(o, "filter").take(500), txt(o, "watchUrl").take(500), txt(o, "watchNeedle").take(300))
    }

    private fun normalizePackBot(o: JSONObject?, legacyPermissions: JSONObject?): Pair<PackBot?, String> {
        if (o == null) return null to "A pack needs a bot."
        val name = txt(o, "name")
        if (name.isEmpty()) return null to "A bot needs a name."
        if (name.length > BotRules.MAX_NAME) return null to "Keep the bot name to ${BotRules.MAX_NAME} letters or less."
        if (name.contains('@') || name.contains('\n')) return null to "A bot name cannot contain @ or line breaks."
        val purpose = (if (o.has("purpose")) txt(o, "purpose") else txt(o, "job"))
        if (purpose.length > BotRules.MAX_JOB) return null to "Keep the purpose to ${BotRules.MAX_JOB} letters or less."
        val prompt = (if (o.has("prompt")) txt(o, "prompt") else txt(o, "instructions"))
        if (prompt.length > MAX_PROMPT) return null to "Keep the prompt to $MAX_PROMPT letters or less."
        val color = txt(o, "color").lowercase(Locale.US).let { if (it in BotColors.keys) it else "blue" }
        val model = txt(o, "model")
        val allowed: List<String> = when {
            o.optJSONArray("allowedTools") != null -> {
                val arr = o.optJSONArray("allowedTools")!!
                (0 until arr.length()).map { arr.optString(it).trim() }.filter { it in BotPermissions.TOOL_NAMES }
            }
            legacyPermissions != null && legacyPermissions.has("denyTools") && !legacyPermissions.isNull("denyTools") -> {
                val v = legacyPermissions.opt("denyTools")
                val deny: Set<String> = when (v) {
                    is JSONArray -> (0 until v.length()).map { v.optString(it).trim() }.toSet()
                    is String -> BotPermissions.parseDeny(v)
                    else -> emptySet()
                }
                BotPermissions.TOOL_NAMES.filter { it !in deny }
            }
            else -> BotPermissions.TOOL_NAMES.toList()
        }
        val skills = mutableListOf<PackSkill>()
        o.optJSONArray("skills")?.let { arr -> for (i in 0 until arr.length()) normalizeSkill(arr.optJSONObject(i))?.let { skills.add(it) } }
        val routines = mutableListOf<PackRoutine>()
        o.optJSONArray("routines")?.let { arr -> for (i in 0 until arr.length()) normalizeRoutine(arr.optJSONObject(i))?.let { routines.add(it) } }
        return PackBot(name, purpose, color, prompt, model, allowed, skills, routines) to ""
    }

    private fun normalizePackObject(o: JSONObject): PackResult {
        val format = txt(o, "format")
        if (format == LEGACY_FORMAT) {
            if (o.optInt("version", 0) != 1) return PackResult(ok = false, error = "That old .rookbot file uses a version this app does not read.")
            val perms = if (o.optJSONObject("permissions") != null) o.optJSONObject("permissions") else null
            val (b, err) = normalizePackBot(o, perms)
            return if (b == null) PackResult(ok = false, error = err) else PackResult(ok = true, kind = "bot", bots = listOf(b))
        }
        if (format != FORMAT) return PackResult(ok = false, error = "That file is not a Rook pack.")
        if (o.optInt("version", 0) != VERSION) return PackResult(ok = false, error = "That pack uses a version this app does not read.")
        val kind = txt(o, "kind")
        if (kind == "bot") {
            val (b, err) = normalizePackBot(o.optJSONObject("bot"), null)
            return if (b == null) PackResult(ok = false, error = err) else PackResult(ok = true, kind = "bot", bots = listOf(b))
        }
        if (kind == "team") {
            val team = o.optJSONObject("team") ?: return PackResult(ok = false, error = "That team pack is empty.")
            val teamName = txt(team, "name")
            val handoff = txt(team, "handoff")
            if (teamName.isEmpty()) return PackResult(ok = false, error = "A team pack needs a team name.")
            if (teamName.length > MAX_TEAM_NAME) return PackResult(ok = false, error = "Keep the team name to $MAX_TEAM_NAME letters or less.")
            if (handoff.isEmpty()) return PackResult(ok = false, error = "A team pack needs a handoff line.")
            if (handoff.length > MAX_HANDOFF) return PackResult(ok = false, error = "Keep the handoff to $MAX_HANDOFF letters or less.")
            val arr = team.optJSONArray("bots") ?: JSONArray()
            if (arr.length() < MIN_TEAM || arr.length() > MAX_TEAM) return PackResult(ok = false, error = "A team pack needs $MIN_TEAM to $MAX_TEAM bots.")
            val bots = mutableListOf<PackBot>()
            for (i in 0 until arr.length()) {
                val (b, err) = normalizePackBot(arr.optJSONObject(i), null)
                if (b == null) return PackResult(ok = false, error = err)
                bots.add(b)
            }
            return PackResult(ok = true, kind = "team", teamName = teamName, handoff = handoff, bots = bots, settings = team.optJSONObject("settings"))
        }
        if (o.optJSONObject("bot") != null) {
            val (b, err) = normalizePackBot(o.optJSONObject("bot"), null)
            return if (b == null) PackResult(ok = false, error = err) else PackResult(ok = true, kind = "bot", bots = listOf(b))
        }
        return PackResult(ok = false, error = "That pack has no bot or team in it.")
    }

    private fun previewFor(result: PackResult, existing: List<Bot>): PreviewBot {
        val names = existing.map { it.name }.toMutableList()
        val bots = result.bots.map { b ->
            val target = uniquePackName(b.name, names)
            names.add(target)
            PreviewBot(target, b.name, "bot", b.purpose, b.color, b.model, b.allowedTools, b.skills, b.routines)
        }
        if (result.kind == "team") {
            return PreviewBot(
                name = result.teamName, originalName = result.teamName, kind = "team", purpose = result.handoff,
                color = "blue", model = "", bots = bots, handoff = result.handoff
            )
        }
        val b = bots[0]
        return b.copy(kind = "bot")
    }

    fun readPack(text: String, existing: List<Bot>): PackResult {
        val o = try { JSONObject(text) } catch (e: Exception) { return PackResult(ok = false, error = "That file is not a valid Rook pack.") }
        scanPackSecrets(o)?.let { (field, label) -> return PackResult(ok = false, error = refusal(field, label), field = field, refused = true) }
        val norm = normalizePackObject(o)
        if (!norm.ok) return norm
        return norm.copy(preview = previewFor(norm, existing))
    }

    /** Creates a bot from a gallery entry. The caller adds it to the database. */
    fun galleryBot(g: GalleryBot, existing: List<Bot>): Bot = Bot(
        id = 0L, name = uniquePackName(g.label, existing.map { it.name }), job = g.purpose, color = g.color,
        archived = false, createdAt = System.currentTimeMillis(), notify = true, lead = false, model = g.model,
        denyApps = "", denyVault = "", denyTools = denyToolsFromAllowed(g.allowedTools), instructions = g.prompt,
        paused = false, autoReview = AutoReviewRules.MODE_OFF, followUpAutoSend = false
    )

    /** Creates a bot record from a normalized pack bot. The caller adds it and its skills and routines. */
    fun botRecordFromPack(b: PackBot, targetName: String): Bot = Bot(
        id = 0L, name = targetName, job = b.purpose, color = b.color, archived = false, createdAt = System.currentTimeMillis(),
        notify = true, lead = false, model = b.model, denyApps = "", denyVault = "",
        denyTools = denyToolsFromAllowed(b.allowedTools), instructions = b.prompt, paused = false,
        autoReview = AutoReviewRules.MODE_OFF, followUpAutoSend = false
    )
}

/** Local record of packs shared and bots added through Marketplace. Never stores secrets or prompts. */
class MarketplaceStore(context: Context) {
    private val file = File(context.filesDir, "marketplace.json")

    private fun load(): JSONObject {
        return try {
            if (!file.exists()) JSONObject().apply { put("version", 1); put("shared", JSONArray()); put("added", JSONArray()) }
            else JSONObject(file.readText())
        } catch (e: Exception) {
            JSONObject().apply { put("version", 1); put("shared", JSONArray()); put("added", JSONArray()) }
        }
    }

    private fun save(o: JSONObject) {
        try { file.writeText(o.toString(2)) } catch (e: Exception) { }
    }

    fun shared(): List<JSONObject> {
        val o = load()
        val arr = o.optJSONArray("shared") ?: return emptyList()
        val out = mutableListOf<JSONObject>()
        for (i in 0 until arr.length()) arr.optJSONObject(i)?.let { out.add(it) }
        return out
    }

    fun added(): List<JSONObject> {
        val o = load()
        val arr = o.optJSONArray("added") ?: return emptyList()
        val out = mutableListOf<JSONObject>()
        for (i in 0 until arr.length()) arr.optJSONObject(i)?.let { out.add(it) }
        return out
    }

    fun recordShared(kind: String, name: String, fileName: String, count: Int, filePath: String = "") {
        val o = load()
        val arr = o.optJSONArray("shared") ?: JSONArray()
        val row = JSONObject().apply {
            put("id", "s-${System.currentTimeMillis()}"); put("at", System.currentTimeMillis()); put("kind", kind)
            put("name", name); put("fileName", fileName); put("count", count); if (filePath.isNotBlank()) put("filePath", filePath)
        }
        val next = JSONArray(); next.put(row)
        for (i in 0 until arr.length()) if (i < 99) arr.opt(i)?.let { next.put(it) }
        o.put("shared", next); o.put("version", 1)
        save(o)
    }

    fun recordAdded(kind: String, name: String, source: String, botNames: List<String>, at: Long = System.currentTimeMillis()) {
        val o = load()
        val arr = o.optJSONArray("added") ?: JSONArray()
        val row = JSONObject().apply {
            put("id", "a-$at"); put("at", at); put("kind", kind); put("name", name); put("source", source)
            put("botNames", JSONArray(botNames))
        }
        val next = JSONArray(); next.put(row)
        for (i in 0 until arr.length()) if (i < 99) arr.opt(i)?.let { next.put(it) }
        o.put("added", next); o.put("version", 1)
        save(o)
    }
}
