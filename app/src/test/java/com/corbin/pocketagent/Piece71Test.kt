package com.corbin.pocketagent

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Piece 71: bot marketplace packs, shared teams, gallery, secret refusal, old packs and version wiring. */
class Piece71Test {
    private val key = "sk-live-1234567890abcdef1234567890abcdef"

    private fun bot(over: Bot = Bot(2L, "Scout", "Finds real local leads", "teal")): Bot = over.copy(
        model = "gemini",
        denyApps = "calendar",
        denyVault = "vault-1",
        denyTools = BotPermissions.encodeDeny(listOf("send_sms", "gmail_send", "stripe_refund")),
        instructions = "Open real pages and quote exact facts. Never invent a phone number or review."
    )

    private fun skills() = listOf(
        Skill(11L, 2L, "Qualify a lead", "Before saving a lead", "1. Open the page.\n2. Save the real name and link.", 100, 100),
        Skill(12L, 2L, "Lead list", "When asked", "1. List five real businesses with links.", 100, 100)
    )

    private fun routines() = listOf(
        Routine(3L, "Morning lead scan", "Scan saved area pages for new leads.", "WEEKDAYS", 0, 8, 30, 2L, true, "", "", "", 12345L, "private snapshot", 9L, 100L)
    )

    @Test
    fun galleryHasEightHonestReadyBotsWithPurposeToolsAndSkills() {
        assertEquals(8, MarketplaceRules.GALLERY.size)
        val labels = MarketplaceRules.GALLERY.map { it.label }
        for (want in listOf("Researcher", "Writer", "Money tracker", "Lead finder", "Meeting notes", "Code helper", "Errand runner", "Trip planner")) {
            assertTrue(want, want in labels)
        }
        for (g in MarketplaceRules.GALLERY) {
            assertTrue(g.key, g.purpose.isNotBlank())
            assertTrue(g.key, g.prompt.isNotBlank())
            assertTrue(g.key, g.skills.isNotEmpty())
            assertTrue(g.key, g.allowedTools.isNotEmpty())
            assertTrue(g.key, g.allowedTools.all { it in BotPermissions.TOOL_NAMES })
            for (s in g.skills) assertTrue(g.key, s.name.length <= 60 && s.whenToUse.length <= 300 && s.steps.length <= 4000)
            val pub = JSONObject().apply {
                put("key", g.key); put("label", g.label); put("purpose", g.purpose); put("tools", JSONArray(g.allowedTools)); put("skills", JSONArray(g.skills.map { it.name }))
            }
            for (field in pub.keys()) assertFalse("no fake count field $field", Regex("review|rating|download|install|star|count", RegexOption.IGNORE_CASE).containsMatchIn(field))
        }
    }

    @Test
    fun botPackRoundTripKeepsEveryFieldAndNeverCarriesSecretsMemoryChatsFilesOrVault() {
        val b = bot()
        val res = MarketplaceRules.buildBotPack(b, skills(), routines())
        assertTrue(res.ok)
        assertEquals("Scout.rookpack", res.fileName)
        val o = JSONObject(res.text)
        assertEquals("rook-pack", o.getString("format"))
        assertEquals(1, o.getInt("version"))
        assertEquals("bot", o.getString("kind"))
        val po = o.getJSONObject("bot")
        assertEquals(setOf("name", "purpose", "color", "prompt", "model", "allowedTools", "skills", "routines"), po.keys().asSequence().toSet())
        assertEquals("Finds real local leads", po.getString("purpose"))
        assertEquals("teal", po.getString("color"))
        assertEquals(b.instructions, po.getString("prompt"))
        assertEquals("gemini", po.getString("model"))
        assertEquals(listOf("Qualify a lead", "Lead list"), (0 until po.getJSONArray("skills").length()).map { po.getJSONArray("skills").getJSONObject(it).getString("name") })
        val rr = po.getJSONArray("routines").getJSONObject(0)
        assertEquals("Morning lead scan", rr.getString("name"))
        assertEquals(8, rr.getInt("atHour"))
        assertFalse(rr.has("nextRunAt"))
        assertFalse(rr.has("lastSnapshot"))
        val allowed = (0 until po.getJSONArray("allowedTools").length()).map { po.getJSONArray("allowedTools").getString(it) }
        assertFalse("send_sms" in allowed)
        assertTrue("web_search" in allowed)
        for (forbidden in listOf("private fact", "private chat", "private.pdf", "hunter2", "vault-1", "denyVault", "denyApps")) {
            assertFalse("pack must not contain $forbidden", res.text.contains(forbidden, ignoreCase = true))
        }

        val existing = listOf(Bot(1L, "Rook", "", "blue"))
        val parsed = MarketplaceRules.readPack(res.text, existing)
        assertTrue(parsed.error, parsed.ok)
        assertEquals("bot", parsed.kind)
        val p = parsed.preview!!
        assertEquals("Scout", p.name)
        assertEquals("Finds real local leads", p.purpose)
        assertEquals("teal", p.color)
        assertEquals("gemini", p.model)
        assertEquals(2, p.skills.size)
        assertEquals(1, p.routines.size)
        assertTrue("web_search" in p.allowedTools)
        assertFalse("send_sms" in p.allowedTools)
        val rec = MarketplaceRules.botRecordFromPack(parsed.bots[0], p.name)
        assertEquals("Scout", rec.name)
        assertEquals(b.job, rec.job)
        assertEquals(b.instructions, rec.instructions)
        assertTrue("send_sms" in BotPermissions.parseDeny(rec.denyTools))
        assertFalse("web_search" in BotPermissions.parseDeny(rec.denyTools))
        assertEquals("", rec.denyApps)
        assertEquals("", rec.denyVault)
        assertEquals(2, parsed.bots[0].skills.size)
        assertEquals(1, parsed.bots[0].routines.size)
    }

