package com.corbin.pocketagent

import android.app.AlertDialog
import android.os.Bundle
import android.view.ViewGroup
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Auto Review rules: a list of exact-match rules with on/off, action type, match and outcome,
 * plus the last 50 automatic decisions. Abliterated mode shows no rules and turns every rule off.
 */
class RulesActivity : RookScreen("Rules") {
    private lateinit var db: MemoryDb
    private var formOpen = false
    private var editId = -1L
    private var nameIn: EditText? = null
    private var matchIn: EditText? = null
    private var formName: String = ""
    private var formMatch: String = ""
    private var formType: String = AutoReviewRules.SEND_EMAIL
    private var formOutcome: String = AutoReviewRules.DENY
    private var formError: String = ""
    private var checkinEnabled = false
    private var checkinHour = "08"
    private var checkinMinute = "00"
    private var checkinThreadId = -1L
    private var checkinHourIn: EditText? = null
    private var checkinMinuteIn: EditText? = null

    override fun onCreateScreen() {
        db = MemoryDb(this)
        val cfg = LeadCheckinPrefs.load(this)
        checkinEnabled = cfg.enabled
        checkinHour = String.format(Locale.US, "%02d", cfg.hour)
        checkinMinute = String.format(Locale.US, "%02d", cfg.minute)
        checkinThreadId = cfg.threadId
        renderRules()
    }

    private fun captureCheckinFields() {
        checkinHourIn?.text?.toString()?.trim()?.let { if (it.isNotEmpty()) checkinHour = it }
        checkinMinuteIn?.text?.toString()?.trim()?.let { if (it.isNotEmpty()) checkinMinute = it }
    }

    override fun onResume() {
        super.onResume()
        if (created) renderRules()
    }

    private fun openForm(rule: AutoRule?) {
        closeKeyboard()
        formOpen = true
        editId = rule?.id ?: -1L
        formName = rule?.name.orEmpty()
        formMatch = rule?.match.orEmpty()
        formType = rule?.actionType ?: AutoReviewRules.SEND_EMAIL
        formOutcome = rule?.outcome ?: AutoReviewRules.DENY
        if (AutoReviewRules.isRestricted(formType) && formOutcome == AutoReviewRules.APPROVE) formOutcome = AutoReviewRules.DENY
        formError = ""
        nameIn = null
        matchIn = null
        renderRules()
    }

    private fun closeForm() {
        closeKeyboard()
        formOpen = false
        editId = -1L
        formName = ""
        formMatch = ""
        formError = ""
        nameIn = null
        matchIn = null
    }

    private fun captureForm() {
        if (formOpen) {
            formName = nameIn?.text?.toString().orEmpty()
            formMatch = matchIn?.text?.toString().orEmpty()
        }
    }

    override fun renderNow() { renderRules() }

