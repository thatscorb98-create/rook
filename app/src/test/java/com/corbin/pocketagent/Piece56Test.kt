package com.corbin.pocketagent

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

class Piece56Test {
    private val day = 24L * 60L * 60L * 1000L
    private val now: Long = Calendar.getInstance().apply {
        set(2026, 11, 23, 12, 0, 0); set(Calendar.MILLISECOND, 0)
    }.timeInMillis
    private val cur: Long = LrwWeekly.startOfWeekLocal(now)
    private val prev: Long = LrwWeekly.addDaysLocal(cur, -7)

    private fun event(id: String, at: Long, name: String, kind: String, sorter: String = "", ref: String = "", amountCents: Long? = null): JSONObject {
        val e = JSONObject().put("id", id).put("at", at).put("name", name).put("kind", kind)
        if (sorter.isNotBlank()) e.put("sorter", sorter)
        if (ref.isNotBlank()) e.put("ref", ref)
        if (amountCents != null) e.put("amountCents", amountCents)
        return e
    }

    private fun sampleWorkspace(): JSONObject {
        val ws = LrwRules.defaultWorkspace(now)
        ws.put("leads", JSONArray()
            .put(JSONObject().put("id", "lead-ann").put("name", "Ann's Diner").put("foundAt", cur))
            .put(JSONObject().put("id", "lead-bob").put("name", "Bob's Auto").put("foundAt", cur).put("sorter", "interested"))
            .put(JSONObject().put("id", "lead-cara").put("name", "Cara's Cafe").put("foundAt", cur).put("sorter", "not_now")))
        ws.put("deals", JSONArray()
            .put(JSONObject().put("id", "deal-bob").put("leadId", "lead-bob").put("lead", "Bob's Auto")
                .put("sold", "Website").put("priceCents", 30000L).put("wonAt", cur).put("status", "invoice_sent")
                .put("invoiceStatus", "paid").put("paidAt", cur).put("paidCents", 30000L).put("paymentLinkId", "pl_bob"))
            .put(JSONObject().put("id", "deal-cara").put("leadId", "lead-cara").put("lead", "Cara's Cafe")
                .put("sold", "Website").put("priceCents", 15000L).put("wonAt", cur).put("status", "won").put("invoiceStatus", "none")))
        ws.put("events", JSONArray()
            .put(event("cur-1", cur, "Ann's Diner", "lead_found"))
            .put(event("cur-2", LrwWeekly.addDaysLocal(cur, 2), "Bob's Auto", "lead_found"))
            .put(event("cur-3", LrwWeekly.addDaysLocal(cur, 3), "Cara's Cafe", "lead_found"))
            .put(event("cur-4", LrwWeekly.addDaysLocal(cur, 1), "Ann's Diner", "email_sent"))
            .put(event("cur-5", LrwWeekly.addDaysLocal(cur, 1), "Bob's Auto", "email_sent"))
            .put(event("cur-6", LrwWeekly.addDaysLocal(cur, 2), "Bob's Auto", "follow_up_sent"))
            .put(event("cur-7", LrwWeekly.addDaysLocal(cur, 2), "Bob's Auto", "reply_received", sorter = "interested"))
            .put(event("cur-8", LrwWeekly.addDaysLocal(cur, 3), "Cara's Cafe", "reply_received", sorter = "not_now"))
            .put(event("cur-9", LrwWeekly.addDaysLocal(cur, 3), "Bob's Auto", "deal_won", ref = "deal:deal-bob:won"))
            .put(event("cur-10", LrwWeekly.addDaysLocal(cur, 3), "Cara's Cafe", "deal_won", amountCents = 15000L))
            .put(event("cur-11", LrwWeekly.addDaysLocal(cur, 3), "Bob's Auto", "invoice_sent", amountCents = 30000L))
            .put(event("cur-12", LrwWeekly.addDaysLocal(cur, 4), "Cara's Cafe", "invoice_sent", amountCents = 15000L))
            .put(event("cur-13", LrwWeekly.addDaysLocal(cur, 4), "Bob's Auto", "invoice_paid", amountCents = 30000L))
            .put(event("cur-14", LrwWeekly.addDaysLocal(cur, 4), "Ann's Diner", "call_made"))
            .put(event("cur-15", LrwWeekly.addDaysLocal(cur, 5), "Ann's Diner", "visit_made"))
            .put(event("prev-1", LrwWeekly.addDaysLocal(prev, 1), "Old Lead", "lead_found"))
            .put(event("prev-2", LrwWeekly.addDaysLocal(prev, 1), "Old Lead", "email_sent"))
            .put(event("prev-3", LrwWeekly.addDaysLocal(prev, 2), "Old Lead", "email_sent"))
            .put(event("prev-4", LrwWeekly.addDaysLocal(prev, 3), "Old Lead", "email_sent"))
            .put(event("prev-5", LrwWeekly.addDaysLocal(prev, 4), "Old Lead", "email_sent"))
            .put(event("prev-6", LrwWeekly.addDaysLocal(prev, 4), "Old Lead", "reply_received", sorter = "not_now"))
            .put(event("prev-7", LrwWeekly.addDaysLocal(prev, 5), "Old Lead", "call_made"))
            .put(event("prev-8", LrwWeekly.addDaysLocal(prev, 5), "Old Lead", "call_made"))
            .put(event("prev-9", LrwWeekly.addDaysLocal(prev, 6), "Old Lead", "deal_won", amountCents = 12000L))
            .put(event("old-1", LrwWeekly.addDaysLocal(prev, -9 * 7), "Very Old", "lead_found"))
            .put(event("old-2", LrwWeekly.addDaysLocal(prev, -9 * 7), "Very Old", "invoice_sent", amountCents = 99900L)))
        return ws
    }

