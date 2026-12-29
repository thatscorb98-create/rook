package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.File

/** Piece 81: draft cards you can read, edit, send or discard; secret cards; persistence and sync. */
class Piece81Test {
    private val now = 1_800_000_000_000L
    private val sentAt = 1_800_000_300_000L
    private val dir = File(System.getProperty("java.io.tmpdir") ?: ".", "p81_test_" + System.nanoTime())

    @Before fun setUp() {
        ApprovalBridge.gate = null
        ApprovalBridge.registry = null
        ApprovalBridge.autoApprove = false
        dir.mkdirs()
    }

    @After fun tearDown() {
        ApprovalBridge.gate = null
        ApprovalBridge.registry = null
        ApprovalBridge.autoApprove = false
        dir.deleteRecursively()
    }

    private fun card(kind: String, target: String, subject: String, body: String, tool: String, args: JSONObject): DraftCard =
        DraftCards.fromToolCall("card-1", 1L, 7L, tool, args, now, raw = "$tool raw-args")!!.copy(
            kind = kind, target = target, subject = subject, body = body
        )

    private class FakeGmailOps : GmailOps {
        val calls = mutableListOf<List<String>>()
        var next = "Sent the email to michael@mareinandbradley.com."
        override suspend fun search(query: String, max: Int): String = ""
        override suspend fun read(id: String): String = ""
        override suspend fun send(to: String, subject: String, body: String): String = sendFor("", to, subject, body)
        override suspend fun draft(to: String, subject: String, body: String): String = ""
        override suspend fun sendFor(accountEmail: String, to: String, subject: String, body: String): String {
            calls.add(listOf(accountEmail, to, subject, body)); return next
        }
    }

    private class FakeCalendarOps : CalendarOps {
        val calls = mutableListOf<String>()
        var next = "Created phone calendar event."
        override suspend fun phoneList(days: Int): String = ""
        override suspend fun phoneCreate(title: String, startMs: Long, endMs: Long, location: String, description: String): String {
            calls.add("phone:$title:$startMs:$endMs:$location:$description"); return next
        }
        override suspend fun phoneUpdate(id: Long, title: String, startMs: Long, endMs: Long, location: String, description: String): String = ""
        override suspend fun phoneDelete(id: Long): String = ""
        override suspend fun googleList(days: Int): String = ""
        override suspend fun googleCreate(title: String, startMs: Long, endMs: Long, location: String, description: String): String {
            calls.add("google:$title:$startMs:$endMs:$location:$description"); return next
        }
        override suspend fun googleUpdate(id: String, title: String, startMs: Long, endMs: Long, location: String, description: String): String = ""
        override suspend fun googleDelete(id: String): String = ""
    }

    private fun runner(
        onDraft: (DraftCard) -> Unit = {},
        gmail: GmailOps = FakeGmailOps(),
        calendar: CalendarOps = FakeCalendarOps(),
        asker: suspend (String) -> String? = { "ANSWER" }
    ): ToolRunner = ToolRunner(
        memory = MemoryService(InMemoryBackend()),
        files = FileStore(dir, dir),
        web = BackgroundWeb(),
        asker = asker,
        gmailOps = gmail,
        calendarOps = calendar,
        onDraftCard = onDraft,
        draftSessionId = 7L
    )