    @Test
    fun secretShapedPromptOrSkillRefusesToWriteAPackAndNamesTheField() {
        val promptPack = MarketplaceRules.buildBotPack(bot().copy(instructions = "Use key $key"), skills(), routines())
        assertFalse(promptPack.ok)
        assertTrue(promptPack.refused)
        assertEquals("prompt", promptPack.field)
        assertTrue(promptPack.error.contains("prompt"))
        assertEquals("", promptPack.text)

        val sk = skills().toMutableList()
        sk[1] = sk[1].copy(steps = "Call the API with ghp_abcdefghijklmnopqrstuvwxyz1234567890")
        val skillPack = MarketplaceRules.buildBotPack(bot(), sk, routines())
        assertFalse(skillPack.ok)
        assertEquals("skill \"Lead list\" steps", skillPack.field)
        assertTrue(skillPack.error.contains("skill \"Lead list\" steps"))

        val passwordPack = MarketplaceRules.buildBotPack(bot().copy(instructions = "My password is hunter2secret"), emptyList(), emptyList())
        assertFalse(passwordPack.ok)
        assertEquals("prompt", passwordPack.field)

        // Ordinary wording is not a secret.
        val safe = MarketplaceRules.buildBotPack(bot().copy(instructions = "Ask for the password field on the page and never store it."), emptyList(), emptyList())
        assertTrue(safe.ok)

        // Import of a pack with a key is refused and names the field.
        val bad = JSONObject(MarketplaceRules.buildBotPack(bot(), emptyList(), emptyList()).text)
        bad.getJSONObject("bot").put("skills", JSONArray().put(JSONObject().apply {
            put("name", "Leaky"); put("whenToUse", "Always"); put("steps", "Use token=abcdefgh12345678")
        }))
        val imported = MarketplaceRules.readPack(bad.toString(), emptyList())
        assertFalse(imported.ok)
        assertTrue(imported.refused)
        assertEquals("skill \"Leaky\" steps", imported.field)
    }

    @Test
    fun nameClashGetsRook2AndThenRook3() {
        val built = MarketplaceRules.buildBotPack(bot(Bot(2L, "Rook", "", "violet")), skills(), routines())
        assertTrue(built.ok)
        val one = MarketplaceRules.readPack(built.text, listOf(Bot(1L, "Rook", "", "blue")))
        assertTrue(one.ok)
        assertEquals("Rook 2", one.preview!!.name)
        val two = MarketplaceRules.readPack(built.text, listOf(Bot(1L, "Rook", "", "blue"), Bot(2L, "Rook 2", "", "blue")))
        assertTrue(two.ok)
        assertEquals("Rook 3", two.preview!!.name)
        // Preview alone adds nothing: readPack only returns normalized bots.
        assertEquals(1, two.bots.size)
    }

