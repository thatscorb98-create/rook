package com.corbin.pocketagent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Piece 84: matching, ranking, recents, hidden bots, Abliterated and no-secret rules. */
class Piece84Test {
    private fun bot(id: Long, name: String, hidden: Boolean = false, archived: Boolean = false) =
        Bot(id, name, "job", "blue", archived = archived, hidden = hidden)

    @Test fun fuzzyMatchesPrefixWordStartAndSubsequence() {
        assertNotNull(CommandPaletteRules.fuzzyScore("New bot", "new"))
        assertNotNull(CommandPaletteRules.fuzzyScore("New bot", "nb"))
        assertNotNull(CommandPaletteRules.fuzzyScore("Marketplace", "mrkt"))
        assertNull(CommandPaletteRules.fuzzyScore("Chat", "xyz"))
        assertNull(CommandPaletteRules.fuzzyScore("Test models", "set"))
        assertTrue(CommandPaletteRules.fuzzyScore("Chat", "cha")!! > CommandPaletteRules.fuzzyScore("Chat", "hat")!!)
        assertTrue(CommandPaletteRules.fuzzyScore("Vault", "vau")!! > CommandPaletteRules.fuzzyScore("Value", "vau")!!)
    }

    @Test fun searchRanksBestMatchFirst() {
        val items = listOf(
            CommandPaletteEntry("bot:1", "Rook", "Bots"),
            CommandPaletteEntry("action:new_chat", "New chat", "Actions"),
            CommandPaletteEntry("action:new_bot", "New bot", "Actions"),
            CommandPaletteEntry("screen:models", "Test models", "AI"),
            CommandPaletteEntry("screen:settings", "Settings", "Settings")
        )
        val r = CommandPaletteRules.search(items, "new", emptyList())
        assertEquals(listOf("action:new_bot", "action:new_chat").sorted(), r.take(2).map { it.id }.sorted())
        val s = CommandPaletteRules.search(items, "set", emptyList())
        assertEquals("screen:settings", s.first().id)
    }

    @Test fun blankBoxPutsRecentsFirstAndRecordIsUnique() {
        val items = listOf(
            CommandPaletteEntry("bot:1", "Rook", "Bots"),
            CommandPaletteEntry("screen:models", "Models", "AI"),
            CommandPaletteEntry("action:new_chat", "New chat", "Actions")
        )
        var recents = CommandPaletteRules.recordRecent(emptyList(), "screen:models", 2)
        recents = CommandPaletteRules.recordRecent(recents, "bot:1", 2)
        assertEquals(listOf("bot:1", "screen:models"), recents)
        recents = CommandPaletteRules.recordRecent(recents, "screen:models", 2)
        assertEquals(listOf("screen:models", "bot:1"), recents)
        val out = CommandPaletteRules.search(items, "", recents)
        assertEquals(listOf("screen:models", "bot:1"), out.take(2).map { it.id })
    }

    @Test fun hiddenAndArchivedBotsAndTheirThingsStayOut() {
        val bots = listOf(bot(1, "Rook"), bot(2, "Secret Bot", hidden = true), bot(3, "Old Bot", archived = true), bot(4, "Two"))
        val sessions = listOf(
            ChatSession(10, 1, "Visible chat", updatedAt = 100),
            ChatSession(11, 2, "Hidden bot chat", updatedAt = 200),
            ChatSession(12, 3, "Archived bot chat", updatedAt = 300),
            ChatSession(13, 1, "Hidden chat", hidden = true, updatedAt = 400),
            ChatSession(14, 4, "Two chat", updatedAt = 500)
        )
        val skills = listOf(
            Skill(20, 1, "Visible skill", "when", "steps"),
            Skill(21, 2, "Hidden skill", "when", "steps"),
            Skill(22, 4, "Two skill", "when", "steps")
        )
        val teams = listOf(
            TeamRecord(30, "Good team", listOf(1, 4)),
            TeamRecord(31, "Bad team", listOf(1, 2)),
            TeamRecord(32, "Empty team", emptyList())
        )
        val items = CommandPaletteRules.buildItems(bots, sessions, skills, teams, emptyList(), false)
        val ids = items.map { it.id }
        assertTrue("bot:1" in ids)
        assertTrue("bot:4" in ids)
        assertFalse(items.any { it.title == "Secret Bot" || it.title == "Old Bot" || it.title == "Hidden bot chat" || it.title == "Hidden skill" || it.title == "Bad team" })
        assertFalse("bot:2" in ids)
        assertFalse("bot:3" in ids)
        assertFalse("chat:1:13" in ids)
        assertFalse("team:31" in ids)
        assertFalse("team:32" in ids)
        assertTrue("team:30" in ids)
        assertTrue("skill:4:22" in ids)
    }