    @Test
    fun cardsCreatedForEmailSlackAndCalendar() {
        val email = DraftCards.fromToolCall(
            "e1", 1, 7, "gmail_send",
            JSONObject().put("to", "michael@mareinandbradley.com").put("subject", "Saturday plan").put("body", "Hi Michael, see you at 9."), now
        )!!
        assertEquals(DraftCards.KIND_EMAIL, email.kind)
        assertEquals(DraftCards.STATUS_DRAFT, email.status)
        assertEquals("michael@mareinandbradley.com", email.target)
        assertEquals("Saturday plan", email.subject)
        assertEquals("Hi Michael, see you at 9.", email.body)
        assertTrue(email.actionJson.contains("gmail_send"))

        val slack = DraftCards.fromToolCall(
            "s1", 1, 7, "slack_send",
            JSONObject().put("channel", "general").put("text", "The shop list is ready."), now
        )!!
        assertEquals(DraftCards.KIND_SLACK, slack.kind)
        assertEquals("#general", slack.target)
        assertEquals("The shop list is ready.", slack.body)

        val cal = DraftCards.fromToolCall(
            "c1", 1, 7, "calendar_create",
            JSONObject().put("title", "Standup").put("start", "2026-12-30 09:00").put("end", "2026-12-30 09:30")
                .put("location", "Office").put("description", "Daily standup"), now
        )!!
        assertEquals(DraftCards.KIND_CALENDAR, cal.kind)
        assertEquals("Standup", cal.subject)
        assertEquals("2026-12-30 09:00 to 2026-12-30 09:30", cal.target)
        assertTrue(cal.body.contains("Daily standup"))
        assertTrue(cal.body.contains("Location: Office"))
        // A read-only or non-outbound tool does not make a card.
        assertEquals(null, DraftCards.fromToolCall("x", 1, 7, "gmail_search", JSONObject(), now))
    }

    @Test
    fun cardRendersRealRecipientAndBodyAndHasEditSendDiscardControls() {
        val source = File("src/main/java/com/corbin/pocketagent/ChatAdapter.kt").readText()
        val layout = File("src/main/res/layout/item_draft_card.xml").readText()
        assertTrue(source.contains("bindDraft"))
        assertTrue(source.contains("onDraftEdit"))
        assertTrue(source.contains("onDraftSend"))
        assertTrue(source.contains("onDraftDiscard"))
        assertTrue(source.contains("0xFFFFF7E6")) // cream card
        assertTrue(source.contains("0xFF1F2A44")) // navy outline
        assertTrue(layout.contains("android:id=\"@+id/draftKind\""))
        assertTrue(layout.contains("android:id=\"@+id/draftTarget\""))
        assertTrue(layout.contains("android:id=\"@+id/draftSubject\""))
        assertTrue(layout.contains("android:id=\"@+id/draftBody\""))
        assertTrue(layout.contains("android:text=\"Edit\""))
        assertTrue(layout.contains("android:text=\"Send\""))
        assertTrue(layout.contains("android:text=\"Discard\""))
        // The card must not show the raw field; Step's existing raw button stays the only raw detail place.
        val bindStart = source.indexOf("private fun bindDraft")
        val bind = source.substring(bindStart)
        assertFalse("card must not render raw detail", bind.contains("card.raw"))
    }

    @Test
    fun editChangesWhatGetsSent() = runBlocking {
        val gmail = FakeGmailOps()
        val sender = DraftCardSender(gmailOps = gmail, clock = { sentAt })
        val original = DraftCards.fromToolCall(
            "e1", 1, 7, "gmail_send",
            JSONObject().put("to", "michael@mareinandbradley.com").put("subject", "Plan").put("body", "Old words"), now
        )!!
        val edited = DraftCards.edit(original, "New edited words.", now + 1000)
        assertEquals("New edited words.", edited.body)
        assertEquals(DraftCards.STATUS_DRAFT, edited.status)
        val after = sender.send(edited)
        assertEquals(DraftCards.STATUS_SENT, after.status)
        assertEquals(1, gmail.calls.size)
        assertEquals("michael@mareinandbradley.com", gmail.calls[0][1])
        assertEquals("Plan", gmail.calls[0][2])
        assertEquals("New edited words.", gmail.calls[0][3])
        assertEquals("sent to michael@mareinandbradley.com at ${DraftCards.timeLabel(sentAt)}", after.receipt)
    }

