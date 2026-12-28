package com.corbin.pocketagent

import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/** Piece 72: saved teams, team rules, team runs and team history. Pure rules shared with unit tests. */
data class TeamRecord(
    val id: Long,
    val name: String,
    val botIds: List<Long>,
    val leadId: Long = -1L,
    val rulesJson: String = "",
    val handoff: String = "",
    val createdAt: Long = 0L,
    val updatedAt: Long = 0L
)

data class TeamRunRow(
    val id: Long = 0L,
    val teamId: Long,
    val goal: String,
    val result: String,
    val tableJson: String = "[]",
    val tokens: String = "",
    val cost: String = "",
    val status: String = "done",
    val startedAt: Long = 0L,
    val finishedAt: Long = 0L
)

data class TeamMessageRow(
    val id: Long = 0L,
    val teamId: Long,
    val botId: Long = 0L,
    val senderName: String = "",
    val color: String = "blue",
    val text: String,
    val isUser: Boolean = false,
    val at: Long = 0L
)

data class TeamStep(
    val botId: Long,
    val botName: String,
    val step: String,
    val status: String = "pending",
    val result: String = ""
)

data class TeamPlan(val steps: List<TeamStep>, val skippedExtra: Int = 0, val usedFallback: Boolean = false)

object TeamAdminRules {
    const val MIN_BOTS = 2
    const val MAX_BOTS = 6
    const val MAX_NAME = 60
    const val MAX_STEP_LIMIT = 8
    const val DEFAULT_STEP_LIMIT = 4
    const val OFF_LINE = "Teams: off"
    const val OFF_BODY = "Abliterated mode has no teams, no team runs, no team history and no team packs. Switch to Normal to use teams."
    const val ABLITERATED_ERROR = "Abliterated mode has no teams."

    val SEND_TOOLS = setOf(
        "gmail_send", "mail_send", "send_sms", "open_sms_draft", "share_message", "share_file", "send_message",
        "slack_send", "slack_reply", "slack_dm", "teams_send", "x_post", "x_reply"
    )
    val PAY_TOOLS = setOf(
        "request_payment", "stripe_payment_link", "stripe_refund", "payment_use", "payment_handoff", "booking_confirm"
    )
    val DELETE_TOOLS = setOf(
        "delete_task", "calendar_delete", "gcal_delete", "github_delete_issue", "github_close_issue", "cancel_timer", "delete_timer"
    )

    fun validateTeam(name: String, botIds: List<Long>, bots: List<Bot>, incognito: Boolean): String? {
        if (incognito) return ABLITERATED_ERROR
        val n = name.trim()
        if (n.isEmpty()) return "A team needs a name."
        if (n.length > MAX_NAME) return "Keep the team name to $MAX_NAME letters or less."
        val unique = botIds.distinct()
        if (unique.size < MIN_BOTS) return "Pick at least $MIN_BOTS bots for a team."
        if (unique.size > MAX_BOTS) return "A team allows at most $MAX_BOTS bots."
        val active = bots.filter { !it.archived }.map { it.id }.toSet()
        if (unique.any { it !in active }) return "Pick bots that are still active."
        return null
    }

    /** Lead is the saved team lead when that bot is still a member, else Rook, else the first member. */
    fun selectLead(team: TeamRecord, bots: List<Bot>): Bot? {
        val members = (team.botIds.mapNotNull { id -> bots.firstOrNull { it.id == id } }).filter { !it.archived }
        return members.firstOrNull { it.id == team.leadId }
            ?: members.firstOrNull { it.id == BotRules.ROOK_ID }
            ?: members.firstOrNull()
    }

    fun validateLead(team: TeamRecord, leadId: Long, bots: List<Bot>): String? {
        val bot = bots.firstOrNull { it.id == leadId && !it.archived }
        if (bot == null) return "Pick a lead bot from this team."
        if (leadId !in team.botIds) return "The lead bot must be a member of this team."
        return null
    }

    fun roleOf(bot: Bot): String = bot.job.trim().ifBlank { "No role set yet" }

    fun defaultRules(): JSONObject = JSONObject().apply {
        put("models", JSONObject())
        put("apps", JSONObject())
        put("stepLimit", DEFAULT_STEP_LIMIT)
        put("requireSend", true)
        put("requirePay", true)
        put("requireDelete", true)
    }

