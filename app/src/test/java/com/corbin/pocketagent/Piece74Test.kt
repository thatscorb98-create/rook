package com.corbin.pocketagent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class Piece74Test {
    @Test fun titleSuggestionUsesFirstRealExchangeAndKeepsSmallWords() {
        assertEquals("Find the cheapest flights to Denver", ChatOrgRules.suggestTitle("Hi, can you find the cheapest flights to Denver?"))
        assertEquals("Plan a trip to Denver", ChatOrgRules.suggestTitle("please plan a trip to Denver"))
        assertEquals("New chat", ChatOrgRules.suggestTitle("   "))
        assertEquals("Hello", ChatOrgRules.suggestTitle("hello"))
        val messages = listOf(
            ChatMessage("assistant", "Hi Corbin. I'm Rook."),
            ChatMessage("user", "Lease dates for new office"),
            ChatMessage("assistant", "Done")
        )
        assertEquals("Lease dates for new office", ChatOrgRules.suggestTitleFromMessages(messages))
    }

    @Test fun groupingPutsTodayYesterdayWeekAndOlderWithPinnedFirst() {
        val now = 1_800_000_000_000L
        val today = now - 60_000L
        val yesterday = now - ChatOrgRules.DAY_MS
        val week = now - 3L * ChatOrgRules.DAY_MS
        val older = now - 20L * ChatOrgRules.DAY_MS
        val sessions = listOf(
            ChatSession(1, 1, "Old", updatedAt = older),
            ChatSession(2, 1, "Week", updatedAt = week),
            ChatSession(3, 1, "Today", updatedAt = today),
            ChatSession(4, 1, "Yesterday", updatedAt = yesterday),
            ChatSession(5, 1, "Hidden", hidden = true, updatedAt = today),
            ChatSession(6, 1, "Pinned old", pinned = true, updatedAt = older)
        )
        val groups = ChatOrgRules.groupChats(sessions, now)
        assertEquals(listOf("Today", "Yesterday", "This week", "Older"), groups.map { it.first })
        assertEquals("Today", groups.first { it.first == "Today" }.second.first().title)
        assertEquals(listOf("Pinned old", "Old"), groups.first { it.first == "Older" }.second.map { it.title })
        assertFalse(groups.flatMap { it.second }.any { it.title == "Hidden" })
    }

    @Test fun findMatchesGivesRealOffsetsCountAndWrap() {
        val messages = listOf(
            ChatMessage("user", "Denver flights and Denver hotels"),
            ChatMessage("assistant", "Check denver weather")
        )
        val matches = ChatOrgRules.findMatches(messages, "denver")
        assertEquals(3, matches.size)
        assertEquals(FindMatch(0, 0, 6), matches[0])
        assertEquals(FindMatch(0, 19, 6), matches[1])
        assertEquals(FindMatch(1, 6, 6), matches[2])
        assertTrue(ChatOrgRules.findMatches(messages, "   ").isEmpty())
        assertEquals(1, ChatOrgRules.stepMatch(matches, 0, 1))
        assertEquals(0, ChatOrgRules.stepMatch(matches, 2, 1))
        assertEquals(2, ChatOrgRules.stepMatch(matches, 0, -1))
        assertEquals(-1, ChatOrgRules.stepMatch(emptyList(), 0, 1))
    }

    @Test fun sectionsPinHideAndOrderHold() {
        val bots = listOf(
            Bot(1, "Rook", "Primary", "blue", lead = true, section = "Daily", order = 2),
            Bot(2, "Scout", "Finds facts", "green", section = "Daily", order = 0),
            Bot(3, "Ledger", "Checks numbers", "amber", section = "Work", pinned = true, order = 2),
            Bot(4, "Helper", "Holds notes", "teal", section = "Work", order = 1),
            Bot(5, "Secret", "Hidden bot", "red", section = "Daily", hidden = true)
        )
        val sections = ChatOrgRules.organizeBots(bots)
        assertEquals(listOf("Daily", "Work"), sections.map { it.name })
        assertEquals(listOf("Scout", "Rook"), sections[0].bots.map { it.name })
        assertEquals(listOf("Ledger", "Helper"), sections[1].bots.map { it.name })
        assertFalse(sections.flatMap { it.bots }.any { it.id == 5L })
        assertEquals(listOf(1L to 0, 2L to 1), ChatOrgRules.moveBot(bots, 1, -1))
        val withHidden = ChatOrgRules.organizeBots(bots, includeHidden = true)
        assertTrue(withHidden.flatMap { it.bots }.any { it.id == 5L })
    }

    @Test fun unreadTotalsAddUpAcrossSessionsAndWaiting() {
        val sessions = listOf(
            ChatSession(1, 1, "A", unread = 2),
            ChatSession(2, 1, "B", unread = 1),
            ChatSession(3, 2, "C", unread = 3),
            ChatSession(4, 1, "Hidden", hidden = true, unread = 9)
        )
        assertEquals(3, ChatOrgRules.unreadForBot(sessions, 1))
        assertEquals(6, ChatOrgRules.totalUnread(sessions))
        assertEquals(8, ChatOrgRules.totalUnread(sessions, 2))
    }

    @Test fun liveStatesUsePersonVoice() {
        val bot = Bot(1, "Rook", "Runs chat, memory and files", "blue")
        val waiting = ChatOrgRules.liveState(bot, emptyList(), 1, false)
        assertEquals("Waiting for you", waiting.label)
        assertTrue(waiting.line.contains("approval"))
        val working = ChatOrgRules.liveState(bot, listOf(RunRecord(1, 1, "Rook", "Plan a trip to Denver", 0, 1, "Checking flights", RunQueueStatus.RUNNING, "", 0, false, false, false, "test")), 0, false)
        assertEquals("Working", working.label)
        assertEquals("checking flights", working.line)
        val idle = ChatOrgRules.liveState(bot, emptyList(), 0, false)
        assertEquals("Idle", idle.label)
        assertEquals("runs chat, memory and files", idle.line)
    }

    @Test fun deleteKeepsBotMemoryAndNewSessionUsesIt() {
        val backend = InMemoryBackend()
        val memory = MemoryService(backend, incognito = { false }, clock = { 1000L }, botId = 1)
        memory.remember("Corbin likes tea")
        val first = memory.newSession()
        memory.saveMessage("user", "Find flights to Denver")
        memory.saveMessage("assistant", "I found three.")
        assertNotNull(memory.currentSession())
        assertTrue(memory.sessions().any { it.id == first && it.title.contains("flights") })
        memory.deleteSession(first)
        assertTrue(memory.sessions().isEmpty())
        assertEquals(listOf("Corbin likes tea"), memory.recall("tea"))
        val second = memory.newSession()
        assertTrue(second > first)
        memory.saveMessage("user", "Plan a trip to Denver")
        assertEquals("Plan a trip to Denver", memory.currentSession()!!.title)
        assertTrue(memory.promptBlock("tea").contains("Corbin likes tea"))
    }

    @Test fun abliteratedWritesNoSessionsOrMessages() {
        val backend = InMemoryBackend()
        val memory = MemoryService(backend, incognito = { true }, clock = { 1000L }, botId = 1)
        assertEquals(0L, memory.newSession())
        memory.saveMessage("user", "secret chat")
        memory.saveMessage("assistant", "secret answer")
        assertTrue(memory.sessions(includeHidden = true).isEmpty())
        assertTrue(memory.recentMessages(20).isEmpty())
        assertTrue(backend.sessions(includeHidden = true).isEmpty())
    }
}
