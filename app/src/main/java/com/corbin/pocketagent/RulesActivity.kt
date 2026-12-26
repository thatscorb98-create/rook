package com.corbin.pocketagent

import android.app.AlertDialog
import android.os.Bundle
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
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

    override fun onCreateScreen() {
        db = MemoryDb(this)
        renderRules()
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
                val line = "${fmt.format(Date(e.at))} · ${e.rule} · ${e.action} · ${e.outcome}"
                lc.addView(label(line, 13f, palette.textSecondary).apply { if (i > 0) layoutParams = gapTop(6) })
            }
        }
        addCard(lc)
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
