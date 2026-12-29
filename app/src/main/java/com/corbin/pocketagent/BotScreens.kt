package com.corbin.pocketagent

import android.app.AlertDialog
import android.content.ClipData
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** Small shared helpers for the v1.3.0 screens. */
internal object BotUi {
    fun chip(activity: AppCompatActivity, palette: Palette, text: String, selected: Boolean, color: Int = palette.accentTop): TextView =
        TextView(activity).apply {
            this.text = text
            textSize = 13f
            setTextColor(if (selected) palette.accentText else palette.textPrimary)
            background = if (selected) Ui.gradient(activity.resources.displayMetrics.density, palette.accentTop, palette.accentBottom, null, 0f, 12f)
            else Ui.rounded(activity.resources.displayMetrics.density, palette.trackFill, palette.cardStroke, 1f, 12f)
            setPadding((12 * activity.resources.displayMetrics.density).toInt(), (7 * activity.resources.displayMetrics.density).toInt(), (12 * activity.resources.displayMetrics.density).toInt(), (7 * activity.resources.displayMetrics.density).toInt())
            isClickable = true
        }

    fun wrapChips(activity: AppCompatActivity, chips: List<View>): LinearLayout {
        val row = LinearLayout(activity).apply { orientation = LinearLayout.HORIZONTAL }
        val params = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            marginEnd = (6 * activity.resources.displayMetrics.density).toInt()
        }
        for (c in chips.take(3)) row.addView(c, params)
        return row
    }

    fun date(at: Long): String = SimpleDateFormat("MMM d, HH:mm", Locale.US).format(Date(at))
}

/** Reads the readable preview of a stored file. Works offline, never touches the network. */
internal object FileTexts {
    fun read(file: File, kind: String): String {
        return try {
            when (kind) {
                LibraryRules.IMAGE -> {
                    val b = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                    BitmapFactory.decodeFile(file.absolutePath, b)
                    if (b.outWidth > 0) "${b.outWidth}x${b.outHeight}" else ""
                }
                LibraryRules.SHEET -> {
                    when (file.name.substringAfterLast('.', "").lowercase(Locale.US)) {
                        "csv", "tsv" -> file.readText().take(4000)
                        "xlsx" -> SheetReader.readXlsx(file.readBytes()).joinToString(" ") { sh -> sh.name + " " + SheetReader.toMarkdown(sh.rows.take(8), 12) }.take(4000)
                        else -> ""
                    }
                }
                LibraryRules.SLIDE -> SheetReader.readPptx(file.readBytes()).joinToString(" ") { it.replace("\n", " ") }.take(4000)
                LibraryRules.OTHER -> ""
                else -> file.readText().take(4000)
            }
        } catch (e: Exception) {
            ""
        }
    }
}

