package com.corbin.pocketagent

import android.content.Intent
import android.content.res.ColorStateList
import androidx.activity.result.contract.ActivityResultContracts
import android.graphics.Color
import android.graphics.Typeface
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.CheckBox
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.TextView
import android.widget.Toast

/** Piece 44: one Settings hub on the phone, plus one screen per area. */
class OptionsActivity : RookScreen("Settings") {
    private lateinit var areaKey: String

    override fun onCreateScreen() {
        areaKey = intent.getStringExtra("area").orEmpty()
        renderHub()
    }

    override fun renderNow() {
        renderHub()
    }

    private fun renderHub() {
        column.removeAllViews()
        val area = OptionsMap.area(areaKey)
        if (areaKey.isNotBlank() && area != null) {
            setScreenTitle(area.title)
            column.addView(label(area.subtitle, 14f, palette.textSecondary))
            if (mode == Mode.ABLITERATED && areaKey == OptionsMap.AREA_APPROVALS) {
                statusCard(ApprovalInboxRules.OFF_LINE)
                column.addView(label(ApprovalInboxRules.OFF_BODY, 14f, palette.textSecondary).apply { layoutParams = gapTop(8) })
            }
            val waiting = if (mode == Mode.NORMAL) try {
                ApprovalInboxController(MemoryDb(this), incognito = { false }).waiting().size
            } catch (e: Exception) { 0 } else 0
            for (row in OptionsMap.rows(areaKey)) {
                if (row.target == OptionsMap.TARGET_APPROVAL_INBOX && waiting > 0) {
                    rowCard(row.copy(title = row.title + ApprovalInboxRules.badgeSuffix(waiting)))
                } else rowCard(row)
            }
            return
        }
        val waitingAll = if (mode == Mode.NORMAL) try { ApprovalInboxController(MemoryDb(this), incognito = { false }).waiting().size } catch (e: Exception) { 0 } else 0
        // No area: the whole-app Settings hub. All seven things, plus app settings.
        setScreenTitle("Settings")
        column.addView(label("Everything in one place. Pick an area. All bot options live in that bot's own settings page.", 14f, palette.textSecondary))
        column.addView(sectionTitle("Areas"))
        for (a in OptionsMap.AREAS) {
            if (a.key == OptionsMap.AREA_SETTINGS) continue
            val open = View.OnClickListener {
                if (a.key == OptionsMap.AREA_CHAT) {
                    openChat()
                } else {
                    startActivity(Intent(this, OptionsActivity::class.java).putExtra("mode", mode.name).putExtra("area", a.key))
                }
            }
            val badge = if (a.key == OptionsMap.AREA_APPROVALS && waitingAll > 0) ApprovalInboxRules.badgeSuffix(waitingAll) else ""
            simpleCard(a.title + badge, a.subtitle, open)
        }
        column.addView(sectionTitle("Settings"))
        for (row in OptionsMap.SETTINGS_ROWS) rowCard(row)
    }

    private fun sectionTitle(text: String): TextView =
        label(text, 15f, palette.textPrimary, true).apply {
            layoutParams = gapTop(18)
        }

    private fun rowCard(row: OptionRow) {
        val c = simpleRow(row.title, row.subtitle) { openTarget(row.target) }
        c.contentDescription = row.title
        c.tag = row.key
        column.addView(c)
    }

    private fun simpleCard(title: String, subtitle: String, onClick: View.OnClickListener) {
        column.addView(simpleRow(title, subtitle, onClick))
    }

    private fun simpleRow(title: String, subtitle: String, onClick: View.OnClickListener): LinearLayout {
        val c = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = Ui.cardBackground(d, palette.cardTop, palette.cardBottom, palette.cardStroke, 20f)
            Ui.elevate(this, d, 2.5f, palette.glow)
            setPadding(dp(14), dp(12), dp(12), dp(12))
            isClickable = true
            setOnClickListener(onClick)
            layoutParams = gapTop(10)
        }
        val texts = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        texts.addView(label(title, 15f, palette.textPrimary, true))
        texts.addView(label(subtitle, 12.5f, palette.textSecondary).apply { setLineSpacing(2f * d, 1f) })
        c.addView(texts, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        val chev = ImageView(this).apply {
            setImageResource(R.drawable.ic_chevron_right)
            imageTintList = android.content.res.ColorStateList.valueOf(palette.accentTop)
        }
        c.addView(chev, LinearLayout.LayoutParams(dp(22), dp(22)).apply { marginStart = dp(6) })
        return c
    }

    private fun openChat() {
        startActivity(
            Intent(this, MainActivity::class.java)
                .putExtra("mode", mode.name)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        )
        finish()
    }

    private fun launch(target: Class<*>, configure: (Intent) -> Unit = {}) {
        val i = Intent(this, target).putExtra("mode", mode.name)
        configure(i)
        startActivity(i)
    }

