package com.corbin.pocketagent

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Typeface
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.HorizontalScrollView
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Spinner
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** Piece 58: Local Reach Workshop monthly client report. Same numbers and words as desktop. */
class LrwReportActivity : AppCompatActivity() {
    private lateinit var store: LrwStore
    private lateinit var files: FileStore
    private lateinit var palette: Palette
    private var d = 1f
    private lateinit var content: LinearLayout
    private var offsetMonths = 0
    private var client = ""
    private var data: JSONObject = JSONObject()

    private fun mode(): Mode =
        if (intent.getStringExtra("mode") == Mode.ABLITERATED.name) Mode.ABLITERATED else Mode.NORMAL

    private fun dp(v: Int): Int = (v * d).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        palette = Palettes.forMode(mode())
        d = resources.displayMetrics.density
        val docsDir = getExternalFilesDir(android.os.Environment.DIRECTORY_DOCUMENTS) ?: File(filesDir, "documents")
        files = FileStore(docsDir, File(cacheDir, "incognito_files")) { mode() == Mode.ABLITERATED }
        store = LrwStore(File(filesDir, "lrw"), incognito = { mode() == Mode.ABLITERATED }, mirror = if (mode() == Mode.ABLITERATED) null else MemoryDb(this))
        offsetMonths = intent.getIntExtra("offsetMonths", 0)
        client = intent.getStringExtra("client").orEmpty()

        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        Ui.applyEdgeToEdge(this, root, root)
        Ui.styleScreen(root, palette)
        setContentView(root)

