package com.corbin.pocketagent

import android.app.KeyguardManager
import android.app.Activity
import android.content.Intent
import android.net.Uri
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
    private var connTeamsPending: ConnectorOut? = null
    private var connTeamsClientId: String = ""
    private var connTeamsPolling: Boolean = false
    private var connSlackWsText: String = ""
    private var connSlackTokText: String = ""
    private var connXKeyText: String = ""
    private var connXSecretText: String = ""
    private var connXAccessText: String = ""
    private var connXAccessSecretText: String = ""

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
        val cardIds = listOf(R.id.settingsCardBuiltin, R.id.settingsCardModels, R.id.settingsCardCustom, R.id.settingsCardHands, R.id.settingsCardLock, R.id.settingsCardMemory, R.id.settingsCardSync, R.id.settingsCardLaptop, R.id.settingsCardEmail, R.id.settingsCardMyDetails, R.id.settingsCardPaymentCard, R.id.settingsCardMarketplace, R.id.settingsCardAbout)
        for (id in cardIds) {
            findViewById<android.view.View>(id).background = Ui.cardBackground(d, p.cardTop, p.cardBottom, p.cardStroke, 18f)
        }
        val iconIds = listOf(R.id.settingsIconBuiltin, R.id.settingsIconModels, R.id.settingsIconCustom, R.id.settingsIconHands, R.id.settingsIconLock, R.id.settingsIconMemory, R.id.settingsIconSync, R.id.settingsIconLaptop, R.id.settingsIconEmail)
        for (id in iconIds) {
            val iv = findViewById<android.widget.ImageView>(id)
            iv.imageTintList = android.content.res.ColorStateList.valueOf(p.accentTop)
        }
        val titleIds = listOf(R.id.settingsTitleBuiltin, R.id.settingsTitleModels, R.id.settingsTitleCustom, R.id.settingsTitleHands, R.id.settingsTitleLock, R.id.settingsTitleMemory, R.id.settingsTitleSync, R.id.settingsTitleLaptop, R.id.settingsTitleEmail, R.id.settingsTitleMyDetails, R.id.settingsTitlePaymentCard, R.id.settingsTitleMarketplace, R.id.settingsTitleAbout)
        for (id in titleIds) findViewById<TextView>(id).setTextColor(p.textPrimary)
        val modelsStatus = findViewById<TextView>(R.id.modelsStatus)
        modelsStatus.setTextColor(p.textSecondary)
        modelsStatus.text = if (mode == Mode.ABLITERATED) "Models: off" else "Status, test models and recent calls"
        findViewById<android.view.View>(R.id.settingsCardModels).setOnClickListener {
            startActivity(Intent(this, ModelsActivity::class.java).putExtra("mode", mode.name))
        }
        val labelIds = listOf(R.id.settingsLabelUrl, R.id.settingsLabelKey, R.id.settingsLabelModel, R.id.settingsHelpMemory, R.id.lockHelp, R.id.syncStatus, R.id.laptopControlStatus, R.id.emailStatus, R.id.settingsSubMyDetails, R.id.settingsSubPaymentCard, R.id.settingsSubMarketplace, R.id.settingsUpdateState)
        for (id in labelIds) findViewById<TextView>(id).setTextColor(if (id == R.id.settingsHelpMemory || id == R.id.lockHelp || id == R.id.syncStatus || id == R.id.laptopControlStatus || id == R.id.emailStatus || id == R.id.settingsSubMyDetails || id == R.id.settingsSubPaymentCard || id == R.id.settingsSubMarketplace || id == R.id.settingsUpdateState) p.textSecondary else p.textPrimary)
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
        val marketCard = findViewById<android.view.View>(R.id.settingsCardMarketplace)
        val marketSub = findViewById<TextView>(R.id.settingsSubMarketplace)
        if (mode == Mode.ABLITERATED) {
            marketSub.text = "Marketplace: off in Abliterated mode. Packs are not saved or imported."
            marketCard.alpha = 0.5f
            marketCard.isEnabled = false
            marketCard.setOnClickListener { }
        } else {
            marketCard.setOnClickListener {
                startActivity(Intent(this, MarketplaceActivity::class.java).putExtra("mode", mode.name))
            }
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
        addConnectionsSection(findViewById<ScrollView>(R.id.settingsRoot), mode, p, d)

        // Piece 71b: one plain update state line and a manual check in Settings > About.
        refreshUpdateStateLine()
        val checkUpdateButton = findViewById<Button>(R.id.settingsCheckUpdateButton)
        Ui.primaryButton(checkUpdateButton, p, d, 12f)
        checkUpdateButton.setOnClickListener {
            checkUpdateButton.isEnabled = false
            val stateLine = findViewById<TextView>(R.id.settingsUpdateState)
            stateLine.text = "Checking for updates..."
            lifecycleScope.launch {
                val started = System.currentTimeMillis()
                UpdatePrefs.setLastCheck(this@SettingsActivity, started)
                val result = withContext(Dispatchers.IO) { Updater.checkForUpdate(BuildConfig.VERSION_NAME) }
                when (result) {
                    is Updater.Check.Available -> {
                        UpdatePrefs.setLatestVersion(this@SettingsActivity, result.release.version)
                        UpdatePrefs.setLastCheckError(this@SettingsActivity, "")
                        if (UpdateRules.isSkipped(result.release.version, UpdatePrefs.skipped(this@SettingsActivity))) {
                            Toast.makeText(this@SettingsActivity, "Rook ${result.release.version} was skipped. A newer version will still show.", Toast.LENGTH_SHORT).show()
                        } else {
                            if (UpdateRules.isFailedVersion(result.release.version, UpdatePrefs.failedVersion(this@SettingsActivity))) {
                                UpdatePrefs.setFailedNoticeShown(this@SettingsActivity, false)
                            }
                            UpdatePrefs.setManualCheckPending(this@SettingsActivity, true)
                            Toast.makeText(this@SettingsActivity, "Rook ${result.release.version} is ready. Go back to Rook to see the card.", Toast.LENGTH_LONG).show()
                        }
                    }
                    is Updater.Check.None -> {
                        UpdatePrefs.setLatestVersion(this@SettingsActivity, BuildConfig.VERSION_NAME)
                        UpdatePrefs.setLastCheckError(this@SettingsActivity, "")
                        val failed = UpdatePrefs.failedVersion(this@SettingsActivity)
                        if (failed.isNotEmpty() && !Updater.isNewer(failed, BuildConfig.VERSION_NAME)) UpdatePrefs.clearFailed(this@SettingsActivity)
                        Toast.makeText(this@SettingsActivity, "Rook ${BuildConfig.VERSION_NAME} is up to date.", Toast.LENGTH_SHORT).show()
                    }
                    is Updater.Check.Failed -> {
                        UpdatePrefs.setLastCheckError(this@SettingsActivity, result.error)
                        Toast.makeText(this@SettingsActivity, result.error, Toast.LENGTH_LONG).show()
                    }
                }
                if (!isFinishing && !isDestroyed) {
                    refreshUpdateStateLine()
                    checkUpdateButton.isEnabled = true
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        try { refreshUpdateStateLine() } catch (e: Exception) { }
    }

    private fun refreshUpdateStateLine() {
        val tv = findViewById<TextView>(R.id.settingsUpdateState) ?: return
        val current = BuildConfig.VERSION_NAME
        val latest = UpdatePrefs.latestVersion(this)
        val last = UpdatePrefs.lastCheck(this)
        val failed = if (UpdatePrefs.failedVersion(this).isNotBlank()) UpdatePrefs.failedError(this) else UpdatePrefs.lastCheckError(this)
        tv.text = UpdateRules.aboutLine(current, latest, last, failed)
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
    /** Piece 70: Connections - Slack, Microsoft Teams and X with connected state, Test and Disconnect. */
    private fun addConnectionsSection(scroll: ScrollView, mode: Mode, p: Palette, d: Float) {
        val parent = scroll.getChildAt(0) as? LinearLayout ?: return
        ConnectionsRuntime.init(this)
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding((16 * d).toInt(), (16 * d).toInt(), (16 * d).toInt(), (16 * d).toInt())
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = (12 * d).toInt() }
            background = Ui.cardBackground(d, p.cardTop, p.cardBottom, p.cardStroke, 18f)
            id = View.generateViewId()
            tag = "connectionsSettingsCard"
        }
        renderConnectionsCard(card, mode, p, d)
        val aboutIdx = parent.indexOfChild(findViewById<TextView>(R.id.aboutText))
        if (aboutIdx >= 0) parent.addView(card, aboutIdx) else parent.addView(card)
    }

    private fun connLabel(text: String, p: Palette, d: Float, bold: Boolean = false): TextView = TextView(this).apply {
        this.text = text
        textSize = 14f
        setTextColor(if (bold) p.textPrimary else p.textSecondary)
        if (bold) setTypeface(null, android.graphics.Typeface.BOLD)
        setPadding(0, (6 * d).toInt(), 0, 0)
    }

    private fun connInput(hint: String, value: String, password: Boolean, p: Palette): EditText = EditText(this).apply {
        this.hint = hint
        setText(value)
        setTextColor(p.textPrimary)
        setHintTextColor(p.textSecondary)
        if (password) inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD
    }

    private fun connButton(text: String, primary: Boolean, p: Palette, d: Float, onClick: () -> Unit): Button = Button(this).apply {
        this.text = text
        isAllCaps = false
        textSize = 12f
        if (primary) Ui.primaryButton(this, p, d, 12f) else Ui.quietButton(this, p, d, 12f)
        setOnClickListener { onClick() }
    }

    private fun renderConnectionsCard(card: LinearLayout, mode: Mode, p: Palette, d: Float) {
        card.removeAllViews()
        card.addView(TextView(this).apply { text = "Connections"; textSize = 17f; setTypeface(null, android.graphics.Typeface.BOLD); setTextColor(p.textPrimary) })
        if (mode == Mode.ABLITERATED) {
            card.addView(connLabel(ConnectionRules.ABL_OFF, p, d, false).apply { setTextColor(p.textPrimary) })
            card.addView(connLabel(ConnectionRules.ABL_BODY, p, d, false))
            return
        }
        val svc = ConnectionsRuntime.service()
        val state = svc.state(mode)
        card.addView(connLabel("Connect your own Slack workspace, Microsoft Teams and X account. Reads work right away. Every send or post shows the exact message and waits for your tap on the approval card. Keys stay encrypted on this phone and are never shown again.", p, d))
        fun rerender() { renderConnectionsCard(card, mode, p, d) }
        fun setLine(tv: TextView, text: String, ok: Boolean) { tv.text = text; tv.setTextColor(if (ok) p.textOnCard else p.errorText) }

        // Slack
        card.addView(connLabel("Slack", p, d, true).apply { textSize = 16f; setTextColor(p.textPrimary) })
        val sl = state.optJSONObject("slack") ?: org.json.JSONObject()
        val slackOn = sl.optBoolean("connected", false)
        val slackStatus = connLabel(if (slackOn) "Connected to ${sl.optString("workspace", "your Slack workspace")} (token ${sl.optString("hint")})." else ConnectionRules.SLACK_MISSING, p, d, false)
        slackStatus.setTextColor(if (slackOn) p.textOnCard else p.errorText)
        card.addView(slackStatus)
        if (!slackOn) {
            val ws = connInput("Workspace name", connSlackWsText, false, p)
            val tok = connInput("Slack bot token (starts with xoxb-)", connSlackTokText, true, p)
            card.addView(connLabel("Workspace name", p, d)); card.addView(ws)
            card.addView(connLabel("Slack bot token", p, d)); card.addView(tok)
            val line = connLabel("", p, d)
            card.addView(connButton("Save Slack", true, p, d) {
                connSlackWsText = ws.text.toString(); connSlackTokText = tok.text.toString()
                line.text = "Checking the Slack token..."
                line.setTextColor(p.textSecondary)
                lifecycleScope.launch {
                    val r = withContext(Dispatchers.IO) { svc.saveSlack(mode, connSlackTokText, connSlackWsText) }
                    if (r.ok) { connSlackTokText = ""; Toast.makeText(this@SettingsActivity, r.line, Toast.LENGTH_LONG).show(); rerender() }
                    else setLine(line, r.line, false)
                }
            }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
            card.addView(line)
        } else {
            val line = connLabel("", p, d)
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            row.addView(connButton("Test", false, p, d) {
                line.text = "Checking Slack..."
                lifecycleScope.launch {
                    val r = withContext(Dispatchers.IO) { svc.test(mode, "slack") }
                    setLine(line, r.line, r.ok)
                }
            }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
            row.addView(connButton("Disconnect", false, p, d) {
                lifecycleScope.launch {
                    val r = withContext(Dispatchers.IO) { svc.disconnect(mode, "slack") }
                    Toast.makeText(this@SettingsActivity, r.line, Toast.LENGTH_SHORT).show(); rerender()
                }
            }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = (6 * d).toInt() })
            card.addView(row); card.addView(line)
        }

        // Microsoft Teams
        card.addView(connLabel("Microsoft Teams", p, d, true).apply { textSize = 16f; setTextColor(p.textPrimary) })
        val tm = state.optJSONObject("teams") ?: org.json.JSONObject()
        val teamsOn = tm.optBoolean("connected", false)
        val clientIdSaved = tm.optString("clientId")
        if (connTeamsClientId.isBlank()) connTeamsClientId = clientIdSaved
        card.addView(connLabel(if (teamsOn) "Connected as ${tm.optString("account", "your Microsoft account")}." else if (connTeamsPending != null) "Waiting for you to finish Microsoft sign-in." else if (clientIdSaved.isNotBlank()) ConnectionRules.TEAMS_MISSING else ConnectionRules.TEAMS_CLIENT_MISSING, p, d, false).apply { setTextColor(if (teamsOn) p.textOnCard else p.errorText) })
        if (!teamsOn) {
            val cid = connInput("Application (client) ID from your Microsoft app", connTeamsClientId, false, p)
            card.addView(connLabel("Microsoft app client ID", p, d)); card.addView(cid)
            val line = connLabel("", p, d); card.addView(line)
            val pending = connTeamsPending
            if (pending != null) {
                val info = pending.data ?: org.json.JSONObject()
                val code = info.optString("userCode")
                val uri = info.optString("verificationUri", "https://microsoft.com/devicelogin")
                val signCard = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    setPadding((12 * d).toInt(), (10 * d).toInt(), (12 * d).toInt(), (10 * d).toInt())
                    background = Ui.cardBackground(d, p.cardTop, p.cardBottom, p.accentTop, 14f)
                }
                signCard.addView(connLabel("Microsoft sign-in", p, d, true).apply { setTextColor(p.textPrimary) })
                signCard.addView(connLabel("Open Microsoft sign-in in your browser and enter this code:", p, d))
                signCard.addView(TextView(this).apply { text = code; textSize = 26f; setTypeface(null, android.graphics.Typeface.BOLD); letterSpacing = 0.12f; setTextColor(p.textPrimary); setPadding(0, (8 * d).toInt(), 0, (8 * d).toInt()) })
                val srow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
                srow.addView(connButton("Open Microsoft sign-in", true, p, d) { openConnUrl(uri) }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
                srow.addView(connButton("I finished signing in", false, p, d) {
                    line.text = "Finishing Microsoft sign-in..."
                    lifecycleScope.launch {
                        val r = withContext(Dispatchers.IO) { svc.teamsDevicePoll(mode, connTeamsClientId, info.optString("deviceCode")) }
                        if (r.ok) { connTeamsPending = null; Toast.makeText(this@SettingsActivity, r.line, Toast.LENGTH_LONG).show(); rerender() }
                        else if (r.pending) { line.text = r.line; line.setTextColor(p.textSecondary) }
                        else { setLine(line, r.line, false); if (r.line.contains("expired", true) || r.line.contains("cancelled", true)) { connTeamsPending = null; rerender() } }
                    }
                }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = (6 * d).toInt() })
                signCard.addView(srow)
                signCard.addView(connLabel(uri, p, d))
                card.addView(signCard)
                if (!connTeamsPolling) {
                    connTeamsPolling = true
                    lifecycleScope.launch {
                        try {
                            while (connTeamsPending != null && !isFinishing && !isDestroyed) {
                                kotlinx.coroutines.delay(5000L)
                                val cur = connTeamsPending ?: break
                                val curInfo = cur.data ?: org.json.JSONObject()
                                val r = withContext(Dispatchers.IO) { svc.teamsDevicePoll(mode, connTeamsClientId, curInfo.optString("deviceCode")) }
                                if (r.ok) { connTeamsPending = null; Toast.makeText(this@SettingsActivity, r.line, Toast.LENGTH_LONG).show(); rerender(); break }
                                if (!r.pending && (r.line.contains("expired", true) || r.line.contains("cancelled", true))) { connTeamsPending = null; rerender(); break }
                            }
                        } finally { connTeamsPolling = false }
                    }
                }
            }
            card.addView(connButton("Connect Teams", true, p, d) {
                val id = cid.text.toString().trim()
                if (id.isBlank() && clientIdSaved.isBlank()) { setLine(line, ConnectionRules.TEAMS_CLIENT_MISSING, false); return@connButton }
                connTeamsClientId = id
                line.text = "Starting Microsoft sign-in..."
                lifecycleScope.launch {
                    val r = withContext(Dispatchers.IO) { svc.teamsDeviceStart(mode, id) }
                    if (r.ok) { connTeamsPending = r; openConnUrl(r.data?.optString("verificationUri").orEmpty().ifBlank { "https://microsoft.com/devicelogin" }); rerender() }
                    else setLine(line, r.line, false)
                }
            }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
            card.addView(connLabel("Teams uses the documented Microsoft sign-in device code flow and Microsoft Graph. Tap Connect Teams, open Microsoft sign-in, enter the code and approve the listed permissions. Rook never sees your Microsoft password.", p, d))
        } else {
            val line = connLabel("", p, d)
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            row.addView(connButton("Test", false, p, d) {
                line.text = "Checking Teams..."
                lifecycleScope.launch {
                    val r = withContext(Dispatchers.IO) { svc.test(mode, "teams") }
                    setLine(line, r.line, r.ok)
                }
            }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
            row.addView(connButton("Disconnect", false, p, d) {
                lifecycleScope.launch {
                    val r = withContext(Dispatchers.IO) { svc.disconnect(mode, "teams") }
                    Toast.makeText(this@SettingsActivity, r.line, Toast.LENGTH_SHORT).show(); rerender()
                }
            }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = (6 * d).toInt() })
            card.addView(row); card.addView(line)
        }

        // X
        card.addView(connLabel("X", p, d, true).apply { textSize = 16f; setTextColor(p.textPrimary) })
        val xx = state.optJSONObject("x") ?: org.json.JSONObject()
        val xOn = xx.optBoolean("connected", false)
        card.addView(connLabel(if (xOn) "Connected as @${xx.optString("handle", "your X account")} (access token ${xx.optString("hint")})." else ConnectionRules.X_MISSING, p, d, false).apply { setTextColor(if (xOn) p.textOnCard else p.errorText) })
        if (!xOn) {
            val k = connInput("Consumer key from your X app", connXKeyText, true, p)
            val sec = connInput("Consumer secret from your X app", connXSecretText, true, p)
            val at = connInput("Access token from your X app (Read and Write)", connXAccessText, true, p)
            val asec = connInput("Access token secret from your X app", connXAccessSecretText, true, p)
            card.addView(connLabel("X API key", p, d)); card.addView(k)
            card.addView(connLabel("X API secret", p, d)); card.addView(sec)
            card.addView(connLabel("X access token", p, d)); card.addView(at)
            card.addView(connLabel("X access token secret", p, d)); card.addView(asec)
            val line = connLabel("", p, d); card.addView(line)
            card.addView(connButton("Save X", true, p, d) {
                connXKeyText = k.text.toString(); connXSecretText = sec.text.toString(); connXAccessText = at.text.toString(); connXAccessSecretText = asec.text.toString()
                line.text = "Checking X..."
                lifecycleScope.launch {
                    val r = withContext(Dispatchers.IO) { svc.saveX(mode, connXKeyText, connXSecretText, connXAccessText, connXAccessSecretText) }
                    if (r.ok) { connXKeyText = ""; connXSecretText = ""; connXAccessText = ""; connXAccessSecretText = ""; Toast.makeText(this@SettingsActivity, r.line, Toast.LENGTH_LONG).show(); rerender() }
                    else setLine(line, r.line, false)
                }
            }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
            card.addView(connLabel("X uses the documented API v2 with OAuth 1.0a user context. A post or reply shows the exact text and character count first. If your X app only has Read permission, Rook says plainly that X did not allow posting.", p, d))
        } else {
            val line = connLabel("", p, d)
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            row.addView(connButton("Test", false, p, d) {
                line.text = "Checking X..."
                lifecycleScope.launch {
                    val r = withContext(Dispatchers.IO) { svc.test(mode, "x") }
                    setLine(line, r.line, r.ok)
                }
            }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
            row.addView(connButton("Disconnect", false, p, d) {
                lifecycleScope.launch {
                    val r = withContext(Dispatchers.IO) { svc.disconnect(mode, "x") }
                    Toast.makeText(this@SettingsActivity, r.line, Toast.LENGTH_SHORT).show(); rerender()
                }
            }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = (6 * d).toInt() })
            card.addView(row); card.addView(line)
        }
    }

    private fun openConnUrl(uri: String) {
        if (uri.isBlank()) return
        try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(uri))) }
        catch (e: Exception) { Toast.makeText(this, "Open $uri in your browser.", Toast.LENGTH_LONG).show() }
    }
}
