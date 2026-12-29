package com.corbin.pocketagent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class Piece43Test {
    private val rook = Bot(1, "Rook", "Lead", "blue", lead = true)
    private val scout = Bot(2, "Scout", "Research", "green")
    private val ledger = Bot(3, "Ledger", "Money", "amber")
    private val bots = listOf(rook, scout, ledger)

    @Test fun syncGroupsKindAndReservedCheckinRecord() {
        assertTrue(SyncRules.KINDS.contains("groups"))
        assertTrue(SyncRules.KINDS.contains("handoffs"))
        assertEquals("routines", SyncRules.KINDS.last())
        assertEquals("settings-checkin", SyncRules.CHECKIN_RECORD_ID)
        assertTrue(SyncRules.isCheckinRecord(SyncRules.CHECKIN_RECORD_ID))
        assertFalse(SyncRules.isCheckinRecord("AB12-groups-7"))
    }

    @Test fun phoneGroupRulesRoutingAndCapMatchDesktop() {
        assertEquals(listOf(rook, scout, ledger), GroupRules.targets("hello team", bots, true, rook))
        assertEquals(listOf(rook), GroupRules.targets("hello team", bots, false, rook))
        assertEquals(listOf(scout), GroupRules.targets("@Scout check this", bots, false, rook))
        val all = GroupRules.plan("@everyone go", listOf(rook, scout, ledger) + Bot(4, "Fourth", "q", "teal"), true, rook)
        assertEquals(GroupRules.MAX_ANSWERS, all.targets.size)
        assertEquals(1, all.skipped.size)
    }

    @Test fun phoneGroupGuardStopsLoopsAndCapsAnswers() {
        val guard = GroupLoopGuard()
        guard.queueInitial(listOf(rook.id, scout.id))
        assertTrue(guard.canAnswer(rook.id))
        guard.markAnswered(rook.id)
        assertTrue(guard.handoffError(rook.id, rook.id, "Rook")!!.contains("cannot send a message to yourself"))
        assertTrue(guard.handoffError(rook.id, scout.id, "Scout")!!.contains("already waiting"))
        assertNull(guard.handoffError(rook.id, ledger.id, "Ledger"))
        assertTrue(guard.recordHandoff(rook.id, ledger.id))
        guard.markAnswered(scout.id)
        guard.markAnswered(ledger.id)
        assertFalse(guard.canAnswer(999L))
        assertTrue(guard.handoffError(scout.id, rook.id, "Rook")!!.contains("already answered"))
    }

    @Test fun phoneGroupWordingMatchesDesktop() {
        assertEquals("Scout passed the page check to Ledger", GroupRules.handoffLine(scout, ledger, "page check"))
        assertEquals("Rook timed out after 60 s and was skipped.", GroupRules.timeoutLine("Rook"))
        assertEquals("Skipped Scout: answer limit reached (3 bots). Waiting for Corbin.", GroupRules.answerLimitLine("Scout"))
        assertEquals("Abliterated mode has no groups.", GroupRules.validateThread("Team", listOf(1, 2), true))
        assertNull(GroupRules.validateThread("Team", listOf(1, 2), false))
    }

    @Test fun phoneCheckinWordingAndValidation() {
        val opener = LeadCheckinRules.openerText("Rook", listOf("Scout: job = Research; routines: none"))
        assertEquals("Rook check-in: please share your status and one next step.\n- Scout: job = Research; routines: none", opener)
        assertEquals("Hour must be 0 to 23.", LeadCheckinRules.validate(24, 0))
        assertEquals("Minute must be 0 to 59.", LeadCheckinRules.validate(8, 60))
        assertNull(LeadCheckinRules.validate(8, 0))
        assertFalse(LeadCheckinRules.canRun(true, true))
        assertTrue(LeadCheckinRules.canRun(false, true))
        assertEquals(0L, LeadCheckinConfig().updatedAt)
    }

    @Test fun phoneGroupThreadCarriesUpdatedAtForSync() {
        val t = GroupThread(7, "Team", listOf(1, 2), createdAt = 100L, everyoneReplies = true, updatedAt = 250L)
        assertEquals(250L, t.updatedAt)
        assertTrue(t.everyoneReplies)
    }
}