        val top = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(10), dp(6), dp(12), dp(4))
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
            text = "Client report"
            textSize = 19f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(palette.textPrimary)
            setPadding(dp(8), 0, 0, 0)
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        val refresh = Button(this).apply { text = "Refresh"; isAllCaps = false }
        Ui.quietButton(refresh, palette, d, 12f)
        refresh.setOnClickListener {
            if (mode() == Mode.ABLITERATED) return@setOnClickListener
            refreshData()
        }
        top.addView(refresh, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(44)))
        root.addView(top)

        val scroll = ScrollView(this).apply { isFillViewport = true; clipToPadding = false }
        content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(2), dp(16), dp(28))
        }
        scroll.addView(content, android.widget.FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0).apply { weight = 1f })

        if (mode() == Mode.ABLITERATED) {
            content.addView(TextView(this).apply {
                text = "Abliterated mode: Local Reach Workshop is off. Nothing is read or written. Switch to Normal to open it."
                textSize = 15f
                setTextColor(palette.textPrimary)
                setLineSpacing(dp(3).toFloat(), 1f)
            })
            return
        }
        refreshData()
    }

    private fun refreshData() {
        val ws = store.load()
        data = LrwMonthly.report(ws, System.currentTimeMillis(), offsetMonths, client)
        offsetMonths = data.optInt("offsetMonths", 0)
        if (client.isBlank() || !data.optBoolean("hasClientRows", false)) client = data.optString("client")
        buildContent()
    }

    private fun box(title: String? = null): LinearLayout {
        val b = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(14), dp(16), dp(12))
            background = Ui.cardBackground(d, palette.cardTop, palette.cardBottom, palette.cardStroke, 18f)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) }
        }
        if (title != null) {
            b.addView(TextView(this).apply {
                text = title
                textSize = 13f
                setTextColor(palette.textSecondary)
                letterSpacing = 0.04f
                setPadding(0, 0, 0, dp(6))
            })
        }
        return b
    }

    private fun sectionTitle(text: String): TextView = TextView(this).apply {
        this.text = text
        textSize = 12f
        setTextColor(palette.textSecondary)
        letterSpacing = 0.04f
        setPadding(0, dp(14), 0, 0)
    }

    private fun note(text: String): TextView = TextView(this).apply {
        this.text = text
        textSize = 13f
        setTextColor(palette.textSecondary)
        setLineSpacing(dp(2).toFloat(), 1f)
    }

    private fun metricTile(title: String, value: String, sub: String): LinearLayout {
        val t = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(9), dp(12), dp(9))
            minimumHeight = dp(78)
            background = Ui.cardBackground(d, palette.cardTop, palette.cardBottom, palette.cardStroke, 18f)
        }
        t.addView(TextView(this).apply {
            text = title
            textSize = 12f
            setTextColor(palette.textSecondary)
        })
        t.addView(TextView(this).apply {
            text = value
            textSize = 18f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(palette.textOnCard)
            setPadding(0, dp(2), 0, dp(2))
        })
        t.addView(TextView(this).apply {
            text = sub
            textSize = 12f
            setTextColor(palette.textSecondary)
            setLineSpacing(dp(1).toFloat(), 1f)
        })
        return t
    }

    private fun metricGrid(cards: JSONArray) {
        var i = 0
        while (i < cards.length()) {
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) }
            }
            for (col in 0..1) {
                val c = cards.optJSONObject(i + col)
                if (c == null) {
                    row.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f).apply { marginEnd = dp(8) })
                } else {
                    val params = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    if (col == 0) params.marginEnd = dp(8)
                    row.addView(metricTile(c.optString("title"), c.optString("value"), c.optString("sub")), params)
                }
            }
            content.addView(row)
            i += 2
        }
    }

    private fun addRows(card: LinearLayout, rows: JSONArray, emptyLine: String) {
        if (rows.length() == 0) {
            card.addView(TextView(this).apply {
                text = emptyLine
                textSize = 14f
                setTextColor(palette.textSecondary)
                setPadding(0, dp(4), 0, dp(4))
            })
            return
        }
        for (i in 0 until rows.length()) {
            val r = rows.optJSONObject(i) ?: continue
            val detail = r.optString("detail").ifBlank { r.optString("value") }
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(0, dp(5), 0, dp(6))
            }
            row.addView(TextView(this).apply {
                text = r.optString("name")
                textSize = 14f
                setTypeface(typeface, Typeface.BOLD)
                setTextColor(palette.textOnCard)
            })
            if (detail.isNotBlank()) row.addView(TextView(this).apply {
                text = detail
                textSize = 13f
                setTextColor(palette.textSecondary)
                setLineSpacing(dp(2).toFloat(), 1f)
            })
            card.addView(row)
        }
    }

    private fun buildContent() {
        content.removeAllViews()
        content.addView(note("Local Reach Workshop monthly client report. One real client, one local calendar month. Every number comes from real events, deals and invoices."))

        val clients = data.optJSONArray("clients") ?: JSONArray()
        if (clients.length() == 0) {
            val box = Ui.emptyState(this, palette, d, "No clients with rows yet. Run Local Reach Workshop first, then a report will have real rows to show.", "Open Workshop") {
                startActivity(android.content.Intent(this, LrwActivity::class.java).putExtra("mode", mode()))
            }
            box.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(12) }
            content.addView(box)
            return
        }

        // One chosen client, from names that have real rows.
        val pickerCard = box("Client")
        val names = ArrayList<String>()
        for (i in 0 until clients.length()) names.add(clients.optString(i))
        val spinner = Spinner(this).apply {
            background = Ui.cardBackground(d, palette.cardTop, palette.cardBottom, palette.cardStroke, 18f)
            setPadding(dp(8), dp(2), dp(8), dp(2))
        }
        val adapter = ArrayAdapter(this, android.R.layout.simple_spinner_item, names)
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item)
        spinner.adapter = adapter
        val selected = names.indexOfFirst { it.equals(data.optString("client"), ignoreCase = true) }.coerceAtLeast(0)
        spinner.setSelection(selected)
        spinner.onItemSelectedListener = object : android.widget.AdapterView.OnItemSelectedListener {
            override fun onItemSelected(parent: android.widget.AdapterView<*>?, view: View?, position: Int, id: Long) {
                val picked = names.getOrNull(position) ?: return
                if (!picked.equals(client, ignoreCase = true)) {
                    client = picked
                    refreshData()
                }
            }
            override fun onNothingSelected(parent: android.widget.AdapterView<*>?) {}
        }
        pickerCard.addView(spinner, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(46)))
        content.addView(pickerCard)

        // Month picker: < and > step one month; This month jumps back.
        val navRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(8), 0, dp(2))
        }
        val prev = Button(this).apply { text = "<"; isAllCaps = false; contentDescription = "Previous month" }
        Ui.quietButton(prev, palette, d, 14f)
        prev.setOnClickListener { offsetMonths -= 1; refreshData() }
        navRow.addView(prev, LinearLayout.LayoutParams(dp(46), dp(42)))
        navRow.addView(TextView(this).apply {
            text = data.optJSONObject("month")?.optString("label").orEmpty()
            textSize = 15f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(palette.textPrimary)
            gravity = Gravity.CENTER
            setPadding(dp(6), 0, dp(6), 0)
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        val next = Button(this).apply { text = ">"; isAllCaps = false; contentDescription = "Next month" }
        Ui.quietButton(next, palette, d, 14f)
        next.setOnClickListener { offsetMonths += 1; refreshData() }
        navRow.addView(next, LinearLayout.LayoutParams(dp(46), dp(42)))
        content.addView(navRow)
        val thisMonth = Button(this).apply {
            text = "This month"
            isAllCaps = false
            isEnabled = !data.optBoolean("isCurrentMonth", false)
        }
        if (data.optBoolean("isCurrentMonth", false)) Ui.quietButton(thisMonth, palette, d, 12f) else Ui.primaryButton(thisMonth, palette, d, 12f)
        thisMonth.setOnClickListener { offsetMonths = 0; refreshData() }
        content.addView(thisMonth, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(42)).apply { topMargin = dp(6) })

        // 1. Cover line: client name, month and one sentence from real totals.
        val head = box("${data.optString("clientLabel")} · ${data.optJSONObject("month")?.optString("label").orEmpty()}")
        head.addView(TextView(this).apply {
            text = data.optJSONObject("cover")?.optString("sentence").orEmpty()
            textSize = 15f
            setTextColor(if (data.optBoolean("empty", false)) palette.textSecondary else palette.textOnCard)
            setLineSpacing(dp(2).toFloat(), 1f)
        })
        content.addView(head)

        // 2. The month at a glance, same words as the weekly view.
        content.addView(sectionTitle("The month at a glance"))
        content.addView(note("Money").apply { setPadding(0, dp(6), 0, 0) })
        metricGrid(data.optJSONArray("money") ?: JSONArray())
        content.addView(note("Work").apply { setPadding(0, dp(8), 0, 0) })
        val work = JSONArray()
        val rawWork = data.optJSONArray("work") ?: JSONArray()
        for (i in 0 until rawWork.length()) {
            val c = rawWork.optJSONObject(i) ?: continue
            work.put(JSONObject(c.toString()).put("sub", "Change from last month: ${c.optString("change")}"))
        }
        metricGrid(work)

        // 3. What we did for you, from real events only.
        content.addView(sectionTitle("What we did for you"))
        val didCard = box()
        val did = data.optJSONArray("did") ?: JSONArray()
        if (did.length() == 0) {
            didCard.addView(TextView(this).apply {
                text = data.optString("didEmptyLine", LrwMonthly.NOTHING_DID)
                textSize = 14f
                setTextColor(palette.textSecondary)
            })
        } else {
            for (i in 0 until did.length()) {
                didCard.addView(TextView(this).apply {
                    text = "• ${did.optString(i)}"
                    textSize = 14f
                    setTextColor(palette.textOnCard)
                    setLineSpacing(dp(2).toFloat(), 1f)
                    setPadding(0, dp(4), 0, dp(4))
                })
            }
        }
        content.addView(didCard)

        // 4. Results: plain sentence each, counts behind every rate.
        content.addView(sectionTitle("Results"))
        val resultsCard = box()
        val results = data.optJSONArray("results") ?: JSONArray()
        for (i in 0 until results.length()) {
            val x = results.optJSONObject(i) ?: continue
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(0, dp(7), 0, dp(8))
            }
            row.addView(TextView(this).apply {
                text = "${x.optString("title")}: ${x.optString("value")}"
                textSize = 14f
                setTypeface(typeface, Typeface.BOLD)
                setTextColor(palette.textOnCard)
            })
            row.addView(TextView(this).apply {
                text = x.optString("sentence")
                textSize = 13f
                setTextColor(palette.textSecondary)
                setLineSpacing(dp(2).toFloat(), 1f)
            })
            resultsCard.addView(row)
        }
        content.addView(resultsCard)

        // 5. Where the month ended.
        content.addView(sectionTitle("Where the month ended"))
        val ending = data.optJSONObject("ending") ?: JSONObject()
        val endCard = box("Pipeline at month end")
        val pipelineRows = ending.optJSONArray("pipelineRows") ?: JSONArray()
        if (pipelineRows.length() == 0) {
            endCard.addView(TextView(this).apply {
                text = ending.optString("pipelineEmptyLine", LrwMonthly.NO_PIPELINE)
                textSize = 14f
                setTextColor(palette.textSecondary)
            })
        } else {
            val grid = JSONArray()
            for (i in 0 until pipelineRows.length()) {
                val p = pipelineRows.optJSONObject(i) ?: continue
                val n = p.optInt("count")
                grid.put(JSONObject()
                    .put("title", p.optString("label"))
                    .put("value", n.toString())
                    .put("sub", "$n ${LrwWeekly.plural(n, "lead", "leads")} · ${LrwWeekly.money(p.optLong("valueCents"))}"))
            }
            metricGrid(grid)
        }
        endCard.addView(TextView(this).apply {
            text = "Open deals"
            textSize = 13f
            setTextColor(palette.textSecondary)
            setPadding(0, dp(10), 0, dp(2))
        })
        addRows(endCard, ending.optJSONArray("openDeals") ?: JSONArray(), ending.optString("openDealsEmptyLine", LrwMonthly.NO_OPEN_DEALS))
        endCard.addView(TextView(this).apply {
            text = "Unpaid invoices"
            textSize = 13f
            setTextColor(palette.textSecondary)
            setPadding(0, dp(10), 0, dp(2))
        })
        addRows(endCard, ending.optJSONArray("unpaidInvoices") ?: JSONArray(), ending.optString("unpaidEmptyLine", LrwMonthly.NO_UNPAID))
        content.addView(endCard)

        // 6. What we did not get to, only when real rows say so.
        if (data.optBoolean("showNotDone", false)) {
            content.addView(sectionTitle("What we did not get to"))
            val notCard = box()
            val notDone = data.optJSONArray("notDone") ?: JSONArray()
            addRows(notCard, notDone, "")
            content.addView(notCard)
        }

        // 7. Last 6 months, newest first.
        content.addView(sectionTitle("Month by month"))
        val tableCard = box("Last 6 months. Chosen month at the top. Newest first.")
        val hScroll = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = true
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        }
        val table = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val widths = intArrayOf(96, 52, 56, 86, 86, 82)
        val headers = arrayOf("Month", "Leads", "Replies", "Deals closed", "Invoiced", "Paid")
        val headRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        for (c in headers.indices) {
            headRow.addView(TextView(this).apply {
                text = headers[c]
                textSize = 12f
                setTextColor(palette.textSecondary)
                setPadding(dp(4), dp(6), dp(4), dp(6))
                maxLines = 1
            }, LinearLayout.LayoutParams(dp(widths[c]), ViewGroup.LayoutParams.WRAP_CONTENT))
        }
        table.addView(headRow)
        val strip = data.optJSONArray("strip") ?: JSONArray()
        for (i in 0 until strip.length()) {
            val r = strip.optJSONObject(i) ?: continue
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            val cells = arrayOf(
                r.optString("label"), r.optInt("leads").toString(), r.optInt("replies").toString(),
                r.optInt("dealsClosed").toString(), LrwWeekly.money(r.optLong("invoicedCents")), LrwWeekly.money(r.optLong("paidCents"))
            )
            for (c in cells.indices) {
                row.addView(TextView(this).apply {
                    text = cells[c]
                    textSize = 12.5f
                    setTypeface(typeface, if (r.optBoolean("isCurrent", false)) Typeface.BOLD else Typeface.NORMAL)
                    setTextColor(if (r.optBoolean("isCurrent", false)) palette.textPrimary else palette.textOnCard)
                    setPadding(dp(4), dp(6), dp(4), dp(6))
                    maxLines = 1
                }, LinearLayout.LayoutParams(dp(widths[c]), ViewGroup.LayoutParams.WRAP_CONTENT))
            }
            table.addView(row)
        }
        hScroll.addView(table)
        tableCard.addView(hScroll)
        content.addView(tableCard)

        // 8. Footer: complete source line, or one plain line naming missing figures.
        val footerCard = box()
        footerCard.addView(TextView(this).apply {
            text = data.optString("footer")
            textSize = 13f
            setTextColor(if (data.optBoolean("footerComplete", false)) palette.textSecondary else palette.textOnCard)
            setLineSpacing(dp(2).toFloat(), 1f)
        })
        content.addView(footerCard)

        // Export: copy text and save markdown; no send button because the existing approval path cannot carry a file.
        val export = box()
        val copyBtn = Button(this).apply { text = "Copy as text"; isAllCaps = false }
        Ui.primaryButton(copyBtn, palette, d, 13f)
        copyBtn.setOnClickListener {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("Client report", data.optString("copyText")))
            Toast.makeText(this, "Client report copied as text.", Toast.LENGTH_SHORT).show()
        }
        export.addView(copyBtn, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(44)))
        val saveBtn = Button(this).apply { text = "Save as a file"; isAllCaps = false }
        Ui.quietButton(saveBtn, palette, d, 13f)
        saveBtn.setOnClickListener {
            val msg = files.write(data.optString("fileName", "lrw-report.md"), data.optString("markdown"))
            Toast.makeText(this, msg, Toast.LENGTH_LONG).show()
        }
        export.addView(saveBtn, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(44)).apply { topMargin = dp(6) })
        export.addView(note("The file is saved as markdown in Rook documents as ${data.optString("fileName")}.").apply { setPadding(0, dp(6), 0, 0) })
        content.addView(export)
    }
}