// =====================================================================================
// Bots screen: create, rename, recolour, archive, switch, group chats
// =====================================================================================
class BotsActivity : RookScreen("Bots") {
    private lateinit var db: MemoryDb
    private var formOpen = false
    private var editId = -1L
    private var nameIn: EditText? = null
    private var jobIn: EditText? = null
    private var instructionsIn: EditText? = null
    private var formNameDraft: String? = null
    private var formJobDraft: String? = null
    private var formInstructions: String = ""
    private var formModel: String = ""
    private var formDenyApps: MutableSet<String> = mutableSetOf()
    private var formDenyTools: MutableSet<String> = mutableSetOf()
    private var templateKey: String = "blank"
    private var notifyOn: Boolean = true
    private var color: String = "blue"
    private var groupFormOpen = false
    private var groupEditId = -1L
    private var groupEveryone = false
    private var groupNameSeed = ""
    private var groupNameIn: EditText? = null
    private var groupPick = mutableSetOf<Long>()
    private var leadChecked = false
    private var botQuery: String = ""
    private val importLauncher = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> handleImport(uri) }

    private fun applyTemplate(key: String) {
        val t = BotTemplates.byKey(key)
        templateKey = t.key
        formNameDraft = if (t.key == "blank") "" else t.label
        formJobDraft = t.job
        formInstructions = t.instructions
        formModel = t.model
        formDenyApps = t.denyApps.toMutableSet()
        formDenyTools = t.denyTools.toMutableSet()
        notifyOn = t.notify
        color = t.color
        nameIn = null; jobIn = null; instructionsIn = null
    }

    private fun resetForm() {
        formOpen = false
        editId = -1L
        leadChecked = false
        applyTemplate("blank")
    }

    private fun captureForm() {
        nameIn?.text?.toString()?.let { formNameDraft = it }
        jobIn?.text?.toString()?.let { formJobDraft = it }
        instructionsIn?.text?.toString()?.let { formInstructions = it }
    }

    private fun addBotRecord(b: Bot): Long = db.addBot(
        b.name, b.job, b.color, System.currentTimeMillis(), b.notify, b.model, b.denyApps, b.denyVault, b.denyTools, b.instructions, b.paused
    )

    private fun handleImport(uri: android.net.Uri?) {
        if (uri == null) return
        val text = try {
            contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }.orEmpty()
        } catch (e: Exception) { "" }
        val res = BotTemplates.importBot(text, db.bots(), System.currentTimeMillis())
        val b = res.bot
        if (b == null) {
            message = res.error
        } else {
            addBotRecord(b)
            db.ensureLead()
            SyncHooks.saved()
            message = BotTemplates.importedLine(b)
        }
        renderNow()
    }

    override fun onCreateScreen() {
        db = MemoryDb(this)
        applyTemplate("blank")
        if (mode == Mode.NORMAL && intent.getBooleanExtra("new_bot", false)) {
            formOpen = true
            editId = -1L
        }
        renderNow()
    }

    override fun onResume() {
        super.onResume()
        if (created) renderNow()
    }

    override fun renderNow() {
        column.removeAllViews()
        statusCard(message)
        val bots = db.bots()
        val incognito = mode == Mode.ABLITERATED
        column.addView(label(
            if (incognito) "Abliterated mode belongs to the phone, not a bot. Bots, memory and skills are off here. Abliterated mode has no groups, no group history, no lead check-ins and no notifications."
            else "Each bot has its own chat, memory shelf and skills. Tap a bot name in the chat header to come back here. One bot is the lead (Rook by default) and opens check-ins. Rook cannot be deleted.",
            14f, palette.textSecondary
        ))
        val activeId = BotRules.resolveActive(bots, BotPrefs.active(this)).id

        // Piece 73: bot list by group with search.
        if (!incognito) {
            val search = EditText(this).apply {
                hint = "Search bots by name or job"
                setText(botQuery)
                isSingleLine = true
                textSize = 14f
                setTextColor(palette.inputText)
                setHintTextColor(palette.inputHint)
                background = Ui.gradient(d, palette.inputFill, palette.inputFill, palette.inputStroke, 1f, 22f)
                setPadding(dp(14), dp(9), dp(14), dp(9))
                setOnEditorActionListener { _, _, _ -> botQuery = text.toString(); renderNow(); true }
                setOnFocusChangeListener { _, has -> if (!has && text.toString() != botQuery) { botQuery = text.toString(); renderNow() } }
            }
            column.addView(search, gapTop(10))
        }

        // Tabs on the bots screen: Bots list and the active bot's private Library.
        val tabs = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val botsTab = BotUi.chip(this@BotsActivity, palette, "Bots", true)
        botsTab.setOnClickListener { renderNow() }
        tabs.addView(botsTab, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(4) })
        val libTab = BotUi.chip(this@BotsActivity, palette, "Library", false)
        libTab.setOnClickListener {
            startActivity(Intent(this, LibraryActivity::class.java).putExtra("mode", mode.name).putExtra("bot_id", activeId))
        }
        tabs.addView(libTab, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dp(4) })
        column.addView(tabs, gapTop(10))

        // Piece 62: honest background status place.
        if (!incognito) {
            val bgRuns = try { db.runs(20).filter { it.status == RunQueueStatus.QUEUED || it.status == RunQueueStatus.RUNNING || it.status == RunQueueStatus.INTERRUPTED } } catch (e: Exception) { emptyList() }
            if (bgRuns.isNotEmpty()) {
                val bgCard = card()
                bgCard.addView(label("Background runs", 16f, palette.textPrimary, true))
                for (r in bgRuns.take(5)) {
                    bgCard.addView(label("${RunQueueRules.oneLine(r.prompt, 48)} · ${RunQueueRules.rowLine(r)}", 13f, palette.textSecondary).apply { layoutParams = gapTop(6) })
                }
                addCard(bgCard)
            }
        }

        if (!incognito) {
            val marketBtn = button("Marketplace — Shared by me, Added by me and the gallery", false)
            marketBtn.tag = "marketplace_row"
            marketBtn.setOnClickListener {
                startActivity(Intent(this@BotsActivity, MarketplaceActivity::class.java).putExtra("mode", mode.name))
            }
            column.addView(marketBtn, gapTop(8))
            val newBtn = button(if (formOpen) "Close form" else "New bot", !formOpen)
            newBtn.setOnClickListener {
                if (formOpen) resetForm() else { resetForm(); formOpen = true }
                renderNow()
            }
            column.addView(newBtn, gapTop(12))
            val importBtn = button("Import bot", false)
            importBtn.tag = "import_bot"
            importBtn.setOnClickListener {
                startActivity(Intent(this@BotsActivity, MarketplaceActivity::class.java).putExtra("mode", mode.name).putExtra("import_now", true))
            }
            column.addView(importBtn, gapTop(8))
        }

        if (formOpen && !incognito) {
            captureForm()
            val c = card()
            val editBot = if (editId > 0) db.bot(editId) else null
            c.addView(label(if (editId > 0) "Edit bot" else "Create a bot", 16f, palette.textPrimary, true))
            if (editId <= 0) {
                c.addView(label("Start from a template", 13f, palette.textSecondary).apply { layoutParams = gapTop(10) })
                for (chunk in BotTemplates.ALL.chunked(2)) {
                    val line = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
                    for (t in chunk) {
                        val chip = BotUi.chip(this@BotsActivity, palette, t.label, templateKey == t.key)
                        chip.tag = "template_${t.key}"
                        chip.setOnClickListener {
                            captureForm()
                            applyTemplate(t.key)
                            renderNow()
                        }
                        line.addView(chip, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(4) })
                    }
                    c.addView(line, gapTop(4))
                }
                val chosen = BotTemplates.byKey(templateKey)
                if (chosen.job.isNotBlank()) c.addView(label(chosen.job, 12.5f, palette.textSecondary).apply { layoutParams = gapTop(4) })
            }
            nameIn = field("Name", nameIn?.text?.toString() ?: formNameDraft ?: editBot?.name.orEmpty())
            jobIn = field("One-line job (what is this bot for?)", jobIn?.text?.toString() ?: formJobDraft ?: editBot?.job.orEmpty())
            instructionsIn = field("Instructions (how should this bot work?)", instructionsIn?.text?.toString() ?: formInstructions.ifBlank { editBot?.instructions.orEmpty() }, multiline = true)
            c.addView(nameIn, gapTop(8))
            c.addView(jobIn, gapTop(8))
            c.addView(label("Instructions", 13f, palette.textSecondary).apply { layoutParams = gapTop(8) })
            c.addView(instructionsIn, gapTop(4))
            if (editBot != null) {
                leadChecked = editBot.lead
                val leadCheck = CheckBox(this).apply {
                    text = "Lead bot (opens check-ins and coordinates)"
                    isChecked = leadChecked
                    setTextColor(palette.textPrimary)
                    textSize = 15f
                    setOnCheckedChangeListener { _, checked -> leadChecked = checked }
                }
                c.addView(leadCheck, gapTop(8))
                c.addView(label("Only one bot is the lead. Rook is the lead by default.", 12f, palette.textSecondary))
                notifyOn = editBot.notify
            }
            val notifyCheck = CheckBox(this).apply {
                text = "Notify me"
                isChecked = notifyOn
                setTextColor(palette.textPrimary)
                textSize = 15f
                setOnCheckedChangeListener { _, checked -> notifyOn = checked }
            }
            c.addView(notifyCheck, gapTop(8))
            c.addView(label("When off, results, questions and approval requests from this bot do not post a notification. The chat still shows them.", 12f, palette.textSecondary))
            c.addView(label("Colour", 13f, palette.textSecondary).apply { layoutParams = gapTop(10) })
            val colorRow = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            for (chunk in BotColors.keys.chunked(3)) {
                val line = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
                for (k in chunk) {
                    val chip = BotUi.chip(this@BotsActivity, palette, BotColors.label(k), color == k)
                    chip.setOnClickListener { captureForm(); color = k; renderNow() }
                    line.addView(chip, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(4) })
                }
                colorRow.addView(line, gapTop(4))
            }
            c.addView(colorRow, gapTop(6))

            val sharedModelEndpoints = BuiltInKeys.normalEndpoints()
            val missingModel = formModel.isNotBlank() && !BotModelRules.available(sharedModelEndpoints, formModel)
            c.addView(label("Model", 14.5f, palette.textPrimary, true).apply { layoutParams = gapTop(12) })
            val modelGroup = RadioGroup(this).apply { orientation = RadioGroup.VERTICAL; layoutParams = gapTop(2) }
            fun modelRadio(value: String, text: String) {
                val checked = if (value.isEmpty()) (formModel.isBlank() || missingModel)
                    else (!missingModel && BotModelRules.keyOfChoice(formModel) == BotModelRules.keyOfChoice(value))
                val rb = RadioButton(this).apply {
                    id = View.generateViewId()
                    this.text = text
                    textSize = 14f
                    setTextColor(palette.textPrimary)
                    isChecked = checked
                    buttonTintList = ColorStateList.valueOf(palette.accentTop)
                    setOnCheckedChangeListener { _, on -> if (on) formModel = value }
                }
                modelGroup.addView(rb)
            }
            modelRadio("", BotModelRules.SHARED_LABEL)
            for (ep in sharedModelEndpoints) modelRadio(BotModelRules.key(ep), BotModelRules.optionLabel(ep))
            c.addView(modelGroup)
            if (missingModel) c.addView(label(BotModelRules.MISSING_LINE, 12f, palette.warningText).apply { layoutParams = gapTop(2) })

            c.addView(label("Permissions", 14.5f, palette.textPrimary, true).apply { layoutParams = gapTop(12) })
            val permLine = if (formDenyApps.isEmpty() && formDenyTools.isEmpty()) BotPermissions.DEFAULT_LINE else BotPermissions.OFF_LINE
            c.addView(label(permLine, 12.5f, palette.textSecondary))
            c.addView(label("Apps", 13f, palette.textSecondary).apply { layoutParams = gapTop(8) })
            for (app in BotPermissions.APPS) {
                val cb = CheckBox(this).apply {
                    text = "${app.label} — ${app.help}"
                    textSize = 13f
                    setTextColor(palette.textPrimary)
                    isChecked = app.key !in formDenyApps
                    tag = "new_perm_app_${app.key}"
                    setOnCheckedChangeListener { _, on -> formDenyApps = if (on) (formDenyApps - app.key).toMutableSet() else (formDenyApps + app.key).toMutableSet() }
                }
                c.addView(cb)
            }
            c.addView(label("Tools", 13f, palette.textSecondary).apply { layoutParams = gapTop(8) })
            for (tool in BotPermissions.TOOL_NAMES) {
                val cb = CheckBox(this).apply {
                    text = tool
                    textSize = 13f
                    setTextColor(palette.textPrimary)
                    isChecked = tool !in formDenyTools
                    tag = "new_perm_tool_$tool"
                    setOnCheckedChangeListener { _, on -> formDenyTools = if (on) (formDenyTools - tool).toMutableSet() else (formDenyTools + tool).toMutableSet() }
                }
                c.addView(cb)
            }
            c.addView(label("Vault access starts with every saved login allowed. Change it in this bot's Settings after saving.", 12f, palette.textSecondary).apply { layoutParams = gapTop(4) })

            val save = button(if (editId > 0) "Save changes" else "Create bot")
            save.tag = "save_bot"
            save.setOnClickListener {
                closeKeyboard()
                val name = nameIn?.text?.toString().orEmpty().trim()
                val job = jobIn?.text?.toString().orEmpty().trim()
                val instructions = instructionsIn?.text?.toString().orEmpty().trim()
                val err = BotRules.validate(name, job, bots, editId) ?: if (instructions.length > BotTemplates.MAX_INSTRUCTIONS) "Keep the instructions to ${BotTemplates.MAX_INSTRUCTIONS} letters or less." else null
                if (err != null) {
                    captureForm()
                    message = err
                } else {
                    val chosenModel = if (formModel.isNotBlank() && !BotModelRules.available(sharedModelEndpoints, formModel)) "" else formModel
                    if (editId > 0) {
                        db.updateBot(editId, name, job, color, notifyOn, model = chosenModel, denyApps = BotPermissions.encodeDeny(formDenyApps), denyTools = BotPermissions.encodeDeny(formDenyTools), instructions = instructions)
                        if (leadChecked) db.setLead(editId) else db.ensureLead()
                        SyncHooks.saved()
                        message = if (leadChecked) "Saved $name. It is the lead bot." else "Saved $name."
                    } else {
                        val id = db.addBot(name, job, color, System.currentTimeMillis(), notifyOn, chosenModel, BotPermissions.encodeDeny(formDenyApps), "", BotPermissions.encodeDeny(formDenyTools), instructions)
                        db.ensureLead()
                        SyncHooks.saved()
                        message = "Created $name. Tap Switch to chat with it."
                        if (id > 0) BotPrefs.setActive(this, BotPrefs.active(this))
                    }
                    resetForm()
                }
                renderNow()
            }
            val cancel = button("Cancel", false)
            cancel.setOnClickListener { resetForm(); renderNow() }
            c.addView(buttonRow(save, cancel))
            addCard(c)
        }

        val waitingNow = if (incognito) emptyList() else try { db.waitingApprovals() } catch (e: Exception) { emptyList() }
        val q = botQuery.trim().lowercase()
        val matching = bots.filter { q.isBlank() || it.name.lowercase().contains(q) || it.job.lowercase().contains(q) }
        val botGroups = listOf(
            "Lead" to matching.filter { it.lead && !it.archived },
            "Bots" to matching.filter { !it.lead && !it.paused && !it.archived },
            "Paused" to matching.filter { !it.lead && it.paused && !it.archived },
            "Hidden" to matching.filter { it.hidden && !it.archived },
            "Archived" to matching.filter { it.archived }
        )
        if (matching.isEmpty()) column.addView(label("No bots match that search.", 13.5f, palette.textSecondary).apply { layoutParams = gapTop(10) })
        for ((groupName, groupBots) in botGroups) {
            if (groupBots.isEmpty()) continue
            column.addView(label(groupName, 13f, palette.textSecondary, true).apply { layoutParams = gapTop(12) })
            for (b in groupBots) {
            val c = card()
            val waitCount = if (incognito) 0 else BotPresenceRules.waitingFor(waitingNow, b.id, b.name)
            val working = !incognito && (BotPresenceRules.workingFor(db.openTasksForBot(b.id)) || try { db.activeRuns().any { it.botId == b.id } } catch (e: Exception) { false })
            val presence = BotPresenceRules.status(b, waitCount, working)
            val runsForBot = if (incognito) emptyList() else try { db.runs(30).filter { it.botId == b.id } } catch (e: Exception) { emptyList() }
            val live = ChatOrgRules.liveState(b, runsForBot, waitCount, working)
            val unread = if (incognito) 0 else ChatOrgRules.unreadForBot(try { db.sessions(false) } catch (e: Exception) { emptyList() }, b.id) + waitCount
            val head = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
            val avatar = Ui.avatar(this, b.name, b.color, 42f, d)
            head.addView(avatar, LinearLayout.LayoutParams(dp(42), dp(42)))
            val who = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            val nameRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
            nameRow.addView(label(b.name, 16f, palette.textPrimary, true), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            if (unread > 0) {
                val badge = TextView(this).apply {
                    text = unread.toString()
                    textSize = 11f
                    setTypeface(typeface, Typeface.BOLD)
                    setTextColor(palette.accentText)
                    gravity = Gravity.CENTER
                    minWidth = dp(22)
                    setPadding(dp(6), dp(2), dp(6), dp(2))
                    background = Ui.rounded(d, palette.accentTop, null, 0f, 11f)
                }
                nameRow.addView(badge, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            }
            who.addView(nameRow)
            who.addView(label(BotPresenceRules.purpose(b.job), 13f, palette.textSecondary).apply { maxLines = 2 })
            val statusRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
            val statusColor = when (presence.key) {
                BotPresenceRules.WORKING -> palette.successText
                BotPresenceRules.WAITING -> palette.warningText
                else -> palette.textSecondary
            }
            val statusDot = View(this).apply { background = Ui.rounded(d, statusColor, null, 0f, 4f) }
            statusRow.addView(statusDot, LinearLayout.LayoutParams(dp(8), dp(8)))
            statusRow.addView(label(live.label, 12f, statusColor).apply { setPadding(dp(5), 0, 0, 0) })
            statusRow.contentDescription = BotPresenceRules.waitingLine(presence)
            who.addView(statusRow, gapTop(3))
            who.addView(label(live.line, 12f, palette.textSecondary).apply { maxLines = 2 })
            head.addView(who, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dp(10) })
            c.addView(head)
            val tag = when {
                b.lead && !b.archived -> "Lead"
                b.id == BotRules.ROOK_ID -> "Primary"
                b.archived -> "Archived"
                b.id == activeId && !incognito -> "Active"
                else -> ""
            }
            if (tag.isNotBlank()) {
                c.addView(BotUi.chip(this, palette, tag, tag == "Active").apply { layoutParams = gapTop(8) })
            }
            val facts = db.factsFor(b.id).size
            val skillCount = db.skills(b.id).size
            val msgs = db.recentMessagesFor(b.id, 1000).size
            c.addView(label("$facts memory fact(s) · $skillCount skill(s) · $msgs chat message(s)", 12f, palette.textSecondary).apply { layoutParams = gapTop(6) })
            if (!b.notify) c.addView(label("Notify me: off", 12f, palette.textSecondary).apply { layoutParams = gapTop(4) })
            if (b.paused) c.addView(label(BotPauseRules.LINE, 12f, palette.warningText).apply { layoutParams = gapTop(4) })
            if (incognito) {
                c.addView(label("Switching and editing are off in Abliterated mode.", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(6) })
                addCard(c)
                continue
            }
            // Piece 74: sidebar section, pin, hide and order controls.
            val secRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            for (name in listOf("Daily", "Work", "Team", "Bots")) {
                val chip = BotUi.chip(this@BotsActivity, palette, name, ChatOrgRules.sectionName(b.section) == name)
                chip.setOnClickListener {
                    db.setBotOrg(b.id, section = name)
                    SyncHooks.saved()
                    message = "Moved ${b.name} to $name."
                    renderNow()
                }
                secRow.addView(chip, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(4) })
            }
            c.addView(label("Sidebar section", 12f, palette.textSecondary).apply { layoutParams = gapTop(10) })
            c.addView(secRow, gapTop(4))
            val orgRow1 = mutableListOf<Button>()
            val pinBtn = button(if (b.pinned) "Unpin" else "Pin", false)
            pinBtn.setOnClickListener { db.setBotOrg(b.id, pinned = !b.pinned); SyncHooks.saved(); message = if (b.pinned) "Unpinned ${b.name}." else "Pinned ${b.name} to the top of its section."; renderNow() }
            orgRow1.add(pinBtn)
            val hideBtn = button(if (b.hidden) "Show bot" else "Hide", false)
            hideBtn.setOnClickListener { db.setBotOrg(b.id, hidden = !b.hidden); SyncHooks.saved(); message = if (b.hidden) "${b.name} is visible again." else "${b.name} hidden from the contact list."; renderNow() }
            orgRow1.add(hideBtn)
            c.addView(buttonRow(*orgRow1.toTypedArray()), gapTop(8))
            val orgRow2 = mutableListOf<Button>()
            val upBtn = button("Up", false)
            upBtn.setOnClickListener {
                for ((id, order) in ChatOrgRules.moveBot(db.bots(), b.id, -1)) db.setBotOrg(id, order = order)
                SyncHooks.saved(); renderNow()
            }
            orgRow2.add(upBtn)
            val downBtn = button("Down", false)
            downBtn.setOnClickListener {
                for ((id, order) in ChatOrgRules.moveBot(db.bots(), b.id, 1)) db.setBotOrg(id, order = order)
                SyncHooks.saved(); renderNow()
            }
            orgRow2.add(downBtn)
            c.addView(buttonRow(*orgRow2.toTypedArray()), gapTop(8))
            c.addView(label("Pinned bots sit first in their section. Hidden bots leave the contact list until you show them. Up and Down set the order you see.", 12f, palette.textSecondary).apply { layoutParams = gapTop(6) })
            val row1 = mutableListOf<Button>()
            if (b.id != activeId && !b.archived) {
                val sw = button("Switch")
                sw.setOnClickListener {
                    BotPrefs.setActive(this, b.id)
                    message = "Switched to ${b.name}. Open the chat to talk with it."
                    renderNow()
                }
                row1.add(sw)
            }
            // Piece 44: Edit moved into one settings page per bot.
            val ed = button("Settings", false)
            ed.setOnClickListener {
                startActivity(Intent(this, BotSettingsActivity::class.java).putExtra("mode", mode.name).putExtra("bot_id", b.id))
            }
            row1.add(ed)
            val sk = button("Skills", false)
            sk.setOnClickListener { startActivity(Intent(this, SkillsActivity::class.java).putExtra("mode", mode.name).putExtra("bot_id", b.id)) }
            row1.add(sk)
            val lib = button("Library", false)
            lib.setOnClickListener { startActivity(Intent(this, LibraryActivity::class.java).putExtra("mode", mode.name).putExtra("bot_id", b.id)) }
            row1.add(lib)
            c.addView(buttonRow(*row1.toTypedArray()))
            if (BotRules.canArchive(b)) {
                val arch = button(if (b.archived) "Unarchive" else "Archive", false)
                arch.setOnClickListener {
                    val wasLead = b.lead && !b.archived
                    db.setBotArchived(b.id, !b.archived)
                    if (wasLead) db.setLead(BotRules.ROOK_ID)
                    db.ensureLead()
                    SyncHooks.saved()
                    if (!b.archived && BotPrefs.active(this) == b.id) BotPrefs.setActive(this, BotRules.ROOK_ID)
                    message = when {
                        b.archived -> "Unarchived ${b.name}."
                        wasLead -> "Archived ${b.name}. Rook is the lead bot again. Its chat, memory and skills are kept."
                        else -> "Archived ${b.name}. Its chat, memory and skills are kept."
                    }
                    renderNow()
                }
                c.addView(arch, gapTop(8))
            } else {
                c.addView(label("Rook is the primary bot and the default lead. It always exists and cannot be archived or deleted.", 12f, palette.textSecondary).apply { layoutParams = gapTop(8) })
            }
            addCard(c)
            }
        }

        // Teams (piece 72)
        val teamsHead = label("Teams", 16f, palette.textPrimary, true).apply { layoutParams = gapTop(20) }
        column.addView(teamsHead)
        val teamsBtn = button("Open Teams")
        teamsBtn.tag = "open_teams"
        teamsBtn.setOnClickListener { startActivity(Intent(this, TeamsActivity::class.java).putExtra("mode", mode.name)) }
        column.addView(teamsBtn, gapTop(8))

        // Group chats
        val head = label("Group chats", 16f, palette.textPrimary, true).apply { layoutParams = gapTop(20) }
        column.addView(head)
        if (incognito) {
            val off = card()
            off.addView(label("Groups: off", 16f, palette.textPrimary, true))
            off.addView(label("Abliterated mode has no groups, no group history, no lead check-ins and no notifications. Switch to Normal to use group chats.", 13f, palette.textSecondary).apply { layoutParams = gapTop(4) })
            addCard(off)
            return
        }
        column.addView(label(
            "2 to 6 bots in one thread. Set who answers to plain text, mention @Name or @everyone, and the lead bot coordinates. A full round has at most 3 bot answers.",
            13f, palette.textSecondary
        ))
        val leadBot = BotRules.leadOf(bots)
        for (t in db.threads()) {
            val c = card()
            c.addView(label(t.name, 15f, palette.textPrimary, true))
            val names = t.botIds.mapNotNull { id -> db.bot(id)?.name }.joinToString(", ")
            c.addView(label(names.ifBlank { "No bots" }, 12.5f, palette.textSecondary).apply { layoutParams = gapTop(3) })
            val leadName = leadBot?.name ?: "Rook"
            c.addView(label("Plain text: ${if (t.everyoneReplies) "everyone answers" else "$leadName alone (lead)"}", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(3) })
            val open = button("Open chat")
            open.setOnClickListener { openThread(t.id) }
            val edit = button("Edit", false)
            edit.setOnClickListener {
                groupFormOpen = true
                groupEditId = t.id
                groupNameSeed = t.name
                groupNameIn = null
                groupPick = t.botIds.toMutableSet()
                groupEveryone = t.everyoneReplies
                renderNow()
            }
            val del = button("Delete", false)
            del.setOnClickListener {
                db.deleteThread(t.id)
                SyncHooks.saved()
                message = "Deleted group chat ${t.name}."
                renderNow()
            }
            c.addView(buttonRow(open, edit, del))
            addCard(c)
        }
        val newGroup = button(if (groupFormOpen) "Close group form" else "New group chat", !groupFormOpen)
        newGroup.setOnClickListener {
            groupFormOpen = !groupFormOpen
            groupEditId = -1L; groupEveryone = false; groupNameSeed = ""; groupNameIn = null; groupPick = mutableSetOf()
            renderNow()
        }
        column.addView(newGroup, gapTop(12))

        if (groupFormOpen) {
            val c = card()
            c.addView(label(if (groupEditId > 0) "Edit group chat" else "New group chat", 15f, palette.textPrimary, true))
            groupNameIn = field("Group name", groupNameIn?.text?.toString() ?: groupNameSeed)
            c.addView(groupNameIn, gapTop(8))
            val cap = GroupRules.MAX_BOTS
            c.addView(label("Pick bots ($cap max, at least ${GroupRules.MIN_BOTS})", 13f, palette.textSecondary).apply { layoutParams = gapTop(8) })
            val activeBots = bots.filter { !it.archived }
            for (b in activeBots) {
                val selected = b.id in groupPick
                val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
                row.setPadding(0, dp(4), 0, dp(4))
                val dot = View(this).apply { background = Ui.rounded(d, BotColors.of(b.color), null, 0f, 6f) }
                row.addView(dot, LinearLayout.LayoutParams(dp(10), dp(10)))
                val tv = label((if (selected) "[x] " else "[ ] ") + b.name, 14f, if (selected) palette.textPrimary else palette.textSecondary)
                tv.setPadding(dp(8), 0, 0, 0)
                row.addView(tv, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                row.setOnClickListener {
                    if (selected) groupPick.remove(b.id)
                    else if (groupPick.size < cap) groupPick.add(b.id)
                    else message = "A group chat allows at most $cap bots."
                    renderNow()
                }
                c.addView(row)
            }
            val everyoneCheck = CheckBox(this).apply {
                text = "Everyone answers to plain messages"
                isChecked = groupEveryone
                setTextColor(palette.textPrimary)
                textSize = 15f
                setOnCheckedChangeListener { _, checked -> groupEveryone = checked }
            }
            c.addView(everyoneCheck, gapTop(8))
            c.addView(label("On: plain text goes to up to 3 bots as a full round. Off: plain text goes to the lead bot alone; mention @everyone or @Name to reach others.", 12f, palette.textSecondary).apply { layoutParams = gapTop(4) })
            val create = button(if (groupEditId > 0) "Save group" else "Create group")
            create.setOnClickListener {
                closeKeyboard()
                val gname = groupNameIn?.text?.toString().orEmpty().trim()
                val ids = groupPick.toList()
                val err = GroupRules.validateThread(gname, ids, incognito)
                if (err != null) {
                    message = err
                    renderNow()
                } else if (groupEditId > 0) {
                    db.updateThread(groupEditId, gname, ids, groupEveryone, System.currentTimeMillis())
                    SyncHooks.saved()
                    groupFormOpen = false; groupEditId = -1L; groupNameIn = null; groupPick = mutableSetOf(); groupEveryone = false
                    message = "Saved group chat $gname."
                    renderNow()
                } else {
                    val id = db.addThread(gname, ids, System.currentTimeMillis(), groupEveryone)
                    SyncHooks.saved()
                    groupFormOpen = false; groupNameIn = null; groupPick = mutableSetOf(); groupEveryone = false
                    message = "Created group chat $gname."
                    if (id > 0) openThread(id) else renderNow()
                }
            }
            val cancel = button("Cancel", false)
            cancel.setOnClickListener { groupFormOpen = false; groupEditId = -1L; groupNameIn = null; groupPick = mutableSetOf(); groupEveryone = false; renderNow() }
            c.addView(buttonRow(create, cancel))
            addCard(c)
        }
    }

    private fun openThread(threadId: Long) {
        startActivity(Intent(this, GroupChatActivity::class.java)
            .putExtra("mode", mode.name).putExtra("thread_id", threadId))
    }
}