    @Test
    fun sendProducesRealCallAndPlainReceiptWithoutJson() = runBlocking {
        val gmail = FakeGmailOps()
        val cal = FakeCalendarOps()
        val slackCalls = mutableListOf<String>()
        val sender = DraftCardSender(
            gmailOps = gmail,
            calendarOps = cal,
            slackRunner = { tool, args ->
                slackCalls.add(tool + ":" + args.optString("channel") + ":" + args.optString("text"))
                ToolResult("Sent the Slack message to #general in Acme.", true)
            },
            clock = { sentAt }
        )
        val email = DraftCards.fromToolCall(
            "e1", 1, 7, "gmail_send",
            JSONObject().put("to", "michael@mareinandbradley.com").put("subject", "Hello").put("body", "Body."), now
        )!!
        val sentEmail = sender.send(email)
        assertEquals(DraftCards.STATUS_SENT, sentEmail.status)
        assertTrue(sentEmail.receipt.startsWith("sent to michael@mareinandbradley.com at "))
        assertFalse(sentEmail.receipt.contains("{"));
        assertFalse(sentEmail.receipt.contains("gmail_send"))
        assertFalse(sentEmail.receipt.contains("\""))

        val slack = DraftCards.fromToolCall(
            "s1", 1, 7, "slack_send", JSONObject().put("channel", "general").put("text", "Ready."), now
        )!!
        val sentSlack = sender.send(slack)
        assertEquals(DraftCards.STATUS_SENT, sentSlack.status)
        assertEquals(listOf("slack_send:general:Ready."), slackCalls)
        assertEquals("sent to #general at ${DraftCards.timeLabel(sentAt)}", sentSlack.receipt)

        val calCard = DraftCards.fromToolCall(
            "c1", 1, 7, "calendar_create",
            JSONObject().put("title", "Standup").put("start", "2026-12-30 09:00").put("end", "2026-12-30 09:30")
                .put("description", "Daily standup"), now
        )!!
        val sentCal = sender.send(calCard)
        assertEquals(DraftCards.STATUS_SENT, sentCal.status)
        assertEquals(1, cal.calls.size)
        assertTrue(cal.calls[0].startsWith("phone:Standup:"))
        assertEquals("added 2026-12-30 09:00 to 2026-12-30 09:30 at ${DraftCards.timeLabel(sentAt)}", sentCal.receipt)

        // A real failure gives plain words and a retryable error status, not raw JSON.
        gmail.next = "Error: {\"error\":{\"message\":\"Gmail is not connected.\"}}"
        val failed = sender.send(email.copy(id = "e2", status = DraftCards.STATUS_DRAFT))
        assertEquals(DraftCards.STATUS_ERROR, failed.status)
        assertEquals("Gmail is not connected.", failed.receipt)
        assertFalse(failed.receipt.contains("{"));
        // Retry sends the same card again.
        gmail.next = "Sent the email to michael@mareinandbradley.com."
        val retried = sender.send(failed)
        assertEquals(DraftCards.STATUS_SENT, retried.status)
    }

    @Test
    fun discardNeverSendsAndLeavesGreyReceipt() = runBlocking {
        val gmail = FakeGmailOps()
        val sender = DraftCardSender(gmailOps = gmail, clock = { sentAt })
        val card = DraftCards.fromToolCall(
            "e1", 1, 7, "gmail_send",
            JSONObject().put("to", "michael@mareinandbradley.com").put("subject", "Plan").put("body", "Body"), now
        )!!
        val discarded = DraftCards.discard(card, now + 500)
        assertEquals(DraftCards.STATUS_DISCARDED, discarded.status)
        assertEquals(DraftCards.DISCARD_LINE, discarded.receipt)
        val after = sender.send(discarded)
        assertEquals(DraftCards.STATUS_DISCARDED, after.status)
        assertTrue("discard must never call the send op", gmail.calls.isEmpty())
        val source = File("src/main/java/com/corbin/pocketagent/ChatAdapter.kt").readText()
        assertTrue(source.contains("STATUS_DISCARDED"))
        assertTrue(source.contains("0xFFE5E5E5"))
    }

