package com.corbin.pocketagent

import android.graphics.Typeface
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Models screen (piece 38): provider health, a real Test models run, and the last 20 calls.
 * Abliterated mode shows "Models: off" and records nothing. No prompt text and no keys are shown.
 */
class ModelsActivity : AppCompatActivity() {
    private var mode = Mode.NORMAL
    private var testing = false
    private val testResults = mutableMapOf<String, String>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        JobApp.context = applicationContext
        setContentView(R.layout.activity_models)
        mode = when (intent.getStringExtra("mode")) {
            Mode.ABLITERATED.name -> Mode.ABLITERATED
            else -> Mode.NORMAL
        }
        val root = findViewById<ScrollView>(R.id.modelsRoot)
        val p = Palettes.forMode(mode)
        val d = resources.displayMetrics.density
        Ui.applyEdgeToEdge(this, root, root)
        Ui.styleScreen(root, p)
        Ui.iconButton(findViewById<ImageButton>(R.id.modelsBackButton), p, d)
        findViewById<ImageButton>(R.id.modelsBackButton).setOnClickListener { finish() }

        val title = findViewById<TextView>(R.id.modelsTitle)
        title.setTextColor(p.textPrimary)
        val off = findViewById<TextView>(R.id.modelsOff)
        val offNote = findViewById<TextView>(R.id.modelsOffNote)
        off.setTextColor(p.textPrimary)
        offNote.setTextColor(p.textSecondary)
        val summary = findViewById<TextView>(R.id.modelsSummary)
        summary.setTextColor(p.textSecondary)
        val testButton = findViewById<Button>(R.id.modelsTestButton)
        Ui.primaryButton(testButton, p, d, 14f)
        testButton.setTextColor(p.buttonText)
        findViewById<TextView>(R.id.modelsRecentTitle).setTextColor(p.textPrimary)
        findViewById<TextView>(R.id.modelsRecentNote).setTextColor(p.textSecondary)

        if (mode == Mode.ABLITERATED) {
            off.visibility = View.VISIBLE
            offNote.visibility = View.VISIBLE
            summary.visibility = View.GONE
            testButton.visibility = View.GONE
            findViewById<View>(R.id.modelsProviders).visibility = View.GONE
            findViewById<View>(R.id.modelsRecentTitle).visibility = View.GONE
            findViewById<View>(R.id.modelsRecentNote).visibility = View.GONE
            findViewById<View>(R.id.modelsRecent).visibility = View.GONE
            return
        }