// =====================================================================================
// Skills screen: list, add, edit, delete, copy to another bot
// =====================================================================================
class SkillsActivity : RookScreen("Skills") {
    private lateinit var db: MemoryDb
    private var botId: Long = BotRules.ROOK_ID
    private var editId = -1L
    private var nameIn: EditText? = null
    private var whenIn: EditText? = null
    private var stepsIn: EditText? = null

    override fun onCreateScreen() {
        db = MemoryDb(this)
        botId = intent.getLongExtra("bot_id", BotPrefs.active(this, BotRules.ROOK_ID))
        if (db.bot(botId) == null) botId = BotRules.ROOK_ID
        renderNow()
    }

    override fun onResume() {
        super.onResume()
        if (created) renderNow()
    }

    override fun renderNow() {
        column.removeAllViews()
        statusCard(message)
        val bots = db.bots().filter { !it.archived }
        val incognito = mode == Mode.ABLITERATED
        column.addView(label(
            if (incognito) "Abliterated mode belongs to the phone. Nothing from this session is saved to any bot's skills."
            else "Skills belong to one bot. A skill is a finished method in plain words: name, when to use, steps. The bot calls use_skill(name) to load it in a turn, and its reply says which skill it used.",
            14f, palette.textSecondary
        ))
        if (incognito) return
        val botRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }.apply { layoutParams = gapTop(10) }
        for (b in bots) {
            val chip = BotUi.chip(this@SkillsActivity, palette, b.name, b.id == botId)
            chip.setOnClickListener { botId = b.id; editId = -1L; nameIn = null; whenIn = null; stepsIn = null; renderNow() }
            botRow.addView(chip, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(4) })
        }
        column.addView(botRow)
        val bot = db.bot(botId) ?: return
        val skills = db.skills(botId)
        column.addView(label("${bot.name}: ${skills.size} skill(s)", 13f, palette.textSecondary).apply { layoutParams = gapTop(10) })

        val add = button(if (editId == -1L && stepsIn != null) "Close form" else "Write a skill by hand")
        add.setOnClickListener {
            if (editId == -1L && stepsIn != null) { stepsIn = null; nameIn = null; whenIn = null }
            else { editId = -1L; nameIn = null; whenIn = null; stepsIn = field("Steps in plain words", "") }
            renderNow()
        }
        column.addView(add, gapTop(10))

        if (stepsIn != null || editId > 0) {
            val c = card()
            c.addView(label(if (editId > 0) "Edit skill for ${bot.name}" else "New skill for ${bot.name}", 15f, palette.textPrimary, true))
            if (nameIn == null) nameIn = field("Name")
            if (whenIn == null) whenIn = field("When to use it")
            if (stepsIn == null) stepsIn = field("Steps in plain words", "")
            stepsIn!!.minLines = 4
            c.addView(nameIn, gapTop(8))
            c.addView(whenIn, gapTop(8))
            c.addView(stepsIn, gapTop(8))
            val save = button(if (editId > 0) "Save changes" else "Save skill")
            save.setOnClickListener {
                closeKeyboard()
                val name = nameIn?.text?.toString().orEmpty().trim()
                val w = whenIn?.text?.toString().orEmpty().trim()
                val s = stepsIn?.text?.toString().orEmpty().trim()
                val err = SkillRules.validate(name, w, s, db.skills(botId), editId)
                if (err != null) {
                    message = err
                } else {
                    if (editId > 0) db.updateSkill(editId, name, w, s, System.currentTimeMillis())
                    else db.addSkill(botId, name, w, s, System.currentTimeMillis())
                    SyncHooks.saved()
                    message = "Saved skill \"$name\" for ${bot.name}."
                    editId = -1L; nameIn = null; whenIn = null; stepsIn = null
                }
                renderNow()
            }
            val cancel = button("Cancel", false)
            cancel.setOnClickListener { editId = -1L; nameIn = null; whenIn = null; stepsIn = null; renderNow() }
            c.addView(buttonRow(save, cancel))
            addCard(c)
        }

        if (skills.isEmpty()) {
            column.addView(label("No skills saved for ${bot.name} yet.", 14f, palette.textSecondary).apply { layoutParams = gapTop(16) })
            return
        }
        for (s in skills) {
            val c = card()
            c.addView(label(s.name, 15.5f, palette.textPrimary, true))
            if (s.whenToUse.isNotBlank()) c.addView(label("When: ${s.whenToUse}", 13f, palette.textSecondary).apply { layoutParams = gapTop(4) })
            c.addView(label(s.steps, 14f, palette.textOnCard).apply { layoutParams = gapTop(6) })
            val edit = button("Edit", false)
            edit.setOnClickListener {
                editId = s.id
                nameIn = field("Name", s.name)
                whenIn = field("When to use it", s.whenToUse)
                stepsIn = field("Steps in plain words", s.steps, multiline = true)
                renderNow()
            }
            val copy = button("Copy", false)
            copy.setOnClickListener { copyDialog(s, bots.filter { it.id != botId }) }
            val del = dangerButton("Delete")
            del.setOnClickListener { db.deleteSkill(s.id); SyncHooks.saved(); message = "Deleted skill \"${s.name}\"."; renderNow() }
            c.addView(buttonRow(edit, copy, del))
            addCard(c)
        }
    }

    private fun copyDialog(skill: Skill, others: List<Bot>) {
        if (others.isEmpty()) {
            message = "No other bot to copy \"${skill.name}\" to. Create a bot first."
            renderNow()
            return
        }
        val names = others.map { it.name }.toTypedArray()
        AlertDialog.Builder(this)
            .setTitle("Copy \"${skill.name}\" to")
            .setItems(names) { _, which ->
                val target = others[which]
                val id = db.copySkill(skill.id, target.id, System.currentTimeMillis())
                message = if (id > 0) "Copied \"${skill.name}\" to ${target.name}." else "Could not copy \"${skill.name}\"."
                renderNow()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }
}