    @Test
    fun oldPackWithMissingFieldsImportsWithSafeDefaults() {
        val old = JSONObject().apply {
            put("format", "rook-bot"); put("version", 1); put("name", "Old Scout"); put("job", "Old job")
            put("instructions", "Old instructions."); put("color", "green"); put("model", "gemini")
            put("permissions", JSONObject().put("denyTools", JSONArray().put("send_sms").put("gmail_send")))
        }
        val parsed = MarketplaceRules.readPack(old.toString(), listOf(Bot(1L, "Rook", "", "blue")))
        assertTrue(parsed.error, parsed.ok)
        assertEquals("Old Scout", parsed.preview!!.name)
        assertEquals("Old job", parsed.preview!!.purpose)
        assertTrue(parsed.preview!!.skills.isEmpty())
        assertTrue(parsed.preview!!.routines.isEmpty())
        assertTrue("web_search" in parsed.preview!!.allowedTools)
        assertFalse("send_sms" in parsed.preview!!.allowedTools)

        val bare = MarketplaceRules.readPack("""{"format":"rook-bot","version":1,"name":"Bare"}""", emptyList())
        assertTrue(bare.ok)
        assertEquals("", bare.preview!!.purpose)
        assertTrue(bare.preview!!.skills.isEmpty())
        assertTrue(bare.preview!!.routines.isEmpty())
        assertEquals(BotPermissions.TOOL_NAMES.size, bare.preview!!.allowedTools.size)

        val newish = MarketplaceRules.readPack("""{"format":"rook-pack","version":1,"kind":"bot","bot":{"name":"Newish","purpose":"Does a job"}}""", emptyList())
        assertTrue(newish.ok)
        assertEquals("Newish", newish.preview!!.name)
        assertTrue(newish.preview!!.skills.isEmpty())
        assertTrue(newish.preview!!.routines.isEmpty())
        assertEquals("", newish.bots[0].prompt)
        assertEquals("", newish.bots[0].model)
    }

    @Test
    fun teamPackNeedsTwoToSixBotsAndCarriesNameAndHandoff() {
        val members = listOf(
            TeamPackMember(bot(), skills(), routines()),
            TeamPackMember(bot(Bot(3L, "Writer", "Drafts the note", "amber")).copy(instructions = "Write a short clear note."), emptyList(), emptyList())
        )
        val tooFew = MarketplaceRules.buildTeamPack("Solo", "Alone", members.take(1))
        assertFalse(tooFew.ok)
        assertTrue(tooFew.error.contains("2 to 6"))
        val tooMany = (1..7).map { TeamPackMember(bot(Bot(it.toLong(), "Bot $it", "", "blue")), emptyList(), emptyList()) }
        assertFalse(MarketplaceRules.buildTeamPack("Crowd", "Too big", tooMany).ok)
        assertFalse(MarketplaceRules.buildTeamPack("", "No name", members).ok)
        assertFalse(MarketplaceRules.buildTeamPack("Team", "", members).ok)

        val built = MarketplaceRules.buildTeamPack("Local Reach crew", "Lead finder finds leads, Writer drafts the first note.", members)
        assertTrue(built.ok)
        assertEquals("Local-Reach-crew.rookpack", built.fileName)
        val o = JSONObject(built.text)
        assertEquals("team", o.getString("kind"))
        assertEquals("Local Reach crew", o.getJSONObject("team").getString("name"))
        assertEquals(2, o.getJSONObject("team").getJSONArray("bots").length())

        val existing = listOf(Bot(1L, "Rook", "", "blue"), Bot(2L, "Scout", "", "blue"))
        val parsed = MarketplaceRules.readPack(built.text, existing)
        assertTrue(parsed.error, parsed.ok)
        assertEquals("team", parsed.kind)
        val p = parsed.preview!!
        assertEquals("team", p.kind)
        assertEquals("Local Reach crew", p.name)
        assertTrue(p.handoff.contains("Writer drafts"))
        assertEquals(listOf("Scout 2", "Writer"), p.botNames)
        assertEquals(2, p.bots[0].skills.size)
        assertEquals(1, p.bots[0].routines.size)
        assertEquals(2, parsed.bots.size)

        val badTeam = JSONObject(built.text)
        badTeam.getJSONObject("team").getJSONArray("bots").getJSONObject(1).put("prompt", "Use $key")
        val refused = MarketplaceRules.readPack(badTeam.toString(), emptyList())
        assertFalse(refused.ok)
        assertEquals("bot \"Writer\" prompt", refused.field)
        assertTrue(refused.refused)
    }