    private fun renderRules() {
        column.removeAllViews()
        statusCard(if (formError.isNotBlank()) formError else message)
        if (mode == Mode.ABLITERATED) {
            formOpen = false
            column.addView(label(AutoReviewRules.OFF_LINE, 17f, palette.textPrimary, true))
            column.addView(label(AutoReviewRules.OFF_BODY, 14f, palette.textSecondary).apply { layoutParams = gapTop(8) })
            column.addView(label("No rules are listed here. Switching to Normal keeps any saved rules.", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(8) })
            return
        }
        val rules = db.autoRules()
        val log = db.autoRunLog()
        column.addView(label(
            "Auto Review rules decide simple actions before you see a card. Match is exact only. Deny always wins over approve. Payment, delete and public page publish can only deny. With no rules, every action asks as today.",
            13.5f, palette.textSecondary
        ))
        val add = button(if (formOpen) "Close form" else "Add rule", !formOpen)
        add.setOnClickListener {
            if (formOpen) closeForm() else openForm(null)
            renderRules()
        }
        column.addView(add, gapTop(10))

        if (formOpen) renderForm(rules)

        column.addView(label("Rules (${rules.size})", 13f, palette.textSecondary, true).apply { layoutParams = gapTop(14) })
        if (rules.isEmpty()) {
            column.addView(label(AutoReviewRules.NO_RULES_LINE, 14f, palette.textSecondary).apply { layoutParams = gapTop(6) })
        }
        for (r in rules) renderRuleCard(r)

        column.addView(label("Run log (last ${AutoReviewRules.MAX_LOG})", 13f, palette.textSecondary, true).apply { layoutParams = gapTop(16) })
        val lc = card()
        if (log.isEmpty()) {
            lc.addView(label("No automatic decisions yet.", 13.5f, palette.textSecondary))
        } else {
            val fmt = SimpleDateFormat("MM-dd HH:mm", Locale.US)
            for (i in log.indices) {
                val e = log[i]
                val src = AutoReviewRules.sourceLabel(e.source).ifEmpty { AutoReviewRules.GLOBAL_SOURCE }
                val line = "${fmt.format(Date(e.at))} · $src · ${e.rule} · ${e.action} · ${e.outcome}"
                lc.addView(label(line, 13f, palette.textSecondary).apply { if (i > 0) layoutParams = gapTop(6) })
            }
        }
        addCard(lc)
        renderCheckin()
    }

    private fun renderCheckin() {
        val bots = db.bots()
        val lead = BotRules.leadOf(bots)
        val leadName = lead?.name ?: "Rook"
        val threads = db.threads().filter { lead != null && it.botIds.contains(lead.id) && it.botIds.size >= GroupRules.MIN_BOTS }
        val c = card()
        c.addView(label("Lead check-in", 16f, palette.textPrimary, true))
        val check = CheckBox(this).apply {
            text = "Rook opens a check-in chat"
            isChecked = checkinEnabled
            setTextColor(palette.textPrimary)
            textSize = 15f
            setOnCheckedChangeListener { _, checked -> checkinEnabled = checked }
        }
        c.addView(check, gapTop(8))
        c.addView(label("Off by default. When on, $leadName (the lead bot) posts a check-in in the chosen group on this daily schedule, asking the other bots for their status and one next step using their real job and routine state. It appears in the group thread like any other message.", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(4) })
        c.addView(label("Hour (0-23)", 12.5f, palette.textSecondary, true).apply { layoutParams = gapTop(10) })
        checkinHourIn = field("Hour", checkinHour, numeric = true)
        c.addView(checkinHourIn)
        c.addView(label("Minute (0-59)", 12.5f, palette.textSecondary, true).apply { layoutParams = gapTop(6) })
        checkinMinuteIn = field("Minute", checkinMinute, numeric = true)
        c.addView(checkinMinuteIn)
        c.addView(label("Group for check-in", 13f, palette.textPrimary, true).apply { layoutParams = gapTop(12) })
        if (threads.isEmpty()) {
            c.addView(label("No group with $leadName and another bot yet. Create one in Bots first.", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(4) })
        } else {
            for (t in threads) {
                val selected = t.id == checkinThreadId
                val row = label((if (selected) "[x] " else "[ ] ") + t.name, 14f, if (selected) palette.textPrimary else palette.textSecondary)
                row.setPadding(0, dp(6), 0, dp(6))
                row.setOnClickListener {
                    captureCheckinFields()
                    checkinThreadId = t.id
                    renderRules()
                }
                c.addView(row)
            }
            val saved = LeadCheckinPrefs.load(this)
            if (saved.enabled) {
                val gname = threads.firstOrNull { it.id == saved.threadId }?.name ?: threads.firstOrNull()?.name ?: "first lead group"
                c.addView(label("Scheduled next: ${LeadCheckinRules.formatTime(LeadCheckinRules.nextRunAt(saved.hour, saved.minute))} · group $gname", 12f, palette.textSecondary).apply { layoutParams = gapTop(6) })
            }
        }
        val save = button("Save check-in")
        save.setOnClickListener {
            closeKeyboard()
            captureCheckinFields()
            val h = checkinHour.trim().toIntOrNull()
            val m = checkinMinute.trim().toIntOrNull()
            val err = if (h == null || m == null) "Hour and minute must be numbers." else LeadCheckinRules.validate(h, m)
            if (err != null || h == null || m == null) {
                message = err ?: "Hour and minute must be numbers."
                renderRules()
                return@setOnClickListener
            }
            val tid = checkinThreadId.takeIf { id -> threads.any { it.id == id } } ?: threads.firstOrNull()?.id ?: -1L
            checkinThreadId = tid
            if (checkinEnabled && tid < 0) {
                message = "Create a group with $leadName and another bot first."
                renderRules()
                return@setOnClickListener
            }
            val cfg = LeadCheckinConfig(checkinEnabled, h, m, tid, System.currentTimeMillis())
            LeadCheckinPrefs.save(this, cfg)
            LeadCheckinScheduler.apply(this)
            SyncHooks.saved()
            message = if (cfg.enabled) "Check-in saved. Next run: ${LeadCheckinRules.formatTime(LeadCheckinRules.nextRunAt(h, m))}." else "Check-in saved: off."
            renderRules()
        }
        val run = button("Run check-in now", false)
        run.setOnClickListener {
            closeKeyboard()
            captureCheckinFields()
            val h = checkinHour.trim().toIntOrNull()
            val m = checkinMinute.trim().toIntOrNull()
            val err = if (h == null || m == null) "Hour and minute must be numbers." else LeadCheckinRules.validate(h, m)
            if (err != null || h == null || m == null) {
                message = err ?: "Hour and minute must be numbers."
                renderRules()
                return@setOnClickListener
            }
            val tid = checkinThreadId.takeIf { id -> threads.any { it.id == id } } ?: threads.firstOrNull()?.id ?: -1L
            if (tid < 0) {
                message = "Create a group with $leadName and another bot first."
                renderRules()
                return@setOnClickListener
            }
            checkinThreadId = tid
            val cfg = LeadCheckinConfig(checkinEnabled, h, m, tid)
            message = "Running check-in..."
            renderRules()
            lifecycleScope.launch {
                val msg = withContext(Dispatchers.IO) { LeadCheckinRunner.runNow(this@RulesActivity, cfg) }
                message = msg
                renderRules()
            }
        }
        c.addView(buttonRow(save, run))
        addCard(c)
    }