    @Test
    fun directModelSendBecomesWaitingCardAndNeverCallsToolOrApproval() = runBlocking {
        val gmail = FakeGmailOps()
        val cards = mutableListOf<DraftCard>()
        var approvalShows = 0
        ApprovalBridge.gate = ApprovalGate(null, { false }, { 5000L }, show = { _, _ -> approvalShows++; true })
        val tools = runner(onDraft = { cards.add(it) }, gmail = gmail)
        val res = tools.run(ToolCall("gmail_send", JSONObject().put("to", "michael@mareinandbradley.com").put("subject", "Plan").put("body", "Body")))
        assertEquals(DraftCards.WAITING_LINE, res.text)
        assertFalse(res.ok)
        assertEquals(1, cards.size)
        assertEquals(DraftCards.KIND_EMAIL, cards[0].kind)
        assertEquals(DraftCards.STATUS_DRAFT, cards[0].status)
        assertEquals(7L, cards[0].sessionId)
        assertTrue(gmail.calls.isEmpty())
        assertEquals("direct send must not open an approval card", 0, approvalShows)

        // Slack and calendar also wait as cards, not as sends.
        val slackCalls = mutableListOf<String>()
        val slack = runner(onDraft = { cards.add(it) })
        val slackRes = slack.run(ToolCall("slack_send", JSONObject().put("channel", "general").put("text", "Hi")))
        assertEquals(DraftCards.WAITING_LINE, slackRes.text)
        val calRes = slack.run(ToolCall("calendar_create", JSONObject().put("title", "Standup").put("start", "2026-12-30 09:00").put("end", "2026-12-30 09:30")))
        assertEquals(DraftCards.WAITING_LINE, calRes.text)
        assertEquals(listOf(DraftCards.KIND_EMAIL, DraftCards.KIND_SLACK, DraftCards.KIND_CALENDAR), cards.map { it.kind })
        assertTrue(slackCalls.isEmpty())

        // A discarded card still never sends from the sender.
        val sender = DraftCardSender(gmailOps = gmail, slackRunner = { t, _ -> slackCalls.add(t); ToolResult("Sent", true) }, clock = { sentAt })
        sender.send(DraftCards.discard(cards[1], now + 1))
        assertTrue(slackCalls.isEmpty())
    }

    @Test
    fun secretCardMasksValueAndNeverStoresItInChatOrDb() = runBlocking {
        val saved = mutableListOf<String>()
        val tools = runner(onDraft = { }, asker = { "SHOULD NOT BE ASKED" })
        var cards = mutableListOf<DraftCard>()
        val secretTools = ToolRunner(
            memory = MemoryService(InMemoryBackend()),
            files = FileStore(dir, dir),
            asker = { "SHOULD NOT BE ASKED" },
            onDraftCard = { cards.add(it) },
            draftSessionId = 7L
        )
        val secretValue = "sk_live_secret_value_4f2a"
        val res = secretTools.run(ToolCall("ask_secret", JSONObject().put("label", "Gmail app password").put("site", "Gmail").put("username", "corbin@example.com")))
        assertEquals(DraftCards.SECRET_WAITING_LINE, res.text)
        assertEquals(1, cards.size)
        val card = cards[0]
        assertEquals(DraftCards.KIND_SECRET, card.kind)
        assertEquals(DraftCards.STATUS_DRAFT, card.status)
        assertEquals("Gmail app password", card.subject)
        assertFalse("secret value must not be on the waiting card", card.body.contains(secretValue))
        assertFalse(card.receipt.contains(secretValue))

        val finished = DraftCards.saveSecret(card, secretValue, now + 100, { _, value -> saved.add(value); true })
        assertEquals(DraftCards.STATUS_SAVED, finished.status)
        assertEquals("ends in 4f2a", finished.hint)
        assertEquals("Saved. It ends in 4f2a.", finished.receipt)
        assertEquals(listOf(secretValue), saved)
        assertFalse("card JSON must not contain the secret value", DraftCards.toJson(finished).toString().contains(secretValue))
        assertFalse("card body must not contain the secret value", finished.body.contains(secretValue))
        val layout = File("src/main/res/layout/item_draft_card.xml").readText()
        assertTrue("secret field must be masked", layout.contains("android:inputType=\"textPassword\""))
        val chat = File("src/main/java/com/corbin/pocketagent/ChatAdapter.kt").readText()
        assertTrue(chat.contains("draftSecretInput"))
        assertFalse("value must never be logged", chat.contains("Log.") && chat.substring(chat.indexOf("bindDraft")).contains("secretInput"))
        val db = File("src/main/java/com/corbin/pocketagent/MemoryDb.kt").readText()
        assertTrue(db.contains("CREATE TABLE IF NOT EXISTS draft_cards"))
        assertFalse("draft_cards must not have a secret value column", db.contains("secret_value"))
        // A plain ask for a final yes is not turned into a secret card.
        assertFalse(DraftCards.isSecretCall("ask", JSONObject().put("text", "Send the email now?")))
        assertTrue(DraftCards.isSecretCall("ask", JSONObject().put("text", "What is your Gmail password?")))
        // The sender uses Vault ops for secret saving and keeps only the hint.
        val sender = DraftCardSender(secretSaver = { _, value -> saved.add("vault:$value"); true }, clock = { now + 200 })
        val viaSender = sender.saveSecret(card, secretValue)
        assertEquals(DraftCards.STATUS_SAVED, viaSender.status)
        assertTrue(viaSender.receipt.contains("ends in 4f2a"))
        assertFalse(DraftCards.toJson(viaSender).toString().contains(secretValue))
        assertTrue(saved.last() == "vault:$secretValue")
    }