// =====================================================================================
// Search screen: one field across chats, bots, files, skills, routines, run history
// =====================================================================================
class SearchActivity : RookScreen("Search") {
    private lateinit var db: MemoryDb
    private var queryIn: EditText? = null
    private var results: List<SearchGroup> = emptyList()
    private var searched = false
    private var lastQuery = ""

    override fun onCreateScreen() {
        db = MemoryDb(this)
        renderNow()
    }

    override fun onResume() {
        super.onResume()
        if (created && searched) renderNow()
    }

    override fun renderNow() {
        column.removeAllViews()
        column.addView(label("Search works offline over what is stored on this phone: chats, bots, files, skills, routines and run history.", 13.5f, palette.textSecondary))
        val q = queryIn?.text?.toString().orEmpty()
        queryIn = field("Search everything stored", q)
        queryIn?.imeOptions = android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH
        queryIn?.setOnEditorActionListener { _, _, _ -> doSearch(); true }
        column.addView(queryIn, gapTop(10))
        val go = button("Search")
        go.setOnClickListener { closeKeyboard(); doSearch() }
        column.addView(go, gapTop(10))
        if (!searched) {
            column.addView(label(SearchEngine.emptyMessage(""), 14f, palette.textSecondary).apply { layoutParams = gapTop(16) })
            return
        }
        if (results.isEmpty()) {
            column.addView(label(SearchEngine.emptyMessage(lastQuery), 14f, palette.textSecondary).apply { layoutParams = gapTop(16) })
            return
        }
        val total = results.sumOf { it.hits.size }
        column.addView(label("$total result(s) for \"$lastQuery\"", 13f, palette.textSecondary).apply { layoutParams = gapTop(14) })
        for (g in results) {
            column.addView(label(g.kind.label, 15f, palette.textPrimary, true).apply { layoutParams = gapTop(16) })
            for (h in g.hits) {
                val c = card()
                c.addView(label(h.title, 14.5f, palette.textPrimary, true))
                if (h.snippet.isNotBlank()) c.addView(label(h.snippet, 13.5f, palette.textOnCard).apply { layoutParams = gapTop(3) })
                c.addView(label("${h.botName} · ${BotUi.date(h.at)}", 12f, palette.textSecondary).apply { layoutParams = gapTop(4) })
                c.isClickable = true
                c.setOnClickListener { open(h) }
                addCard(c)
            }
        }
    }