    private fun renderForm(rules: List<AutoRule>) {
        val c = card()
        c.addView(label(if (editId > 0) "Edit rule" else "New rule", 16f, palette.textPrimary, true))
        captureForm()
        val nf = field("Rule name (for example Send to my own gmail)", formName)
        nameIn = nf
        c.addView(nf, gapTop(8))
        c.addView(label("Applies to", 13f, palette.textSecondary).apply { layoutParams = gapTop(10) })
        val typeRows = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        for (chunk in AutoReviewRules.ACTION_TYPES.chunked(2)) {
            val line = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            for ((type, typeLabel) in chunk) {
                val chip = BotUi.chip(this@RulesActivity, palette, typeLabel, formType == type)
                chip.setOnClickListener {
                    captureForm()
                    formType = type
                    if (AutoReviewRules.isRestricted(type)) formOutcome = AutoReviewRules.DENY
                    formError = ""
                    renderRules()
                }
                line.addView(chip, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(4) })
            }
            typeRows.addView(line, gapTop(4))
        }
        c.addView(typeRows, gapTop(6))
        c.addView(label("Match — ${AutoReviewRules.matchHint(formType)}", 13f, palette.textSecondary).apply { layoutParams = gapTop(10) })
        val mf = field("Exact match, no wildcards", formMatch)
        matchIn = mf
        c.addView(mf, gapTop(8))
        c.addView(label("Does", 13f, palette.textSecondary).apply { layoutParams = gapTop(10) })
        if (AutoReviewRules.isRestricted(formType)) {
            c.addView(label("Auto-deny only", 14f, palette.textPrimary, true).apply { layoutParams = gapTop(4) })
            c.addView(label("Payment, delete and public page publish can never be auto-approved.", 12f, palette.textSecondary).apply { layoutParams = gapTop(4) })
        } else {
            val outcomeRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            val approveChip = BotUi.chip(this@RulesActivity, palette, "Auto-approve", formOutcome == AutoReviewRules.APPROVE)
            approveChip.setOnClickListener {
                captureForm(); formOutcome = AutoReviewRules.APPROVE; formError = ""; renderRules()
            }
            outcomeRow.addView(approveChip, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(4) })
            val denyChip = BotUi.chip(this@RulesActivity, palette, "Auto-deny", formOutcome == AutoReviewRules.DENY)
            denyChip.setOnClickListener {
                captureForm(); formOutcome = AutoReviewRules.DENY; formError = ""; renderRules()
            }
            outcomeRow.addView(denyChip, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dp(4) })
            c.addView(outcomeRow, gapTop(6))
        }
        val save = button(if (editId > 0) "Save changes" else "Save rule")
        save.setOnClickListener {
            closeKeyboard()
            captureForm()
            val n = formName.trim()
            val m = formMatch.trim()
            val err = AutoReviewRules.validate(n, formType, m, formOutcome, rules, editId)
            if (err != null) {
                formError = err
            } else {
                val now = System.currentTimeMillis()
                if (editId > 0) {
                    db.updateAutoRule(editId, n, true, formType, m, formOutcome, now)
                    message = "Saved rule $n."
                } else {
                    db.addAutoRule(n, true, formType, m, formOutcome, now)
                    message = "Added rule $n."
                }
                SyncHooks.saved()
                closeForm()
                formError = ""
                renderRules()
                return@setOnClickListener
            }
            renderRules()
        }
        val cancel = button("Cancel", false)
        cancel.setOnClickListener { closeForm(); formError = ""; renderRules() }
        c.addView(buttonRow(save, cancel))
        addCard(c)
    }

    private fun renderRuleCard(r: AutoRule) {
        val c = card()
        val head = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = android.view.Gravity.CENTER_VERTICAL }
        val title = label(r.name, 16f, palette.textPrimary, true)
        head.addView(title, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        val toggle = button(if (r.enabled) "On" else "Off", r.enabled)
        toggle.setOnClickListener {
            db.updateAutoRule(r.id, r.name, !r.enabled, r.actionType, r.match, r.outcome, System.currentTimeMillis())
            SyncHooks.saved()
            message = "Rule ${r.name} is ${if (r.enabled) "off" else "on"}."
            renderRules()
        }
        head.addView(toggle, LinearLayout.LayoutParams(dp(72), ViewGroup.LayoutParams.WRAP_CONTENT))
        c.addView(head)
        c.addView(label("Applies to: ${AutoReviewRules.actionLabel(r.actionType)}", 13.5f, palette.textSecondary).apply { layoutParams = gapTop(6) })
        c.addView(label("Matches: ${AutoReviewRules.matchSummary(r)}", 13.5f, palette.textSecondary).apply { layoutParams = gapTop(4) })
        c.addView(label("Does: ${AutoReviewRules.outcomeLabel(r.outcome)}", 13.5f, palette.textSecondary).apply { layoutParams = gapTop(4) })
        val edit = button("Edit", false)
        edit.setOnClickListener { openForm(r) }
        val del = button("Delete", false)
        del.setOnClickListener {
            AlertDialog.Builder(this)
                .setTitle("Delete rule?")
                .setMessage("Delete \"${r.name}\"? Actions that matched it will ask the card again.")
                .setPositiveButton("Delete") { _, _ ->
                    db.deleteAutoRule(r.id)
                    SyncHooks.saved()
                    if (editId == r.id) closeForm()
                    message = "Deleted rule ${r.name}."
                    renderRules()
                }
                .setNegativeButton("Cancel", null)
                .show()
        }
        c.addView(buttonRow(edit, del))
        addCard(c)
    }
}