    fun normalizeRules(raw: String, bots: List<Bot>): JSONObject {
        val src = try { JSONObject(raw.ifBlank { "{}" }) } catch (e: Exception) { JSONObject() }
        val out = defaultRules()
        val modelIn = src.optJSONObject("models") ?: JSONObject()
        val models = JSONObject()
        for (b in bots) {
            val v = modelIn.optString(b.id.toString(), "").trim()
            if (v.isNotEmpty()) models.put(b.id.toString(), v.take(60))
        }
        out.put("models", models)
        val appsIn = src.optJSONObject("apps") ?: JSONObject()
        val apps = JSONObject()
        val known = BotPermissions.APPS.map { it.key }.toSet()
        for (b in bots) {
            if (appsIn.has(b.id.toString())) {
                val arr = appsIn.optJSONArray(b.id.toString()) ?: JSONArray()
                val pick = (0 until arr.length()).map { arr.optString(it).trim() }.filter { it in known }.distinct()
                apps.put(b.id.toString(), JSONArray(pick))
            }
        }
        out.put("apps", apps)
        out.put("stepLimit", src.optInt("stepLimit", DEFAULT_STEP_LIMIT).coerceIn(1, MAX_STEP_LIMIT))
        out.put("requireSend", if (src.has("requireSend")) src.optBoolean("requireSend", true) else true)
        out.put("requirePay", if (src.has("requirePay")) src.optBoolean("requirePay", true) else true)
        out.put("requireDelete", if (src.has("requireDelete")) src.optBoolean("requireDelete", true) else true)
        return out
    }

    fun stepLimit(rules: JSONObject): Int = rules.optInt("stepLimit", DEFAULT_STEP_LIMIT).coerceIn(1, MAX_STEP_LIMIT)

    fun modelFor(rules: JSONObject, bot: Bot): String =
        rules.optJSONObject("models")?.optString(bot.id.toString(), "")?.trim().orEmpty().ifBlank { bot.model }

    /** Null means every app is allowed. An empty list means no apps are allowed. */
    fun allowedAppsFor(rules: JSONObject, bot: Bot): List<String>? {
        val apps = rules.optJSONObject("apps") ?: return null
        if (!apps.has(bot.id.toString())) return null
        val arr = apps.optJSONArray(bot.id.toString()) ?: return emptyList()
        return (0 until arr.length()).map { arr.optString(it).trim() }.filter { it.isNotEmpty() }
    }

    fun overlayBot(bot: Bot, rules: JSONObject): Bot {
        val allowed = allowedAppsFor(rules, bot)
        val deny = if (allowed == null) bot.denyApps else {
            val all = BotPermissions.APPS.map { it.key }
            BotPermissions.encodeDeny(all.filter { it !in allowed } + BotPermissions.parseDeny(bot.denyApps))
        }
        return bot.copy(model = modelFor(rules, bot), denyApps = deny)
    }

    fun approvalCategory(tool: String): String {
        val t = tool.trim().lowercase(Locale.US)
        if (t in SEND_TOOLS) return "send"
        if (t in PAY_TOOLS) return "pay"
        if (t in DELETE_TOOLS) return "delete"
        return ""
    }

    /** True when this tool needs a card under the team rules. Unknown tools are governed by their own tools. */
    fun needsApproval(rules: JSONObject, tool: String): Boolean = when (approvalCategory(tool)) {
        "send" -> rules.optBoolean("requireSend", true)
        "pay" -> rules.optBoolean("requirePay", true)
        "delete" -> rules.optBoolean("requireDelete", true)
        else -> false
    }

    fun rulesSummary(team: TeamRecord, bots: List<Bot>): String {
        val r = normalizeRules(team.rulesJson, bots)
        val members = team.botIds.mapNotNull { id -> bots.firstOrNull { it.id == id } }
        val models = members.count { modelFor(r, it).isNotBlank() }
        val apps = members.count { allowedAppsFor(r, it) != null }
        val approvals = listOf(
            if (r.optBoolean("requireSend", true)) "send" else "",
            if (r.optBoolean("requirePay", true)) "pay" else "",
            if (r.optBoolean("requireDelete", true)) "delete" else ""
        ).filter { it.isNotEmpty() }
        val appr = if (approvals.isEmpty()) "no approval cards" else "approval card for ${approvals.joinToString(", ")}"
        return "Step limit: ${stepLimit(r)} · $appr · $models bot model choice(s) · $apps bot app list(s)"
    }