    private fun doSearch() {
        val q = queryIn?.text?.toString().orEmpty().trim()
        lastQuery = q
        searched = true
        results = if (q.isBlank()) emptyList() else SearchEngine.search(q, collect())
        renderNow()
    }

    private fun collect(): SearchData {
        val bots = db.bots()
        val chats = db.botMessages() + db.groupSearchRows()
        val docsDir = getExternalFilesDir(android.os.Environment.DIRECTORY_DOCUMENTS) ?: File(filesDir, "documents")
        val store = FileStore(docsDir, File(cacheDir, "incognito_files")) { false }
        val meta = db.fileMeta()
        val names = bots.associate { it.id to it.name }
        val files = store.newestFirst().map { f ->
            val m = meta[f.name]
            val bid = m?.first ?: BotRules.ROOK_ID
            val kind = LibraryRules.kindOf(f.name)
            FileRow(f.name, bid, names[bid] ?: "Rook", m?.second ?: f.lastModified(), kind, FileTexts.read(f, kind))
        }
        val skills = db.allSkills()
        val routines = db.activeJobs().map { RoutineRow(it.id, "Scheduled job", it.what, "${it.whenText} · ${if (it.periodic) "repeats every ${it.intervalMinutes} min" else "one time"}", it.createdAt) } +
            db.automations().map { RoutineRow(it.id, "Task", it.title, "${it.kind}: ${it.instruction} (${it.state})", it.createdAt) }
        val runs = db.allAutomationRuns(100).map { (r, title) -> RunRow(r.id, r.taskId, title, r.status, r.result, if (r.finishedAt > 0) r.finishedAt else r.startedAt) } +
            db.allJobResults().map { RunRow(it.id, it.jobId, "Job: ${it.jobText}", "done", it.resultText, it.createdAt) }
        return SearchData(bots, chats, files, skills, routines, runs)
    }

    private fun open(h: SearchHit) {
        when (h.kind) {
            SearchKind.BOT -> startActivity(Intent(this, BotsActivity::class.java).putExtra("mode", mode.name))
            SearchKind.CHAT -> {
                val botId = h.ref.toLongOrNull() ?: BotRules.ROOK_ID
                startActivity(Intent(this, MainActivity::class.java).setAction("com.corbin.pocketagent.OPEN_BOT").putExtra("bot_id", botId))
            }
            SearchKind.FILE -> startActivity(Intent(this, FileViewerActivity::class.java).putExtra("name", h.ref).putExtra("mode", mode.name))
            SearchKind.SKILL -> startActivity(Intent(this, SkillsActivity::class.java).putExtra("mode", mode.name).putExtra("bot_id", h.ref.toLongOrNull() ?: BotRules.ROOK_ID))
            SearchKind.ROUTINE -> startActivity(Intent(this, ScheduledActivity::class.java).putExtra("mode", mode.name))
            SearchKind.RUN -> startActivity(Intent(this, TasksActivity::class.java).putExtra("mode", mode.name))
        }
    }
}

// =====================================================================================
// Per-bot Library screen: every item one bot made or was given, grouped by recency.
// =====================================================================================
class LibraryActivity : RookScreen("Library") {
    private lateinit var db: MemoryDb
    private lateinit var fileStore: FileStore
    private var kindFilter: String = LibraryRules.ALL
    private var botFilter: Long = 0L
    private var perBot: Boolean = false
    private var query: String = ""
    private var searchIn: EditText? = null

    override fun onCreateScreen() {
        db = MemoryDb(this)
        val docsDir = getExternalFilesDir(android.os.Environment.DIRECTORY_DOCUMENTS) ?: File(filesDir, "documents")
        fileStore = FileStore(docsDir, File(cacheDir, "incognito_files")) { false }
        val requested = intent.getLongExtra("bot_id", 0L)
        if (requested > 0L) {
            perBot = true
            botFilter = requested
        }
        renderNow()
    }

    override fun onResume() {
        super.onResume()
        if (created) renderNow()
    }

