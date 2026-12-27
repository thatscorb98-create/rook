package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.util.Calendar
import java.util.TimeZone

class Piece50Test {
    private fun tempDir(): File = Files.createTempDirectory("p50").toFile()

    private fun ts(y: Int, m: Int, d: Int, h: Int = 0, min: Int = 0): Long =
        Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
            set(y, m - 1, d, h, min, 0); set(Calendar.MILLISECOND, 0)
        }.timeInMillis

    private var seq = 0
    private fun ev(kind: String, at: Long, sorter: String = "", amount: Long? = null, outcome: String = "ok"): JSONObject {
        seq++
        return JSONObject().put("id", "e$seq").put("at", at).put("bot", "Rook").put("name", "Alpha")
            .put("kind", kind).put("outcome", outcome).put("amountCents", amount ?: JSONObject.NULL)
            .put("sorter", sorter).put("ref", "")
    }

    private fun sampleEvents(now: Long): JSONArray {
        fun at(day: Int, h: Int = 9, min: Int = 0) = ts(2026, 12, day, h, min)
        return JSONArray()
            .put(ev("lead_found", at(27, 9)))
            .put(ev("demo_sent", at(27, 9, 30)))
            .put(ev("email_sent", at(27, 9, 35)))
            .put(ev("message_sent", at(27, 9, 40)))
            .put(ev("reply_received", at(27, 9, 45), "interested"))
            .put(ev("reply_received", at(27, 9, 46), "not_now"))
            .put(ev("reply_received", at(27, 9, 47), "no"))
            .put(ev("call_made", at(27, 10)))
            .put(ev("visit_made", at(27, 10, 10)))
            .put(ev("deal_won", at(27, 10, 20)))
            .put(ev("invoice_sent", at(27, 10, 30), amount = 34900L))
            .put(ev("invoice_paid", at(27, 10, 40), amount = 34900L))
            .put(ev("run_ok", at(27, 11)))
            .put(ev("run_failed", at(27, 11, 10), outcome = "failed"))
            .put(ev("lead_found", at(26, 9)))
            .put(ev("demo_built", at(26, 9, 5)))
            .put(ev("run_failed", at(24, 9), outcome = "failed"))
            .put(ev("lead_found", at(22, 9)))
            .put(ev("lead_found", at(20, 9)))
            .put(ev("lead_found", at(17, 9)))
            .put(ev("demo_built", at(17, 9, 5)))
            .put(ev("run_failed", at(17, 9, 10), outcome = "failed"))
            .put(ev("lead_found", ts(2026, 11, 17, 9)))
    }

    @Test
    fun emptyLogShowsExactLineAndAllZeroGraphs() {
        val now = ts(2026, 12, 27, 12)
        val ws = LrwRules.defaultWorkspace(now)
        // Old workspace JSON without events loads with an empty event log.
        val old = LrwRules.parse(JSONObject().put("leads", JSONArray()).toString(), now)
        assertEquals(0, old.getJSONArray("events").length())
        val m = LrwMetricsRules.compute(ws, "7d", now)
        assertTrue(m.getBoolean("empty"))
        assertEquals("No LRW activity yet. Run something and it will show here.", m.getString("emptyLine"))
        assertEquals(0, m.getInt("eventsTotal"))
        val top = m.getJSONObject("top")
        assertEquals(0, top.getInt("leadsFound"))
        assertEquals(0L, top.getLong("dollarsPaidCents"))
        val rates = m.getJSONObject("rates")
        assertTrue(rates.getJSONObject("replyRate").isNull("pct"))
        assertEquals("No messages sent yet.", rates.getJSONObject("replyRate").getString("reason"))
        assertTrue(rates.getJSONObject("interestedRate").isNull("pct"))
        assertTrue(rates.getJSONObject("closeRate").isNull("pct"))
        assertTrue(rates.isNull("dollarsPerLeadCents"))
        assertEquals("No LRW actions this period or the period before.", m.getString("change"))
        val graphs = m.getJSONArray("graphs")
        assertEquals(5, graphs.length())
        for (i in 0 until graphs.length()) {
            val g = graphs.getJSONObject(i)
            assertEquals(7, g.getInt("days"))
            assertEquals(7, g.getJSONArray("labels").length())
            val series = g.getJSONArray("series")
            for (s in 0 until series.length()) {
                val values = series.getJSONObject(s).getJSONArray("values")
                assertEquals(7, values.length())
                for (j in 0 until values.length()) assertEquals(0L, values.getLong(j))
                assertEquals(0L, series.getJSONObject(s).getLong("total"))
            }
        }
    }

    @Test
    fun periodsTopNumbersRatesAndWhatChangedMatchKnownRows() {
        val now = ts(2026, 12, 27, 12)
        val ws = LrwRules.defaultWorkspace(now).put("events", sampleEvents(now))

        val today = LrwMetricsRules.compute(ws, "today", now)
        assertFalse(today.getBoolean("empty"))
        val t = today.getJSONObject("top")
        assertEquals(1, t.getInt("leadsFound"))
        assertEquals(1, t.getInt("demosSent"))
        assertEquals(2, t.getInt("messagesAndEmailsSent"))
        assertEquals(3, t.getInt("replies"))
        assertEquals(1, t.getInt("interestedReplies"))
        assertEquals(1, t.getInt("calls"))
        assertEquals(1, t.getInt("visits"))
        assertEquals(1, t.getInt("dealsWon"))
        assertEquals(34900L, t.getLong("dollarsInvoicedCents"))
        assertEquals(34900L, t.getLong("dollarsPaidCents"))
        val tr = today.getJSONObject("rates")
        assertEquals(150, tr.getJSONObject("replyRate").getInt("pct"))
        assertEquals(33, tr.getJSONObject("interestedRate").getInt("pct"))
        assertEquals(100, tr.getJSONObject("closeRate").getInt("pct"))
        assertEquals(34900L, tr.getLong("dollarsPerLeadCents"))
        assertEquals("More LRW actions than the period before: 14 now, 2 before.", today.getString("change"))
        val tg = today.getJSONArray("graphs")
        assertEquals(1, tg.getJSONObject(0).getJSONArray("series").getJSONObject(0).getJSONArray("values").getLong(0))
        assertEquals(2, tg.getJSONObject(1).getJSONArray("series").getJSONObject(1).getJSONArray("values").getLong(0))
        assertEquals(3, tg.getJSONObject(2).getJSONArray("series").getJSONObject(0).getJSONArray("values").getLong(0))
        assertEquals(1, tg.getJSONObject(2).getJSONArray("series").getJSONObject(1).getJSONArray("values").getLong(0))
        assertEquals(34900L, tg.getJSONObject(3).getJSONArray("series").getJSONObject(1).getJSONArray("values").getLong(0))
        assertEquals(1, tg.getJSONObject(4).getJSONArray("series").getJSONObject(1).getJSONArray("values").getLong(0))

        val week = LrwMetricsRules.compute(ws, "7d", now)
        assertEquals(3, week.getJSONObject("top").getInt("leadsFound"))
        assertEquals(11633L, week.getJSONObject("rates").getLong("dollarsPerLeadCents"))
        assertEquals("More LRW actions than the period before: 18 now, 4 before.", week.getString("change"))
        val wl = week.getJSONArray("graphs").getJSONObject(0).getJSONArray("series").getJSONObject(0).getJSONArray("values")
        assertEquals(7, wl.length())
        assertEquals(0, wl.getInt(0)); assertEquals(1, wl.getInt(1)); assertEquals(0, wl.getInt(4)); assertEquals(1, wl.getInt(5)); assertEquals(1, wl.getInt(6))

        val month = LrwMetricsRules.compute(ws, "30d", now)
        assertEquals(5, month.getJSONObject("top").getInt("leadsFound"))
        assertEquals(6980L, month.getJSONObject("rates").getLong("dollarsPerLeadCents"))
        assertEquals("More LRW actions than the period before: 22 now, 1 before.", month.getString("change"))
        assertEquals(30, month.getJSONArray("graphs").getJSONObject(0).getJSONArray("labels").length())

        val quarter = LrwMetricsRules.compute(ws, "90d", now)
        assertEquals(6, quarter.getJSONObject("top").getInt("leadsFound"))
        assertEquals(5817L, quarter.getJSONObject("rates").getLong("dollarsPerLeadCents"))
        assertEquals("Up from no LRW actions in the period before: 23 now.", quarter.getString("change"))
        assertEquals(90, quarter.getJSONArray("graphs").getJSONObject(0).getJSONArray("labels").length())
        assertEquals(6L, quarter.getJSONArray("graphs").getJSONObject(0).getJSONArray("series").getJSONObject(0).getLong("total"))
        assertEquals(34900L, quarter.getJSONArray("graphs").getJSONObject(3).getJSONArray("series").getJSONObject(1).getLong("total"))
    }

    @Test
    fun realToolPathsAndRunsWriteEventsAndNeverDouble() = runBlocking {
        val dir = tempDir()
        val store = LrwStore(File(dir, "lrw"))
        val files = FileStore(tempDir(), tempDir())
        val calls = mutableListOf<Triple<String, String, String?>>()
        fun http(m: String, u: String, h: Map<String, String>, b: String?): HttpX.Res {
            calls.add(Triple(m, u, b))
            return when {
                m == "GET" && u.endsWith("/v0/inboxes?limit=100") -> HttpX.Res(200, """{"inboxes":[{"inbox_id":"inbox-own","email":"rook@agentmail.to","client_id":"rook-own-inbox-v1"}]}""")
                m == "POST" && u.contains("/inboxes/inbox-own/drafts") -> HttpX.Res(200, """{"draft_id":"d1"}""")
                m == "POST" && u.contains("/inboxes/inbox-own/messages/send") -> HttpX.Res(200, """{"message_id":"msg_1"}""")
                m == "POST" && u == "https://api.stripe.com/v1/payment_links" -> HttpX.Res(200, """{"id":"plink_1","url":"https://buy.stripe.com/test"}""")
                m == "GET" && u.endsWith("/v1/payment_intents/pi_paid") -> HttpX.Res(200, """{"id":"pi_paid","status":"succeeded","amount_received":34900,"amount":34900,"description":"Website for Alpha","currency":"usd","created":1790000000}""")
                else -> HttpX.Res(404, "{}")
            }
        }
        val email = OwnEmailService("am_secret123", MemoryOwnEmailState(), { m, u, h, b, _ -> http(m, u, h, b) })
        val box = LrwToolbox(
            store = store, files = files, incognito = { false },
            keys = LrwKeys("tvly_test", "sk_test_secret", "am_secret123"),
            http = { m, u, h, b, _ -> http(m, u, h, b) },
            approve = { true }, decide = { null }, ownEmail = email
        )
        fun call(name: String, args: JSONObject) = ToolCall(name, args)
        val draftText = "Hi Alpha, I saw your site. A one-page site is \$349 one time. If you would rather not hear from me, reply stop and I will not write again."

        val leadArgs = JSONObject().put("name", "Alpha").put("url", "https://alpha.example").put("gap", "no site").put("niche", "barber")
        assertTrue(box.run(call("lrw_save_lead", leadArgs))!!.ok)
        assertTrue(box.run(call("lrw_save_lead", leadArgs))!!.ok)
        assertTrue(box.run(call("lrw_make_demo", JSONObject().put("lead", "Alpha").put("service", "Website").put("city", "Cleveland")))!!.ok)
        assertTrue(box.run(call("lrw_save_draft", JSONObject().put("lead", "Alpha").put("to", "ada@example.com").put("subject", "Your site").put("text", draftText)))!!.ok)
        assertTrue(box.run(call("mail_send", JSONObject().put("to", "ada@example.com").put("subject", "Your site").put("text", draftText)))!!.ok)
        assertTrue(box.run(call("stripe_payment_link", JSONObject().put("amount", "349").put("description", "Website for Alpha")))!!.ok)
        assertTrue(box.run(call("stripe_get_payment", JSONObject().put("id", "pi_paid")))!!.ok)
        assertTrue(box.run(call("stripe_get_payment", JSONObject().put("id", "pi_paid")))!!.ok)
        assertTrue(box.run(call("lrw_log_event", JSONObject().put("kind", "reply_received").put("name", "Alpha").put("sorter", "interested")))!!.ok)
        assertTrue(box.run(call("lrw_log_event", JSONObject().put("kind", "deal_won").put("name", "Alpha").put("amount", "349")))!!.ok)
        assertTrue(box.run(call("lrw_log_event", JSONObject().put("kind", "deal_won").put("name", "Alpha").put("amount", "349").put("ref", "invoice-1")))!!.ok)
        assertTrue(box.run(call("lrw_log_event", JSONObject().put("kind", "deal_won").put("name", "Alpha").put("amount", "349").put("ref", "invoice-1")))!!.ok)
        assertTrue(box.run(call("lrw_log_event", JSONObject().put("kind", "site_checked").put("name", "Alpha")))!!.ok)
        assertTrue(box.run(call("lrw_log_event", JSONObject().put("kind", "follow_up_sent").put("name", "Alpha")))!!.ok)
        assertTrue(box.run(call("lrw_log_event", JSONObject().put("kind", "call_made").put("name", "Alpha")))!!.ok)
        assertTrue(box.run(call("lrw_log_event", JSONObject().put("kind", "visit_made").put("name", "Alpha")))!!.ok)
        assertTrue(box.run(call("lrw_log_event", JSONObject().put("kind", "meeting_booked").put("name", "Alpha")))!!.ok)
        assertTrue(box.run(call("lrw_log_event", JSONObject().put("kind", "deal_lost").put("name", "Alpha")))!!.ok)
        assertFalse(box.run(call("lrw_log_event", JSONObject().put("kind", "reply_received").put("name", "Alpha").put("sorter", "maybe")))!!.ok)
        assertFalse(box.run(call("lrw_log_event", JSONObject().put("kind", "made_up_kind").put("name", "Alpha")))!!.ok)

        val now = System.currentTimeMillis()
        val ws = store.load()
        store.markRun("manual", "Run finished. Nothing was sent.", ws, now, 1000L, "done")
        val ws2 = store.load()
        store.markRun("auto", "Run failed: model call failed", ws2, now + 1, 1000L, "failed")

        val reloaded = store.load()
        val events = reloaded.getJSONArray("events")
        val kinds = mutableListOf<String>()
        var paidCount = 0
        var dealCount = 0
        var emailName = ""
        var replySorter = ""
        for (i in 0 until events.length()) {
            val e = events.getJSONObject(i)
            val k = e.getString("kind")
            kinds.add(k)
            if (k == "invoice_paid") { paidCount++; assertEquals(34900L, e.getLong("amountCents")) }
            if (k == "deal_won") dealCount++
            if (k == "email_sent") emailName = e.getString("name")
            if (k == "reply_received") replySorter = e.getString("sorter")
        }
        for (k in listOf("lead_found", "demo_built", "draft_written", "email_sent", "invoice_sent", "invoice_paid", "reply_received", "deal_won", "site_checked", "follow_up_sent", "call_made", "visit_made", "meeting_booked", "deal_lost", "run_ok", "run_failed")) {
            assertTrue("missing real path event $k", kinds.contains(k))
        }
        assertEquals(1, kinds.count { it == "lead_found" })
        assertEquals(1, paidCount)
        assertEquals(2, dealCount)
        assertEquals("Alpha", emailName)
        assertEquals("interested", replySorter)

        val offDir = tempDir()
        val offStore = LrwStore(File(offDir, "lrw"), incognito = { true })
        val offBox = LrwToolbox(store = offStore, files = files, incognito = { true }, keys = LrwKeys("", "", ""), approve = { true }, ownEmail = email)
        val off = offBox.run(call("lrw_log_event", JSONObject().put("kind", "call_made").put("name", "Alpha")))!!
        assertFalse(off.ok)
        assertTrue(off.text.contains("Abliterated"))
        assertFalse(File(File(offDir, "lrw"), "workspace.json").exists())
    }
}
