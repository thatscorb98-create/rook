package com.corbin.pocketagent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar
import java.util.TimeZone

class Piece37Test {
    private val rook = Bot(1L, "Rook", "Lead bot.", "blue", false, 10L, true, true)
    private val scout = Bot(2L, "Scout", "Checks pages.", "green", false, 10L, true)
    private val ledger = Bot(3L, "Ledger", "Checks numbers.", "amber", false, 10L, true)
    private val coder = Bot(4L, "Coder", "Writes code.", "violet", false, 10L, true)
    private val writer = Bot(5L, "Writer", "Writes text.", "teal", false, 10L, true)
    private val reviewer = Bot(6L, "Reviewer", "Checks facts.", "red", false, 10L, true)
    private val bots = listOf(rook, scout, ledger, coder, writer, reviewer)

    @Test
    fun groupMembershipLimitsAndNoGroupsInAbliterated() {
        assertNotNull(GroupRules.validateThread("Team", listOf(1L), false))
        assertNull(GroupRules.validateThread("Team", listOf(1L, 2L), false))
        assertNull(GroupRules.validateThread("Team", listOf(1L, 2L, 3L, 4L, 5L, 6L), false))
        assertNotNull(GroupRules.validateThread("Team", listOf(1L, 2L, 3L, 4L, 5L, 6L, 7L), false))
        assertNotNull(GroupRules.validateThread("", listOf(1L, 2L), false))
        assertNotNull(GroupRules.validateThread("x".repeat(41), listOf(1L, 2L), false))
        // Editorial rule: one bot cannot be listed twice to fake a group.
        assertNotNull(GroupRules.validateThread("Team", listOf(1L, 1L), false))
        assertEquals(6, GroupRules.maxBots(false))
        // Abliterated has no groups at all.
        val abl = GroupRules.validateThread("Secret", listOf(1L, 2L), true)
        assertNotNull(abl)
        assertTrue(abl!!.contains("Abliterated"))
        assertEquals(0, GroupRules.maxBots(true))
    }

    @Test
    fun mentionParsingRoutesOneBotEveryoneAndPlainLead() {
        // @Name goes to that one bot only, in order.
        val one = GroupRules.plan("@Scout do X", bots, everyoneReplies = true, lead = rook)
        assertEquals("mention", one.mode)
        assertEquals(listOf("Scout"), one.targets.map { it.name })
        assertTrue(one.skipped.isEmpty())
        // @everyone is a full round, capped at 3.
        val all = GroupRules.plan("@everyone status", bots, everyoneReplies = false, lead = rook)
        assertEquals("everyone", all.mode)
        assertEquals(listOf("Rook", "Scout", "Ledger"), all.targets.map { it.name })
        assertEquals(listOf("Coder", "Writer", "Reviewer"), all.skipped.map { it.name })
        assertTrue(GroupRules.hasEveryone("@everyone status"))
        assertTrue(GroupRules.hasEveryone("hi @Everyone"))
        assertFalse(GroupRules.hasEveryone("@everyoneish"))
        assertFalse(GroupRules.hasEveryone("everyone"))
        // Plain text: lead alone when the group is not set to everyone answers.
        val leadOnly = GroupRules.plan("what is next?", bots, everyoneReplies = false, lead = rook)
        assertEquals("lead", leadOnly.mode)
        assertEquals(listOf("Rook"), leadOnly.targets.map { it.name })
        // A custom lead answers plain text alone.
        val customLead = GroupRules.plan("what is next?", bots, everyoneReplies = false, lead = ledger)
        assertEquals(listOf("Ledger"), customLead.targets.map { it.name })
        // Plain text on an everyone-answers group is a full round, still capped at 3.
        val full = GroupRules.plan("status?", bots, everyoneReplies = true, lead = rook)
        assertEquals("everyone", full.mode)
        assertEquals(GroupRules.MAX_ANSWERS, full.targets.size)
        assertEquals(3, full.skipped.size)
        // @Scouter does not mention Scout, so it falls back to the lead.
        val unknown = GroupRules.plan("@Scouter hi", bots, everyoneReplies = false, lead = rook)
        assertEquals("lead", unknown.mode)
        assertEquals(listOf("Rook"), unknown.targets.map { it.name })
    }

