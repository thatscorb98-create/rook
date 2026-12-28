package com.corbin.pocketagent

import android.content.Context
import android.graphics.Canvas
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Typeface
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Locale

/**
 * Piece 50: Local Reach Workshop dashboard.
 * Every number and graph comes from the event log in the saved workspace. Abliterated reads nothing.
 */
class DashboardActivity : AppCompatActivity() {
    private lateinit var store: LrwStore
    private lateinit var palette: Palette
    private var d = 1f
    private lateinit var content: LinearLayout
    private var data: JSONObject = JSONObject()
    private var period = "7d"

    private fun mode(): Mode =
        if (intent.getStringExtra("mode") == Mode.ABLITERATED.name) Mode.ABLITERATED else Mode.NORMAL

    private fun dp(v: Int): Int = (v * d).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        palette = Palettes.forMode(mode())
        d = resources.displayMetrics.density
        store = LrwStore(File(filesDir, "lrw"), incognito = { mode() == Mode.ABLITERATED }, mirror = if (mode() == Mode.ABLITERATED) null else MemoryDb(this))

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
            text = "Dashboard"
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
                text = "Abliterated mode: the Local Reach Workshop dashboard is off. Nothing is read or written. Switch to Normal to open it."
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
        data = LrwMetricsRules.compute(ws, period)
        buildContent()
    }

    private fun box(title: String?): LinearLayout {
        val b = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(14), dp(16), dp(12))
            background = Ui.cardBackground(d, palette.cardTop, palette.cardBottom, palette.cardStroke, 18f)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) }
        }
        if (title != null) {
            b.addView(TextView(this).apply {
                text = title
                textSize = 14f
                setTypeface(typeface, Typeface.BOLD)
                setTextColor(palette.textPrimary)
                setPadding(0, 0, 0, dp(6))
            })
        }
        return b
    }

    private fun note(text: String): TextView = TextView(this).apply {
        this.text = text
        textSize = 13f
        setTextColor(palette.textSecondary)
        setLineSpacing(dp(2).toFloat(), 1f)
        setPadding(0, dp(4), 0, dp(2))
    }

    private fun metricTile(title: String, value: String, sub: String = ""): LinearLayout {
        val t = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(9), dp(12), dp(9))
            minimumHeight = dp(76)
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
            textSize = 18f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(palette.textPrimary)
            maxLines = 1
            setPadding(0, dp(2), 0, 0)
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

    private fun metricGrid(items: List<Triple<String, String, String>>) {
        var i = 0
        while (i < items.size) {
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) }
            }
            for (col in 0..1) {
                val it = items.getOrNull(i + col)
                if (it == null) {
                    row.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f).apply { marginEnd = dp(8) })
                } else {
                    val params = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    if (col == 0) params.marginEnd = dp(8)
                    row.addView(metricTile(it.first, it.second, it.third), params)
                }
            }
            content.addView(row)
            i += 2
        }
    }

    private fun pctText(obj: JSONObject?, fallback: String): Pair<String, String> {
        if (obj == null || obj.isNull("pct")) return Pair("—", obj?.optString("reason").orEmpty())
        return Pair(obj.optInt("pct").toString() + "%", fallback)
    }

    private fun buildContent() {
        content.removeAllViews()
        content.addView(note("Local Reach Workshop dashboard. Every number comes from the activity log. Real events only."))

        // Period switcher, same order as desktop.
        val tabs = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(6), 0, dp(2))
        }
        val periods = data.optJSONArray("periods") ?: JSONArray()
        for (i in 0 until periods.length()) {
            val p = periods.optJSONObject(i) ?: continue
            val key = p.optString("key")
            val b = Button(this).apply {
                text = p.optString("label")
                isAllCaps = false
                textSize = 12.5f
                minWidth = 0
                minimumWidth = 0
                setPadding(0, 0, 0, 0)
                setOnClickListener { period = key; refreshData() }
            }
            if (key == data.optString("period")) Ui.primaryButton(b, palette, d, 12f) else Ui.quietButton(b, palette, d, 12f)
            tabs.addView(b, LinearLayout.LayoutParams(0, dp(42), 1f).apply { if (i < periods.length() - 1) marginEnd = dp(6) })
        }
        content.addView(tabs)

        if (data.optBoolean("empty")) {
            val box = Ui.emptyState(this, palette, d, data.optString("emptyLine", LrwEvents.EMPTY_LINE), "Open Workshop") {
                startActivity(android.content.Intent(this, LrwActivity::class.java).putExtra("mode", mode().name))
            }
            box.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(12) }
            content.addView(box)
            return
        }

        val top = data.optJSONObject("top") ?: JSONObject()
        val rates = data.optJSONObject("rates") ?: JSONObject()
        content.addView(TextView(this).apply {
            text = "This period"
            textSize = 12f
            setTextColor(palette.textSecondary)
            letterSpacing = 0.04f
            setPadding(0, dp(14), 0, 0)
        })
        metricGrid(listOf(
            Triple("Leads found", top.optInt("leadsFound").toString(), ""),
            Triple("Demos sent", top.optInt("demosSent").toString(), ""),
            Triple("Messages and emails sent", top.optInt("messagesAndEmailsSent").toString(), ""),
            Triple("Replies", top.optInt("replies").toString(), ""),
            Triple("Interested replies", top.optInt("interestedReplies").toString(), ""),
            Triple("Calls", top.optInt("calls").toString(), ""),
            Triple("Visits", top.optInt("visits").toString(), ""),
            Triple("Deals won", top.optInt("dealsWon").toString(), ""),
            Triple("Dollars invoiced", LrwMetricsRules.moneyText(top.optLong("dollarsInvoicedCents")), ""),
            Triple("Dollars paid", LrwMetricsRules.moneyText(top.optLong("dollarsPaidCents")), "")
        ))

        content.addView(TextView(this).apply {
            text = "Rates"
            textSize = 12f
            setTextColor(palette.textSecondary)
            letterSpacing = 0.04f
            setPadding(0, dp(16), 0, 0)
        })
        val reply = pctText(rates.optJSONObject("replyRate"), "Replies ÷ messages and emails sent")
        val interested = pctText(rates.optJSONObject("interestedRate"), "Interested replies ÷ replies")
        val close = pctText(rates.optJSONObject("closeRate"), "Deals won ÷ demos sent")
        val dpl = if (rates.isNull("dollarsPerLeadCents")) "—" else LrwMetricsRules.moneyText(rates.optLong("dollarsPerLeadCents"))
        val dplSub = if (rates.isNull("dollarsPerLeadCents")) rates.optString("dollarsPerLeadReason") else "Dollars paid ÷ leads found"
        metricGrid(listOf(
            Triple("Reply rate", reply.first, reply.second),
            Triple("Interested rate", interested.first, interested.second),
            Triple("Close rate", close.first, close.second),
            Triple("Dollars per lead", dpl, dplSub)
        ))

        val change = box("What changed")
        change.addView(TextView(this).apply {
            text = data.optString("change")
            textSize = 15f
            setTextColor(palette.textOnCard)
            setLineSpacing(dp(2).toFloat(), 1f)
        })
        content.addView(change)

        val graphs = data.optJSONArray("graphs") ?: JSONArray()
        for (i in 0 until graphs.length()) {
            val g = graphs.optJSONObject(i) ?: continue
            val card = box(g.optString("title"))
            card.addView(LrwTrendGraphView(this, palette, g), LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(178)))
            val legend = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(0, dp(4), 0, 0)
            }
            val series = g.optJSONArray("series") ?: JSONArray()
            for (s in 0 until series.length()) {
                val o = series.optJSONObject(s) ?: continue
                val total = if (o.optBoolean("money")) LrwMetricsRules.moneyText(o.optLong("total")) else o.optLong("total").toString()
                legend.addView(TextView(this).apply {
                    text = "• ${o.optString("label")}: $total"
                    textSize = 12.5f
                    setTextColor(palette.textSecondary)
                    setPadding(0, dp(2), 0, 0)
                })
            }
            card.addView(legend)
            content.addView(card)
        }
    }
}

