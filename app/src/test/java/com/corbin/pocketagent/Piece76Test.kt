package com.corbin.pocketagent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Piece 76: proactive follow-ups rules. Mirrors desktop/test/follow-ups.test.js. */
class Piece76Test {
    private val now = 1_798_000_000_000L // fixed clock, daytime
    private val hour = 60L * 60L * 1000L

    private class FakeStore(initial: List<FollowUpRow> = emptyList(), var settings: FollowUpSettings = FollowUpSettings()) : FollowUpStore {
        val rows = initial.toMutableList()
        var writes = 0
        var nextId = (initial.maxOfOrNull { it.id } ?: 0L) + 1L
        override fun allFollowUps(): List<FollowUpRow> = rows.toList()
        override fun insertFollowUp(row: FollowUpRow): FollowUpRow {
            val saved = row.copy(id = nextId++)
            rows.add(saved)
            writes++
            return saved
        }
        override fun updateFollowUp(row: FollowUpRow): FollowUpRow? {
            val i = rows.indexOfFirst { it.id == row.id }
            if (i < 0) return null
            rows[i] = row
            writes++
            return row
        }
        override fun followUpSettings(): FollowUpSettings = settings
        override fun saveFollowUpSettings(settings: FollowUpSettings) { this.settings = settings; writes++ }
    }

    private fun event(type: String, botId: Long = 1L, sourceId: Long = 1L, startedAt: Long = now - hour) = FollowUpEvent(
        type = type, dedupeKey = FollowUpRules.dedupeKey(type, botId, sourceId), botId = botId, botName = "Bot $botId",
        sourceId = sourceId, title = "a real item", nextStep = FollowUpRules.defaultNextStep(type),
        startedAt = startedAt, chat = "Chat", action = "run:$sourceId"
    )

    private fun controller(store: FakeStore, list: MutableList<FollowUpEvent>, incognito: Boolean = false) =
        FollowUpController(store, incognito = { incognito }, clock = { now }, events = { list.toList() })

    @Test fun nothingRealMeansNoFollowUpIsInvented() {
        val store = FakeStore()
        val events = mutableListOf<FollowUpEvent>()
        val c = controller(store, events)
        assertEquals(0, c.sync(now))
        assertEquals(0, store.rows.size)
        assertTrue(c.state(0, now).items.isEmpty())
        assertEquals(FollowUpRules.EMPTY, FollowUpRules.EMPTY)
    }

    @Test fun realFailedRunMakesOneFollowUpInBotVoiceWithNextStepAndThreeButtons() {
        val store = FakeStore()
        val events = mutableListOf(event(FollowUpRules.TYPE_RUN_FAILED))
        val c = controller(store, events)
        assertEquals(1, c.sync(now))
        val st = c.state(0, now)
        assertEquals(1, st.items.size)
        val it = st.items[0]
        assertEquals(FollowUpRules.TYPE_RUN_FAILED, it.type)
        assertTrue(it.message.contains("couldn't finish"))
        assertTrue(it.message.contains("run it again"))
        assertEquals("Run it again.", it.nextStep)
        assertTrue(it.whyLabel.isNotBlank())
        assertTrue(it.startedText.isNotBlank())
        assertEquals("Do it", FollowUpRules.BUTTON_DO)
        assertEquals("Not now", FollowUpRules.BUTTON_NOT_NOW)
        assertEquals("Drop", FollowUpRules.BUTTON_DROP)
    }

