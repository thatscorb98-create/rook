package com.corbin.pocketagent

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** Local Reach Workshop workspace screen: memory, plain money view, schedule, Run now and drafts. */
class LrwActivity : AppCompatActivity() {
    private lateinit var store: LrwStore
    private lateinit var db: MemoryDb
    private lateinit var files: FileStore
    private val incognito: () -> Boolean = { mode() == Mode.ABLITERATED }
    private fun mode(): Mode =
        if (intent.getStringExtra("mode") == Mode.ABLITERATED.name) Mode.ABLITERATED else Mode.NORMAL
    private lateinit var palette: Palette
    private var d = 1f
    private lateinit var list: LinearLayout
    private lateinit var moneyText: TextView
    private lateinit var keyText: TextView
    private lateinit var scheduleEdit: EditText
    private lateinit var scheduleLine: TextView
    private lateinit var scrollRoot: ScrollView
    private var boardFilter = "all"
    private var logSeq = 0L
    private var pendingFocus = ""

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        palette = Palettes.forMode(mode())
        d = resources.displayMetrics.density
        val docsDir = getExternalFilesDir(android.os.Environment.DIRECTORY_DOCUMENTS) ?: File(filesDir, "documents")
        files = FileStore(docsDir, File(cacheDir, "incognito_files")) { incognito() }
        db = MemoryDb(this)
        store = LrwStore(File(filesDir, "lrw"), incognito = { incognito() }, mirror = if (incognito()) null else db)
        OwnEmailRuntime.init(this)
        pendingFocus = intent.getStringExtra("focus").orEmpty()
        if (!incognito() && OwnEmailRuntime.service().stored() == null) {
            lifecycleScope.launch {
                withContext(Dispatchers.IO) { OwnEmailRuntime.service().ensureInbox() }
            }
        }