    @Test
    fun threeBotLimitSixtySecondTimeoutAndSkipLines() {
        assertEquals(3, GroupRules.MAX_ANSWERS)
        assertEquals(60_000L, GroupRules.BOT_TIMEOUT_MS)
        val plan = GroupRules.plan("@everyone", bots, true, rook)
        assertEquals(3, plan.targets.size)
        assertEquals(listOf("Coder", "Writer", "Reviewer"), plan.skipped.map { it.name })
        assertTrue(GroupRules.skippedLine(coder).contains("Skipped Coder"))
        assertTrue(GroupRules.skippedLine(coder).contains("at most 3"))
        assertTrue(GroupRules.answerLimitLine("Writer").contains("answer limit reached (3 bots)"))
        val timeout = GroupRules.timeoutLine("Scout")
        assertTrue(timeout.contains("Scout timed out after 60 s"))
        assertTrue(timeout.contains("skipped"))
        // The round guard counts attempts and stops after 3.
        val guard = GroupLoopGuard()
        guard.queueInitial(listOf(2L, 3L, 4L, 5L))
        assertTrue(guard.canAnswer(2L)); guard.markAnswered(2L)
        assertTrue(guard.canAnswer(3L)); guard.markAnswered(3L)
        assertTrue(guard.canAnswer(4L)); guard.markAnswered(4L)
        assertFalse(guard.canAnswer(5L))
        assertFalse(guard.canAnswer(2L))
    }

    @Test
    fun noLoopGuardBlocksBackHandoffsAndRepeats() {
        val guard = GroupLoopGuard(GroupRules.MAX_ANSWERS, GroupRules.MAX_HANDOFFS)
        guard.queueInitial(listOf(scout.id))
        guard.markAnswered(scout.id)
        assertTrue(guard.handoffError(scout.id, scout.id, scout.name)!!.contains("yourself"))
        assertNull(guard.handoffError(scout.id, ledger.id, ledger.name))
        assertTrue(guard.recordHandoff(scout.id, ledger.id))
        // Ledger is already waiting: Scout cannot send again, and no duplicate queue entry.
        assertTrue(guard.handoffError(scout.id, ledger.id, ledger.name)!!.contains("Do not loop"))
        assertFalse(guard.recordHandoff(scout.id, ledger.id))
        guard.markAnswered(ledger.id)
        // Ledger cannot hand back to Scout, which already answered.
        val back = guard.handoffError(ledger.id, scout.id, scout.name)
        assertTrue(back!!.contains("already answered"))
        assertTrue(back.contains("Do not loop"))
        assertFalse(guard.recordHandoff(ledger.id, scout.id))
        assertTrue(guard.handoffError(ledger.id, coder.id, coder.name) == null)
        // Hand-off cap holds even for fresh targets.
        val cap = GroupLoopGuard(GroupRules.MAX_ANSWERS, 1)
        assertTrue(cap.recordHandoff(scout.id, ledger.id))
        val limit = cap.handoffError(ledger.id, coder.id, coder.name)
        assertTrue(limit!!.contains("hand-off limit reached"))
        assertFalse(cap.recordHandoff(ledger.id, coder.id))
    }

    @Test
    fun handoffLineAndTeamCheckPhrase() {
        assertEquals("Scout passed the page check to Ledger", GroupRules.handoffLine(scout, ledger, "the page check"))
        assertEquals("Rook passed the numbers to Ledger", GroupRules.handoffLine(rook, ledger, "the   numbers"))
        // A model sentence still becomes one clean plain line.
        assertEquals("Rook passed the page check to Ledger", GroupRules.handoffLine(rook, ledger, "Ledger, page check: run it now please."))
        assertEquals("Rook passed a piece to Ledger", GroupRules.handoffLine(rook, ledger, "Could you check the whole thing carefully when you get a moment?"))
        assertTrue(GroupRules.isTeamCheck("Rook, check with the team please"))
        assertTrue(GroupRules.isTeamCheck("CHECK WITH THE TEAM"))
        assertFalse(GroupRules.isTeamCheck("check the page"))
    }

