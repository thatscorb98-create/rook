package com.corbin.pocketagent

import android.app.AlertDialog
import android.content.Intent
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
 * Models screen (pieces 38 and 39): provider health, custom providers, a real Test models run,
 * and the last 20 calls. Abliterated shows "Models: off" and records nothing.
 * No prompt text and no keys are shown.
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
        val addButton = findViewById<Button>(R.id.modelsAddProviderButton)
        Ui.quietButton(addButton, p, d, 12f)
        addButton.setTextColor(p.textPrimary)
        addButton.setOnClickListener {
            startActivity(Intent(this, ProviderFormActivity::class.java))
        }
        findViewById<TextView>(R.id.modelsRecentTitle).setTextColor(p.textPrimary)
        findViewById<TextView>(R.id.modelsRecentNote).setTextColor(p.textSecondary)

        if (mode == Mode.ABLITERATED) {
            off.visibility = View.VISIBLE
            offNote.visibility = View.VISIBLE
            summary.visibility = View.GONE
            testButton.visibility = View.GONE
            addButton.visibility = View.GONE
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

    private fun statusColor(status: HealthStatus, p: Palette, enabled: Boolean = true): Int {
        if (!enabled) return p.textSecondary
        return when (status) {
            HealthStatus.WORKING -> p.successText
            HealthStatus.BUSY -> p.warningText
            HealthStatus.OUT_OF_QUOTA -> p.errorText
            HealthStatus.NOT_CHECKED -> p.textSecondary
        }
    }

    private fun refresh() {
        val p = Palettes.forMode(mode)
        val d = resources.displayMetrics.density
        val now = System.currentTimeMillis()
        val builtins = BuiltInKeys.builtinNormalEndpoints()
        val db = MemoryDb(this)
        val store = ProviderStore(db)
        val botRows = try { db.bots() } catch (e: Exception) { emptyList() }
        val rows = try { store.providers() } catch (e: Exception) { emptyList() }
        val saved = CustomProviders.savedOrder(this)
        val fullOrder = ProviderOrderRules.effective(saved, builtins, rows)
        val eps = CustomProviders.withCustom(false, builtins, rows, saved) { store.endpoint(it) }
        val cooling = ModelHealth.cooldownKeys(ModelTracking.NORMAL, now)
        val order = FallbackRules.order(null, eps, cooling)
        val summary = findViewById<TextView>(R.id.modelsSummary)
        val usageText = "Bots and their models:\n" + BotModelRules.usageLines(botRows, eps, false).joinToString("\n")
        if (eps.isEmpty()) {
            summary.text = "This build has no built-in model key, so there are no providers to show.\n\n$usageText"
        } else {
            summary.text = "Next try order: " + order.joinToString(" → ") { it.displayName } +
                ".\nA provider in cooldown goes to the back for 5 minutes. It is never removed.\n\n$usageText"
        }

        val providers = findViewById<LinearLayout>(R.id.modelsProviders)
        providers.removeAllViews()
        val builtinByKey = builtins.associateBy { ProviderOrderRules.builtinKey(it) }
        val rowByKey = rows.associateBy { ProviderOrderRules.customKey(it.id) }
        for (k in fullOrder) {
            val ep = builtinByKey[k]
            if (ep != null) {
                providers.addView(builtinCard(ep, now, p, d, BotModelRules.botsUsing(botRows, ep)))
                continue
            }
            val row = rowByKey[k] ?: continue
            val usageEp = Endpoint("custom:${row.id}", row.name, row.baseUrl, "", row.model, supportsImages = false)
            providers.addView(customCard(row, store, fullOrder, now, p, d, db, BotModelRules.botsUsing(botRows, usageEp)))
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

    private fun newCard(p: Palette, d: Float): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = Ui.cardBackground(d, p.cardTop, p.cardBottom, p.cardStroke, 18f)
            setPadding((14 * d).toInt(), (12 * d).toInt(), (14 * d).toInt(), (12 * d).toInt())
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = (10 * d).toInt()
            }
        }

    private fun header(name: String, label: String, dotColor: Int, p: Palette, d: Float): LinearLayout {
        val head = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        head.addView(TextView(this).apply {
            text = "●"
            textSize = 18f
            setTextColor(dotColor)
        })
        head.addView(TextView(this).apply {
            text = name
            textSize = 17f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(p.textPrimary)
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginStart = (8 * d).toInt()
            }
        })
        head.addView(TextView(this).apply {
            text = label
            textSize = 13f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(dotColor)
        })
        return head
    }

    private fun healthLines(card: LinearLayout, h: ProviderHealth, now: Long, p: Palette, d: Float, enabled: Boolean) {
        card.addView(line("Last answer: ${lastAnswerText(h.lastOkAt, now)}", 13f, p.textPrimary, d, 5))
        val avg = if (h.successCount > 0) latencyText(ProviderHealthRules.avgLatencyMs(h)) else "—"
        card.addView(line("Average latency: $avg", 13f, p.textPrimary, d, 2))
        card.addView(line("Failed today: ${ProviderHealthRules.failsToday(h, now)}", 13f, p.textPrimary, d, 2))
        if (enabled && h.cooldownUntil > now) {
            val mins = ((h.cooldownUntil - now + 59_999L) / 60_000L).coerceAtLeast(1L)
            card.addView(line("Cooling down: $mins min left", 13f, p.warningText, d, 4))
        }
    }

    private fun builtinCard(ep: Endpoint, now: Long, p: Palette, d: Float, usedBy: List<String> = emptyList()): LinearLayout {
        val h = ModelHealth.health(ep, ModelTracking.NORMAL)
        val status = ProviderHealthRules.status(h, now)
        val card = newCard(p, d)
        card.addView(header(ep.displayName, status.label, statusColor(status, p), p, d))
        card.addView(line("Model: ${ep.model}", 12f, p.textSecondary, d, 4))
        card.addView(line("Used by bots: " + (usedBy.joinToString(", ").ifBlank { "No bots" }), 12.5f, p.textPrimary, d, 4))
        healthLines(card, h, now, p, d, enabled = true)
        val test = testResults[FallbackRules.key(ep)]
        if (test != null) {
            val ok = test.startsWith("Answered")
            card.addView(line("Test: $test", 13f, if (ok) p.successText else p.errorText, d, 6))
        }
        return card
    }

    private fun customCard(row: CustomProvider, store: ProviderStore, fullOrder: List<String>, now: Long, p: Palette, d: Float, db: MemoryDb, usedBy: List<String> = emptyList()): LinearLayout {
        val enabled = row.enabled
        val ep = if (enabled) store.endpoint(row) else null
        val healthEp = ep ?: Endpoint("custom:${row.id}", row.name, row.baseUrl, "", row.model, supportsImages = false)
        val h = ModelHealth.health(healthEp, ModelTracking.NORMAL)
        val status = if (enabled) ProviderHealthRules.status(h, now) else HealthStatus.NOT_CHECKED
        val card = newCard(p, d)
        card.addView(header(row.name, if (enabled) status.label else "Off", statusColor(status, p, enabled), p, d))
        card.addView(line("Custom provider", 12f, p.textSecondary, d, 4))
        card.addView(line("Model: ${row.model}", 12f, p.textSecondary, d, 2))
        card.addView(line("Base URL: ${row.baseUrl}", 12f, p.textSecondary, d, 2))
        card.addView(line("Key: ${store.maskedKey(row)}", 12f, p.textSecondary, d, 2))
        card.addView(line("Used by bots: " + (usedBy.joinToString(", ").ifBlank { "No bots" }), 12.5f, p.textPrimary, d, 4))
        healthLines(card, h, now, p, d, enabled)
        if (enabled) {
            val test = testResults[FallbackRules.key(healthEp)]
            if (test != null) {
                val ok = test.startsWith("Answered")
                card.addView(line("Test: $test", 13f, if (ok) p.successText else p.errorText, d, 6))
            }
        }

        val key = ProviderOrderRules.customKey(row.id)
        val controls1 = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                topMargin = (8 * d).toInt()
            }
        }
        val toggle = smallButton(if (enabled) "Turn off" else "Turn on", p, d)
        toggle.setOnClickListener {
            store.setEnabled(row.id, !row.enabled, System.currentTimeMillis())
            refresh()
        }
        controls1.addView(toggle)
        val up = smallButton("Up", p, d)
        up.isEnabled = fullOrder.indexOf(key) > 0
        up.alpha = if (up.isEnabled) 1f else 0.45f
        up.setOnClickListener {
            CustomProviders.move(this, BuiltInKeys.builtinNormalEndpoints(), store.providers(), key, -1)
            refresh()
        }
        controls1.addView(up)
        val down = smallButton("Down", p, d)
        down.isEnabled = fullOrder.indexOf(key) in 0 until fullOrder.lastIndex
        down.alpha = if (down.isEnabled) 1f else 0.45f
        down.setOnClickListener {
            CustomProviders.move(this, BuiltInKeys.builtinNormalEndpoints(), store.providers(), key, 1)
            refresh()
        }
        controls1.addView(down)
        card.addView(controls1)

        val controls2 = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                topMargin = (6 * d).toInt()
            }
        }
        val edit = smallButton("Edit", p, d)
        edit.setOnClickListener {
            startActivity(Intent(this, ProviderFormActivity::class.java).putExtra("provider_id", row.id))
        }
        controls2.addView(edit)
        val del = smallButton("Delete", p, d)
        del.setTextColor(p.errorText)
        del.setOnClickListener {
            AlertDialog.Builder(this)
                .setTitle("Delete ${row.name}?")
                .setMessage("Rook stops using this provider and its saved key. Bots that use it now use the shared chain. Past recent calls stay in the list.")
                .setPositiveButton("Delete") { _, _ ->
                    store.delete(row.id)
                    db.clearBotsUsingModel("custom:${row.id}")
                    SyncHooks.saved()
                    refresh()
                }
                .setNegativeButton("Cancel", null)
                .show()
        }
        controls2.addView(del)
        card.addView(controls2)
        return card
    }

    private fun smallButton(text: String, p: Palette, d: Float): Button =
        Button(this).apply {
            this.text = text
            isAllCaps = false
            textSize = 12f
            minHeight = 0
            minimumHeight = (36 * d).toInt()
            setPadding((6 * d).toInt(), 0, (6 * d).toInt(), 0)
            Ui.quietButton(this, p, d, 10f)
            setTextColor(p.textPrimary)
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = (6 * d).toInt()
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
