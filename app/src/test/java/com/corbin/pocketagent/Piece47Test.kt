package com.corbin.pocketagent

import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class Piece47Test {
    private class InboxStore : ApprovalStore {
        val rows = mutableListOf<ApprovalRecord>()
        val history = mutableListOf<ApprovalHistoryEntry>()
        private var next = 1L
        override fun addApproval(what: String, target: String, payload: String, made: Long): Long =
            addApprovalFull(what, target, payload, made, 1L, "Rook", "Chat", "medium")
        override fun addApprovalFull(what: String, target: String, payload: String, made: Long, botId: Long, botName: String, chat: String, risk: String): Long {
            val id = next++
            rows.add(ApprovalRecord(id, what, target, payload, "waiting", made, 0L, botId, botName, chat, risk, 0L))
            return id
        }
        override fun setApprovalStatus(id: Long, status: String, decided: Long) {
            val i = rows.indexOfFirst { it.id == id }
            if (i >= 0) rows[i] = rows[i].copy(status = status, decided = decided, snoozeUntil = if (status == "snoozed") rows[i].snoozeUntil else 0L)
        }
        override fun setApprovalSnooze(id: Long, until: Long, decided: Long) {
            val i = rows.indexOfFirst { it.id == id }
            if (i >= 0) rows[i] = rows[i].copy(status = "snoozed", decided = decided, snoozeUntil = until)
        }
        override fun waitingApprovals(): List<ApprovalRecord> = rows.filter { it.status == "waiting" }
        override fun waitingApprovalsAt(now: Long): List<ApprovalRecord> {
            for (i in rows.indices) {
                val r = rows[i]
                if (r.status == "snoozed" && r.snoozeUntil > 0L && r.snoozeUntil <= now) rows[i] = r.copy(status = "waiting", decided = 0L, snoozeUntil = 0L)
            }
            return rows.filter { it.status == "waiting" }.sortedBy { it.id }
        }
        override fun approvals(): List<ApprovalRecord> = rows.toList()
        override fun approvalHistory(): List<ApprovalHistoryEntry> = history.toList()
        override fun addApprovalHistory(entry: ApprovalHistoryEntry): Long {
            val id = history.size + 1L
            history.add(entry.copy(id = id))
            return id
        }
    }

    private fun req(botId: Long = 2L, botName: String = "Scout", chat: String = "Scout chat") = ApprovalRequest(
        tool = "gmail_send",
        action = "Send email to ada@example.com",
        target = "Gmail",
        detail = "Subject: Dues\nPlease pay 50",
        argsJson = """{"to":"ada@example.com","subject":"Dues","body":"Please pay 50"}""",
        botId = botId,
        botName = botName,
        chat = chat
    )

    private class Harness(
        val store: InboxStore = InboxStore(),
        val registry: ApprovalRegistry = ApprovalRegistry(),
        var now: Long = 1_000_000L
    ) {
        val gate = ApprovalGate(store, { false }, { now }, show = { _, rec ->
            val uiId = if (rec.id > 0) rec.id else registry.newTransientId()
            val d = registry.register(uiId)
            try { d.await() } finally { registry.decide(uiId, false) }
        })
        val controller = ApprovalInboxController(store, registry, { false }, { now })
    }

    @After
    fun clearBridge() {
        ApprovalBridge.gate = null
        ApprovalBridge.registry = null
        ApprovalBridge.autoApprove = false
    }

    @Test
    fun approveFromInboxRunsTheRealGateAction() = runBlocking {
        val h = Harness()
        var ran = 0
        var result = ""
        val job = launch {
            result = h.gate.runEffect(req()) { ran++; "sent" }
        }
        var guard = 0
        while (h.store.waitingApprovalsAt(h.now).isEmpty() && guard++ < 100) delay(10)
        val rec = h.controller.waiting().single()
        assertEquals("Scout", rec.botName)
        assertEquals("Scout chat", rec.chat)
        assertEquals("medium", rec.risk)
        assertEquals(0, ran)
        val r = h.controller.approve(rec.id)
        job.join()
        assertTrue(r.ok)
        assertEquals(1, ran)
        assertEquals("sent", result)
        val stored = h.store.approvals().single()
        assertEquals("approved", stored.status)
        assertTrue(stored.decided > 0L)
        assertTrue(h.controller.waiting().isEmpty())
        val hist = h.controller.history().single()
        assertEquals("approved", hist.action)
        assertEquals("Scout", hist.botName)
        assertEquals("Send email to ada@example.com", hist.what)
        assertEquals("Approved", ApprovalInboxRules.historyTitle(hist.action))
    }

    @Test
    fun denyFromInboxStopsTheRealGateAction() = runBlocking {
        val h = Harness()
        var ran = 0
        var result = ""
        val job = launch {
            result = h.gate.runEffect(req()) { ran++; "sent" }
        }
        var guard = 0
        while (h.store.waitingApprovalsAt(h.now).isEmpty() && guard++ < 100) delay(10)
        val rec = h.controller.waiting().single()
        val r = h.controller.deny(rec.id)
        job.join()
        assertTrue(r.ok)
        assertEquals(0, ran)
        assertTrue(result.startsWith("Denied: cancelled"))
        assertEquals("denied", h.store.approvals().single().status)
        assertEquals("denied", h.controller.history().single().action)
        assertTrue(h.controller.waiting().isEmpty())
    }

    @Test
    fun snoozedItemLeavesWaitingAndReturnsWhenExpired() = runBlocking {
        val h = Harness()
        var ran = 0
        val job = launch { h.gate.runEffect(req()) { ran++; "sent" } }
        var guard = 0
        while (h.store.waitingApprovalsAt(h.now).isEmpty() && guard++ < 100) delay(10)
        val rec = h.controller.waiting().single()
        assertTrue(h.controller.snooze(rec.id, ApprovalInboxRules.SNOOZE_15_KEY))
        assertEquals("snoozed", h.store.approvals().single().status)
        assertTrue(h.controller.waiting().isEmpty())
        assertEquals("snoozed", h.controller.history().single().action)
        val until = h.store.approvals().single().snoozeUntil
        assertEquals(h.now + 15L * 60_000L, until)
        h.now = until - 1L
        assertTrue(h.controller.waiting().isEmpty())
        h.now = until + 1L
        val back = h.controller.waiting().single()
        assertEquals(rec.id, back.id)
        assertEquals("waiting", back.status)
        assertTrue(h.controller.approve(back.id).ok)
        job.join()
        assertEquals(1, ran)
    }

    @Test
    fun dismissedItemCancelsAndAppearsInHistory() = runBlocking {
        val h = Harness()
        var ran = 0
        var result = ""
        val job = launch { result = h.gate.runEffect(req()) { ran++; "sent" } }
        var guard = 0
        while (h.store.waitingApprovalsAt(h.now).isEmpty() && guard++ < 100) delay(10)
        val rec = h.controller.waiting().single()
        assertTrue(h.controller.dismiss(rec.id))
        job.join()
        assertEquals(0, ran)
        assertTrue(result.startsWith("Denied: cancelled"))
        assertEquals("dismissed", h.store.approvals().single().status)
        assertTrue(h.controller.waiting().isEmpty())
        val hist = h.controller.history()
        assertEquals(1, hist.size)
        assertEquals("dismissed", hist.single().action)
        assertEquals("Scout", hist.single().botName)
        assertEquals("Dismissed", ApprovalInboxRules.historyTitle(hist.single().action))
    }

    @Test
    fun abliteratedInboxIsOffButChatApproveStillRunsCard() = runBlocking {
        val store = InboxStore()
        val registry = ApprovalRegistry()
        val controller = ApprovalInboxController(store, registry, { true }, { 1_000L })
        assertTrue(controller.waiting().isEmpty())
        assertTrue(controller.history().isEmpty())
        val off = controller.approve(1L)
        assertFalse(off.ok)
        assertEquals("Approvals: off", off.text)
        assertEquals(0, store.rows.size)
        // The existing chat card path (transient id, no store) still works in Abliterated mode.
        var ran = 0
        var transientId = 0L
        val gate = ApprovalGate(null, { true })
        { _, _ ->
            transientId = registry.newTransientId()
            val d = registry.register(transientId)
            try { d.await() } finally { registry.decide(transientId, false) }
        }
        val job = launch { gate.runEffect(req()) { ran++; "sent" } }
        var guard = 0
        while (transientId == 0L && guard++ < 100) delay(10)
        assertTrue(registry.decide(transientId, true))
        job.join()
        assertEquals(1, ran)
        assertEquals(0, store.rows.size)
    }

    @Test
    fun inboxWordsRiskAndRulesArePlainAndSameOrder() {
        assertEquals("Approvals", ApprovalInboxRules.TITLE)
        assertEquals("Nothing is waiting on you.", ApprovalInboxRules.EMPTY)
        assertEquals("Approvals: off", ApprovalInboxRules.OFF_LINE)
        assertEquals("High risk", ApprovalInboxRules.riskLabel(ApprovalInboxRules.riskFor("request_payment")))
        assertEquals("High risk", ApprovalInboxRules.riskLabel(ApprovalInboxRules.riskFor("delete_task")))
        assertEquals("Medium risk", ApprovalInboxRules.riskLabel(ApprovalInboxRules.riskFor("gmail_send")))
        assertEquals("Low risk", ApprovalInboxRules.riskLabel("low"))
        assertEquals(listOf("Snooze 15 min", "Snooze 1 hour", "Snooze Tomorrow"), ApprovalInboxRules.SNOOZE_CHOICES.map { ApprovalInboxRules.snoozeLabel(it) })
        assertEquals(listOf("Approve", "Deny", "Snooze 15 min", "Snooze 1 hour", "Snooze Tomorrow", "Dismiss"), listOf(
            ApprovalInboxRules.APPROVE, ApprovalInboxRules.DENY, ApprovalInboxRules.SNOOZE_15,
            ApprovalInboxRules.SNOOZE_1H, ApprovalInboxRules.SNOOZE_TOMORROW, ApprovalInboxRules.DISMISS
        ))
        assertEquals(" · 2 waiting", ApprovalInboxRules.badgeSuffix(2))
        assertEquals("", ApprovalInboxRules.badgeSuffix(0))
        // Tomorrow is the next local day at 09:00.
        val cal = java.util.Calendar.getInstance().apply { timeInMillis = 1_700_000_000_000L }
        val until = ApprovalInboxRules.snoozeUntil(1_700_000_000_000L, ApprovalInboxRules.SNOOZE_TOMORROW_KEY)
        val out = java.util.Calendar.getInstance().apply { timeInMillis = until }
        assertEquals(9, out.get(java.util.Calendar.HOUR_OF_DAY))
        assertEquals(0, out.get(java.util.Calendar.MINUTE))
        cal.add(java.util.Calendar.DAY_OF_YEAR, 1)
        assertEquals(cal.get(java.util.Calendar.YEAR), out.get(java.util.Calendar.YEAR))
        assertEquals(cal.get(java.util.Calendar.DAY_OF_YEAR), out.get(java.util.Calendar.DAY_OF_YEAR))
        // Existing sync kinds stay the same: approvals ride inside the rules kind.
        assertEquals(14, SyncRules.KINDS.size)
        assertTrue(SyncRules.KINDS.contains("drafts"))
        assertTrue(SyncRules.KINDS.contains("handoffs"))
        assertEquals("routines", SyncRules.KINDS.last())
        assertTrue(OptionsMap.rows(OptionsMap.AREA_APPROVALS).any { it.target == OptionsMap.TARGET_APPROVAL_INBOX })
        assertTrue(OptionsMap.rows(OptionsMap.AREA_APPROVALS).any { it.target == OptionsMap.TARGET_RULES })
    }

    @Test
    fun gateStoresBotChatRiskAndHistoryWithoutOverwritingInboxDecision() {
        val store = InboxStore()
        val gate = ApprovalGate(store, { false }, { 5000L }, show = { _, _ -> false })
        val decision = runBlocking { gate.decide(req(botId = 3L, botName = "Helper", chat = "Handed-out task")) }
        assertFalse(decision.allowed)
        val rec = store.approvals().single()
        assertEquals(3L, rec.botId)
        assertEquals("Helper", rec.botName)
        assertEquals("Handed-out task", rec.chat)
        assertEquals("medium", rec.risk)
        assertEquals("denied", rec.status)
        assertEquals(1, store.history.size)
        assertEquals("denied", store.history.single().action)
    }
}