    fun planPrompt(bots: List<Bot>, lead: Bot, goal: String, stepLimit: Int): String {
        val names = bots.joinToString(", ") { it.name }
        return "You are the lead bot ${lead.name}. Goal: ${goal.trim()}\n" +
            "Break the goal into at most $stepLimit short numbered steps and pick which bot does each step. Bots: $names.\n" +
            "Reply with one step per line in this exact plain form:\n1. BotName: short step\n2. BotName: short step\n" +
            "Use only the bot names listed. Keep each step under 20 words."
    }

    fun stepPrompt(bot: Bot, step: String, goal: String): String =
        "You are ${bot.name}. Team goal: ${goal.trim()}\nYour step: ${step.trim()}\n" +
            "Do your step now with your tools. Then reply in first person with a short progress line (20 words or less) saying what you did or found. Do not speak for other bots."

    fun finalPrompt(lead: Bot, goal: String, steps: List<TeamStep>): String {
        val lines = steps.joinToString("\n") { s ->
            val res = s.result.ifBlank { if (s.status == "skipped") "could not do it" else "done" }
            "- ${s.botName}: ${s.step} (${s.status}): $res"
        }
        return "You are the lead bot ${lead.name}. Goal: ${goal.trim()}\nTeam step results:\n$lines\n" +
            "Write one short final answer for Corbin in plain words. Say plainly anything the team could not do. Do not invent results."
    }

    /** Parses numbered lines "BotName: step"; lines without a known bot name are shared round-robin starting with the lead. */
    fun parsePlan(reply: String, bots: List<Bot>, lead: Bot, stepLimit: Int): TeamPlan {
        val members = bots.filter { !it.archived }
        val all = mutableListOf<TeamStep>()
        val order = listOf(lead) + members.filter { it.id != lead.id }
        val lines = reply.lines().map { it.trim() }.filter { it.isNotEmpty() }
        for (raw in lines) {
            if (all.size >= 20) break
            var line = raw.replace(Regex("^\\s*(?:\\d+[.)]|[-*])\\s*"), "").trim()
            if (line.isEmpty()) continue
            if (line.startsWith("Plan:", ignoreCase = true)) line = line.substring(5).trim()
            var bot: Bot? = null
            var stepText = line
            val colon = line.indexOf(':')
            if (colon > 0) {
                val cand = line.substring(0, colon).trim().trim('[', ']')
                val found = members.firstOrNull { it.name.equals(cand, ignoreCase = true) }
                if (found != null) {
                    bot = found
                    stepText = line.substring(colon + 1).trim()
                }
            }
            if (stepText.isEmpty()) continue
            if (bot == null) bot = order[all.size % order.size]
            all.add(TeamStep(bot.id, bot.name, stepText.take(120)))
        }
        if (all.isEmpty()) return TeamPlan(emptyList(), 0, true)
        val cap = stepLimit.coerceIn(1, MAX_STEP_LIMIT)
        return TeamPlan(all.take(cap), (all.size - cap).coerceAtLeast(0), false)
    }

    /** Simple order when the lead cannot plan: the lead starts, then the other bots take turns. */
    fun fallbackPlan(goal: String, bots: List<Bot>, lead: Bot, stepLimit: Int): TeamPlan {
        val members = bots.filter { !it.archived }
        val order = listOf(lead) + members.filter { it.id != lead.id }
        val cap = stepLimit.coerceIn(1, MAX_STEP_LIMIT)
        val count = minOf(cap, maxOf(1, order.size))
        val cleanGoal = goal.trim().take(120)
        val steps = (0 until count).map { i ->
            val b = order[i % order.size]
            val text = if (count == 1) cleanGoal else when (i) {
                0 -> "Start: $cleanGoal"
                else -> "Help with: $cleanGoal"
            }
            TeamStep(b.id, b.name, text.take(120))
        }
        return TeamPlan(steps, 0, true)
    }

    fun planLine(plan: TeamPlan): String =
        "Plan: " + plan.steps.joinToString("; ") { "${it.botName} — ${it.step}" }

    fun oneLine(raw: String?, max: Int = 200): String =
        raw.orEmpty().replace(Regex("\\s+"), " ").trim().take(max)

    fun retryLine(name: String, step: String): String = "$name failed on \"$step\". Retrying once."
    fun skippedLine(name: String, step: String): String = "Skipped $name after one retry: it could not do \"$step\"."
    fun retryDoneLine(name: String): String = "$name finished after one retry."

    fun tableJson(steps: List<TeamStep>): String {
        val arr = JSONArray()
        for (s in steps) {
            arr.put(JSONObject().apply {
                put("bot", s.botName)
                put("step", s.step)
                put("result", if (s.status == "done") s.result.ifBlank { "Done" } else "Could not do it")
                put("status", s.status)
            })
        }
        return arr.toString()
    }