    private fun openTarget(target: String) {
        when (target) {
            OptionsMap.TARGET_BOTS -> launch(BotsActivity::class.java)
            OptionsMap.TARGET_NEW_BOT -> launch(BotsActivity::class.java) { it.putExtra("new_bot", true) }
            OptionsMap.TARGET_MEMORY -> launch(MemoryActivity::class.java)
            OptionsMap.TARGET_CHAT -> openChat()
            OptionsMap.TARGET_GROUP_CHATS -> launch(BotsActivity::class.java)
            OptionsMap.TARGET_TEAMS -> launch(TeamsActivity::class.java)
            OptionsMap.TARGET_MODELS -> launch(ModelsActivity::class.java)
            OptionsMap.TARGET_ADD_PROVIDER -> launch(ProviderFormActivity::class.java)
            OptionsMap.TARGET_SETTINGS_AI, OptionsMap.TARGET_SETTINGS_APP, OptionsMap.TARGET_SYNC -> launch(SettingsActivity::class.java)
            OptionsMap.TARGET_MACHINES -> launch(MachinesActivity::class.java)
            OptionsMap.TARGET_VAULT -> launch(VaultActivity::class.java)
            OptionsMap.TARGET_BOOKINGS -> launch(BookingsActivity::class.java)
            OptionsMap.TARGET_PAYMENTS -> launch(PaymentsActivity::class.java)
            OptionsMap.TARGET_MY_DETAILS -> launch(MyDetailsActivity::class.java)
            OptionsMap.TARGET_PAYMENT_CARD -> launch(PaymentCardActivity::class.java)
            OptionsMap.TARGET_MY_EMAIL -> launch(MyEmailActivity::class.java)
            OptionsMap.TARGET_LIBRARY -> launch(LibraryActivity::class.java)
            OptionsMap.TARGET_FILES -> launch(FilesActivity::class.java)
            OptionsMap.TARGET_WORKSHOP -> launch(LrwActivity::class.java)
            OptionsMap.TARGET_DASHBOARD -> launch(DashboardActivity::class.java)
            OptionsMap.TARGET_WEEK -> launch(LrwWeekActivity::class.java)
            OptionsMap.TARGET_REPORT -> launch(LrwReportActivity::class.java)
            OptionsMap.TARGET_LAPTOP -> launch(LaptopActivity::class.java)
            OptionsMap.TARGET_CONNECTORS -> launch(ConnectorsActivity::class.java)
            OptionsMap.TARGET_CLOUD -> launch(CloudActivity::class.java)
            OptionsMap.TARGET_TOOLS -> launch(ToolsActivity::class.java)
            OptionsMap.TARGET_ROUTINES -> launch(RoutineActivity::class.java)
            OptionsMap.TARGET_SCHEDULED -> launch(ScheduledActivity::class.java)
            OptionsMap.TARGET_TRIGGERS -> launch(TriggersActivity::class.java)
            OptionsMap.TARGET_ALARMS -> launch(AlarmsActivity::class.java)
            OptionsMap.TARGET_WORKFLOWS -> launch(WorkflowsActivity::class.java)
            OptionsMap.TARGET_CHECKIN, OptionsMap.TARGET_RULES -> launch(RulesActivity::class.java)
            OptionsMap.TARGET_FOLLOWUPS -> launch(FollowUpsActivity::class.java)
            OptionsMap.TARGET_APPROVAL_INBOX -> launch(ApprovalInboxActivity::class.java)
            OptionsMap.TARGET_TASKS -> launch(TasksActivity::class.java)
            OptionsMap.TARGET_SHARED_PAGES -> launch(SharedPagesActivity::class.java)
            OptionsMap.TARGET_SKILLS -> launch(SkillsActivity::class.java) { it.putExtra("bot_id", BotRules.ROOK_ID) }
            else -> Toast.makeText(this, "Nothing to open here.", Toast.LENGTH_SHORT).show()
        }
    }
}