    @Test
    fun cardSurvivesReloadAndSentAndDiscardedKeepReceipts() {
        val email = DraftCards.fromToolCall(
            "e1", 1, 7, "gmail_send",
            JSONObject().put("to", "michael@mareinandbradley.com").put("subject", "Plan").put("body", "Body text"), now
        )!!
        // Simulate app restart: encode into stored JSON and read it back.
        val stored = DraftCards.toJson(email).toString()
        val reloaded = DraftCards.fromJsonString(stored)!!
        assertEquals(email, reloaded)
        assertEquals("Body text", reloaded.body)
        assertEquals(DraftCards.STATUS_DRAFT, reloaded.status)
        val stillDraft = DraftCards.toJson(reloaded)
        assertEquals("draft", stillDraft.getString("status"))

        val sent = DraftCards.withSent(email, sentAt)
        val sentReloaded = DraftCards.fromJsonString(DraftCards.toJson(sent).toString())!!
        assertEquals(DraftCards.STATUS_SENT, sentReloaded.status)
        assertEquals(sent.receipt, sentReloaded.receipt)
        assertTrue(sentReloaded.receipt.startsWith("sent to michael@mareinandbradley.com at "))

        val discarded = DraftCards.discard(email, now + 123)
        val discardReloaded = DraftCards.fromJsonString(DraftCards.toJson(discarded).toString())!!
        assertEquals(DraftCards.STATUS_DISCARDED, discardReloaded.status)
        assertEquals(DraftCards.DISCARD_LINE, discardReloaded.receipt)

        val main = File("src/main/java/com/corbin/pocketagent/MainActivity.kt").readText()
        assertTrue(main.contains("draftCardsFor(activeBot.id, memory.activeSessionId, activeChannelId)"))
        assertTrue(main.contains("mergedChatItems(saved, draftCards)"))
        assertTrue(main.contains("saveDraftCard(card)"))
        val db = File("src/main/java/com/corbin/pocketagent/MemoryDb.kt").readText()
        assertTrue(db.contains("fun saveDraftCard(card: DraftCard)"))
        assertTrue(db.contains("fun draftCardsFor(botId: Long, sessionId: Long, channelId: Long = ChannelRules.DEFAULT_ID)"))
        assertTrue(db.contains("status TEXT NOT NULL DEFAULT 'draft'"))
        assertTrue(db.contains("receipt TEXT NOT NULL DEFAULT ''"))
    }

