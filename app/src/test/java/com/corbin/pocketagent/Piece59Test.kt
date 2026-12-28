package com.corbin.pocketagent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Calendar

class Piece59Test {
    private fun bot(name: String = "Rook", job: String = "", paused: Boolean = false) =
        Bot(1L, name, job, "blue", paused = paused)

    @Test
    fun initialsUseTheNameOneOrTwoWordsAndSafeFallback() {
        assertEquals("RO", BotPresenceRules.initials("Rook"))
        assertEquals("BA", BotPresenceRules.initials("Bob's Auto"))
        assertEquals("RC", BotPresenceRules.initials("  reach   coach "))
        assertEquals("R", BotPresenceRules.initials(""))
        assertEquals("R", BotPresenceRules.initials("   "))
    }

    @Test
    fun statusPrefersPausedThenWaitingThenWorkingThenIdle() {
        assertEquals("paused", BotPresenceRules.status(bot(paused = true), 3, true).key)
        assertEquals("Paused", BotPresenceRules.status(bot(paused = true), 3, true).label)
        val waiting = BotPresenceRules.status(bot(), 3, true)
        assertEquals("waiting", waiting.key)
        assertEquals("Waiting on you", waiting.label)
        assertEquals(3, waiting.waiting)
        assertEquals("Waiting on you · 3 approvals waiting", BotPresenceRules.waitingLine(waiting))
        assertEquals("working", BotPresenceRules.status(bot(), 0, true).key)
        assertEquals("idle", BotPresenceRules.status(bot(), 0, false).key)
        assertEquals("idle", BotPresenceRules.status(bot(), -2, false).key)
        assertEquals("Working", BotPresenceRules.waitingLine(BotPresenceRules.status(bot(), 0, true)))
    }

    @Test
    fun waitingCountMatchesApprovalsByBotIdOrNameAndPurposeFillsBlankJob() {
        val now = 1_000L
        val rows = listOf(
            ApprovalRecord(1, "Send email", "a@b.c", "{}", "waiting", now, 0, 4, "Other"),
            ApprovalRecord(2, "Send SMS", "555", "{}", "waiting", now, 0, 9, "Reach Coach"),
            ApprovalRecord(3, "Send email", "x@y.z", "{}", "waiting", now, 0, 2, "Rook")
        )
        assertEquals(2, BotPresenceRules.waitingFor(rows, 4, "Reach Coach"))
        assertEquals(0, BotPresenceRules.waitingFor(rows, 7, "Nobody"))
        assertTrue(BotPresenceRules.workingFor(listOf(TaskItem(1, "Find leads", TaskStatus.WORKING, "", now))))
        assertFalse(BotPresenceRules.workingFor(listOf(TaskItem(1, "Find leads", TaskStatus.OPEN, "", now))))
        assertEquals("Finds local leads.", BotPresenceRules.purpose("  Finds   local leads. "))
        assertEquals("Here when you need help.", BotPresenceRules.purpose("   "))
    }

    @Test
    fun daySeparatorsGroupMessagesByLocalDayWithTodayAndYesterday() {
        val cal = Calendar.getInstance()
        cal.set(2026, Calendar.NOVEMBER, 23, 12, 0, 0)
        cal.set(Calendar.MILLISECOND, 0)
        val now = cal.timeInMillis
        val yesterday = now - 24L * 60 * 60 * 1000
        val older = now - 5L * 24 * 60 * 60 * 1000
        assertEquals("Today", ChatDayRules.label(now, now))
        assertEquals("Yesterday", ChatDayRules.label(yesterday, now))
        assertTrue(ChatDayRules.label(older, now).contains("Nov"))
        val rows = listOf(
            ChatMessage("user", "one", at = yesterday),
            ChatMessage("assistant", "two", at = yesterday + 1000),
            ChatMessage("user", "three", at = now),
            ChatMessage("assistant", "four", at = now + 1000)
        )
        val items = ChatDayRules.withHeaders(rows, now)
        val days = items.filterIsInstance<UiItem.Day>()
        assertEquals(2, days.size)
        assertEquals("Yesterday", days[0].label)
        assertEquals("Today", days[1].label)
        assertEquals(6, items.size)
        assertEquals(4, items.count { it is UiItem.User || it is UiItem.Agent })
        // A new live message gets a Today header only once.
        val withoutToday = listOf(UiItem.Day("Yesterday", "y"), UiItem.User("old"))
        assertNotNull(ChatDayRules.todayHeaderIfNeeded(withoutToday, now))
        val withToday = withoutToday + UiItem.Day("Today", ChatDayRules.key(now))
        assertNull(ChatDayRules.todayHeaderIfNeeded(withToday, now))
    }

    @Test
    fun phoneBotsAndChatFilesCarryTheLookPassWiring() {
        val root = listOf(File("src/main"), File("app/src/main"), File("repo46/app/src/main")).firstOrNull { it.exists() }
        assertNotNull(root)
        val botScreens = File(root, "java/com/corbin/pocketagent/BotScreens.kt").readText()
        assertTrue(botScreens.contains("Ui.avatar(this, b.name, b.color, 42f, d)"))
        assertTrue(botScreens.contains("BotPresenceRules.waitingFor(waitingNow, b.id, b.name)"))
        assertTrue(botScreens.contains("BotPresenceRules.waitingLine(presence)"))
        val main = File(root, "java/com/corbin/pocketagent/MainActivity.kt").readText()
        assertTrue(main.contains("botAvatarText = findViewById(R.id.botAvatarText)"))
        assertTrue(main.contains("ChatDayRules.withHeaders(saved)"))
        val adapter = File(root, "java/com/corbin/pocketagent/ChatAdapter.kt").readText()
        assertTrue(adapter.contains("is UiItem.Day -> 13"))
        assertTrue("tiny raw-call icon kept exactly", adapter.contains("toggle.text = \"...\""))
        val xml = File(root, "res/layout/activity_main.xml").readText()
        assertTrue(xml.contains("android:id=\"@+id/botAvatarText\""))
        val manifest = File(root, "AndroidManifest.xml").readText()
        assertTrue("Approval inbox is reachable from the options hub", manifest.contains("android:name=\".ApprovalInboxActivity\""))
    }
}
