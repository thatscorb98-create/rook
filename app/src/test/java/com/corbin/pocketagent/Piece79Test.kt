package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.file.Files

/** Piece 79: more than one account per connector. Mirrors desktop/test/connector-accounts.test.js. */
class Piece79Test {
    private fun twoGmail(now: Long = 1000L): Map<String, ConnectorAccountList> {
        val (_, s1) = ConnectorAccounts.addAccount(ConnectorAccounts.emptyState(), "gmail", "thatscorb98", "thatscorb98@gmail.com", true, now = now)
        val (_, s2) = ConnectorAccounts.addAccount(s1, "gmail", "corbinjs98", "corbinjs98@gmail.com", true, now = now + 1)
        return s2
    }

    @Test fun addingSecondAccountKeepsFirst() {
        val s = twoGmail()
        val list = ConnectorAccounts.accountsFor(s, "gmail")
        assertEquals(2, list.size)
        assertEquals("thatscorb98", list[0].label)
        assertEquals("thatscorb98@gmail.com", list[0].address)
        assertTrue(list[0].isDefault)
        assertEquals("corbinjs98", list[1].label)
        assertFalse(list[1].isDefault)
        assertTrue(list[0].signedIn && list[1].signedIn)
        assertEquals("Which email: thatscorb98 (thatscorb98@gmail.com) or corbinjs98 (corbinjs98@gmail.com)?",
            ConnectorAccounts.questionLine("gmail", list))
    }

    @Test fun asksOnlyWhenTwoOrMoreExist() {
        val one = ConnectorAccounts.addAccount(ConnectorAccounts.emptyState(), "gmail", "thatscorb98", "thatscorb98@gmail.com").second
        val only = ConnectorAccounts.pickAccount(one, "gmail", "", "chat-1")
        assertEquals("picked", only.status)
        assertEquals("only", only.reason)
        val two = twoGmail()
        val ask = ConnectorAccounts.pickAccount(two, "gmail", "check my inbox", "chat-1")
        assertEquals("ask", ask.status)
        assertTrue(ask.question.contains("thatscorb98@gmail.com"))
        assertTrue(ask.question.contains("corbinjs98@gmail.com"))
        // A different connector with one account never asks.
        val d = ConnectorAccounts.addAccount(two, "drive", "thatscorb98", "thatscorb98@gmail.com").second
        assertEquals("picked", ConnectorAccounts.pickAccount(d, "drive", "find my file", "chat-1").status)
    }

    @Test fun rememberedChoiceIsPerChatOnly() {
        val s = twoGmail()
        val ask = ConnectorAccounts.pickAccount(s, "gmail", "check my inbox", "chat-a")
        assertEquals("ask", ask.status)
        val answered = ConnectorAccounts.answerAccount(s, "gmail", "the corbinjs98 one", "chat-a")
        assertEquals("picked", answered.status)
        assertEquals("corbinjs98@gmail.com", answered.account!!.address)
        val again = ConnectorAccounts.pickAccount(s, "gmail", "now summarize it", "chat-a")
        assertEquals("picked", again.status)
        assertEquals("remembered", again.reason)
        assertEquals("corbinjs98@gmail.com", again.account!!.address)
        // Another chat asks again; nothing is stored forever.
        assertEquals("ask", ConnectorAccounts.pickAccount(s, "gmail", "check my inbox", "chat-b").status)
        ConnectorAccounts.clearChat("chat-a")
        assertEquals("ask", ConnectorAccounts.pickAccount(s, "gmail", "one more", "chat-a").status)
    }

    @Test fun upfrontPhrasePicksAccountAndUnknownPhraseAsks() {
        val s = twoGmail()
        for (text in listOf("use corbinjs98", "the corbinjs98 one", "check mail from corbinjs98@gmail.com")) {
            ConnectorAccounts.clearAllChoices()
            val p = ConnectorAccounts.pickAccount(s, "gmail", text, "chat-x")
            assertEquals(text, "picked", p.status)
            assertEquals("explicit", p.reason)
            assertEquals("corbinjs98@gmail.com", p.account!!.address)
        }
        ConnectorAccounts.clearAllChoices()
        val unknown = ConnectorAccounts.pickAccount(s, "gmail", "use my work email", "chat-x")
        assertEquals("ask", unknown.status)
        assertEquals("unknown", unknown.reason)
        assertTrue(unknown.question.contains("thatscorb98"))
        assertTrue(unknown.question.contains("corbinjs98"))
        // A label phrase works, e.g. "my work github".
        var g = ConnectorAccounts.emptyState()
        g = ConnectorAccounts.addAccount(g, "github", "work", "@workgh").second
        g = ConnectorAccounts.addAccount(g, "github", "personal", "@corbinjs98").second
        val gh = ConnectorAccounts.pickAccount(g, "github", "check my work github", "chat-g")
        assertEquals("picked", gh.status)
        assertEquals("work", gh.account!!.label)
        // Two fits never guess.
        var both = ConnectorAccounts.emptyState()
        both = ConnectorAccounts.addAccount(both, "github", "work", "@workgh").second
        both = ConnectorAccounts.addAccount(both, "github", "work two", "@worktwo").second
        val ambiguous = ConnectorAccounts.pickAccount(both, "github", "use work", "chat-g2")
        assertEquals("ask", ambiguous.status)
    }