    override fun renderNow() {
        column.removeAllViews()
        statusCard(message)
        if (mode == Mode.ABLITERATED) {
            column.addView(label(
                "Library is off in Abliterated mode. Nothing is recorded and nothing is listed.",
                15f, palette.textSecondary
            ))
            return
        }
        val bots = db.bots()
        val names = bots.associate { it.id to it.name }
        ensureItems(bots)
        val base = db.libraryItems(0L).filter { if (perBot) it.botId == botFilter else true }
        val scoped = if (!perBot && botFilter > 0L) base.filter { it.botId == botFilter } else base
        val scopeName = if (perBot) (names[botFilter] ?: "This bot") else if (botFilter > 0L) (names[botFilter] ?: "Bot") else "All bots"
        column.addView(label(
            if (perBot) "$scopeName's Library. Private to this bot: files and pictures you sent, plus files, pages, links and results it made. Tap to open or preview. Long-press or use the buttons to share, pin, rename or delete."
            else "Every bot's Library in one place. Each item shows its name, size, date, chat and turn. Pick a bot below to see only its private items.",
            13.5f, palette.textSecondary
        ))

        // Search by title or bot name.
        val current = searchIn?.text?.toString() ?: query
        val sf = field("Search title or bot name", current)
        searchIn = sf
        column.addView(sf, gapTop(10))
        val doSearch = button("Search")
        doSearch.setOnClickListener {
            closeKeyboard()
            query = searchIn?.text?.toString().orEmpty().trim()
            renderNow()
        }
        val clear = button("Clear", false)
        clear.setOnClickListener {
            closeKeyboard()
            query = ""
            searchIn?.setText("")
            renderNow()
        }
        column.addView(buttonRow(doSearch, clear))

        // Bot filter (all-bots menu entry only). A bot's own Library tab is locked to that bot.
        if (!perBot) {
            val botRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            val entries = listOf(0L to "All bots") + bots.map { it.id to it.name }
            for ((id, nm) in entries) {
                val chip = BotUi.chip(this@LibraryActivity, palette, nm, botFilter == id)
                chip.setOnClickListener { botFilter = id; renderNow() }
                botRow.addView(chip, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = dp(6) })
            }
            val hs = HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false; addView(botRow) }
            column.addView(hs, gapTop(10))
        }

        // Type filters with counts. Two rows of three so all six stay readable at 390x844.
        val counts = LibraryRules.counts(scoped)
        val kindWrap = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val chunks = LibraryRules.typeChips.chunked(3)
        for ((index, chunk) in chunks.withIndex()) {
            val kindRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            for ((k, labelText) in chunk) {
                val chip = BotUi.chip(this@LibraryActivity, palette, "$labelText ${counts[k] ?: 0}", kindFilter == k)
                chip.setOnClickListener { kindFilter = k; renderNow() }
                kindRow.addView(chip, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(4) })
            }
            kindWrap.addView(kindRow, gapTop(if (index == 0) 0 else 6))
        }
        column.addView(kindWrap, gapTop(8))

        column.addView(label("$scopeName: ${scoped.size} item(s)", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(8) })

        val filtered = LibraryRules.filterEntries(scoped, kindFilter, query, names)
        if (filtered.isEmpty()) {
            val empty = when {
                scoped.isEmpty() -> if (perBot) "$scopeName's Library is empty. Send a picture or PDF in chat, or ask $scopeName to make a file." else "No Library items yet. Send a picture or PDF in chat, or ask a bot to make a file."
                query.isNotBlank() -> "No items match \"$query\" in $scopeName's Library."
                else -> "No ${LibraryRules.typeChips.firstOrNull { it.first == kindFilter }?.second?.lowercase(Locale.US) ?: "items"} in $scopeName's Library."
            }
            val action = if (scoped.isEmpty()) "Start a chat" else "Clear filters"
            val box = Ui.emptyState(this, palette, d, empty, action) {
                if (scoped.isEmpty()) startActivity(Intent(this, MainActivity::class.java).putExtra("mode", mode.name))
                else { query = ""; kindFilter = LibraryRules.ALL; searchIn?.setText(""); renderNow() }
            }
            column.addView(box, gapTop(14))
            return
        }

        // Pinned row at the top.
        val pinned = LibraryRules.pinned(filtered)
        if (pinned.isNotEmpty()) {
            column.addView(label("Pinned", 15.5f, palette.textPrimary, true).apply { layoutParams = gapTop(16) })
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            for (item in pinned) {
                val pc = card()
                pc.layoutParams = LinearLayout.LayoutParams(dp(168), ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = dp(10) }
                val head = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
                head.addView(typeIcon(item.kind), LinearLayout.LayoutParams(dp(22), dp(22)).apply { marginEnd = dp(6) })
                val t = label(item.title.take(38), 13.5f, palette.textPrimary, true)
                t.maxLines = 2
                t.ellipsize = android.text.TextUtils.TruncateAt.END
                head.addView(t, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                pc.addView(head)
                pc.addView(label("${LibraryRules.kindLabel(item.kind)} · ${names[item.botId] ?: "Rook"} · pinned${if (item.bytes > 0L) " · ${LibraryRules.sizeText(item.bytes)}" else ""}", 11.5f, palette.textSecondary).apply { layoutParams = gapTop(4) })
                if (item.chatTitle.isNotBlank()) pc.addView(label("Sent in ${item.chatTitle}", 11f, palette.textSecondary).apply { layoutParams = gapTop(2) })
                pc.setOnClickListener { openItem(item) }
                pc.setOnLongClickListener { showItemMenu(item); true }
                row.addView(pc)
            }
            val hs = HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false; addView(row) }
            column.addView(hs, gapTop(8))
        }

        // Recency groups, newest first. Pinned items are not repeated.
        val now = System.currentTimeMillis()
        for ((groupName, rows) in LibraryRules.grouped(LibraryRules.unpinned(filtered), now)) {
            column.addView(label(groupName, 15.5f, palette.textPrimary, true).apply { layoutParams = gapTop(16) })
            for (item in rows) addItemCard(item, names[item.botId] ?: "Rook")
        }
    }

    private fun ensureItems(bots: List<Bot>) {
        try {
            val ids = bots.map { it.id }.toSet()
            val existing = db.libraryItems(0L).map { Triple(it.botId, it.kind, it.ref) }.toHashSet()
            for ((name, pair) in db.fileMeta()) {
                if (pair.first !in ids) continue
                val kind = LibraryRules.libraryKindOf(name)
                if (Triple(pair.first, kind, name) in existing) continue
                if (fileStore.find(name) != null) db.addLibrary(pair.first, kind, name, name, "", pair.second)
            }
            for (r in db.syncMessageRows()) {
                if (r.role != "assistant" || r.botId !in ids) continue
                for (url in LibraryRules.extractLinks(r.content)) {
                    if (Triple(r.botId, LibraryRules.LINK, url) in existing) continue
                    db.addLibrary(r.botId, LibraryRules.LINK, LibraryRules.host(url), url, LibraryRules.previewLine(r.content), r.createdAt)
                }
            }
        } catch (e: Exception) { }
    }

    private fun typeIcon(kind: String): ImageView = ImageView(this).apply {
        setImageResource(when (kind) {
            LibraryRules.PAGE -> R.drawable.ic_globe
            LibraryRules.IMAGE -> R.drawable.ic_library
            LibraryRules.LINK -> R.drawable.ic_share
            LibraryRules.RESULT -> R.drawable.ic_star
            else -> R.drawable.ic_file
        })
        imageTintList = android.content.res.ColorStateList.valueOf(palette.accentTop)
        contentDescription = LibraryRules.kindLabel(kind)
    }

    private fun factFor(item: LibraryEntry): String {
        return when (item.kind) {
            LibraryRules.FILE -> {
                val f = fileStore.find(item.ref)
                if (f != null) LibraryRules.fileFact(item.ref, f.length()) else "File · missing"
            }
            LibraryRules.IMAGE -> {
                val f = fileStore.find(item.ref)
                if (f == null) "Image · missing"
                else {
                    val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                    try { BitmapFactory.decodeFile(f.absolutePath, opts) } catch (e: Exception) { }
                    if (opts.outWidth > 0 && opts.outHeight > 0) "Image · ${opts.outWidth} x ${opts.outHeight}"
                    else "Image · ${LibraryRules.sizeText(f.length())}"
                }
            }
            LibraryRules.PAGE -> LibraryRules.pageFact(item.ref.ifBlank { item.preview })
            LibraryRules.LINK -> LibraryRules.linkFact(item.ref)
            LibraryRules.RESULT -> "Result · " + (item.preview.ifBlank { LibraryRules.previewLine(item.ref) })
            LibraryRules.VIDEO -> if (item.preview.isNotBlank()) item.preview else "Video · ${LibraryRules.sizeText(item.bytes)}"
            else -> item.preview
        }
    }

    private fun addItemCard(item: LibraryEntry, botName: String) {
        val c = card()
        val head = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        if (item.kind == LibraryRules.IMAGE) {
            val f = fileStore.find(item.ref)
            val bm = if (f != null) try { BitmapFactory.decodeFile(f.absolutePath) } catch (e: Exception) { null } else null
            if (bm != null) {
                val iv = ImageView(this)
                iv.setImageBitmap(bm)
                iv.scaleType = ImageView.ScaleType.CENTER_CROP
                head.addView(iv, LinearLayout.LayoutParams(dp(44), dp(44)).apply { marginEnd = dp(10) })
            } else head.addView(typeIcon(item.kind), LinearLayout.LayoutParams(dp(26), dp(26)).apply { marginEnd = dp(10) })
        } else head.addView(typeIcon(item.kind), LinearLayout.LayoutParams(dp(26), dp(26)).apply { marginEnd = dp(10) })
        val titles = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val title = label(item.title, 14.5f, palette.textPrimary, true)
        title.maxLines = 2
        title.ellipsize = android.text.TextUtils.TruncateAt.END
        titles.addView(title)
        titles.addView(label("${LibraryRules.kindLabel(item.kind)} · $botName · ${BotUi.date(item.at)}", 12f, palette.textSecondary).apply { layoutParams = gapTop(2) })
        if (item.bytes > 0L || item.mime.isNotBlank()) {
            val bits = listOfNotNull(if (item.bytes > 0L) LibraryRules.sizeText(item.bytes) else null, item.mime.takeIf { it.isNotBlank() }).joinToString(" · ")
            titles.addView(label(bits, 11.5f, palette.textSecondary).apply { layoutParams = gapTop(2) })
        }
        if (item.chatTitle.isNotBlank() || item.turnText.isNotBlank()) {
            val from = (if (item.source == "made") "Made in " else "Sent in ") + (item.chatTitle.ifBlank { "Chat" })
            val origin = if (item.turnText.isNotBlank()) "$from: ${item.turnText.take(80)}" else from
            val ot = label(origin, 11.5f, palette.textSecondary)
            ot.maxLines = 2
            ot.ellipsize = android.text.TextUtils.TruncateAt.END
            titles.addView(ot.apply { layoutParams = gapTop(2) })
        }
        head.addView(titles, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        c.addView(head)
        val fact = factFor(item)
        if (fact.isNotBlank()) {
            val ft = label(fact, 13f, palette.textOnCard)
            ft.maxLines = 2
            ft.ellipsize = android.text.TextUtils.TruncateAt.END
            c.addView(ft, gapTop(6))
        }
        val actions = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val openBtn = button("Open")
        openBtn.setOnClickListener { openItem(item) }
        val shareBtn = button("Share", false)
        shareBtn.setOnClickListener { shareItem(item) }
        val delBtn = button("Delete", false)
        delBtn.setOnClickListener { deleteDialog(item) }
        actions.addView(openBtn, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(6) })
        actions.addView(shareBtn, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(6) })
        actions.addView(delBtn, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        c.addView(actions, gapTop(8))
        c.isClickable = true
        c.setOnClickListener { openItem(item) }
        c.setOnLongClickListener { showItemMenu(item); true }
        addCard(c)
    }

    private fun openItem(item: LibraryEntry) {
        when (item.kind) {
            LibraryRules.FILE, LibraryRules.IMAGE, LibraryRules.VIDEO -> {
                if (item.ref.isBlank()) { message = "That file has no name."; renderNow() }
                else if (item.kind == LibraryRules.VIDEO) {
                    val f = fileStore.find(item.ref)
                    if (f == null) { message = "That clip is no longer in Rook's folder."; renderNow() }
                    else { val r = FileIntents.open(this, f); if (r.startsWith("Could not") || r.startsWith("No app")) { message = r; renderNow() } }
                } else startActivity(Intent(this, FileViewerActivity::class.java).putExtra("name", item.ref).putExtra("mode", mode.name))
            }
            LibraryRules.PAGE, LibraryRules.LINK -> {
                if (item.ref.isBlank()) { message = "That link is empty."; renderNow() }
                else startActivity(Intent(this, BrowserActivity::class.java).putExtra("url", item.ref).putExtra("mode", mode.name))
            }
            LibraryRules.RESULT -> {
                startActivity(Intent(this, MainActivity::class.java).setAction("com.corbin.pocketagent.OPEN_BOT").putExtra("bot_id", item.botId))
            }
        }
    }

    private fun shareItem(item: LibraryEntry) {
        when (item.kind) {
            LibraryRules.FILE, LibraryRules.IMAGE, LibraryRules.VIDEO -> {
                val f = fileStore.find(item.ref)
                if (f == null) { message = "That file is no longer in Rook's folder."; renderNow(); return }
                message = FileIntents.share(this, f)
                renderNow()
            }
            LibraryRules.PAGE, LibraryRules.LINK -> {
                val cm = getSystemService(android.content.ClipboardManager::class.java)
                cm?.setPrimaryClip(ClipData.newPlainText(item.title, item.ref))
                message = "Link copied: ${item.ref}"
                renderNow()
            }
            else -> {
                val cm = getSystemService(android.content.ClipboardManager::class.java)
                cm?.setPrimaryClip(ClipData.newPlainText(item.title, item.ref.ifBlank { item.preview }))
                message = "Copied \"${item.title}\"."
                renderNow()
            }
        }
    }

    private fun showItemMenu(item: LibraryEntry) {
        val options = arrayOf(if (item.pinned) "Unpin" else "Pin", "Rename", "Share", "Delete")
        AlertDialog.Builder(this)
            .setTitle(item.title)
            .setItems(options) { _, which ->
                when (which) {
                    0 -> {
                        try {
                            db.setLibraryPinned(item.id, !item.pinned, System.currentTimeMillis())
                            SyncHooks.saved()
                            message = if (item.pinned) "Unpinned \"${item.title}\"." else "Pinned \"${item.title}\"."
                        } catch (e: Exception) { message = "Could not update the pin." }
                        renderNow()
                    }
                    1 -> renameDialog(item)
                    2 -> shareItem(item)
                    3 -> deleteDialog(item)
                }
            }
            .show()
    }

    private fun renameDialog(item: LibraryEntry) {
        val input = field("New title", item.title)
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(8), dp(18), 0)
            addView(input)
        }
        val dialog = AlertDialog.Builder(this)
            .setTitle("Rename item")
            .setView(box)
            .setPositiveButton("Save", null)
            .setNegativeButton("Cancel", null)
            .create()
        dialog.show()
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val title = input.text.toString().trim()
            if (title.isEmpty()) {
                input.error = "Type a title."
            } else {
                try {
                    db.renameLibrary(item.id, title, System.currentTimeMillis())
                    SyncHooks.saved()
                    message = "Renamed to \"$title\"."
                } catch (e: Exception) { message = "Could not rename the item." }
                dialog.dismiss()
                renderNow()
            }
        }
    }

    private fun deleteDialog(item: LibraryEntry) {
        if (item.kind == LibraryRules.PAGE) {
            AlertDialog.Builder(this)
                .setTitle("Delete shared page?")
                .setMessage("Remove \"${item.title}\" from the Library?\n\nThis page is public at:\n${item.ref}\n\nTap \"Remove page too\" to delete the public page as well. Tap \"Keep page\" to remove only the Library item.")
                .setPositiveButton("Remove page too") { _, _ -> deleteItem(item, deletePublicPage = true) }
                .setNegativeButton("Keep page") { _, _ ->
                    try {
                        db.deleteLibrary(item.id)
                        SyncHooks.saved()
                        message = "Deleted \"${item.title}\" from the Library. The public page is still up."
                    } catch (e: Exception) { message = "Could not delete the item." }
                    renderNow()
                }
                .setNeutralButton("Cancel", null)
                .show()
            return
        }
        val messageText = when (item.kind) {
            LibraryRules.FILE, LibraryRules.IMAGE, LibraryRules.VIDEO -> "Delete \"${item.title}\" from this bot's Library and from the Files folder?"
            else -> "Remove \"${item.title}\" from this bot's Library?"
        }
        AlertDialog.Builder(this)
            .setTitle(if (item.kind == LibraryRules.FILE || item.kind == LibraryRules.IMAGE || item.kind == LibraryRules.VIDEO) "Delete file?" else "Delete item?")
            .setMessage(messageText)
            .setPositiveButton("Delete") { _, _ -> deleteItem(item, deletePublicPage = false) }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun deleteItem(item: LibraryEntry, deletePublicPage: Boolean) {
        if (item.kind == LibraryRules.PAGE && deletePublicPage) {
            lifecycleScope.launch {
                val pages = SharedPagesStore(File(filesDir, "shared_pages.json"))
                val page = pages.all().firstOrNull { it.url == item.ref }
                if (page == null) {
                    try {
                        db.deleteLibrary(item.id)
                        SyncHooks.saved()
                        message = "Deleted \"${item.title}\" from the Library. No saved public page matched it, so nothing was removed online."
                    } catch (e: Exception) { message = "Could not delete the item." }
                    renderNow()
                    return@launch
                }
                val out = withContext(Dispatchers.IO) { SharePages.remove(page, PagesService()) }
                if (out.error.isEmpty()) {
                    try {
                        pages.remove(page.id)
                        db.deleteLibrary(item.id)
                        SyncHooks.saved()
                        message = "Deleted \"${item.title}\" and removed the public page."
                    } catch (e: Exception) { message = "Removed the public page, but could not delete the Library item." }
                } else {
                    message = out.error + " The item is still in the Library."
                }
                renderNow()
            }
            return
        }
        try {
            if (item.kind == LibraryRules.FILE || item.kind == LibraryRules.IMAGE || item.kind == LibraryRules.VIDEO) {
                fileStore.find(item.ref)?.delete()
                db.syncFileDelete(item.ref)
            }
            db.deleteLibrary(item.id)
            SyncHooks.saved()
            message = "Deleted \"${item.title}\"."
        } catch (e: Exception) {
            message = "Could not delete \"${item.title}\"."
        }
        renderNow()
    }
}

