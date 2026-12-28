package com.corbin.pocketagent

import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import org.json.JSONObject
import java.util.Locale

/** Piece 72: Teams screen. Saved teams, lead, members, rules, history, export and import. */
class TeamsActivity : RookScreen("Teams") {
    private lateinit var db: MemoryDb
    private lateinit var store: MarketplaceStore
    private var formOpen = false
    private var formId = -1L
    private var nameDraft = ""
    private var nameIn: EditText? = null
    private var pick: MutableSet<Long> = mutableSetOf()
    private var pickLead: Long = -1L

    private var rulesId = -1L
    private var rulesModels: MutableMap<Long, String> = mutableMapOf()
    private var rulesApps: MutableMap<Long, MutableSet<String>> = mutableMapOf()
    private var rulesStep = TeamAdminRules.DEFAULT_STEP_LIMIT.toString()
    private var rulesSend = true
    private var rulesPay = true
    private var rulesDelete = true
    private var modelInputs: MutableMap<Long, EditText> = mutableMapOf()
    private var stepInput: EditText? = null

    private var pendingText = ""
    private var pendingName = ""
    private var pendingCount = 0

    private val importLauncher = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> handleImport(uri) }
    private val exportLauncher = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri -> writePack(uri) }

    private fun readText(uri: Uri): String = try {
        contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }.orEmpty()
    } catch (e: Exception) { "" }

    override fun onCreateScreen() {
        if (mode == Mode.NORMAL) {
            db = MemoryDb(this)
            store = MarketplaceStore(this)
        }
        renderNow()
    }

    override fun onResume() {
        super.onResume()
        if (created) renderNow()
    }

    private fun captureForm() {
        nameIn?.text?.toString()?.let { nameDraft = it }
    }

    private fun captureRules() {
        for ((id, input) in modelInputs) rulesModels[id] = input.text.toString().trim()
        stepInput?.text?.toString()?.trim()?.toIntOrNull()?.let { rulesStep = it.toString() }
    }

    private fun openForm(team: TeamRecord?) {
        formOpen = true
        formId = team?.id ?: -1L
        nameDraft = team?.name.orEmpty()
        nameIn = null
        pick = (team?.botIds ?: emptyList()).toMutableSet()
        pickLead = team?.let { TeamAdminRules.selectLead(it, db.bots())?.id } ?: -1L
    }

    private fun openRules(team: TeamRecord) {
        val bots = team.botIds.mapNotNull { id -> db.bot(id) }
        val r = TeamAdminRules.normalizeRules(team.rulesJson, bots)
        rulesId = team.id
        rulesModels = mutableMapOf()
        rulesApps = mutableMapOf()
        for (b in bots) {
            rulesModels[b.id] = TeamAdminRules.modelFor(r, b)
            rulesApps[b.id] = (TeamAdminRules.allowedAppsFor(r, b) ?: BotPermissions.APPS.map { it.key }).toMutableSet()
        }
        rulesStep = TeamAdminRules.stepLimit(r).toString()
        rulesSend = r.optBoolean("requireSend", true)
        rulesPay = r.optBoolean("requirePay", true)
        rulesDelete = r.optBoolean("requireDelete", true)
        modelInputs = mutableMapOf()
        stepInput = null
        renderNow()
    }

    private fun saveTeam() {
        captureForm()
        val ids = pick.toList()
        val bots = db.bots()
        val err = TeamAdminRules.validateTeam(nameDraft, ids, bots, mode == Mode.ABLITERATED)
        if (err != null) { message = err; renderNow(); return }
        val lead = if (pickLead in ids) pickLead else (if (BotRules.ROOK_ID in ids) BotRules.ROOK_ID else ids.first())
        val now = System.currentTimeMillis()
        val clean = nameDraft.trim()
        if (formId > 0) {
            val old = db.team(formId)
            if (old == null) { message = "That team was not found."; renderNow(); return }
            val r = TeamAdminRules.normalizeRules(old.rulesJson, ids.mapNotNull { id -> bots.firstOrNull { it.id == id } })
            db.updateTeam(formId, clean, ids, lead, r.toString(), old.handoff, now)
            message = "Saved team $clean."
        } else {
            val r = TeamAdminRules.defaultRules()
            db.addTeam(clean, ids, lead, r.toString(), "", now)
            message = "Created team $clean."
        }
        SyncHooks.saved()
        formOpen = false; formId = -1L; nameIn = null; pick = mutableSetOf(); pickLead = -1L
        renderNow()
    }

    private fun saveRules(team: TeamRecord) {
        captureRules()
        val bots = team.botIds.mapNotNull { id -> db.bot(id) }
        val limit = rulesStep.toIntOrNull() ?: TeamAdminRules.DEFAULT_STEP_LIMIT
        val rules = JSONObject().apply {
            put("models", JSONObject().apply { for (b in bots) { val m = rulesModels[b.id].orEmpty().trim(); if (m.isNotEmpty()) put(b.id.toString(), m) } })
            put("apps", JSONObject().apply {
                for (b in bots) {
                    val allow = rulesApps[b.id] ?: BotPermissions.APPS.map { it.key }.toSet()
                    put(b.id.toString(), org.json.JSONArray(BotPermissions.APPS.map { it.key }.filter { it in allow }))
                }
            })
            put("stepLimit", limit.coerceIn(1, TeamAdminRules.MAX_STEP_LIMIT))
            put("requireSend", rulesSend)
            put("requirePay", rulesPay)
            put("requireDelete", rulesDelete)
        }
        db.updateTeam(team.id, team.name, team.botIds, TeamAdminRules.selectLead(team, bots)?.id ?: team.leadId, TeamAdminRules.normalizeRules(rules.toString(), bots).toString(), team.handoff)
        SyncHooks.saved()
        rulesId = -1L
        message = "Saved rules for ${team.name}."
        renderNow()
    }

    private fun handleImport(uri: Uri?) {
        if (uri == null) return
        if (mode == Mode.ABLITERATED) { message = TeamAdminRules.ABLITERATED_ERROR; renderNow(); return }
        val text = readText(uri)
        val res = MarketplaceRules.readPack(text, db.bots())
        if (!res.ok) { message = res.error; renderNow(); return }
        if (res.kind != "team") { message = "That pack is for one bot. Open it in Marketplace instead."; renderNow(); return }
        val now = System.currentTimeMillis()
        val names = db.bots().map { it.name }.toMutableList()
        val ids = mutableListOf<Long>()
        for (pb in res.bots) {
            val existing = db.bots().firstOrNull { it.name.equals(pb.name, ignoreCase = true) }
            if (existing != null) { ids.add(existing.id); continue }
            val target = MarketplaceRules.uniquePackName(pb.name, names)
            names.add(target)
            val rec = MarketplaceRules.botRecordFromPack(pb, target)
            val id = db.addBot(rec.name, rec.job, rec.color, now, rec.notify, rec.model, rec.denyApps, rec.denyVault, rec.denyTools, rec.instructions, rec.paused, rec.autoReview, rec.followUpAutoSend)
            if (id <= 0) { message = "Could not add ${rec.name}."; renderNow(); return }
            for (s in pb.skills) db.addSkill(id, s.name, s.whenToUse, s.steps, now)
            for (r in pb.routines) db.addRoutine(Routine(id = 0L, name = r.name, what = r.what, trigger = r.trigger, everyMinutes = r.everyMinutes, atHour = r.atHour, atMinute = r.atMinute, botId = id, enabled = r.enabled, filter = r.filter, watchUrl = r.watchUrl, watchNeedle = r.watchNeedle, createdAt = now))
            ids.add(id)
        }
        db.ensureLead()
        val members = ids.mapNotNull { id -> db.bot(id) }
        val (leadId, rulesJson) = TeamAdminRules.applySettings(res.settings, members)
        val lead = if (leadId in ids) leadId else (if (BotRules.ROOK_ID in ids) BotRules.ROOK_ID else ids.first())
        val existingTeam = db.teams().firstOrNull { it.name.equals(res.teamName, ignoreCase = true) }
        if (existingTeam != null) {
            db.updateTeam(existingTeam.id, existingTeam.name, ids, lead, rulesJson, res.handoff.ifBlank { existingTeam.handoff }, now)
            message = "Updated team ${existingTeam.name} from the pack, including lead and rules."
        } else {
            db.addTeam(res.teamName, ids, lead, rulesJson, res.handoff, now)
            message = "Imported team ${res.teamName} with lead and rules."
        }
        SyncHooks.saved()
        renderNow()
    }

    private fun startExport(team: TeamRecord) {
        if (mode == Mode.ABLITERATED) { message = TeamAdminRules.ABLITERATED_ERROR; renderNow(); return }
        val members = team.botIds.mapNotNull { id -> db.bot(id)?.let { b -> TeamPackMember(b, db.skills(id), db.routines().filter { it.botId == id }) } }
        val settings = TeamAdminRules.settingsForPack(team, db.bots())
        val handoff = team.handoff.ifBlank { "Lead splits the goal into steps and hands them to the team." }
        val res = MarketplaceRules.buildTeamPack(team.name, handoff, members, settings)
        if (!res.ok) { message = res.error; renderNow(); return }
        pendingText = res.text; pendingName = team.name; pendingCount = members.size
        exportLauncher.launch(res.fileName)
    }

    private fun writePack(uri: Uri?) {
        if (uri == null) return
        message = try {
            contentResolver.openOutputStream(uri)?.bufferedWriter()?.use { it.write(pendingText) }
            pendingText = ""
            val file = MarketplaceRules.exportFileName(pendingName)
            store.recordShared("team", pendingName, file, pendingCount, uri.toString())
            "Saved team pack $file with $pendingCount bots, including lead and rules. ${MarketplaceRules.NO_LINK_LINE} ${MarketplaceRules.NO_SECRETS_LINE}"
        } catch (e: Exception) { "Could not write that team pack." }
        renderNow()
    }

    private fun confirmDelete(team: TeamRecord) {
        val text = "Delete team ${team.name}? This removes the team, its chat and its run history. The bots themselves are never deleted."
        AlertDialog.Builder(this)
            .setTitle("Delete team?")
            .setMessage(text)
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Delete team") { _, _ ->
                db.deleteTeam(team.id)
                SyncHooks.saved()
                message = "Deleted team ${team.name}. Its bots were kept."
                if (rulesId == team.id) rulesId = -1L
                renderNow()
            }
            .show()
    }

    override fun renderNow() {
        column.removeAllViews()
        statusCard(message)
        if (mode == Mode.ABLITERATED) {
            val c = card()
            c.tag = "teams_off"
            c.addView(label(TeamAdminRules.OFF_LINE, 17f, palette.textPrimary, true))
            c.addView(label(TeamAdminRules.OFF_BODY, 14f, palette.textSecondary).apply { layoutParams = gapTop(4) })
            addCard(c)
            return
        }
        val bots = db.bots().filter { !it.archived }
        column.addView(label(
            "A team is 2 to 6 saved bots with one lead and its own run rules. Teams live on this phone and share as a .rookpack file. ${MarketplaceRules.NO_LINK_LINE}",
            13.5f, palette.textSecondary
        ))
        val importBtn = button("Import team pack (.rookpack)", false)
        importBtn.tag = "teams_import"
        importBtn.setOnClickListener { importLauncher.launch(arrayOf("application/json", "text/plain", "*/*")) }
        column.addView(importBtn, gapTop(10))
        val newBtn = button(if (formOpen && formId <= 0) "Close team form" else "New team")
        newBtn.tag = "teams_new"
        newBtn.setOnClickListener {
            captureForm()
            if (formOpen && formId <= 0) { formOpen = false; nameIn = null } else openForm(null)
            renderNow()
        }
        column.addView(newBtn, gapTop(10))

        if (formOpen) renderForm(bots)

        val teams = db.teams()
        if (teams.isEmpty() && !formOpen) {
            val c = card()
            c.addView(label("No teams yet. Make one from 2 to 6 bots.", 14f, palette.textSecondary))
            addCard(c)
        }
        for (t in teams) renderTeam(t, bots)
    }

    private fun renderForm(bots: List<Bot>) {
        val c = card()
        c.tag = "team_form"
        c.addView(label(if (formId > 0) "Edit team" else "New team", 16f, palette.textPrimary, true))
        c.addView(label("Team name", 13f, palette.textSecondary).apply { layoutParams = gapTop(6) })
        nameIn = field("Team name", nameDraft)
        c.addView(nameIn)
        c.addView(label("Pick bots (${TeamAdminRules.MIN_BOTS} to ${TeamAdminRules.MAX_BOTS}). Tap Lead to pick who leads.", 13f, palette.textSecondary).apply { layoutParams = gapTop(8) })
        for (b in bots) {
            val selected = b.id in pick
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
            row.setPadding(0, dp(5), 0, dp(5))
            row.tag = "team_form_bot_${b.id}"
            val pickBtn = button(if (selected) "[x] ${b.name}" else "[ ] ${b.name}", false)
            pickBtn.textSize = 13f
            pickBtn.setOnClickListener {
                captureForm()
                if (selected) {
                    pick.remove(b.id)
                    if (pickLead == b.id) pickLead = -1L
                } else if (pick.size < TeamAdminRules.MAX_BOTS) pick.add(b.id) else message = "A team allows at most ${TeamAdminRules.MAX_BOTS} bots."
                renderNow()
            }
            row.addView(pickBtn, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            if (selected) {
                val isLead = pickLead == b.id || (pickLead == -1L && b.id == BotRules.ROOK_ID)
                val leadBtn = button(if (isLead) "Lead" else "Make lead", false)
                leadBtn.textSize = 12f
                leadBtn.tag = "team_form_lead_${b.id}"
                leadBtn.setOnClickListener { captureForm(); pickLead = b.id; renderNow() }
                row.addView(leadBtn, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(6) })
            }
            c.addView(row)
            c.addView(label("${TeamAdminRules.roleOf(b)}", 12f, palette.textSecondary))
        }
        val save = button(if (formId > 0) "Save team" else "Create team")
        save.tag = "team_form_save"
        save.setOnClickListener { closeKeyboard(); saveTeam() }
        val cancel = button("Cancel", false)
        cancel.setOnClickListener { formOpen = false; formId = -1L; nameIn = null; pick = mutableSetOf(); pickLead = -1L; renderNow() }
        c.addView(buttonRow(save, cancel))
        addCard(c)
    }

    private fun renderTeam(t: TeamRecord, bots: List<Bot>) {
        val c = card()
        c.tag = "team_card_${t.id}"
        val lead = TeamAdminRules.selectLead(t, bots)
        c.addView(label(t.name, 16f, palette.textPrimary, true))
        c.addView(label("Lead: ${lead?.name ?: "not set"}", 13.5f, palette.accentTop, true).apply { layoutParams = gapTop(3) })
        for (id in t.botIds) {
            val b = bots.firstOrNull { it.id == id } ?: continue
            val isLead = lead?.id == b.id
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; layoutParams = gapTop(5) }
            row.addView(label("${b.name}${if (isLead) " (lead)" else ""} — ${TeamAdminRules.roleOf(b)}", 13f, palette.textOnCard), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            if (t.botIds.size > TeamAdminRules.MIN_BOTS) {
                val rm = button("Remove", false)
                rm.textSize = 11.5f
                rm.tag = "team_remove_${t.id}_${b.id}"
                rm.setOnClickListener {
                    val ids = t.botIds.filter { it != b.id }
                    val newLead = if (lead?.id == b.id) (if (BotRules.ROOK_ID in ids) BotRules.ROOK_ID else ids.first()) else (lead?.id ?: ids.first())
                    val members = ids.mapNotNull { x -> db.bot(x) }
                    val r = TeamAdminRules.normalizeRules(t.rulesJson, members)
                    db.updateTeam(t.id, t.name, ids, newLead, r.toString(), t.handoff)
                    SyncHooks.saved()
                    message = "Removed ${b.name} from ${t.name}. The bot was kept."
                    renderNow()
                }
                row.addView(rm, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(4) })
            }
            c.addView(row)
        }
        c.addView(label(TeamAdminRules.rulesSummary(t, bots), 12.5f, palette.textSecondary).apply { layoutParams = gapTop(6) })

        val chat = button("Open team chat")
        chat.tag = "team_chat_${t.id}"
        chat.setOnClickListener { startActivity(Intent(this, TeamChatActivity::class.java).putExtra("mode", mode.name).putExtra("team_id", t.id)) }
        val edit = button("Edit / lead", false)
        edit.tag = "team_edit_${t.id}"
        edit.setOnClickListener { captureForm(); openForm(t); renderNow() }
        val rules = button("Rules", false)
        rules.tag = "team_rules_${t.id}"
        rules.setOnClickListener { openRules(t) }
        c.addView(chat, gapTop(10))
        c.addView(buttonRow(edit, rules))
        val exp = button("Export pack", false)
        exp.tag = "team_export_${t.id}"
        exp.setOnClickListener { startExport(t) }
        val del = dangerButton("Delete team")
        del.tag = "team_delete_${t.id}"
        del.setOnClickListener { confirmDelete(t) }
        c.addView(buttonRow(exp, del))

        if (rulesId == t.id) renderRulesEditor(c, t, bots)

        val runs = db.teamRuns(t.id, 5)
        c.addView(label("History (last ${runs.size})", 13.5f, palette.textPrimary, true).apply { layoutParams = gapTop(12) })
        if (runs.isEmpty()) c.addView(label("No team runs yet. Open the team chat and give one goal.", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(3) })
        for (run in runs) {
            c.addView(label("Goal: ${run.goal.take(140)}", 13f, palette.textOnCard, true).apply { layoutParams = gapTop(8) })
            c.addView(label("Result: ${run.result.replace(Regex("\\s+"), " ").take(220)}", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(2) })
            val rows = TeamAdminRules.tableRows(run.tableJson)
            if (rows.isNotEmpty()) c.addView(label("Who did what: " + rows.joinToString("; ") { "${it.first}: ${it.second} — ${it.third}" }, 12f, palette.textSecondary).apply { layoutParams = gapTop(2) })
            c.addView(label("${run.status} · ${TeamAdminRules.costLine(run)}", 12f, palette.textSecondary).apply { layoutParams = gapTop(2) })
        }
        addCard(c)
    }

    private fun renderRulesEditor(c: LinearLayout, t: TeamRecord, bots: List<Bot>) {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = Ui.gradient(d, palette.stepFill, palette.stepFill, palette.stepStroke, 1f, 12f)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            layoutParams = gapTop(10)
        }
        box.tag = "team_rules_editor_${t.id}"
        box.addView(label("Run rules for ${t.name}", 14.5f, palette.textPrimary, true))
        val memberBots = t.botIds.mapNotNull { id -> bots.firstOrNull { it.id == id } }
        for (b in memberBots) {
            box.addView(label("${b.name} — model (blank = bot's own or shared chain)", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(8) })
            val mi = field("Model name", rulesModels[b.id].orEmpty())
            mi.tag = "team_model_${b.id}"
            modelInputs[b.id] = mi
            box.addView(mi)
            box.addView(label("Apps ${b.name} may touch", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(6) })
            for (app in BotPermissions.APPS) {
                val cb = CheckBox(this).apply {
                    text = app.label
                    textSize = 13f
                    setTextColor(palette.textPrimary)
                    isChecked = (rulesApps[b.id] ?: BotPermissions.APPS.map { it.key }.toSet()).contains(app.key)
                    tag = "team_app_${b.id}_${app.key}"
                    setOnCheckedChangeListener { _, on ->
                        val cur = rulesApps.getOrPut(b.id) { BotPermissions.APPS.map { it.key }.toMutableSet() }
                        if (on) cur.add(app.key) else cur.remove(app.key)
                    }
                }
                box.addView(cb)
            }
        }
        box.addView(label("Step limit per run (1 to ${TeamAdminRules.MAX_STEP_LIMIT})", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(8) })
        stepInput = field("Step limit", rulesStep, numeric = true)
        stepInput?.tag = "team_step_limit"
        box.addView(stepInput)
        fun switch(text: String, checked: Boolean, tag: String, onChange: (Boolean) -> Unit) {
            val cb = CheckBox(this).apply {
                this.text = text; textSize = 13f; setTextColor(palette.textPrimary); isChecked = checked; this.tag = tag
                setOnCheckedChangeListener { _, on -> onChange(on) }
            }
            box.addView(cb, gapTop(4))
        }
        switch("Send needs an approval card", rulesSend, "team_require_send") { rulesSend = it }
        switch("Pay needs an approval card", rulesPay, "team_require_pay") { rulesPay = it }
        switch("Delete needs an approval card", rulesDelete, "team_require_delete") { rulesDelete = it }
        box.addView(label("Approval cards use the Approval Inbox. A bot only touches the apps ticked here and uses the model set here.", 12f, palette.textSecondary).apply { layoutParams = gapTop(4) })
        val save = button("Save rules")
        save.tag = "team_rules_save"
        save.setOnClickListener { closeKeyboard(); saveRules(t) }
        val cancel = button("Cancel", false)
        cancel.setOnClickListener { rulesId = -1L; modelInputs = mutableMapOf(); stepInput = null; renderNow() }
        box.addView(buttonRow(save, cancel))
        c.addView(box)
    }
}
