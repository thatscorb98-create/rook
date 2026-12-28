package com.corbin.pocketagent

import android.app.KeyguardManager
import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.Button
import android.widget.ScrollView
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Settings shows the built-in key status (never the key), stores an optional
 * custom OpenAI-compatible endpoint for Abliterated mode, and opens "What I remember".
 */
class SettingsActivity : AppCompatActivity() {
    private var pendingLockOn: Boolean? = null

    private val lockLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val want = pendingLockOn
        pendingLockOn = null
        if (want != null && result.resultCode == Activity.RESULT_OK) {
            AppLockPrefs.setEnabled(this, want)
            updateLockUi(null)
        } else {
            updateLockUi(
                when (want) {
                    true -> AppLockRules.CANCEL_TURN_ON_LINE
                    false -> AppLockRules.CANCEL_TURN_OFF_LINE
                    else -> null
                }
            )
        }
    }

    /** Shows the saved app-lock state, or one plain message when something just happened. */
    private fun updateLockUi(message: String?) {
        val status = findViewById<TextView>(R.id.lockStatus) ?: return
        val button = findViewById<Button>(R.id.lockButton) ?: return
        val on = AppLockPrefs.enabled(this)
        status.text = message ?: if (on) AppLockRules.ON_LINE else AppLockRules.OFF_LINE
        button.text = if (on) "Turn off" else "Turn on"
        val p = Palettes.NORMAL
        val d = resources.displayMetrics.density
        if (on) Ui.dangerButton(button, p, d, 12f) else Ui.primaryButton(button, p, d, 12f)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_settings)

        val mode = when (intent.getStringExtra("mode")) {
            Mode.ABLITERATED.name -> Mode.ABLITERATED
            else -> Mode.NORMAL
        }
        val root = findViewById<android.view.View>(R.id.settingsRoot)
        val p = Palettes.forMode(mode)
        val d = resources.displayMetrics.density
        Ui.applyEdgeToEdge(this, root, root)
        Ui.styleScreen(root, p)

        Ui.iconButton(findViewById(R.id.settingsBackButton), p, d)
        findViewById<android.view.View>(R.id.settingsBackButton).setOnClickListener { finish() }
        val cardIds = listOf(R.id.settingsCardBuiltin, R.id.settingsCardModels, R.id.settingsCardCustom, R.id.settingsCardHands, R.id.settingsCardLock, R.id.settingsCardMemory, R.id.settingsCardSync, R.id.settingsCardLaptop, R.id.settingsCardEmail, R.id.settingsCardMyDetails, R.id.settingsCardPaymentCard)
        for (id in cardIds) {
            findViewById<android.view.View>(id).background = Ui.cardBackground(d, p.cardTop, p.cardBottom, p.cardStroke, 18f)
        }
        val iconIds = listOf(R.id.settingsIconBuiltin, R.id.settingsIconModels, R.id.settingsIconCustom, R.id.settingsIconHands, R.id.settingsIconLock, R.id.settingsIconMemory, R.id.settingsIconSync, R.id.settingsIconLaptop, R.id.settingsIconEmail)
        for (id in iconIds) {
            val iv = findViewById<android.widget.ImageView>(id)
            iv.imageTintList = android.content.res.ColorStateList.valueOf(p.accentTop)
        }
        val titleIds = listOf(R.id.settingsTitleBuiltin, R.id.settingsTitleModels, R.id.settingsTitleCustom, R.id.settingsTitleHands, R.id.settingsTitleLock, R.id.settingsTitleMemory, R.id.settingsTitleSync, R.id.settingsTitleLaptop, R.id.settingsTitleEmail, R.id.settingsTitleMyDetails, R.id.settingsTitlePaymentCard)
        for (id in titleIds) findViewById<TextView>(id).setTextColor(p.textPrimary)
        val modelsStatus = findViewById<TextView>(R.id.modelsStatus)
        modelsStatus.setTextColor(p.textSecondary)
        modelsStatus.text = if (mode == Mode.ABLITERATED) "Models: off" else "Status, test models and recent calls"
        findViewById<android.view.View>(R.id.settingsCardModels).setOnClickListener {
            startActivity(Intent(this, ModelsActivity::class.java).putExtra("mode", mode.name))
        }
        val labelIds = listOf(R.id.settingsLabelUrl, R.id.settingsLabelKey, R.id.settingsLabelModel, R.id.settingsHelpMemory, R.id.lockHelp, R.id.syncStatus, R.id.laptopControlStatus, R.id.emailStatus, R.id.settingsSubMyDetails, R.id.settingsSubPaymentCard)
        for (id in labelIds) findViewById<TextView>(id).setTextColor(if (id == R.id.settingsHelpMemory || id == R.id.lockHelp || id == R.id.syncStatus || id == R.id.laptopControlStatus || id == R.id.emailStatus || id == R.id.settingsSubMyDetails || id == R.id.settingsSubPaymentCard) p.textSecondary else p.textPrimary)
        val laptopStatus = findViewById<TextView>(R.id.laptopControlStatus)
        val laptopButton = findViewById<Button>(R.id.laptopButton)
        Ui.quietButton(laptopButton, p, d, 12f)
        if (mode == Mode.ABLITERATED) {
            laptopStatus.text = LaptopControlRules.ABLITERATED_LINE
            laptopButton.isEnabled = false
        } else {
            laptopStatus.text = "Send orders to Rook on your Windows laptop. Control is off until you turn it on in desktop Settings."
            laptopButton.isEnabled = true
            laptopButton.setOnClickListener {
                startActivity(Intent(this, LaptopActivity::class.java).putExtra("mode", mode.name))
            }
        }
        val syncStatus = findViewById<TextView>(R.id.syncStatus)
        fun showSyncStatus() {
            syncStatus.text = if (mode == Mode.ABLITERATED) SyncRules.SYNC_OFF_ABLITERATED
            else SyncManager.statusLine(this)
        }
        showSyncStatus()
        OwnEmailRuntime.init(this)
        findViewById<android.view.View>(R.id.settingsCardMyDetails).setOnClickListener {
            startActivity(Intent(this, MyDetailsActivity::class.java).putExtra("mode", mode.name))
        }
        findViewById<android.view.View>(R.id.settingsCardPaymentCard).setOnClickListener {
            startActivity(Intent(this, PaymentCardActivity::class.java).putExtra("mode", mode.name))
        }
        val emailStatus = findViewById<TextView>(R.id.emailStatus)
        val emailCopy = findViewById<Button>(R.id.emailCopyButton)
        Ui.quietButton(emailCopy, p, d, 12f)
        fun showEmail() {
            if (mode == Mode.ABLITERATED) {
                emailStatus.text = OwnEmailRules.ABL_OFF
                emailCopy.visibility = android.view.View.GONE
                return
            }
            val address = OwnEmailRuntime.address()
            if (address.isNotBlank()) {
                emailStatus.text = address
                emailCopy.visibility = android.view.View.VISIBLE
                emailCopy.isEnabled = true
                emailCopy.setOnClickListener {
                    val cm = getSystemService(android.content.ClipboardManager::class.java)
                    cm?.setPrimaryClip(android.content.ClipData.newPlainText("Rook email", address))
                    Toast.makeText(this, "Address copied.", Toast.LENGTH_SHORT).show()
                }
            } else {
                emailStatus.text = "Setting up Rook's address..."
                emailCopy.visibility = android.view.View.GONE
            }
        }
        showEmail()
        if (mode == Mode.NORMAL) {
            lifecycleScope.launch {
                withContext(Dispatchers.IO) {
                    try { OwnEmailRuntime.service().ensureInbox() } catch (e: Exception) { }
                }
                if (!isFinishing && !isDestroyed) showEmail()
            }
        }
        val syncNow = findViewById<Button>(R.id.syncNowButton)
        Ui.quietButton(syncNow, p, d, 12f)
        syncNow.setOnClickListener {
            if (mode == Mode.NORMAL) SyncManager.syncNow {
                if (!isFinishing && !isDestroyed) {
                    showSyncStatus()
                    OwnEmailRuntime.onPulled()
                    showEmail()
                }
            }
        }
        Ui.primaryButton(findViewById(R.id.lockButton), p, d, 12f)

        val builtinStatus = findViewById<TextView>(R.id.builtinStatus)
        builtinStatus.text = BuiltInKeys.statusLine() +
            if (BuiltInKeys.hasAny()) "" else "\nNormal mode will say so on the chat screen."
        findViewById<TextView>(R.id.aboutText).text =
            "Rook ${BuildConfig.VERSION_NAME} \u00B7 package com.corbin.pocketagent\nSame package id, so updates install in place and keep your chats. Built in the cloud by GitHub Actions."
        updateLockUi(null)
        val vaultLockCheck = findViewById<android.widget.CheckBox>(R.id.vaultLockOnClose)
        vaultLockCheck.setTextColor(p.textPrimary)
        vaultLockCheck.isChecked = VaultPrefs.lockOnClose(this)
        vaultLockCheck.setOnCheckedChangeListener { _, on -> VaultPrefs.setLockOnClose(this, on) }
        findViewById<Button>(R.id.lockButton).setOnClickListener {
            val km = getSystemService(KeyguardManager::class.java)
            if (km == null || !AppLockRules.canEnable(km.isDeviceSecure)) {
                // Keep it off when the phone has no lock screen.
                if (AppLockPrefs.enabled(this)) AppLockPrefs.setEnabled(this, false)
                updateLockUi(AppLockRules.NO_LOCK_LINE)
                return@setOnClickListener
            }
            val want = !AppLockPrefs.enabled(this)
            val prompt = try {
                km.createConfirmDeviceCredentialIntent(
                    if (want) "Turn on app lock" else "Turn off app lock",
                    "Use your phone lock screen password"
                )
            } catch (e: Exception) {
                null
            }
            if (prompt == null) {
                updateLockUi(AppLockRules.PROMPT_FAILED_LINE)
                return@setOnClickListener
            }
            pendingLockOn = want
            try {
                lockLauncher.launch(prompt)
            } catch (e: Exception) {
                pendingLockOn = null
                updateLockUi(AppLockRules.PROMPT_FAILED_LINE)
            }
        }

        val baseUrl = findViewById<EditText>(R.id.customBaseUrl)
        val key = findViewById<EditText>(R.id.customKey)
        val model = findViewById<EditText>(R.id.customModel)

        val raw = CustomEndpointStore.raw(this)
        baseUrl.setText(raw.baseUrl)
        key.setText(raw.key)
        model.setText(raw.model)

        findViewById<Button>(R.id.saveButton).setOnClickListener {
            val u = baseUrl.text.toString().trim()
            val k = key.text.toString().trim()
            val m = model.text.toString().trim()
            CustomEndpointStore.save(this, u, k, m)
            val ok = Endpoints.custom(u, k, m) != null
            val msg = if (ok) {
                "Custom endpoint saved. It now overrides the built-in Abliterated model."
            } else {
                "Saved, but incomplete. The built-in Abliterated model stays in use until base URL, key and model are all set."
            }
            Toast.makeText(this, msg, Toast.LENGTH_LONG).show()
            finish()
        }

        findViewById<Button>(R.id.clearCustomButton).setOnClickListener {
            CustomEndpointStore.clear(this)
            Toast.makeText(this, "Custom endpoint cleared. The built-in Abliterated model is used again.", Toast.LENGTH_SHORT).show()
            finish()
        }

        val screenStatus = findViewById<TextView>(R.id.screenControlStatus)
        screenStatus.text = if (PhoneAccessibilityService.isEnabled(this)) {
            "Screen control: ON. Rook can work the phone when you ask for a phone task."
        } else {
            "Screen control: OFF. Rook cannot read the screen or tap for you until you turn it on."
        }
        findViewById<Button>(R.id.screenControlButton).setOnClickListener {
            try {
                startActivity(Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS))
            } catch (e: Exception) {
                Toast.makeText(this, "Could not open Accessibility settings.", Toast.LENGTH_SHORT).show()
            }
        }

        findViewById<Button>(R.id.memoryButton).setOnClickListener {
            startActivity(
                Intent(this, MemoryActivity::class.java)
                    .putExtra("mode", mode.name)
            )
        }
        addVideoSection(findViewById<ScrollView>(R.id.settingsRoot), mode, p, d)
    }

    /** Piece 69: Video provider settings. Same words as desktop. Key encrypted in vault_meta. */
    private fun addVideoSection(scroll: android.widget.ScrollView, mode: Mode, p: Palette, d: Float) {
        val parent = scroll.getChildAt(0) as? LinearLayout ?: return
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding((16 * d).toInt(), (16 * d).toInt(), (16 * d).toInt(), (16 * d).toInt())
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = (12 * d).toInt() }
            background = Ui.cardBackground(d, p.cardTop, p.cardBottom, p.cardStroke, 18f)
            id = View.generateViewId()
            tag = "videoSettingsCard"
        }
        val title = TextView(this).apply { text = "Video"; textSize = 17f; setTypeface(null, android.graphics.Typeface.BOLD); setTextColor(p.textPrimary) }
        card.addView(title)
        val db = MemoryDb(this)
        val store = VideoSettingsStore(db)
        if (mode == Mode.ABLITERATED) {
            val line = TextView(this).apply { text = VideoRules.ABL_OFF; textSize = 14f; setTextColor(p.textPrimary); setPadding(0, (8 * d).toInt(), 0, 0) }
            card.addView(line)
            val body = TextView(this).apply { text = VideoRules.ABL_BODY; textSize = 13f; setTextColor(p.textSecondary); setPadding(0, (4 * d).toInt(), 0, 0) }
            card.addView(body)
        } else {
            val state = store.state(mode)
            val help = TextView(this).apply { text = "Paste a video provider key and pick one supported provider. The key stays encrypted on this phone. If no key is set, a video card says no video provider set up."; textSize = 13f; setTextColor(p.textSecondary); setPadding(0, (4 * d).toInt(), 0, 0) }
            card.addView(help)
            val pRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, (10 * d).toInt(), 0, 0) }
            var picked = state.optString("provider")
            val buttons = mutableListOf<Pair<String, Button>>()
            fun paint() { buttons.forEach { (k, b) -> b.alpha = if (k == picked) 1f else 0.55f } }
            for ((key, label) in VideoRules.providers) {
                val b = Button(this).apply {
                    text = label; isAllCaps = false; textSize = 12f
                    setOnClickListener { picked = key; paint() }
                }
                Ui.quietButton(b, p, d, 10f)
                val lp = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                if (buttons.isNotEmpty()) lp.marginStart = (6 * d).toInt()
                pRow.addView(b, lp)
                buttons.add(key to b)
            }
            paint()
            card.addView(pRow)
            val note = TextView(this).apply { text = VideoRules.providerNote(picked); textSize = 12f; setTextColor(p.textSecondary); setPadding(0, (4 * d).toInt(), 0, 0) }
            card.addView(note)

            val key = EditText(this).apply {
                hint = if (state.optBoolean("hasKey", false)) "Key saved (${state.optString("keyHint")}). Type a new key to replace it." else "Paste the provider key"
                inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD
                setTextColor(p.textPrimary); setHintTextColor(p.textSecondary)
            }
            card.addView(key)
            val base = EditText(this).apply {
                hint = "Base URL (OpenAI-compatible shape only; blank for default)"
                setText(state.optString("baseUrl")); setTextColor(p.textPrimary); setHintTextColor(p.textSecondary)
            }
            card.addView(base)
            val model = EditText(this).apply {
                hint = "Model (optional; blank for default)"
                setText(state.optString("model")); setTextColor(p.textPrimary); setHintTextColor(p.textSecondary)
            }
            card.addView(model)
            val limit = EditText(this).apply {
                hint = "Clips at a time per bot (default 1)"
                inputType = android.text.InputType.TYPE_CLASS_NUMBER
                setText(state.optInt("perBotLimit", 1).toString()); setTextColor(p.textPrimary); setHintTextColor(p.textSecondary)
            }
            card.addView(limit)
            val limitLine = TextView(this).apply { text = state.optString("maxLine") + " · " + state.optString("costLine"); textSize = 12f; setTextColor(p.textSecondary); setPadding(0, (4 * d).toInt(), 0, 0) }
            card.addView(limitLine)
            val limits = TextView(this).apply { text = VideoRules.MAX_LINE + " " + VideoRules.CAP_LINE; textSize = 12f; setTextColor(p.textSecondary); setPadding(0, (2 * d).toInt(), 0, 0) }
            card.addView(limits)
            val status = TextView(this).apply { text = "Current: " + state.optString("line"); textSize = 13f; setTextColor(p.textSecondary); setPadding(0, (8 * d).toInt(), 0, 0) }
            card.addView(status)
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, (8 * d).toInt(), 0, 0) }
            val save = Button(this).apply { text = "Save video settings"; isAllCaps = false }
            Ui.primaryButton(save, p, d, 12f)
            save.setOnClickListener {
                val payload = org.json.JSONObject()
                    .put("provider", picked).put("key", key.text.toString()).put("baseUrl", base.text.toString())
                    .put("model", model.text.toString()).put("perBotLimit", limit.text.toString().toIntOrNull() ?: 1)
                val r = store.save(mode, payload)
                if (r.optBoolean("ok", false)) {
                    Toast.makeText(this, "Video settings saved.", Toast.LENGTH_SHORT).show()
                    status.text = "Current: " + r.optString("line")
                    key.setText("")
                } else { status.text = r.optString("error", "Could not save video settings.") }
            }
            val clear = Button(this).apply { text = "Remove key"; isAllCaps = false }
            Ui.quietButton(clear, p, d, 12f)
            clear.setOnClickListener {
                val payload = org.json.JSONObject().put("provider", picked).put("clearKey", true)
                    .put("baseUrl", base.text.toString()).put("model", model.text.toString()).put("perBotLimit", limit.text.toString().toIntOrNull() ?: 1)
                val r = store.save(mode, payload)
                if (r.optBoolean("ok", false)) { Toast.makeText(this, "Video key removed.", Toast.LENGTH_SHORT).show(); status.text = "Current: " + r.optString("line") }
                else status.text = r.optString("error", "Could not remove the key.")
            }
            row.addView(save, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
            row.addView(clear, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = (6 * d).toInt() })
            card.addView(row)
        }
        // Keep the about line last.
        val aboutIdx = parent.indexOfChild(findViewById<TextView>(R.id.aboutText))
        if (aboutIdx >= 0) parent.addView(card, aboutIdx) else parent.addView(card)
    }
}
