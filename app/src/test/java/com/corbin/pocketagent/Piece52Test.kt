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

class Piece52Test {
    private fun tempDir(): File = Files.createTempDirectory("p52").toFile()
    private val day = 24L * 60L * 60L * 1000L
    private val t0: Long = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
        set(2026, 11, 27, 12, 0, 0); set(Calendar.MILLISECOND, 0)
    }.timeInMillis
    private val draftText = "Hi Alpha, I saw your site. A one-page site is \$349 one time. If you would rather not hear from me, reply stop and I will not write again."

    private class Env {
        var failLink = false
        var failRefresh = false
        var failSend = false
        var sendCalls = 0
        var stripeCalls = 0
        var lastStripeMethod = ""
        var lastStripeUrl = ""
        var lastStripeBody = ""
        val sentTo = mutableListOf<String>()
        val sentSubjects = mutableListOf<String>()
        val sentTexts = mutableListOf<String>()
        var sessions: JSONArray = JSONArray()
        fun linkJson(): String = """{"id":"plink_test1","object":"payment_link","url":"https://buy.stripe.com/test_abc123","active":true}"""
        fun http(m: String, u: String, b: String?): HttpX.Res {
            if (m == "GET" && u.endsWith("/v0/inboxes?limit=100")) return HttpX.Res(200, """{"inboxes":[{"inbox_id":"inbox-own","email":"rook@agentmail.to","client_id":"rook-own-inbox-v1"}]}""")
            if (m == "POST" && u.contains("/inboxes/inbox-own/drafts")) return HttpX.Res(200, """{"draft_id":"d1"}""")
            if (m == "POST" && u.contains("/inboxes/inbox-own/messages/send")) {
                sendCalls++
                val to = Regex("\"to\":\\[\"([^\"]+)\"\\]").find(b ?: "")?.groupValues?.getOrNull(1).orEmpty()
                if (failSend) return HttpX.Res(500, """{"message":"SMTP down"}""")
                sentTo.add(to)
                sentSubjects.add(Regex("\"subject\":\"([^\"]*)\"").find(b ?: "")?.groupValues?.getOrNull(1)?.replace("\\\"", "\"").orEmpty())
                sentTexts.add(b ?: "")
                return HttpX.Res(200, """{"message_id":"msg_$sendCalls"}""")
            }
            if (u.startsWith("https://api.stripe.com/v1/")) {
                stripeCalls++
                lastStripeMethod = m
                lastStripeUrl = u
                lastStripeBody = b ?: ""
                if (m == "POST" && u.endsWith("/v1/payment_links")) {
                    if (failLink) return HttpX.Res(401, """{"error":{"message":"Invalid API Key provided: sk_test_bad"}}""")
                    return HttpX.Res(200, linkJson())
                }
                if (m == "GET" && u.contains("/v1/payment_links/")) {
                    if (failRefresh) return HttpX.Res(500, """{"error":{"message":"Stripe is temporarily down"}}""")
                    return HttpX.Res(200, linkJson())
                }
                if (m == "GET" && u.contains("/v1/checkout/sessions")) {
                    if (failRefresh) return HttpX.Res(500, """{"error":{"message":"Stripe is temporarily down"}}""")
                    return HttpX.Res(200, JSONObject().put("object", "list").put("data", sessions).toString())
                }
            }
            return HttpX.Res(404, "{}")
        }
    }

    private fun emailService(env: Env): OwnEmailService =
        OwnEmailService("am_secret", MemoryOwnEmailState(), { m, u, _, b, _ -> env.http(m, u, b) })

    private fun box(
        store: LrwStore,
        files: FileStore,
        env: Env,
        stripeKey: String = "sk_test_restricted",
        approve: suspend (ApprovalRequest) -> Boolean? = { true },
        incognito: Boolean = false
    ): LrwToolbox = LrwToolbox(
        store = store, files = files, incognito = { incognito },
        keys = LrwKeys("", stripeKey, "am_secret"),
        http = { m, u, _, b, _ -> env.http(m, u, b) },
        approve = approve, decide = { null }, clock = { t0 },
        ownEmail = emailService(env), followUpAutoSend = { false }
    )

    private suspend fun seedLead(b: LrwToolbox, name: String = "Alpha") {
        val r = b.run(ToolCall("lrw_save_lead", JSONObject().put("name", name).put("url", "https://${name.lowercase()}.example").put("gap", "no site").put("service", "Website")))!!
        assertTrue(r.text, r.ok)
    }

    private suspend fun seedSentDraft(b: LrwToolbox, store: LrwStore, name: String = "Alpha", to: String = "ada@example.com"): String {
        seedLead(b, name)
        var r = b.run(ToolCall("lrw_save_draft", JSONObject().put("lead", name).put("to", to).put("subject", "Your site for $name").put("text", draftText)))!!
        assertTrue(r.text, r.ok)
        val drafts = store.load().getJSONArray("drafts")
        val id = drafts.getJSONObject(drafts.length() - 1).getString("id")
        r = b.run(ToolCall("lrw_send_draft", JSONObject().put("id", id)))!!
        assertTrue(r.text, r.ok)
        return id
    }

    private fun markWon(store: LrwStore, name: String = "Alpha", now: Long = t0): JSONObject {
        val ws = store.load()
        val deal = LrwDeals.markWon(ws, name, now)!!
        store.save(ws)
        return deal
    }

    private fun countKind(ws: JSONObject, kind: String): Int {
        val events = LrwEvents.normalize(ws.optJSONArray("events"))
        var n = 0
        for (i in 0 until events.length()) if (events.optJSONObject(i)?.optString("kind") == kind) n++
        return n
    }

    private fun firstEvent(ws: JSONObject, kind: String): JSONObject? {
        val events = LrwEvents.normalize(ws.optJSONArray("events"))
        for (i in 0 until events.length()) if (events.optJSONObject(i)?.optString("kind") == kind) return events.optJSONObject(i)
        return null
    }

    @Test
    fun oneTapMarksDealWonOnceAndStoresRealStripeLinkObject() = runBlocking {
        val env = Env()
        val store = LrwStore(File(tempDir(), "lrw"))
        val files = FileStore(tempDir(), tempDir())
        val approvals = mutableListOf<ApprovalRequest>()
        val b = box(store, files, env, approve = { approvals.add(it); true })
        seedLead(b)
        val deal = markWon(store)
        assertEquals("won", deal.getString("status"))
        assertEquals("Alpha", deal.getString("lead"))
        assertEquals("Website", deal.getString("sold"))
        assertEquals(34900L, deal.getLong("priceCents"))
        assertEquals(t0, deal.getLong("wonAt"))
        var ws = store.load()
        assertEquals(1, ws.getJSONArray("deals").length())
        assertEquals(1, countKind(ws, "deal_won"))
        assertEquals(34900L, firstEvent(ws, "deal_won")!!.getLong("amountCents"))

        // Second tap returns the same deal and writes no second event.
        val again = LrwDeals.markWon(store.load(), "Alpha", t0 + 1000)!!
        store.save(store.load().apply { put("deals", JSONArray().put(again)) })
        ws = store.load()
        assertEquals(1, ws.getJSONArray("deals").length())
        assertEquals(1, countKind(ws, "deal_won"))

        val r = b.run(ToolCall("lrw_create_payment_link", JSONObject().put("deal", deal.getString("id"))))!!
        assertTrue(r.text, r.ok)
        assertTrue(r.text.contains("Stripe payment link saved for Alpha: https://buy.stripe.com/test_abc123 (\$349.00)."))
        assertEquals("POST", env.lastStripeMethod)
        assertTrue(env.lastStripeUrl.endsWith("/v1/payment_links"))
        assertTrue(env.lastStripeBody.contains("unit_amount%5D=34900"))
        assertTrue(env.lastStripeBody.contains("currency%5D=usd", ignoreCase = true))
        assertTrue(env.lastStripeBody.contains("Alpha"))
        assertTrue(env.lastStripeBody.contains("Website"))
        assertEquals(1, env.stripeCalls)
        assertEquals(1, approvals.size)
        assertEquals("lrw_create_payment_link", approvals[0].tool)
        assertTrue(approvals[0].detail.contains("Amount: \$349.00 USD"))

        ws = store.load()
        val saved = LrwDeals.findDeal(ws, deal.getString("id"))!!
        assertEquals("plink_test1", saved.getString("paymentLinkId"))
        assertEquals("https://buy.stripe.com/test_abc123", saved.getString("paymentLink"))
        assertEquals("invoice_sent", saved.getString("status"))
        assertEquals("unpaid", saved.getString("invoiceStatus"))
        assertTrue(saved.getLong("invoiceSentAt") > 0L)
        assertEquals(1, countKind(ws, "invoice_sent"))
        assertEquals(34900L, firstEvent(ws, "invoice_sent")!!.getLong("amountCents"))

        val r2 = b.run(ToolCall("lrw_create_payment_link", JSONObject().put("deal", deal.getString("id"))))!!
        assertTrue(r2.ok)
        assertTrue(r2.text.contains("already has a Stripe payment link"))
        assertEquals(1, env.stripeCalls)
        assertEquals(1, countKind(store.load(), "invoice_sent"))
    }

    @Test
    fun paidComesOnlyFromStripeAndRepeatedRefreshDoesNotDoubleLog() = runBlocking {
        val env = Env()
        val store = LrwStore(File(tempDir(), "lrw"))
        val files = FileStore(tempDir(), tempDir())
        val b = box(store, files, env)
        seedLead(b)
        val deal = markWon(store)
        var r = b.run(ToolCall("lrw_create_payment_link", JSONObject().put("deal", deal.getString("id"))))!!
        assertTrue(r.text, r.ok)

        val created = t0 / 1000L
        env.sessions = JSONArray()
            .put(JSONObject().put("id", "cs_open").put("payment_link", "plink_test1").put("payment_status", "unpaid").put("amount_total", 34900).put("created", created))
            .put(JSONObject().put("id", "cs_other").put("payment_link", "plink_other").put("payment_status", "paid").put("amount_total", 99900).put("created", created))
        r = b.run(ToolCall("lrw_refresh_deals", JSONObject().put("deal", deal.getString("id"))))!!
        assertTrue(r.text, r.ok)
        var ws = store.load()
        var saved = LrwDeals.findDeal(ws, deal.getString("id"))!!
        assertEquals("invoice_sent", saved.getString("status"))
        assertEquals("unpaid", saved.getString("invoiceStatus"))
        assertEquals(0L, saved.getLong("paidAt"))
        assertEquals(0, countKind(ws, "invoice_paid"))
        assertTrue(env.lastStripeUrl.contains("/v1/checkout/sessions?payment_link=plink_test1"))

        val paidCreated = (t0 + 2 * day) / 1000L
        env.sessions = JSONArray()
            .put(JSONObject().put("id", "cs_open").put("payment_link", "plink_test1").put("payment_status", "unpaid").put("amount_total", 34900).put("created", created))
            .put(JSONObject().put("id", "cs_paid").put("payment_link", "plink_test1").put("payment_status", "paid").put("amount_total", 34900).put("created", paidCreated).put("payment_intent", "pi_paid_1"))
            .put(JSONObject().put("id", "cs_paid_dup").put("payment_link", "plink_test1").put("payment_status", "paid").put("amount_total", 34900).put("created", paidCreated + 60).put("payment_intent", "pi_paid_1"))
        r = b.run(ToolCall("lrw_refresh_deals", JSONObject().put("deal", deal.getString("id"))))!!
        assertTrue(r.text, r.ok)
        assertTrue(r.text.contains("Alpha: paid \$349.00."))
        ws = store.load()
        saved = LrwDeals.findDeal(ws, deal.getString("id"))!!
        assertEquals("paid", saved.getString("status"))
        assertEquals("paid", saved.getString("invoiceStatus"))
        assertEquals(34900L, saved.getLong("paidCents"))
        assertEquals(paidCreated * 1000L, saved.getLong("paidAt"))
        assertEquals(1, countKind(ws, "invoice_paid"))
        assertEquals(34900L, firstEvent(ws, "invoice_paid")!!.getLong("amountCents"))
        assertEquals(0, LrwDeals.unpaidList(ws, t0 + 3 * day).size)

        r = b.run(ToolCall("lrw_refresh_deals", JSONObject().put("deal", deal.getString("id"))))!!
        assertTrue(r.ok)
        assertTrue(r.text.contains("invoice already paid"))
        ws = store.load()
        LrwDeals.applyStripeRead(ws, deal.getString("id"), JSONObject(env.linkJson()), env.sessions, t0 + 3 * day)
        LrwDeals.applyStripeRead(ws, deal.getString("id"), JSONObject(env.linkJson()), env.sessions, t0 + 4 * day)
        store.save(ws)
        assertEquals(1, countKind(store.load(), "invoice_paid"))
    }

    @Test
    fun stripeFailureOrMissingKeyLeavesDealWonWithNoLinkAndPlainReason() = runBlocking {
        val env = Env().apply { failLink = true }
        val store = LrwStore(File(tempDir(), "lrw"))
        val files = FileStore(tempDir(), tempDir())
        val b = box(store, files, env)
        seedLead(b)
        val deal = markWon(store)
        var r = b.run(ToolCall("lrw_create_payment_link", JSONObject().put("deal", deal.getString("id"))))!!
        assertFalse(r.ok)
        assertTrue(r.text, r.text.contains("Stripe could not make the payment link"))
        assertTrue(r.text.contains("Invalid API Key provided"))
        assertTrue(r.text.contains("The deal stays won with no link."))
        var ws = store.load()
        var saved = LrwDeals.findDeal(ws, deal.getString("id"))!!
        assertEquals("won", saved.getString("status"))
        assertEquals("none", saved.getString("invoiceStatus"))
        assertEquals("", saved.getString("paymentLink"))
        assertEquals("", saved.getString("paymentLinkId"))
        assertTrue(saved.getString("lastError").contains("Invalid API Key"))
        assertEquals(0, countKind(ws, "invoice_sent"))

        val env2 = Env()
        val store2 = LrwStore(File(tempDir(), "lrw"))
        val b2 = box(store2, FileStore(tempDir(), tempDir()), env2, stripeKey = "")
        seedLead(b2)
        val deal2 = markWon(store2)
        r = b2.run(ToolCall("lrw_create_payment_link", JSONObject().put("deal", deal2.getString("id"))))!!
        assertFalse(r.ok)
        assertTrue(r.text.contains("Stripe is not set in this build, so no payment link was made. The deal stays won with no link."))
        assertEquals(0, env2.stripeCalls)
        saved = LrwDeals.findDeal(store2.load(), deal2.getString("id"))!!
        assertEquals("won", saved.getString("status"))
        assertEquals("", saved.getString("paymentLink"))
    }

    @Test
    fun refreshFailureLeavesDealIntactAndMissingAmountNeverMarksPaid() = runBlocking {
        val env = Env()
        val store = LrwStore(File(tempDir(), "lrw"))
        val files = FileStore(tempDir(), tempDir())
        val b = box(store, files, env)
        seedLead(b)
        val deal = markWon(store)
        var r = b.run(ToolCall("lrw_create_payment_link", JSONObject().put("deal", deal.getString("id"))))!!
        assertTrue(r.text, r.ok)
        env.failRefresh = true
        r = b.run(ToolCall("lrw_refresh_deals", JSONObject().put("deal", deal.getString("id"))))!!
        assertFalse(r.ok)
        assertTrue(r.text, r.text.contains("Stripe is temporarily down"))
        var ws = store.load()
        var saved = LrwDeals.findDeal(ws, deal.getString("id"))!!
        assertEquals("invoice_sent", saved.getString("status"))
        assertEquals("unpaid", saved.getString("invoiceStatus"))
        assertEquals("plink_test1", saved.getString("paymentLinkId"))
        assertEquals(0L, saved.getLong("paidAt"))
        assertTrue(saved.isNull("paidCents"))
        assertEquals(0, countKind(ws, "invoice_paid"))

        ws = store.load()
        val link = JSONObject().put("id", "plink_test1").put("object", "payment_link").put("url", "https://buy.stripe.com/test_abc123").put("active", true)
        val wrong = LrwDeals.applyStripeRead(ws, deal.getString("id"), link,
            JSONArray().put(JSONObject().put("id", "cs_x").put("payment_link", "plink_other").put("payment_status", "paid").put("amount_total", 34900)), t0)
        assertTrue(wrong.ok)
        assertFalse(wrong.paid)
        val noAmount = LrwDeals.applyStripeRead(ws, deal.getString("id"), link,
            JSONArray().put(JSONObject().put("id", "cs_x").put("payment_link", "plink_test1").put("payment_status", "paid")), t0)
        assertFalse(noAmount.ok)
        assertTrue(noAmount.error.contains("no amount"))
        store.save(ws)
        ws = store.load()
        assertEquals("invoice_sent", LrwDeals.findDeal(ws, deal.getString("id"))!!.getString("status"))
        assertEquals(0, countKind(ws, "invoice_paid"))
    }

    @Test
    fun unpaidListIsOldestFirstWithRealAgeDays() {
        val now = t0 + 20 * day
        val ws = LrwRules.defaultWorkspace(t0)
        val leads = ws.getJSONArray("leads")
        for (name in listOf("Old Paid", "Oldest Unpaid", "Middle Unpaid", "Newest Unpaid", "Expired Deal", "Lost Deal")) {
            leads.put(JSONObject().put("id", "lead-" + name.lowercase().replace(" ", "-")).put("name", name).put("service", "Website"))
        }
        fun mk(name: String, at: Long, extra: (JSONObject) -> Unit = {}): JSONObject {
            val deal = LrwDeals.markWon(ws, name, at)!!
            deal.put("status", "invoice_sent").put("invoiceStatus", "unpaid")
                .put("paymentLinkId", "plink_" + name.lowercase().replace(" ", "_"))
                .put("paymentLink", "https://buy.stripe.com/" + name.lowercase().replace(" ", "_"))
                .put("invoiceSentAt", at)
            extra(deal)
            return deal
        }
        mk("Oldest Unpaid", now - 12 * day)
        mk("Middle Unpaid", now - 4 * day)
        mk("Newest Unpaid", now - 1 * day - 1000)
        mk("Old Paid", now - 30 * day) { it.put("status", "paid").put("invoiceStatus", "paid").put("paidAt", now - 20 * day).put("paidCents", 34900) }
        mk("Expired Deal", now - 30 * day) { it.put("invoiceStatus", "expired") }
        mk("Lost Deal", now - 30 * day) { it.put("status", "lost") }
        val rows = LrwDeals.unpaidList(ws, now)
        assertEquals(listOf("Oldest Unpaid", "Middle Unpaid", "Newest Unpaid"), rows.map { it.getString("lead") })
        assertEquals("Unpaid for 12 days", LrwDeals.unpaidAgeLine(rows[0], now))
        assertEquals("Unpaid for 4 days", LrwDeals.unpaidAgeLine(rows[1], now))
        assertEquals("Unpaid for 1 day", LrwDeals.unpaidAgeLine(rows[2], now))
        assertEquals("Unpaid for less than a day", LrwDeals.unpaidAgeLine(JSONObject().put("invoiceSentAt", now - 3600 * 1000L), now))
    }

    @Test
    fun unpaidInvoiceFollowUpUsesPiece51RouteOnceAndLeavesSalesLoopAlone() = runBlocking {
        val env = Env()
        val store = LrwStore(File(tempDir(), "lrw"))
        val files = FileStore(tempDir(), tempDir())
        val approvals = mutableListOf<ApprovalRequest>()
        val b = box(store, files, env, approve = { approvals.add(it); true })
        seedSentDraft(b, store)
        val deal = markWon(store)
        var r = b.run(ToolCall("lrw_create_payment_link", JSONObject().put("deal", deal.getString("id"))))!!
        assertTrue(r.text, r.ok)
        val before = store.load()
        val beforeLead = JSONObject(before.getJSONArray("leads").getJSONObject(0).toString())

        r = b.run(ToolCall("lrw_send_follow_up", JSONObject().put("deal", deal.getString("id"))))!!
        assertTrue(r.text, r.ok)
        assertTrue(r.text.contains("Invoice follow-up sent to ada@example.com from rook@agentmail.to. Subject: Invoice reminder: Website for Alpha."))
        assertEquals(2, env.sendCalls)
        assertEquals("Invoice reminder: Website for Alpha", env.sentSubjects[1])
        assertTrue(env.sentTexts[1].contains("349.00 payment link for Website: https://buy.stripe.com/test_abc123") || env.sentTexts[1].contains("\\$349.00 payment link for Website: https://buy.stripe.com/test_abc123"))
        assertEquals(3, approvals.size)
        assertEquals("lrw_send_follow_up", approvals[2].tool)
        assertEquals("Send invoice follow-up", approvals[2].action.let { if (it.startsWith("Send invoice follow-up")) "Send invoice follow-up" else it })

        var ws = store.load()
        val d = LrwOutreach.findDraft(ws, "invoice-followup-" + deal.getString("id"))!!
        assertEquals("sent", d.getString("status"))
        assertTrue(d.getBoolean("invoiceFollowUp"))
        assertEquals(deal.getString("id"), d.getString("dealId"))
        assertEquals(1, countKind(ws, "follow_up_sent"))
        val afterLead = ws.getJSONArray("leads").getJSONObject(0)
        assertEquals(beforeLead.getInt("followUpCount"), afterLead.getInt("followUpCount"))
        assertEquals(beforeLead.getLong("nextFollowUpAt"), afterLead.getLong("nextFollowUpAt"))
        assertEquals(beforeLead.getLong("lastSendAt"), afterLead.getLong("lastSendAt"))
        val beforeSends = env.sendCalls

        r = b.run(ToolCall("lrw_send_follow_up", JSONObject().put("deal", deal.getString("id"))))!!
        assertTrue(r.ok)
        assertTrue(r.text.contains("already sent"))
        assertEquals(beforeSends, env.sendCalls)
        assertEquals(1, countKind(store.load(), "follow_up_sent"))

        ws = store.load()
        val link = JSONObject().put("id", "plink_test1").put("active", true)
        LrwDeals.applyStripeRead(ws, deal.getString("id"), link,
            JSONArray().put(JSONObject().put("id", "cs_paid").put("payment_link", "plink_test1").put("payment_status", "paid").put("amount_total", 34900).put("created", 1)), t0)
        store.save(ws)
        r = b.run(ToolCall("lrw_send_follow_up", JSONObject().put("deal", deal.getString("id"))))!!
        assertFalse(r.ok)
        assertTrue(r.text.contains("already paid. Nothing was sent"))
        assertEquals(beforeSends, env.sendCalls)
    }

    @Test
    fun dealLostWritesOnceAndPaidDealCannotBeLost() {
        val store = LrwStore(File(tempDir(), "lrw"))
        val ws = store.load()
        ws.put("leads", JSONArray().put(JSONObject().put("id", "lead-alpha").put("name", "Alpha").put("service", "Website")))
        store.save(ws)
        val deal = markWon(store)
        var wsNow = store.load()
        var pair = LrwDeals.markLost(wsNow, deal.getString("id"), t0 + 1000)
        assertEquals("", pair.second)
        assertEquals("lost", pair.first!!.getString("status"))
        store.save(wsNow)
        wsNow = store.load()
        assertEquals(1, countKind(wsNow, "deal_lost"))
        assertEquals(34900L, firstEvent(wsNow, "deal_lost")!!.getLong("amountCents"))
        pair = LrwDeals.markLost(wsNow, deal.getString("id"), t0 + 2000)
        assertEquals("", pair.second)
        store.save(wsNow)
        assertEquals(1, countKind(store.load(), "deal_lost"))

        wsNow = store.load()
        wsNow.getJSONArray("leads").put(JSONObject().put("id", "lead-beta").put("name", "Beta").put("service", "Website"))
        store.save(wsNow)
        val paid = markWon(store, "Beta")
        wsNow = store.load()
        LrwDeals.findDeal(wsNow, paid.getString("id"))!!.put("status", "paid").put("invoiceStatus", "paid")
            .put("paymentLinkId", "plink_b").put("paymentLink", "https://buy.stripe.com/b").put("paidAt", t0).put("paidCents", 34900)
        pair = LrwDeals.markLost(wsNow, paid.getString("id"), t0 + 3000)
        assertTrue(pair.second.contains("already paid"))
        store.save(wsNow)
        wsNow = store.load()
        assertEquals("paid", LrwDeals.findDeal(wsNow, paid.getString("id"))!!.getString("status"))
        assertEquals(1, countKind(wsNow, "deal_lost"))
    }

    @Test
    fun abliteratedRefusesWithNoStripeReadAndDashboardPicksUpDealEvents() = runBlocking {
        val env = Env()
        val store = LrwStore(File(tempDir(), "lrw"))
        val files = FileStore(tempDir(), tempDir())
        val off = box(store, files, env, incognito = true)
        val ws0 = store.load()
        ws0.put("leads", JSONArray().put(JSONObject().put("id", "lead-alpha").put("name", "Alpha").put("service", "Website")))
        store.save(ws0)
        var r = off.run(ToolCall("lrw_create_payment_link", JSONObject().put("deal", "deal-lead-alpha")))!!
        assertFalse(r.ok)
        assertTrue(r.text.contains("Abliterated mode"))
        r = off.run(ToolCall("lrw_refresh_deals", JSONObject()))!!
        assertFalse(r.ok)
        assertTrue(r.text.contains("Abliterated mode"))
        assertEquals(0, env.stripeCalls)
        assertEquals(0, store.load().getJSONArray("deals").length())

        val env2 = Env()
        val store2 = LrwStore(File(tempDir(), "lrw"))
        val b = box(store2, FileStore(tempDir(), tempDir()), env2)
        val ws = store2.load()
        ws.put("leads", JSONArray()
            .put(JSONObject().put("id", "lead-alpha").put("name", "Alpha").put("service", "Website"))
            .put(JSONObject().put("id", "lead-beta").put("name", "Beta").put("service", "Website")))
        store2.save(ws)
        val wsA = store2.load()
        val alpha = LrwDeals.markWon(wsA, "Alpha", t0)!!
        store2.save(wsA)
        r = b.run(ToolCall("lrw_create_payment_link", JSONObject().put("deal", alpha.getString("id"))))!!
        assertTrue(r.text, r.ok)
        val wsNow = store2.load()
        LrwDeals.applyStripeRead(wsNow, alpha.getString("id"), JSONObject().put("id", "plink_test1").put("active", true),
            JSONArray().put(JSONObject().put("id", "cs_paid").put("payment_link", "plink_test1").put("payment_status", "paid").put("amount_total", 34900).put("created", t0 / 1000L).put("payment_intent", "pi_1")), t0)
        store2.save(wsNow)
        val wsLost = store2.load()
        val beta = LrwDeals.markWon(wsLost, "Beta", t0)!!
        LrwDeals.markLost(wsLost, beta.getString("id"), t0)
        store2.save(wsLost)

        val finalWs = store2.load()
        assertEquals(1, countKind(finalWs, "deal_won") - 1) // two deal_won total
        assertEquals(2, countKind(finalWs, "deal_won"))
        assertEquals(1, countKind(finalWs, "invoice_sent"))
        assertEquals(1, countKind(finalWs, "invoice_paid"))
        assertEquals(1, countKind(finalWs, "deal_lost"))
        val metrics = LrwMetricsRules.compute(finalWs, "7d", t0 + 1000)
        assertFalse(metrics.getBoolean("empty"))
        val top = metrics.getJSONObject("top")
        assertEquals(2, top.getInt("dealsWon"))
        assertEquals(1, top.getInt("dealsLost"))
        assertEquals(34900L, top.getLong("dollarsInvoicedCents"))
        assertEquals(34900L, top.getLong("dollarsPaidCents"))
    }
}
