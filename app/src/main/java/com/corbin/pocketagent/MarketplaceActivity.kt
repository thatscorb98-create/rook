package com.corbin.pocketagent

import android.content.Intent
import android.graphics.Typeface
import android.net.Uri
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import org.json.JSONArray
import org.json.JSONObject

/** Piece 71: Marketplace with gallery, shared by me, added by me, team packs and import preview. */
class MarketplaceActivity : RookScreen("Marketplace") {
    private lateinit var db: MemoryDb
    private lateinit var store: MarketplaceStore
    private var preview: PreviewBot? = null
    private var previewBots: List<PackBot> = emptyList()
    private var packText: String = ""
    private var packSettings: JSONObject? = null
    private var pendingTeamText: String = ""
    private var pendingTeamName: String = ""
    private var pendingTeamCount: Int = 0
    private var teamNameDraft: String = ""
    private var teamHandoffDraft: String = ""
    private var teamNameIn: EditText? = null
    private var teamHandoffIn: EditText? = null
    private var teamPick: MutableSet<Long> = mutableSetOf()

    private val importLauncher = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> handleImport(uri) }
    private val shareTeamLauncher = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri -> writeTeamPack(uri) }

    private fun readText(uri: Uri): String = try {
        contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }.orEmpty()
    } catch (e: Exception) { "" }

    private fun handleImport(uri: Uri?) {
        if (uri == null) return
        val text = readText(uri)
        val res = MarketplaceRules.readPack(text, db.bots())
        if (!res.ok) {
            preview = null; previewBots = emptyList(); packText = ""; packSettings = null
            message = res.error
        } else {
            preview = res.preview; previewBots = res.bots; packText = text; packSettings = res.settings
            message = ""
        }
        renderNow()
    }

    private fun writeTeamPack(uri: Uri?) {
        if (uri == null) return
        message = try {
            contentResolver.openOutputStream(uri)?.bufferedWriter()?.use { it.write(pendingTeamText) }
            store.recordShared("team", pendingTeamName, MarketplaceRules.exportFileName(pendingTeamName), pendingTeamCount, uri.toString())
            "Saved team pack ${MarketplaceRules.exportFileName(pendingTeamName)} with $pendingTeamCount bots. ${MarketplaceRules.NO_LINK_LINE} ${MarketplaceRules.NO_SECRETS_LINE}"
        } catch (e: Exception) { "Could not write that team pack." }
        pendingTeamText = ""
        renderNow()
    }

    private fun appendSkills(botId: Long, skills: List<PackSkill>, now: Long) {
        for (s in skills) db.addSkill(botId, s.name, s.whenToUse, s.steps, now)
    }

    private fun appendRoutines(botId: Long, routines: List<PackRoutine>, now: Long) {
        for (r in routines) {
            val existing = db.routines().filter { it.botId == botId }.map { it.name.lowercase() }.toSet()
            var name = r.name
            var n = 2
            while (name.lowercase() in existing) { name = r.name.take(60) + " $n"; n++ }
            db.addRoutine(Routine(
                id = 0L, name = name, what = r.what, trigger = r.trigger, everyMinutes = r.everyMinutes,
                atHour = r.atHour, atMinute = r.atMinute, botId = botId, enabled = r.enabled, filter = r.filter,
                watchUrl = r.watchUrl, watchNeedle = r.watchNeedle, createdAt = now
            ))
        }
    }

    private fun addGallery(g: GalleryBot) {
        val now = System.currentTimeMillis()
        val bot = MarketplaceRules.galleryBot(g, db.bots())
        val id = db.addBot(bot.name, bot.job, bot.color, now, bot.notify, bot.model, bot.denyApps, bot.denyVault, bot.denyTools, bot.instructions, bot.paused, bot.autoReview, bot.followUpAutoSend)
        if (id <= 0) { message = "Could not add ${g.label}."; renderNow(); return }
        appendSkills(id, g.skills, now)
        appendRoutines(id, g.routines, now)
        db.ensureLead()
        SyncHooks.saved()
        store.recordAdded("bot", bot.name, "gallery", listOf(bot.name), now)
        message = "Added ${bot.name} from the gallery."
        renderNow()
    }

    private fun commitPreview() {
        val p = preview ?: return
        val packs = previewBots
        if (packs.isEmpty()) return
        val now = System.currentTimeMillis()
        val names = db.bots().map { it.name }.toMutableList()
        val addedNames = mutableListOf<String>()
        val addedIds = mutableListOf<Long>()
        for (packBot in packs) {
            val target = MarketplaceRules.uniquePackName(packBot.name, names)
            names.add(target)
            val rec = MarketplaceRules.botRecordFromPack(packBot, target)
            val id = db.addBot(rec.name, rec.job, rec.color, now, rec.notify, rec.model, rec.denyApps, rec.denyVault, rec.denyTools, rec.instructions, rec.paused, rec.autoReview, rec.followUpAutoSend)
            if (id <= 0) { message = "Could not add ${rec.name}."; renderNow(); return }
            appendSkills(id, packBot.skills, now)
            appendRoutines(id, packBot.routines, now)
            addedNames.add(rec.name)
            addedIds.add(id)
        }
        db.ensureLead()
        if (p.kind == "team" && addedIds.size >= TeamAdminRules.MIN_BOTS) {
            val members = addedIds.mapNotNull { id -> db.bot(id) }
            val (leadId, rulesJson) = TeamAdminRules.applySettings(packSettings, members)
            val lead = if (leadId in addedIds) leadId else (if (BotRules.ROOK_ID in addedIds) BotRules.ROOK_ID else addedIds.first())
            val existingTeam = db.teams().firstOrNull { it.name.equals(p.name, ignoreCase = true) }
            if (existingTeam != null) db.updateTeam(existingTeam.id, existingTeam.name, addedIds, lead, rulesJson, p.handoff.ifBlank { existingTeam.handoff }, now)
            else db.addTeam(p.name, addedIds, lead, rulesJson, p.handoff, now)
        }
        SyncHooks.saved()
        val recordName = if (p.kind == "team") p.name else addedNames.first()
        store.recordAdded(p.kind, recordName, "pack", addedNames, now)
        message = if (p.kind == "team") "Added team ${p.name}: ${addedNames.joinToString(", ")}." else "Added ${addedNames.joinToString(", ")}."
        preview = null; previewBots = emptyList(); packText = ""; packSettings = null
        renderNow()
    }

    private fun captureTeamForm() {
        teamNameIn?.text?.toString()?.let { teamNameDraft = it }
        teamHandoffIn?.text?.toString()?.let { teamHandoffDraft = it }
    }

    private fun startTeamShare() {
        captureTeamForm()
        val ids = teamPick.toList()
        val members = ids.mapNotNull { id ->
            val b = db.bot(id) ?: return@mapNotNull null
            TeamPackMember(b, db.skills(id), db.routines().filter { it.botId == id })
        }
        val res = MarketplaceRules.buildTeamPack(teamNameDraft, teamHandoffDraft, members)
        if (!res.ok) { message = res.error; renderNow(); return }
        pendingTeamText = res.text
        pendingTeamName = teamNameDraft.trim()
        pendingTeamCount = members.size
        shareTeamLauncher.launch(res.fileName)
    }

    private fun appendPreviewCard(cardList: MutableList<View>, p: PreviewBot) {
        val c = card()
        c.tag = "marketplace_preview"
        c.addView(label(if (p.kind == "team") "Preview team pack: ${p.name}" else "Preview bot: ${p.name}", 16f, palette.textPrimary, true))
        if (p.kind == "team") {
            c.addView(label("Handoff: ${p.handoff}", 14f, palette.textOnCard).apply { layoutParams = gapTop(4) })
            for (b in p.bots) {
                val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
                box.addView(label("${b.name} — ${b.purpose.ifBlank { "No purpose line" }}", 14.5f, palette.textPrimary, true))
                box.addView(label("Tools: ${b.toolsLine}", 12.5f, palette.textSecondary))
                box.addView(label("Skills: ${b.skillNames.joinToString(", ").ifBlank { "No skills" }}", 12.5f, palette.textSecondary))
                if (b.routineNames.isNotEmpty()) box.addView(label("Routines: ${b.routineNames.joinToString(", ")}", 12.5f, palette.textSecondary))
                c.addView(box, gapTop(8))
            }
        } else {
            c.addView(label(p.purpose.ifBlank { "No purpose line" }, 14f, palette.textOnCard).apply { layoutParams = gapTop(4) })
            c.addView(label("Tools: ${p.toolsLine}", 13f, palette.textSecondary).apply { layoutParams = gapTop(4) })
            c.addView(label("Skills: ${p.skillNames.joinToString(", ").ifBlank { "No skills" }}", 13f, palette.textSecondary).apply { layoutParams = gapTop(2) })
            if (p.routineNames.isNotEmpty()) c.addView(label("Routines: ${p.routineNames.joinToString(", ")}", 13f, palette.textSecondary).apply { layoutParams = gapTop(2) })
        }
        c.addView(label("Nothing is added until you tap Add.", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(6) })
        val add = button("Add")
        add.tag = "marketplace_add"
        add.setOnClickListener { commitPreview() }
        val cancel = button("Cancel", false)
        cancel.tag = "marketplace_cancel"
        cancel.setOnClickListener { preview = null; previewBots = emptyList(); packText = ""; message = ""; renderNow() }
        c.addView(buttonRow(add, cancel))
        cardList.add(c)
    }

    override fun onCreateScreen() {
        if (mode == Mode.NORMAL) {
            db = MemoryDb(this)
            store = MarketplaceStore(this)
        }
        val openImport = mode == Mode.NORMAL && intent.getBooleanExtra("import_now", false)
        renderNow()
        if (openImport) importLauncher.launch(arrayOf("application/json", "text/plain", "*/*"))
    }

    override fun onResume() {
        super.onResume()
        if (created && mode == Mode.NORMAL) renderNow()
    }

    override fun renderNow() {
        column.removeAllViews()
        statusCard(message)
        if (mode == Mode.ABLITERATED) {
            val c = card()
            c.tag = "marketplace_off"
            c.addView(label(MarketplaceRules.ABLITERATED_LINE, 17f, palette.textPrimary, true))
            c.addView(label("Abliterated mode never saves or imports packs. Nothing is read or written.", 14f, palette.textSecondary).apply { layoutParams = gapTop(4) })
            addCard(c)
            return
        }
        val bots = db.bots().filter { !it.archived }
        column.addView(label(
            "Share a bot or a team of 2 to 6 bots as one pack file, add a ready bot from the gallery, or import a pack after you check the preview card. ${MarketplaceRules.NO_LINK_LINE} ${MarketplaceRules.NO_SECRETS_LINE}",
            13.5f, palette.textSecondary
        ))

        // Import pack. Nothing is added until Add on the preview card.
        val importCard = card()
        importCard.tag = "marketplace_import_card"
        importCard.addView(label("Import a pack", 16f, palette.textPrimary, true))
        importCard.addView(label("Open a .rookpack or old .rookbot file. You will see a preview card with name, purpose, tools and skills before anything is added.", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(2) })
        val importBtn = button("Import pack", false)
        importBtn.tag = "marketplace_import"
        importBtn.setOnClickListener { importLauncher.launch(arrayOf("application/json", "text/plain", "*/*")) }
        importCard.addView(importBtn, gapTop(8))
        addCard(importCard)
        preview?.let { p ->
            val holder = mutableListOf<View>()
            appendPreviewCard(holder, p)
            for (v in holder) addCard(v)
        }

        // Built-in gallery.
        val galHead = label("Gallery", 18f, palette.textPrimary, true).apply { layoutParams = gapTop(18) }
        column.addView(galHead)
        column.addView(label("Ready bots that ship with Rook. One tap adds the bot and its skills. Names that clash get a number.", 13f, palette.textSecondary))
        for (g in MarketplaceRules.GALLERY) {
            val c = card()
            c.tag = "gallery_${g.key}"
            val head = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
            head.addView(label(g.label, 16f, palette.textPrimary, true), LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            val add = button("Add", false)
            add.tag = "gallery_add_${g.key}"
            add.setOnClickListener { addGallery(g) }
            head.addView(add, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            c.addView(head)
            c.addView(label(g.purpose, 14f, palette.textOnCard).apply { layoutParams = gapTop(3) })
            c.addView(label("Tools: ${MarketplaceRules.toolsLine(g.allowedTools)}", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(4) })
            c.addView(label("Skills: ${g.skills.joinToString(", ") { it.name }}", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(2) })
            if (g.routines.isNotEmpty()) c.addView(label("Routine: ${g.routines.joinToString(", ") { it.name }}", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(2) })
            addCard(c)
        }

        // Share team.
        val teamCard = card()
        teamCard.tag = "marketplace_team_share"
        teamCard.addView(label("Share a team", 16f, palette.textPrimary, true))
        teamCard.addView(label("Pick ${MarketplaceRules.MIN_TEAM} to ${MarketplaceRules.MAX_TEAM} bots. One team pack saves the team name, how they hand off work, and each bot's prompt, tools, skills and routines.", 12.5f, palette.textSecondary).apply { layoutParams = gapTop(2) })
        teamCard.addView(label("Team name", 13f, palette.textSecondary).apply { layoutParams = gapTop(8) })
        teamNameIn = field("For example: Local Reach crew", teamNameDraft)
        teamCard.addView(teamNameIn, gapTop(4))
        teamCard.addView(label("How they hand off work", 13f, palette.textSecondary).apply { layoutParams = gapTop(8) })
        teamHandoffIn = field("For example: Lead finder finds leads, Writer drafts the first note.", teamHandoffDraft, multiline = true)
        teamCard.addView(teamHandoffIn, gapTop(4))
        teamCard.addView(label("Pick bots:", 13f, palette.textSecondary).apply { layoutParams = gapTop(8) })
        for (b in bots) {
            val selected = b.id in teamPick
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
            row.setPadding(0, dp(4), 0, dp(4))
            row.tag = "team_pick_${b.id}"
            val dot = View(this).apply { background = Ui.rounded(d, BotColors.of(b.color), null, 0f, 6f) }
            row.addView(dot, LinearLayout.LayoutParams(dp(10), dp(10)))
            val tv = label((if (selected) "[x] " else "[ ] ") + "${b.name} — ${b.job.ifBlank { "No purpose line" }}", 13.5f, if (selected) palette.textPrimary else palette.textSecondary)
            tv.setPadding(dp(8), 0, 0, 0)
            row.addView(tv, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            row.setOnClickListener {
                captureTeamForm()
                if (selected) teamPick.remove(b.id)
                else if (teamPick.size < MarketplaceRules.MAX_TEAM) teamPick.add(b.id)
                else message = "A team pack allows at most ${MarketplaceRules.MAX_TEAM} bots."
                renderNow()
            }
            teamCard.addView(row)
        }
        val shareTeam = button("Share team pack")
        shareTeam.tag = "share_team_pack"
        shareTeam.setOnClickListener { startTeamShare() }
        teamCard.addView(shareTeam, gapTop(10))
        addCard(teamCard)

        // Shared by me.
        val sharedCard = card()
        sharedCard.tag = "marketplace_shared"
        sharedCard.addView(label("Shared by me", 16f, palette.textPrimary, true))
        val shared = store.shared()
        if (shared.isEmpty()) sharedCard.addView(label("No packs shared yet. Use Share bot on a bot page or Share a team here.", 13f, palette.textSecondary).apply { layoutParams = gapTop(4) })
        for (s in shared) {
            val kind = if (s.optString("kind") == "team") "Team" else "Bot"
            val count = s.optInt("count", 1)
            val line = label("$kind: ${s.optString("name")} · ${s.optString("fileName")}", 14f, palette.textOnCard, true)
            line.tag = "shared_${s.optString("id")}"
            sharedCard.addView(line, gapTop(8))
            sharedCard.addView(label("${if (count > 1) "$count bots · " else ""}${BotUi.date(s.optLong("at", 0L))}", 12f, palette.textSecondary))
        }
        addCard(sharedCard)

        // Added by me.
        val addedCard = card()
        addedCard.tag = "marketplace_added"
        addedCard.addView(label("Added by me", 16f, palette.textPrimary, true))
        val added = store.added()
        if (added.isEmpty()) addedCard.addView(label("No bots added yet. Add one from the gallery or import a pack.", 13f, palette.textSecondary).apply { layoutParams = gapTop(4) })
        for (a in added) {
            val arr = a.optJSONArray("botNames") ?: JSONArray()
            val names = (0 until arr.length()).map { arr.optString(it) }.joinToString(", ")
            addedCard.addView(label(a.optString("name"), 14f, palette.textOnCard, true).apply { layoutParams = gapTop(8) })
            addedCard.addView(label("${if (a.optString("kind") == "team") "Team" else "Bot"} · ${a.optString("source")} · $names · ${BotUi.date(a.optLong("at", 0L))}", 12f, palette.textSecondary))
        }
        addCard(addedCard)
    }
}