    @Test fun perConnectorDefaultRemoveAndDisable() {
        var s = twoGmail()
        s = ConnectorAccounts.addAccount(s, "drive", "thatscorb98", "thatscorb98@gmail.com").second
        s = ConnectorAccounts.addAccount(s, "drive", "corbinjs98", "corbinjs98@gmail.com").second
        val (okD, sD) = ConnectorAccounts.makeDefault(s, "drive", "drive:corbinjs98-gmail-com", now = 2000L)
        // Use the actual ids, not guessed ones, for the default switch.
        val driveAccounts = ConnectorAccounts.accountsFor(s, "drive")
        val corbinDrive = driveAccounts.first { it.address == "corbinjs98@gmail.com" }
        val (ok, s2) = ConnectorAccounts.makeDefault(s, "drive", corbinDrive.id, now = 2001L)
        assertTrue(ok)
        assertEquals(corbinDrive.id, ConnectorAccounts.defaultAccount(s2, "drive")!!.id)
        assertEquals("thatscorb98@gmail.com", ConnectorAccounts.defaultAccount(s2, "gmail")!!.address)
        // Removing one keeps the other and its sign-in.
        val firstGmail = ConnectorAccounts.accountsFor(s2, "gmail").first()
        val (remOk, s3, gone) = ConnectorAccounts.removeAccount(s2, "gmail", firstGmail.id, now = 2002L)
        assertTrue(remOk)
        assertNotNull(gone)
        val left = ConnectorAccounts.accountsFor(s3, "gmail")
        assertEquals(1, left.size)
        assertEquals("corbinjs98@gmail.com", left[0].address)
        assertTrue(left[0].isDefault && left[0].signedIn)
        // Removing the last turns the connector off.
        val (remLast, s4, _) = ConnectorAccounts.removeAccount(s3, "gmail", left[0].id, now = 2003L)
        assertTrue(remLast)
        assertTrue(ConnectorAccounts.accountsFor(s4, "gmail").isEmpty())
        assertFalse(ConnectorAccounts.isEnabled(s4, "gmail"))
        assertTrue(ConnectorAccounts.isEnabled(s4, "drive"))
    }

    private class FakeGmail : GmailOps {
        override suspend fun search(query: String, max: Int): String = "legacy"
        override suspend fun read(id: String): String = "legacy"
        override suspend fun send(to: String, subject: String, body: String): String = "legacy"
        override suspend fun draft(to: String, subject: String, body: String): String = "legacy"
        override suspend fun searchFor(accountEmail: String, query: String, max: Int): String = "INBOX $accountEmail for $query"
        override suspend fun readFor(accountEmail: String, id: String): String = "MESSAGE $id in $accountEmail"
        override suspend fun sendFor(accountEmail: String, to: String, subject: String, body: String): String = "SENT from $accountEmail to $to"
        override suspend fun draftFor(accountEmail: String, to: String, subject: String, body: String): String = "DRAFT in $accountEmail"
    }

    private fun runner(state: Map<String, ConnectorAccountList>, text: String, chat: String, gmail: GmailOps = FakeGmail()): Pair<ToolRunner, java.io.File> {
        val dir = Files.createTempDirectory("p79").toFile()
        val memory = MemoryService(InMemoryBackend())
        val r = ToolRunner(
            memory = memory, files = FileStore(dir, dir), gmailOps = gmail,
            userRequest = text, chatKey = chat, accountsProvider = { state }
        )
        return r to dir
    }