/** Small canvas line chart for the event-log trends. No chart library. */
private class LrwTrendGraphView(context: Context, private val palette: Palette, private val graph: JSONObject) : View(context) {
    private val density = resources.displayMetrics.density
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val secondColor = 0xFFF59E0B.toInt()

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val labels = graph.optJSONArray("labels") ?: return
        val series = graph.optJSONArray("series") ?: return
        val n = labels.length()
        if (n <= 0) return
        val w = width.toFloat()
        val h = height.toFloat()
        val left = 12f * density
        val right = w - 10f * density
        val top = 16f * density
        val base = h - 28f * density
        val slot = (right - left) / n

        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 1f * density
        paint.color = palette.divider
        canvas.drawLine(left, base, right, base, paint)
        canvas.drawLine(left, top, right, top, paint)
        canvas.drawLine(left, (top + base) / 2f, right, (top + base) / 2f, paint)

        for (s in 0 until series.length()) {
            val o = series.optJSONObject(s) ?: continue
            val vals = o.optJSONArray("values") ?: continue
            var maxVal = 0.0
            for (i in 0 until vals.length()) maxVal = maxOf(maxVal, vals.optDouble(i, 0.0))
            val color = if (s % 2 == 0) palette.accentTop else secondColor
            paint.color = color
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = 2.4f * density
            paint.strokeJoin = Paint.Join.ROUND
            paint.strokeCap = Paint.Cap.ROUND
            paint.pathEffect = if (s % 2 == 1) DashPathEffect(floatArrayOf(6f * density, 4f * density), 0f) else null
            var prevX = 0f
            var prevY = 0f
            for (i in 0 until vals.length()) {
                val cx = left + slot * i + slot / 2f
                val v = vals.optDouble(i, 0.0)
                val cy = if (maxVal > 0.0) (base - (base - top) * (v / maxVal)).toFloat() else base
                if (i > 0) canvas.drawLine(prevX, prevY, cx, cy, paint)
                prevX = cx; prevY = cy
            }
            paint.pathEffect = null
            paint.style = Paint.Style.FILL
            val r = if (n > 30) 1.8f * density else 3.2f * density
            for (i in 0 until vals.length()) {
                val cx = left + slot * i + slot / 2f
                val v = vals.optDouble(i, 0.0)
                val cy = if (maxVal > 0.0) (base - (base - top) * (v / maxVal)).toFloat() else base
                canvas.drawCircle(cx, cy.coerceIn(top, base), r, paint)
            }
        }

        paint.style = Paint.Style.FILL
        paint.color = palette.textSecondary
        paint.textAlign = Paint.Align.CENTER
        paint.textSize = 11f * density
        paint.typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        val step = maxOf(1, Math.ceil(n / 6.0).toInt())
        var i = 0
        while (i < n) {
            val cx = left + slot * i + slot / 2f
            canvas.drawText(labels.optString(i), cx, base + 18f * density, paint)
            i += step
        }
    }
}
