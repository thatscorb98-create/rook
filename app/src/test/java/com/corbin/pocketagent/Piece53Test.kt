package com.corbin.pocketagent

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.util.Calendar
import java.util.TimeZone

class Piece53Test {
    private fun tempDir(): File = Files.createTempDirectory("p53").toFile()
    private val day = 24L * 60L * 60L * 1000L
    private val t0: Long = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
        set(2026, 11, 27, 12, 0, 0); set(Calendar.MILLISECOND, 0)
    }.timeInMillis

    private fun wsNew(): JSONObject = LrwRules.defaultWorkspace(t0).put("updatedAt", t0)

    private fun addLead(ws: JSONObject, name: String, extra: JSONObject = JSONObject()): JSONObject {
        val lead = JSONObject()
            .put("id", "lead-" + name.lowercase().replace(Regex("[^a-z0-9]+"), "-"))
            .put("name", name)
            .put("address", "12 Main St, Cleveland, OH")
            .put("phone", "216-555-0100")
            .put("url", "https://" + name.lowercase().replace(Regex("[^a-z0-9]+"), "-") + ".example")
            .put("gap", "no clear call button")
            .put("service", "Website")
            .put("foundAt", t0 - 5 * day)
            .put("lastSendAt", 0L)
            .put("nextFollowUpAt", 0L)
            .put("followUpCount", 0)
            .put("followUpState", "")
            .put("followUpStopReason", "")
            .put("sorter", "")
            .put("needsPerson", false)
            .put("lastReplyAt", 0L)
        for (k in extra.keys()) lead.put(k, extra.get(k))
        ws.getJSONArray("leads").put(lead)
        return lead
    }

    private fun addDemo(ws: JSONObject, name: String) {
        ws.getJSONArray("demos").put(JSONObject().put("id", "demo-" + name.lowercase()).put("lead", name).put("title", "$name demo").put("file", "demo.html").put("createdAt", t0))
    }

    private fun addEvent(ws: JSONObject, name: String, kind: String, at: Long, sorter: String = "", amount: Long? = null, ref: String = "") {
        LrwEvents.add(ws, name, kind, outcome = "ok", amountCents = amount, sorter = sorter, ref = ref, now = at)
    }

    private fun rowOf(ws: JSONObject, name: String, now: Long = t0 + 1000): JSONObject {
        val rows = LrwPipeline.board(ws, "all", now).getJSONArray("rows")
        for (i in 0 until rows.length()) {
            val r = rows.optJSONObject(i) ?: continue
            if (r.optString("name") == name) return r
        }
        throw AssertionError("row not found: $name")
    }

    private fun names(ws: JSONObject, filter: String, now: Long): List<String> {
        val out = mutableListOf<String>()
        val rows = LrwPipeline.board(ws, filter, now).getJSONArray("rows")
        for (i in 0 until rows.length()) out.add(rows.optJSONObject(i)?.optString("name") ?: "")
        return out
    }

    private fun link(): JSONObject = JSONObject().put("id", "plink_test1").put("object", "payment_link").put("url", "https://buy.stripe.com/test_abc123").put("active", true)

    private fun paidSession(now: Long): JSONArray = JSONArray().put(JSONObject()
        .put("id", "cs_paid").put("payment_link", "plink_test1").put("payment_status", "paid")
        .put("amount_total", 34900).put("created", now / 1000).put("payment_intent", "pi_1"))

    private fun countKind(ws: JSONObject, kind: String): Int {
        val events = ws.optJSONArray("events") ?: return 0
        var n = 0
        for (i in 0 until events.length()) if (events.optJSONObject(i)?.optString("kind") == kind) n++
        return n
    }

    @Test
    fun stagesMoveByThemselvesFromRealEvents() {
        val ws = wsNew()
        addLead(ws, "Alpha", JSONObject().put("foundAt", t0 - 10 * day))
        assertEquals("Found", rowOf(ws, "Alpha").getJSONObject("stage").getString("label"))
        addDemo(ws, "Alpha")
        assertEquals("Demo built", rowOf(ws, "Alpha").getJSONObject("stage").getString("label"))
        addEvent(ws, "Alpha", "email_sent", t0 - 8 * day)
        assertEquals("Outreach sent", rowOf(ws, "Alpha").getJSONObject("stage").getString("label"))
        addEvent(ws, "Alpha", "reply_received", t0 - 7 * day, sorter = "interested")
        assertEquals("Replied", rowOf(ws, "Alpha").getJSONObject("stage").getString("label"))
        addEvent(ws, "Alpha", "call_made", t0 - 6 * day)
        assertEquals("Call booked", rowOf(ws, "Alpha").getJSONObject("stage").getString("label"))
        addEvent(ws, "Alpha", "visit_made", t0 - 5 * day)
        assertEquals("Visit booked", rowOf(ws, "Alpha").getJSONObject("stage").getString("label"))
        val made = LrwDeals.markWon(ws, "Alpha", t0 - 4 * day)
        assertTrue(made != null)
        assertEquals("Deal won", rowOf(ws, "Alpha").getJSONObject("stage").getString("label"))
        val (_, err1) = LrwDeals.applyPaymentLink(ws, made!!.optString("id"), "plink_test1", "https://buy.stripe.com/test_abc123", true, t0 - 3 * day)
        assertEquals("", err1)
        assertEquals("Deal won", rowOf(ws, "Alpha").getJSONObject("stage").getString("label"))
        val read = LrwDeals.applyStripeRead(ws, made.optString("id"), link(), paidSession(t0 - 2 * day), t0 - 2 * day)
        assertTrue(read.ok)
        val paid = rowOf(ws, "Alpha")
        assertEquals("Paid", paid.getJSONObject("stage").getString("label"))
        assertFalse(paid.getJSONObject("stage").getBoolean("isOverride"))
        assertEquals(34900L, paid.getLong("dollarsCents"))

        addLead(ws, "Lost Lead")
        addEvent(ws, "Lost Lead", "deal_lost", t0 - 2 * day)
        assertEquals("Lost", rowOf(ws, "Lost Lead").getJSONObject("stage").getString("label"))
        addLead(ws, "Cold Lead", JSONObject().put("followUpState", "stopped").put("followUpStopReason", "two follow-ups sent").put("lastSendAt", t0 - 9 * day))
        addEvent(ws, "Cold Lead", "email_sent", t0 - 12 * day)
        addEvent(ws, "Cold Lead", "follow_up_sent", t0 - 9 * day)
        assertEquals("Cold", rowOf(ws, "Cold Lead").getJSONObject("stage").getString("label"))

        addLead(ws, "Beta")
        addEvent(ws, "Beta", "reply_received", t0 - 8 * day, sorter = "unclear")
        addEvent(ws, "Beta", "follow_up_sent", t0 - 2 * day)
        assertEquals("Replied", rowOf(ws, "Beta").getJSONObject("stage").getString("label"))
    }

    @Test
    fun handOverrideWinsAndSurvivesReloadAndSyncRoundTrip() {
        val dir = tempDir()
        val store = LrwStore(File(dir, "lrw"))
        var ws = store.load()
        addLead(ws, "Alpha")
        addLead(ws, "Beta")
        LrwDeals.markWon(ws, "Beta", t0 - day)
        val res = LrwPipeline.setStageOverride(ws, "Alpha", "call_booked", t0)
        assertTrue(res.ok)
        assertEquals("Call booked · set by you", res.stage?.getString("line"))
        val autoRow = rowOf(ws, "Alpha", t0 + 1000)
        assertEquals("call_booked", autoRow.getJSONObject("stage").getString("key"))
        assertEquals("Call booked · set by you", autoRow.getJSONObject("stage").getString("line"))
        assertTrue(autoRow.getJSONObject("stage").getBoolean("isOverride"))
        assertEquals("call", autoRow.getJSONObject("nextStep").getString("kind"))
        val paidDenied = LrwPipeline.setStageOverride(ws, "Beta", "paid", t0)
        assertFalse(paidDenied.ok)
        assertTrue(paidDenied.error.contains("Paid comes only from Stripe"))
        assertEquals("Deal won", rowOf(ws, "Beta", t0 + 1000).getJSONObject("stage").getString("line"))
        assertTrue(store.save(ws))

        // Reload from disk: the override is stored on the lead.
        val reloaded = LrwStore(File(dir, "lrw")).load()
        val reloadRow = rowOf(reloaded, "Alpha", t0 + 2000)
        assertEquals("call_booked", reloadRow.getJSONObject("stage").getString("key"))
        assertTrue(reloadRow.getJSONObject("stage").getString("line").endsWith("set by you"))
        assertEquals("call_booked", LrwDeals.findLead(reloaded, "Alpha")?.optString("stageOverride"))

        // Sync record round trip: the lrw-workspace record carries the same workspace JSON.
        val syncRecord = JSONObject().put("workspace", reloaded.toString()).put("updatedAt", t0 + 3000)
        val pulled = LrwRules.parse(syncRecord.getString("workspace"), t0 + 4000)
        val pulledRow = rowOf(pulled, "Alpha", t0 + 3000)
        assertEquals("call_booked", pulledRow.getJSONObject("stage").getString("key"))
        assertEquals("Call booked · set by you", pulledRow.getJSONObject("stage").getString("line"))
        assertTrue(LrwPipeline.setStageOverride(pulled, "Alpha", "auto", t0 + 6000).ok)
        assertEquals("Found", rowOf(pulled, "Alpha", t0 + 7000).getJSONObject("stage").getString("label"))
    }

    @Test
    fun nextStepIsRightForEveryStage() {
        val now = t0 + 1000
        val ws = wsNew()
        addLead(ws, "Found Lead", JSONObject().put("foundAt", now - day))
        var r = rowOf(ws, "Found Lead", now)
        var ns = r.getJSONObject("nextStep")
        assertEquals("build_demo", ns.getString("kind"))
        assertEquals("Build a demo", ns.getString("label"))
        assertTrue(ns.getBoolean("dueNow"))
        assertEquals("lead", ns.getString("target"))

        addDemo(ws, "Found Lead")
        r = rowOf(ws, "Found Lead", now)
        ns = r.getJSONObject("nextStep")
        assertEquals("send_demo", ns.getString("kind"))
        assertEquals("Send the demo", ns.getString("label"))
        assertTrue(ns.getBoolean("dueNow"))
        assertEquals("demo", ns.getString("target"))

        addLead(ws, "Sent Future", JSONObject().put("lastSendAt", now - day).put("nextFollowUpAt", now + 3 * day).put("followUpState", "active"))
        addEvent(ws, "Sent Future", "email_sent", now - day)
        ns = rowOf(ws, "Sent Future", now).getJSONObject("nextStep")
        assertEquals("follow_up", ns.getString("kind"))
        assertEquals("Send follow-up", ns.getString("label"))
        assertEquals(now + 3 * day, ns.getLong("at"))
        assertFalse(ns.getBoolean("dueNow"))
        addLead(ws, "Sent Past", JSONObject().put("lastSendAt", now - 9 * day).put("nextFollowUpAt", now - day).put("followUpState", "active"))
        addEvent(ws, "Sent Past", "email_sent", now - 9 * day)
        ns = rowOf(ws, "Sent Past", now).getJSONObject("nextStep")
        assertEquals("follow_up", ns.getString("kind"))
        assertTrue(ns.getBoolean("dueNow"))

        addLead(ws, "Interested", JSONObject().put("sorter", "interested"))
        addEvent(ws, "Interested", "reply_received", now - 2 * day, sorter = "interested")
        ns = rowOf(ws, "Interested", now).getJSONObject("nextStep")
        assertEquals("book_call", ns.getString("kind"))
        assertEquals("Book a call", ns.getString("label"))
        assertTrue(ns.getBoolean("dueNow"))
        addLead(ws, "Unclear Reply", JSONObject().put("sorter", "unclear"))
        addEvent(ws, "Unclear Reply", "reply_received", now - 2 * day, sorter = "unclear")
        ns = rowOf(ws, "Unclear Reply", now).getJSONObject("nextStep")
        assertEquals("follow_up_reply", ns.getString("kind"))
        assertTrue(ns.getBoolean("dueNow"))

        addLead(ws, "Call Later", JSONObject().put("stageOverride", "call_booked").put("stageOverrideAt", now).put("callAt", now + 2 * day))
        r = rowOf(ws, "Call Later", now)
        assertEquals("Call booked · set by you", r.getJSONObject("stage").getString("line"))
        ns = r.getJSONObject("nextStep")
        assertEquals("call", ns.getString("kind"))
        assertEquals(now + 2 * day, ns.getLong("at"))
        assertFalse(ns.getBoolean("dueNow"))
        addLead(ws, "Visit Later", JSONObject().put("stageOverride", "visit_booked").put("stageOverrideAt", now).put("visitAt", now + 4 * day))
        ns = rowOf(ws, "Visit Later", now).getJSONObject("nextStep")
        assertEquals("visit", ns.getString("kind"))
        assertEquals(now + 4 * day, ns.getLong("at"))
        assertFalse(ns.getBoolean("dueNow"))

        addLead(ws, "Won No Link")
        val won = LrwDeals.markWon(ws, "Won No Link", now - 3 * day)
        ns = rowOf(ws, "Won No Link", now).getJSONObject("nextStep")
        assertEquals("send_link", ns.getString("kind"))
        assertEquals("Create payment link", ns.getString("label"))
        assertTrue(ns.getBoolean("dueNow"))
        assertEquals("deal", ns.getString("target"))
        LrwDeals.applyPaymentLink(ws, won!!.optString("id"), "plink_test1", "https://buy.stripe.com/test_abc123", true, now - 2 * day)
        ns = rowOf(ws, "Won No Link", now).getJSONObject("nextStep")
        assertEquals("chase_invoice", ns.getString("kind"))
        assertEquals("Chase unpaid invoice", ns.getString("label"))
        assertTrue(ns.getBoolean("dueNow"))
        assertEquals("unpaid", ns.getString("target"))
        LrwDeals.applyStripeRead(ws, won.optString("id"), JSONObject().put("id", "plink_test1").put("active", false), JSONArray(), now - day)
        ns = rowOf(ws, "Won No Link", now).getJSONObject("nextStep")
        assertEquals("fix_link", ns.getString("kind"))
        assertEquals("Fix expired payment link", ns.getString("label"))

        addLead(ws, "Paid Lead")
        val paidDeal = LrwDeals.markWon(ws, "Paid Lead", now - day)
        LrwDeals.applyPaymentLink(ws, paidDeal!!.optString("id"), "plink_test1", "https://buy.stripe.com/test_abc123", true, now - day)
        LrwDeals.applyStripeRead(ws, paidDeal.optString("id"), link(), paidSession(now), now - 1000)
        assertEquals("none", rowOf(ws, "Paid Lead", now).getJSONObject("nextStep").getString("kind"))
        assertEquals("Nothing due", rowOf(ws, "Paid Lead", now).getJSONObject("nextStep").getString("label"))
        addLead(ws, "Lost Lead")
        addEvent(ws, "Lost Lead", "deal_lost", now - day)
        assertEquals("none", rowOf(ws, "Lost Lead", now).getJSONObject("nextStep").getString("kind"))
        assertEquals("No next step", rowOf(ws, "Lost Lead", now).getJSONObject("nextStep").getString("label"))
        addLead(ws, "Cold Lead", JSONObject().put("followUpState", "stopped").put("followUpStopReason", "two follow-ups sent"))
        addEvent(ws, "Cold Lead", "email_sent", now - 5 * day)
        assertEquals("Cold", rowOf(ws, "Cold Lead", now).getJSONObject("stage").getString("label"))
        assertEquals("none", rowOf(ws, "Cold Lead", now).getJSONObject("nextStep").getString("kind"))
    }

    @Test
    fun everyOneTapLogWritesOneRealEventAndRetryDoesNotDoubleIt() {
        val now = t0
        val expected = listOf(
            "call" to "call_made", "visit" to "visit_made", "reply" to "reply_received",
            "meeting" to "meeting_booked", "deal_won" to "deal_won", "deal_lost" to "deal_lost"
        )
        for ((action, kind) in expected) {
            val ws = wsNew()
            addLead(ws, "Alpha")
            val first = LrwPipeline.logAction(ws, "Alpha", action, "short note for $action", "req-$action", now)
            assertTrue("$action: ${first.error}", first.ok)
            assertEquals(kind, first.event?.optString("kind"))
            assertEquals("short note for $action", first.event?.optString("note"))
            assertFalse(first.duplicate)
            assertEquals("$action first write", 1, countKind(ws, kind))
            var noted = 0
            val evs = ws.getJSONArray("events")
            for (i in 0 until evs.length()) if (evs.optJSONObject(i)?.optString("note") == "short note for $action") noted++
            assertEquals(1, noted)

            val retry = LrwPipeline.logAction(ws, "Alpha", action, "short note for $action", "req-$action", now + 1000)
            assertTrue(retry.ok)
            assertTrue(retry.duplicate)
            assertEquals("$action same ref retry", 1, countKind(ws, kind))

            val retry2 = LrwPipeline.logAction(ws, "Alpha", action, "", "req2-$action", now + 2000)
            assertTrue(retry2.ok)
            if (action == "deal_won" || action == "deal_lost") {
                assertTrue(retry2.duplicate)
                assertEquals("$action fresh ref retry", 1, countKind(ws, kind))
            }
            if (action == "deal_won") {
                assertEquals(1, ws.getJSONArray("deals").length())
                assertEquals(34900L, ws.getJSONArray("events").let { arr ->
                    var amount = 0L
                    for (i in 0 until arr.length()) { val e = arr.optJSONObject(i); if (e?.optString("kind") == "deal_won") amount = e.optLong("amountCents", 0L) }
                    amount
                })
                assertEquals("Deal won", rowOf(ws, "Alpha", now + 3000).getJSONObject("stage").getString("label"))
                assertEquals(34900L, rowOf(ws, "Alpha", now + 3000).getLong("dollarsCents"))
            }
            if (action == "reply") assertEquals("Replied", rowOf(ws, "Alpha", now + 3000).getJSONObject("stage").getString("label"))
            if (action == "call") assertEquals("Call booked", rowOf(ws, "Alpha", now + 3000).getJSONObject("stage").getString("label"))
            if (action == "visit") assertEquals("Visit booked", rowOf(ws, "Alpha", now + 3000).getJSONObject("stage").getString("label"))
            if (action == "deal_lost") assertEquals("Lost", rowOf(ws, "Alpha", now + 3000).getJSONObject("stage").getString("label"))
        }
        val wsPaid = wsNew()
        addLead(wsPaid, "Paid")
        val made = LrwDeals.markWon(wsPaid, "Paid", now)!!
        LrwDeals.applyPaymentLink(wsPaid, made.optString("id"), "plink_test1", "https://buy.stripe.com/test_abc123", true, now)
        LrwDeals.applyStripeRead(wsPaid, made.optString("id"), link(), paidSession(now), now)
        val before = wsPaid.getJSONArray("events").length()
        val refused = LrwPipeline.logAction(wsPaid, "Paid", "deal_lost", "", "req-paid-lost", now + 1000)
        assertFalse(refused.ok)
        assertTrue(refused.error.contains("already paid"))
        assertEquals(before, wsPaid.getJSONArray("events").length())
    }

    @Test
    fun filtersAndCountsAreRightAgainstKnownSet() {
        val now = t0 + 1000
        val ws = wsNew()
        addLead(ws, "Old Due", JSONObject().put("foundAt", now - 5 * day))
        addLead(ws, "New Due", JSONObject().put("foundAt", now - day))
        addLead(ws, "Demo Ready", JSONObject().put("foundAt", now - 3 * day))
        addDemo(ws, "Demo Ready")
        addLead(ws, "Waiting Soon", JSONObject().put("foundAt", now - 8 * day).put("lastSendAt", now - 6 * day).put("nextFollowUpAt", now + 2 * day).put("followUpState", "active"))
        addEvent(ws, "Waiting Soon", "email_sent", now - 6 * day)
        addLead(ws, "Waiting Later", JSONObject().put("foundAt", now - 7 * day).put("lastSendAt", now - 4 * day).put("nextFollowUpAt", now + 5 * day).put("followUpState", "active"))
        addEvent(ws, "Waiting Later", "email_sent", now - 4 * day)
        addLead(ws, "Unpaid Deal", JSONObject().put("foundAt", now - 9 * day).put("lastSendAt", now - 2 * day))
        val deal = LrwDeals.markWon(ws, "Unpaid Deal", now - 6 * day)!!
        LrwDeals.applyPaymentLink(ws, deal.optString("id"), "plink_test1", "https://buy.stripe.com/test_abc123", true, now - 5 * day)
        addLead(ws, "Lost Lead", JSONObject().put("foundAt", now - 6 * day))
        addEvent(ws, "Lost Lead", "deal_lost", now - 3 * day)

        val all = LrwPipeline.board(ws, "all", now)
        val counts = all.getJSONObject("counts")
        assertEquals(7, counts.getInt("all")); assertEquals(4, counts.getInt("due_now")); assertEquals(2, counts.getInt("needs_demo"))
        assertEquals(2, counts.getInt("waiting_on_reply")); assertEquals(1, counts.getInt("unpaid")); assertEquals(1, counts.getInt("lost"))
        val labels = mutableListOf<String>()
        val filters = all.getJSONArray("filters")
        for (i in 0 until filters.length()) labels.add("${filters.getJSONObject(i).getString("label")} (${filters.getJSONObject(i).getInt("count")})")
        assertEquals(listOf("All (7)", "Due now (4)", "Needs a demo (2)", "Waiting on reply (2)", "Unpaid (1)", "Lost (1)"), labels)
        assertEquals(listOf("Old Due", "Demo Ready", "Unpaid Deal", "New Due", "Waiting Soon", "Waiting Later", "Lost Lead"), names(ws, "all", now))
        assertEquals(listOf("Old Due", "Demo Ready", "Unpaid Deal", "New Due"), names(ws, "due_now", now))
        assertEquals(listOf("Old Due", "New Due"), names(ws, "needs_demo", now))
        assertEquals(listOf("Waiting Soon", "Waiting Later"), names(ws, "waiting_on_reply", now))
        assertEquals(listOf("Unpaid Deal"), names(ws, "unpaid", now))
        assertEquals(listOf("Lost Lead"), names(ws, "lost", now))

        val first = all.getJSONArray("rows").getJSONObject(0)
        assertEquals("Old Due", first.getString("name"))
        assertEquals("216-555-0100", first.getString("phone"))
        assertTrue(first.getString("address").contains("Cleveland"))
        assertEquals("Found", first.getJSONObject("stage").getString("label"))
        assertEquals("lead_found", first.getJSONObject("lastEvent").getString("kind"))
        assertTrue(first.getJSONObject("lastEvent").getLong("at") > 0L)
        assertEquals("Build a demo", first.getJSONObject("nextStep").getString("label"))
        assertTrue(first.getJSONObject("nextStep").getBoolean("dueNow"))
        assertTrue(first.isNull("dollarsCents"))
        val unpaidRow = rowOf(ws, "Unpaid Deal", now)
        assertEquals(34900L, unpaidRow.getLong("dollarsCents"))
        assertEquals("Deal won", unpaidRow.getJSONObject("stage").getString("label"))
        assertEquals("Chase unpaid invoice", unpaidRow.getJSONObject("nextStep").getString("label"))
        val waitRow = rowOf(ws, "Waiting Soon", now)
        assertEquals(now + 2 * day, waitRow.getJSONObject("nextStep").getLong("at"))
        assertFalse(waitRow.getJSONObject("nextStep").getBoolean("dueNow"))
    }

    @Test
    fun unknownFilterFallsBackAndEmptyBoardSaysNoLeadsHereYet() {
        val ws = wsNew()
        val empty = LrwPipeline.board(ws, "bogus", t0)
        assertEquals("all", empty.getString("filter"))
        assertEquals(0, empty.getInt("total"))
        assertEquals(0, empty.getJSONArray("rows").length())
        val filters = empty.getJSONArray("filters")
        for (i in 0 until filters.length()) assertEquals(0, filters.getJSONObject(i).getInt("count"))
        assertEquals(6, filters.length())
        assertNull(empty.optJSONArray("rows")?.optJSONObject(0))
    }

    @Test
    fun dashboardPicksUpEveryOneTapLoggedEvent() {
        val now = t0 + 1000
        val ws = wsNew()
        for (n in listOf("Call Lead", "Visit Lead", "Reply Lead", "Meeting Lead", "Won Lead", "Lost Lead")) addLead(ws, n)
        val pairs = listOf("Call Lead" to "call", "Visit Lead" to "visit", "Reply Lead" to "reply", "Meeting Lead" to "meeting", "Won Lead" to "deal_won", "Lost Lead" to "deal_lost")
        for ((name, action) in pairs) assertTrue(LrwPipeline.logAction(ws, name, action, "", "dash-$action", now).ok)
        val kinds = mutableListOf<String>()
        val evs = ws.getJSONArray("events")
        for (i in 0 until evs.length()) kinds.add(evs.getJSONObject(i).getString("kind"))
        assertEquals(listOf("call_made", "deal_lost", "deal_won", "meeting_booked", "reply_received", "visit_made"), kinds.sorted())
        val m = LrwMetricsRules.compute(ws, "7d", now + 500)
        assertFalse(m.getBoolean("empty"))
        val top = m.getJSONObject("top")
        assertEquals(6, m.getInt("eventsTotal"))
        assertEquals(1, top.getInt("calls"))
        assertEquals(1, top.getInt("visits"))
        assertEquals(1, top.getInt("replies"))
        assertEquals(0, top.getInt("interestedReplies"))
        assertEquals(1, top.getInt("dealsWon"))
        assertEquals(1, top.getInt("dealsLost"))
        assertEquals(0L, top.getLong("dollarsInvoicedCents"))
        var dealAmount = 0L
        for (i in 0 until evs.length()) { val e = evs.getJSONObject(i); if (e.getString("kind") == "deal_won") dealAmount = e.optLong("amountCents", 0L) }
        assertEquals(34900L, dealAmount)
    }
}