    fun tableRows(tableJson: String): List<Triple<String, String, String>> {
        val out = mutableListOf<Triple<String, String, String>>()
        try {
            val arr = JSONArray(tableJson)
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                out.add(Triple(o.optString("bot"), o.optString("step"), o.optString("result")))
            }
        } catch (e: Exception) { }
        return out
    }

    fun costLine(run: TeamRunRow): String {
        val t = run.tokens.trim().ifBlank { "not known" }
        val c = run.cost.trim().ifBlank { "not known" }
        return "Tokens: $t · Cost: $c"
    }

    fun tablePromptLine(tableJson: String): String = tableRows(tableJson).joinToString("; ") { "${it.first}: ${it.second} — ${it.third}" }

    /** Portable settings block for .rookpack team files, keyed by bot name. */
    fun settingsForPack(team: TeamRecord, bots: List<Bot>): JSONObject {
        val r = normalizeRules(team.rulesJson, bots)
        val lead = selectLead(team, bots)
        val members = team.botIds.mapNotNull { id -> bots.firstOrNull { it.id == id } }
        val models = JSONObject()
        val apps = JSONObject()
        val appsObj = r.optJSONObject("apps") ?: JSONObject()
        for (b in members) {
            val m = modelFor(r, b)
            if (m.isNotBlank()) models.put(b.name, m)
            if (appsObj.has(b.id.toString())) {
                apps.put(b.name, JSONArray(allowedAppsFor(r, b) ?: emptyList<String>()))
            }
        }
        return JSONObject().apply {
            put("lead", lead?.name.orEmpty())
            put("rules", JSONObject().apply {
                put("models", models)
                put("apps", apps)
                put("stepLimit", stepLimit(r))
                put("requireSend", r.optBoolean("requireSend", true))
                put("requirePay", r.optBoolean("requirePay", true))
                put("requireDelete", r.optBoolean("requireDelete", true))
            })
        }
    }

    /** Applies imported settings by bot name. Returns lead id (or -1) and normalized rules JSON for the member bots. */
    fun applySettings(settings: JSONObject?, bots: List<Bot>): Pair<Long, String> {
        if (settings == null) return -1L to defaultRules().toString()
        val byName = bots.associateBy { it.name.trim().lowercase(Locale.US) }
        val lead = byName[settings.optString("lead", "").trim().lowercase(Locale.US)]?.id ?: -1L
        val rulesIn = settings.optJSONObject("rules") ?: JSONObject()
        val modelsIn = rulesIn.optJSONObject("models") ?: JSONObject()
        val appsIn = rulesIn.optJSONObject("apps") ?: JSONObject()
        val models = JSONObject()
        val apps = JSONObject()
        for (b in bots) {
            val m = modelsIn.optString(b.name, "").trim()
            if (m.isNotEmpty()) models.put(b.id.toString(), m.take(60))
            if (appsIn.has(b.name)) {
                val arr = appsIn.optJSONArray(b.name) ?: JSONArray()
                apps.put(b.id.toString(), JSONArray((0 until arr.length()).map { arr.optString(it).trim() }))
            }
        }
        val rules = JSONObject().apply {
            put("models", models)
            put("apps", apps)
            put("stepLimit", rulesIn.optInt("stepLimit", DEFAULT_STEP_LIMIT).coerceIn(1, MAX_STEP_LIMIT))
            put("requireSend", rulesIn.optBoolean("requireSend", true))
            put("requirePay", rulesIn.optBoolean("requirePay", true))
            put("requireDelete", rulesIn.optBoolean("requireDelete", true))
        }
        return lead to normalizeRules(rules.toString(), bots).toString()
    }
}

