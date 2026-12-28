package com.corbin.pocketagent

import android.graphics.Typeface
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.Spinner
import android.widget.TextView
import android.widget.Toast
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Piece 63: one automation screen for all triggers, grouped, with every state visible at a glance. */
class TriggersActivity : RookScreen("Triggers") {
    private lateinit var engine: EventTriggerEngine
    private lateinit var scope: CoroutineScope

    private var selectedKind = EventTriggerRules.KIND_GITHUB
    private var editing: EventTrigger? = null
    private var githubRepos: List<String> = emptyList()
    private var repoLoadStarted = false

    private var kindSpinner: Spinner? = null
    private var nameField: EditText? = null
    private var repoField: EditText? = null
    private var repoSpinner: Spinner? = null
    private var eventSpinner: Spinner? = null
    private var slackEventSpinner: Spinner? = null
    private var branchField: EditText? = null
    private var channelField: EditText? = null
    private var keywordField: EditText? = null
    private var urlField: EditText? = null
    private var promptField: EditText? = null
    private var botSpinner: Spinner? = null
    private var intervalSpinner: Spinner? = null
    private var slackField: EditText? = null

    override fun onCreateScreen() {
        scope = CoroutineScope(Dispatchers.Main)
        GitHubSession.store = GitHubSession.store ?: PrefsGitHubStore(this)
        engine = EventTriggerEngine.fromContext(this)
        if (mode == Mode.ABLITERATED) {
            column.addView(label("Triggers are off in Abliterated mode.", 17f, palette.textPrimary, true))
            column.addView(label("No trigger is read, run or written. Switch to Normal to open triggers.", 14f, palette.textSecondary).apply { setPadding(0, dp(6), 0, 0) })
            return
        }
        rebuildList()
        loadRepos()
    }

    override fun onResume() {
        super.onResume()
        if (mode == Mode.NORMAL && ::engine.isInitialized) rebuildList()
    }

    override fun renderNow() {
        if (mode == Mode.ABLITERATED) {
            column.removeAllViews()
            column.addView(label("Triggers are off in Abliterated mode.", 17f, palette.textPrimary, true))
            column.addView(label("No trigger is read, run or written. Switch to Normal to open triggers.", 14f, palette.textSecondary).apply { setPadding(0, dp(6), 0, 0) })
        } else if (::engine.isInitialized) rebuildList()
    }

    private fun loadRepos() {
        val token = GitHubSession.store?.token()?.takeIf { it.isNotBlank() } ?: return
        if (repoLoadStarted) return
        repoLoadStarted = true
        scope.launch {
            val list = withContext(Dispatchers.IO) {
                try { GitHubClient(token).repoNames(40) } catch (e: Exception) { emptyList() }
            }
            if (list.isNotEmpty()) {
                githubRepos = list
                if (mode == Mode.NORMAL) rebuildList()
            }
        }
    }

    private fun section(text: String): TextView = label(text, 16f, palette.textPrimary, true).apply { setPadding(0, dp(16), 0, dp(4)) }

    private fun edit(hint: String, value: String, multi: Boolean): EditText = EditText(this).apply {
        this.hint = hint
        setText(value)
        textSize = 14f
        setTextColor(palette.textPrimary)
        setHintTextColor(palette.textSecondary)
        if (multi) { minLines = 2; gravity = Gravity.TOP } else inputType = InputType.TYPE_CLASS_TEXT
    }

    private fun putCard(view: android.view.View) {
        column.addView(view, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { setMargins(0, dp(3), 0, dp(3)) })
    }

