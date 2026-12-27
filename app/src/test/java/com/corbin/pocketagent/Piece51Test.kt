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

class Piece51Test {
    private fun tempDir(): File = Files.createTempDirectory("p51").toFile()
    private val day = 24L * 60L * 60L * 1000L
    private val t0: Long = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
        set(2026, 11, 27, 12, 0, 0); set(Calendar.MILLISECOND, 0)
    }.timeInMillis
    private val draftText = "Hi Alpha, I saw your site. A one-page site is \$349 one time. If you would rather not hear from me, reply stop and I will not write again."

    private class EmailEnv {
        var failSend = false
        var sendCalls = 0
        val sentTo = mutableListOf<String>()
        fun http(m: String, u: String, b: String?): HttpX.Res {
            if (m == "GET" && u.endsWith("/v0/inboxes?limit=100")) return HttpX.Res(200, """{"inboxes":[{"inbox_id":"inbox-own","email":"rook@agentmail.to","client_id":"rook-own-inbox-v1"}]}""")
            if (m == "POST" && u.contains("/inboxes/inbox-own/drafts")) return HttpX.Res(200, """{"draft_id":"d1"}""")
            if (m == "POST" && u.contains("/inboxes/inbox-own/messages/send")) {
                sendCalls++
                val to = Regex("\"to\":\\[\"([^\"]+)\"\\]").find(b ?: "")?.groupValues?.getOrNull(1).orEmpty()
                if (failSend) return HttpX.Res(500, """{"message":"SMTP down"}""")
                sentTo.add(to)
                return HttpX.Res(200, """{"message_id":"msg_$sendCalls"}""")
            }
            return HttpX.Res(404, "{}")
        }
    }

    private fun emailService(env: EmailEnv): OwnEmailService =
        OwnEmailService("am_secret", MemoryOwnEmailState(), { m, u, _, b, _ -> env.http(m, u, b) })

    private fun box(
        store: LrwStore,
        files: FileStore,
        email: OwnEmailService,
        now: () -> Long,
        approve: suspend (ApprovalRequest) -> Boolean? = { true },
        auto: Boolean = false
    ): LrwToolbox {
        val envHolder = email
        return LrwToolbox(
            store = store, files = files, incognito = { false },
            keys = LrwKeys("", "", "am_secret"),
            approve = approve, decide = { null },
            clock = now,
            ownEmail = envHolder,
            followUpAutoSend = { auto }
        )
    }

    private suspend fun seedDraft(box: LrwToolbox, store: LrwStore, lead: String = "Alpha", to: String = "ada@example.com"): String {
        var r = box.run(ToolCall("lrw_save_lead", JSONObject().put("name", lead).put("url", "https://${lead.lowercase()}.example").put("gap", "no site").put("service", "Website")))!!
        assertTrue(r.text, r.ok)
        r = box.run(ToolCall("lrw_save_draft", JSONObject().put("lead", lead).put("to", to).put("subject", "Your site for $lead").put("text", draftText)))!!
        assertTrue(r.text, r.ok)
        val drafts = store.load().getJSONArray("drafts")
        return drafts.getJSONObject(drafts.length() - 1).getString("id")
    }

    @Test
    fun approvalSendsExactlyOnceAndStartsThreeDayLoop() = runBlocking {
        val env = EmailEnv()
        val store = LrwStore(File(tempDir(), "lrw"))
        val files = FileStore(tempDir(), tempDir())
        val approvals = mutableListOf<ApprovalRequest>()
        val b = box(store, files, emailService(env), { t0 }, approve = { approvals.add(it); true })
        val id = seedDraft(b, store)
        var r = b.run(ToolCall("lrw_send_draft", JSONObject().put("id", id)))!!
        assertTrue(r.text, r.ok)
        assertEquals(1, env.sendCalls)
        assertEquals(1, approvals.size)
        assertEquals("lrw_send_draft", approvals[0].tool)
        var ws = store.load()
        assertEquals("sent", LrwOutreach.findDraft(ws, id)!!.getString("status"))
        assertEquals(1, LrwEvents.normalize(ws.getJSONArray("events")).let { a ->
            (0 until a.length()).count { a.getJSONObject(it).getString("kind") == "email_sent" }
        })
        val lead = LrwOutreach.findLead(ws, "Alpha")!!
        assertEquals("active", lead.getString("followUpState"))
        assertEquals(0, lead.getInt("followUpCount"))
        val emailAt = ws.getJSONArray("events").let { a -> (0 until a.length()).map { a.getJSONObject(it) }.first { it.getString("kind") == "email_sent" }.getLong("at") }
        assertEquals(emailAt + 3 * day, lead.getLong("nextFollowUpAt"))

        r = b.run(ToolCall("lrw_send_draft", JSONObject().put("id", id)))!!
        assertTrue(r.ok)
        assertTrue(r.text.contains("already sent", ignoreCase = true))
        assertEquals(1, env.sendCalls)
        assertEquals(1, approvals.size)
        ws = store.load()
        val events = ws.getJSONArray("events")
        assertEquals(1, (0 until events.length()).count { events.getJSONObject(it).getString("kind") == "email_sent" })
        assertEquals(1, (0 until events.length()).count { events.getJSONObject(it).getString("kind") == "follow_up_scheduled" })
    }

    @Test
    fun deniedApprovalAndFailedSendKeepDraftWaitingWithNoSentEvent() = runBlocking {
        val env = EmailEnv()
        val store = LrwStore(File(tempDir(), "lrw"))
        val files = FileStore(tempDir(), tempDir())
        var yes = false
        val b = box(store, files, emailService(env), { t0 }, approve = { yes })
        val id = seedDraft(b, store)
        var r = b.run(ToolCall("lrw_send_draft", JSONObject().put("id", id)))!!
        assertFalse(r.ok)
        assertTrue(r.text.contains("Denied"))
        assertEquals(0, env.sendCalls)
        var ws = store.load()
        assertEquals("pending", LrwOutreach.findDraft(ws, id)!!.getString("status"))
        assertEquals(0, (0 until ws.getJSONArray("events").length()).count { ws.getJSONArray("events").getJSONObject(it).getString("kind") == "email_sent" })

        yes = true
        env.failSend = true
        r = b.run(ToolCall("lrw_send_draft", JSONObject().put("id", id)))!!
        assertFalse(r.ok)
        assertFalse(r.ok)
        assertTrue(r.text.contains("Email is not available right now") || r.text.contains("SMTP down"))
        assertEquals(0, env.sentTo.size)
        ws = store.load()
        val d = LrwOutreach.findDraft(ws, id)!!
        assertEquals("pending", d.getString("status"))
        assertTrue(d.getString("lastError").contains("Email is not available right now") || d.getString("lastError").contains("SMTP down"))
        assertEquals(0, (0 until ws.getJSONArray("events").length()).count { ws.getJSONArray("events").getJSONObject(it).getString("kind") == "email_sent" })
        assertEquals(0, (0 until ws.getJSONArray("events").length()).count { ws.getJSONArray("events").getJSONObject(it).getString("kind") == "follow_up_scheduled" })

        env.failSend = false
        r = b.run(ToolCall("lrw_send_draft", JSONObject().put("id", id)))!!
        assertTrue(r.text, r.ok)
        assertEquals(1, env.sentTo.size)
        ws = store.load()
        assertEquals(1, (0 until ws.getJSONArray("events").length()).count { ws.getJSONArray("events").getJSONObject(it).getString("kind") == "email_sent" })
    }

    @Test
    fun noMessageRouteSaysSoAndLeavesDraftWaiting() = runBlocking {
        val env = EmailEnv()
        val store = LrwStore(File(tempDir(), "lrw"))
        val files = FileStore(tempDir(), tempDir())
        var asked = 0
        val b = box(store, files, emailService(env), { t0 }, approve = { asked++; true })
        val id = seedDraft(b, store, "Phone Only", "")
        val r = b.run(ToolCall("lrw_send_draft", JSONObject().put("id", id)))!!
        assertFalse(r.ok)
        assertTrue(r.text, r.text.contains("No message route is wired for the listing channel yet. Nothing was sent. The draft stays waiting."))
        assertEquals(0, env.sendCalls)
        assertEquals(0, asked)
        val ws = store.load()
        assertEquals("pending", LrwOutreach.findDraft(ws, id)!!.getString("status"))
        val events = ws.getJSONArray("events")
        assertEquals(0, (0 until events.length()).count { events.getJSONObject(it).getString("kind") in listOf("email_sent", "message_sent") })
    }

    @Test
    fun scheduleGapsAndStopRulesAreRight() {
        val ws = LrwRules.defaultWorkspace(t0)
        val leads = ws.getJSONArray("leads")
        leads.put(JSONObject().put("id", "lead-alpha").put("name", "Alpha").put("service", "Website"))
        val lead = leads.getJSONObject(0)
        val draft = JSONObject().put("id", "draft-1").put("lead", "Alpha").put("to", "ada@example.com").put("subject", "Your site").put("text", draftText).put("status", "pending")
        ws.getJSONArray("drafts").put(draft)
        LrwOutreach.recordInitialSend(ws, draft, "rook@example.com", t0)
        assertEquals(t0, lead.getLong("lastSendAt"))
        assertEquals(t0 + 3 * day, lead.getLong("nextFollowUpAt"))
        assertEquals(0, lead.getInt("followUpCount"))
        assertFalse(LrwOutreach.isDue(lead, t0 + 3 * day - 1))
        assertTrue(LrwOutreach.isDue(lead, t0 + 3 * day))

        val fu1 = LrwOutreach.ensureFollowUpDraft(ws, lead, draft, 1, t0 + 3 * day)
        LrwOutreach.recordFollowUpSent(ws, lead, fu1, "rook@example.com", t0 + 3 * day)
        assertEquals(1, lead.getInt("followUpCount"))
        assertEquals(t0 + 10 * day, lead.getLong("nextFollowUpAt"))
        assertEquals("active", lead.getString("followUpState"))
        assertFalse(LrwOutreach.isDue(lead, t0 + 10 * day - 1))
        assertTrue(LrwOutreach.isDue(lead, t0 + 10 * day))

        val fu2 = LrwOutreach.ensureFollowUpDraft(ws, lead, draft, 2, t0 + 10 * day)
        LrwOutreach.recordFollowUpSent(ws, lead, fu2, "rook@example.com", t0 + 10 * day)
        assertEquals(2, lead.getInt("followUpCount"))
        assertEquals(0L, lead.getLong("nextFollowUpAt"))
        assertEquals("stopped", lead.getString("followUpState"))
        assertEquals("two follow-ups sent", lead.getString("followUpStopReason"))
        assertFalse(LrwOutreach.isDue(lead, t0 + 90 * day))
        val events = LrwEvents.normalize(ws.getJSONArray("events"))
        fun count(kind: String) = (0 until events.length()).count { events.getJSONObject(it).getString("kind") == kind }
        assertEquals(2, count("follow_up_scheduled"))
        assertEquals(2, count("follow_up_sent"))
        assertEquals(1, count("follow_up_stopped"))

        val ws2 = LrwRules.defaultWorkspace(t0)
        ws2.getJSONArray("leads").put(JSONObject().put("id", "lead-beta").put("name", "Beta"))
        val lead2 = ws2.getJSONArray("leads").getJSONObject(0)
        val d2 = JSONObject().put("id", "d2").put("lead", "Beta").put("to", "b@example.com").put("subject", "Hi").put("text", draftText)
        ws2.getJSONArray("drafts").put(d2)
        LrwOutreach.recordInitialSend(ws2, d2, "rook@example.com", t0)
        assertTrue(LrwOutreach.pause(ws2, lead2, t0 + 100) != null)
        assertEquals("paused", lead2.getString("followUpState"))
        assertFalse(LrwOutreach.isDue(lead2, t0 + 4 * day))
        assertEquals(null, LrwOutreach.pause(ws2, lead2, t0 + 101))
        assertTrue(LrwOutreach.resume(ws2, lead2, t0 + 200) != null)
        assertEquals("active", lead2.getString("followUpState"))
        assertTrue(LrwOutreach.isDue(lead2, t0 + 3 * day))
        assertTrue(LrwOutreach.stop(ws2, lead2, t0 + 300) != null)
        assertEquals("stopped", lead2.getString("followUpState"))
        assertEquals(0L, lead2.getLong("nextFollowUpAt"))
        assertEquals(null, LrwOutreach.stop(ws2, lead2, t0 + 301))
        val e2 = ws2.getJSONArray("events")
        assertEquals(2, (0 until e2.length()).count { e2.getJSONObject(it).getString("kind") == "follow_up_stopped" })
    }

    @Test
    fun repliesStopOnlyInterestedAndNoAndUnclearFlagsPerson() = runBlocking {
        val env = EmailEnv()
        val store = LrwStore(File(tempDir(), "lrw"))
        val files = FileStore(tempDir(), tempDir())
        val b = box(store, files, emailService(env), { t0 })
        for (name in listOf("Interested", "No", "NotNow", "Unclear")) seedDraft(b, store, name, "${name.lowercase()}@example.com")
        // Start each loop through the real engine with a known time.
        val ws = store.load()
        val drafts = ws.getJSONArray("drafts")
        for (i in 0 until drafts.length()) {
            val d = drafts.getJSONObject(i)
            val lead = LrwOutreach.findLead(ws, d.getString("lead"))!!
            LrwOutreach.ensureFollowUpDraft(ws, lead, d, 1, t0)
            LrwOutreach.recordInitialSend(ws, d, "rook@example.com", t0)
        }
        store.save(ws)
        val map = mapOf("Interested" to "interested", "No" to "no", "NotNow" to "not_now", "Unclear" to "unclear")
        for ((name, sorter) in map) {
            val r = b.run(ToolCall("lrw_log_event", JSONObject().put("kind", "reply_received").put("name", name).put("sorter", sorter)))!!
            assertTrue(r.text, r.ok)
        }
        val out = store.load()
        val interested = LrwOutreach.findLead(out, "Interested")!!
        assertEquals("interested", interested.getString("sorter"))
        assertEquals("stopped", interested.getString("followUpState"))
        assertEquals(0L, interested.getLong("nextFollowUpAt"))
        val no = LrwOutreach.findLead(out, "No")!!
        assertEquals("no", no.getString("sorter"))
        assertEquals("stopped", no.getString("followUpState"))
        assertEquals(0L, no.getLong("nextFollowUpAt"))
        val notNow = LrwOutreach.findLead(out, "NotNow")!!
        assertEquals("not_now", notNow.getString("sorter"))
        assertEquals("active", notNow.getString("followUpState"))
        assertTrue(notNow.getLong("nextFollowUpAt") > 0L)
        assertFalse(notNow.getBoolean("needsPerson"))
        val unclear = LrwOutreach.findLead(out, "Unclear")!!
        assertEquals("unclear", unclear.getString("sorter"))
        assertEquals("active", unclear.getString("followUpState"))
        assertTrue(unclear.getLong("nextFollowUpAt") > 0L)
        assertTrue(unclear.getBoolean("needsPerson"))
        val events = out.getJSONArray("events")
        fun stops(name: String) = (0 until events.length()).count {
            val e = events.getJSONObject(it)
            e.getString("kind") == "follow_up_stopped" && e.getString("name") == name
        }
        assertEquals(1, stops("Interested"))
        assertEquals(1, stops("No"))
        assertEquals(0, stops("NotNow"))
        assertEquals(0, stops("Unclear"))
        val reply = b.run(ToolCall("lrw_log_event", JSONObject().put("kind", "reply_received").put("name", "Interested").put("sorter", "interested")))!!
        assertTrue(reply.ok)
        assertEquals(1, stops("Interested"))
    }

    @Test
    fun autoSendOffByDefaultAndAsksForFollowUp() = runBlocking {
        assertEquals(false, Bot(id = 1, name = "Rook", job = "", color = "blue").followUpAutoSend)
        assertEquals(false, BotTemplates.byKey("blank").let { BotTemplates.duplicate(Bot(1, "A", "", "blue"), emptyList()).followUpAutoSend })
        for (auto in listOf(false, true)) {
            val env = EmailEnv()
            val store = LrwStore(File(tempDir(), "lrw"))
            val files = FileStore(tempDir(), tempDir())
            var now = t0
            val approvals = mutableListOf<ApprovalRequest>()
            val b = box(store, files, emailService(env), { now }, approve = { approvals.add(it); true }, auto = auto)
            val id = seedDraft(b, store)
            assertTrue(b.run(ToolCall("lrw_send_draft", JSONObject().put("id", id)))!!.ok)
            val before = approvals.size
            now = t0 + 3 * day
            val r = b.run(ToolCall("lrw_send_follow_up", JSONObject().put("lead", "Alpha")))!!
            assertTrue(r.text, r.ok)
            assertEquals(if (auto) before else before + 1, approvals.size)
            assertEquals(2, env.sendCalls)
            val ws = store.load()
            val lead = LrwOutreach.findLead(ws, "Alpha")!!
            assertEquals(1, lead.getInt("followUpCount"))
            assertEquals(now + 7 * day, lead.getLong("nextFollowUpAt"))
            val events = ws.getJSONArray("events")
            assertEquals(1, (0 until events.length()).count { events.getJSONObject(it).getString("kind") == "follow_up_sent" })

            // Not due yet: no extra send. Sending the same sent follow-up draft again is refused.
            val early = b.run(ToolCall("lrw_send_follow_up", JSONObject().put("lead", "Alpha")))!!
            assertFalse(early.ok)
            assertTrue(early.text.contains("No follow-up is due"))
            assertEquals(2, env.sendCalls)
            val fu = (0 until events.length()).map { events.getJSONObject(it) }.first { it.getString("kind") == "follow_up_sent" }
            val fuId = fu.getString("ref").removePrefix("draft:").removeSuffix(":send")
            val same = b.run(ToolCall("lrw_send_draft", JSONObject().put("id", fuId)))!!
            assertTrue(same.ok)
            assertTrue(same.text.contains("already sent", ignoreCase = true))
            assertEquals(2, env.sendCalls)
        }
    }

    @Test
    fun abliteratedRefusesSendsAndWritesNothing() = runBlocking {
        val env = EmailEnv()
        val dir = tempDir()
        val store = LrwStore(File(dir, "lrw"), incognito = { true })
        val files = FileStore(tempDir(), tempDir())
        val b = LrwToolbox(
            store = store, files = files, incognito = { true },
            keys = LrwKeys("", "", "am_secret"), approve = { true }, decide = { null },
            clock = { t0 }, ownEmail = emailService(env)
        )
        val r1 = b.run(ToolCall("lrw_send_draft", JSONObject().put("id", "draft-1")))!!
        assertFalse(r1.ok)
        assertTrue(r1.text.contains("Abliterated"))
        val r2 = b.run(ToolCall("lrw_send_follow_up", JSONObject().put("lead", "Alpha")))!!
        assertFalse(r2.ok)
        assertTrue(r2.text.contains("Abliterated"))
        assertEquals(0, env.sendCalls)
        assertFalse(File(File(dir, "lrw"), "workspace.json").exists())
    }

    @Test
    fun dashboardPicksUpNewEventsFromRealLog() = runBlocking {
        val env = EmailEnv()
        val store = LrwStore(File(tempDir(), "lrw"))
        val files = FileStore(tempDir(), tempDir())
        var now = t0
        val b = box(store, files, emailService(env), { now }, approve = { true }, auto = true)
        val id = seedDraft(b, store)
        assertTrue(b.run(ToolCall("lrw_send_draft", JSONObject().put("id", id)))!!.ok)
        now = t0 + 3 * day
        assertTrue(b.run(ToolCall("lrw_send_follow_up", JSONObject().put("lead", "Alpha")))!!.ok)
        now = t0 + 10 * day
        assertTrue(b.run(ToolCall("lrw_send_follow_up", JSONObject().put("lead", "Alpha")))!!.ok)
        assertTrue(b.run(ToolCall("lrw_log_event", JSONObject().put("kind", "reply_received").put("name", "Alpha").put("sorter", "unclear")))!!.ok)
        val ws = store.load()
        val m = LrwMetricsRules.compute(ws, "30d", now + 1)
        val events = ws.getJSONArray("events")
        assertEquals(events.length(), m.getInt("eventsTotal"))
        assertEquals(events.length(), m.getInt("currentActions"))
        assertEquals(3, m.getJSONObject("top").getInt("messagesAndEmailsSent"))
        assertEquals(1, m.getJSONObject("top").getInt("replies"))
        assertEquals(0, m.getJSONObject("top").getInt("interestedReplies"))
        assertEquals(3, m.getJSONArray("graphs").getJSONObject(1).getJSONArray("series").getJSONObject(1).getLong("total"))
        val kinds = (0 until events.length()).map { events.getJSONObject(it).getString("kind") }
        for (kind in listOf("email_sent", "follow_up_sent", "follow_up_scheduled", "follow_up_stopped", "reply_received")) {
            assertTrue("missing $kind", kinds.contains(kind))
        }
    }
}