    @Test fun allFiveRealEventKindsAreSupported() {
        val runs = listOf(
            RunRecord(1, 1, "Rook", "Book a table", now - hour, 2, "", RunQueueStatus.FAILED, "network error", now - hour, false, false, false, "chat"),
            RunRecord(2, 2, "Scout", "Look this up", now - hour, 8, "", RunQueueStatus.DONE, "I hit the step limit while looking this up", now - hour, false, false, false, "chat")
        )
        val approvals = listOf(
            ApprovalRecord(3, "Send the report", "mail", "", "waiting", now - 30 * 60 * 1000L, 0L),
            ApprovalRecord(4, "Send the invoice", "mail", "", "waiting", now - 61 * 60 * 1000L, 0L)
        )
        val alarms = listOf(
            AlarmItem(id = 5, type = "reminder", label = "Call the dentist", lastRangAt = now - 30 * 60 * 1000L),
            AlarmItem(id = 6, type = "reminder", label = "Pick up the parcel", lastRangAt = now - 61 * 60 * 1000L)
        )
        val messages = listOf(
            FollowUpMessage(7, 3, "Writer", "assistant", "Draft: Hi Sam, here is the update.", now - 3 * hour),
            FollowUpMessage(8, 3, "Writer", "user", "yes send it", now - 2 * hour),
            FollowUpMessage(9, 4, "Rook", "assistant", "I could not finish the task because the file was locked.", now - 2 * hour)
        )
        val events = FollowUpRules.eventsFrom(runs, approvals, alarms, messages, now)
        val types = events.map { it.type }.toSet()
        assertTrue(types.contains(FollowUpRules.TYPE_RUN_FAILED))
        assertTrue(types.contains(FollowUpRules.TYPE_STEP_LIMIT))
        assertTrue(types.contains(FollowUpRules.TYPE_APPROVAL_WAITING))
        assertTrue(types.contains(FollowUpRules.TYPE_DRAFT_UNSENT))
        assertTrue(types.contains(FollowUpRules.TYPE_REMINDER_MISSED))
        assertTrue(types.contains(FollowUpRules.TYPE_TASK_UNFINISHED))
        // Under one hour is not a follow-up yet: only 1 of 2 approvals and 1 of 2 reminders qualify.
        assertEquals(1, events.count { it.type == FollowUpRules.TYPE_APPROVAL_WAITING })
        assertEquals(1, events.count { it.type == FollowUpRules.TYPE_REMINDER_MISSED })
    }

    @Test fun neverSendsTheSameFollowUpTwice() {
        val store = FakeStore()
        val events = mutableListOf(event(FollowUpRules.TYPE_RUN_FAILED))
        val c = controller(store, events)
        assertEquals(1, c.sync(now))
        assertEquals(0, c.sync(now))
        assertEquals(0, c.sync(now + hour))
        assertEquals(1, store.rows.size)
    }

    @Test fun capOfTwoOpenPerBot() {
        val store = FakeStore()
        val events = mutableListOf<FollowUpEvent>()
        for (i in 1..4) events.add(event(FollowUpRules.TYPE_RUN_FAILED, botId = 1L, sourceId = i.toLong(), startedAt = now - hour + i))
        val c = controller(store, events)
        assertEquals(2, c.sync(now))
        assertEquals(2, c.state(0, now).items.size)
        // A different bot still has room, until the daily cap.
        events.add(event(FollowUpRules.TYPE_RUN_FAILED, botId = 2L, sourceId = 9L))
        assertEquals(1, c.sync(now))
        assertEquals(3, c.state(0, now).items.size)
    }

    @Test fun dailyMaxOfThreeAcrossAllBots() {
        val store = FakeStore()
        val events = mutableListOf<FollowUpEvent>()
        for (i in 1..4) events.add(event(FollowUpRules.TYPE_RUN_FAILED, botId = i.toLong(), sourceId = i.toLong(), startedAt = now - hour + i))
        val c = controller(store, events)
        assertEquals(3, c.sync(now))
        val st = c.state(0, now)
        assertEquals(3, st.items.size)
        assertEquals(3, st.dailyUsed)
        assertTrue(st.capLine.contains("3 of 3"))
        assertTrue(st.capLine.contains("tomorrow"))
        // Next day the limit resets and the blocked fourth real event can be created.
        val nextDay = now + 24 * hour
        assertEquals(1, c.sync(nextDay))
    }

    @Test fun snoozeHidesUntilDueThenComesBackOpen() {
        val store = FakeStore()
        val events = mutableListOf(event(FollowUpRules.TYPE_RUN_FAILED))
        val c = controller(store, events)
        c.sync(now)
        val id = c.state(0, now).items[0].id
        val out = c.snooze(id, FollowUpRules.SNOOZE_1H_KEY, now)
        assertTrue(out.ok)
        assertEquals(now + hour, out.until)
        assertEquals(0, c.state(0, now).items.size)
        assertEquals(1, c.state(0, now).snoozedCount)
        assertEquals(0, c.state(0, now + 30 * 60 * 1000L).items.size)
        val back = c.state(0, now + hour + 1L)
        assertEquals(1, back.items.size)
        assertEquals(id, back.items[0].id)
        assertEquals(0, back.snoozedCount)
        // Snoozed item is kept, not deleted.
        assertEquals(1, store.rows.size)
    }