    private fun addButtons(card: LinearLayout, buttons: List<Pair<String, () -> Unit>>) {
        var i = 0
        while (i < buttons.size) {
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            for (j in 0 until 2) {
                val b = buttons.getOrNull(i + j) ?: break
                val btn = Button(this).apply {
                    text = b.first
                    textSize = 12f
                    isAllCaps = false
                    stateListAnimator = null
                    Ui.quietButton(this, palette, d, 11f)
                    setOnClickListener { b.second() }
                }
                row.addView(btn, LinearLayout.LayoutParams(0, dp(40), 1f).apply { if (j == 0) setMargins(0, 0, dp(3), 0) else setMargins(dp(3), 0, 0, 0) })
            }
            card.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { setMargins(0, dp(3), 0, 0) })
            i += 2
        }
    }

    private fun statusCard(t: EventTrigger): LinearLayout {
        val c = card()
        c.addView(label(t.name, 15f, palette.textOnCard, true))
        val badges = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, dp(4), 0, 0) }
        badges.addView(label(if (t.enabled) "On" else "Off", 12f, if (t.enabled) palette.textOnCard else palette.textSecondary, true))
        badges.addView(label("  •  ", 12f, palette.textSecondary))
        badges.addView(label(if (t.lastFiredAt > 0L) "Last fired " + EventTriggerRules.formatTime(t.lastFiredAt) else "Never fired", 12f, palette.textSecondary, false))
        c.addView(badges)
        val needsToken = t.kind == EventTriggerRules.KIND_SLACK && !engine.slackTokenSaved()
        if (needsToken) c.addView(label("Needs a token: " + EventTriggerRules.L_SLACK_TOKEN, 12f, palette.errorText, true).apply { setPadding(0, dp(3), 0, 0) })
        if (t.lastError.isNotBlank()) c.addView(label("Failed: " + t.lastError, 12f, palette.errorText, true).apply { setPadding(0, dp(3), 0, 0) })
        if (t.lastCheckLine.isNotBlank() && t.lastError.isBlank()) c.addView(label(t.lastCheckLine, 12f, palette.textSecondary).apply { setPadding(0, dp(3), 0, 0) })
        val summary = when (t.kind) {
            EventTriggerRules.KIND_GITHUB -> {
                val r = EventTriggerRules.splitRepo(t.repo)?.let { it.first + "/" + it.second } ?: t.repo
                "$r  •  ${EventTriggerRules.eventLabel(t.event)}" + (if (t.event == EventTriggerRules.EVENT_PUSH) "  •  branch ${t.branch}" else "") + "  •  every ${t.intervalMin} min"
            }
            EventTriggerRules.KIND_SLACK -> "#${t.channel}  •  " + (if (t.event == EventTriggerRules.EVENT_SLACK_MENTION) "a mention of me" else "any new message") + (if (t.keyword.isNotBlank()) "  •  keyword \"${t.keyword}\"" else "") + "  •  every ${t.intervalMin} min"
            EventTriggerRules.KIND_PAGE -> "${t.url}  •  every ${t.intervalMin} min"
            else -> ""
        }
        c.addView(label(summary, 13f, palette.textOnCard).apply { setPadding(0, dp(4), 0, 0) })
        System.currentTimeMillis()
        val line = when (t.kind) {
            EventTriggerRules.KIND_GITHUB -> EventTriggerRules.fireLine(t.kind, EventTriggerRules.splitRepo(t.repo)?.let { it.first + "/" + it.second } ?: t.repo, t.event)
            EventTriggerRules.KIND_SLACK -> EventTriggerRules.fireLine(t.kind, channel = t.channel, event = t.event)
            else -> EventTriggerRules.fireLine(t.kind)
        }
        c.addView(label("When it fires: " + line, 12f, palette.textSecondary).apply { setPadding(0, dp(4), 0, 0) })
        if (t.lastFiredAt > 0L) c.addView(label("Last result: " + t.lastResult.ifBlank { t.lastLine.ifBlank { "finished." } }, 13f, palette.textOnCard).apply { setPadding(0, dp(3), 0, 0) })
        if (t.lastRunError.isNotBlank() && t.lastRunError != t.lastError) c.addView(label("Last run failed: " + t.lastRunError, 12f, palette.errorText).apply { setPadding(0, dp(3), 0, 0) })
        val note = EventTriggerRules.NOTES[t.kind].orEmpty()
        if (note.isNotBlank()) c.addView(label(note, 12f, palette.textSecondary).apply { setPadding(0, dp(4), 0, 0) })
        if (t.kind == EventTriggerRules.KIND_PAGE) c.addView(label("The first check only sets the baseline.", 12f, palette.textSecondary).apply { setPadding(0, dp(2), 0, 0) })
        if (t.kind == EventTriggerRules.KIND_SLACK && !engine.slackTokenSaved()) c.addView(label("Stays off until a Slack bot token is saved.", 12f, palette.textSecondary).apply { setPadding(0, dp(2), 0, 0) })

        val buttons = ArrayList<Pair<String, () -> Unit>>()
        buttons.add((if (t.enabled) "Turn off" else "Turn on") to {
            scope.launch {
                val res = withContext(Dispatchers.IO) { engine.setEnabled(t.id, !t.enabled) }
                if (!res.ok) Toast.makeText(this@TriggersActivity, res.error, Toast.LENGTH_LONG).show()
                else {
                    withContext(Dispatchers.IO) { EventTriggerEngine.rearmAll(applicationContext) }
                    Toast.makeText(this@TriggersActivity, if (res.trigger?.enabled == true) "Trigger is on." else "Trigger is off.", Toast.LENGTH_SHORT).show()
                }
                rebuildList()
            }
        })
        buttons.add("Run once now" to {
            scope.launch {
                val res = withContext(Dispatchers.IO) { engine.runOnceNow(t.id) }
                Toast.makeText(this@TriggersActivity, if (res.ok) "Test run started." else res.error, Toast.LENGTH_LONG).show()
                rebuildList()
            }
        })
        buttons.add("Check now" to {
            scope.launch {
                val res = withContext(Dispatchers.IO) { engine.checkTrigger(t.id) }
                Toast.makeText(this@TriggersActivity, when {
                    !res.ok -> res.error
                    res.baseline -> "First check only sets the baseline."
                    res.fired > 0 -> "A trigger fired."
                    else -> "Checked. Nothing new."
                }, Toast.LENGTH_LONG).show()
                rebuildList()
            }
        })
        buttons.add("Edit" to { editing = t; selectedKind = t.kind; rebuildList() })
        buttons.add("Delete" to {
            scope.launch {
                withContext(Dispatchers.IO) {
                    engine.deleteTrigger(t.id)
                    EventTriggerEngine.rearmAll(applicationContext)
                }
                Toast.makeText(this@TriggersActivity, "Trigger deleted.", Toast.LENGTH_SHORT).show()
                rebuildList()
            }
        })
        addButtons(c, buttons)
        return c
    }

    private fun rebuildList() {
        if (mode == Mode.ABLITERATED) return
        val scroll = (column.parent as? android.widget.ScrollView)
        val keepY = scroll?.scrollY ?: 0
        column.removeAllViews()
        column.addView(label("Triggers", 20f, palette.textPrimary, true))
        column.addView(label("Automations start on their own from real events and run a real background job that keeps going if you close the app.", 13f, palette.textSecondary).apply { setPadding(0, dp(2), 0, dp(8)) })

        val triggers = engine.triggers()
        val on = triggers.count { it.enabled }
        val never = triggers.count { it.lastFiredAt == 0L }
        val fired = triggers.count { it.lastFiredAt > 0L }
        val failed = triggers.count { it.lastError.isNotBlank() }
        val needs = triggers.count { it.kind == EventTriggerRules.KIND_SLACK && !engine.slackTokenSaved() }

        val overview = card()
        overview.addView(label("On: $on   •   Off: ${triggers.size - on}", 13f, palette.textOnCard, true))
        overview.addView(label("Never fired: $never   •   Last fired: $fired", 13f, palette.textOnCard).apply { setPadding(0, dp(3), 0, 0) })
        overview.addView(label("Failed: $failed   •   Needs a token: $needs", 13f, if (failed + needs > 0) palette.errorText else palette.textOnCard).apply { setPadding(0, dp(3), 0, 0) })
        overview.addView(label("GitHub checks use a saved token when present. Public repositories work without one; a private repository needs a token. Rook polls on each trigger's own 5, 15, 30 or 60 minute interval with a durable background job.", 12f, palette.textSecondary).apply { setPadding(0, dp(5), 0, 0) })
        addButtons(overview, listOf("Check due now" to {
            scope.launch {
                val firedCount = withContext(Dispatchers.IO) { engine.pollDue() }
                Toast.makeText(this@TriggersActivity, if (firedCount > 0) "A trigger fired." else "Checked due triggers. Nothing new.", Toast.LENGTH_SHORT).show()
                rebuildList()
            }
        }))
        putCard(overview)

        // Hidden types: a plain reason, never a dead setup.
        val hiddenCard = card()
        hiddenCard.addView(label("Not on the phone", 15f, palette.textOnCard, true))
        for (h in engine.hiddenKinds()) {
            hiddenCard.addView(label("${h.label} is hidden here", 13f, palette.textOnCard, true).apply { setPadding(0, dp(6), 0, 0) })
            hiddenCard.addView(label(h.reason, 12f, palette.textSecondary).apply { setPadding(0, dp(2), 0, 0) })
        }
        putCard(hiddenCard)

        // Slack token: plain line when needed, stays off until saved.
        column.addView(section("Slack bot token"))
        val slackCard = card()
        slackCard.addView(label(
            if (engine.slackTokenSaved()) "Token saved (${engine.slackTokenMasked()})." else "Needs a token: ${EventTriggerRules.L_SLACK_TOKEN}",
            13f, if (engine.slackTokenSaved()) palette.textOnCard else palette.errorText, true))
        slackField = edit("Paste a Slack bot token (starts with xoxb-)", "", false).apply { inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD }
        slackCard.addView(slackField)
        val slackButtons = ArrayList<Pair<String, () -> Unit>>()
        slackButtons.add((if (engine.slackTokenSaved()) "Replace token" else "Save token") to {
            scope.launch {
                val tok = slackField?.text?.toString().orEmpty().trim()
                if (tok.isEmpty()) { Toast.makeText(this@TriggersActivity, "Paste a Slack bot token first.", Toast.LENGTH_SHORT).show(); return@launch }
                withContext(Dispatchers.IO) { engine.saveSlackToken(tok) }
                Toast.makeText(this@TriggersActivity, "Slack bot token saved.", Toast.LENGTH_SHORT).show()
                rebuildList()
            }
        })
        if (engine.slackTokenSaved()) {
            slackButtons.add("Remove token" to {
                scope.launch {
                    withContext(Dispatchers.IO) {
                        engine.saveSlackToken("")
                        EventTriggerEngine.rearmAll(applicationContext)
                    }
                    Toast.makeText(this@TriggersActivity, "Slack bot token removed. Slack triggers stay off.", Toast.LENGTH_LONG).show()
                    rebuildList()
                }
            })
        }
        addButtons(slackCard, slackButtons)
        putCard(slackCard)

        // Grouped trigger cards with all states visible.
        val groups = listOf(EventTriggerRules.KIND_GITHUB, EventTriggerRules.KIND_SLACK, EventTriggerRules.KIND_PAGE)
        for (kind in groups) {
            val list = triggers.filter { it.kind == kind }
            if (list.isEmpty()) continue
            column.addView(section("${EventTriggerRules.kindLabel(kind)} triggers (${list.size})"))
            for (t in list) putCard(statusCard(t))
        }
        if (triggers.isEmpty()) {
            val empty = card()
            empty.addView(label("No triggers yet. Add one below; it will show its real state here.", 13f, palette.textSecondary))
            putCard(empty)
        }

        // Add or edit form.
        column.addView(section(if (editing != null) "Edit trigger" else "Add a trigger"))
        val form = card()
        val kinds = listOf(EventTriggerRules.KIND_GITHUB, EventTriggerRules.KIND_SLACK, EventTriggerRules.KIND_PAGE)
        kindSpinner = Spinner(this).apply {
            adapter = ArrayAdapter(this@TriggersActivity, android.R.layout.simple_spinner_dropdown_item, kinds.map { EventTriggerRules.kindLabel(it) })
            setSelection(kinds.indexOf(selectedKind).coerceAtLeast(0))
            onItemSelectedListener = object : android.widget.AdapterView.OnItemSelectedListener {
                override fun onItemSelected(parent: android.widget.AdapterView<*>?, view: android.view.View?, position: Int, id: Long) {
                    val chosen = kinds[position]
                    if (chosen != selectedKind) { selectedKind = chosen; editing = null; rebuildList() }
                }
                override fun onNothingSelected(parent: android.widget.AdapterView<*>?) {}
            }
        }
        form.addView(label("What starts it", 12f, palette.textSecondary, true)); form.addView(kindSpinner)
        nameField = edit("Trigger name (optional)", editing?.name.orEmpty(), false).apply { setPadding(0, dp(6), 0, 0) }
        form.addView(label("Name", 12f, palette.textSecondary, true).apply { setPadding(0, dp(6), 0, 0) }); form.addView(nameField)

        val ed = editing
        if (selectedKind == EventTriggerRules.KIND_GITHUB) {
            repoField = edit("owner/repo, public works without a token", ed?.repo.orEmpty(), false)
            form.addView(label("Repository", 12f, palette.textSecondary, true).apply { setPadding(0, dp(6), 0, 0) }); form.addView(repoField)
            if (githubRepos.isNotEmpty()) {
                repoSpinner = Spinner(this).apply { adapter = ArrayAdapter(this@TriggersActivity, android.R.layout.simple_spinner_dropdown_item, githubRepos) }
                form.addView(label("Or pick from your GitHub repositories", 12f, palette.textSecondary, true).apply { setPadding(0, dp(4), 0, 0) }); form.addView(repoSpinner)
                val use = Button(this).apply {
                    text = "Use picked repository"; textSize = 12f; isAllCaps = false; stateListAnimator = null
                    Ui.quietButton(this, palette, d, 11f)
                    setOnClickListener { repoField?.setText(repoSpinner?.selectedItem?.toString().orEmpty()) }
                }
                form.addView(use, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(38)))
            } else {
                form.addView(label(
                    if (GitHubSession.store?.token().isNullOrBlank()) "GitHub is not connected on this phone. Type owner/repo above; public repositories still work without a token."
                    else "Your GitHub repositories are loading. You can type owner/repo now.", 12f, palette.textSecondary).apply { setPadding(0, dp(4), 0, 0) })
            }
            eventSpinner = Spinner(this).apply {
                adapter = ArrayAdapter(this@TriggersActivity, android.R.layout.simple_spinner_dropdown_item, EventTriggerRules.EVENTS.map { EventTriggerRules.eventLabel(it) })
                setSelection(EventTriggerRules.EVENTS.indexOf(ed?.event ?: EventTriggerRules.EVENT_ISSUE).coerceAtLeast(0))
            }
            form.addView(label("GitHub event", 12f, palette.textSecondary, true).apply { setPadding(0, dp(6), 0, 0) }); form.addView(eventSpinner)
            branchField = edit("branch, like main (push only)", ed?.branch ?: "main", false)
            form.addView(label("Branch for a push", 12f, palette.textSecondary, true).apply { setPadding(0, dp(6), 0, 0) }); form.addView(branchField)
        } else if (selectedKind == EventTriggerRules.KIND_SLACK) {
            slackEventSpinner = Spinner(this).apply {
                adapter = ArrayAdapter(this@TriggersActivity, android.R.layout.simple_spinner_dropdown_item, EventTriggerRules.SLACK_EVENTS.map { EventTriggerRules.eventLabel(it) })
                setSelection(EventTriggerRules.SLACK_EVENTS.indexOf(ed?.event ?: EventTriggerRules.EVENT_SLACK_MESSAGE).coerceAtLeast(0))
            }
            form.addView(label("What starts it", 12f, palette.textSecondary, true).apply { setPadding(0, dp(6), 0, 0) }); form.addView(slackEventSpinner)
            channelField = edit("channel, like general", ed?.channel.orEmpty(), false)
            keywordField = edit("keyword (optional)", ed?.keyword.orEmpty(), false)
            form.addView(label("Channel", 12f, palette.textSecondary, true).apply { setPadding(0, dp(6), 0, 0) }); form.addView(channelField)
            form.addView(label("Optional keyword", 12f, palette.textSecondary, true).apply { setPadding(0, dp(6), 0, 0) }); form.addView(keywordField)
            if (!engine.slackTokenSaved()) form.addView(label("Needs a token: ${EventTriggerRules.L_SLACK_TOKEN} It stays off until a token is saved.", 12f, palette.errorText, true).apply { setPadding(0, dp(6), 0, 0) })
        } else {
            urlField = edit("https://example.com/page", ed?.url.orEmpty(), false)
            form.addView(label("Page address", 12f, palette.textSecondary, true).apply { setPadding(0, dp(6), 0, 0) }); form.addView(urlField)
            form.addView(label("Rook hashes the visible text after the cookie and consent cleanup. The first check only sets the baseline.", 12f, palette.textSecondary).apply { setPadding(0, dp(4), 0, 0) })
        }

        intervalSpinner = Spinner(this).apply {
            adapter = ArrayAdapter(this@TriggersActivity, android.R.layout.simple_spinner_dropdown_item, EventTriggerRules.INTERVALS.map { "Every $it minutes" })
            setSelection(EventTriggerRules.INTERVALS.indexOf(ed?.intervalMin ?: 15).coerceAtLeast(0))
        }
        form.addView(label("Check interval", 12f, palette.textSecondary, true).apply { setPadding(0, dp(6), 0, 0) }); form.addView(intervalSpinner)

        val bots = try { MemoryDb(this).bots().filter { !it.archived } } catch (e: Exception) { emptyList() }
        val botList = if (bots.isEmpty()) listOf(Bot(1, "Rook", "", "blue")) else bots
        botSpinner = Spinner(this).apply {
            adapter = ArrayAdapter(this@TriggersActivity, android.R.layout.simple_spinner_dropdown_item, botList.map { it.name })
            val idx = botList.indexOfFirst { it.id == (ed?.botId ?: 1L) }
            setSelection(if (idx >= 0) idx else 0)
        }
        form.addView(label("Bot that runs", 12f, palette.textSecondary, true).apply { setPadding(0, dp(6), 0, 0) }); form.addView(botSpinner)

        form.addView(label("What should the bot do?", 12f, palette.textSecondary, true).apply { setPadding(0, dp(6), 0, 0) })
        promptField = edit("For example: read the issue and tell me what to fix first", ed?.prompt.orEmpty(), true)
        form.addView(promptField)

        val saveButtons = ArrayList<Pair<String, () -> Unit>>()
        saveButtons.add((if (ed != null) "Save changes" else "Save trigger") to { saveForm(botList) })
        if (ed != null) saveButtons.add("Cancel" to { editing = null; rebuildList() })
        addButtons(form, saveButtons)
        putCard(form)

        val events = engine.history(8)
        column.addView(section("Recent trigger fires (${events.size})"))
        if (events.isEmpty()) column.addView(label("No trigger has fired yet. Times show only when a real event fires.", 13f, palette.textSecondary))
        for (ev in events) {
            val c = card()
            c.addView(label((if (ev.ok) "Fired" else "Failed") + "  •  " + EventTriggerRules.formatTime(ev.at) + "  •  " + ev.triggerName, 13f, palette.textOnCard, true))
            c.addView(label(ev.line, 13f, palette.textOnCard).apply { setPadding(0, dp(2), 0, 0) })
            c.addView(label(ev.result, 12f, if (ev.ok) palette.textSecondary else palette.errorText).apply { setPadding(0, dp(2), 0, 0) })
            putCard(c)
        }
        if (keepY > 0) column.post { scroll?.scrollTo(0, keepY) }
    }

    private fun saveForm(bots: List<Bot>) {
        val ed = editing
        val repo = repoField?.text?.toString().orEmpty().trim()
        val event = if (selectedKind == EventTriggerRules.KIND_SLACK) EventTriggerRules.SLACK_EVENTS.getOrElse(slackEventSpinner?.selectedItemPosition ?: 0) { EventTriggerRules.EVENT_SLACK_MESSAGE } else EventTriggerRules.EVENTS.getOrElse(eventSpinner?.selectedItemPosition ?: 0) { EventTriggerRules.EVENT_ISSUE }
        val channel = channelField?.text?.toString().orEmpty().trim()
        val name = nameField?.text?.toString().orEmpty().trim().ifBlank {
            EventTriggerRules.defaultName(selectedKind, repo, event, channel)
        }
        val bot = bots.getOrNull(botSpinner?.selectedItemPosition ?: 0) ?: bots.firstOrNull() ?: Bot(1, "Rook", "", "blue")
        val interval = EventTriggerRules.INTERVALS.getOrElse(intervalSpinner?.selectedItemPosition ?: 1) { 15 }
        val input = EventTrigger(
            id = ed?.id ?: "",
            name = name,
            kind = selectedKind,
            enabled = ed?.enabled ?: true,
            botId = bot.id,
            botName = bot.name,
            prompt = promptField?.text?.toString().orEmpty(),
            intervalMin = interval,
            repo = repo,
            event = event,
            branch = branchField?.text?.toString().orEmpty().ifBlank { "main" },
            channel = channel,
            keyword = keywordField?.text?.toString().orEmpty().trim(),
            url = urlField?.text?.toString().orEmpty().trim()
        )
        val res = engine.saveTrigger(input)
        if (!res.ok) { Toast.makeText(this, res.error, Toast.LENGTH_LONG).show(); return }
        Toast.makeText(this, res.notice.ifBlank { "Trigger saved." }, Toast.LENGTH_LONG).show()
        editing = null
        val saved = res.trigger
        scope.launch {
            withContext(Dispatchers.IO) {
                if (saved != null) EventTriggerEngine.scheduleTrigger(applicationContext, saved, immediate = true)
                EventTriggerEngine.rearmAll(applicationContext)
            }
            rebuildList()
        }
    }
}