/** Runs one team goal through pure callbacks so the same rules can be tested without a model. */
object TeamRunner {
    suspend fun run(
        team: TeamRecord,
        bots: List<Bot>,
        goal: String,
        askLead: suspend (Bot, String) -> String?,
        askStep: suspend (Bot, TeamStep, String) -> String?,
        addSystem: suspend (String) -> Unit,
        addBubble: suspend (String, String, String) -> Unit,
        now: () -> Long = { System.currentTimeMillis() }
    ): TeamRunRow {
        val started = now()
        val lead = TeamAdminRules.selectLead(team, bots)
        val cleanGoal = goal.trim()
        if (lead == null) {
            return TeamRunRow(teamId = team.id, goal = cleanGoal, result = "No lead bot is set.", status = "failed", startedAt = started, finishedAt = now())
        }
        val rules = TeamAdminRules.normalizeRules(team.rulesJson, bots)
        val limit = TeamAdminRules.stepLimit(rules)
        val members = team.botIds.mapNotNull { id -> bots.firstOrNull { it.id == id } }.filter { !it.archived }
        awaitBubble(addBubble, lead.name, lead.color, "I'm leading this goal and splitting it into steps.")
        var planRaw: String? = null
        try { planRaw = askLead(lead, TeamAdminRules.planPrompt(members, lead, cleanGoal, limit)) } catch (e: Exception) { planRaw = null }
        var plan = TeamAdminRules.parsePlan(planRaw.orEmpty(), members, lead, limit)
        if (plan.steps.isEmpty()) {
            plan = TeamAdminRules.fallbackPlan(cleanGoal, members, lead, limit)
            awaitSystem(addSystem, "Lead ${lead.name} could not plan a split, so I used a simple order.")
        } else if (plan.usedFallback) {
            plan = TeamAdminRules.fallbackPlan(cleanGoal, members, lead, limit)
        }
        awaitSystem(addSystem, TeamAdminRules.planLine(plan))
        if (plan.skippedExtra > 0) awaitSystem(addSystem, "Skipped ${plan.skippedExtra} extra step(s): the step limit is $limit.")
        val done = mutableListOf<TeamStep>()
        for (step in plan.steps) {
            val bot = members.firstOrNull { it.id == step.botId } ?: continue
            val any = overlay(TeamAdminRules.overlayBot(bot, rules))
            var reply = try { askStep(any, step, cleanGoal) } catch (e: Exception) { null }
            var triedRetry = false
            if (reply.isNullOrBlank()) {
                triedRetry = true
                awaitSystem(addSystem, TeamAdminRules.retryLine(bot.name, step.step))
                reply = try { askStep(any, step, cleanGoal) } catch (e: Exception) { null }
            }
            if (reply.isNullOrBlank()) {
                awaitSystem(addSystem, TeamAdminRules.skippedLine(bot.name, step.step))
                done.add(step.copy(status = "skipped", result = "Could not do it"))
            } else {
                if (triedRetry) awaitSystem(addSystem, TeamAdminRules.retryDoneLine(bot.name))
                val line = TeamAdminRules.oneLine(reply, 180)
                done.add(step.copy(status = "done", result = line))
                awaitBubble(addBubble, bot.name, bot.color, line)
            }
        }
        var final = try { askLead(lead, TeamAdminRules.finalPrompt(lead, cleanGoal, done)) } catch (e: Exception) { null }
        if (final.isNullOrBlank()) {
            val good = done.filter { it.status == "done" }
            val bad = done.filter { it.status != "done" }
            val sb = StringBuilder()
            sb.append(if (good.isEmpty()) "The team could not finish this goal." else "Here is what the team finished.")
            if (good.isNotEmpty()) {
                sb.append("\n")
                for (s in good) sb.append("\n- ${s.botName}: ${s.result}")
            }
            if (bad.isNotEmpty()) {
                sb.append("\n\nWhat the team could not do:\n")
                for (s in bad) sb.append("\n- ${s.botName}: ${s.step}")
            }
            final = sb.toString()
        }
        var answer = final.trim()
        val badDone = done.filter { it.status != "done" }
        if (badDone.isNotEmpty() && !answer.contains("What the team could not do")) {
            answer += "\n\nWhat the team could not do:" + badDone.joinToString("") { "\n- ${it.botName}: ${it.step}" }
        }
        awaitBubble(addBubble, lead.name, lead.color, answer)
        val status = if (done.any { it.status == "skipped" }) "partial" else "done"
        return TeamRunRow(
            teamId = team.id, goal = cleanGoal, result = answer, tableJson = TeamAdminRules.tableJson(done),
            tokens = "", cost = "", status = status, startedAt = started, finishedAt = now()
        )
    }

    private fun overlay(bot: Bot): Bot = bot

    private suspend fun awaitSystem(addSystem: suspend (String) -> Unit, line: String) {
        try { addSystem(line) } catch (e: Exception) { }
    }

    private suspend fun awaitBubble(addBubble: suspend (String, String, String) -> Unit, name: String, color: String, text: String) {
        try { addBubble(name, color, text) } catch (e: Exception) { }
    }
}
