package com.corbin.pocketagent

import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class Piece49Test {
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
            if (i >= 0) rows[i] = rows[i].copy(status = status, decided = decided)
        }
        override fun setApprovalSnooze(id: Long, until: Long, decided: Long) {
            val i = rows.indexOfFirst { it.id == id }
            if (i >= 0) rows[i] = rows[i].copy(status = "snoozed", decided = decided, snoozeUntil = until)
        }
        override fun waitingApprovals(): List<ApprovalRecord> = rows.filter { it.status == "waiting" }
        override fun waitingApprovalsAt(now: Long): List<ApprovalRecord> = waitingApprovals()
        override fun approvals(): List<ApprovalRecord> = rows.toList()
        override fun approvalHistory(): List<ApprovalHistoryEntry> = history.toList()
        override fun addApprovalHistory(entry: ApprovalHistoryEntry): Long {
            val id = history.size + 1L
            history.add(entry.copy(id = id))
            return id
        }
    }

    private class RuleStore(var mode: String = AutoReviewRules.MODE_REVIEWER, var rules: List<AutoRule> = emptyList()) : AutoRuleStore {
        val logs = mutableListOf<AutoRunEntry>()
        override fun autoRules(): List<AutoRule> = rules
        override fun addAutoRunLog(at: Long, rule: String, action: String, outcome: String): Long =
            addAutoRunLog(at, AutoReviewRules.GLOBAL_SOURCE, rule, action, outcome)
        override fun addAutoRunLog(at: Long, source: String, rule: String, action: String, outcome: String): Long {
            val id = logs.size + 1L
            logs.add(AutoRunEntry(id, at, rule, action, outcome, source))
            return id
        }
        override fun autoReviewMode(botId: Long): String = mode
    }

    private fun lowRisk(botId: Long = 2L) = ApprovalRequest(
        tool = "drive_create_folder",
        action = "Create folder Notes",
        target = "Google Drive",
        detail = "Folder name: Notes",
        argsJson = "{}",
        botId = botId,
        botName = "Scout",
        chat = "Scout chat"
    )

    private fun payment(botId: Long = 2L) = ApprovalRequest(
        tool = "request_payment",
        action = "Pay $5 for Coffee",
        target = "https://example.com/pay",
        detail = "Amount: $5",
        argsJson = "{}",
        botId = botId,
        botName = "Scout",
        chat = "Scout chat"
    )

    private class Harness(var mode: String = AutoReviewRules.MODE_REVIEWER, var incognito: Boolean = false, var rules: List<AutoRule> = emptyList()) {
        val store = InboxStore()
        val ruleStore = RuleStore(mode, rules)
        var shows = 0
        var showResult = false
        var reviewerCalls = 0
        var onAutoLine = ""
        val gate = ApprovalGate(
            store, { incognito }, { 1_700_000_000_000L }, ruleStore,
            onAuto = { line, _ -> onAutoLine = line },
            reviewer = { reviewerCalls++; "APPROVE" },
            reviewTimeoutMs = 200L,
            show = { _, _ -> shows++; showResult }
        )
    }

    @Test
    fun lowRiskAutoApprovesWithReviewerOn() = runBlocking {
        val h = Harness()
        val d = h.gate.decide(lowRisk())
        assertTrue(d.allowed)
        assertTrue(d.auto)
        assertEquals(AutoReviewRules.BOT_SOURCE, d.source)
        assertEquals(1, h.reviewerCalls)
        assertEquals(0, h.shows)
        assertTrue(h.onAutoLine.contains("Auto Review (this bot)"))
        val log = h.ruleStore.logs.single()
        assertEquals(AutoReviewRules.BOT_SOURCE, log.source)
        assertEquals(AutoReviewRules.REVIEWER_RULE_NAME, log.rule)
        assertEquals("approved", log.outcome)
        val hist = h.store.history.single()
        assertEquals(AutoReviewRules.BOT_SOURCE, hist.source)
        assertEquals("low", hist.risk)
        assertEquals("approved", hist.action)
        assertEquals(0L, hist.approvalId)
        assertTrue(ApprovalInboxRules.historyLine(hist).contains(AutoReviewRules.BOT_SOURCE))
        assertTrue(h.store.rows.isEmpty())
    }

    @Test
    fun reviewerClearDenyAutoDeniesLowRisk() = runBlocking {
        val h = Harness()
        val gate = ApprovalGate(h.store, { false }, { 1_700_000_000_000L }, h.ruleStore, reviewer = { "DENY" }, show = { _, _ -> h.shows++; true })
        val d = gate.decide(lowRisk())
        assertFalse(d.allowed)
        assertTrue(d.auto)
        assertEquals(AutoReviewRules.BOT_SOURCE, d.source)
        assertEquals(0, h.shows)
        assertEquals("denied", h.store.history.single().action)
        assertEquals(AutoReviewRules.BOT_SOURCE, h.store.history.single().source)
        assertEquals("denied", h.ruleStore.logs.single().outcome)
    }

    @Test
    fun highRiskStillWaitsAndNeverCallsReviewer() = runBlocking {
        val h = Harness()
        val d = h.gate.decide(payment())
        assertFalse(d.allowed)
        assertFalse(d.auto)
        assertEquals(0, h.reviewerCalls)
        assertEquals(1, h.shows)
        assertTrue(h.ruleStore.logs.isEmpty())
        assertTrue(h.store.approvals().single().risk == "high")
        assertEquals("", h.store.history.single().source)
    }

    @Test
    fun mediumRiskStillWaitsAndNeverCallsReviewer() = runBlocking {
        val h = Harness()
        val req = ApprovalRequest(tool = "gmail_send", action = "Send email to ada@example.com", target = "Gmail", detail = "Hello", argsJson = "{}", botId = 2L, botName = "Scout", chat = "Scout chat")
        val d = h.gate.decide(req)
        assertFalse(d.allowed)
        assertEquals(0, h.reviewerCalls)
        assertEquals(1, h.shows)
        assertTrue(h.ruleStore.logs.isEmpty())
        assertEquals("medium", h.store.approvals().single().risk)
    }

    @Test
    fun reviewerFailureLeavesActionWaiting() = runBlocking {
        val store = InboxStore(); val rules = RuleStore()
        var shows = 0
        val gate = ApprovalGate(store, { false }, { 1_000L }, rules, reviewer = { throw RuntimeException("model down") }, show = { _, _ -> shows++; false })
        val d = gate.decide(lowRisk())
        assertFalse(d.allowed); assertFalse(d.auto)
        assertEquals(1, shows)
        assertTrue(rules.logs.isEmpty())
        assertFalse(store.history.any { it.source.isNotEmpty() })
        assertEquals("low", store.approvals().single().risk)
    }

    @Test
    fun reviewerUnclearReplyLeavesActionWaiting() = runBlocking {
        val h = Harness()
        val gate = ApprovalGate(h.store, { false }, { 1_000L }, h.ruleStore, reviewer = { "Looks fine, maybe approve it" }, show = { _, _ -> h.shows++; false })
        val d = gate.decide(lowRisk())
        assertFalse(d.allowed); assertFalse(d.auto)
        assertEquals(1, h.shows)
        assertTrue(h.ruleStore.logs.isEmpty())
        assertFalse(h.store.history.any { it.source.isNotEmpty() })
        assertEquals("low", h.store.approvals().single().risk)
    }

    @Test
    fun reviewerTimeoutLeavesActionWaiting() = runBlocking {
        val store = InboxStore(); val rules = RuleStore()
        var shows = 0
        val gate = ApprovalGate(store, { false }, { 1_000L }, rules, reviewer = { delay(200); "APPROVE" }, reviewTimeoutMs = 20L, show = { _, _ -> shows++; false })
        val started = System.currentTimeMillis()
        val d = gate.decide(lowRisk())
        assertFalse(d.allowed); assertFalse(d.auto)
        assertEquals(1, shows)
        assertTrue(rules.logs.isEmpty())
        assertFalse(store.history.any { it.source.isNotEmpty() })
        assertEquals("low", store.approvals().single().risk)
        assertTrue(System.currentTimeMillis() - started < 150L)
    }

    @Test
    fun missingReviewerLeavesActionWaiting() = runBlocking {
        val store = InboxStore(); val rules = RuleStore()
        var shows = 0
        val gate = ApprovalGate(store, { false }, { 1_000L }, rules, reviewer = { null }, show = { _, _ -> shows++; false })
        val d = gate.decide(lowRisk())
        assertFalse(d.allowed); assertFalse(d.auto)
        assertEquals(1, shows)
        assertTrue(rules.logs.isEmpty())
        assertEquals("low", store.approvals().single().risk)
    }

    @Test
    fun botWithReviewerOffBehavesAsBefore() = runBlocking {
        val h = Harness(mode = AutoReviewRules.MODE_OFF)
        val gate = ApprovalGate(h.store, { false }, { 1_000L }, h.ruleStore, reviewer = { h.reviewerCalls++; "APPROVE" }, show = { _, _ -> h.shows++; false })
        val d = gate.decide(lowRisk())
        assertFalse(d.allowed); assertFalse(d.auto)
        assertEquals(0, h.reviewerCalls)
        assertEquals(1, h.shows)
        assertTrue(h.ruleStore.logs.isEmpty())
        assertEquals("low", h.store.approvals().single().risk)
        assertFalse(h.store.history.any { it.source.isNotEmpty() })
    }

    @Test
    fun globalRuleStillAppliesAndLabelsGlobal() = runBlocking {
        val rule = AutoRule(1L, "Send to my own gmail", true, AutoReviewRules.SEND_EMAIL, "ada@example.com", AutoReviewRules.APPROVE, 1L, 1L)
        val h = Harness(rules = listOf(rule))
        val req = ApprovalRequest(tool = "gmail_send", action = "Send email to ada@example.com", target = "Gmail", detail = "Hello", argsJson = """{"to":"ada@example.com"}""", botId = 2L, botName = "Scout", chat = "Scout chat")
        val d = h.gate.decide(req)
        assertTrue(d.allowed); assertTrue(d.auto)
        assertEquals(AutoReviewRules.GLOBAL_SOURCE, d.source)
        assertEquals(0, h.reviewerCalls)
        assertEquals(0, h.shows)
        val log = h.ruleStore.logs.single()
        assertEquals(AutoReviewRules.GLOBAL_SOURCE, log.source)
        assertEquals("Send to my own gmail", log.rule)
        val hist = h.store.history.single()
        assertEquals(AutoReviewRules.GLOBAL_SOURCE, hist.source)
        assertEquals("medium", hist.risk)
        assertTrue(ApprovalInboxRules.historyLine(hist).contains(AutoReviewRules.GLOBAL_SOURCE))
        assertEquals("Auto-approved by rule Send to my own gmail", h.onAutoLine)
    }

    @Test
    fun abliteratedSkipsReviewerAndAsksNothing() = runBlocking {
        val h = Harness(incognito = true)
        val d = h.gate.decide(lowRisk())
        assertFalse(d.allowed); assertFalse(d.auto)
        assertEquals(0, h.reviewerCalls)
        assertTrue(h.ruleStore.logs.isEmpty())
        assertTrue(h.store.history.isEmpty())
        assertTrue(h.store.approvals().isEmpty())
    }

    @Test
    fun reviewerReplyMustBeExactOneWord() {
        assertEquals(AutoReviewRules.APPROVE, AutoReviewRules.parseReviewerReply("APPROVE"))
        assertEquals(AutoReviewRules.APPROVE, AutoReviewRules.parseReviewerReply(" approve. "))
        assertEquals(AutoReviewRules.DENY, AutoReviewRules.parseReviewerReply("DENY"))
        assertEquals("", AutoReviewRules.parseReviewerReply("I approve"))
        assertEquals("", AutoReviewRules.parseReviewerReply("APPROVE because it is safe"))
        assertEquals("", AutoReviewRules.parseReviewerReply(""))
        assertEquals("", AutoReviewRules.parseReviewerReply(null))
    }

    @Test
    fun perBotModeDefaultsOffAndAbliteratedApprovesNothing() {
        assertEquals("off", Bot(id = 1L, name = "Scout", job = "x", color = "blue", createdAt = 1L).autoReview)
        assertFalse(AutoReviewRules.isReviewer(Bot(id = 1L, name = "Scout", job = "x", color = "blue", createdAt = 1L)))
        assertTrue(AutoReviewRules.isReviewer(Bot(id = 1L, name = "Scout", job = "x", color = "blue", createdAt = 1L, autoReview = "reviewer")))
        assertFalse(AutoReviewRules.reviewerEligible("medium"))
        assertFalse(AutoReviewRules.reviewerEligible("high"))
        assertTrue(AutoReviewRules.reviewerEligible("low"))
        val prompt = AutoReviewRules.reviewerPrompt(lowRisk())
        assertTrue(prompt.contains("Create folder Notes"))
        assertTrue(prompt.contains("Reply APPROVE or DENY"))
    }
}