/** Piece 44: one bot's own settings in one place. */
class BotSettingsActivity : RookScreen("Bot settings") {
    private lateinit var db: MemoryDb
    private var botId: Long = -1L
    private var color: String = "blue"
    private var notifyOn: Boolean = true
    private var leadOn: Boolean = false
    private var modelChoice: String = ""
    private var autoReviewChoice: String = AutoReviewRules.MODE_OFF
    private var followUpAutoSend: Boolean = false
    private var peerOpen: Boolean = true
    private var denyApps: Set<String> = emptySet()
    private var denyVault: Set<String> = emptySet()
    private var denyTools: Set<String> = emptySet()
    private var allowedModelsRestricted: Boolean = false
    private val allowedModelsSelected: MutableSet<String> = mutableSetOf()
    private var allowedProvidersRestricted: Boolean = false
    private val allowedProvidersSelected: MutableSet<String> = mutableSetOf()
    private var permSummary: android.widget.TextView? = null
    private var draftName: String? = null
    private var draftJob: String? = null
    private var draftInstructions: String? = null
    private var nameIn: android.widget.EditText? = null
    private var jobIn: android.widget.EditText? = null
    private var instructionsIn: android.widget.EditText? = null
    private var notifyBox: CheckBox? = null
    private var exportName: String = "bot.rookbot"
    private var pendingShareText: String = ""
    private var pendingShareName: String = ""
    private val exportLauncher = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri -> writeExport(uri) }
    private val shareLauncher = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri -> writeSharePack(uri) }
    private val importLauncher = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> readImport(uri) }
    private var nameInputId: Int = View.generateViewId()
    private var jobInputId: Int = View.generateViewId()
    private var notifyInputId: Int = View.generateViewId()

    override fun onCreateScreen() {
        db = MemoryDb(this)
        botId = intent.getLongExtra("bot_id", -1L)
        val bot = db.bot(botId)
        if (bot != null) {
            color = bot.color
            notifyOn = bot.notify
            leadOn = bot.lead
            modelChoice = bot.model
            autoReviewChoice = AutoReviewRules.normalizeMode(bot.autoReview)
            followUpAutoSend = bot.followUpAutoSend
            peerOpen = bot.peerOpen
            denyApps = BotPermissions.parseDeny(bot.denyApps)
            denyVault = BotPermissions.parseDeny(bot.denyVault)
            denyTools = BotPermissions.parseDeny(bot.denyTools)
            val modelRaw = bot.allowedModels.trim()
            allowedModelsRestricted = modelRaw.isNotEmpty()
            allowedModelsSelected.clear()
            if (allowedModelsRestricted && !modelRaw.equals(BotModelAllowlist.NONE, true)) allowedModelsSelected.addAll(BotModelAllowlist.parse(modelRaw))
            val providerRaw = bot.allowedProviders.trim()
            allowedProvidersRestricted = providerRaw.isNotEmpty()
            allowedProvidersSelected.clear()
            if (allowedProvidersRestricted && !providerRaw.equals(BotModelAllowlist.NONE, true)) allowedProvidersSelected.addAll(BotModelAllowlist.parse(providerRaw))
            draftInstructions = bot.instructions
        }
        renderBotSettings()
    }

    private fun writeExport(uri: android.net.Uri?) {
        if (uri == null) return
        val bot = db.bot(botId) ?: return
        message = try {
            contentResolver.openOutputStream(uri)?.bufferedWriter()?.use { it.write(BotTemplates.exportJson(bot)) }
            BotTemplates.exportLine(bot.name, exportName)
        } catch (e: Exception) { "Could not write that file." }
        renderBotSettings()
    }

    private fun writeSharePack(uri: android.net.Uri?) {
        if (uri == null) return
        message = try {
            contentResolver.openOutputStream(uri)?.bufferedWriter()?.use { it.write(pendingShareText) }
            MarketplaceStore(this).recordShared("bot", pendingShareName, MarketplaceRules.exportFileName(pendingShareName), 1, uri.toString())
            "Saved ${MarketplaceRules.exportFileName(pendingShareName)}. ${MarketplaceRules.NO_LINK_LINE} ${MarketplaceRules.NO_SECRETS_LINE}"
        } catch (e: Exception) { "Could not write that pack." }
        pendingShareText = ""
        renderBotSettings()
    }

    private fun shareBotPack(bot: Bot) {
        val res = MarketplaceRules.buildBotPack(bot, db.skills(bot.id), db.routines().filter { it.botId == bot.id })
        if (!res.ok) { message = res.error; renderBotSettings(); return }
        pendingShareText = res.text
        pendingShareName = bot.name
        shareLauncher.launch(res.fileName)
    }

    private fun readImport(uri: android.net.Uri?) {
        if (uri == null) return
        val text = try {
            contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }.orEmpty()
        } catch (e: Exception) { "" }
        val res = BotTemplates.importBot(text, db.bots(), System.currentTimeMillis())
        val b = res.bot
        if (b == null) {
            message = res.error
        } else {
            db.addBot(b.name, b.job, b.color, System.currentTimeMillis(), b.notify, b.model, b.denyApps, b.denyVault, b.denyTools, b.instructions, b.paused, b.autoReview, b.followUpAutoSend, b.peerOpen)
            db.ensureLead()
            SyncHooks.saved()
            message = BotTemplates.importedLine(b)
        }
        renderBotSettings()
    }

    override fun onResume() {
        super.onResume()
        if (created) renderBotSettings()
    }

    override fun renderNow() {
        renderBotSettings()
    }

    private fun captureDraft() {
        nameIn?.text?.toString()?.let { draftName = it }
        jobIn?.text?.toString()?.let { draftJob = it }
        instructionsIn?.text?.toString()?.let { draftInstructions = it }
        notifyBox?.isChecked?.let { notifyOn = it }
    }

    private fun renderBotSettings() {
        column.removeAllViews()
        statusCard(message)
        val bot = db.bot(botId)
        if (mode == Mode.ABLITERATED) {
            column.addView(label("Bot settings are off in Abliterated mode.", 16f, palette.textPrimary, true))
            column.addView(label("Bots, memory and skills are off here. Switch to Normal to change a bot.", 14f, palette.textSecondary).apply { layoutParams = gapTop(6) })
            column.addView(label(BotModelRules.ABLITERATED_LINE, 14f, palette.textSecondary).apply { layoutParams = gapTop(8) })
            column.addView(label(BotModelAllowlist.ABLITERATED_LINE, 14f, palette.textSecondary).apply { layoutParams = gapTop(2) })
            column.addView(label(AlwaysAllowRules.ABL_OFF, 14f, palette.textSecondary).apply { layoutParams = gapTop(6) })
            column.addView(label(AlwaysAllowRules.ABL_OFF_BODY, 13f, palette.textSecondary).apply { layoutParams = gapTop(2) })
            column.addView(label(BotPermissions.ABLITERATED_APPS, 14f, palette.textSecondary).apply { layoutParams = gapTop(4) })
            column.addView(label(BotPermissions.ABLITERATED_VAULT, 14f, palette.textSecondary).apply { layoutParams = gapTop(2) })
            column.addView(label(BotPermissions.ABLITERATED_TOOLS, 14f, palette.textSecondary).apply { layoutParams = gapTop(2) })
            return
        }
        if (bot == null) {
            column.addView(label("That bot no longer exists.", 15f, palette.textSecondary))
            return
        }
        setScreenTitle("Bot settings")
        val head = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        val dot = View(this).apply { background = Ui.rounded(d, BotColors.of(bot.color), null, 0f, 12f) }
        head.addView(dot, LinearLayout.LayoutParams(dp(14), dp(14)))
        val title = label(bot.name, 20f, palette.textPrimary, true)
        title.setPadding(dp(8), 0, 0, 0)
        head.addView(title, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        if (bot.lead) head.addView(BotUi.chip(this, palette, "Lead", true))
        column.addView(head)
        if (bot.job.isNotBlank()) column.addView(label(bot.job, 13.5f, palette.textSecondary).apply { layoutParams = gapTop(4) })

        // Piece 73: one options screen per bot, split into clear sections.
        val sectionChips = listOf("Model" to "Pick the model, name, colour and instructions.", "Apps" to "Choose which connected apps this bot may use.", "Skills" to "Saved step-by-step skills this bot can reuse.", "Routines" to "Schedules, triggers, workflows and check-ins.", "Memory" to "Facts and notes this bot remembers.", "Permissions" to "Apps, Vault logins and tools this bot may call.", "Vault" to "Saved logins this bot may read.", "Advanced" to "Auto Review, follow-ups, pause, export and share.")
        val chipRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        for ((title, _) in sectionChips) {
            val chip = BotUi.chip(this, palette, title, false)
            chip.contentDescription = "Jump to $title options"
            chipRow.addView(chip, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = dp(6) })
        }
        val chipScroll = android.widget.HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false; addView(chipRow) }
        column.addView(chipScroll, gapTop(10))
        column.addView(label("Model — Pick the model, name, colour and instructions.", 14f, palette.textSecondary).apply { layoutParams = gapTop(14) })

        // One place for this bot's own fields: instructions, look, lead and notify.
        val edit = card()
        edit.addView(label("Instructions", 16f, palette.textPrimary, true))
        nameIn = field("Name", draftName ?: bot.name).apply { id = nameInputId }
        jobIn = field("One-line job", draftJob ?: bot.job).apply { id = jobInputId }
        instructionsIn = field("Instructions (how should this bot work?)", draftInstructions ?: bot.instructions, multiline = true)
        edit.addView(nameIn, gapTop(8))
        edit.addView(jobIn, gapTop(8))
        edit.addView(label("Instructions", 13f, palette.textSecondary).apply { layoutParams = gapTop(8) })
        edit.addView(instructionsIn, gapTop(4))
        leadOn = bot.lead
        val leadCheck = CheckBox(this).apply {
            text = "Lead bot (opens check-ins and coordinates)"
            isChecked = leadOn
            setTextColor(palette.textPrimary)
            textSize = 14.5f
            setOnCheckedChangeListener { _, checked -> leadOn = checked }
        }
        edit.addView(leadCheck, gapTop(6))
        edit.addView(label("Colour", 13f, palette.textSecondary).apply { layoutParams = gapTop(8) })
        val colorRow = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        for (chunk in BotColors.keys.chunked(3)) {
            val line = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            for (k in chunk) {
                val chip = BotUi.chip(this@BotSettingsActivity, palette, BotColors.label(k), color == k)
                chip.setOnClickListener {
                    captureDraft()
                    color = k
                    renderBotSettings()
                }
                line.addView(chip, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(4) })
            }
            colorRow.addView(line, gapTop(4))
        }
        edit.addView(colorRow, gapTop(4))
        notifyBox = CheckBox(this).apply {
            id = notifyInputId
            text = "Notify me"
            isChecked = notifyOn
            setTextColor(palette.textPrimary)
            textSize = 14.5f
            setOnCheckedChangeListener { _, checked -> notifyOn = checked }
        }
        edit.addView(notifyBox, gapTop(6))
        edit.addView(label("When off, results, questions and approval requests from this bot do not post a notification. The chat still shows them.", 12f, palette.textSecondary).apply { layoutParams = gapTop(2) })

        // Piece 45: this bot's own model choice. Blank means the shared chain.
        val sharedModelEndpoints = BuiltInKeys.normalEndpoints()
        val missingModel = modelChoice.isNotBlank() && !BotModelRules.available(sharedModelEndpoints, modelChoice)
        edit.addView(label("Model", 16f, palette.textPrimary, true).apply { layoutParams = gapTop(14) })
        val modelGroup = RadioGroup(this).apply {
            orientation = RadioGroup.VERTICAL
            layoutParams = gapTop(4)
        }
        fun modelRadio(value: String, text: String) {
            val checked = if (value.isEmpty()) (modelChoice.isBlank() || missingModel)
                else (!missingModel && BotModelRules.keyOfChoice(modelChoice) == BotModelRules.keyOfChoice(value))
            val rb = RadioButton(this).apply {
                id = View.generateViewId()
                this.text = text
                textSize = 14.5f
                setTextColor(palette.textPrimary)
                isChecked = checked
                buttonTintList = ColorStateList.valueOf(palette.accentTop)
                setOnCheckedChangeListener { _, on -> if (on) modelChoice = value }
            }
            modelGroup.addView(rb)
        }
        modelRadio("", BotModelRules.SHARED_LABEL)
        for (ep in sharedModelEndpoints) modelRadio(BotModelRules.key(ep), BotModelRules.optionLabel(ep))
        edit.addView(modelGroup)
        edit.addView(label(BotModelRules.HELP, 12f, palette.textSecondary).apply { layoutParams = gapTop(2) })
        if (missingModel) edit.addView(label(BotModelRules.MISSING_LINE, 12.5f, palette.warningText).apply { layoutParams = gapTop(4) })

        // Piece 80: per-bot model allowlist, with the global fallback stated plainly.
        val modelKeys = sharedModelEndpoints.map { BotModelAllowlist.modelKey(it) }
        val droppedModelKeys = if (bot.allowedModels.trim().equals(BotModelAllowlist.NONE, true)) emptyList()
            else BotModelAllowlist.parse(bot.allowedModels).filter { it !in modelKeys }
        val providerOptions = BotModelAllowlist.providerOptions(sharedModelEndpoints)
        val providerKeys = providerOptions.map { it.first }
        val droppedProviderKeys = if (bot.allowedProviders.trim().equals(BotModelAllowlist.NONE, true)) emptyList()
            else BotModelAllowlist.parse(bot.allowedProviders).filter { it !in providerKeys }
        edit.addView(label(BotModelAllowlist.TITLE, 16f, palette.textPrimary, true).apply { layoutParams = gapTop(14) })
        val modelFallbackLine = label(
            if (!allowedModelsRestricted) BotModelAllowlist.GLOBAL_LINE else BotModelAllowlist.HELP,
            12.5f, palette.textSecondary
        ).apply { layoutParams = gapTop(2); setLineSpacing(2f * d, 1f) }
        edit.addView(modelFallbackLine)
        if (droppedModelKeys.isNotEmpty()) {
            edit.addView(label(BotModelAllowlist.DROPPED_MODEL_NOTE, 12.5f, palette.warningText).apply { layoutParams = gapTop(4) })
        }
        val modelChecks = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; layoutParams = gapTop(4) }
        for (ep in sharedModelEndpoints) {
            val k = BotModelAllowlist.modelKey(ep)
            val cb = CheckBox(this).apply {
                text = BotModelRules.optionLabel(ep)
                textSize = 14f
                setTextColor(palette.textPrimary)
                buttonTintList = ColorStateList.valueOf(palette.accentTop)
                isChecked = allowedModelsRestricted && k in allowedModelsSelected
                tag = "allow_model_$k"
                setOnCheckedChangeListener { _, on ->
                    captureDraft()
                    allowedModelsRestricted = true
                    if (on) allowedModelsSelected.add(k) else allowedModelsSelected.remove(k)
                    renderBotSettings()
                }
            }
            modelChecks.addView(cb)
        }
        edit.addView(modelChecks)
        val modelButtons = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; layoutParams = gapTop(4) }
        fun modelBtn(text: String, tagName: String, onClick: () -> Unit) {
            val b = Button(this).apply {
                this.text = text
                textSize = 12.5f
                isAllCaps = false
                tag = tagName
                Ui.quietButton(this, palette, d, 10f)
                setOnClickListener { captureDraft(); onClick(); renderBotSettings() }
            }
            modelButtons.addView(b, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(4) })
        }
        modelBtn("Select all", "allow_models_select_all") { allowedModelsRestricted = true; allowedModelsSelected.clear(); allowedModelsSelected.addAll(modelKeys) }
        modelBtn("None", "allow_models_none") { allowedModelsRestricted = true; allowedModelsSelected.clear() }
        modelBtn("Use global list", "allow_models_global") { allowedModelsRestricted = false; allowedModelsSelected.clear() }
        edit.addView(modelButtons)
        if (allowedModelsRestricted && allowedModelsSelected.isEmpty()) {
            edit.addView(label(BotModelAllowlist.NO_MODELS_WARNING, 12.5f, palette.warningText).apply { layoutParams = gapTop(4) })
        }

        edit.addView(label(BotModelAllowlist.PROVIDER_TITLE, 16f, palette.textPrimary, true).apply { layoutParams = gapTop(14) })
        edit.addView(label(
            if (!allowedProvidersRestricted) BotModelAllowlist.PROVIDER_GLOBAL_LINE else BotModelAllowlist.PROVIDER_HELP,
            12.5f, palette.textSecondary
        ).apply { layoutParams = gapTop(2); setLineSpacing(2f * d, 1f) })
        if (droppedProviderKeys.isNotEmpty()) {
            edit.addView(label(BotModelAllowlist.DROPPED_PROVIDER_NOTE, 12.5f, palette.warningText).apply { layoutParams = gapTop(4) })
        }
        val providerChecks = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; layoutParams = gapTop(4) }
        for ((k, title) in providerOptions) {
            val cb = CheckBox(this).apply {
                text = title
                textSize = 14f
                setTextColor(palette.textPrimary)
                buttonTintList = ColorStateList.valueOf(palette.accentTop)
                isChecked = allowedProvidersRestricted && k in allowedProvidersSelected
                tag = "allow_provider_$k"
                setOnCheckedChangeListener { _, on ->
                    captureDraft()
                    allowedProvidersRestricted = true
                    if (on) allowedProvidersSelected.add(k) else allowedProvidersSelected.remove(k)
                    renderBotSettings()
                }
            }
            providerChecks.addView(cb)
        }
        edit.addView(providerChecks)
        val providerButtons = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; layoutParams = gapTop(4) }
        fun providerBtn(text: String, tagName: String, onClick: () -> Unit) {
            val b = Button(this).apply {
                this.text = text
                textSize = 12.5f
                isAllCaps = false
                tag = tagName
                Ui.quietButton(this, palette, d, 10f)
                setOnClickListener { captureDraft(); onClick(); renderBotSettings() }
            }
            providerButtons.addView(b, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dp(4) })
        }
        providerBtn("Select all", "allow_providers_select_all") { allowedProvidersRestricted = true; allowedProvidersSelected.clear(); allowedProvidersSelected.addAll(providerKeys) }
        providerBtn("None", "allow_providers_none") { allowedProvidersRestricted = true; allowedProvidersSelected.clear() }
        providerBtn("Use all providers", "allow_providers_global") { allowedProvidersRestricted = false; allowedProvidersSelected.clear() }
        edit.addView(providerButtons)
        if (allowedProvidersRestricted && allowedProvidersSelected.isEmpty()) {
            edit.addView(label(BotModelAllowlist.NO_PROVIDERS_WARNING, 12.5f, palette.warningText).apply { layoutParams = gapTop(4) })
        }

        val save = button("Save bot")
        save.setOnClickListener {
            closeKeyboard()
            val name = nameIn?.text?.toString().orEmpty().trim()
            val job = jobIn?.text?.toString().orEmpty().trim()
            val err = BotRules.validate(name, job, db.bots(), bot.id)
            if (err != null) {
                message = err
            } else {
                val chosenModel = if (modelChoice.isNotBlank() && !BotModelRules.available(sharedModelEndpoints, modelChoice)) "" else modelChoice
                val instructions = instructionsIn?.text?.toString().orEmpty().trim()
                if (instructions.length > BotTemplates.MAX_INSTRUCTIONS) {
                    captureDraft()
                    message = "Keep the instructions to ${BotTemplates.MAX_INSTRUCTIONS} letters or less."
                } else {
                    val chosenModels = when {
                        !allowedModelsRestricted -> ""
                        allowedModelsSelected.isEmpty() -> BotModelAllowlist.NONE
                        else -> BotModelAllowlist.encode(allowedModelsSelected.filter { it in modelKeys })
                    }
                    val chosenProviders = when {
                        !allowedProvidersRestricted -> ""
                        allowedProvidersSelected.isEmpty() -> BotModelAllowlist.NONE
                        else -> BotModelAllowlist.encode(allowedProvidersSelected.filter { it in providerKeys })
                    }
                    db.updateBot(
                        bot.id, name, job, color, notifyBox?.isChecked ?: true, model = chosenModel,
                        denyApps = BotPermissions.encodeDeny(denyApps),
                        denyVault = BotPermissions.encodeDeny(denyVault),
                        denyTools = BotPermissions.encodeDeny(denyTools),
                        instructions = instructions,
                        autoReview = autoReviewChoice,
                        followUpAutoSend = followUpAutoSend,
                        peerOpen = peerOpen,
                        allowedModels = chosenModels,
                        allowedProviders = chosenProviders
                    )
                    allowedModelsSelected.clear()
                    if (chosenModels.isNotEmpty() && chosenModels != BotModelAllowlist.NONE) allowedModelsSelected.addAll(BotModelAllowlist.parse(chosenModels))
                    allowedModelsRestricted = chosenModels.isNotEmpty()
                    allowedProvidersSelected.clear()
                    if (chosenProviders.isNotEmpty() && chosenProviders != BotModelAllowlist.NONE) allowedProvidersSelected.addAll(BotModelAllowlist.parse(chosenProviders))
                    allowedProvidersRestricted = chosenProviders.isNotEmpty()
                    modelChoice = chosenModel
                    if (leadOn) db.setLead(bot.id) else db.ensureLead()
                    SyncHooks.saved()
                    draftName = null; draftJob = null; draftInstructions = null
                    message = "Saved $name."
                }
            }
            renderBotSettings()
        }
        edit.addView(save, gapTop(12))
        addCard(edit)

        // Piece 49: per-bot Auto Review. Off by default; reviewer fails closed.
        val review = card()
        review.tag = "bot_auto_review"
        review.addView(label(AutoReviewRules.REVIEW_TITLE, 16f, palette.textPrimary, true))
        val reviewGroup = RadioGroup(this).apply {
            orientation = RadioGroup.VERTICAL
            tag = "bot_auto_review_group"
        }
        val modeOff = AutoReviewRules.MODE_OFF
        val modeOn = AutoReviewRules.MODE_REVIEWER
        val offBtn = RadioButton(this).apply {
            id = View.generateViewId()
            text = AutoReviewRules.REVIEW_OPTION_OFF
            textSize = 14.5f
            setTextColor(palette.textPrimary)
            isChecked = autoReviewChoice == modeOff
            tag = "bot_auto_review_off"
            setOnCheckedChangeListener { _, on -> if (on) autoReviewChoice = modeOff }
        }
        val onBtn = RadioButton(this).apply {
            id = View.generateViewId()
            text = AutoReviewRules.REVIEW_OPTION_ON
            textSize = 14.5f
            setTextColor(palette.textPrimary)
            isChecked = autoReviewChoice == modeOn
            tag = "bot_auto_review_on"
            setOnCheckedChangeListener { _, on -> if (on) autoReviewChoice = modeOn }
        }
        reviewGroup.addView(offBtn)
        reviewGroup.addView(onBtn)
        review.addView(reviewGroup, gapTop(4))
        val reviewHelp = label(if (autoReviewChoice == modeOn) AutoReviewRules.REVIEW_ON_HELP else AutoReviewRules.REVIEW_OFF_HELP, 12.5f, palette.textSecondary).apply {
            setLineSpacing(2f * d, 1f)
            tag = "bot_auto_review_help"
        }
        review.addView(reviewHelp, gapTop(4))
        review.addView(label(AutoReviewRules.REVIEW_SOURCE_HELP, 12f, palette.textSecondary).apply { setLineSpacing(2f * d, 1f) }, gapTop(6))
        review.addView(label("Saved when you tap Save bot above.", 12f, palette.textSecondary).apply { layoutParams = gapTop(4) })
        addCard(review)

        // Piece 51: per-bot auto-send for LRW follow-ups. Off by default.
        val fu = card()
        fu.tag = "bot_follow_up"
        fu.addView(label("Follow-ups", 16f, palette.textPrimary, true))
        val fuCheck = CheckBox(this).apply {
            text = "Auto-send follow-ups for this bot"
            textSize = 14.5f
            setTextColor(palette.textPrimary)
            isChecked = followUpAutoSend
            tag = "bot_follow_up_auto_send"
            setOnCheckedChangeListener { _, on -> followUpAutoSend = on }
        }
        fu.addView(fuCheck, gapTop(4))
        fu.addView(label("Off by default. When on, due Local Reach Workshop follow-ups for this bot send without another approval. Every other send still asks. Abliterated never sends.", 12.5f, palette.textSecondary).apply { setLineSpacing(2f * d, 1f) }, gapTop(2))
        fu.addView(label("Saved when you tap Save bot above.", 12f, palette.textSecondary).apply { layoutParams = gapTop(4) })
        addCard(fu)

        // Piece 77: per-bot coworker switch. On by default; off keeps this bot out of reach of the others.
        val peer = card()
        peer.tag = "bot_peer_access"
        peer.addView(label(BotPeerRules.OPTION_TITLE, 16f, palette.textPrimary, true))
        val peerCheck = CheckBox(this).apply {
            text = BotPeerRules.OPTION_LABEL
            textSize = 14.5f
            setTextColor(palette.textPrimary)
            isChecked = peerOpen
            tag = "bot_peer_open"
            setOnCheckedChangeListener { _, on -> peerOpen = on }
        }
        peer.addView(peerCheck, gapTop(4))
        peer.addView(label(BotPeerRules.OPTION_HELP, 12.5f, palette.textSecondary).apply { setLineSpacing(2f * d, 1f) }, gapTop(2))
        peer.addView(label("Saved when you tap Save bot above.", 12f, palette.textSecondary).apply { layoutParams = gapTop(4) })
        addCard(peer)

        // Piece 78: this bot's Always allowed rules, in the same style as Coworkers.
        val alwaysCard = card()
        alwaysCard.tag = "bot_always_allowed"
        alwaysCard.addView(label(AlwaysAllowRules.TITLE, 16f, palette.textPrimary, true))
        alwaysCard.addView(label(AlwaysAllowRules.OPTIONS_HELP, 12.5f, palette.textSecondary).apply { setLineSpacing(2f * d, 1f) }, gapTop(2))
        val alwaysRules = AlwaysAllowRules.parse(db.alwaysAllowRaw(bot.id))
        if (alwaysRules.isEmpty()) {
            alwaysCard.addView(label(AlwaysAllowRules.EMPTY_LINE, 13f, palette.textSecondary).apply { tag = "always_empty" }, gapTop(8))
        } else {
            for (rule in alwaysRules) {
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    layoutParams = gapTop(8)
                }
                val line = label(AlwaysAllowRules.optionsLine(bot.name, rule), 13.5f, palette.textOnCard).apply {
                    tag = "always_line_${rule.key}"
                }
                row.addView(line, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                val rm = button(AlwaysAllowRules.REMOVE, false).apply {
                    tag = "always_remove_${rule.key}"
                    textSize = 12.5f
                    minHeight = dp(40)
                    setOnClickListener {
                        captureDraft()
                        db.removeAlwaysAllowRule(bot.id, rule.key)
                        SyncHooks.saved()
                        message = "Removed. ${bot.name} will ask again from the next step."
                        renderBotSettings()
                    }
                }
                row.addView(rm, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(8) })
                alwaysCard.addView(row)
            }
            val clear = button(AlwaysAllowRules.CLEAR_ALL, false).apply {
                tag = "always_clear_all"
                setOnClickListener {
                    captureDraft()
                    db.clearAlwaysAllowRules(bot.id)
                    SyncHooks.saved()
                    message = "Cleared all always-allowed rules for ${bot.name}."
                    renderBotSettings()
                }
            }
            alwaysCard.addView(clear, gapTop(10))
        }
        addCard(alwaysCard)

        // Piece 76: this bot's proactive follow-up list, from real events only.
        val fuList = simpleLink("Open Follow-ups for this bot", "Things this bot left half done, with why, when it started and the next step.", "bot_followups_link") {
            startActivity(Intent(this@BotSettingsActivity, FollowUpsActivity::class.java).putExtra("mode", mode.name).putExtra("bot_id", bot.id))
        }
        addCard(fuList)

        column.addView(label("Routines — Schedules, triggers, workflows and check-ins live in Automations.", 14f, palette.textSecondary).apply { layoutParams = gapTop(16) })
        val routineShortcut = simpleLink("Open Automations", "Alarms, triggers, workflows and the lead check-in in one tap.", "bot_routines") { startActivity(Intent(this@BotSettingsActivity, OptionsActivity::class.java).putExtra("mode", mode.name).putExtra("area", OptionsMap.AREA_AUTOMATIONS)) }
        addCard(routineShortcut)

        column.addView(label("Advanced — Auto Review, follow-ups, pause, export and share.", 14f, palette.textSecondary).apply { layoutParams = gapTop(16) })
        // Piece 48: pause, duplicate and .rookbot export/import on this bot's page.
        val actions = card()
        actions.tag = "bot_actions"
        actions.addView(label("Bot actions", 16f, palette.textPrimary, true))
        if (bot.paused) actions.addView(label(BotPauseRules.CHAT_LINE, 13.5f, palette.warningText).apply { layoutParams = gapTop(4) })
        actions.addView(label(if (bot.paused) BotPauseRules.LINE else "Pause this bot to stop its schedules, triggers, workflows and lead check-ins. Nothing is deleted.", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(2) })
        val pauseBtn = button(if (bot.paused) BotPauseRules.RESUME else BotPauseRules.PAUSE, false)
        pauseBtn.tag = "bot_pause_toggle"
        pauseBtn.setOnClickListener {
            captureDraft()
            val next = !bot.paused
            db.setBotPaused(bot.id, next)
            BotAutomationOps.applyPause(this@BotSettingsActivity, db, bot.id, next)
            SyncHooks.saved()
            message = if (next) BotPauseRules.pauseLine(bot.name) else BotPauseRules.resumeLine(bot.name)
            draftName = null; draftJob = null; draftInstructions = null
            renderBotSettings()
        }
        actions.addView(pauseBtn, gapTop(10))
        val dup = button("Duplicate bot", false)
        dup.tag = "bot_duplicate"
        dup.setOnClickListener {
            captureDraft()
            val copy = BotTemplates.duplicate(bot, db.bots(), System.currentTimeMillis())
            val newId = db.addBot(copy.name, copy.job, copy.color, System.currentTimeMillis(), copy.notify, copy.model, copy.denyApps, copy.denyVault, copy.denyTools, copy.instructions, copy.paused, copy.autoReview, copy.followUpAutoSend, copy.peerOpen, copy.alwaysAllow, copy.allowedModels, copy.allowedProviders)
            SyncHooks.saved()
            draftName = null; draftJob = null; draftInstructions = null
            if (newId > 0) {
                startActivity(Intent(this@BotSettingsActivity, BotSettingsActivity::class.java).putExtra("mode", mode.name).putExtra("bot_id", newId))
                message = "Made ${copy.name}. It has no chats or memory."
            } else message = "Could not duplicate that bot."
            renderBotSettings()
        }
        actions.addView(dup, gapTop(8))
        val shareBtn = button("Share bot", false)
        shareBtn.tag = "bot_share"
        shareBtn.setOnClickListener {
            captureDraft()
            shareBotPack(bot)
        }
        actions.addView(shareBtn, gapTop(8))
        val exportBtn = button("Export bot", false)
        exportBtn.tag = "bot_export"
        exportBtn.setOnClickListener {
            captureDraft()
            exportName = BotTemplates.exportFileName(bot.name)
            exportLauncher.launch(exportName)
        }
        actions.addView(exportBtn, gapTop(8))
        val importBtn = button("Import bot", false)
        importBtn.tag = "bot_import"
        importBtn.setOnClickListener {
            startActivity(Intent(this@BotSettingsActivity, MarketplaceActivity::class.java).putExtra("mode", mode.name).putExtra("import_now", true))
        }
        actions.addView(importBtn, gapTop(8))
        actions.addView(label(BotTemplates.NO_SECRETS_LINE, 12f, palette.textSecondary).apply { layoutParams = gapTop(6) })
        addCard(actions)

        column.addView(label("Permissions — Apps, Vault logins and tools this bot may use. Off means blocked.", 14f, palette.textSecondary).apply { layoutParams = gapTop(16) })
        // Piece 46: per-bot Apps, Vault entries and tool switches.
        val perms = card()
        perms.tag = "bot_permissions"
        perms.addView(label(BotPermissions.TITLE, 16f, palette.textPrimary, true))
        val currentPermSummary = if (denyApps.isEmpty() && denyVault.isEmpty() && denyTools.isEmpty()) BotPermissions.DEFAULT_LINE else BotPermissions.OFF_LINE
        permSummary = label(currentPermSummary, 13.5f, palette.textSecondary).apply { setLineSpacing(2f * d, 1f) }
        perms.addView(permSummary, gapTop(2))
        perms.addView(label(BotPermissions.HELP, 12f, palette.textSecondary).apply { setLineSpacing(2f * d, 1f) }, gapTop(2))

        perms.addView(label(BotPermissions.APPS_TITLE, 14.5f, palette.textPrimary, true).apply { layoutParams = gapTop(12) })
        perms.addView(label(BotPermissions.APPS_HELP, 12f, palette.textSecondary).apply { setLineSpacing(2f * d, 1f) }, gapTop(1))
        for (app in BotPermissions.APPS) {
            val cb = CheckBox(this).apply {
                text = "${app.label} — ${app.help}"
                textSize = 13.5f
                setTextColor(palette.textPrimary)
                isChecked = app.key !in denyApps
                tag = "perm_app_${app.key}"
                setOnCheckedChangeListener { _, on ->
                    denyApps = if (on) denyApps - app.key else denyApps + app.key
                    updatePermSummary()
                }
            }
            perms.addView(cb, gapTop(2))
        }

        perms.addView(label(BotPermissions.VAULT_TITLE, 14.5f, palette.textPrimary, true).apply { layoutParams = gapTop(12) })
        perms.addView(label(BotPermissions.VAULT_HELP, 12f, palette.textSecondary).apply { setLineSpacing(2f * d, 1f) }, gapTop(1))
        val vaultRows = db.vaultRows()
        if (vaultRows.isEmpty()) {
            perms.addView(label(BotPermissions.VAULT_NONE, 13f, palette.textSecondary).apply { layoutParams = gapTop(2) })
        } else {
            for (row in vaultRows) {
                val labelText = row.site + (if (row.username.isNotBlank()) " — ${row.username}" else " — (no username)")
                val cb = CheckBox(this).apply {
                    text = labelText
                    textSize = 13.5f
                    setTextColor(palette.textPrimary)
                    isChecked = row.id.toString() !in denyVault
                    tag = "perm_vault_${row.id}"
                    setOnCheckedChangeListener { _, on ->
                        val key = row.id.toString()
                        denyVault = if (on) denyVault - key else denyVault + key
                        updatePermSummary()
                    }
                }
                perms.addView(cb, gapTop(2))
            }
        }

        perms.addView(label(BotPermissions.TOOLS_TITLE, 14.5f, palette.textPrimary, true).apply { layoutParams = gapTop(12) })
        perms.addView(label(BotPermissions.TOOLS_HELP, 12f, palette.textSecondary).apply { setLineSpacing(2f * d, 1f) }, gapTop(1))
        for (tool in BotPermissions.TOOL_NAMES) {
            val cb = CheckBox(this).apply {
                text = tool
                textSize = 13.5f
                setTextColor(palette.textPrimary)
                isChecked = tool !in denyTools
                tag = "perm_tool_$tool"
                setOnCheckedChangeListener { _, on ->
                    denyTools = if (on) denyTools - tool else denyTools + tool
                    updatePermSummary()
                }
            }
            perms.addView(cb, gapTop(1))
        }
        addCard(perms)

        column.addView(label("Skills and Memory — Saved skills and facts this bot remembers.", 14f, palette.textSecondary).apply { layoutParams = gapTop(16) })
        // Every per-bot link in one list. Two taps from here at most.
        for (row in OptionsMap.botRows(bot.name, bot.lead)) {
            val c = simpleLink(row.title, row.subtitle, row.key)
            c.setOnClickListener {
                if (row.target == OptionsMap.TARGET_BOT_SETTINGS) {
                    nameIn?.requestFocus()
                    message = "Edit the instructions, colour, lead and notify above."
                    renderBotSettings()
                } else if (row.target == OptionsMap.TARGET_BOT_NOTIFY) {
                    notifyBox?.requestFocus()
                } else if (row.target == OptionsMap.TARGET_BOT_PERMISSIONS) {
                    message = "Permissions are on this page: Apps, Vault and Tools above."
                    renderBotSettings()
                } else {
                    openBotTarget(row.target, bot)
                }
            }
            addCard(c)
        }
    }

    private fun simpleLink(title: String, subtitle: String, key: String, onClick: (() -> Unit)? = null): LinearLayout =
        LinearLayout(this).apply {
            if (onClick != null) setOnClickListener { onClick() }
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = Ui.cardBackground(d, palette.cardTop, palette.cardBottom, palette.cardStroke, 20f)
            Ui.elevate(this, d, 2.5f, palette.glow)
            setPadding(dp(14), dp(12), dp(12), dp(12))
            isClickable = true
            contentDescription = title
            tag = key
            val texts = LinearLayout(this@BotSettingsActivity).apply { orientation = LinearLayout.VERTICAL }
            texts.addView(label(title, 15f, palette.textPrimary, true))
            texts.addView(label(subtitle, 12.5f, palette.textSecondary).apply { setLineSpacing(2f * d, 1f) })
            addView(texts, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            val chev = ImageView(this@BotSettingsActivity).apply {
                setImageResource(R.drawable.ic_chevron_right)
                imageTintList = android.content.res.ColorStateList.valueOf(palette.accentTop)
            }
            addView(chev, LinearLayout.LayoutParams(dp(22), dp(22)).apply { marginStart = dp(6) })
        }

    private fun updatePermSummary() {
        permSummary?.text = if (denyApps.isEmpty() && denyVault.isEmpty() && denyTools.isEmpty()) BotPermissions.DEFAULT_LINE else BotPermissions.OFF_LINE
    }

    private fun openBotTarget(target: String, bot: Bot) {
        val i = Intent(this, when (target) {
            OptionsMap.TARGET_MODELS -> ModelsActivity::class.java
            OptionsMap.TARGET_MEMORY -> MemoryActivity::class.java
            OptionsMap.TARGET_SKILLS -> SkillsActivity::class.java
            OptionsMap.TARGET_BOT_LIBRARY -> LibraryActivity::class.java
            OptionsMap.TARGET_BOT_PAGES -> SharedPagesActivity::class.java
            OptionsMap.TARGET_CONNECTORS -> ConnectorsActivity::class.java
            OptionsMap.TARGET_VAULT -> VaultActivity::class.java
            OptionsMap.TARGET_BOT_CHAT -> MainActivity::class.java
            OptionsMap.TARGET_BOT_FOLLOWUPS -> FollowUpsActivity::class.java
            else -> return
        })
        i.putExtra("mode", mode.name)
        when (target) {
            OptionsMap.TARGET_MEMORY, OptionsMap.TARGET_SKILLS, OptionsMap.TARGET_BOT_LIBRARY, OptionsMap.TARGET_BOT_FOLLOWUPS -> i.putExtra("bot_id", bot.id)
            OptionsMap.TARGET_BOT_CHAT -> i.action = "com.corbin.pocketagent.OPEN_BOT"
        }
        if (target == OptionsMap.TARGET_BOT_CHAT) {
            i.putExtra("bot_id", bot.id)
            i.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        startActivity(i)
    }
}