    @Test fun dropIsPermanentAndSyncNeverRecreatesIt() {
        val store = FakeStore()
        val events = mutableListOf(event(FollowUpRules.TYPE_RUN_FAILED))
        val c = controller(store, events)
        c.sync(now)
        val id = c.state(0, now).items[0].id
        assertTrue(c.drop(id, now).ok)
        assertEquals(0, c.state(0, now).items.size)
        assertEquals(1, c.state(0, now).droppedCount)
        assertEquals(0, c.sync(now + 2 * hour))
        assertEquals(1, store.rows.size)
        assertEquals(FollowUpRules.STATUS_DROPPED, store.rows[0].status)
        assertFalse(c.snooze(id, FollowUpRules.SNOOZE_1H_KEY, now).ok)
    }

    @Test fun quietHoursDefaultOffAndBlockWhenOn() {
        val store = FakeStore()
        val events = mutableListOf(event(FollowUpRules.TYPE_RUN_FAILED))
        val c = controller(store, events)
        assertFalse(c.state(0, now).quietEnabled)
        assertEquals(22, c.state(0, now).quietStart)
        assertEquals(7, c.state(0, now).quietEnd)
        val late = java.util.Calendar.getInstance().apply {
            timeInMillis = now
            set(java.util.Calendar.HOUR_OF_DAY, 23)
            set(java.util.Calendar.MINUTE, 0)
        }.timeInMillis
        c.sync(late)
        assertEquals(1, c.state(0, late).items.size) // off by default
        val store2 = FakeStore()
        val c2 = controller(store2, events)
        assertTrue(c2.setQuiet(true))
        assertEquals(0, c2.sync(late))
        assertEquals(0, c2.state(0, late).items.size)
    }

    @Test fun abliteratedWritesAndShowsNothing() {
        val store = FakeStore()
        val events = mutableListOf(event(FollowUpRules.TYPE_RUN_FAILED))
        val c = controller(store, events, incognito = true)
        assertEquals(0, c.sync(now))
        val st = c.state(0, now)
        assertTrue(st.off)
        assertTrue(st.items.isEmpty())
        assertEquals(FollowUpRules.OFF_LINE, st.line)
        assertTrue(st.body.contains("Nothing"))
        assertFalse(c.snooze(1, FollowUpRules.SNOOZE_1H_KEY, now).ok)
        assertFalse(c.drop(1, now).ok)
        assertFalse(c.doIt(1, now).ok)
        assertFalse(c.setQuiet(true))
        assertEquals(0, store.writes)
        assertEquals(0, store.rows.size)
    }

    @Test fun doItClosesTheFollowUpAndRecordsTheRealResultLine() {
        val store = FakeStore()
        val events = mutableListOf(event(FollowUpRules.TYPE_RUN_FAILED))
        val c = controller(store, events)
        c.sync(now)
        val id = c.state(0, now).items[0].id
        val out = c.doIt(id, now, resultLine = "Started again. The result will land in chat.")
        assertTrue(out.ok)
        assertEquals(FollowUpRules.STATUS_DONE, out.updated?.status)
        assertEquals("Started again. The result will land in chat.", out.updated?.resultLine)
        assertEquals(0, c.state(0, now).items.size)
        assertEquals(0, c.sync(now + hour))
        assertFalse(c.doIt(id, now).ok)
    }

    @Test fun filesAreWiredForPiece76() {
        val db = java.io.File("src/main/java/com/corbin/pocketagent/MemoryDb.kt").readText()
        assertTrue(db.contains("VERSION = 36"))
        assertTrue(db.contains("CREATE TABLE IF NOT EXISTS follow_ups"))
        val gradle = java.io.File("build.gradle.kts").takeIf { it.exists() }?.readText() ?: java.io.File("app/build.gradle.kts").readText()
        assertTrue(gradle.contains("versionCode = 104"))
        assertTrue(gradle.contains("versionName = \"1.79.0\""))
        val manifest = java.io.File("src/main/AndroidManifest.xml").readText()
        assertTrue(manifest.contains(".FollowUpsActivity"))
    }
}
