package com.corbin.pocketagent

import android.app.AlertDialog
import android.os.Environment
import android.widget.EditText
import android.widget.LinearLayout
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.io.File

/** Piece 72: one team run thread. One goal in, lead plan, short first-person lines, one answer and who-did-what table. */
class TeamChatActivity : RookScreen("Team chat") {
    private lateinit var db: MemoryDb
    private lateinit var fileStore: FileStore
    private var teamId = -1L
    private var team: TeamRecord? = null
    private var bots: List<Bot> = emptyList()
    private var messages: MutableList<TeamMessageRow> = mutableListOf()
    private var goalIn: EditText? = null
    private var busy = false
    private var statusText = ""
    private var latestRun: TeamRunRow? = null
    private val client = ModelClient()
    private var localRegistry: ApprovalRegistry? = null
    private var previousGate: ApprovalGate? = null
    private var previousRegistry: ApprovalRegistry? = null

    override fun onCreateScreen() {
        teamId = intent.getLongExtra("team_id", -1L)
        if (mode == Mode.ABLITERATED) {
            renderNow()
            return
        }
        db = MemoryDb(this)
        val docsDir = getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS) ?: File(filesDir, "documents")
        fileStore = FileStore(docsDir, File(cacheDir, "incognito_files")) { false }
        team = db.team(teamId)
        bots = db.bots().filter { !it.archived }
        messages = db.teamMessages(teamId).toMutableList()
        latestRun = db.teamRuns(teamId, 1).firstOrNull()
        val reg = ApprovalRegistry()
        val gate = ApprovalGate(
            store = db, incognito = { false }, clock = { System.currentTimeMillis() }, ruleStore = null,
            show = { req, rec -> showTeamApproval(req, rec) }
        )
        previousGate = ApprovalBridge.gate
        previousRegistry = ApprovalBridge.registry
        localRegistry = reg
        ApprovalBridge.registry = reg
        ApprovalBridge.gate = gate
        renderNow()
    }

    override fun onResume() {
        super.onResume()
        if (created && mode == Mode.NORMAL && !busy) {
            team = db.team(teamId)
            bots = db.bots().filter { !it.archived }
            messages = db.teamMessages(teamId).toMutableList()
            latestRun = db.teamRuns(teamId, 1).firstOrNull()
            renderNow()
        }
    }

    override fun onDestroy() {
        if (mode == Mode.NORMAL && localRegistry != null) {
            ApprovalBridge.gate = previousGate
            ApprovalBridge.registry = previousRegistry
        }
        super.onDestroy()
    }

    private suspend fun showTeamApproval(req: ApprovalRequest, rec: ApprovalRecord): Boolean {
        val reg = localRegistry ?: return false
        val id = if (rec.id > 0L) rec.id else reg.newTransientId()
        val deferred = reg.register(id)
        runOnUiThread {
            AlertDialog.Builder(this)
                .setTitle("Approval needed")
                .setMessage("${req.botName} · Team: ${req.chat}\n\n${req.action}\n${req.target}\n${req.detail.take(400)}\n\nThis was stopped by the team rule. It runs only if you approve.")
                .setCancelable(false)
                .setPositiveButton("Approve") { _, _ -> reg.decide(id, true); renderNow() }
                .setNegativeButton("Deny") { _, _ -> reg.decide(id, false); renderNow() }
                .show()
        }
        return try { deferred.await() } finally { reg.decide(id, false) }
    }

    private fun persistMessage(msg: TeamMessageRow) {
        val id = db.addTeamMessage(teamId, msg.botId, msg.senderName, msg.color, msg.text, msg.isUser, msg.at)
        messages.add(msg.copy(id = id))
        SyncHooks.saved()
    }

    private suspend fun addSystem(text: String) {
        val at = System.currentTimeMillis()
        persistMessage(TeamMessageRow(teamId = teamId, text = text, at = at))
        runOnUiThread { if (!isFinishing) renderNow() }
    }

    private suspend fun addBubble(name: String, color: String, text: String) {
        val bot = bots.firstOrNull { it.name.equals(name, ignoreCase = true) }
        val at = System.currentTimeMillis()
        persistMessage(TeamMessageRow(teamId = teamId, botId = bot?.id ?: 0L, senderName = name, color = color, text = text, at = at))
        runOnUiThread { if (!isFinishing) renderNow() }
    }

    private fun historyBlock(): String = messages.takeLast(10).joinToString("\n") { m ->
        when {
            m.isUser -> "Corbin: ${m.text.replace(Regex("\\s+"), " ").take(140)}"
            m.botId == 0L -> m.text.replace(Regex("\\s+"), " ").take(140)
            else -> "${m.senderName}: ${m.text.replace(Regex("\\s+"), " ").take(160)}"
        }
    }.take(1400)

    private suspend fun runBot(bot: Bot, prompt: String, rules: org.json.JSONObject, maxSteps: Int, teamName: String, isLead: Boolean): String? {
        val ov = TeamAdminRules.overlayBot(bot, rules)
        val endpoints = BuiltInKeys.normalEndpoints()
        if (endpoints.isEmpty()) return null
        val memory = MemoryService(db, incognito = { false }, botId = bot.id)
        val skills = db.skills(bot.id)
        val others = bots.filter { it.id != bot.id && it.id in (team?.botIds ?: emptyList()) }
        val tools = ToolRunner(
            memory = memory,
            files = fileStore,
            agentName = bot.name,
            depth = 1,
            chatLabel = "Team: $teamName",
            onBlocked = { line -> lifecycleScope.launch { addSystem(line) } },
            permissionBot = ov,
            forceApproval = { tool -> TeamAdminRules.needsApproval(rules, tool) }
        )
        val system = if (isLead) {
            "You are ${bot.name}, the lead bot of team $teamName. " +
                "You split the goal into numbered steps for these bots: ${others.joinToString(", ") { it.name }}. " +
                "For the final answer, give Corbin one short plain answer. Never write answers for other bots. " +
                (if (bot.instructions.isNotBlank()) "Your instructions:\n${bot.instructions.take(600)}\n" else "")
        } else {
            BotPrompt.group(ov, memory.promptBlock(prompt), skills, others, 0, historyBlock())
        }
        val policy = BotModelAllowlist.resolve(endpoints, ov, false)
        if (policy.stopped.isNotBlank()) {
            lifecycleScope.launch { addSystem(policy.stopped) }
            return null
        }
        if (policy.usedFallback && policy.line.isNotBlank()) lifecycleScope.launch { addSystem(policy.line) }
        val eps = policy.endpoints
        val teamAgent = Agent(client)
        return try {
            teamAgent.run(
                endpoints = eps,
                maxSteps = maxSteps,
                history = listOf(ChatMessage("user", prompt)),
                tools = tools,
                system = system,
                onStepStart = { label -> statusText = "${bot.name}: ${label.take(40)}"; runOnUiThread { if (!isFinishing) renderNow() } },
                onStepEnd = { _, _, _ -> },
                onModelSwitch = { line -> lifecycleScope.launch { addSystem(line) } },
                purpose = "Team"
            ).trim().ifBlank { null }
            .also { LastModelUsed.set(JobApp.context, ov.id, teamAgent.lastUsed) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            null
        }
    }

    private fun startRun() {
        if (busy || mode != Mode.NORMAL) return
        val t = team ?: return
        val goal = goalIn?.text?.toString()?.trim().orEmpty()
        if (goal.isEmpty()) { message = "Give the team one goal first."; renderNow(); return }
        if (bots.count { it.id in t.botIds } < TeamAdminRules.MIN_BOTS) { message = "This team needs at least ${TeamAdminRules.MIN_BOTS} active bots."; renderNow(); return }
        if (db.teamMessages(teamId).lastOrNull { it.isUser && it.text == goal } != null && messages.lastOrNull()?.isUser == true && messages.lastOrNull()?.text == goal) {
            // avoid double tap; continue
        }
        closeKeyboard()
        val at = System.currentTimeMillis()
        persistMessage(TeamMessageRow(teamId = teamId, senderName = "You", text = goal, isUser = true, at = at))
        goalIn = null
        busy = true
        statusText = "Team is working..."
        renderNow()
        lifecycleScope.launch {
            try {
                val rules = TeamAdminRules.normalizeRules(t.rulesJson, bots)
                val limit = TeamAdminRules.stepLimit(rules)
                val members = t.botIds.mapNotNull { id -> bots.firstOrNull { it.id == id } }
                val lead = TeamAdminRules.selectLead(t, bots) ?: return@launch
                if (BuiltInKeys.normalEndpoints().isEmpty()) {
                    addSystem("This build has no built-in model key, so the team cannot answer.")
                    return@launch
                }
                val run = TeamRunner.run(
                    team = t, bots = bots, goal = goal,
                    askLead = { bot, prompt ->
                        val leadBot = members.firstOrNull { it.id == bot.id } ?: lead
                        runBot(leadBot, prompt, rules, if (prompt.startsWith("You are the lead bot") && prompt.contains("Break the goal")) 3 else 4, t.name, true)
                    },
                    askStep = { bot, step, g -> runBot(bot, TeamAdminRules.stepPrompt(bot, step.step, g), rules, limit, t.name, false) },
                    addSystem = { line -> addSystem(line) },
                    addBubble = { name, color, text -> addBubble(name, color, text) }
                )
                val saved = run.copy(id = db.addTeamRun(run))
                latestRun = saved
                SyncHooks.saved()
                statusText = ""
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                addSystem("The team run stopped: ${e.message ?: "unknown error"}")
                statusText = ""
            } finally {
                busy = false
                if (!isFinishing) renderNow()
            }
        }
    }

    override fun renderNow() {
        column.removeAllViews()
        if (mode == Mode.ABLITERATED) {
            val c = card()
            c.addView(label(TeamAdminRules.OFF_LINE, 17f, palette.textPrimary, true))
            c.addView(label(TeamAdminRules.OFF_BODY, 14f, palette.textSecondary).apply { layoutParams = gapTop(4) })
            addCard(c)
            return
        }
        val t = team ?: run {
            addCard(card().apply { addView(label("That team was not found.", 14f, palette.textSecondary)) })
            return
        }
        statusCard(message)
        val lead = TeamAdminRules.selectLead(t, bots)
        val head = card()
        head.addView(label(t.name, 17f, palette.textPrimary, true))
        head.addView(label("Lead: ${lead?.name ?: "not set"}", 13.5f, palette.accentTop, true).apply { layoutParams = gapTop(3) })
        head.addView(label(TeamAdminRules.rulesSummary(t, bots), 12f, palette.textSecondary).apply { layoutParams = gapTop(3) })
        addCard(head)
        if (messages.isEmpty()) {
            addCard(card().apply { addView(label("Give one goal below. The lead splits it into steps and hands them to the team.", 13.5f, palette.textSecondary)) })
        }
        for (m in messages) {
            val c = card()
            if (m.isUser) {
                c.addView(label("You", 12.5f, palette.textSecondary, true))
                c.addView(label(m.text, 14.5f, palette.textOnCard).apply { layoutParams = gapTop(2) })
            } else if (m.botId == 0L) {
                c.addView(label(m.text, 12.5f, palette.textSecondary))
            } else {
                c.addView(label(m.senderName, 12.5f, BotColors.of(m.color), true))
                c.addView(label(m.text, 14.5f, palette.textOnCard).apply { layoutParams = gapTop(2) })
            }
            addCard(c)
        }
        latestRun?.let { run ->
            val rows = TeamAdminRules.tableRows(run.tableJson)
            if (rows.isNotEmpty()) {
                val tc = card()
                tc.tag = "team_run_table"
                tc.addView(label("Who did what", 15f, palette.textPrimary, true))
                for ((b, step, res) in rows) {
                    tc.addView(label("$b · $step", 13f, palette.textOnCard, true).apply { layoutParams = gapTop(6) })
                    tc.addView(label(res, 12.5f, palette.textSecondary))
                }
                tc.addView(label(TeamAdminRules.costLine(run), 12f, palette.textSecondary).apply { layoutParams = gapTop(6) })
                addCard(tc)
            }
        }
        if (statusText.isNotBlank()) {
            val sc = card()
            sc.addView(label(statusText, 13f, palette.accentTop, true))
            addCard(sc)
        }
        val goCard = card()
        goCard.addView(label("One goal for the team", 14.5f, palette.textPrimary, true))
        goalIn = field("For example: check this week's spending and draft a short note", goalIn?.text?.toString().orEmpty(), multiline = true)
        goalIn?.tag = "team_goal"
        goCard.addView(goalIn)
        val go = button(if (busy) "Team is working…" else "Run team goal")
        go.tag = "team_run_go"
        go.isEnabled = !busy
        go.setOnClickListener { startRun() }
        goCard.addView(go, gapTop(10))
        addCard(goCard)
    }
}