    private fun copyLinesOf(r: JSONObject): List<String> = LrwWeekly.copyLines(r)

    @Test
    fun weekBoundariesLandOnMondayMidnightLocal() {
        val monday = Calendar.getInstance().apply { set(2026, 11, 21, 0, 0, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis
        assertEquals(monday, LrwWeekly.startOfWeekLocal(monday))
        assertEquals(monday, LrwWeekly.startOfWeekLocal(monday + 1))
        val sundayEnd = Calendar.getInstance().apply { set(2026, 11, 27, 23, 59, 59); set(Calendar.MILLISECOND, 999) }.timeInMillis
        assertEquals(monday, LrwWeekly.startOfWeekLocal(sundayEnd))
        assertEquals(monday, LrwWeekly.weekStartForOffset(now, 0))
        assertEquals(Calendar.getInstance().apply { set(2026, 11, 28, 0, 0, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis, LrwWeekly.weekStartForOffset(now, 1))
        val ws = sampleWorkspace()
        val sundayBefore = Calendar.getInstance().apply { set(2026, 11, 20, 23, 59, 59); set(Calendar.MILLISECOND, 999) }.timeInMillis
        ws.put("events", JSONArray()
            .put(event("sun", sundayBefore, "Edge", "lead_found"))
            .put(event("mon", monday, "Edge", "lead_found")))
        assertEquals(1, LrwWeekly.review(ws, now, 0).getJSONArray("table").getJSONObject(0).getInt("leads"))
        assertEquals(1, LrwWeekly.review(ws, now, -1).getJSONArray("table").getJSONObject(0).getInt("leads"))
        val r = LrwWeekly.review(ws, now, 0)
        assertEquals(monday, r.getJSONObject("week").getLong("start"))
        assertEquals(Calendar.getInstance().apply { set(2026, 11, 28, 0, 0, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis, r.getJSONObject("week").getLong("end"))
    }

    @Test
    fun weekWithEventsGivesExactTotalsAndSameWordsAsDesktop() {
        val r = LrwWeekly.review(sampleWorkspace(), now, 0)
        assertFalse(r.getBoolean("empty"))
        assertTrue(r.getBoolean("isCurrentWeek"))
        assertEquals("Dec 21 – 27, 2026", r.getJSONObject("week").getString("label"))
        assertEquals("3 new leads, 2 replies, 2 deals closed, $450.00 invoiced, $300.00 paid.", r.getString("summary"))
        val money = r.getJSONArray("money")
        val expectedMoney = listOf(
            listOf("Invoiced this week", "$450.00", "2 invoices sent"),
            listOf("Paid this week", "$300.00", "1 payment received"),
            listOf("Still unpaid", "$0.00", "All open invoices · 0 open"),
            listOf("Deals closed this week", "$450.00", "2 deals closed"),
            listOf("Average deal value", "$225.00", "From 2 closed deals")
        )
        for (i in expectedMoney.indices) {
            val c = money.getJSONObject(i)
            assertEquals(expectedMoney[i][0], c.getString("title"))
            assertEquals(expectedMoney[i][1], c.getString("value"))
            assertEquals(expectedMoney[i][2], c.getString("sub"))
        }
        val work = r.getJSONArray("work")
        val expectedWork = listOf(
            listOf("Leads found", "3", "+2"),
            listOf("Emails or drafts sent", "3", "-1"),
            listOf("Replies", "2", "+1"),
            listOf("Interested replies", "1", "+1"),
            listOf("Calls and visits logged", "2", "same")
        )
        for (i in expectedWork.indices) {
            val c = work.getJSONObject(i)
            assertEquals(expectedWork[i][0], c.getString("title"))
            assertEquals(expectedWork[i][1], c.getString("value"))
            assertEquals(expectedWork[i][2], c.getString("change"))
        }
        val rates = r.getJSONArray("rates")
        val expectedRates = listOf(
            listOf("Reply rate", "67%", "2 of 3 sent"),
            listOf("Interested rate of replies", "50%", "1 of 2 replies"),
            listOf("Close rate", "100%", "2 of 2 replies"),
            listOf("Lead to closed deal", "67%", "2 of 3 leads")
        )
        for (i in expectedRates.indices) {
            val c = rates.getJSONObject(i)
            assertEquals(expectedRates[i][0], c.getString("title"))
            assertEquals(expectedRates[i][1], c.getString("value"))
            assertEquals(expectedRates[i][2], c.getString("sub"))
        }
        val t = r.getJSONObject("totals")
        assertEquals(3, t.getInt("leadsFound"))
        assertEquals(3, t.getInt("sent"))
        assertEquals(2, t.getInt("replies"))
        assertEquals(1, t.getInt("interestedReplies"))
        assertEquals(2, t.getInt("callsVisits"))
        assertEquals(2, t.getInt("dealsClosed"))
        assertEquals(45000L, t.getLong("dealsValueCents"))
        assertEquals(45000L, t.getLong("invoicedCents"))
        assertEquals(30000L, t.getLong("paidCents"))
        val p = r.getJSONObject("previousTotals")
        assertEquals(1, p.getInt("leadsFound"))
        assertEquals(4, p.getInt("sent"))
        assertEquals(1, p.getInt("replies"))
        assertEquals(2, p.getInt("callsVisits"))
    }

    @Test
    fun emptyWeekShowsPlainEmptyMessage() {
        val r = LrwWeekly.review(sampleWorkspace(), now, 1)
        assertTrue(r.getBoolean("empty"))
        assertEquals("No activity recorded this week.", r.getString("summary"))
        assertEquals("No activity recorded this week.", r.getString("emptyLine"))
        val money = r.getJSONArray("money")
        assertEquals("$0.00", money.getJSONObject(0).getString("value"))
        assertEquals("$0.00", money.getJSONObject(1).getString("value"))
        assertEquals("$0.00", money.getJSONObject(3).getString("value"))
        assertEquals("Not enough data yet", money.getJSONObject(4).getString("value"))
        assertEquals("No closed deals this week.", money.getJSONObject(4).getString("sub"))
    }

    @Test
    fun zeroBaseRatesShowDashAndNoNaN() {
        val ws = LrwRules.defaultWorkspace(now)
        ws.put("events", JSONArray().put(event("e1", cur, "Nobody", "lead_found")))
        val r = LrwWeekly.review(ws, now, 0)
        val rates = r.getJSONArray("rates")
        for (i in 0..2) {
            val c = rates.getJSONObject(i)
            assertEquals("—", c.getString("value"))
            assertTrue(c.isNull("pct"))
            assertTrue(c.getString("sub").startsWith("Not enough data yet — "))
        }
        assertEquals("Not enough data yet — no emails or drafts sent yet.", rates.getJSONObject(0).getString("sub"))
        assertEquals("Not enough data yet — no replies yet.", rates.getJSONObject(1).getString("sub"))
        assertEquals("Not enough data yet — no replies yet.", rates.getJSONObject(2).getString("sub"))
        assertEquals("0%", rates.getJSONObject(3).getString("value"))
        assertEquals("0 of 1 lead", rates.getJSONObject(3).getString("sub"))

        val empty = LrwWeekly.review(LrwRules.defaultWorkspace(now), now, 0)
        val er = empty.getJSONArray("rates")
        for (i in 0..3) {
            assertEquals("—", er.getJSONObject(i).getString("value"))
            assertTrue(er.getJSONObject(i).isNull("pct"))
        }
        assertEquals("Not enough data yet — no leads yet.", er.getJSONObject(3).getString("sub"))
        val dump = r.toString() + empty.toString()
        assertFalse(dump.contains("NaN"))
        assertFalse(dump.contains("Infinity"))
        assertTrue(dump.contains("\"pct\":null"))
    }

    @Test
    fun tableListsEightWeeksNewestFirstWithCorrectSums() {
        val r = LrwWeekly.review(sampleWorkspace(), now, 0)
        val table = r.getJSONArray("table")
        assertEquals(8, table.length())
        assertEquals("2026-12-21", table.getJSONObject(0).getString("key"))
        assertTrue(table.getJSONObject(0).getBoolean("isCurrent"))
        assertEquals("2026-12-14", table.getJSONObject(1).getString("key"))
        assertEquals("2026-12-07", table.getJSONObject(2).getString("key"))
        assertEquals("2026-11-02", table.getJSONObject(7).getString("key"))
        for (i in 1 until table.length()) {
            assertTrue(table.getJSONObject(i - 1).getLong("weekStart") > table.getJSONObject(i).getLong("weekStart"))
        }
        val row0 = table.getJSONObject(0)
        assertEquals(3, row0.getInt("leads")); assertEquals(3, row0.getInt("sent")); assertEquals(2, row0.getInt("replies")); assertEquals(2, row0.getInt("dealsClosed"))
        assertEquals(45000L, row0.getLong("invoicedCents")); assertEquals(30000L, row0.getLong("paidCents"))
        val row1 = table.getJSONObject(1)
        assertEquals(1, row1.getInt("leads")); assertEquals(4, row1.getInt("sent")); assertEquals(1, row1.getInt("replies")); assertEquals(1, row1.getInt("dealsClosed"))
        assertEquals(0L, row1.getLong("invoicedCents")); assertEquals(0L, row1.getLong("paidCents"))
        var sum = 0L
        for (i in 2 until 8) {
            val row = table.getJSONObject(i)
            assertEquals(0, row.getInt("leads")); assertEquals(0, row.getInt("sent")); assertEquals(0, row.getInt("replies")); assertEquals(0, row.getInt("dealsClosed"))
            assertEquals(0L, row.getLong("invoicedCents")); assertEquals(0L, row.getLong("paidCents"))
        }
        for (i in 0 until 8) sum += table.getJSONObject(i).getLong("invoicedCents")
        assertEquals(45000L, sum)
    }

    @Test
    fun needsListsOnlyRealOverdueRowsAndEmptyMessage() {
        val ws = sampleWorkspace()
        val leads = ws.getJSONArray("leads")
        leads.put(JSONObject().put("id", "lead-dana").put("name", "Dana Plumbing").put("foundAt", now - 1 * day).put("sorter", "interested"))
        leads.put(JSONObject().put("id", "lead-early").put("name", "Early Pay").put("foundAt", now - 1 * day).put("sorter", "interested"))
        leads.put(JSONObject().put("id", "lead-evan").put("name", "Evan Roofing").put("foundAt", now - 10 * day))
        leads.put(JSONObject().put("id", "lead-fresh").put("name", "Fresh Co").put("foundAt", now - 10 * day))
        leads.put(JSONObject().put("id", "lead-fran").put("name", "Fran Bakery").put("foundAt", now - 20 * day)
            .put("followUpState", "active").put("nextFollowUpAt", now - 2 * day).put("followUpCount", 0))
        leads.put(JSONObject().put("id", "lead-gus").put("name", "Gus Sent").put("foundAt", now - 20 * day)
            .put("followUpState", "active").put("nextFollowUpAt", now - 2 * day).put("followUpCount", 0))
        leads.put(JSONObject().put("id", "lead-hal").put("name", "Hal Salon").put("foundAt", now - 10 * day).put("sorter", "interested"))
        leads.put(JSONObject().put("id", "lead-ivy").put("name", "Ivy Shop").put("foundAt", now - 10 * day).put("sorter", "interested"))
        val deals = ws.getJSONArray("deals")
        deals.put(JSONObject().put("id", "deal-dana").put("leadId", "lead-dana").put("lead", "Dana Plumbing").put("priceCents", 34900L)
            .put("wonAt", now - 25 * day).put("invoiceSentAt", now - 20 * day).put("status", "invoice_sent")
            .put("invoiceStatus", "unpaid").put("paymentLinkId", "pl_dana"))
        deals.put(JSONObject().put("id", "deal-early").put("leadId", "lead-early").put("lead", "Early Pay").put("priceCents", 9900L)
            .put("wonAt", now - 10 * day).put("invoiceSentAt", now - 5 * day).put("status", "invoice_sent")
            .put("invoiceStatus", "unpaid").put("paymentLinkId", "pl_early"))
        deals.put(JSONObject().put("id", "deal-evan").put("leadId", "lead-evan").put("lead", "Evan Roofing").put("priceCents", 25000L)
            .put("wonAt", now - 10 * day).put("status", "won").put("invoiceStatus", "none"))
        deals.put(JSONObject().put("id", "deal-fresh").put("leadId", "lead-fresh").put("lead", "Fresh Co").put("priceCents", 20000L)
            .put("wonAt", now - 10 * day).put("status", "won").put("invoiceStatus", "none"))
        val events = ws.getJSONArray("events")
        events.put(event("fresh-contact", now - 1 * day, "Fresh Co", "email_sent"))
        events.put(event("gus-sent", now - 1 * day, "Gus Sent", "follow_up_sent"))
        val drafts = ws.getJSONArray("drafts")
        drafts.put(JSONObject().put("id", "draft-hal").put("lead", "Hal Salon").put("to", "hal@example.com")
            .put("subject", "A simple site for Hal").put("text", "Hi").put("status", "approved").put("createdAt", now - 3 * day))
        drafts.put(JSONObject().put("id", "draft-ivy").put("lead", "Ivy Shop").put("to", "ivy@example.com")
            .put("subject", "A simple site for Ivy").put("text", "Hi").put("status", "pending").put("createdAt", now - 1 * day))
        drafts.put(JSONObject().put("id", "draft-sent").put("lead", "Sent Co").put("to", "sent@example.com")
            .put("subject", "Already sent").put("text", "Hi").put("status", "sent").put("createdAt", now - 2 * day))

        val r = LrwWeekly.review(ws, now, 0)
        val stillUnpaid = r.getJSONArray("money").getJSONObject(2)
        assertEquals("Still unpaid", stillUnpaid.getString("title"))
        assertEquals("$448.00", stillUnpaid.getString("value"))
        assertEquals("All open invoices · 2 open", stillUnpaid.getString("sub"))

        val needs = r.getJSONArray("needs")
        val kinds = (0 until needs.length()).map {
            val n = needs.getJSONObject(it)
            n.getString("kind") + ":" + n.getString("name")
        }
        assertEquals(listOf(
            "unpaid:Dana Plumbing",
            "no_contact:Evan Roofing",
            "followup:Fran Bakery",
            "draft:Hal Salon",
            "draft:Ivy Shop"
        ), kinds)
        fun by(name: String): JSONObject? {
            for (i in 0 until needs.length()) if (needs.getJSONObject(i).getString("name") == name) return needs.getJSONObject(i)
            return null
        }
        assertEquals("$349.00 · Unpaid for 20 days", by("Dana Plumbing")!!.getString("detail"))
        assertEquals("Open invoice", by("Dana Plumbing")!!.getString("button"))
        assertEquals("unpaid:dana-plumbing", by("Dana Plumbing")!!.getString("target"))
        assertEquals("$250.00 · No contact for 10 days", by("Evan Roofing")!!.getString("detail"))
        assertEquals("Open deal", by("Evan Roofing")!!.getString("button"))
        assertEquals("deal:evan-roofing", by("Evan Roofing")!!.getString("target"))
        assertEquals("Follow-up due for 2 days", by("Fran Bakery")!!.getString("detail"))
        assertEquals("Open lead", by("Fran Bakery")!!.getString("button"))
        assertEquals("lead:lead-fran", by("Fran Bakery")!!.getString("target"))
        assertEquals("Draft not sent · Waiting 3 days · A simple site for Hal", by("Hal Salon")!!.getString("detail"))
        assertEquals("Open draft", by("Hal Salon")!!.getString("button"))
        assertEquals("draft:draft-hal", by("Hal Salon")!!.getString("target"))
        for (name in listOf("Early Pay", "Fresh Co", "Gus Sent", "Sent Co")) assertNull(by(name))

        val clean = LrwWeekly.review(LrwRules.defaultWorkspace(now), now, 0)
        assertEquals(0, clean.getJSONArray("needs").length())
        assertEquals("Nothing needs you this week.", clean.getString("needsEmptyLine"))
        assertTrue(clean.getString("copyText").contains("What needs you this week\nNothing needs you this week."))
        assertTrue(clean.getString("markdown").contains("## What needs you this week\n\nNothing needs you this week."))
    }

    @Test
    fun copyTextMatchesCardsAndMarkdownHasSameNumbers() {
        val r = LrwWeekly.review(sampleWorkspace(), now, 0)
        val lines = copyLinesOf(r)
        assertEquals("Local Reach Workshop weekly review", lines[0])
        assertEquals(r.getJSONObject("week").getString("label"), lines[1])
        assertEquals(r.getString("summary"), lines[2])
        val money = r.getJSONArray("money")
        for (i in 0 until money.length()) {
            val c = money.getJSONObject(i)
            val sub = c.getString("sub")
            val expected = c.getString("title") + ": " + c.getString("value") + if (sub.isNotBlank()) " — $sub" else ""
            assertTrue("missing money line $expected", lines.contains(expected))
        }
        val work = r.getJSONArray("work")
        for (i in 0 until work.length()) {
            val c = work.getJSONObject(i)
            assertTrue(lines.contains("${c.getString("title")}: ${c.getString("value")} (${c.getString("change")} from last week)"))
        }
        val rates = r.getJSONArray("rates")
        for (i in 0 until rates.length()) {
            val c = rates.getJSONObject(i)
            assertTrue(lines.contains("${c.getString("title")}: ${c.getString("value")} — ${c.getString("sub")}"))
        }
        assertTrue(lines.contains("Dec 21 – 27, 2026: 3 leads, 3 sent, 2 replies, 2 deals closed, $450.00 invoiced, $300.00 paid"))
        assertTrue(lines.contains("Dec 14 – 20, 2026: 1 lead, 4 sent, 1 reply, 1 deal closed, $0.00 invoiced, $0.00 paid"))
        assertTrue(lines.contains("Nov 2 – 8, 2026: 0 leads, 0 sent, 0 replies, 0 deals closed, $0.00 invoiced, $0.00 paid"))
        assertTrue(lines.contains("Nothing needs you this week."))
        assertEquals("lrw-week-2026-12-21.md", r.getString("fileName"))
        val md = r.getString("markdown")
        assertTrue(md.startsWith("# Local Reach Workshop weekly review"))
        assertTrue(md.contains("| Dec 21 – 27, 2026 | 3 | 3 | 2 | 2 | $450.00 | $300.00 |"))
        assertTrue(md.contains("| Dec 14 – 20, 2026 | 1 | 4 | 1 | 1 | $0.00 | $0.00 |"))
        assertTrue(md.contains("3 new leads, 2 replies, 2 deals closed, $450.00 invoiced, $300.00 paid."))

        val empty = LrwWeekly.review(sampleWorkspace(), now, 1)
        assertTrue(empty.getString("copyText").contains("No activity recorded this week."))
        assertTrue(empty.getString("copyText").contains("Invoiced this week: \$0.00"))
        assertTrue(empty.getString("copyText").contains("Average deal value: Not enough data yet — No closed deals this week."))
    }

    @Test
    fun stillUnpaidCountsAllOpenInvoicesNotOnlyThisWeek() {
        val ws = sampleWorkspace()
        ws.getJSONArray("deals").put(JSONObject().put("id", "deal-old-open").put("leadId", "lead-old").put("lead", "Old Open")
            .put("priceCents", 12345L).put("wonAt", prev).put("invoiceSentAt", prev).put("status", "invoice_sent")
            .put("invoiceStatus", "unpaid").put("paymentLinkId", "pl_old"))
        val r = LrwWeekly.review(ws, now, 0)
        val unpaid = r.getJSONArray("money").getJSONObject(2)
        assertEquals("$123.45", unpaid.getString("value"))
        assertEquals("All open invoices · 1 open", unpaid.getString("sub"))
        val needs = r.getJSONArray("needs")
        var foundOldOpen = false
        for (i in 0 until needs.length()) {
            val n = needs.getJSONObject(i)
            if (n.getString("name") == "Old Open" && n.getString("kind") == "unpaid") foundOldOpen = true
        }
        assertFalse("under 14 days is not overdue", foundOldOpen)
    }

    @Test
    fun navAndManifestExposeWeeklyReview() {
        assertEquals("week", OptionsMap.TARGET_WEEK)
        val computer = OptionsMap.rows(OptionsMap.AREA_COMPUTER)
        val row = computer.first { it.target == OptionsMap.TARGET_WEEK }
        assertEquals("This week", row.title)
        assertTrue(computer.any { it.target == OptionsMap.TARGET_DASHBOARD })
    }
}