        val root = ScrollView(this).apply {
            isFillViewport = true
            clipToPadding = false
        }
        scrollRoot = root
        Ui.applyEdgeToEdge(this, root, root)
        Ui.styleScreen(root, palette)
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(8), dp(16), dp(28))
        }
        root.addView(column, android.widget.FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        setContentView(root)

        val top = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(56)
        }
        val back = ImageButton(this).apply {
            setImageResource(R.drawable.ic_arrow_back)
            background = null
            contentDescription = "Back"
            setOnClickListener { finish() }
        }
        Ui.iconButton(back, palette, d)
        top.addView(back, LinearLayout.LayoutParams(dp(40), dp(40)))
        top.addView(TextView(this).apply {
            text = "Local Reach Workshop"
            textSize = 19f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(palette.textPrimary)
            setPadding(dp(8), 0, 0, 0)
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        column.addView(top)

        column.addView(TextView(this).apply {
            text = "The business Rook runs for Corbin: a Cleveland web and marketing shop that builds premium demo sites for local businesses and sells them. This workspace has its own memory, separate from chat memory."
            textSize = 13f
            setTextColor(palette.textSecondary)
            setLineSpacing(dp(3).toFloat(), 1f)
            setPadding(dp(2), dp(2), dp(2), dp(6))
        })
        if (mode() == Mode.NORMAL) {
            val quickRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(0, 0, 0, dp(6)) }
            val dashBtn = Button(this).apply { text = "Dashboard"; isAllCaps = false }
            Ui.primaryButton(dashBtn, palette, d, 13f)
            dashBtn.setOnClickListener {
                startActivity(Intent(this, DashboardActivity::class.java).putExtra("mode", Mode.NORMAL.name))
            }
            quickRow.addView(dashBtn, LinearLayout.LayoutParams(0, dp(44), 1f).apply { topMargin = dp(2) })
            val weekBtn = Button(this).apply { text = "This week"; isAllCaps = false }
            Ui.primaryButton(weekBtn, palette, d, 13f)
            weekBtn.setOnClickListener {
                startActivity(Intent(this, LrwWeekActivity::class.java).putExtra("mode", Mode.NORMAL.name))
            }
            quickRow.addView(weekBtn, LinearLayout.LayoutParams(0, dp(44), 1f).apply { topMargin = dp(2); marginStart = dp(6) })
            val reportBtn = Button(this).apply { text = "Client report"; isAllCaps = false }
            Ui.primaryButton(reportBtn, palette, d, 13f)
            reportBtn.setOnClickListener {
                startActivity(Intent(this, LrwReportActivity::class.java).putExtra("mode", Mode.NORMAL.name))
            }
            quickRow.addView(reportBtn, LinearLayout.LayoutParams(0, dp(44), 1f).apply { topMargin = dp(2); marginStart = dp(6) })
            column.addView(quickRow)
            val shortcuts = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(0, 0, 0, dp(6)) }
            val workflowsBtn = Button(this).apply { text = "Workflows"; isAllCaps = false }
            Ui.primaryButton(workflowsBtn, palette, d, 13f)
            workflowsBtn.setOnClickListener {
                startActivity(Intent(this, WorkflowsActivity::class.java).putExtra("mode", Mode.NORMAL.name))
            }
            shortcuts.addView(workflowsBtn, LinearLayout.LayoutParams(0, dp(44), 1f))
            val meshBtn = Button(this).apply { text = "Workflow mesh"; isAllCaps = false }
            Ui.quietButton(meshBtn, palette, d, 13f)
            meshBtn.setOnClickListener {
                startActivity(Intent(this, WorkflowMeshActivity::class.java).putExtra("mode", Mode.NORMAL.name).putExtra("workflow_id", WorkflowRules.LRW_ID))
            }
            shortcuts.addView(meshBtn, LinearLayout.LayoutParams(0, dp(44), 1f).apply { marginStart = dp(6) })
            column.addView(shortcuts)
        }

        if (mode() == Mode.ABLITERATED) {
            column.addView(card(TextView(this).apply {
                text = "Abliterated mode: Local Reach Workshop is off. Nothing is read or written. Switch to Normal to open the workshop."
                textSize = 15f
                setTextColor(palette.textOnCard)
                setLineSpacing(dp(3).toFloat(), 1f)
            }))
            return
        }

        // Plain money view: real numbers only, zeros when nothing has happened.
        moneyText = TextView(this).apply {
            textSize = 16f
            setTextColor(palette.textOnCard)
            setLineSpacing(dp(3).toFloat(), 1f)
            setTypeface(typeface, android.graphics.Typeface.BOLD)
        }
        column.addView(card(moneyText, title = "Money so far"))

        // Schedule + Run now.
        val control = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(14), dp(16), dp(14))
            background = Ui.cardBackground(d, palette.cardTop, palette.cardBottom, palette.cardStroke, 16f)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) }
        }
        control.addView(TextView(this).apply {
            text = "Daily start time"
            textSize = 13f
            setTextColor(palette.textSecondary)
            letterSpacing = 0.04f
        })
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(6), 0, 0)
        }
        scheduleEdit = EditText(this).apply {
            hint = "09:00"
            inputType = InputType.TYPE_CLASS_DATETIME
            textSize = 16f
            setTextColor(palette.textPrimary)
            setHintTextColor(palette.textSecondary)
            setSingleLine(true)
        }
        row.addView(scheduleEdit, LinearLayout.LayoutParams(0, dp(48), 1f))
        val saveBtn = Button(this).apply { text = "Save time"; isAllCaps = false }
        Ui.primaryButton(saveBtn, palette, d, 14f)
        saveBtn.setOnClickListener {
            val t = scheduleEdit.text.toString().trim()
            if (LrwRules.timeMinutes(t) == null) {
                Toast.makeText(this, "Use a 24-hour time like 09:00 or 17:30.", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            val ws = store.load()
            val sched = ws.optJSONObject("schedule") ?: JSONObject().also { ws.put("schedule", it) }
            sched.put("time", t)
            sched.put("enabled", true)
            store.save(ws)
            LrwAlarmScheduler.schedule(this, ws)
            Toast.makeText(this, "Daily Local Reach Workshop run set to $t. The alarm is armed even when Rook is closed.", Toast.LENGTH_SHORT).show()
            refresh()
        }
        row.addView(saveBtn, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(44)).apply { marginStart = dp(8) })
        control.addView(row)
        scheduleLine = TextView(this).apply {
            textSize = 13f
            setTextColor(palette.textSecondary)
            setLineSpacing(dp(2).toFloat(), 1f)
            setPadding(0, dp(6), 0, dp(8))
        }
        control.addView(scheduleLine)
        val runBtn = Button(this).apply { text = "Run now"; isAllCaps = false }
        Ui.primaryButton(runBtn, palette, d, 14f)
        runBtn.setOnClickListener {
            val t = scheduleEdit.text.toString().trim()
            if (LrwRules.timeMinutes(t) != null) {
                val ws = store.load()
                val sched = ws.optJSONObject("schedule") ?: JSONObject().also { ws.put("schedule", it) }
                if (sched.optString("time", LrwRules.DEFAULT_TIME) != t) {
                    sched.put("time", t)
                    store.save(ws)
                }
            }
            val i = Intent(this, MainActivity::class.java)
                .putExtra("lrw_run_now", true)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            startActivity(i)
            finish()
        }
        control.addView(runBtn, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(48)))
        control.addView(TextView(this).apply {
            text = "Rook arms a system alarm and a foreground service, so this daily run starts even when Rook is closed. It runs at most once a day, stops after 20 minutes at most, skips if there is no network, and never runs in Abliterated mode. The schedule comes back after a reboot. Every send or charge still waits for your yes on the approval card."
            textSize = 12.5f
            setTextColor(palette.textSecondary)
            setLineSpacing(dp(2).toFloat(), 1f)
            setPadding(0, dp(8), 0, 0)
        })
        column.addView(control)

        keyText = TextView(this).apply {
            textSize = 12.5f
            setTextColor(palette.textSecondary)
            setLineSpacing(dp(2).toFloat(), 1f)
            setPadding(dp(2), dp(10), dp(2), dp(4))
            text = "Keys: " + BuiltInKeys.lrwStatusLine()
        }
        column.addView(keyText)

        list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        column.addView(list, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
    }

    override fun onResume() {
        super.onResume()
        if (mode() == Mode.NORMAL) {
            if (db.bot(BotRules.ROOK_ID)?.followUpAutoSend == true) {
                lifecycleScope.launch {
                    try { LrwRunEngine(applicationContext).sendAutoFollowUps() } catch (e: Exception) { }
                    refresh()
                }
            }
            try {
                val ws = store.load()
                LrwAlarmScheduler.schedule(this, ws)
            } catch (e: Exception) { }
            refresh()
        }
    }

    private fun dp(v: Int): Int = (v * d).toInt()

    private fun card(child: View, title: String? = null): LinearLayout {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(14), dp(16), dp(14))
            background = Ui.cardBackground(d, palette.cardTop, palette.cardBottom, palette.cardStroke, 16f)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) }
        }
        if (title != null) {
            box.addView(TextView(this).apply {
                text = title
                textSize = 13f
                setTextColor(palette.textSecondary)
                letterSpacing = 0.04f
                setPadding(0, 0, 0, dp(4))
            })
        }
        box.addView(child)
        return box
    }

    private fun section(title: String, text: String): LinearLayout {
        val tv = TextView(this).apply {
            this.text = text
            textSize = 14.5f
            setTextColor(palette.textOnCard)
            setLineSpacing(dp(3).toFloat(), 1f)
        }
        return card(tv, title)
    }

    private fun sectionList(title: String, rows: List<View>): LinearLayout {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(14), dp(16), dp(14))
            background = Ui.cardBackground(d, palette.cardTop, palette.cardBottom, palette.cardStroke, 16f)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) }
        }
        box.addView(TextView(this).apply {
            text = title
            textSize = 13f
            setTextColor(palette.textSecondary)
            letterSpacing = 0.04f
            setPadding(0, 0, 0, dp(6))
        })
        for (r in rows) box.addView(r)
        return box
    }

    private fun refresh() {
        val ws = store.load()
        moneyText.text = "${LrwRules.moneyLine(ws)}\nTotal earned ${LrwRules.dollars(ws.optJSONObject("money")?.optLong("earnedCents", 0L) ?: 0L)} · Pending ${LrwRules.dollars(ws.optJSONObject("money")?.optLong("pendingCents", 0L) ?: 0L)}"
        val sched = ws.optJSONObject("schedule") ?: JSONObject()
        if (scheduleEdit.text.isNullOrBlank()) scheduleEdit.setText(sched.optString("time", LrwRules.DEFAULT_TIME))
        val lastAt = sched.optLong("lastRunAt", 0L)
        val lastDay = sched.optString("lastRunDay", "")
        val lastText = if (lastAt > 0L) java.text.SimpleDateFormat("MMM d, HH:mm", java.util.Locale.US).format(java.util.Date(lastAt)) else "never"
        val alarmAt = LrwAlarmScheduler.scheduledAt(this)
        val alarmText = if (alarmAt > 0L) java.text.SimpleDateFormat("MMM d, HH:mm", java.util.Locale.US).format(java.util.Date(alarmAt)) else "not armed"
        val autoAt = sched.optLong("lastAutoRunAt", 0L)
        val autoText = if (autoAt > 0L) java.text.SimpleDateFormat("MMM d, HH:mm", java.util.Locale.US).format(java.util.Date(autoAt)) else "never"
        scheduleLine.text = "Daily run at ${sched.optString("time", LrwRules.DEFAULT_TIME)} · Last run: $lastText" + (if (lastDay.isNotBlank()) " ($lastDay)" else "") + "\nNext system alarm: $alarmText · Last automatic run: $autoText"
        keyText.text = "Keys: " + BuiltInKeys.lrwStatusLine()

        list.removeAllViews()
        val brief = ws.optJSONObject("brief") ?: JSONObject()
        val prices = brief.optJSONArray("prices") ?: JSONArray()
        val priceText = StringBuilder()
        for (i in 0 until prices.length()) {
            val p = prices.optJSONObject(i) ?: continue
            priceText.append("- ${p.optString("service")}: ${p.optString("price")} — ${p.optString("note")}\n")
        }
        list.addView(section("What it sells", "${brief.optString("sells", LrwRules.SELLS)}\nArea: ${brief.optString("area", LrwRules.AREA)}\n$priceText".trim()))

        // Leads
        val leads = ws.optJSONArray("leads") ?: JSONArray()
        if (leads.length() == 0) {
            list.addView(section("Leads found", "No real leads yet. Zeros stay until Rook finds real businesses."))
        } else {
            val rows = mutableListOf<View>()
            val autoFollow = db.bot(BotRules.ROOK_ID)?.followUpAutoSend == true
            val nowMs = System.currentTimeMillis()
            for (i in 0 until leads.length()) {
                val l = leads.optJSONObject(i) ?: continue
                val box = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    setPadding(0, dp(4), 0, dp(12))
                    tag = "lead:" + LrwDeals.leadKey(l)
                }
                val state = LrwOutreach.leadState(l)
                val last = l.optLong("lastSendAt", 0L)
                val next = l.optLong("nextFollowUpAt", 0L)
                val nextLine = when {
                    state == LrwOutreach.STATE_PAUSED -> "Paused"
                    state == LrwOutreach.STATE_STOPPED -> "Not scheduled"
                    state == LrwOutreach.STATE_ACTIVE && next > 0L -> fmtLrwTime(next) + if (next <= nowMs) " (due now)" else ""
                    else -> "Not scheduled"
                }
                val sorter = LrwOutreach.normalizeSorter(l.optString("sorter"))
                val sorterLine = if (sorter.isBlank()) "Not sorted yet" else sorter + (if (sorter == LrwOutreach.SORTER_UNCLEAR) " — needs a person" else "")
                val leadDeal = LrwDeals.findDealForLead(ws, l)
                val leadDealLine = if (leadDeal != null) "Status: ${LrwDeals.statusLabel(leadDeal.optString("status"))} · ${LrwDeals.money(leadDeal.optLong("priceCents", 0L))} · Invoice: ${LrwDeals.invoiceLabel(leadDeal.optString("invoiceStatus"))}" else "No deal yet."
                box.addView(TextView(this).apply {
                    text = "${i + 1}. ${l.optString("name")}\n${l.optString("address").ifBlank { "Address not listed" }}\nGap: ${l.optString("gap")}\n${l.optString("url")}${if (l.optString("phone").isNotBlank()) "\nPhone: " + l.optString("phone") else ""}\n\n${LrwOutreach.FOLLOW_UPS_TITLE}\n${LrwOutreach.stateLine(l)}\nLast send: ${if (last > 0L) fmtLrwTime(last) else "Never"}\nNext follow-up: $nextLine\nFollow-ups sent: ${l.optInt("followUpCount", 0)} of ${LrwOutreach.MAX_FOLLOW_UPS}\nReply sort: $sorterLine\n${LrwOutreach.autoSendLine(autoFollow)}\n\nDeal\n$leadDealLine"
                    textSize = 14f
                    setTextColor(palette.textOnCard)
                    setLineSpacing(dp(2).toFloat(), 1f)
                })
                val actions = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setPadding(0, dp(4), 0, 0)
                }
                if (LrwOutreach.isDue(l, nowMs)) {
                    val send = Button(this).apply { text = "Send follow-up now"; isAllCaps = false }
                    Ui.primaryButton(send, palette, d, 12f)
                    send.setOnClickListener { confirmFollowUp(l.optString("name")) }
                    actions.addView(send, LinearLayout.LayoutParams(0, dp(40), 1f))
                }
                if (state != LrwOutreach.STATE_STOPPED && state != LrwOutreach.STATE_PAUSED && state != "") {
                    val pause = Button(this).apply { text = "Pause follow-ups"; isAllCaps = false }
                    Ui.quietButton(pause, palette, d, 12f)
                    pause.setOnClickListener { followUpAction(l.optString("name"), "pause") }
                    actions.addView(pause, LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginStart = if (actions.childCount == 0) 0 else dp(6) })
                } else if (state == LrwOutreach.STATE_PAUSED) {
                    val resume = Button(this).apply { text = "Resume follow-ups"; isAllCaps = false }
                    Ui.quietButton(resume, palette, d, 12f)
                    resume.setOnClickListener { followUpAction(l.optString("name"), "resume") }
                    actions.addView(resume, LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginStart = if (actions.childCount == 0) 0 else dp(6) })
                }
                if (state != LrwOutreach.STATE_STOPPED) {
                    val stop = Button(this).apply { text = "Stop follow-ups"; isAllCaps = false }
                    Ui.quietButton(stop, palette, d, 12f)
                    stop.setOnClickListener { followUpAction(l.optString("name"), "stop") }
                    actions.addView(stop, LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginStart = if (actions.childCount == 0) 0 else dp(6) })
                }
                if (actions.childCount > 0) box.addView(actions)
                if (leadDeal == null) {
                    val won = Button(this).apply { text = "Mark demo won"; isAllCaps = false }
                    Ui.primaryButton(won, palette, d, 12f)
                    won.setOnClickListener { markDealWon(l.optString("name")) }
                    box.addView(won, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(42)).apply { topMargin = dp(6) })
                }
                rows.add(box)
            }
            list.addView(sectionList("Leads found (${leads.length()})", rows))
        }

        // Piece 53: pipeline board. One row per lead, sorted most due first then oldest contact.
        val board = LrwPipeline.board(ws, boardFilter, System.currentTimeMillis())
        boardFilter = board.optString("filter", "all")
        val boardRows = mutableListOf<View>()
        val filterList = mutableListOf<JSONObject>()
        val fArr = board.optJSONArray("filters") ?: JSONArray()
        for (i in 0 until fArr.length()) fArr.optJSONObject(i)?.let { filterList.add(it) }
        for (grp in filterList.chunked(3)) {
            val fr = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(0, dp(2), 0, dp(2))
            }
            for (f in grp) {
                val fb = Button(this).apply {
                    text = "${f.optString("label")} (${f.optInt("count", 0)})"
                    isAllCaps = false
                    textSize = 12f
                }
                Ui.segmentButton(fb, f.optString("key") == boardFilter, palette, d)
                fb.setOnClickListener { boardFilter = f.optString("key"); refresh() }
                fr.addView(fb, LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginStart = if (fr.childCount == 0) 0 else dp(4) })
            }
            boardRows.add(fr)
        }
        val bRows = board.optJSONArray("rows") ?: JSONArray()
        if (bRows.length() == 0) {
            boardRows.add(TextView(this).apply {
                text = "No leads here yet."
                textSize = 14f
                setTextColor(palette.textSecondary)
                setPadding(0, dp(10), 0, dp(6))
            })
        }
        for (i in 0 until bRows.length()) {
            val row = bRows.optJSONObject(i) ?: continue
            val leadId = row.optString("leadId")
            val leadName = row.optString("name")
            val stage = row.optJSONObject("stage") ?: JSONObject()
            val lastEv = row.optJSONObject("lastEvent") ?: JSONObject()
            val ns = row.optJSONObject("nextStep") ?: JSONObject()
            val box = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(0, dp(8), 0, dp(10))
                tag = "board:$leadId"
            }
            val dealLine = if (!row.isNull("dollarsCents")) "  ·  Deal: ${LrwDeals.money(row.optLong("dollarsCents", 0L))}" else ""
            box.addView(TextView(this).apply {
                text = "$leadName$dealLine"
                textSize = 15f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                setTextColor(palette.textOnCard)
            })
            val lastLine = if (lastEv.optLong("at", 0L) > 0L) "${lastEv.optString("label")} · ${fmtLrwTime(lastEv.optLong("at", 0L))}" else lastEv.optString("label")
            val nsLabel = ns.optString("label")
            val nsKind = ns.optString("kind")
            val nextLine = "Next step: $nsLabel" + if (nsKind != "none") (if (ns.optBoolean("dueNow", false)) " · Due now" else if (ns.optLong("at", 0L) > 0L) " · ${fmtLrwTime(ns.optLong("at", 0L))}" else "") else ""
            box.addView(TextView(this).apply {
                text = "Phone: ${row.optString("phone").ifBlank { "Not listed" }} · Address: ${row.optString("address").ifBlank { "Not listed" }}\nStage: ${stage.optString("line")}\nLast event: $lastLine\n$nextLine"
                textSize = 14f
                setTextColor(palette.textOnCard)
                setLineSpacing(dp(2).toFloat(), 1f)
                setPadding(0, dp(2), 0, 0)
            })
            if (nsKind != "none" && ns.optString("target").isNotBlank()) {
                val go = Button(this).apply { text = nsLabel; isAllCaps = false; textSize = 12f }
                Ui.primaryButton(go, palette, d, 12f)
                go.setOnClickListener { jumpBoardStep(leadId, leadName, ns) }
                box.addView(go, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(40)).apply { topMargin = dp(6) })
            }
            val stageRow = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(0, dp(6), 0, 0)
            }
            val curStage = if (stage.optBoolean("isOverride", false)) stage.optString("key") else "auto"
            stageRow.addView(TextView(this).apply {
                text = "Stage"
                textSize = 13f
                setTextColor(palette.textSecondary)
                setPadding(0, 0, dp(8), 0)
            }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            val chg = Button(this).apply { text = "Change stage"; isAllCaps = false; textSize = 12f }
            Ui.quietButton(chg, palette, d, 12f)
            chg.setOnClickListener {
                val choices = mutableListOf("automatic" to "Automatic (from events)")
                for (st in LrwPipeline.STAGES) if (st.key != "paid") choices.add(st.key to st.label)
                val labels = choices.map { it.second }.toTypedArray()
                val curIdx = choices.indexOfFirst { it.first == curStage }.coerceAtLeast(0)
                val dlg = AlertDialog.Builder(this)
                    .setTitle("Stage for $leadName")
                    .setSingleChoiceItems(labels, curIdx) { dialog, which ->
                        dialog.dismiss()
                        setBoardStage(leadName, choices[which].first)
                    }
                    .setNegativeButton("Cancel", null)
                    .show()
                styleDialogText(dlg)
            }
            stageRow.addView(chg, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(40)))
            box.addView(stageRow)
            val noteInput = EditText(this).apply {
                hint = "Optional short note"
                inputType = InputType.TYPE_CLASS_TEXT
                textSize = 13f
                setTextColor(palette.textPrimary)
                setHintTextColor(palette.textSecondary)
                setSingleLine(true)
                setPadding(0, dp(2), 0, dp(2))
            }
            box.addView(noteInput)
            for (grp in LrwPipeline.ACTIONS.chunked(3)) {
                val lr = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setPadding(0, dp(4), 0, 0)
                }
                for (a in grp) {
                    val lb = Button(this).apply { text = a.label; isAllCaps = false; textSize = 12f }
                    Ui.quietButton(lb, palette, d, 12f)
                    lb.setOnClickListener { logBoardAction(leadName, a.key, noteInput.text.toString()) }
                    lr.addView(lb, LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginStart = if (lr.childCount == 0) 0 else dp(4) })
                }
                box.addView(lr)
            }
            boardRows.add(box)
        }
        list.addView(sectionList("Pipeline board (${board.optInt("total", 0)})", boardRows))

        // Unpaid invoices, oldest first, each with one tap to send a follow-up draft.
        val nowDeal = System.currentTimeMillis()
        val unpaid = LrwDeals.unpaidList(ws, nowDeal)
        if (unpaid.isEmpty()) {
            list.addView(section("Unpaid invoices (0)", "No unpaid invoices."))
        } else {
            val unpaidRows = mutableListOf<View>()
            for (ud in unpaid) {
                val box = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    setPadding(0, dp(6), 0, dp(10))
                    tag = "unpaid:" + LrwRules.slug(ud.optString("lead"))
                }
                box.addView(TextView(this).apply {
                    text = "${ud.optString("lead")}\n${ud.optString("sold")} · ${LrwDeals.money(ud.optLong("priceCents", 0L))} · ${LrwDeals.unpaidAgeLine(ud, nowDeal)}\n${ud.optString("paymentLink")}"
                    textSize = 14f
                    setTextColor(palette.textOnCard)
                    setLineSpacing(dp(2).toFloat(), 1f)
                })
                val send = Button(this).apply { text = "Send follow-up draft"; isAllCaps = false }
                Ui.primaryButton(send, palette, d, 12f)
                send.setOnClickListener { confirmInvoiceFollowUp(ud) }
                box.addView(send, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(42)).apply { topMargin = dp(6) })
                unpaidRows.add(box)
            }
            list.addView(sectionList("Unpaid invoices (${unpaid.size})", unpaidRows))
        }

        // Deals and invoices.
        val deals = LrwDeals.normalizeDeals(ws.optJSONArray("deals"))
        if (deals.length() == 0) {
            list.addView(section("Deals and invoices (0)", "No deals yet. Mark a demo won to start a deal."))
        } else {
            val dealRows = mutableListOf<View>()
            for (i in 0 until deals.length()) {
                val dl = deals.optJSONObject(i) ?: continue
                val box = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    setPadding(0, dp(6), 0, dp(10))
                    tag = "deal:" + LrwRules.slug(dl.optString("lead"))
                }
                val paidLine = if (dl.optString("status") == LrwDeals.STATUS_PAID) "\nPaid amount from Stripe: ${LrwDeals.money(if (dl.isNull("paidCents")) 0L else dl.optLong("paidCents", 0L))}" else ""
                val errLine = dl.optString("lastError").takeIf { it.isNotBlank() }?.let { "\nLast error: $it" } ?: ""
                box.addView(TextView(this).apply {
                    text = "${dl.optString("lead")}\nWhat was sold: ${dl.optString("sold").ifBlank { "Website" }}\nPrice: ${LrwDeals.money(dl.optLong("priceCents", 0L))}\nDate won: ${if (dl.optLong("wonAt", 0L) > 0L) fmtLrwTime(dl.optLong("wonAt", 0L)) else "Unknown"}\nStatus: ${LrwDeals.statusLabel(dl.optString("status"))}\nInvoice: ${LrwDeals.invoiceLabel(dl.optString("invoiceStatus"))}$paidLine$errLine"
                    textSize = 14f
                    setTextColor(palette.textOnCard)
                    setLineSpacing(dp(2).toFloat(), 1f)
                })
                if (dl.optString("paymentLink").isNotBlank()) {
                    val linkRow = LinearLayout(this).apply {
                        orientation = LinearLayout.HORIZONTAL
                        gravity = Gravity.CENTER_VERTICAL
                        setPadding(0, dp(6), 0, 0)
                    }
                    linkRow.addView(TextView(this).apply {
                        text = dl.optString("paymentLink")
                        textSize = 12.5f
                        setTextColor(palette.textSecondary)
                    }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                    val cp = Button(this).apply { text = "Copy link"; isAllCaps = false }
                    Ui.quietButton(cp, palette, d, 12f)
                    cp.setOnClickListener { copyDealLink(dl.optString("paymentLink")) }
                    linkRow.addView(cp, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(40)).apply { marginStart = dp(8) })
                    box.addView(linkRow)
                }
                val actBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(0, dp(6), 0, 0) }
                val status = dl.optString("status")
                if (dl.optString("paymentLink").isBlank() && status != LrwDeals.STATUS_PAID && status != LrwDeals.STATUS_LOST) {
                    val mk = Button(this).apply { text = "Create Stripe payment link"; isAllCaps = false }
                    Ui.primaryButton(mk, palette, d, 12f)
                    mk.setOnClickListener { confirmCreateLink(dl) }
                    actBox.addView(mk, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(42)).apply { topMargin = dp(4) })
                }
                if (dl.optString("paymentLink").isNotBlank() && status != LrwDeals.STATUS_PAID && status != LrwDeals.STATUS_LOST) {
                    val rf = Button(this).apply { text = "Refresh from Stripe"; isAllCaps = false }
                    Ui.quietButton(rf, palette, d, 12f)
                    rf.setOnClickListener { refreshDeal(dl.optString("id")) }
                    actBox.addView(rf, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(42)).apply { topMargin = dp(4) })
                }
                if (status != LrwDeals.STATUS_PAID && status != LrwDeals.STATUS_LOST) {
                    val lost = Button(this).apply { text = "Mark deal lost"; isAllCaps = false }
                    Ui.quietButton(lost, palette, d, 12f)
                    lost.setOnClickListener { markDealLost(dl.optString("id")) }
                    actBox.addView(lost, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(42)).apply { topMargin = dp(4) })
                }
                if (actBox.childCount > 0) box.addView(actBox)
                dealRows.add(box)
            }
            list.addView(sectionList("Deals and invoices (${deals.length()})", dealRows))
        }

        // Demos
        val demos = ws.optJSONArray("demos") ?: JSONArray()
        if (demos.length() == 0) {
            list.addView(section("Demos built", "No demo pages yet."))
        } else {
            val rows = mutableListOf<View>()
            for (i in 0 until demos.length()) {
                val dm = demos.optJSONObject(i) ?: continue
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setPadding(0, dp(4), 0, dp(8))
                    tag = "demo:" + LrwRules.slug(dm.optString("lead"))
                }
                row.addView(TextView(this).apply {
                    text = "${dm.optString("title")}\nFile: ${dm.optString("file")}"
                    textSize = 14f
                    setTextColor(palette.textOnCard)
                    setLineSpacing(dp(2).toFloat(), 1f)
                }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                val open = Button(this).apply { text = "Open"; isAllCaps = false }
                Ui.primaryButton(open, palette, d, 12f)
                open.setOnClickListener {
                    val f = File(files.activeDir(), File(dm.optString("file")).name)
                    if (!f.isFile) {
                        Toast.makeText(this, "Demo file not found.", Toast.LENGTH_SHORT).show()
                    } else {
                        val html = f.readText()
                        val intent = Intent(this, LrwDemoActivity::class.java)
                            .putExtra("html", html)
                            .putExtra("file", f.name)
                        startActivity(intent)
                    }
                }
                row.addView(open, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(40)).apply { marginStart = dp(8) })
                rows.add(row)
            }
            list.addView(sectionList("Demos built (${demos.length()})", rows))
        }

        // Piece 54: follow-up step comparison and wording performance.
        val perf = LrwPerformance.performance(ws, System.currentTimeMillis())
        val perfRows = mutableListOf<View>()
        perfRows.add(TextView(this).apply {
            text = "Which step brings replies: ${perf.optString("topReplies")}\nWhich step brings money: ${perf.optString("topMoney")}"
            textSize = 14f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(palette.textOnCard)
            setLineSpacing(dp(2).toFloat(), 1f)
        })
        val stepArr = perf.optJSONArray("steps") ?: JSONArray()
        val stepList = mutableListOf<JSONObject>()
        for (i in 0 until stepArr.length()) stepArr.optJSONObject(i)?.let { stepList.add(it) }
        val otherPerf = perf.optJSONObject("other")
        if (otherPerf != null && otherPerf.optBoolean("active", false)) stepList.add(otherPerf)
        for (st in stepList) {
            perfRows.add(TextView(this).apply {
                text = "${st.optString("name")}\n${lrwPerfText(st)}"
                textSize = 14f
                setTextColor(palette.textOnCard)
                setLineSpacing(dp(2).toFloat(), 1f)
                setPadding(0, dp(8), 0, 0)
            })
        }
        val tot = perf.optJSONObject("totals") ?: JSONObject()
        val un = tot.optJSONObject("unlinked") ?: JSONObject()
        val unlinkedLine = if (un.optInt("replies", 0) + un.optInt("dealsWon", 0) + un.optLong("dollarsPaidCents", 0L) > 0L) "\nNot linked to a send: Replies: ${un.optInt("replies", 0)} · Interested replies: ${un.optInt("interestedReplies", 0)} · Deals won: ${un.optInt("dealsWon", 0)} · Dollars paid: ${LrwDeals.money(un.optLong("dollarsPaidCents", 0L))}" else ""
        perfRows.add(TextView(this).apply {
            text = "All wording total: Sent: ${tot.optInt("sent", 0)} · Replies: ${tot.optInt("replies", 0)} · Interested replies: ${tot.optInt("interestedReplies", 0)} · Deals won: ${tot.optInt("dealsWon", 0)} · Dollars paid: ${LrwDeals.money(tot.optLong("dollarsPaidCents", 0L))}$unlinkedLine\n${perf.optString("thresholdLine")}\n${perf.optString("rateLine")} ${perf.optString("noteLine")}"
            textSize = 12.5f
            setTextColor(palette.textSecondary)
            setLineSpacing(dp(2).toFloat(), 1f)
            setPadding(0, dp(8), 0, 0)
        })
        list.addView(sectionList("Follow-up step comparison", perfRows))
        val perfById = JSONObject()
        val perfDrafts = perf.optJSONArray("drafts") ?: JSONArray()
        for (i in 0 until perfDrafts.length()) {
            val pf = perfDrafts.optJSONObject(i) ?: continue
            perfById.put(pf.optString("draftId"), pf)
        }

        // Drafts
        val drafts = ws.optJSONArray("drafts") ?: JSONArray()
        if (drafts.length() == 0) {
            list.addView(section("Outreach drafts", "No drafts yet."))
        } else {
            val rows = mutableListOf<View>()
            for (i in 0 until drafts.length()) {
                val dr = drafts.optJSONObject(i) ?: continue
                val box = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    setPadding(0, dp(6), 0, dp(10))
                    tag = "draft:" + dr.optString("id")
                }
                val route = dr.optString("contactRoute")
                val routeLine = if (route.isNotBlank()) "Contact route: ${dr.optString("contactType", "contact")} — $route" else "Contact route: none found yet"
                val fromLine = dr.optString("from").ifBlank { OwnEmailRuntime.address() }.ifBlank { "(no address yet)" }
                val errLine = dr.optString("lastError").takeIf { it.isNotBlank() }?.let { "\nLast error: $it" } ?: ""
                box.addView(TextView(this).apply {
                    text = "From: $fromLine\nTo: ${dr.optString("to").ifBlank { "no email yet" }}\n$routeLine\nSubject: ${dr.optString("subject")}\nStatus: ${dr.optString("status", "pending")}$errLine\n\n${dr.optString("text")}"
                    textSize = 14f
                    setTextColor(palette.textOnCard)
                    setLineSpacing(dp(2).toFloat(), 1f)
                })
                val pf = perfById.optJSONObject(dr.optString("id"))
                if (pf != null) {
                    val stateLine = when {
                        pf.optBoolean("dropped", false) -> "Dropped — not used for new leads"
                        pf.optBoolean("kept", false) -> "Pinned — used first for new leads"
                        else -> "Not pinned"
                    }
                    val countLine = if (pf.optInt("draftCount", 1) > 1) "\nDrafts using this wording: ${pf.optInt("draftCount", 1)}" else ""
                    box.addView(TextView(this).apply {
                        text = "Wording performance\nLabel: ${pf.optString("label")}\n${lrwPerfText(pf)}\n$stateLine$countLine"
                        textSize = 13f
                        setTextColor(palette.textOnCard)
                        setLineSpacing(dp(2).toFloat(), 1f)
                        setPadding(0, dp(8), 0, 0)
                    })
                    val pact = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, dp(6), 0, 0) }
                    val keep = Button(this).apply { text = "Keep this wording"; isAllCaps = false; isEnabled = !pf.optBoolean("kept", false) }
                    Ui.primaryButton(keep, palette, d, 12f)
                    keep.setOnClickListener { keepWordingAction(dr.optString("id")) }
                    pact.addView(keep, LinearLayout.LayoutParams(0, dp(42), 1f))
                    val drop = Button(this).apply { text = "Drop this wording"; isAllCaps = false; isEnabled = !pf.optBoolean("dropped", false) }
                    Ui.quietButton(drop, palette, d, 12f)
                    drop.setOnClickListener { dropWordingAction(dr.optString("id")) }
                    pact.addView(drop, LinearLayout.LayoutParams(0, dp(42), 1f).apply { marginStart = dp(6) })
                    box.addView(pact)
                }
                val status = dr.optString("status", "pending")
                if (status != "sent") {
                    val approve = Button(this).apply { text = "Approve & send"; isAllCaps = false }
                    Ui.primaryButton(approve, palette, d, 12f)
                    approve.setOnClickListener { confirmSend(dr, i) }
                    box.addView(approve, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(44)).apply { topMargin = dp(8) })
                }
                rows.add(box)
            }
            list.addView(sectionList("Outreach drafts (${drafts.length()})", rows))
        }

        // Memory worked / failed
        val mem = ws.optJSONObject("memory") ?: JSONObject()
        fun arrText(a: JSONArray): String {
            val out = mutableListOf<String>()
            for (i in 0 until a.length()) out.add("- ${a.optString(i)}")
            return if (out.isEmpty()) "- (nothing yet)" else out.joinToString("\n")
        }
        list.addView(section("What worked", arrText(mem.optJSONArray("worked") ?: JSONArray())))
        list.addView(section("What failed", arrText(mem.optJSONArray("failed") ?: JSONArray())))

        // Runs
        val runs = ws.optJSONArray("runs") ?: JSONArray()
        val runsText = if (runs.length() == 0) "No runs yet." else {
            val sb = StringBuilder()
            for (i in runs.length() - 1 downTo 0) {
                val r = runs.optJSONObject(i) ?: continue
                if (sb.isNotEmpty()) sb.append("\n\n")
                sb.append("Run (${r.optString("trigger")}): leads ${r.optInt("leads")}, demos ${r.optInt("demos")}, drafts ${r.optInt("drafts")}\n")
                sb.append(r.optString("summary").take(700))
            }
            sb.toString()
        }
        list.addView(section("Run history", runsText))

        // Workflow nodes and links (data model only; piece 28 draws the canvas).
        val wf = ws.optJSONObject("workflow") ?: JSONObject()
        val nodes = wf.optJSONArray("nodes") ?: JSONArray()
        val links = wf.optJSONArray("links") ?: JSONArray()
        val wfText = StringBuilder()
        for (i in 0 until nodes.length()) {
            val n = nodes.optJSONObject(i) ?: continue
            wfText.append("${i + 1}. ${n.optString("label")} [${n.optString("status")}]")
            if (n.optString("detail").isNotBlank()) wfText.append(" — ${n.optString("detail")}")
            wfText.append("\n")
        }
        if (links.length() > 0) {
            wfText.append("\nLinks: ")
            val parts = mutableListOf<String>()
            for (i in 0 until links.length()) {
                val l = links.optJSONObject(i) ?: continue
                parts.add("${l.optString("from")} → ${l.optString("to")}")
            }
            wfText.append(parts.joinToString(", "))
        }
        list.addView(section("Workflow: ${wf.optString("name", "First money loop")} (${nodes.length()} nodes, ${links.length()} links)", wfText.toString().trim()))
        applyPendingFocus()
    }

    private fun lrwRateText(pct: Any?): String {
        val n = (pct as? Number)?.toDouble() ?: return "—"
        val text = if (Math.abs(n - Math.round(n)) < 0.05) Math.round(n).toString() else String.format(java.util.Locale.US, "%.1f", n)
        return "$text%"
    }

    private fun lrwPerfText(o: JSONObject): String {
        val dps = if (o.isNull("dollarsPerSendCents")) "—" else LrwDeals.money(o.optLong("dollarsPerSendCents", 0L))
        return "Sent: ${o.optInt("sent", 0)} · Replies: ${o.optInt("replies", 0)} · Interested replies: ${o.optInt("interestedReplies", 0)} · Deals won: ${o.optInt("dealsWon", 0)} · Dollars paid: ${LrwDeals.money(o.optLong("dollarsPaidCents", 0L))}\n" +
            "Reply rate: ${lrwRateText(o.opt("replyRatePct"))} · Close rate: ${lrwRateText(o.opt("closeRatePct"))} · Dollars per send: $dps"
    }

    private fun keepWordingAction(draftId: String) {
        lifecycleScope.launch {
            val msg = withContext(Dispatchers.IO) {
                try {
                    val ws = store.load()
                    val res = LrwPerformance.keepWording(ws, draftId, System.currentTimeMillis())
                    if (!res.ok) return@withContext res.error
                    store.save(ws)
                    res.message
                } catch (e: Exception) { "Could not keep that wording." }
            }
            Toast.makeText(this@LrwActivity, msg, Toast.LENGTH_LONG).show()
            refresh()
        }
    }

    private fun dropWordingAction(draftId: String) {
        lifecycleScope.launch {
            val msg = withContext(Dispatchers.IO) {
                try {
                    val ws = store.load()
                    val res = LrwPerformance.dropWording(ws, draftId, System.currentTimeMillis())
                    if (!res.ok) return@withContext res.error
                    store.save(ws)
                    res.message
                } catch (e: Exception) { "Could not drop that wording." }
            }
            Toast.makeText(this@LrwActivity, msg, Toast.LENGTH_LONG).show()
            refresh()
        }
    }

    private fun scrollToTag(tag: String): Boolean {
        val v = scrollRoot.findViewWithTag<View>(tag) ?: return false
        val locV = IntArray(2)
        val locR = IntArray(2)
        v.getLocationInWindow(locV)
        scrollRoot.getLocationInWindow(locR)
        val y = (scrollRoot.scrollY + locV[1] - locR[1] - dp(16)).coerceAtLeast(0)
        scrollRoot.post { scrollRoot.smoothScrollTo(0, y) }
        return true
    }

    private fun applyPendingFocus() {
        if (pendingFocus.isBlank()) return
        val want = pendingFocus
        pendingFocus = ""
        list.post {
            val hit = scrollToTag(want)
            if (hit) Toast.makeText(this, "Opened ${want.substringBefore(':')}.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun jumpBoardStep(leadId: String, leadName: String, ns: JSONObject) {
        val target = ns.optString("target")
        val key = if (target == "lead") leadId else LrwRules.slug(leadName)
        val hit = scrollToTag("$target:$key") || scrollToTag("board:$leadId")
        if (hit) Toast.makeText(this, "Jumped to ${ns.optString("label")}.", Toast.LENGTH_SHORT).show()
    }

    private fun logBoardAction(leadName: String, action: String, note: String) {
        lifecycleScope.launch {
            val msg = withContext(Dispatchers.IO) {
                try {
                    val ws = store.load()
                    logSeq += 1
                    val ref = "pipeline-${LrwRules.slug(leadName)}-$action-${System.currentTimeMillis()}-$logSeq"
                    val res = LrwPipeline.logAction(ws, leadName, action, note, ref, System.currentTimeMillis())
                    if (!res.ok) return@withContext res.error
                    store.save(ws)
                    res.message
                } catch (e: Exception) { "Could not log that." }
            }
            Toast.makeText(this@LrwActivity, msg, Toast.LENGTH_LONG).show()
            refresh()
        }
    }

    private fun setBoardStage(leadName: String, stage: String) {
        lifecycleScope.launch {
            val msg = withContext(Dispatchers.IO) {
                try {
                    val ws = store.load()
                    val res = LrwPipeline.setStageOverride(ws, leadName, stage, System.currentTimeMillis())
                    if (!res.ok) return@withContext res.error
                    store.save(ws)
                    res.message
                } catch (e: Exception) { "Could not set that stage." }
            }
            Toast.makeText(this@LrwActivity, msg, Toast.LENGTH_LONG).show()
            refresh()
        }
    }

    private fun copyDealLink(link: String) {
        try {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("Stripe payment link", link))
            Toast.makeText(this, "Link copied.", Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            Toast.makeText(this, "Could not copy the link.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun markDealWon(leadName: String) {
        lifecycleScope.launch {
            val msg = withContext(Dispatchers.IO) {
                try {
                    val ws = store.load()
                    val existingLead = LrwDeals.findLead(ws, leadName)
                    val existingDeal = if (existingLead != null) LrwDeals.findDealForLead(ws, existingLead) else null
                    val deal = LrwDeals.markWon(ws, leadName, System.currentTimeMillis())
                    if (deal == null) return@withContext "Could not mark that demo won."
                    store.save(ws)
                    if (existingDeal == null) "Marked ${deal.optString("lead")} as a won deal for ${LrwDeals.money(deal.optLong("priceCents", 0L))}." else "${deal.optString("lead")} is already a deal."
                } catch (e: Exception) { "Could not mark that demo won." }
            }
            Toast.makeText(this@LrwActivity, msg, Toast.LENGTH_LONG).show()
            refresh()
        }
    }

    private fun markDealLost(dealId: String) {
        lifecycleScope.launch {
            val msg = withContext(Dispatchers.IO) {
                try {
                    val ws = store.load()
                    val (deal, err) = LrwDeals.markLost(ws, dealId, System.currentTimeMillis())
                    if (err.isNotBlank()) return@withContext err
                    store.save(ws)
                    "Marked ${deal?.optString("lead") ?: "the deal"} as lost."
                } catch (e: Exception) { "Could not mark that deal lost." }
            }
            Toast.makeText(this@LrwActivity, msg, Toast.LENGTH_LONG).show()
            refresh()
        }
    }

    private fun refreshDeal(dealId: String) {
        lifecycleScope.launch {
            val res = withContext(Dispatchers.IO) {
                try {
                    val box = LrwToolbox(
                        store = store, files = files, incognito = { false },
                        approve = { true }, ownEmail = OwnEmailRuntime.service()
                    )
                    ApprovalBridge.replayApproved {
                        box.run(ToolCall("lrw_refresh_deals", JSONObject().put("deal", dealId)))
                    }
                } catch (e: Exception) { ToolResult("Error: ${BuiltInKeys.mask(e.message ?: "Stripe check failed")}", false) }
            }
            val r = res ?: ToolResult("Error: Stripe check failed", false)
            Toast.makeText(this@LrwActivity, BuiltInKeys.mask(r.text), Toast.LENGTH_LONG).show()
            refresh()
        }
    }

    private fun confirmCreateLink(deal: JSONObject) {
        val price = LrwDeals.money(deal.optLong("priceCents", 0L))
        val sold = deal.optString("sold").ifBlank { "Website" }
        val desc = "$sold for ${deal.optString("lead")}"
        val dealId = deal.optString("id")
        val dialog = AlertDialog.Builder(this)
            .setTitle("Approve Stripe payment link?")
            .setMessage("Amount: $price USD\nWhat it is for: $desc\nNo link is created until you choose Approve.")
            .setNegativeButton("Deny") { _, _ ->
                Toast.makeText(this, "Denied: no payment link was made. The deal stays won with no link.", Toast.LENGTH_LONG).show()
            }
            .setPositiveButton("Approve") { _, _ ->
                lifecycleScope.launch {
                    val res = withContext(Dispatchers.IO) {
                        try {
                            val box = LrwToolbox(
                                store = store, files = files, incognito = { false },
                                approve = { true }, ownEmail = OwnEmailRuntime.service()
                            )
                            ApprovalBridge.replayApproved {
                                box.run(ToolCall("lrw_create_payment_link", JSONObject().put("deal", dealId)))
                            }
                        } catch (e: Exception) { ToolResult("Error: ${BuiltInKeys.mask(e.message ?: "payment link failed")}", false) }
                    }
                    val r = res ?: ToolResult("Error: payment link failed", false)
                    Toast.makeText(this@LrwActivity, BuiltInKeys.mask(r.text), Toast.LENGTH_LONG).show()
                    refresh()
                }
            }
            .show()
        styleDialogText(dialog)
    }

    private fun confirmInvoiceFollowUp(deal: JSONObject) {
        val dealId = deal.optString("id")
        val ws = store.load()
        val lead = LrwDeals.findLead(ws, deal.optString("leadId").ifBlank { deal.optString("lead") })
        if (lead == null) {
            Toast.makeText(this, "That lead was not found. Nothing was sent.", Toast.LENGTH_LONG).show()
            return
        }
        val original = LrwOutreach.latestSentDraft(ws, lead.optString("name"))
        if (original == null) {
            Toast.makeText(this, "No sent email draft was found for this lead, so no invoice follow-up was sent.", Toast.LENGTH_LONG).show()
            return
        }
        val draft = LrwDeals.ensureInvoiceFollowUpDraft(ws, deal, original, System.currentTimeMillis())
        store.save(ws)
        val auto = db.bot(BotRules.ROOK_ID)?.followUpAutoSend == true
        fun sendNow() {
            lifecycleScope.launch {
                val res = withContext(Dispatchers.IO) {
                    try {
                        val box = LrwToolbox(
                            store = store, files = files, incognito = { false },
                            approve = { true }, ownEmail = OwnEmailRuntime.service(),
                            followUpAutoSend = { auto }
                        )
                        ApprovalBridge.replayApproved {
                            box.run(ToolCall("lrw_send_follow_up", JSONObject().put("deal", dealId)))
                        }
                    } catch (e: Exception) { ToolResult("Error: ${BuiltInKeys.mask(e.message ?: "send failed")}", false) }
                }
                val r = res ?: ToolResult("Error: send failed", false)
                Toast.makeText(this@LrwActivity, BuiltInKeys.mask(r.text), Toast.LENGTH_LONG).show()
                refresh()
            }
        }
        if (auto) { sendNow(); return }
        val from = draft.optString("from").ifBlank { OwnEmailRuntime.address() }
        val dialog = AlertDialog.Builder(this)
            .setTitle("Approve invoice follow-up?")
            .setMessage(OwnEmailRules.approvalDetail(from, draft.optString("to"), draft.optString("subject"), draft.optString("text")))
            .setNegativeButton("Deny") { _, _ ->
                Toast.makeText(this, "Denied: the invoice follow-up was not sent. The draft stays waiting.", Toast.LENGTH_LONG).show()
            }
            .setPositiveButton("Approve & send") { _, _ -> sendNow() }
            .show()
        styleDialogText(dialog)
    }

    private fun fmtLrwTime(ms: Long): String =
        java.text.SimpleDateFormat("MMM d, HH:mm", java.util.Locale.US).format(java.util.Date(ms))

    private fun followUpAction(leadName: String, action: String) {
        lifecycleScope.launch {
            val ok = withContext(Dispatchers.IO) {
                try {
                    val ws = store.load()
                    val l = LrwOutreach.findLead(ws, leadName) ?: return@withContext false
                    val at = System.currentTimeMillis()
                    when (action) {
                        "pause" -> LrwOutreach.pause(ws, l, at)
                        "resume" -> LrwOutreach.resume(ws, l, at)
                        "stop" -> LrwOutreach.stop(ws, l, at, "stopped", "stopped")
                    }
                    store.save(ws)
                } catch (e: Exception) { false }
            }
            Toast.makeText(this@LrwActivity, when (action) {
                "pause" -> "Paused follow-ups for $leadName."
                "resume" -> "Resumed follow-ups for $leadName."
                else -> "Stopped follow-ups for $leadName."
            }, Toast.LENGTH_SHORT).show()
            refresh()
        }
    }

    private fun confirmFollowUp(leadName: String) {
        val ws = store.load()
        val l = LrwOutreach.findLead(ws, leadName)
        if (l == null || !LrwOutreach.isDue(l, System.currentTimeMillis())) {
            Toast.makeText(this, "No follow-up is due for $leadName yet.", Toast.LENGTH_SHORT).show()
            return
        }
        val original = LrwOutreach.latestSentDraft(ws, leadName)
        if (original == null) {
            Toast.makeText(this, LrwOutreach.NO_ROUTE, Toast.LENGTH_LONG).show()
            return
        }
        val stage = (l.optInt("followUpCount", 0) + 1).coerceAtMost(LrwOutreach.MAX_FOLLOW_UPS)
        val draft = LrwOutreach.ensureFollowUpDraft(ws, l, original, stage, System.currentTimeMillis())
        store.save(ws)
        val auto = db.bot(BotRules.ROOK_ID)?.followUpAutoSend == true
        fun sendNow() {
            lifecycleScope.launch {
                val res = withContext(Dispatchers.IO) {
                    try {
                        val box = LrwToolbox(
                            store = store,
                            files = files,
                            incognito = { false },
                            approve = { true },
                            ownEmail = OwnEmailRuntime.service(),
                            followUpAutoSend = { auto }
                        )
                        ApprovalBridge.replayApproved {
                            box.run(ToolCall("lrw_send_follow_up", JSONObject().put("lead", leadName)))
                        }
                    } catch (e: Exception) {
                        ToolResult("Error: ${BuiltInKeys.mask(e.message ?: "send failed")}", false)
                    }
                }
                val r = res ?: ToolResult("Error: send failed", false)
                Toast.makeText(this@LrwActivity, BuiltInKeys.mask(r.text), Toast.LENGTH_LONG).show()
                refresh()
            }
        }
        if (auto) { sendNow(); return }
        val from = draft.optString("from").ifBlank { OwnEmailRuntime.address() }
        val dialog = AlertDialog.Builder(this)
            .setTitle("Approve follow-up?")
            .setMessage(OwnEmailRules.approvalDetail(from, draft.optString("to"), draft.optString("subject"), draft.optString("text")) + "\n\nFollow-up ${stage} of ${LrwOutreach.MAX_FOLLOW_UPS} for $leadName.")
            .setNegativeButton("Deny") { _, _ ->
                Toast.makeText(this, "Denied. The follow-up was not sent. It stays scheduled.", Toast.LENGTH_SHORT).show()
            }
            .setPositiveButton("Approve & send") { _, _ -> sendNow() }
            .show()
        styleDialogText(dialog)
    }

    /** Existing approval-style card: full recipient, subject and text, then Approve & send or Deny. */
    private fun confirmSend(dr: JSONObject, index: Int) {
        val draftId = dr.optString("id")
        val to = dr.optString("to").trim()
        val route = dr.optString("contactRoute").trim()
        val routeType = dr.optString("contactType", "contact").trim()
        if (!LrwOutreach.validEmail(to)) {
            val routeText = if (route.isBlank()) "No real email, phone or contact form was found in the results. Rook will not guess one." else "Real contact route found: $routeType — $route"
            val msg = "${LrwOutreach.noRouteLine(routeType)}\n\nTo: no email yet\n$routeText\nSubject: ${dr.optString("subject")}\n\n${dr.optString("text")}\n\nNothing has been sent or called. The draft stays waiting."
            val b = AlertDialog.Builder(this)
                .setMessage("Draft waits for your yes (no email yet)\n\n$msg")
                .setPositiveButton("Close", null)
            if (route.startsWith("http://") || route.startsWith("https://")) {
                b.setNeutralButton("Open contact form") { _, _ ->
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse(route)))
                    } catch (e: Exception) {
                        Toast.makeText(this, "Could not open the contact form URL.", Toast.LENGTH_SHORT).show()
                    }
                }
            }
            val d = b.show()
            styleDialogText(d)
            return
        }
        val subject = dr.optString("subject")
        val text = dr.optString("text")
        val from = dr.optString("from").ifBlank { OwnEmailRuntime.address() }
        val dialog = AlertDialog.Builder(this)
            .setTitle("Approve email?")
            .setMessage(OwnEmailRules.approvalDetail(from, to, subject, text))
            .setNegativeButton("Deny") { _, _ ->
                Toast.makeText(this, "Denied. Nothing was sent.", Toast.LENGTH_SHORT).show()
            }
            .setPositiveButton("Approve & send") { _, _ ->
                lifecycleScope.launch {
                    val res = withContext(Dispatchers.IO) {
                        try {
                            val box = LrwToolbox(
                                store = store,
                                files = files,
                                incognito = { false },
                                approve = { true },
                                ownEmail = OwnEmailRuntime.service()
                            )
                            ApprovalBridge.replayApproved {
                                box.run(ToolCall("lrw_send_draft", JSONObject().put("id", draftId)))
                            }
                        } catch (e: Exception) {
                            ToolResult("Error: ${BuiltInKeys.mask(e.message ?: "send failed")}", false)
                        }
                    }
                    val r = res ?: ToolResult("Error: send failed", false)
                    Toast.makeText(this@LrwActivity, BuiltInKeys.mask(r.text), Toast.LENGTH_LONG).show()
                    if (r.ok) {
                        val ws = store.load()
                        LrwRules.setNode(ws, LrwRules.NODE_APPROVAL, "done", "Corbin approved the send")
                        LrwRules.setNode(ws, LrwRules.NODE_PAYMENT, "pending", "Waiting for a real Stripe payment")
                        store.save(ws)
                    }
                    refresh()
                }
            }
            .show()
        styleDialogText(dialog)
    }

    /** Keeps approval title, message and buttons readable on the default light dialog background. */
    private fun styleDialogText(dialog: androidx.appcompat.app.AlertDialog) {
        val ink = 0xFF111827.toInt()
        fun walk(v: android.view.View) {
            if (v is android.widget.TextView) v.setTextColor(ink)
            if (v is android.view.ViewGroup) for (i in 0 until v.childCount) walk(v.getChildAt(i))
        }
        dialog.window?.decorView?.let { walk(it) }
    }

}