    @Test fun savedResultsCarrySourceAccountAndTwoAccountsDoNotMix() = runBlocking {
        val s = twoGmail()
        val (r1, _) = runner(s, "use corbinjs98", "chat-mix1")
        val out1 = r1.run(ToolCall("gmail_search", JSONObject().put("query", "invoice")))
        assertTrue(out1.ok)
        assertTrue(out1.text.contains("Source: Gmail account corbinjs98 (corbinjs98@gmail.com)."))
        assertTrue(out1.text.contains("INBOX corbinjs98@gmail.com for invoice"))
        assertFalse(out1.text.contains("thatscorb98@gmail.com"))
        val read1 = r1.run(ToolCall("gmail_read", JSONObject().put("id", "m-1")))
        assertTrue(read1.text.contains("Source: Gmail account corbinjs98 (corbinjs98@gmail.com)."))
        assertTrue(read1.text.contains("MESSAGE m-1 in corbinjs98@gmail.com"))
        // Same chat, explicit up-front phrase overrides the remembered account for this task.
        val (r2, _) = runner(s, "use thatscorb98", "chat-mix1")
        val out2 = r2.run(ToolCall("gmail_search", JSONObject().put("query", "standup")))
        assertTrue(out2.text.contains("Source: Gmail account thatscorb98 (thatscorb98@gmail.com)."))
        assertTrue(out2.text.contains("INBOX thatscorb98@gmail.com for standup"))
        assertFalse(out2.text.contains("corbinjs98@gmail.com"))
        // No raw tool names or ids in the plain chat lines.
        assertFalse(out1.text.lines().first().contains("gmail_search"))
    }

    @Test fun syncNewestWinsAndRemovedStaysRemoved() {
        var a = twoGmail(now = 1000L)
        val recordA = ConnectorAccounts.syncRecord(a, "gmail")
        assertFalse(recordA.toString().contains("\"signedIn\":true"))
        // Older empty side receives the list, but signed-in state belongs to the local device.
        val (changed, b1) = ConnectorAccounts.mergeRemote(ConnectorAccounts.emptyState(), "gmail", recordA, emptySet())
        assertTrue(changed)
        assertEquals(2, ConnectorAccounts.accountsFor(b1, "gmail").size)
        assertTrue(ConnectorAccounts.accountsFor(b1, "gmail").none { it.signedIn })
        assertTrue(ConnectorAccounts.accountsFor(b1, "gmail").first().isDefault)
        // Newer local removal beats the older remote list: removed does not come back.
        val second = ConnectorAccounts.accountsFor(a, "gmail")[1]
        val (_, a2, _) = ConnectorAccounts.removeAccount(a, "gmail", second.id, now = 5000L)
        val recordNew = ConnectorAccounts.syncRecord(a2, "gmail")
        val (changedBack, b2) = ConnectorAccounts.mergeRemote(b1, "gmail", recordA, emptySet())
        assertFalse("older remote must not revive a removed account", changedBack)
        val (changedNew, b3) = ConnectorAccounts.mergeRemote(b1, "gmail", recordNew, emptySet())
        assertTrue(changedNew)
        assertEquals(1, ConnectorAccounts.accountsFor(b3, "gmail").size)
        assertEquals("thatscorb98@gmail.com", ConnectorAccounts.accountsFor(b3, "gmail")[0].address)
        // Newer default change wins.
        val first = ConnectorAccounts.accountsFor(a2, "gmail")[0]
        val (_, a3) = ConnectorAccounts.makeDefault(a2, "gmail", first.id, now = 6000L)
        val (_, a4) = ConnectorAccounts.addAccount(a3, "gmail", "corbinjs98", "corbinjs98@gmail.com", true, now = 5999L)
        val recordDefault = ConnectorAccounts.syncRecord(a4, "gmail", now = 6000L)
        val (chg, b4) = ConnectorAccounts.mergeRemote(b3, "gmail", recordDefault, emptySet())
        assertTrue(chg)
        assertEquals(2, ConnectorAccounts.accountsFor(b4, "gmail").size)
    }