// =====================================================================================
// Group chat: 2-6 bots in one thread, @ mention, hand-offs capped at 3
// =====================================================================================
class GroupChatActivity : AppCompatActivity() {
    private lateinit var palette: Palette
    private var mode: Mode = Mode.NORMAL
    private lateinit var db: MemoryDb
    private lateinit var fileStore: FileStore
    private lateinit var column: LinearLayout
    private lateinit var scroll: ScrollView
    private lateinit var input: EditText
    private lateinit var sendButton: Button
    private lateinit var titleView: TextView
    private lateinit var subView: TextView
    private lateinit var statusView: TextView
    private var threadId: Long = -1L
    private var threadName: String = "Group chat"
    private var bots: List<Bot> = emptyList()
    private var busy = false
    private var activeJob: Job? = null
    private val client = ModelClient()
    private val messages = mutableListOf<GroupMessage>()
    private var everyoneReplies = false
    private var leadBot: Bot? = null
    private var thinkingBot: Bot? = null
    private var endpoints: List<Endpoint> = emptyList()

    private val incognito: Boolean get() = mode == Mode.ABLITERATED

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        JobApp.context = applicationContext
        mode = if (intent.getStringExtra("mode") == Mode.ABLITERATED.name) Mode.ABLITERATED else Mode.NORMAL
        palette = Palettes.forMode(mode)
        db = MemoryDb(this)
        if (incognito) {
            showGroupsOff()
            return
        }
        val docsDir = getExternalFilesDir(android.os.Environment.DIRECTORY_DOCUMENTS) ?: File(filesDir, "documents")
        fileStore = FileStore(docsDir, File(cacheDir, "incognito_files")) { incognito }
        threadId = intent.getLongExtra("thread_id", -1L)
        val thread = if (threadId > 0) db.thread(threadId) else null
        val ids: List<Long> = thread?.botIds ?: db.threadBotIds(intent.getStringExtra("bot_ids").orEmpty())
        threadName = thread?.name ?: intent.getStringExtra("name") ?: "Group chat"
        everyoneReplies = thread?.everyoneReplies ?: false
        val allBots = db.bots()
        bots = ids.mapNotNull { id -> allBots.firstOrNull { it.id == id } }
        val lead = BotRules.leadOf(bots)
        leadBot = bots.firstOrNull { it.id == lead?.id } ?: bots.firstOrNull { it.id == BotRules.ROOK_ID } ?: bots.firstOrNull()

