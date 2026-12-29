package com.corbin.pocketagent

import android.app.AlertDialog
import android.graphics.Typeface
import android.text.InputType
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast

/** Piece 82: the real machine list. Only heartbeats make a row. Stale machines show plainly and are not offered. */
class MachinesActivity : RookScreen("Machines") {
    private lateinit var db: MemoryDb

    override fun onCreateScreen() {
        db = MemoryDb(this)
        renderNow()
        if (mode == Mode.NORMAL && MachineRuntime.proofPeersUrl().isNotEmpty()) {
            Thread {
                try { MachineRuntime.refreshProofPeers(db); MachineRuntime.local(this, db) } catch (e: Exception) { }
                runOnUiThread { if (created && !isFinishing) renderNow() }
            }.start()
        }
    }

    override fun onResume() {
        super.onResume()
        if (created) renderNow()
    }

    override fun renderNow() {
        column.removeAllViews()
        if (mode == Mode.ABLITERATED) {
            statusCard(MachineRules.ABL_OFF)
            return
        }
        val now = System.currentTimeMillis()
        try { MachineRuntime.local(this, db, now) } catch (e: Exception) { }
        val machines = try { MachineRuntime.all(this, db, now) } catch (e: Exception) { emptyList() }
        column.addView(label("Machines Rook has really seen. Reachable ones can take a job. A machine that is off or not seen for a while is shown as not reachable and is not offered for work.", 14f, palette.textSecondary))
        if (machines.isEmpty()) {
            statusCard("No machine has sent a heartbeat yet.")
            return
        }
        val ownId = MachineIdentity.id(this)
        for (m in machines) {
            val c = card()
            c.tag = "machine-" + m.id
            c.contentDescription = "Machine " + m.name
            val name = label(m.name, 16f, palette.textOnCard, true)
            name.contentDescription = "machine-name"
            c.addView(name)
            c.addView(label(MachineRules.platformLabel(m.platform) + " · " + m.appVersion.ifBlank { "version unknown" }, 12.5f, palette.textSecondary).apply {
                setPadding(0, dp(2), 0, 0)
            })
            val reach = MachineRules.reachable(m, now)
            val status = label(MachineRules.statusLine(m, now), 13.5f, if (reach) palette.successText else palette.errorText, true).apply {
                setPadding(0, dp(6), 0, 0)
            }
            status.contentDescription = "machine-status"
            c.addView(status)
            c.addView(label(MachineRules.longLine(m, now), 12.5f, palette.textSecondary).apply {
                setPadding(0, dp(2), 0, 0)
            })
            if (!reach) {
                c.addView(label("Not offered for work while it is not reachable.", 12f, palette.textSecondary).apply {
                    setPadding(0, dp(2), 0, 0)
                })
            }
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) }
            }
            val rename = button("Rename", false).apply {
                contentDescription = "Rename " + m.name
                setOnClickListener { askRename(m) }
            }
            row.addView(rename, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            val remove = button("Remove", false).apply {
                contentDescription = "Remove " + m.name
                isEnabled = m.id != ownId
                alpha = if (m.id == ownId) 0.45f else 1f
                setOnClickListener { askRemove(m) }
            }
            row.addView(remove, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dp(8) })
            c.addView(row)
            if (m.id == ownId) {
                c.addView(label("This machine stays in the list.", 11.5f, palette.textSecondary).apply { setPadding(0, dp(4), 0, 0) })
            }
            addCard(c)
        }
        val note = label("Removing a machine removes only its entry here. Files, memory and other data on that machine are kept. Passwords and keys never leave the machine where they were entered.", 12f, palette.textSecondary)
        column.addView(note, gapTop(14))
    }

    private fun askRename(m: Machine) {
        val input = EditText(this).apply {
            setText(m.name)
            hint = "Machine name"
            inputType = InputType.TYPE_CLASS_TEXT
            setSelection(text.length)
        }
        val wrap = LinearLayout(this).apply { setPadding(dp(18), dp(8), dp(18), 0); addView(input) }
        AlertDialog.Builder(this)
            .setTitle("Rename machine")
            .setView(wrap)
            .setPositiveButton("Save") { _, _ ->
                val clean = input.text.toString().trim()
                if (clean.isEmpty()) {
                    Toast.makeText(this, "A machine needs a name.", Toast.LENGTH_SHORT).show()
                } else {
                    MachineRuntime.rename(this, db, m.id, clean)
                    renderNow()
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun askRemove(m: Machine) {
        AlertDialog.Builder(this)
            .setTitle("Remove " + m.name + "?")
            .setMessage("This removes only the machine entry. Files, memory and other data on that machine are kept.")
            .setPositiveButton("Remove") { _, _ ->
                MachineRuntime.remove(this, db, m.id)
                renderNow()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }
}
