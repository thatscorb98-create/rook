package com.corbin.pocketagent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class Piece44Test {
    @Test
    fun areasUseThePlainMausBotShape() {
        assertEquals(
            listOf("Bots", "Chat", "AI", "Computer", "Apps", "Automations", "Approvals", "Settings"),
            OptionsMap.AREAS.map { it.title }
        )
        for (a in OptionsMap.AREAS) assertTrue("Area needs a plain subtitle: ${a.key}", a.subtitle.length > 5)
        assertNotNull(OptionsMap.area(OptionsMap.AREA_AI))
        assertNull(OptionsMap.area("unknown"))
    }

    @Test
    fun aiHubListsModelsTestsLastCallsAndAddProvider() {
        val text = OptionsMap.rows(OptionsMap.AREA_AI).joinToString(" ") { it.title + " " + it.subtitle }.lowercase()
        for (word in listOf("models", "test models", "last calls", "add your own provider")) assertTrue("AI missing $word", text.contains(word))
        assertTrue(OptionsMap.rows(OptionsMap.AREA_AI).any { it.target == OptionsMap.TARGET_MODELS })
        assertTrue(OptionsMap.rows(OptionsMap.AREA_AI).any { it.target == OptionsMap.TARGET_ADD_PROVIDER })
    }

    @Test
    fun computerHubListsBrowserCardVaultEmailLibraryAndFiles() {
        val titles = OptionsMap.rows(OptionsMap.AREA_COMPUTER).joinToString(" ") { it.title }.lowercase()
        for (word in listOf("browser card control", "vault", "my email", "library", "files")) assertTrue("Computer missing $word", titles.contains(word))
        val targets = OptionsMap.rows(OptionsMap.AREA_COMPUTER).map { it.target }
        assertTrue(targets.contains(OptionsMap.TARGET_VAULT))
        assertTrue(targets.contains(OptionsMap.TARGET_MY_EMAIL))
        assertTrue(targets.contains(OptionsMap.TARGET_LIBRARY))
        assertTrue(targets.contains(OptionsMap.TARGET_FILES))
    }

    @Test
    fun appsAutomationsAndApprovalsMapToRealScreens() {
        val apps = OptionsMap.rows(OptionsMap.AREA_APPS).joinToString(" ") { it.title }.lowercase()
        assertTrue(apps.contains("connected apps"))
        assertTrue(apps.contains("mcp server url"))
        val auto = OptionsMap.rows(OptionsMap.AREA_AUTOMATIONS).joinToString(" ") { it.title + " " + it.subtitle }.lowercase()
        for (word in listOf("schedules", "triggers", "workflows", "lead check-in")) assertTrue("Automations missing $word", auto.contains(word))
        val approvals = OptionsMap.rows(OptionsMap.AREA_APPROVALS).joinToString(" ") { it.title }.lowercase()
        for (word in listOf("approval cards", "auto review rules", "run log")) assertTrue("Approvals missing $word", approvals.contains(word))
    }

    @Test
    fun settingsHubListsLookAbliteratedUpdatesSyncDataAndWipe() {
        val text = OptionsMap.SETTINGS_ROWS.joinToString(" ") { it.title + " " + it.subtitle }.lowercase()
        for (word in listOf("look", "abliterated", "updates", "what's new", "sync", "data and wipe")) assertTrue("Settings missing $word", text.contains(word))
        assertTrue(OptionsMap.SETTINGS_ROWS.any { it.target == OptionsMap.TARGET_SYNC })
        assertTrue(OptionsMap.SETTINGS_ROWS.any { it.target == OptionsMap.TARGET_FILES })
    }

    @Test
    fun oneBotPageHoldsEveryPerBotSettingAndLink() {
        val rows = OptionsMap.botRows("Scout", isLead = false)
        val titles = rows.joinToString(" ") { it.title }.lowercase()
        for (word in listOf("instructions", "model", "memory", "skills", "working folder and library", "apps it can use", "vault access", "notify me", "chat with this bot", "pages")) {
            assertTrue("Bot page missing $word", titles.contains(word))
        }
        val targets = rows.map { it.target }
        assertTrue(targets.contains(OptionsMap.TARGET_BOT_NOTIFY))
        assertTrue(targets.contains(OptionsMap.TARGET_BOT_LIBRARY))
        assertTrue(targets.contains(OptionsMap.TARGET_BOT_CHAT))
        assertTrue(targets.contains(OptionsMap.TARGET_MODELS))
        assertTrue(targets.contains(OptionsMap.TARGET_MEMORY))
        assertTrue(targets.contains(OptionsMap.TARGET_SKILLS))
        assertTrue(targets.contains(OptionsMap.TARGET_CONNECTORS))
        assertTrue(targets.contains(OptionsMap.TARGET_VAULT))
        assertTrue(rows.first { it.key == "notify" }.subtitle.contains("Notifications for Scout"))
        assertTrue(OptionsMap.botRows("Rook", isLead = true).first { it.key == "notify" }.subtitle.contains("lead bot"))
    }

    @Test
    fun everyOptionRowHasAPlainTitleSubtitleAndTarget() {
        for (area in OptionsMap.AREAS) {
            if (area.key == OptionsMap.AREA_SETTINGS) continue
            val rows = OptionsMap.rows(area.key)
            assertTrue("Area ${area.key} has no rows", rows.isNotEmpty())
            for (row in rows) {
                assertTrue("Row ${row.key} needs a title", row.title.isNotBlank())
                assertTrue("Row ${row.key} needs a subtitle", row.subtitle.isNotBlank())
                assertTrue("Row ${row.key} needs a target", row.target.isNotBlank())
            }
        }
        for (row in OptionsMap.SETTINGS_ROWS) {
            assertTrue(row.title.isNotBlank() && row.subtitle.isNotBlank() && row.target.isNotBlank())
        }
        assertEquals(OptionsMap.AREA_AI, OptionsMap.areaOfTarget(OptionsMap.TARGET_MODELS))
        assertEquals(OptionsMap.AREA_COMPUTER, OptionsMap.areaOfTarget(OptionsMap.TARGET_VAULT))
        assertEquals(OptionsMap.AREA_APPROVALS, OptionsMap.areaOfTarget(OptionsMap.TARGET_RULES))
    }

    @Test
    fun botRulesStillValidateOnTheNewPage() {
        val bots = listOf(
            Bot(1, "Rook", "Primary", "blue", lead = true),
            Bot(2, "Scout", "Research", "green")
        )
        assertEquals("A bot needs a name.", BotRules.validate("", "", bots))
        assertEquals("A bot named Scout already exists.", BotRules.validate("Scout", "", bots))
        assertNull(BotRules.validate("Scout", "", bots, 2))
        assertEquals("The name cannot contain @ or line breaks.", BotRules.validate("A@B", "", bots))
    }
}