        testButton.setOnClickListener { runTests() }
        refresh()
    }

    override fun onResume() {
        super.onResume()
        if (mode == Mode.NORMAL && !testing) refresh()
    }

    private fun refresh() {
        val p = Palettes.forMode(mode)
        val d = resources.displayMetrics.density
        val now = System.currentTimeMillis()
        val eps = BuiltInKeys.normalEndpoints()
        val cooling = ModelHealth.cooldownKeys(ModelTracking.NORMAL, now)
        val order = FallbackRules.order(null, eps, cooling)
        val summary = findViewById<TextView>(R.id.modelsSummary)
        if (eps.isEmpty()) {
            summary.text = "This build has no built-in model key, so there are no providers to show."
        } else {
            summary.text = "Next try order: " + order.joinToString(" → ") { it.displayName } +
                ".\nA provider in cooldown goes to the back for 5 minutes. It is never removed."
        }

        val providers = findViewById<LinearLayout>(R.id.modelsProviders)
        providers.removeAllViews()
        for (ep in eps) {
            val h = ModelHealth.health(ep, ModelTracking.NORMAL)
            val status = ProviderHealthRules.status(h, now)
            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                background = Ui.cardBackground(d, p.cardTop, p.cardBottom, p.cardStroke, 18f)
                setPadding((14 * d).toInt(), (12 * d).toInt(), (14 * d).toInt(), (12 * d).toInt())
            }
            val lp = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
            lp.bottomMargin = (10 * d).toInt()
            card.layoutParams = lp

            val head = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            val dotColor = when (status) {
                HealthStatus.WORKING -> p.successText
                HealthStatus.BUSY -> p.warningText
                HealthStatus.OUT_OF_QUOTA -> p.errorText
                HealthStatus.NOT_CHECKED -> p.textSecondary
            }
            head.addView(TextView(this).apply {
                text = "●"
                textSize = 18f
                setTextColor(dotColor)
            })
            head.addView(TextView(this).apply {
                text = ep.displayName
                textSize = 17f
                setTypeface(typeface, Typeface.BOLD)
                setTextColor(p.textPrimary)
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                    marginStart = (8 * d).toInt()
                }
            })
            head.addView(TextView(this).apply {
                text = status.label
                textSize = 13f
                setTypeface(typeface, Typeface.BOLD)
                setTextColor(dotColor)
            })
            card.addView(head)

            card.addView(line("Model: ${ep.model}", 12f, p.textSecondary, d, 4))
            card.addView(line("Last answer: ${lastAnswerText(h.lastOkAt, now)}", 13f, p.textPrimary, d, 5))
            val avg = if (h.successCount > 0) latencyText(ProviderHealthRules.avgLatencyMs(h)) else "—"
            card.addView(line("Average latency: $avg", 13f, p.textPrimary, d, 2))
            card.addView(line("Failed today: ${ProviderHealthRules.failsToday(h, now)}", 13f, p.textPrimary, d, 2))
            if (h.cooldownUntil > now) {
                val mins = ((h.cooldownUntil - now + 59_999L) / 60_000L).coerceAtLeast(1L)
                card.addView(line("Cooling down: $mins min left", 13f, p.warningText, d, 4))
            }
            val test = testResults[FallbackRules.key(ep)]
            if (test != null) {
                val ok = test.startsWith("Answered")
                card.addView(line("Test: $test", 13f, if (ok) p.successText else p.errorText, d, 6))
            }
            providers.addView(card)
        }

        val recentBox = findViewById<LinearLayout>(R.id.modelsRecent)
        recentBox.removeAllViews()
        val recent = ModelHealth.recent(ModelHealth.MAX_RECENT)
        if (recent.isEmpty()) {
            recentBox.addView(line("No calls yet. Send a message or tap Test models.", 13f, p.textSecondary, d, 4))
            return
        }
        for (c in recent) {
            val row = TextView(this).apply {
                text = "${timeText(c.at)}  ${c.provider}\n${c.purpose} · ${latencyText(c.latencyMs)} · ${c.outcome}"
                textSize = 13f
                setTextColor(p.textPrimary)
                setLineSpacing(2f * d, 1f)
                background = Ui.cardBackground(d, p.cardTop, p.cardBottom, p.cardStroke, 14f)
                setPadding((12 * d).toInt(), (9 * d).toInt(), (12 * d).toInt(), (9 * d).toInt())
            }
            val lp = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
            lp.bottomMargin = (7 * d).toInt()
            row.layoutParams = lp
            recentBox.addView(row)
        }
    }

    private fun line(text: String, size: Float, color: Int, d: Float, topDp: Int): TextView =
        TextView(this).apply {
            this.text = text
            textSize = size
            setTextColor(color)
            setLineSpacing(2f * d, 1f)
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                topMargin = (topDp * d).toInt()
            }
        }

    private fun runTests() {
        if (testing) return
        testing = true
        testResults.clear()
        val button = findViewById<Button>(R.id.modelsTestButton)
        button.isEnabled = false
        button.text = "Testing models..."
        refresh()
        lifecycleScope.launch {
            val eps = BuiltInKeys.normalEndpoints()
            val client = ModelClient()
            withContext(Dispatchers.IO) {
                for (ep in eps) {
                    val started = System.currentTimeMillis()
                    try {
                        ModelCalls.call(
                            client = client,
                            endpoint = ep,
                            system = "You are Rook. Answer with one short word.",
                            messages = listOf(ChatMessage("user", "Reply with one word: ready")),
                            purpose = "Test models",
                            tracking = ModelTracking.NORMAL,
                            timeoutMs = FallbackRules.TEST_TIMEOUT_MS
                        )
                        testResults[FallbackRules.key(ep)] = "Answered in ${latencyText(System.currentTimeMillis() - started)}"
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        testResults[FallbackRules.key(ep)] = ProviderHealthRules.testErrorLine(e.message)
                    }
                }
            }
            testing = false
            if (!isFinishing && !isDestroyed) {
                button.isEnabled = true
                button.text = "Test models"
                refresh()
            }
        }
    }

    private fun lastAnswerText(at: Long, now: Long): String {
        if (at <= 0L) return "never"
        val diff = (now - at).coerceAtLeast(0L)
        return when {
            diff < 60_000L -> "just now"
            diff < 60 * 60_000L -> "${diff / 60_000L} min ago"
            diff < 24 * 60 * 60_000L -> "${diff / (60 * 60_000L)} h ago"
            else -> SimpleDateFormat("MMM d, HH:mm", Locale.US).format(Date(at))
        }
    }

    private fun latencyText(ms: Long): String =
        if (ms < 1000L) "${ms} ms" else String.format(Locale.US, "%.1f s", ms / 1000.0)

    private fun timeText(at: Long): String =
        SimpleDateFormat("HH:mm:ss", Locale.US).format(Date(at))
}