    @Test
    fun syncDraftsNewestWinsAndUnsentDraftDoesNotSend() = runBlocking {
        assertTrue(SyncRules.KINDS.contains("drafts"))
        val older = DraftCards.fromToolCall(
            "d1", 1, 7, "gmail_send",
            JSONObject().put("to", "michael@mareinandbradley.com").put("subject", "Plan").put("body", "Old"), 100L
        )!!.copy(updatedAt = 100L)
        val newer = DraftCards.edit(older, "Newer words", 200L)
        val recOlder = SyncRecord("r1", 100L, false, DraftCards.toJson(older))
        val recNewer = SyncRecord("r1", 200L, false, DraftCards.toJson(newer))
        val winner = SyncMerge.winner(recOlder, recNewer)
        assertEquals(200L, winner.updatedAt)
        assertEquals("Newer words", DraftCards.fromJson(winner.data).body)
        // Reverse order still picks the newest change.
        val reverse = SyncMerge.winner(recNewer, recOlder)
        assertEquals("Newer words", DraftCards.fromJson(reverse.data).body)
        // A remote card that is still an unsent draft stays draft and never sends itself.
        val gmail = FakeGmailOps()
        val sender = DraftCardSender(gmailOps = gmail, clock = { sentAt })
        val fromSync = DraftCards.fromJsonString(DraftCards.toJson(newer).toString())!!
        assertEquals(DraftCards.STATUS_DRAFT, fromSync.status)
        assertTrue(gmail.calls.isEmpty())
        // Only an explicit tap sends it.
        sender.send(fromSync)
        assertEquals(1, gmail.calls.size)
        val sync = File("src/main/java/com/corbin/pocketagent/Sync.kt").readText()
        assertTrue(sync.contains("\"drafts\" ->"))
        assertTrue(sync.contains("if (local != null && local.updatedAt >= incoming.updatedAt) return"))
        assertTrue(sync.contains("val data = DraftCards.toJson(card"))
    }

    @Test
    fun migrationAddsDraftTableKeepsOldDataAndVersion() {
        val db = File("src/main/java/com/corbin/pocketagent/MemoryDb.kt").readText()
        assertTrue(db.contains("private const val VERSION = 38"))
        assertTrue(db.contains("if (oldVersion < 34) createDraftCardsTable(db)"))
        assertTrue(db.contains("id TEXT PRIMARY KEY"))
        assertTrue(db.contains("action_json TEXT NOT NULL DEFAULT '{}'"))
        assertTrue(db.contains("hint TEXT NOT NULL DEFAULT ''"))
        // Old tables and fields stay.
        assertTrue(db.contains("CREATE TABLE IF NOT EXISTS bots"))
        assertTrue(db.contains("allowed_models TEXT NOT NULL DEFAULT ''"))
        assertTrue(db.contains("CREATE TABLE IF NOT EXISTS vault_items"))
        assertTrue(db.contains("CREATE TABLE IF NOT EXISTS bot_messages"))
        assertTrue(db.contains("CREATE TABLE IF NOT EXISTS connector_accounts"))
        assertTrue(db.contains("writableDatabase.delete(\"draft_cards\"") || db.contains("delete(\"draft_cards\""))
        val gradle = File("build.gradle.kts").takeIf { it.exists() }?.readText() ?: File("app/build.gradle.kts").readText()
        assertTrue(gradle.contains("versionCode = 106"))
        assertTrue(gradle.contains("versionName = \"1.81.0\""))
        val notes = File("src/main/java/com/corbin/pocketagent/ReleaseNotes.kt").readText()
        assertTrue(notes.contains("\"1.77.0\""))
        assertTrue(notes.contains("draft card"))
        // Existing always-allow approval logic is untouched for non-draft tools.
        val tools = File("src/main/java/com/corbin/pocketagent/Tools.kt").readText()
        assertTrue(tools.contains("forceApproval?.invoke(call.name) == true"))
        assertTrue(tools.contains("if (DraftCards.isOutboundTool(call.name))"))
        assertTrue(tools.contains("ask_secret"))
        val chat = File("src/main/java/com/corbin/pocketagent/ChatAdapter.kt").readText()
        assertTrue(chat.contains("is UiItem.Draft -> bindDraft"))
        val session = File("src/main/java/com/corbin/pocketagent/Session.kt").readText()
        assertTrue(session.contains("data class Draft(val card: DraftCard)"))
    }
}
