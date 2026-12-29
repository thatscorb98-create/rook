package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class Piece72Test {
    private val rook = Bot(1L, "Rook", "Primary bot", "blue", lead = true)
    private val scout = Bot(2L, "Scout", "Finds facts and sources", "green")
    private val ledger = Bot(3L, "Ledger", "Checks numbers", "amber")
    private val bots = listOf(rook, scout, ledger)

    @Test fun leadSelectionValidationAndChange() {
        val team = TeamRecord(1L, "Desk", listOf(1L, 2L, 3L), leadId = 2L)
        assertEquals(2L, TeamAdminRules.selectLead(team, bots)?.id)
        assertNull(TeamAdminRules.validateLead(team, 2L, bots))
        assertTrue(TeamAdminRules.validateLead(team, 99L, bots)!!.contains("from this team"))
        val two = team.copy(botIds = listOf(1L, 2L), leadId = 3L)
        assertTrue(TeamAdminRules.validateLead(two, 3L, bots)!!.contains("member"))
        // If a saved lead leaves, display falls back to Rook, then the first member.
        assertEquals(1L, TeamAdminRules.selectLead(two, bots)?.id)
        assertEquals(2L, TeamAdminRules.selectLead(two, bots)?.copy(id = 2L)?.id)
        val changed = team.copy(leadId = 3L)
        assertEquals(3L, TeamAdminRules.selectLead(changed, bots)?.id)
    }

    @Test fun teamValidationAndAbliteratedOff() {
        assertNull(TeamAdminRules.validateTeam("Release desk", listOf(1L, 2L), bots, false))
        assertEquals("Pick at least 2 bots for a team.", TeamAdminRules.validateTeam("Team", listOf(1L), bots, false))
        assertEquals("A team allows at most 6 bots.", TeamAdminRules.validateTeam("Team", listOf(1L, 2L, 3L, 4L, 5L, 6L, 7L), bots, false))
        assertEquals(TeamAdminRules.ABLITERATED_ERROR, TeamAdminRules.validateTeam("Team", listOf(1L, 2L), bots, true))
        assertEquals(TeamAdminRules.OFF_LINE, "Teams: off")
        assertTrue(TeamAdminRules.OFF_BODY.contains("no teams"))
    }

    @Test fun stepLimitCapsPlanAndSkipsExtraSteps() = runBlocking {
        val team = TeamRecord(1L, "Desk", listOf(1L, 2L, 3L), leadId = 1L)
        val r = JSONObject().apply { put("stepLimit", 2) }
        val rules = TeamAdminRules.normalizeRules(r.toString(), bots)
        assertEquals(2, TeamAdminRules.stepLimit(rules))
        val planText = "1. Rook: pick the task\n2. Scout: find facts\n3. Ledger: add totals\n4. Scout: check again"
        val plan = TeamAdminRules.parsePlan(planText, bots, rook, 2)
        assertEquals(2, plan.steps.size)
        assertEquals(2, plan.skippedExtra)
        assertFalse(plan.usedFallback)
        assertEquals(1L, plan.steps[0].botId)
        assertEquals(2L, plan.steps[1].botId)
        // Clamp step limit to 1..8 and default to 4.
        assertEquals(4, TeamAdminRules.stepLimit(TeamAdminRules.defaultRules()))
        assertEquals(8, TeamAdminRules.stepLimit(TeamAdminRules.normalizeRules(JSONObject().apply { put("stepLimit", 99) }.toString(), bots)))
        assertEquals(1, TeamAdminRules.stepLimit(TeamAdminRules.normalizeRules(JSONObject().apply { put("stepLimit", 0) }.toString(), bots)))
        val systems = mutableListOf<String>()
        val ran = mutableListOf<String>()
        val run = TeamRunner.run(
            team.copy(rulesJson = rules.toString()), bots, "Audit this week",
            askLead = { _, prompt -> if (prompt.contains("Break the goal")) planText else "Final answer: office and ledger done." },
            askStep = { bot, step, _ -> ran.add("${bot.name}:${step.step}"); "${bot.name} did ${step.step}" },
            addSystem = { systems.add(it) },
            addBubble = { _, _, _ -> },
            now = { 1000L }
        )
        assertEquals(2, ran.size)
        assertTrue(systems.any { it.contains("Skipped 2 extra step(s): the step limit is 2.") })
        assertEquals(2, TeamAdminRules.tableRows(run.tableJson).size)
        assertEquals("Final answer: office and ledger done.", run.result)
        assertEquals("Tokens: not known · Cost: not known", TeamAdminRules.costLine(run))
    }

    @Test fun approvalRequirementAndRuleSwitches() {
        val defaultRules = TeamAdminRules.defaultRules()
        assertTrue(TeamAdminRules.needsApproval(defaultRules, "gmail_send"))
        assertTrue(TeamAdminRules.needsApproval(defaultRules, "send_sms"))
        assertTrue(TeamAdminRules.needsApproval(defaultRules, "request_payment"))
        assertTrue(TeamAdminRules.needsApproval(defaultRules, "stripe_payment_link"))
        assertTrue(TeamAdminRules.needsApproval(defaultRules, "delete_task"))
        assertTrue(TeamAdminRules.needsApproval(defaultRules, "calendar_delete"))
        assertFalse(TeamAdminRules.needsApproval(defaultRules, "web_search"))
        val off = TeamAdminRules.normalizeRules(JSONObject().apply {
            put("requireSend", false); put("requirePay", false); put("requireDelete", false)
        }.toString(), bots)
        assertFalse(TeamAdminRules.needsApproval(off, "gmail_send"))
        assertFalse(TeamAdminRules.needsApproval(off, "request_payment"))
        assertFalse(TeamAdminRules.needsApproval(off, "delete_task"))
        val mixed = TeamAdminRules.normalizeRules(JSONObject().apply {
            put("requireSend", true); put("requirePay", false); put("requireDelete", true)
        }.toString(), bots)
        assertTrue(TeamAdminRules.needsApproval(mixed, "share_message"))
        assertFalse(TeamAdminRules.needsApproval(mixed, "payment_use"))
        assertTrue(TeamAdminRules.needsApproval(mixed, "gcal_delete"))
        assertEquals("send", TeamAdminRules.approvalCategory("slack_send"))
        assertEquals("pay", TeamAdminRules.approvalCategory("payment_use"))
        assertEquals("delete", TeamAdminRules.approvalCategory("delete_timer"))
    }

    @Test fun rulesApplyModelAndAppsToOverlayBot() {
        val rules = TeamAdminRules.normalizeRules(JSONObject().apply {
            put("models", JSONObject().apply { put("2", "nvidia") })
            put("apps", JSONObject().apply { put("2", JSONArray(listOf("gmail"))); put("3", JSONArray()) })
        }.toString(), bots)
        val scoutOverlay = TeamAdminRules.overlayBot(scout, rules)
        assertEquals("nvidia", scoutOverlay.model)
        assertEquals("nvidia", TeamAdminRules.modelFor(rules, scout))
        assertTrue(scoutOverlay.denyApps.contains("workshop"))
        assertFalse(scoutOverlay.denyApps.contains("gmail"))
        assertTrue(TeamAdminRules.overlayBot(ledger, rules).denyApps.contains("gmail"))
        val rookOverlay = TeamAdminRules.overlayBot(rook, rules)
        assertEquals(rook.model, rookOverlay.model)
        assertEquals(rook.denyApps, rookOverlay.denyApps)
        assertNull(TeamAdminRules.allowedAppsFor(rules, rook))
    }

    @Test fun botFailureRetriesOnceThenSkipsAndFinishesWithWhatItCouldNotDo() = runBlocking {
        val team = TeamRecord(7L, "Desk", listOf(1L, 2L, 3L), leadId = 1L)
        val systems = mutableListOf<String>()
        val calls = mutableListOf<String>()
        val planText = "1. Rook: start the task\n2. Scout: check the page\n3. Ledger: add the totals"
        val run = TeamRunner.run(
            team, bots, "Check the quote",
            askLead = { _, prompt ->
                if (prompt.contains("Break the goal")) planText
                else "I finished what I could. Scout could not check the page, so the total is unconfirmed."
            },
            askStep = { bot, step, _ ->
                calls.add("${bot.name}:${step.step}")
                if (bot.id == 2L) null else "${bot.name} finished ${step.step}"
            },
            addSystem = { systems.add(it) },
            addBubble = { _, _, _ -> },
            now = { 2000L }
        )
        assertEquals(listOf("Rook:start the task", "Scout:check the page", "Scout:check the page", "Ledger:add the totals"), calls)
        assertTrue(systems.contains("Scout failed on \"check the page\". Retrying once."))
        assertTrue(systems.contains("Skipped Scout after one retry: it could not do \"check the page\"."))
        val rows = TeamAdminRules.tableRows(run.tableJson)
        assertEquals(3, rows.size)
        assertEquals("Could not do it", rows[1].third)
        assertEquals("partial", run.status)
        assertTrue(run.result.contains("Scout could not check the page"))
        assertTrue(run.result.contains("could not do") || run.result.contains("Could not"))
    }

    @Test fun retryOnceSucceedsAndFallbackPlanWhenLeadCannotPlan() = runBlocking {
        val team = TeamRecord(8L, "Desk", listOf(1L, 2L), leadId = 1L)
        val systems = mutableListOf<String>()
        var scoutCalls = 0
        val planText = "1. Rook: start\n2. Scout: check"
        val run = TeamRunner.run(
            team, bots, "Check this",
            askLead = { bot, prompt ->
                if (bot.id == 1L && prompt.contains("Break the goal")) planText else "Final answer."
            },
            askStep = { bot, _, _ ->
                if (bot.id == 2L) { scoutCalls++; if (scoutCalls == 1) null else "Scout found the answer after a retry" } else "Rook started"
            },
            addSystem = { systems.add(it) },
            addBubble = { _, _, _ -> },
            now = { 3000L }
        )
        assertEquals(2, scoutCalls)
        assertTrue(systems.contains("Scout finished after one retry."))
        assertEquals("done", run.status)
        val systems2 = mutableListOf<String>()
        val fallback = TeamRunner.run(
            TeamRecord(9L, "Desk", listOf(1L, 2L), leadId = 1L), bots, "Simple goal",
            askLead = { _, prompt -> if (prompt.contains("Break the goal")) throw RuntimeException("model down") else "Done." },
            askStep = { bot, _, _ -> "${bot.name} helped" },
            addSystem = { systems2.add(it) },
            addBubble = { _, _, _ -> },
            now = { 4000L }
        )
        assertTrue(systems2.any { it.contains("could not plan a split") })
        assertEquals("done", fallback.status)
        assertTrue(TeamAdminRules.fallbackPlan("Goal", bots, rook, 1).steps.size == 1)
    }

    @Test fun teamPackCarriesLeadAndRulesRefusesSecretsAndReadsOldPacks() {
        val team = TeamRecord(2L, "Release desk", listOf(1L, 2L), leadId = 2L,
            rulesJson = JSONObject().apply {
                put("models", JSONObject().apply { put("2", "nvidia") })
                put("apps", JSONObject().apply { put("2", JSONArray(listOf("gmail", "github"))) })
                put("stepLimit", 3)
                put("requireSend", true); put("requirePay", false); put("requireDelete", true)
            }.toString())
        val settings = TeamAdminRules.settingsForPack(team, bots)
        assertEquals("Scout", settings.getString("lead"))
        assertEquals("nvidia", settings.getJSONObject("rules").getJSONObject("models").getString("Scout"))
        assertTrue(settings.getJSONObject("rules").getJSONObject("apps").has("Scout"))
        val members = listOf(rook, scout).map { TeamPackMember(it, emptyList(), emptyList()) }
        val built = MarketplaceRules.buildTeamPack("Release desk", "Lead splits and hands off.", members, settings)
        assertTrue(built.ok)
        assertTrue(built.text.contains("\"settings\""))
        val read = MarketplaceRules.readPack(built.text, emptyList())
        assertTrue(read.ok)
        assertNotNull(read.settings)
        val (leadId, rulesJson) = TeamAdminRules.applySettings(read.settings, bots)
        assertEquals(2L, leadId)
        val applied = TeamAdminRules.normalizeRules(rulesJson, bots)
        assertEquals(3, TeamAdminRules.stepLimit(applied))
        assertEquals("nvidia", TeamAdminRules.modelFor(applied, scout))
        assertFalse(applied.getBoolean("requirePay"))
        assertTrue(TeamAdminRules.allowedAppsFor(applied, scout)!!.contains("github"))

        // Old team pack without settings still reads.
        val oldPack = JSONObject(built.text)
        oldPack.getJSONObject("team").remove("settings")
        val oldRead = MarketplaceRules.readPack(oldPack.toString(), emptyList())
        assertTrue(oldRead.ok)
        assertNull(oldRead.settings)

        // Secrets in settings are refused with the same wording and no file is written.
        val bad = JSONObject(settings.toString())
        bad.getJSONObject("rules").getJSONObject("models").put("Scout", "sk-12345678901234567890")
        val refused = MarketplaceRules.buildTeamPack("Release desk", "handoff", members, bad)
        assertFalse(refused.ok)
        assertTrue(refused.refused)
        assertTrue(refused.error.startsWith("Not saved: the team settings"))
        assertTrue(refused.error.contains("API key"))
        val badLead = JSONObject(settings.toString()).put("lead", "ghp_123456789012345678901234")
        val refusedLead = MarketplaceRules.buildTeamPack("Release desk", "handoff", members, badLead)
        assertFalse(refusedLead.ok)
        assertTrue(refusedLead.refused)
    }

    @Test fun wiringAndVersion() {
        val root = File("src/main/java/com/corbin/pocketagent")
        val teams = File(root, "TeamsActivity.kt")
        val chat = File(root, "TeamChatActivity.kt")
        assertTrue(teams.exists() && chat.exists())
        assertTrue(teams.readText().contains("The bots themselves are never deleted."))
        assertTrue(chat.readText().contains("team_run_table"))
        val db = File(root, "MemoryDb.kt").readText()
        assertTrue(db.contains("CREATE TABLE IF NOT EXISTS teams"))
        assertTrue(db.contains("CREATE TABLE IF NOT EXISTS team_runs"))
        assertTrue(db.contains("VERSION = 38"))
        val tools = File(root, "Tools.kt").readText()
        assertTrue(tools.contains("forceApproval"))
        assertTrue(File(root, "Approvals.kt").readText().contains("requestCard"))
        val gradle = File("build.gradle.kts").readText()
        assertTrue(gradle.contains("versionCode = 107"))
        assertTrue(gradle.contains("versionName = \"1.82.0\""))
        assertTrue(ReleaseNotes.notes("1.68.0").joinToString(" ").contains("Teams"))
        assertTrue(OptionsMap.rows(OptionsMap.AREA_BOTS).any { it.target == OptionsMap.TARGET_TEAMS })
    }
}