    @Test fun abliteratedBlocksPickerAndRemembersNothing() = runBlocking {
        val s = twoGmail()
        ConnectorAccounts.clearAllChoices()
        val pick = ConnectorAccounts.pickAccount(s, "gmail", "use corbinjs98", "chat-ab", incognito = true)
        assertEquals("off", pick.status)
        assertEquals(ConnectorAccounts.ABL_PICKER, pick.line)
        assertTrue(ConnectorAccounts.choiceFor("chat-ab", "gmail").isEmpty())
        val ans = ConnectorAccounts.answerAccount(s, "gmail", "corbinjs98", "chat-ab", incognito = true)
        assertEquals("off", ans.status)
        assertTrue(ConnectorAccounts.choiceFor("chat-ab", "gmail").isEmpty())
        // ToolRunner blocks the picker in Abliterated and does not call the connector.
        val dir = Files.createTempDirectory("p79ab").toFile()
        var called = false
        val fake = object : GmailOps {
            override suspend fun search(query: String, max: Int): String { called = true; return "legacy" }
            override suspend fun read(id: String): String = "legacy"
            override suspend fun send(to: String, subject: String, body: String): String = "legacy"
            override suspend fun draft(to: String, subject: String, body: String): String = "legacy"
            override suspend fun searchFor(accountEmail: String, query: String, max: Int): String { called = true; return "x" }
        }
        val memory = MemoryService(InMemoryBackend())
        val r = ToolRunner(
            memory = memory, files = FileStore(dir, dir), gmailOps = fake,
            userRequest = "use corbinjs98", chatKey = "chat-ab2", accountsProvider = { s },
            incognito = { true }
        )
        val out = r.run(ToolCall("gmail_search", JSONObject().put("query", "x")))
        assertFalse(out.ok)
        assertFalse(called)
        assertTrue(out.text.contains(ConnectorAccounts.ABL_PICKER))
        ConnectorAccounts.clearAllChoices()
        // Options account list is hidden in Abliterated mode.
        val src = java.io.File("src/main/java/com/corbin/pocketagent/ConnectorsActivity.kt").readText()
        assertTrue(src.contains("if (accountMode() == Mode.ABLITERATED)"))
        assertTrue(src.contains("ConnectorAccounts.ABL_PICKER"))
        assertTrue(src.contains("\"Connector accounts\""))
    }

    @Test fun schemaMigrationFromSingleAccountAndCapOfEight() {
        // Old single accounts become one-item lists with that account default; old fields stay in legacy storage.
        val legacy = mapOf(
            "gmail" to JSONObject().put("label", "thatscorb98").put("address", "thatscorb98@gmail.com").put("signedIn", true),
            "drive" to JSONObject().put("label", "thatscorb98").put("address", "thatscorb98@gmail.com").put("signedIn", true),
            "github" to JSONObject().put("login", "thatscorb98-create").put("signedIn", true)
        )
        val migrated = ConnectorAccounts.migrateLegacy(legacy)
        assertEquals(1, ConnectorAccounts.accountsFor(migrated, "gmail").size)
        assertTrue(ConnectorAccounts.accountsFor(migrated, "gmail")[0].isDefault)
        assertTrue(ConnectorAccounts.accountsFor(migrated, "gmail")[0].signedIn)
        assertEquals("thatscorb98@gmail.com", ConnectorAccounts.accountsFor(migrated, "drive")[0].address)
        assertEquals("thatscorb98-create", ConnectorAccounts.accountsFor(migrated, "github")[0].label)
        assertEquals("thatscorb98@gmail.com", legacy["gmail"]!!.getString("address"))
        val db = java.io.File("src/main/java/com/corbin/pocketagent/MemoryDb.kt").readText()
        assertTrue(db.contains("private const val VERSION = 33"))
        assertTrue(db.contains("connector_accounts"))
        assertTrue(db.contains("oldVersion < 32"))
        assertTrue(db.contains("oldVersion in 4 until 31"))
        assertTrue(db.contains("always_allow TEXT NOT NULL DEFAULT ''"))
        val sync = java.io.File("src/main/java/com/corbin/pocketagent/Sync.kt").readText()
        assertTrue(sync.contains("ConnectorAccounts.RECORD_PREFIX"))
        assertTrue(sync.contains("ConnectorAccounts.mergeRemote"))
        val google = java.io.File("src/main/java/com/corbin/pocketagent/GoogleOAuth.kt").readText()
        assertTrue(google.contains("accessTokenFor"))
        assertTrue(google.contains("disconnectAccount"))
        val gradle = java.io.File("build.gradle.kts").takeIf { it.exists() }?.readText() ?: java.io.File("app/build.gradle.kts").readText()
        assertTrue(gradle.contains("versionCode = 101"))
        assertTrue(gradle.contains("versionName = \"1.76.0\""))
        // Cap is 8 accounts per connector.
        var s = ConnectorAccounts.emptyState()
        for (i in 1..8) {
            val (ok, next) = ConnectorAccounts.addAccount(s, "github", "acct$i", "@acct$i")
            assertTrue("account $i", ok)
            s = next
        }
        assertEquals(8, ConnectorAccounts.accountsFor(s, "github").size)
        val (over, still) = ConnectorAccounts.addAccount(s, "github", "acct9", "@acct9")
        assertFalse(over)
        assertEquals(8, ConnectorAccounts.accountsFor(still, "github").size)
    }
}
