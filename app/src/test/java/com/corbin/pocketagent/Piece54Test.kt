package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.util.Calendar
import java.util.TimeZone

class Piece54Test {
    private fun tempDir(): File = Files.createTempDirectory("p54").toFile()
    private val t0: Long = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
        set(2026, 11, 27, 12, 0, 0); set(Calendar.MILLISECOND, 0)
    }.timeInMillis
    private val draftA = "Hi Alpha, I saw your site. A one-page site is \$349 one time. If you would rather not hear from me, reply stop and I will not write again."
    private val draftB = "Hello Beta, your site could look sharper. A one-page site is \$349 one time. If you would rather not hear from me, reply stop and I will not write again."
    private val ownGamma = "Hi Gamma, this is my own new wording. A one-page site is \$349 one time. If you would rather not hear from me, reply stop and I will not write again."
    private val ownDelta = "Hi Delta, this is my own wording. A one-page site is \$349 one time. If you would rather not hear from me, reply stop and I will not write again."
    private val ownEpsilon = "Hi Epsilon, this is my own wording. A one-page site is \$349 one time. If you would rather not hear from me, reply stop and I will not write again."

    private fun draft(id: String, lead: String, extra: JSONObject = JSONObject()): JSONObject =
        JSONObject().put("id", id).put("lead", lead).put("to", "${lead.lowercase()}@example.com")
            .put("subject", "Your site for $lead").put("text", draftA).put("status", "pending").put("createdAt", t0)
            .apply { extra.keys().forEach { k -> put(k, extra.get(k)) } }

    private fun ev(id: String, at: Long, kind: String, name: String, extra: JSONObject = JSONObject()): JSONObject =
        JSONObject().put("id", id).put("at", at).put("kind", kind).put("name", name).put("bot", "Rook")
            .put("outcome", "ok").put("ref", "$kind:$id").apply { extra.keys().forEach { k -> put(k, extra.get(k)) } }

    // Known set: 15 sends, 3 replies (2 interested), 3 deals, $798.00 paid.
    private fun knownWorkspace(): JSONObject {
        val drafts = JSONArray()
            .put(draft("d-a", "Alpha"))
            .put(draft("d-a2", "Gamma2", JSONObject().put("fromWording", "d-a")))
            .put(draft("d-a3", "Gamma3", JSONObject().put("fromWording", "d-a")))
            .put(draft("d-a4", "Gamma4", JSONObject().put("fromWording", "d-a")))
            .put(draft("d-a5", "Gamma5", JSONObject().put("fromWording", "d-a")))
            .put(draft("d-gamma", "Gamma"))
            .put(draft("d-b", "Beta"))
            .put(draft("d-b2", "Beta2", JSONObject().put("fromWording", "d-b")))
            .put(draft("d-b3", "Beta3", JSONObject().put("fromWording", "d-b")))
            .put(draft("d-b4", "Beta4", JSONObject().put("fromWording", "d-b")))
            .put(draft("d-b5", "Beta5", JSONObject().put("fromWording", "d-b")))
            .put(draft("followup-alpha-1", "Alpha", JSONObject().put("followUp", true).put("followUpIndex", 1).put("text", "Follow-up 1")))
            .put(draft("followup-alpha-2", "Alpha", JSONObject().put("followUp", true).put("followUpIndex", 2).put("text", "Follow-up 2")))
            .put(draft("followup-gamma-1", "Gamma", JSONObject().put("followUp", true).put("followUpIndex", 1).put("text", "Follow-up 1")))
            .put(draft("invoice-followup-alpha", "Alpha", JSONObject().put("invoiceFollowUp", true).put("dealId", "deal-alpha").put("text", "Invoice reminder")))
        val events = JSONArray()
        fun add(sec: Int, kind: String, name: String, extra: JSONObject = JSONObject()) {
            events.put(ev("e${events.length() + 1}", t0 + sec * 1000L, kind, name, extra))
        }
        add(1, "email_sent", "Alpha", JSONObject().put("ref", "draft:d-a:send"))
        add(2, "reply_received", "Alpha", JSONObject().put("sorter", "interested"))
        add(3, "follow_up_sent", "Alpha", JSONObject().put("ref", "draft:followup-alpha-1:send"))
        add(4, "deal_won", "Alpha", JSONObject().put("amountCents", 34900))
        add(5, "invoice_paid", "Alpha", JSONObject().put("amountCents", 34900))
        add(6, "follow_up_sent", "Alpha", JSONObject().put("ref", "draft:followup-alpha-2:send"))
        add(7, "reply_received", "Alpha", JSONObject().put("sorter", "no"))
        add(8, "follow_up_sent", "Alpha", JSONObject().put("ref", "draft:invoice-followup-alpha:send"))
        add(10, "email_sent", "Gamma2", JSONObject().put("ref", "draft:d-a2:send"))
        add(11, "email_sent", "Gamma3", JSONObject().put("ref", "draft:d-a3:send"))
        add(12, "email_sent", "Gamma4", JSONObject().put("ref", "draft:d-a4:send"))
        add(13, "message_sent", "Gamma5", JSONObject().put("ref", "draft:d-a5:send"))
        add(20, "reply_received", "Gamma2", JSONObject().put("sorter", "interested"))
        add(21, "deal_won", "Gamma2", JSONObject().put("amountCents", 34900))
        add(22, "invoice_paid", "Gamma2", JSONObject().put("amountCents", 34900))
        for (i in 0 until 5) {
            val id = if (i == 0) "d-b" else "d-b${i + 1}"
            val lead = if (i == 0) "Beta" else "Beta${i + 1}"
            add(30 + i, if (i == 4) "message_sent" else "email_sent", lead, JSONObject().put("ref", "draft:$id:send"))
        }
        add(40, "email_sent", "Gamma", JSONObject().put("ref", "draft:d-gamma:send"))
        add(41, "follow_up_sent", "Gamma", JSONObject().put("ref", "draft:followup-gamma-1:send"))
        add(42, "deal_won", "Gamma", JSONObject().put("amountCents", 10000))
        add(43, "invoice_paid", "Gamma", JSONObject().put("amountCents", 10000))
        return JSONObject().put("drafts", drafts).put("events", events)
    }

    private fun byId(p: JSONObject, id: String): JSONObject {
        val a = p.getJSONArray("drafts")
        for (i in 0 until a.length()) {
            val d = a.getJSONObject(i)
            if (d.optString("draftId") == id) return d
        }
        throw AssertionError("draft not found: $id")
    }

    private fun assertStats(o: JSONObject, sent: Int, replies: Int, interested: Int, deals: Int, paid: Long, replyRate: Any?, closeRate: Any?, dps: Any?, label: String) {
        assertEquals("sent", sent, o.optInt("sent"))
        assertEquals("replies", replies, o.optInt("replies"))
        assertEquals("interested", interested, o.optInt("interestedReplies"))
        assertEquals("deals", deals, o.optInt("dealsWon"))
        assertEquals("paid", paid, o.optLong("dollarsPaidCents"))
        if (replyRate == null) assertTrue("replyRate null", o.isNull("replyRatePct")) else assertEquals((replyRate as Number).toDouble(), o.optDouble("replyRatePct"), 0.001)
        if (closeRate == null) assertTrue("closeRate null", o.isNull("closeRatePct")) else assertEquals((closeRate as Number).toDouble(), o.optDouble("closeRatePct"), 0.001)
        if (dps == null) assertTrue("dps null", o.isNull("dollarsPerSendCents")) else assertEquals((dps as Number).toLong(), o.optLong("dollarsPerSendCents"))
        assertEquals("label", label, o.optString("label"))
    }

    @Test
    fun numbersPerDraftAndStepMatchKnownEventsExactly() {
        val p = LrwPerformance.performance(knownWorkspace(), t0 + 100000L)
        val a = byId(p, "d-a")
        assertStats(a, 5, 2, 2, 1, 34900L, 40.0, 50.0, 6980L, "Best so far")
        val b = byId(p, "d-b")
        assertStats(b, 5, 0, 0, 0, 0L, 0.0, null, 0L, "Weak — replace it")
        val a2 = byId(p, "d-a2")
        assertEquals("d-a", a2.optString("rootId"))
        assertTrue(a2.optBoolean("isCopy"))
        assertEquals(5, a2.optInt("draftCount"))
        assertEquals(5, a2.optInt("sent"))
        val steps = p.getJSONArray("steps")
        assertEquals("First send", steps.getJSONObject(0).optString("name"))
        assertStats(steps.getJSONObject(0), 11, 2, 2, 1, 34900L, 18.2, 50.0, 3173L, "Steady")
        assertEquals("Step 1", steps.getJSONObject(1).optString("name"))
        assertStats(steps.getJSONObject(1), 2, 0, 0, 2, 44900L, 0.0, null, 22450L, "Not enough sends yet")
        assertEquals("Step 2", steps.getJSONObject(2).optString("name"))
        assertStats(steps.getJSONObject(2), 1, 1, 0, 0, 0L, 100.0, 0.0, 0L, "Not enough sends yet")
        val other = p.getJSONObject("other")
        assertEquals("Invoice reminder", other.optString("name"))
        assertTrue(other.optBoolean("active"))
        assertEquals(1, other.optInt("sent"))
        assertStats(other, 1, 0, 0, 0, 0L, 0.0, null, 0L, "Not enough sends yet")
        val totals = p.getJSONObject("totals")
        assertEquals(15, totals.optInt("sent"))
        assertEquals(3, totals.optInt("replies"))
        assertEquals(2, totals.optInt("interestedReplies"))
        assertEquals(3, totals.optInt("dealsWon"))
        assertEquals(79800L, totals.optLong("dollarsPaidCents"))
        assertEquals("First send (2 replies)", p.optString("topReplies"))
        assertEquals("Step 1 (\$449.00)", p.optString("topMoney"))
        assertEquals(1, byId(p, "followup-alpha-1").optInt("sent"))
        assertEquals(1, byId(p, "followup-alpha-1").optInt("dealsWon"))
        assertEquals(34900L, byId(p, "followup-alpha-1").optLong("dollarsPaidCents"))
        assertEquals(1, byId(p, "invoice-followup-alpha").optInt("sent"))
    }

    @Test
    fun labelsAtThresholdsAndJustBelowAndAbove() {
        fun l(sent: Int, replies: Int, paid: Long) = LrwPerformance.labelFor(sent, replies, paid)
        assertEquals("Not enough sends yet", l(4, 4, 100000L))
        assertEquals("Best so far", l(5, 1, 5000L))
        assertEquals("Steady", l(5, 1, 4999L))
        assertEquals("Best so far", l(5, 1, 5000L))
        assertEquals("Best so far", l(5, 1, 5001L))
        assertEquals("Steady", l(6, 1, 6000L))
        assertEquals("Steady", l(10, 1, 10000L))
        assertEquals("Best so far", l(10, 2, 10000L))
        assertEquals("Best so far", l(10, 3, 10000L))
        assertEquals("Weak — replace it", l(5, 0, 0L))
        assertEquals("Weak — replace it", l(10, 0, 0L))
        assertEquals("Weak — replace it", l(11, 1, 0L))
        assertEquals("Steady", l(10, 1, 0L))
        assertEquals("Steady", l(9, 1, 0L))
        assertEquals("Steady", l(11, 1, 100L))
        assertEquals("Steady", l(5, 0, 5000L))
    }

    @Test
    fun notEnoughSendsShowsAtTheRealCutoff() {
        for ((n, expected) in listOf(4 to "Not enough sends yet", 5 to "Weak — replace it")) {
            val drafts = JSONArray().put(draft("d-x", "Xavier"))
            val events = JSONArray()
            for (i in 0 until n) events.put(ev("s$i", t0 + i * 1000L + 1, "email_sent", "Xavier", JSONObject().put("ref", "draft:d-x:send")))
            val p = LrwPerformance.performance(JSONObject().put("drafts", drafts).put("events", events), t0 + 100000L)
            val card = p.getJSONArray("drafts").getJSONObject(0)
            assertEquals(n, card.optInt("sent"))
            assertEquals(expected, card.optString("label"))
            assertEquals(LrwPerformance.NOTE_LINE, p.optString("noteLine"))
        }
    }

    @Test
    fun dashboardAgreesWithPerformanceTotals() {
        val ws = knownWorkspace()
        val now = t0 + 100000L
        val perf = LrwPerformance.performance(ws, now)
        val dash = LrwMetricsRules.compute(ws, "7d", now).getJSONObject("top")
        val totals = perf.getJSONObject("totals")
        assertEquals(dash.optInt("messagesAndEmailsSent"), totals.optInt("sent"))
        assertEquals(dash.optInt("replies"), totals.optInt("replies"))
        assertEquals(dash.optInt("interestedReplies"), totals.optInt("interestedReplies"))
        assertEquals(dash.optInt("dealsWon"), totals.optInt("dealsWon"))
        assertEquals(dash.optLong("dollarsPaidCents"), totals.optLong("dollarsPaidCents"))
        assertEquals(15, totals.optInt("sent"))
        assertEquals(3, totals.optInt("replies"))
        assertEquals(2, totals.optInt("interestedReplies"))
        assertEquals(3, totals.optInt("dealsWon"))
        assertEquals(79800L, totals.optLong("dollarsPaidCents"))
        assertTrue(perf.optString("thresholdLine").contains("fewer than 5 sends"))
        assertTrue(perf.optString("thresholdLine").contains("20%"))
        assertTrue(perf.optString("thresholdLine").contains("\$10.00"))
        assertTrue(perf.optString("thresholdLine").contains("under 10%"))
    }

    private class Env {
        fun http(m: String, u: String, b: String?): HttpX.Res {
            if (m == "GET" && u.endsWith("/v0/inboxes?limit=100")) return HttpX.Res(200, """{"inboxes":[{"inbox_id":"inbox-own","email":"rook@agentmail.to","client_id":"rook-own-inbox-v1"}]}""")
            if (m == "POST" && u.contains("/inboxes/inbox-own/drafts")) return HttpX.Res(200, """{"draft_id":"d1"}""")
            return HttpX.Res(404, "{}")
        }
    }

    private fun box(store: LrwStore, files: FileStore, env: Env): LrwToolbox = LrwToolbox(
        store = store, files = files, incognito = { false },
        keys = LrwKeys("", "", "am_secret"),
        http = { m, u, _, b, _ -> env.http(m, u, b) },
        approve = { true }, decide = { null }, clock = { t0 },
        ownEmail = OwnEmailService("am_secret", MemoryOwnEmailState(), { m, u, _, b, _ -> env.http(m, u, b) }),
        followUpAutoSend = { false }
    )

    private suspend fun saveLead(b: LrwToolbox, name: String) {
        val r = b.run(ToolCall("lrw_save_lead", JSONObject().put("name", name).put("url", "https://${name.lowercase()}.example").put("gap", "no site").put("service", "Website")))!!
        assertTrue(r.text, r.ok)
    }

    private suspend fun saveDraft(b: LrwToolbox, store: LrwStore, lead: String, subject: String, text: String): JSONObject {
        val r = b.run(ToolCall("lrw_save_draft", JSONObject().put("lead", lead).put("to", "${lead.lowercase()}@example.com").put("subject", subject).put("text", text)))!!
        assertTrue(r.text, r.ok)
        val ds = store.load().getJSONArray("drafts")
        return ds.getJSONObject(ds.length() - 1)
    }

    private fun findDraft(store: LrwStore, id: String): JSONObject {
        val ds = store.load().getJSONArray("drafts")
        for (i in 0 until ds.length()) {
            val d = ds.getJSONObject(i)
            if (d.optString("id") == id) return d
        }
        throw AssertionError("draft not found: $id")
    }

    private fun eventCount(ws: JSONObject): Int = LrwEvents.normalize(ws.optJSONArray("events")).length()

    @Test
    fun keepAndDropChangeNewLeadWordingAndKeepHistoryAndNumbers() = runBlocking {
        val store = LrwStore(tempDir(), incognito = { false })
        val files = FileStore(tempDir(), tempDir()) { false }
        val b = box(store, files, Env())
        saveLead(b, "Alpha")
        val a = saveDraft(b, store, "Alpha", "Your site for Alpha", draftA)
        saveLead(b, "Beta")
        val betaDraft = saveDraft(b, store, "Beta", "Your site for Beta", draftB)
        val before = store.load()
        val beforeDrafts = before.getJSONArray("drafts").length()
        val beforeEvents = eventCount(before)

        val wsKeepA = store.load()
        assertTrue(LrwPerformance.keepWording(wsKeepA, a.getString("id"), t0 + 5000L).ok)
        store.save(wsKeepA)
        saveLead(b, "Gamma")
        val g = saveDraft(b, store, "Gamma", "Gamma own subject", ownGamma)
        assertEquals("Your site for Gamma", g.optString("subject"))
        assertTrue(g.optString("text").startsWith("Hi Gamma, I saw your site."))
        assertFalse(g.optString("text").contains("my own new wording"))
        assertEquals(a.getString("id"), g.optString("fromWording"))

        val wsDropA = store.load()
        assertTrue(LrwPerformance.dropWording(wsDropA, a.getString("id"), t0 + 6000L).ok)
        store.save(wsDropA)
        val aRoot = findDraft(store, a.getString("id"))
        assertTrue(aRoot.optBoolean("dropped"))
        assertFalse(aRoot.optBoolean("kept"))
        assertNull(LrwPerformance.wordingForLead(store.load(), "Delta"))
        saveLead(b, "Delta")
        val delta = saveDraft(b, store, "Delta", "Delta own subject", ownDelta)
        assertEquals("Delta own subject", delta.optString("subject"))
        assertEquals(ownDelta, delta.optString("text"))
        assertEquals("", delta.optString("fromWording"))

        val wsKeepB = store.load()
        assertTrue(LrwPerformance.keepWording(wsKeepB, betaDraft.getString("id"), t0 + 7000L).ok)
        store.save(wsKeepB)
        val afterKeepB = store.load()
        assertEquals(beforeDrafts + 2, afterKeepB.getJSONArray("drafts").length())
        assertEquals(0, LrwEvents.normalize(afterKeepB.optJSONArray("events")).let { arr ->
            var n = 0
            for (i in 0 until arr.length()) if (arr.getJSONObject(i).optString("kind") in listOf("email_sent", "reply_received", "deal_won", "invoice_paid")) n++
            n
        })
        saveLead(b, "Epsilon")
        val eps = saveDraft(b, store, "Epsilon", "Epsilon own subject", ownEpsilon)
        assertEquals("Your site for Epsilon", eps.optString("subject"))
        assertTrue(eps.optString("text").startsWith("Hello Epsilon, your site could look sharper."))
        assertEquals(betaDraft.getString("id"), eps.optString("fromWording"))

        val beforeDrop = store.load()
        val perfBefore = LrwPerformance.performance(beforeDrop, t0 + 9000L).getJSONArray("drafts").toString()
        val draftsBeforeDrop = beforeDrop.getJSONArray("drafts").length()
        val eventsBeforeDrop = eventCount(beforeDrop)
        val wsDropB = store.load()
        assertTrue(LrwPerformance.dropWording(wsDropB, betaDraft.getString("id"), t0 + 8000L).ok)
        store.save(wsDropB)
        val finalWs = store.load()
        assertEquals(beforeDrafts + 3, finalWs.getJSONArray("drafts").length())
        assertEquals(draftsBeforeDrop, finalWs.getJSONArray("drafts").length())
        assertEquals(eventsBeforeDrop, eventCount(finalWs))
        assertNull(LrwPerformance.wordingForLead(finalWs, "Zeta"))
        // Numbers before and after drop are identical for every draft.
        val perfAfter = LrwPerformance.performance(finalWs, t0 + 9000L).getJSONArray("drafts")
        val perfBeforeArr = JSONArray(perfBefore)
        for (i in 0 until perfBeforeArr.length()) {
            val x = perfBeforeArr.getJSONObject(i)
            val y = perfAfter.getJSONObject(i)
            for (k in listOf("sent", "replies", "interestedReplies", "dealsWon")) {
                assertEquals("draft $i field $k", x.optInt(k), y.optInt(k))
            }
            assertEquals("draft $i field dollarsPaidCents", x.optLong("dollarsPaidCents"), y.optLong("dollarsPaidCents"))
            assertEquals("draft $i field label", x.optString("label"), y.optString("label"))
        }
    }

    @Test
    fun newestKeptWordingWinsAndDroppingFallsBack() {
        val ws = JSONObject().put("drafts", JSONArray()
            .put(draft("d-a", "Alpha").put("kept", true).put("keptAt", 100L))
            .put(draft("d-b", "Beta").put("kept", true).put("keptAt", 200L))).put("events", JSONArray())
        assertEquals("d-b", LrwPerformance.wordingForLead(ws, "New Lead")!!.optString("draftId"))
        assertTrue(LrwPerformance.dropWording(ws, "d-b", 300L).ok)
        assertEquals("d-a", LrwPerformance.wordingForLead(ws, "New Lead")!!.optString("draftId"))
        assertTrue(LrwPerformance.keepWording(ws, "d-b", 400L).ok)
        assertEquals("d-b", LrwPerformance.wordingForLead(ws, "New Lead")!!.optString("draftId"))
        assertFalse(LrwPerformance.findDraft(ws, "d-b")!!.optBoolean("dropped"))
    }

    @Test
    fun repliesBeforeAnySendAreUnlinkedButInTotals() {
        val ws = JSONObject()
            .put("drafts", JSONArray().put(draft("d-a", "Alpha")))
            .put("events", JSONArray()
                .put(ev("r1", t0 + 1000L, "reply_received", "Walk In", JSONObject().put("sorter", "interested")))
                .put(ev("s1", t0 + 2000L, "email_sent", "Alpha", JSONObject().put("ref", "draft:d-a:send")))
                .put(ev("d1", t0 + 3000L, "deal_won", "Walk In", JSONObject().put("amountCents", 5000))))
        val p = LrwPerformance.performance(ws, t0 + 10000L)
        val totals = p.getJSONObject("totals")
        assertEquals(1, totals.optInt("replies"))
        assertEquals(1, totals.optInt("interestedReplies"))
        assertEquals(1, totals.optInt("dealsWon"))
        assertEquals(0L, totals.optLong("dollarsPaidCents"))
        val un = totals.getJSONObject("unlinked")
        assertEquals(1, un.optInt("replies"))
        assertEquals(1, un.optInt("interestedReplies"))
        assertEquals(1, un.optInt("dealsWon"))
        assertEquals(0, p.getJSONArray("drafts").getJSONObject(0).optInt("replies"))
        assertEquals(0, p.getJSONArray("steps").getJSONObject(0).optInt("replies"))
        assertEquals(0, p.getJSONArray("steps").getJSONObject(0).optInt("dealsWon"))
    }
}