        val d = resources.displayMetrics.density
        fun dp(v: Int) = (v * d).toInt()
        val root = FrameLayout(this)
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(8), dp(12), 0)
        }
        root.addView(content, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)
        Ui.applyEdgeToEdge(this, root, content) { scrollToBottom() }
        root.background = Ui.screenBackground(palette)

        val bar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; minimumHeight = dp(56) }
        val back = ImageButton(this).apply { setImageResource(R.drawable.ic_arrow_back); contentDescription = "Back"; background = null }
        Ui.iconButton(back, palette, d)
        back.setOnClickListener { finish() }
        bar.addView(back, LinearLayout.LayoutParams(dp(40), dp(40)))
        val titles = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(8), 0, 0, 0) }
        titleView = TextView(this).apply { text = threadName; textSize = 17f; setTypeface(typeface, Typeface.BOLD); setTextColor(palette.textPrimary) }
        subView = TextView(this).apply {
            text = bots.joinToString(", ") { it.name } + " · lead: ${leadBot?.name ?: "Rook"} · " + if (everyoneReplies) "everyone answers" else "lead answers"
            textSize = 12f
            setTextColor(palette.textSecondary)
        }
        titles.addView(titleView)
        titles.addView(subView)
        bar.addView(titles, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        content.addView(bar)

        scroll = ScrollView(this).apply { isFillViewport = true; clipToPadding = false }
        column = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(0, dp(4), 0, dp(16)) }
        scroll.addView(column)
        content.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0).apply { weight = 1f })

        statusView = TextView(this).apply {
            textSize = 12.5f
            setTextColor(palette.textSecondary)
            visibility = View.GONE
            setPadding(0, dp(4), 0, dp(4))
        }
        content.addView(statusView)

        val inputBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = Ui.gradient(d, palette.inputBarFill, palette.inputFill, palette.inputBarStroke, 1f, 24f)
            Ui.elevate(this, d, 6f, null)
            setPadding(dp(12), dp(4), dp(6), dp(4))
        }
        input = EditText(this).apply {
            hint = if (incognito) "Incognito group: @ name to mention..." else "Message the group, @ name to mention..."
            textSize = 15f
            setTextColor(palette.inputText)
            setHintTextColor(palette.inputHint)
            background = null
            setSingleLine(false)
            maxLines = 4
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
        }
        inputBar.addView(input, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        sendButton = Button(this).apply {
            text = "Send"; isAllCaps = false; textSize = 13f; minWidth = 0; minHeight = dp(40); stateListAnimator = null
            Ui.primaryButton(this, palette, d, 14f)
            setPadding(dp(14), dp(8), dp(14), dp(8))
        }
        sendButton.setOnClickListener { send() }
        inputBar.addView(sendButton, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        content.addView(inputBar, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = dp(8)
        })

        if (threadId > 0) {
            messages.addAll(db.groupMessages(threadId))
        }
        if (messages.isEmpty()) addSystem(
            "Group chat: ${bots.joinToString(", ") { it.name }}. Lead: ${leadBot?.name ?: "Rook"}. Mention @Name for one bot, @everyone for a full round, or just send. Plain text: ${if (everyoneReplies) "everyone answers" else "lead answers only"}. A full round has at most ${GroupRules.MAX_ANSWERS} bot answers; each bot times out after ${GroupRules.BOT_TIMEOUT_MS / 1000} s.",
            persist = false
        )
        else renderAll()
    }

    private fun showGroupsOff() {
        val d = resources.displayMetrics.density
        fun dp(v: Int) = (v * d).toInt()
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(18), dp(18), dp(18))
        }
        root.background = Ui.screenBackground(palette)
        setContentView(root)
        val back = Button(this).apply {
            text = "Back"; isAllCaps = false; textSize = 14f; stateListAnimator = null
            Ui.quietButton(this, palette, d, 12f)
            setOnClickListener { finish() }
        }
        root.addView(back, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(TextView(this).apply {
            text = "Groups: off"; textSize = 22f; setTypeface(typeface, Typeface.BOLD); setTextColor(palette.textPrimary)
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(24) })
        root.addView(TextView(this).apply {
            text = "Abliterated mode has no groups, no group history, no lead check-ins and no notifications. Switch to Normal to use group chats."
            textSize = 15f; setTextColor(palette.textSecondary); setLineSpacing(3f * d, 1f)
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) })
    }

    private fun addSystem(text: String, persist: Boolean = true) {
        val at = System.currentTimeMillis()
        if (persist && threadId > 0) db.addGroupMessage(threadId, 0L, "", "", text, false, at)
        messages.add(GroupMessage(-1L, threadId, 0L, "", "", text, false, at))
        renderAll()
    }

    private fun addBubble(bot: Bot, text: String) {
        val m = GroupMessage(-1L, threadId, bot.id, bot.name, bot.color, text, false, System.currentTimeMillis())
        if (!incognito && threadId > 0) {
            val id = db.addGroupMessage(threadId, bot.id, bot.name, bot.color, text, false, m.at)
            messages.add(m.copy(id = id))
        } else messages.add(m)
        renderAll()
    }

    private fun addUser(text: String) {
        val m = GroupMessage(-1L, threadId, 0L, "You", "", text, true, System.currentTimeMillis())
        if (!incognito && threadId > 0) {
            val id = db.addGroupMessage(threadId, 0L, "You", "", text, true, m.at)
            messages.add(m.copy(id = id))
        } else messages.add(m)
        renderAll()
    }

    private fun renderAll() {
        column.removeAllViews()
        val d = resources.displayMetrics.density
        fun dp(v: Int) = (v * d).toInt()
        for (m in messages) {
            if (m.isUser) {
                val tv = TextView(this).apply {
                    text = m.text
                    textSize = 15f
                    setTextColor(palette.textOnUser)
                    setLineSpacing(3f * d, 1f)
                    background = Ui.cardBackground(d, palette.userTop, palette.userBottom, palette.userStroke, 18f)
                    setPadding(dp(12), dp(9), dp(12), dp(9))
                }
                column.addView(tv, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    gravity = Gravity.END
                    topMargin = dp(8)
                })
            } else if (m.botId == 0L) {
                val tv = TextView(this).apply {
                    text = m.text
                    textSize = 12.5f
                    setTextColor(palette.textSecondary)
                    gravity = Gravity.CENTER_HORIZONTAL
                    setPadding(dp(6), dp(4), dp(6), dp(4))
                }
                column.addView(tv, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) })
            } else {
                val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
                val name = TextView(this).apply {
                    text = m.senderName
                    textSize = 12.5f
                    setTypeface(typeface, Typeface.BOLD)
                    setTextColor(BotColors.of(m.color))
                    setPadding(dp(4), 0, 0, dp(2))
                }
                box.addView(name)
                val tv = TextView(this).apply {
                    text = m.text
                    textSize = 15f
                    setTextColor(palette.textOnCard)
                    setLineSpacing(3f * d, 1f)
                    background = Ui.cardBackground(d, palette.cardTop, palette.cardBottom, BotColors.of(m.color), 20f)
                    setPadding(dp(12), dp(9), dp(12), dp(9))
                }
                box.addView(tv)
                column.addView(box, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    topMargin = dp(8)
                    marginEnd = dp(24)
                })
            }
        }
        thinkingBot?.let { b ->
            val row = TextView(this).apply {
                text = "${b.name} is thinking..."
                textSize = 13f
                setTextColor(BotColors.of(b.color))
                setTypeface(typeface, Typeface.ITALIC)
                setPadding(dp(4), dp(4), dp(4), dp(4))
            }
            column.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) })
        }
        scrollToBottom()
    }

    private fun setThinking(bot: Bot?) {
        thinkingBot = bot
        renderAll()
    }

    private fun groupHistoryBlock(): String {
        if (threadId <= 0) return ""
        val all = db.groupMessages(threadId)
        val prior = if (all.isNotEmpty() && all.last().isUser) all.dropLast(1) else all
        return prior.takeLast(10).joinToString("\n") { m ->
            when {
                m.isUser -> "Corbin: ${m.text.replace(Regex("\\s+"), " ").take(160)}"
                m.botId == 0L -> m.text.replace(Regex("\\s+"), " ").take(160)
                else -> "${m.senderName}: ${m.text.replace(Regex("\\s+"), " ").take(200)}"
            }
        }.take(1600)
    }

    private suspend fun askBot(bot: Bot, incoming: String, team: GroupTeamOps): String? {
        setThinking(bot)
        setStatus("")
        val used = mutableListOf<String>()
        val botMemory = MemoryService(db, incognito = { incognito }, botId = bot.id)
        try {
            val tools = ToolRunner(
                memory = botMemory,
                files = fileStore,
                team = team,
                agentName = bot.name,
                depth = 1,
                chatLabel = "Group chat",
                onSkillUsed = { n -> used.add(n) },
                onBlocked = { line -> addSystem(line) }
            )
            val skills = db.skills(bot.id)
            val memBlock = botMemory.promptBlock(incoming)
            val system = BotPrompt.group(bot, memBlock, skills, bots.filter { it.id != bot.id }, (GroupRules.MAX_HANDOFFS - team.handoffs.size).coerceAtLeast(0), groupHistoryBlock())
            val history = listOf(ChatMessage("user", incoming))
            val botPolicy = BotModelAllowlist.resolve(endpoints, bot, false)
            if (botPolicy.stopped.isNotBlank()) {
                addSystem(botPolicy.stopped)
                return null
            }
            if (botPolicy.usedFallback && botPolicy.line.isNotBlank()) addSystem(botPolicy.line)
            val botEndpoints = botPolicy.endpoints
            val overrideOn = botEndpoints.firstOrNull()?.botOverride == true
            val botAgent = Agent(client)
            val reply = withTimeoutOrNull(GroupRules.BOT_TIMEOUT_MS) {
                botAgent.run(
                    endpoints = botEndpoints,
                    maxSteps = 8,
                    history = history,
                    tools = tools,
                    system = system,
                    onStepStart = { label -> setStatus("${bot.name}: ${label.take(50)}") },
                    onStepEnd = { _, _, _ -> },
                    onModelSwitch = { line -> addSystem(line) },
                    purpose = if (overrideOn) BotModelRules.purpose("Group", bot.name, bot.model) else "Group"
                )
            }
            LastModelUsed.set(JobApp.context, bot.id, botAgent.lastUsed)
            if (reply == null) {
                addSystem(GroupRules.timeoutLine(bot.name))
                return null
            }
            val shown = reply + SkillRules.feedbackLine(used)
            botMemory.remember("In group \"$threadName\" I said: " + reply.replace(Regex("\\s+"), " ").take(120), "group")
            addBubble(bot, shown)
            return shown
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            addSystem(FallbackRules.finalLine(bot.name, e.message))
            return null
        } finally {
            setThinking(null)
            setStatus("")
        }
    }

    private suspend fun runTeamCheck(lead: Bot, text: String, guard: GroupLoopGuard, otherTargets: List<Bot>, skipped: List<Bot>) {
        for (s in skipped) addSystem(GroupRules.skippedLine(s))
        val answers = mutableListOf<Pair<Bot, String>>()
        for (b in otherTargets) {
            if (!guard.canAnswer(b.id)) {
                addSystem(GroupRules.answerLimitLine(b.name))
                continue
            }
            guard.markAnswered(b.id)
            val prompt = "Corbin asked ${lead.name} to check with the team: ${text.trim()}\nGive your short status and one next step."
            val team = GroupTeamOps(bots, b.name, 0, guard, b.id)
            val reply = askBot(b, prompt, team)
            if (reply != null) answers.add(b to reply)
        }
        val summaryPrompt = buildString {
            append("Corbin asked you to check with the team: ").append(text.trim()).append("\n")
            if (answers.isEmpty()) append("No other bot answered.")
            else {
                append("Their answers:\n")
                for ((b, r) in answers) append(b.name).append(": ").append(r.replace(Regex("\\s+"), " ").take(400)).append("\n")
                append("Give Corbin one short summary and one next step.")
            }
        }
        if (guard.canAnswer(lead.id)) {
            guard.markAnswered(lead.id)
            val team = GroupTeamOps(bots, lead.name, 0, guard, lead.id)
            askBot(lead, summaryPrompt, team)
        } else {
            addSystem(GroupRules.answerLimitLine(lead.name))
        }
    }

    private suspend fun runRound(text: String, plan: GroupRules.GroupPlan) {
        for (b in plan.skipped) addSystem(GroupRules.skippedLine(b))
        val guard = GroupLoopGuard(GroupRules.MAX_ANSWERS, GroupRules.MAX_HANDOFFS)
        guard.queueInitial(plan.targets.map { it.id })
        val queue = ArrayDeque<Pair<Bot, String>>()
        for (b in plan.targets) queue.add(b to text)
        while (queue.isNotEmpty()) {
            val (bot, incoming) = queue.removeFirst()
            if (!guard.canAnswer(bot.id)) {
                addSystem(GroupRules.answerLimitLine(bot.name))
                continue
            }
            guard.markAnswered(bot.id)
            val team = GroupTeamOps(bots, bot.name, GroupRules.MAX_HANDOFFS, guard, bot.id)
            askBot(bot, incoming, team)
            if (team.limitHit) addSystem(GroupRules.limitReachedLine(GroupRules.MAX_HANDOFFS))
            for ((toName, hText) in team.handoffs) {
                val target = bots.firstOrNull { it.name.equals(toName, ignoreCase = true) } ?: continue
                addSystem(GroupRules.handoffLine(bot, target, hText))
                queue.addLast(target to GroupRules.handoffMessage(bot, hText))
            }
            for ((fromId, toId) in team.blocked) {
                val fb = bots.firstOrNull { it.id == fromId } ?: bot
                val tb = bots.firstOrNull { it.id == toId } ?: continue
                addSystem(GroupRules.loopBlockedLine(fb, tb))
            }
        }
    }

    private fun scrollToBottom() {
        scroll.post { scroll.fullScroll(View.FOCUS_DOWN) }
    }

    private fun setStatus(text: String) {
        statusView.text = text
        statusView.visibility = if (text.isBlank()) View.GONE else View.VISIBLE
    }

    private fun send() {
        if (busy) return
        val text = input.text.toString().trim()
        if (text.isEmpty()) return
        if (bots.size < GroupRules.MIN_BOTS) {
            addSystem("This group needs at least ${GroupRules.MIN_BOTS} bots. Go back to Bots and add another bot.")
            return
        }
        input.setText("")
        addUser(text)
        endpoints = BuiltInKeys.normalEndpoints()
        if (endpoints.isEmpty()) {
            addSystem("This build has no built-in model key, so the bots cannot answer.")
            return
        }
        val plan = GroupRules.plan(text, bots, everyoneReplies, leadBot)
        busy = true
        sendButton.isEnabled = false
        sendButton.alpha = 0.55f
        activeJob = lifecycleScope.launch {
            try {
                val lead = leadBot
                val teamCheck = lead != null && GroupRules.isTeamCheck(text) &&
                    (plan.mode == "lead" || (plan.mode == "mention" && plan.targets.any { it.id == lead.id }))
                if (teamCheck) {
                    val others = bots.filter { it.id != lead.id }.take(GroupRules.MAX_ANSWERS - 1)
                    val skipped = bots.filter { it.id != lead.id }.drop(GroupRules.MAX_ANSWERS - 1)
                    val guard = GroupLoopGuard(GroupRules.MAX_ANSWERS, 0)
                    guard.queueInitial(others.map { it.id })
                    runTeamCheck(lead, text, guard, others, skipped)
                } else {
                    runRound(text, plan)
                }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                addSystem(FallbackRules.finalLine(null, e.message))
            } finally {
                setThinking(null)
                setStatus("")
                busy = false
                sendButton.isEnabled = true
                sendButton.alpha = 1f
                activeJob = null
            }
        }
    }

    override fun onDestroy() {
        activeJob?.cancel()
        super.onDestroy()
    }
}
