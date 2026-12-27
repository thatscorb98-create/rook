package com.corbin.pocketagent

import android.os.Bundle
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.ImageButton
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.util.Locale

/**
 * Add or edit a custom OpenAI-compatible provider (piece 39).
 * Fields: name, https base URL, model name, API key. Test sends one small real prompt before saving.
 * The key is encrypted before SQLite sees it and is never shown, logged or put in chat.
 */
class ProviderFormActivity : AppCompatActivity() {
    private var editId = -1L
    private var testing = false
    private lateinit var store: ProviderStore
    private lateinit var db: MemoryDb

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        JobApp.context = applicationContext
        setContentView(R.layout.activity_provider_form)
        val root = findViewById<ScrollView>(R.id.providerFormRoot)
        val p = Palettes.NORMAL
        val d = resources.displayMetrics.density
        Ui.applyEdgeToEdge(this, root, root)
        Ui.styleScreen(root, p)
        Ui.iconButton(findViewById<ImageButton>(R.id.providerBackButton), p, d)
        findViewById<ImageButton>(R.id.providerBackButton).setOnClickListener { finish() }

        val title = findViewById<TextView>(R.id.providerFormTitle)
        val help = findViewById<TextView>(R.id.providerFormHelp)
        val name = findViewById<EditText>(R.id.providerName)
        val base = findViewById<EditText>(R.id.providerBaseUrl)
        val model = findViewById<EditText>(R.id.providerModel)
        val key = findViewById<EditText>(R.id.providerKey)
        val keyNote = findViewById<TextView>(R.id.providerKeyNote)
        val testButton = findViewById<Button>(R.id.providerTestButton)
        val saveButton = findViewById<Button>(R.id.providerSaveButton)
        val result = findViewById<TextView>(R.id.providerTestResult)
        title.setTextColor(p.textPrimary)
        help.setTextColor(p.textSecondary)
        keyNote.setTextColor(p.textSecondary)
        result.setTextColor(p.textSecondary)
        val labels = listOf(
            R.id.providerLabelName, R.id.providerLabelBase, R.id.providerLabelModel, R.id.providerLabelKey
        )
        for (id in labels) findViewById<TextView>(id).setTextColor(p.textSecondary)
        val fields = listOf(name, base, model, key)
        for (f in fields) {
            f.setTextColor(p.textPrimary)
            f.setHintTextColor(p.textSecondary)
            f.background = Ui.rounded(d, p.inputFill, p.inputStroke, 1f, 12f)
        }
        Ui.quietButton(testButton, p, d, 12f)
        testButton.setTextColor(p.textPrimary)
        Ui.primaryButton(saveButton, p, d, 12f)
        saveButton.setTextColor(p.buttonText)

        db = MemoryDb(this)
        store = ProviderStore(db)
        editId = intent.getLongExtra("provider_id", -1L)
        val existing = if (editId > 0L) store.provider(editId) else null
        if (existing != null) {
            title.text = "Edit provider"
            name.setText(existing.name)
            base.setText(existing.baseUrl)
            model.setText(existing.model)
            keyNote.text = "Saved key: ${store.maskedKey(existing)}\nLeave the key box blank to keep it, or type a new key to replace it."
            key.hint = "New key (optional)"
        } else {
            editId = -1L
            title.text = "Add provider"
            keyNote.text = "The key is encrypted on this phone with the same Android Keystore key as the Vault. It never goes to chat, steps, logs, the recent list or sync."
            key.hint = "API key"
        }

        fun currentKey(): String {
            val typed = key.text.toString().trim()
            if (editId > 0L && typed.isEmpty()) {
                val row = store.provider(editId)
                return if (row != null) store.keyFor(row).orEmpty() else ""
            }
            return typed
        }

        fun showResult(text: String, ok: Boolean?) {
            result.text = text
            result.setTextColor(
                when (ok) {
                    true -> p.successText
                    false -> p.errorText
                    null -> p.textSecondary
                }
            )
        }

        fun setButtonsEnabled(on: Boolean) {
            testButton.isEnabled = on
            saveButton.isEnabled = on
            testButton.alpha = if (on) 1f else 0.55f
            saveButton.alpha = if (on) 1f else 0.55f
        }

        testButton.setOnClickListener {
            if (testing) return@setOnClickListener
            val n = name.text.toString()
            val u = base.text.toString()
            val m = model.text.toString()
            val k = currentKey()
            val err = ProviderRules.validate(n, u, m, k, editId <= 0L)
            if (err != null) {
                showResult(err, false)
                return@setOnClickListener
            }
            testing = true
            setButtonsEnabled(false)
            testButton.text = "Testing..."
            showResult("Sending one small test prompt...", null)
            lifecycleScope.launch {
                val started = System.currentTimeMillis()
                val outcome = withContext(Dispatchers.IO) {
                    try {
                        val ep = Endpoint("custom:draft", n.trim(), u.trim(), k, m.trim(), supportsImages = false)
                        val reply = withTimeoutOrNull(FallbackRules.TEST_TIMEOUT_MS) {
                            ModelClient().chat(
                                ep,
                                "You are Rook. Answer with one short word.",
                                listOf(ChatMessage("user", "Reply with one word: ready"))
                            )
                        }
                        if (reply == null) "Failed: timed out. Try again later."
                        else "Answered in " + String.format(Locale.US, "%.1f s", (System.currentTimeMillis() - started) / 1000.0)
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        ProviderHealthRules.testErrorLine(e.message)
                    }
                }
                testing = false
                if (isFinishing || isDestroyed) return@launch
                setButtonsEnabled(true)
                testButton.text = "Test"
                showResult(outcome, outcome.startsWith("Answered"))
            }
        }

        saveButton.setOnClickListener {
            if (testing) return@setOnClickListener
            val n = name.text.toString()
            val u = base.text.toString()
            val m = model.text.toString()
            val typed = key.text.toString().trim()
            val existingRow = if (editId > 0L) store.provider(editId) else null
            val k = if (editId > 0L && typed.isEmpty()) existingRow?.let { store.keyFor(it) }.orEmpty() else typed
            val err = ProviderRules.validate(n, u, m, k, editId <= 0L)
            if (err != null) {
                showResult(err, false)
                return@setOnClickListener
            }
            val now = System.currentTimeMillis()
            val ok = if (editId > 0L) {
                store.update(editId, n, u, m, typed.ifBlank { null }, now)
            } else {
                store.add(n, u, m, k, now) > 0L
            }
            if (!ok) {
                showResult("Could not save this provider. Try again.", false)
                return@setOnClickListener
            }
            // A changed custom provider falls back cleanly: bots on it return to the shared chain.
            if (editId > 0L) {
                db.clearBotsUsingModel("custom:$editId")
                SyncHooks.saved()
            }
            finish()
        }
    }

}
