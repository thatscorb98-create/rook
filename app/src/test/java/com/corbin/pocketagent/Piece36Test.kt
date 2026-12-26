package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class Piece36Test {
    private fun rule(
        id: Long = 1,
        name: String = "r$id",
        enabled: Boolean = true,
        type: String = AutoReviewRules.SEND_EMAIL,
        match: String = "me@example.com",
        outcome: String = AutoReviewRules.APPROVE
    ) = AutoRule(id, name, enabled, type, match, outcome, 1L, 1L)

    @Test fun emailMatchesExactAddressOrExactDomainOnly() {
        val req = ApprovalTexts.email("corbin@example.org", "Hi", "Body", "{\"to\":\"corbin@example.org\"}")
        val exact = rule(match = "corbin@example.org")
        val domain = rule(id = 2, match = "example.org")
        val atDomain = rule(id = 3, match = "@example.org")
        val other = rule(id = 4, match = "evil.org")
        val sub = rule(id = 5, match = "mail.example.org")
        val wildcard = rule(id = 6, match = "*@example.org")
        assertNotNull(AutoReviewRules.evaluate(listOf(exact), req))
        assertNotNull(AutoReviewRules.evaluate(listOf(domain), req))
        assertNotNull(AutoReviewRules.evaluate(listOf(atDomain), req))
        assertNull(AutoReviewRules.evaluate(listOf(other), req))
        assertNull(AutoReviewRules.evaluate(listOf(sub), req))
        assertNull(AutoReviewRules.evaluate(listOf(wildcard), req))
        // Domain rule matches the exact domain regardless of address case, but not a lookalike domain.
        assertNotNull(AutoReviewRules.evaluate(listOf(domain), ApprovalTexts.email("OTHER@EXAMPLE.ORG", "S", "B", "{}")))
        assertNull(AutoReviewRules.evaluate(listOf(domain), ApprovalTexts.email("a@notexample.org", "S", "B", "{}")))
    }

    @Test fun smsMatchesExactNumberAndActionTypesMatchToolNames() {
        val sms = ApprovalTexts.sms("+1 (555) 123-4567", "Hi", "{\"to\":\"+1 (555) 123-4567\"}")
        assertNotNull(AutoReviewRules.evaluate(listOf(rule(type = AutoReviewRules.SEND_SMS, match = "15551234567", outcome = AutoReviewRules.DENY)), sms))
        assertNull(AutoReviewRules.evaluate(listOf(rule(type = AutoReviewRules.SEND_SMS, match = "15551234568", outcome = AutoReviewRules.DENY)), sms))

        val mcp = ApprovalTexts.mcp("create_note", "x", "{}")
        assertNotNull(AutoReviewRules.evaluate(listOf(rule(type = AutoReviewRules.MCP_WRITE, match = "create_note")), mcp))
        assertNotNull(AutoReviewRules.evaluate(listOf(rule(type = AutoReviewRules.MCP_WRITE, match = "mcp_call:create_note")), mcp))
        assertNull(AutoReviewRules.evaluate(listOf(rule(type = AutoReviewRules.MCP_WRITE, match = "create_")), mcp))

        val cloud = ApprovalRequest("cloud_run", "Run a task on the cloud computer", "GitHub", "task", "{}")
        assertNotNull(AutoReviewRules.evaluate(listOf(rule(type = AutoReviewRules.CLOUD_RUN, match = "cloud_run")), cloud))
        assertNull(AutoReviewRules.evaluate(listOf(rule(type = AutoReviewRules.CLOUD_RUN, match = "cloud")), cloud))

        // Other approval cards have no rule type and always ask.
        val github = ApprovalTexts.github("github_create_issue", "Create issue in a/b: t", "a/b", "b", "{}")
        assertNull(AutoReviewRules.evaluate(listOf(rule(type = AutoReviewRules.MCP_WRITE, match = "github_create_issue")), github))
    }

    @Test fun disabledRulesNeverMatchAndNoRulesAsks() {
        val req = ApprovalTexts.email("me@example.com", "S", "B", "{\"to\":\"me@example.com\"}")
        assertNull(AutoReviewRules.evaluate(emptyList(), req))
        assertNull(AutoReviewRules.evaluate(listOf(rule(enabled = false)), req))
    }

    @Test fun denyWinsOverApproveInAnyOrderAndRunLogRecordsWinner() = runBlocking {
        val req = ApprovalTexts.email("me@example.com", "S", "B", "{\"to\":\"me@example.com\"}")
        val approve = rule(id = 1, name = "Allow me", outcome = AutoReviewRules.APPROVE)
        val deny = rule(id = 2, name = "Block me", outcome = AutoReviewRules.DENY)
        assertEquals("Block me", AutoReviewRules.evaluate(listOf(approve, deny), req)?.name)
        assertEquals("Block me", AutoReviewRules.evaluate(listOf(deny, approve), req)?.name)

        val logs = mutableListOf<String>()
        val lines = mutableListOf<String>()
        val store = object : AutoRuleStore {
            override fun autoRules(): List<AutoRule> = listOf(approve, deny)
            override fun addAutoRunLog(at: Long, rule: String, action: String, outcome: String): Long {
                logs.add("$rule|$action|$outcome"); return 1L
            }
        }
        var cardShown = 0
        val gate = ApprovalGate(
            store = null,
            incognito = { false },
            clock = { 1234L },
            ruleStore = store,
            onAuto = { line, _ -> lines.add(line) }
        ) { _, _ -> cardShown++; true }
        val decision = gate.decide(req)
        assertFalse(decision.allowed)
        assertTrue(decision.auto)
        assertEquals("Block me", decision.rule)
        assertEquals(0, cardShown)
        assertEquals(listOf("Block me|Send email to me@example.com|denied"), logs)
        assertEquals(listOf("Auto-denied by rule Block me"), lines)
    }

    @Test fun approveRuleSkipsCardShowsStepLineAndLogs() = runBlocking {
        val req = ApprovalTexts.email("me@example.com", "S", "B", "{\"to\":\"me@example.com\"}")
        val allow = rule(name = "Send to my own gmail", outcome = AutoReviewRules.APPROVE)
        val logs = mutableListOf<String>()
        val lines = mutableListOf<String>()
        val store = object : AutoRuleStore {
            override fun autoRules(): List<AutoRule> = listOf(allow)
            override fun addAutoRunLog(at: Long, rule: String, action: String, outcome: String): Long {
                logs.add("$at|$rule|$action|$outcome"); return 1L
            }
        }
        var cardShown = 0
        val gate = ApprovalGate(
            store = null, incognito = { false }, clock = { 999L }, ruleStore = store,
            onAuto = { line, _ -> lines.add(line) }
        ) { _, _ -> cardShown++; false }
        val decision = gate.decide(req)
        assertTrue(decision.allowed)
        assertEquals("Send to my own gmail", decision.rule)
        assertEquals(0, cardShown)
        assertEquals(listOf("Auto-approved by rule Send to my own gmail"), lines)
        assertEquals(listOf("999|Send to my own gmail|Send email to me@example.com|approved"), logs)
    }

    @Test fun abliteratedSkipsRulesAndAsksCard() = runBlocking {
        val req = ApprovalTexts.email("me@example.com", "S", "B", "{\"to\":\"me@example.com\"}")
        val allow = rule(outcome = AutoReviewRules.APPROVE)
        val store = object : AutoRuleStore {
            override fun autoRules(): List<AutoRule> = listOf(allow)
            override fun addAutoRunLog(at: Long, rule: String, action: String, outcome: String): Long = 1L
        }
        var cardShown = 0
        val gate = ApprovalGate(store = null, incognito = { true }, clock = { 1L }, ruleStore = store) { _, _ ->
            cardShown++; false
        }
        val decision = gate.decide(req)
        assertFalse(decision.allowed)
        assertFalse(decision.auto)
        assertEquals(1, cardShown)
        assertEquals(listOf("Rules: off"), listOf(AutoReviewRules.OFF_LINE))
        assertEquals("Abliterated mode: no rules and no auto-approval. Everything asks.", AutoReviewRules.OFF_BODY)
    }

    @Test fun paymentDeleteAndPublishCanOnlyDenyNeverApprove() {
        for (type in listOf(AutoReviewRules.PAYMENT, AutoReviewRules.DELETE, AutoReviewRules.PUBLIC_PAGE_PUBLISH)) {
            assertTrue(AutoReviewRules.isRestricted(type))
            assertNotNull(AutoReviewRules.validate("x", type, "request_payment", AutoReviewRules.APPROVE, emptyList()))
            assertNull(AutoReviewRules.validate("x", type, "request_payment", AutoReviewRules.DENY, emptyList()))
        }
        assertNull(AutoReviewRules.validate("x", AutoReviewRules.SEND_EMAIL, "me@example.com", AutoReviewRules.APPROVE, emptyList()))

        // Even if an approve rule for a restricted type exists in storage, it can never approve.
        val pay = ApprovalTexts.payment("Thing", "$5", "https://pay.example", "{}")
        val stripeLink = ApprovalRequest("stripe_payment_link", "Create payment link", "Stripe", "d", "{}")
        val stripeRefund = ApprovalRequest("stripe_refund", "Refund $5", "Stripe", "d", "{}")
        val del = ApprovalTexts.deleteTask("task #1", "{}")
        val calDel = ApprovalTexts.calendarEvent("calendar_delete", "Delete calendar event #1", "Event #1", "d", "{}")
        val badPayApprove = rule(id = 1, type = AutoReviewRules.PAYMENT, match = "request_payment", outcome = AutoReviewRules.APPROVE)
        val badDeleteApprove = rule(id = 2, type = AutoReviewRules.DELETE, match = "delete_task", outcome = AutoReviewRules.APPROVE)
        assertNull(AutoReviewRules.evaluate(listOf(badPayApprove), pay))
        assertNull(AutoReviewRules.evaluate(listOf(badPayApprove), stripeLink))
        assertNull(AutoReviewRules.evaluate(listOf(badPayApprove), stripeRefund))
        assertNull(AutoReviewRules.evaluate(listOf(badDeleteApprove), del))
        assertNull(AutoReviewRules.evaluate(listOf(badDeleteApprove), calDel))

        // Deny rules do work for restricted actions.
        val payDeny = rule(id = 3, name = "No payments", type = AutoReviewRules.PAYMENT, match = "request_payment", outcome = AutoReviewRules.DENY)
        val stripeLinkDeny = rule(id = 8, name = "No payment links", type = AutoReviewRules.PAYMENT, match = "stripe_payment_link", outcome = AutoReviewRules.DENY)
        val stripeRefundDeny = rule(id = 9, name = "No refunds", type = AutoReviewRules.PAYMENT, match = "stripe_refund", outcome = AutoReviewRules.DENY)
        val delDeny = rule(id = 4, name = "No deletes", type = AutoReviewRules.DELETE, match = "delete_task", outcome = AutoReviewRules.DENY)
        val calDelDeny = rule(id = 10, name = "No calendar deletes", type = AutoReviewRules.DELETE, match = "calendar_delete", outcome = AutoReviewRules.DENY)
        assertEquals("No payments", AutoReviewRules.evaluate(listOf(payDeny), pay)?.name)
        assertEquals("No payment links", AutoReviewRules.evaluate(listOf(stripeLinkDeny), stripeLink)?.name)
        assertEquals("No refunds", AutoReviewRules.evaluate(listOf(stripeRefundDeny), stripeRefund)?.name)
        assertEquals("No deletes", AutoReviewRules.evaluate(listOf(delDeny), del)?.name)
        assertEquals("No calendar deletes", AutoReviewRules.evaluate(listOf(calDelDeny), calDel)?.name)

        // Public page publish: approve rule ignored, deny rule blocks.
        val publishApprove = rule(id = 5, type = AutoReviewRules.PUBLIC_PAGE_PUBLISH, match = "share_page", outcome = AutoReviewRules.APPROVE)
        val publishDeny = rule(id = 6, name = "No public pages", type = AutoReviewRules.PUBLIC_PAGE_PUBLISH, match = "share_page", outcome = AutoReviewRules.DENY)
        assertNull(AutoReviewRules.evaluatePublicPage(listOf(publishApprove)))
        assertEquals("No public pages", AutoReviewRules.evaluatePublicPage(listOf(publishApprove, publishDeny))?.name)
        assertNull(AutoReviewRules.evaluatePublicPage(listOf(publishDeny.copy(enabled = false))))
    }

    @Test fun validationRejectsWildcardsSpacesDuplicateNamesAndBadType() {
        assertNotNull(AutoReviewRules.validate("", AutoReviewRules.SEND_EMAIL, "a@b.com", AutoReviewRules.APPROVE, emptyList()))
        assertNotNull(AutoReviewRules.validate("Rule", AutoReviewRules.SEND_EMAIL, "", AutoReviewRules.APPROVE, emptyList()))
        assertNotNull(AutoReviewRules.validate("Rule", AutoReviewRules.SEND_EMAIL, "*.example.com", AutoReviewRules.APPROVE, emptyList()))
        assertNotNull(AutoReviewRules.validate("Rule", AutoReviewRules.SEND_EMAIL, "a?@example.com", AutoReviewRules.APPROVE, emptyList()))
        assertNotNull(AutoReviewRules.validate("Rule", AutoReviewRules.CLOUD_RUN, "cloud run", AutoReviewRules.APPROVE, emptyList()))
        assertNotNull(AutoReviewRules.validate("Rule", "bogus", "cloud_run", AutoReviewRules.APPROVE, emptyList()))
        val existing = listOf(rule(id = 7, name = "Known", type = AutoReviewRules.CLOUD_RUN, match = "cloud_run"))
        assertNotNull(AutoReviewRules.validate("known", AutoReviewRules.CLOUD_RUN, "cloud_run", AutoReviewRules.APPROVE, existing))
        assertNull(AutoReviewRules.validate("Known", AutoReviewRules.CLOUD_RUN, "cloud_run", AutoReviewRules.APPROVE, existing, editingId = 7))
    }

    @Test fun perBotNotifySwitchAndAbliteratedSuppressAllEvents() {
        for (event in BotNotifyRules.EVENTS) {
            assertTrue(event in listOf(BotNotifyRules.RESULT, BotNotifyRules.QUESTION, BotNotifyRules.APPROVAL))
            assertFalse(BotNotifyRules.allowsForTest(event, Mode.NORMAL, incognito = false, notifyEnabled = false))
            assertFalse(BotNotifyRules.allowsForTest(event, Mode.ABLITERATED, incognito = false, notifyEnabled = true))
            assertFalse(BotNotifyRules.allowsForTest(event, Mode.NORMAL, incognito = true, notifyEnabled = true))
            assertTrue(BotNotifyRules.allowsForTest(event, Mode.NORMAL, incognito = false, notifyEnabled = true))
        }
        assertFalse(BotNotifyRules.allowsForTest("other", Mode.NORMAL, incognito = false, notifyEnabled = true))
        assertFalse(BotNotifyRules.shouldNotify(Mode.ABLITERATED, false, true))
        assertFalse(BotNotifyRules.shouldNotify(Mode.NORMAL, true, true))
        assertFalse(BotNotifyRules.shouldNotify(Mode.NORMAL, false, false))
        assertTrue(BotNotifyRules.shouldNotify(Mode.NORMAL, false, true))
    }

    @Test fun stepAndDenyLinesNameTheRule() {
        assertEquals("Auto-approved by rule Send to my own gmail", AutoReviewRules.stepLine("Send to my own gmail", AutoReviewRules.APPROVE))
        assertEquals("Auto-denied by rule Block spam", AutoReviewRules.stepLine("Block spam", AutoReviewRules.DENY))
        assertTrue(AutoReviewRules.denyLine("Block spam", "email not sent.").contains("Block spam"))
        assertTrue(AutoReviewRules.denyLine("Block spam", "email not sent.").contains("email not sent."))
    }
}