    @Test
    fun abliteratedSuppressesGroupsCheckinsAndNotificationsFlag() {
        // Abliterated mode: no groups, no lead check-ins. The UI/Notifier also keeps notifications off in this mode.
        assertNotNull(GroupRules.validateThread("Secret", listOf(1L, 2L), true))
        assertFalse(LeadCheckinRules.canRun(abliterated = true, enabled = true))
        assertFalse(LeadCheckinRules.canRun(abliterated = true, enabled = false))
        assertFalse(LeadCheckinRules.canRun(abliterated = false, enabled = false))
        assertTrue(LeadCheckinRules.canRun(abliterated = false, enabled = true))
        assertTrue(LeadCheckinRules.ABLITERATED_OFF.contains("no groups"))
        assertTrue(LeadCheckinRules.ABLITERATED_OFF.contains("no lead check-ins"))
        // Abliterated plan is never used by the activity (it shows Groups: off), and group save is rejected.
        assertNotNull(GroupRules.validateThread("Team", listOf(rook.id, scout.id), true))
    }

    @Test
    fun leadDefaultsAndCheckinStateUseRealJobAndRoutineState() {
        val plain = listOf(rook.copy(lead = false), scout.copy(lead = false))
        assertEquals("Rook", BotRules.leadOf(plain)!!.name)
        val custom = listOf(rook.copy(lead = false), scout.copy(lead = true))
        assertEquals("Scout", BotRules.leadOf(custom)!!.name)
        val archivedLead = listOf(rook.copy(lead = false), scout.copy(lead = true, archived = true))
        assertEquals("Rook", BotRules.leadOf(archivedLead)!!.name)

        val zone = TimeZone.getTimeZone("UTC")
        val now = Calendar.getInstance(zone).apply {
            set(2026, Calendar.DECEMBER, 26, 7, 30, 0); set(Calendar.MILLISECOND, 0)
        }.timeInMillis
        val today = LeadCheckinRules.nextRunAt(8, 0, now, zone)
        val c = Calendar.getInstance(zone).apply { timeInMillis = today }
        assertEquals(8, c.get(Calendar.HOUR_OF_DAY)); assertEquals(0, c.get(Calendar.MINUTE))
        assertEquals(26, c.get(Calendar.DAY_OF_MONTH))
        // A time already passed rolls to tomorrow.
        val tomorrow = LeadCheckinRules.nextRunAt(7, 0, now, zone)
        assertEquals(27, Calendar.getInstance(zone).apply { timeInMillis = tomorrow }.get(Calendar.DAY_OF_MONTH))
        assertNull(LeadCheckinRules.validate(8, 0))
        assertNotNull(LeadCheckinRules.validate(24, 0))
        assertNotNull(LeadCheckinRules.validate(8, 60))

        val routine = Routine(1L, "Daily ledger", "Sum totals", "DAILY", atHour = 9, atMinute = 0, botId = ledger.id, enabled = true, nextRunAt = today, createdAt = now)
        val last = RoutineRun(1L, 1L, "Daily ledger", ledger.id, today, now, false, "", "Balanced 120 rows", true)
        val line = LeadCheckinRules.botStateLine(ledger, listOf(routine), mapOf(1L to last), zone)
        assertTrue(line.contains("Ledger"))
        assertTrue(line.contains("Checks numbers."))
        assertTrue(line.contains("Daily ledger"))
        assertTrue(line.contains("daily at 09:00"))
        assertTrue(line.contains("Balanced 120 rows"))
        val noRoutines = LeadCheckinRules.botStateLine(scout, emptyList(), emptyMap(), zone)
        assertTrue(noRoutines.contains("no routines yet"))
        val opener = LeadCheckinRules.openerText("Rook", listOf(line))
        assertTrue(opener.startsWith("Rook check-in:"))
        assertTrue(opener.contains("status and one next step"))
        assertTrue(opener.contains("Daily ledger"))
    }
}