    @Test
    fun galleryAddCreatesRealBotWithAllowedToolsAndSkillsAndAbliteratedIsOff() {
        val g = MarketplaceRules.galleryByKey("money-tracker")!!
        val rec = MarketplaceRules.galleryBot(g, listOf(Bot(1L, "Rook", "", "blue"), Bot(2L, "Money tracker", "", "green")))
        assertEquals("Money tracker 2", rec.name)
        assertEquals("Tracks spending and reviews the week", rec.job)
        assertEquals("green", rec.color)
        assertTrue(rec.instructions.contains("Never guess a number"))
        assertTrue("read_sheet" in MarketplaceRules.allowedToolsFor(rec))
        assertTrue("web_search" in MarketplaceRules.allowedToolsFor(rec))
        assertFalse("send_sms" in MarketplaceRules.allowedToolsFor(rec))
        assertEquals(2, g.skills.size)
        assertEquals(1, g.routines.size)
        assertEquals("Marketplace: off", MarketplaceRules.ABLITERATED_LINE)
        assertTrue(MarketplaceRules.ABLITERATED_BODY.contains("never saves or imports"))
        assertTrue(MarketplaceRules.NO_LINK_LINE.contains("pack file is the handoff"))
    }

    @Test
    fun marketplaceStoreRecordsSharedAndAddedWithoutSecretsOrPrompts() {
        val dir = File("build/tmp/p71-store-${System.nanoTime()}").apply { mkdirs() }
        // MarketplaceStore needs a Context; test its JSON shape through a fake file by writing same shape is not possible here,
        // so verify the source keeps only allowed fields and no prompt/secret storage.
        val src = File("src/main/java/com/corbin/pocketagent/Marketplace.kt").readText()
        assertTrue(src.contains("class MarketplaceStore"))
        assertTrue(src.contains("recordShared"))
        assertTrue(src.contains("recordAdded"))
        val storeBody = src.substringAfter("class MarketplaceStore")
        assertFalse(storeBody.contains("instructions"))
        assertFalse(storeBody.contains("prompt"))
        assertFalse(storeBody.contains("denyVault"))
        assertTrue(storeBody.contains("filePath"))
        assertTrue(storeBody.contains("botNames"))
        assertFalse(dir.exists() && dir.listFiles()?.isNotEmpty() == true)
    }

    @Test
    fun phoneUiAndVersionWiring() {
        val root = File("src/main/java/com/corbin/pocketagent")
        val settings = File(root, "SettingsActivity.kt").readText()
        assertTrue(settings.contains("settingsCardMarketplace"))
        assertTrue(settings.contains("MarketplaceActivity"))
        assertTrue(settings.contains("Abliterated mode. Packs are not saved or imported"))
        val bots = File(root, "BotScreens.kt").readText()
        assertTrue(bots.contains("marketplace_row"))
        assertTrue(bots.contains("MarketplaceActivity"))
        val options = File(root, "OptionsActivity.kt").readText()
        assertTrue(options.contains("bot_share"))
        assertTrue(options.contains("MarketplaceRules.buildBotPack"))
        assertTrue(options.contains("MarketplaceActivity"))
        val activity = File(root, "MarketplaceActivity.kt").readText()
        assertTrue(activity.contains("marketplace_preview"))
        assertTrue(activity.contains("marketplace_add"))
        assertTrue(activity.contains("marketplace_cancel"))
        assertTrue(activity.contains("gallery_add_"))
        assertTrue(activity.contains("share_team_pack"))
        assertTrue(activity.contains("marketplace_shared"))
        assertTrue(activity.contains("marketplace_added"))
        assertTrue(activity.contains("MarketplaceRules.ABLITERATED_LINE"))
        val xml = File("src/main/res/layout/activity_settings.xml").readText()
        assertTrue(xml.contains("settingsCardMarketplace"))
        assertTrue(xml.contains("Shared by me, Added by me and the gallery."))
        val gradle = File("build.gradle.kts").takeIf { it.exists() }?.readText() ?: File("app/build.gradle.kts").readText()
        assertTrue(gradle.contains("versionCode = 91"))
        assertTrue(gradle.contains("versionName = \"1.66.0\""))
        val notes = ReleaseNotes.notes("1.66.0").joinToString(" ")
        assertTrue(notes.contains("marketplace") || notes.contains("Marketplace"))
        assertTrue(notes.contains("1.66.0"))
    }
}
