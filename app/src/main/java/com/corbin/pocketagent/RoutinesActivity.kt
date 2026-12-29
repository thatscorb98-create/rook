package com.corbin.pocketagent

import android.content.Intent
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import org.json.JSONObject

/** Piece 87: recorded routines for the active bot and channel. Steps can be edited, reordered, given asked inputs and replayed. */
class RoutinesActivity : RookScreen("Routines") {
    private lateinit var db: MemoryDb
    private var botId: Long = BotRules.ROOK_ID
    private var channelId: Long = ChannelRules.DEFAULT_ID
    private var limitShown: Boolean = false

    override fun onCreateScreen() {
        db = MemoryDb(this)
        botId = intent.getLongExtra("bot_id", BotPrefs.active(this, BotRules.ROOK_ID))
        channelId = intent.getLongExtra("channel_id", ChannelPrefs.current(this))
        if (db.bot(botId) == null) botId = BotRules.ROOK_ID
        if (db.channel(channelId) == null) channelId = ChannelRules.DEFAULT_ID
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
            column.addView(label("Routines are off in Abliterated mode.", 16f, palette.textPrimary, true))
            column.addView(label(TaughtRoutineRules.ABL_OFF, 14f, palette.textSecondary).apply { layoutParams = gapTop(8) })
            return
        }
        val botName = db.bot(botId)?.name ?: "Rook"
        val channelName = db.channel(channelId)?.name ?: "Main"
        column.addView(label("Recorded routines for $botName in $channelName", 13.5f, palette.textSecondary))
        column.addView(label(TaughtRoutineRules.LIMIT_LINE, 13.5f, palette.textSecondary).apply { layoutParams = gapTop(6) })
        column.addView(label(TaughtRoutineRules.APPROVAL_LINE, 13.5f, palette.textSecondary).apply { layoutParams = gapTop(4) })
        val routines = db.taughtRoutines(botId, channelId)
        if (routines.isEmpty()) {
            column.addView(label("No recorded routines in this channel yet. Tap Record in chat, do the job once, then tap Stop and save.", 14f, palette.textSecondary).apply { layoutParams = gapTop(14) })
            return
        }
        for (routine in routines) addRoutineCard(routine)
    }

    private data class ArgEditor(val key: String, val original: Any?, val field: EditText, val ask: CheckBox, val prompt: EditText)
    private data class StepEditor(val original: RoutineStep, val line: EditText, val args: List<ArgEditor>)

    private fun putArg(args: JSONObject, key: String, original: Any?, text: String) {
        when (original) {
            is Boolean -> args.put(key, text.trim().equals("true", true) || text.trim() == "1")
            is Int -> args.put(key, text.trim().toIntOrNull() ?: text)
            is Long -> args.put(key, text.trim().toLongOrNull() ?: text)
            is Double -> args.put(key, text.trim().toDoubleOrNull() ?: text)
            else -> args.put(key, text)
        }
    }

    private fun capture(editors: List<StepEditor>): List<RoutineStep> = editors.map { e ->
        val args = JSONObject()
        val ask = JSONObject()
        for (a in e.args) {
            putArg(args, a.key, a.original, a.field.text.toString())
            val prompt = a.prompt.text.toString().trim()
            if (a.ask.isChecked) ask.put(a.key, prompt.ifBlank { a.key })
        }
        e.original.copy(args = args, ask = ask, line = TaughtRoutineRules.cleanLine(e.line.text.toString()))
    }

    private fun addRoutineCard(routine: TaughtRoutine) {
        val card = card()
        card.addView(label("Routine", 12f, palette.textSecondary, true))
        val nameIn = field("Routine name", routine.name)
        val descIn = field("One line: what this routine does", routine.description)
        card.addView(nameIn)
        card.addView(descIn)
        val editors = mutableListOf<StepEditor>()
        for ((idx, step0) in routine.steps.withIndex()) {
            val step = step0.copyDeep()
            card.addView(label("Step ${idx + 1} of ${routine.steps.size}", 14.5f, palette.textPrimary, true).apply { layoutParams = gapTop(14) })
            val lineIn = field("Plain line in Rook's words", step.line)
            card.addView(lineIn)
            if (step.result.isNotBlank()) {
                card.addView(label("Gave back: " + step.result.replace(Regex("\\s+"), " ").take(160), 12.5f, palette.textSecondary).apply { layoutParams = gapTop(4) })
            }
            val argEditors = mutableListOf<ArgEditor>()
            val keys = step.args.keys()
            val keyList = mutableListOf<String>()
            while (keys.hasNext()) keyList.add(keys.next())
            keyList.sort()
            for (key in keyList) {
                val value = step.args.opt(key)
                val textValue = if (value == null || value == JSONObject.NULL) "" else value.toString()
                card.addView(label("Input: $key", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(8) })
                val input = field("Value for $key", textValue)
                card.addView(input)
                val askBox = CheckBox(this).apply {
                    text = "Ask at run time"
                    textSize = 13f
                    setTextColor(palette.textPrimary)
                    isChecked = step.ask.has(key)
                }
                card.addView(askBox, gapTop(4))
                val promptIn = field("Prompt shown when asked (for example: address)", step.ask.optString(key, ""))
                promptIn.visibility = if (askBox.isChecked) android.view.View.VISIBLE else android.view.View.GONE
                askBox.setOnCheckedChangeListener { _, checked ->
                    promptIn.visibility = if (checked) android.view.View.VISIBLE else android.view.View.GONE
                }
                card.addView(promptIn)
                argEditors.add(ArgEditor(key, value, input, askBox, promptIn))
            }
            editors.add(StepEditor(step, lineIn, argEditors))

            val up = button("Move up", false)
            up.isEnabled = idx > 0
            up.setOnClickListener {
                val captured = capture(editors).toMutableList()
                val moved = TaughtRoutineRules.moveStep(captured, step.id, -1)
                saveRoutine(routine, nameIn.text.toString(), descIn.text.toString(), moved, "Moved step up.")
            }
            val down = button("Move down", false)
            down.isEnabled = idx < routine.steps.size - 1
            down.setOnClickListener {
                val captured = capture(editors).toMutableList()
                val moved = TaughtRoutineRules.moveStep(captured, step.id, 1)
                saveRoutine(routine, nameIn.text.toString(), descIn.text.toString(), moved, "Moved step down.")
            }
            val del = dangerButton("Delete step")
            del.setOnClickListener {
                val captured = capture(editors).toMutableList()
                val left = TaughtRoutineRules.deleteStep(captured, step.id)
                if (left.isEmpty()) {
                    db.deleteTaughtRoutine(routine.id)
                    SyncHooks.saved()
                    message = "Deleted routine \"${routine.name}\" because its last step was removed."
                    renderNow()
                } else {
                    saveRoutine(routine, nameIn.text.toString(), descIn.text.toString(), left, "Deleted step ${idx + 1}.")
                }
            }
            card.addView(buttonRow(up, down, del))
        }

        val save = button("Save changes")
        save.setOnClickListener {
            saveRoutine(routine, nameIn.text.toString(), descIn.text.toString(), capture(editors), "Saved routine \"${routine.name.trim()}\".")
        }
        val run = button("Run routine", false)
        run.setOnClickListener {
            val captured = capture(editors)
            val err = TaughtRoutineRules.validate(nameIn.text.toString(), descIn.text.toString(), captured)
            if (err != null) {
                message = err
                renderNow()
                return@setOnClickListener
            }
            val updated = TaughtRoutineRules.normalize(routine.copy(name = nameIn.text.toString(), description = descIn.text.toString(), steps = captured, updatedAt = System.currentTimeMillis()))
            db.updateTaughtRoutine(updated)
            SyncHooks.saved()
            openRunDialog(updated)
        }
        val delRoutine = dangerButton("Delete routine")
        delRoutine.setOnClickListener {
            db.deleteTaughtRoutine(routine.id)
            SyncHooks.saved()
            message = "Deleted routine \"${routine.name}\"."
            renderNow()
        }
        card.addView(buttonRow(save, run))
        card.addView(buttonRow(delRoutine))
        addCard(card)
    }

    private fun saveRoutine(routine: TaughtRoutine, name: String, description: String, steps: List<RoutineStep>, done: String) {
        val err = TaughtRoutineRules.validate(name, description, steps)
        if (err != null) {
            message = err
            renderNow()
            return
        }
        val updated = TaughtRoutineRules.normalize(routine.copy(name = name, description = description, steps = steps, updatedAt = System.currentTimeMillis()))
        db.updateTaughtRoutine(updated)
        SyncHooks.saved()
        message = done
        renderNow()
    }

    /** Collects asked-for values, then asks the chat screen to replay this routine in this channel. */
    private fun openRunDialog(routine: TaughtRoutine) {
        val need = LinkedHashMap<String, Pair<String, String>>()
        for ((idx, step) in routine.steps.withIndex()) {
            val keys = step.ask.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                val prompt = step.ask.optString(k, k).ifBlank { k }
                if (!need.containsKey(k)) need[k] = (prompt to "Step ${idx + 1}: $prompt")
            }
        }
        if (need.isEmpty()) {
            launchReplay(routine, emptyMap())
            return
        }
        val navy = 0xFF1F2A44.toInt()
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(8), dp(20), 0) }
        val fields = LinkedHashMap<String, EditText>()
        for ((k, item) in need) {
            box.addView(TextView(this).apply { text = item.second; textSize = 12.5f; setTextColor(0xFF5B6478.toInt()) })
            val input = EditText(this).apply { hint = item.first; isSingleLine = true; textSize = 15f; setTextColor(navy) }
            box.addView(input)
            fields[k] = input
        }
        var pending = true
        val dialog = AlertDialog.Builder(this)
            .setTitle("Run \"${routine.name}\"")
            .setView(box)
            .setPositiveButton("Run routine") { _, _ ->
                val inputs = LinkedHashMap<String, String>()
                var missing = ""
                for ((k, input) in fields) {
                    val value = input.text.toString().trim()
                    if (value.isEmpty()) { missing = need[k]?.first ?: k; break }
                    inputs[k] = value
                }
                pending = false
                if (missing.isNotEmpty()) {
                    Toast.makeText(this, "Enter a value for $missing.", Toast.LENGTH_LONG).show()
                    return@setPositiveButton
                }
                launchReplay(routine, inputs)
            }
            .setNegativeButton("Cancel", null)
            .create()
        dialog.setOnShowListener {
            val p = palette
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setTextColor(p.accentTop)
            dialog.getButton(AlertDialog.BUTTON_NEGATIVE).setTextColor(p.accentTop)
            dialog.window?.setBackgroundDrawable(Ui.cardBackground(d, p.cardTop, p.cardBottom, p.cardStroke, 20f, 18f))
        }
        dialog.show()
    }

    private fun launchReplay(routine: TaughtRoutine, inputs: Map<String, String>) {
        val o = JSONObject()
        for ((k, v) in inputs) o.put(k, v)
        val i = Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra("taught_routine_id", routine.id)
            .putExtra("taught_routine_inputs", o.toString())
        startActivity(i)
        finish()
    }
}
