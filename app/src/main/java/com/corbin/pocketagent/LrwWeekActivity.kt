package com.corbin.pocketagent

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Typeface
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.HorizontalScrollView
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** Piece 56: Local Reach Workshop weekly money review. Same numbers and words as desktop. */
class LrwWeekActivity : AppCompatActivity() {
    private lateinit var store: LrwStore
    private lateinit var files: FileStore
    private lateinit var palette: Palette
    private var d = 1f
    private lateinit var content: LinearLayout
    private var offsetWeeks = 0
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
        offsetWeeks = intent.getIntExtra("offsetWeeks", 0)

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
            text = "This week"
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
        data = LrwWeekly.review(ws, System.currentTimeMillis(), offsetWeeks)
        offsetWeeks = data.optInt("offsetWeeks", 0)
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
            textSize = 12.5f
            setTextColor(palette.textSecondary)
            setLineSpacing(dp(1).toFloat(), 1f)
        })
        t.addView(TextView(this).apply {
            text = value
            textSize = if (value.length > 14) 14f else 19f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(palette.textPrimary)
            setPadding(0, dp(2), 0, 0)
            setLineSpacing(dp(1).toFloat(), 1f)
        })
        if (sub.isNotBlank()) t.addView(TextView(this).apply {
            text = sub
            textSize = 11.5f
            setTextColor(palette.textSecondary)
            setLineSpacing(dp(1).toFloat(), 1f)
            setPadding(0, dp(2), 0, 0)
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

    private fun buildContent() {
        content.removeAllViews()
        content.addView(note("Local Reach Workshop weekly money review. Monday to Sunday in local time. Every number comes from real events, deals and invoices."))

        // Week navigation: < and > step one week; This week jumps back.
        val navRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(8), 0, dp(2))
        }
        val prev = Button(this).apply { text = "<"; isAllCaps = false; contentDescription = "Previous week" }
        Ui.quietButton(prev, palette, d, 14f)
        prev.setOnClickListener { offsetWeeks -= 1; refreshData() }
        navRow.addView(prev, LinearLayout.LayoutParams(dp(46), dp(42)))
        navRow.addView(TextView(this).apply {
            text = data.optJSONObject("week")?.optString("label").orEmpty()
            textSize = 15f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(palette.textPrimary)
            gravity = Gravity.CENTER
            setPadding(dp(6), 0, dp(6), 0)
            setLineSpacing(dp(1).toFloat(), 1f)
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        val next = Button(this).apply { text = ">"; isAllCaps = false; contentDescription = "Next week" }
        Ui.quietButton(next, palette, d, 14f)
        next.setOnClickListener { offsetWeeks += 1; refreshData() }
        navRow.addView(next, LinearLayout.LayoutParams(dp(46), dp(42)))
        content.addView(navRow)
        val today = Button(this).apply {
            text = "This week"
            isAllCaps = false
            isEnabled = !data.optBoolean("isCurrentWeek", false)
        }
        if (data.optBoolean("isCurrentWeek", false)) Ui.quietButton(today, palette, d, 12f) else Ui.primaryButton(today, palette, d, 12f)
        today.setOnClickListener { offsetWeeks = 0; refreshData() }
        content.addView(today, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(42)).apply { topMargin = dp(6) })

        if (data.optBoolean("empty", false)) {
            val empty = Ui.emptyState(this, palette, d, data.optString("summary", "No activity recorded this week."), "Open Workshop") {
                startActivity(Intent(this, LrwActivity::class.java).putExtra("mode", mode().name))
            }
            empty.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(12) }
            content.addView(empty)
            return
        }

        // Header line with summary.
        val head = box(if (data.optBoolean("isCurrentWeek", false)) "This week" else "Weekly review")
        head.addView(TextView(this).apply {
            text = data.optString("summary")
            textSize = 15f
            setTextColor(if (data.optBoolean("empty", false)) palette.textSecondary else palette.textOnCard)
            setLineSpacing(dp(2).toFloat(), 1f)
        })
        content.addView(head)

        content.addView(sectionTitle("Money"))
        metricGrid(data.optJSONArray("money") ?: JSONArray())
        content.addView(sectionTitle("Work"))
        val work = JSONArray()
        val rawWork = data.optJSONArray("work") ?: JSONArray()
        for (i in 0 until rawWork.length()) {
            val c = rawWork.optJSONObject(i) ?: continue
            work.put(JSONObject(c.toString()).put("sub", "Change from last week: ${c.optString("change")}"))
        }
        metricGrid(work)
        content.addView(sectionTitle("Rates"))
        metricGrid(data.optJSONArray("rates") ?: JSONArray())

        content.addView(sectionTitle("Week by week"))
        val tableCard = box("Last 8 weeks. Current week at the top. Newest first.")
        val hScroll = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = true
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        }
        val table = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val widths = intArrayOf(150, 52, 48, 60, 86, 82, 76)
        val headers = arrayOf("Week", "Leads", "Sent", "Replies", "Deals closed", "Invoiced", "Paid")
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
        val rows = data.optJSONArray("table") ?: JSONArray()
        for (i in 0 until rows.length()) {
            val r = rows.optJSONObject(i) ?: continue
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            val cells = arrayOf(
                r.optString("label"), r.optInt("leads").toString(), r.optInt("sent").toString(), r.optInt("replies").toString(),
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

        content.addView(sectionTitle("What needs you this week"))
        val needsCard = box()
        val needs = data.optJSONArray("needs") ?: JSONArray()
        if (needs.length() == 0) {
            needsCard.addView(TextView(this).apply {
                text = data.optString("needsEmptyLine", LrwWeekly.NOTHING_NEEDED)
                textSize = 14f
                setTextColor(palette.textSecondary)
            })
        } else {
            for (i in 0 until needs.length()) {
                val n = needs.optJSONObject(i) ?: continue
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    setPadding(0, dp(6), 0, dp(8))
                }
                row.addView(TextView(this).apply {
                    text = n.optString("name")
                    textSize = 15f
                    setTypeface(typeface, Typeface.BOLD)
                    setTextColor(palette.textOnCard)
                })
                row.addView(TextView(this).apply {
                    text = n.optString("detail")
                    textSize = 13f
                    setTextColor(palette.textSecondary)
                    setLineSpacing(dp(2).toFloat(), 1f)
                })
                val go = Button(this).apply { text = n.optString("button"); isAllCaps = false }
                Ui.primaryButton(go, palette, d, 12f)
                go.setOnClickListener {
                    startActivity(Intent(this, LrwActivity::class.java)
                        .putExtra("mode", mode().name)
                        .putExtra("focus", n.optString("target")))
                }
                row.addView(go, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(40)).apply { topMargin = dp(6) })
                needsCard.addView(row)
            }
        }
        content.addView(needsCard)

        val export = box()
        val copyBtn = Button(this).apply { text = "Copy the week as text"; isAllCaps = false }
        Ui.primaryButton(copyBtn, palette, d, 13f)
        copyBtn.setOnClickListener {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("Weekly review", data.optString("copyText")))
            Toast.makeText(this, "Week copied as text.", Toast.LENGTH_SHORT).show()
        }
        export.addView(copyBtn, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(44)))
        val saveBtn = Button(this).apply { text = "Save as a file"; isAllCaps = false }
        Ui.quietButton(saveBtn, palette, d, 13f)
        saveBtn.setOnClickListener {
            val msg = files.write(data.optString("fileName", "lrw-week.md"), data.optString("markdown"))
            Toast.makeText(this, msg, Toast.LENGTH_LONG).show()
        }
        export.addView(saveBtn, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(44)).apply { topMargin = dp(6) })
        export.addView(note("The file is saved as markdown in Rook documents.").apply { setPadding(0, dp(6), 0, 0) })
        content.addView(export)
    }
}