    @Test fun abliteratedNeverListsOrOpensVaultAndHidesDeviceData() {
        val screens = listOf(
            CommandPaletteEntry("screen:${OptionsMap.TARGET_VAULT}", "Vault", "Computer"),
            CommandPaletteEntry("screen:${OptionsMap.TARGET_ALARMS}", "Alarms", "Automations"),
            CommandPaletteEntry("area:${OptionsMap.TARGET_VAULT}", "Vault", "Screens")
        )
        val normal = CommandPaletteRules.buildItems(listOf(bot(1, "Rook")), listOf(ChatSession(1, 1, "Chat")), listOf(Skill(2, 1, "Skill", "", "")), listOf(TeamRecord(3, "Team", listOf(1))), screens, false)
        val abl = CommandPaletteRules.buildItems(listOf(bot(1, "Rook")), listOf(ChatSession(1, 1, "Chat")), listOf(Skill(2, 1, "Skill", "", "")), listOf(TeamRecord(3, "Team", listOf(1))), screens, true)
        assertTrue(normal.any { it.id == CommandPaletteRules.ACT_VAULT })
        assertTrue(normal.any { it.id == "screen:${OptionsMap.TARGET_VAULT}" })
        assertFalse(abl.any { it.id == CommandPaletteRules.ACT_VAULT })
        assertFalse(abl.any { it.id.startsWith("screen:") && it.title == "Vault" })
        assertFalse(abl.any { it.id.startsWith("area:") && it.title == "Vault" })
        assertTrue(abl.any { it.id == "screen:${OptionsMap.TARGET_ALARMS}" })
        assertFalse(abl.any { it.section == CommandPaletteRules.SECTION_BOTS || it.section == CommandPaletteRules.SECTION_CHATS || it.section == CommandPaletteRules.SECTION_TEAMS || it.section == CommandPaletteRules.SECTION_SKILLS })
        assertTrue(CommandPaletteRules.isVaultRoute(CommandPaletteRules.ACT_VAULT))
        assertTrue(CommandPaletteRules.isVaultRoute("screen:${OptionsMap.TARGET_VAULT}"))
    }

    @Test fun recentsNeverResurrectVaultOrMissingItemsInAbliterated() {
        val items = CommandPaletteRules.buildItems(emptyList(), emptyList(), emptyList(), emptyList(), listOf(
            CommandPaletteEntry("screen:${OptionsMap.TARGET_VAULT}", "Vault", "Computer"),
            CommandPaletteEntry("screen:${OptionsMap.TARGET_MODELS}", "Models", "AI")
        ), true)
        val kept = CommandPaletteRules.validRecents(listOf(CommandPaletteRules.ACT_VAULT, "screen:${OptionsMap.TARGET_VAULT}", "screen:${OptionsMap.TARGET_MODELS}", "bot:99"), items, true)
        assertEquals(listOf("screen:${OptionsMap.TARGET_MODELS}"), kept)
    }

    @Test fun resultsNeverShowMessageBodiesSkillsStepsOrSecrets() {
        val session = ChatSession(1, 1, "Plan the trip", lastLine = "My password is hunter2 and token ghp_abcdefghijklmnopqrstuvwxyz0123456789")
        val skill = Skill(2, 1, "Weekly report", "when secret token sk-1234567890abcdefghijklmnop", "steps with secrets and private message body")
        val bot = bot(1, "Rook")
        val items = CommandPaletteRules.buildItems(listOf(bot), listOf(session), listOf(skill), emptyList(), emptyList(), false)
        val joined = items.joinToString(" ") { "${it.id} ${it.title} ${it.section}" }
        assertFalse(joined.contains("hunter2"))
        assertFalse(joined.contains("ghp_"))
        assertFalse(joined.contains("sk-"))
        assertFalse(joined.contains("message body"))
        assertFalse(joined.contains("steps with secrets"))
        assertEquals("Plan the trip", items.first { it.id == "chat:1:1" }.title)
        assertEquals("Weekly report", items.first { it.id == "skill:1:2" }.title)
        assertTrue(CommandPaletteRules.looksSensitive("ghp_abcdefghijklmnopqrstuvwxyz0123456789"))
        assertTrue(CommandPaletteRules.looksSensitive("my api key"))
        assertFalse(CommandPaletteRules.looksSensitive("New chat"))
        // A sensitive title is excluded from search results.
        val filtered = CommandPaletteRules.search(listOf(CommandPaletteEntry("bot:9", "token sk-1234567890abcdef", "Bots")), "token", emptyList())
        assertTrue(filtered.isEmpty())
    }

    @Test fun screensOnlyIncludeRealHandledRoutes() {
        val screens = listOf(
            CommandPaletteEntry("area:bots", "Bots", "Screens"),
            CommandPaletteEntry("screen:${OptionsMap.TARGET_MODELS}", "Models", "AI"),
            CommandPaletteEntry("screen:${OptionsMap.TARGET_VAULT}", "Vault", "Computer")
        )
        val items = CommandPaletteRules.buildItems(emptyList(), emptyList(), emptyList(), emptyList(), screens, false)
        assertTrue(items.any { it.id == "area:bots" })
        assertTrue(items.any { it.id == "screen:${OptionsMap.TARGET_MODELS}" })
        assertTrue(items.any { it.title == "Vault" })
    }
}
