package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class Piece46Test {
    private class BotBackend(private val bot: Bot) : MemoryBackend by InMemoryBackend() {
        override fun permissionBot(id: Long): Bot? = if (id == bot.id) bot else null
    }

    private class FakeGmailOps : GmailOps {
        var calls = 0
        override suspend fun search(query: String, max: Int): String { calls++; return "Gmail result for $query" }
        override suspend fun read(id: String): String { calls++; return "Message $id" }
        override suspend fun send(to: String, subject: String, body: String): String { calls++; return "Sent" }
        override suspend fun draft(to: String, subject: String, body: String): String { calls++; return "Draft saved" }
    }

    private class FakeVaultOps(private val entries: List<VaultToolEntry>) : VaultToolOps {
        var calls = 0
        override suspend fun search(query: String): VaultToolLookup {
            calls++
            val logins = entries.map { VaultLogin(it.id, it.site, it.url, it.username, it.note) }
            return VaultToolLookup(VaultRules.search(logins, query).map { VaultToolEntry(it.id, it.site, it.url, it.username, it.note) })
        }
    }

    private fun runner(memory: MemoryService, extra: Map<String, Any?> = emptyMap()): ToolRunner {
        val dir = java.nio.file.Files.createTempDirectory("p46").toFile()
        return ToolRunner(
            memory = memory,
            files = FileStore(dir, dir),
            gmailOps = extra["gmail"] as? GmailOps ?: FakeGmailOps(),
            vaultOps = extra["vault"] as? VaultToolOps ?: FakeVaultOps(emptyList()),
            onBlocked = extra["onBlocked"] as? (String) -> Unit
        )
    }

    @Test
    fun defaultExistingBotAllowsEverythingAndUsesSameWords() {
        val old = Bot(2, "Scout", "Research", "green")
        assertEquals("", old.denyApps)
        assertEquals("", old.denyVault)
        assertEquals("", old.denyTools)
        assertEquals("Everything is allowed for this bot. Turn off anything it should not use.", BotPermissions.summaryLine(old))
        assertEquals(null, BotPermissions.blockedLine(old, "remember"))
        assertTrue(BotPermissions.appAllowed(old, "gmail"))
        assertTrue(BotPermissions.vaultAllowed(old, 7))
        assertEquals("Apps: off", BotPermissions.ABLITERATED_APPS)
        assertEquals("Vault: off", BotPermissions.ABLITERATED_VAULT)
        assertEquals("Tools: off", BotPermissions.ABLITERATED_TOOLS)
        assertEquals("gmail", BotPermissions.appForTool("gmail_search"))
        assertEquals("mcp", BotPermissions.appForTool("mcp_call"))
        assertEquals("workshop", BotPermissions.appForTool("mail_send"))
        assertEquals(null, BotPermissions.appForTool(BotPermissions.VAULT_TOOL))
        assertTrue(BotPermissions.TOOL_NAMES.contains(BotPermissions.VAULT_TOOL))
        assertTrue(OptionsMap.botRows("Rook", false).any { it.target == OptionsMap.TARGET_BOT_PERMISSIONS })
        // Older sync records have blank deny fields and stay all allowed.
        val row = SyncBotRow(2, "Scout", "Research", "green", false, 5L)
        assertEquals("", row.denyApps)
        assertEquals("", row.denyVault)
        assertEquals("", row.denyTools)
        assertEquals("gmail,mcp", BotPermissions.encodeDeny(listOf("gmail", "mcp")))
    }

    @Test
    fun blockedToolIsRefusedLoggedAndAllowedBotStillWorks() = runBlocking {
        val scout = Bot(2, "Scout", "Research", "green", denyTools = "remember")
        val writer = Bot(3, "Writer", "Text", "amber")
        val log = mutableListOf<String>()
        val memory = MemoryService(BotBackend(scout), botId = 2)
        val r = runner(memory, mapOf("onBlocked" to { line: String -> log.add(line); Unit }))
            .run(ToolCall("remember", JSONObject().put("text", "Scout secret")))
        assertFalse(r.ok)
        assertEquals("Blocked for Scout: tool remember is off for this bot.", r.text)
        assertEquals(listOf(r.text), log)
        assertTrue(memory.facts().isEmpty())
        val allowedMemory = MemoryService(BotBackend(writer), botId = 3)
        val ok = runner(allowedMemory).run(ToolCall("remember", JSONObject().put("text", "Writer fact")))
        assertTrue(ok.ok)
        assertTrue(ok.text.startsWith("Remembered: Writer fact"))
        assertEquals(1, allowedMemory.facts().size)
    }

    @Test
    fun blockedAppStopsGmailBeforeItRunsAndAllowedBotCallsIt() = runBlocking {
        val scout = Bot(2, "Scout", "Research", "green", denyApps = "gmail")
        val writer = Bot(3, "Writer", "Text", "amber")
        val scoutGmail = FakeGmailOps()
        val log = mutableListOf<String>()
        val r = runner(
            MemoryService(BotBackend(scout), botId = 2),
            mapOf("gmail" to scoutGmail, "onBlocked" to { line: String -> log.add(line); Unit })
        ).run(ToolCall("gmail_search", JSONObject().put("query", "from:bank")))
        assertFalse(r.ok)
        assertEquals("Blocked for Scout: app Gmail is off for this bot (gmail_search).", r.text)
        assertEquals(0, scoutGmail.calls)
        assertEquals(listOf(r.text), log)
        val writerGmail = FakeGmailOps()
        val ok = runner(MemoryService(BotBackend(writer), botId = 3), mapOf("gmail" to writerGmail))
            .run(ToolCall("gmail_search", JSONObject().put("query", "from:bank")))
        assertTrue(ok.ok)
        assertEquals(1, writerGmail.calls)
        assertEquals("Gmail result for from:bank", ok.text)
    }

    @Test
    fun blockedVaultItemCannotBeReadWhileAllowedEntryAndOtherBotWork() = runBlocking {
        val scout = Bot(2, "Scout", "Research", "green", denyVault = "2")
        val writer = Bot(3, "Writer", "Text", "amber")
        val entries = listOf(
            VaultToolEntry(1, "SauceDemo", "https://saucedemo.com", "corbin", "Shop test"),
            VaultToolEntry(2, "Bank", "https://bank.example", "corbin-bank", "Savings")
        )
        val vault = FakeVaultOps(entries)
        val log = mutableListOf<String>()
        val memory = MemoryService(BotBackend(scout), botId = 2)
        val r = runner(memory, mapOf("vault" to vault, "onBlocked" to { line: String -> log.add(line); Unit }))
        val allowed = r.run(ToolCall("vault_get", JSONObject().put("query", "SauceDemo")))
        assertTrue(allowed.ok)
        assertTrue(allowed.text.contains("Saved login: SauceDemo"))
        assertTrue(allowed.text.contains("Username: corbin"))
        assertTrue(allowed.text.contains("Password stays hidden"))
        assertTrue(log.isEmpty())
        val denied = r.run(ToolCall("vault_get", JSONObject().put("query", "Bank")))
        assertFalse(denied.ok)
        assertEquals("Blocked for Scout: Vault item \"Bank\" is off for this bot.", denied.text)
        assertFalse(denied.text.contains("corbin-bank"))
        assertEquals(listOf(denied.text), log)
        // A query that matches both a blocked and an allowed entry returns no entry data.
        val both = r.run(ToolCall("vault_get", JSONObject().put("query", "")))
        assertFalse(both.ok)
        assertFalse(both.text.contains("SauceDemo"))
        val writerAllowed = runner(
            MemoryService(BotBackend(writer), botId = 3),
            mapOf("vault" to vault)
        ).run(ToolCall("vault_get", JSONObject().put("query", "Bank")))
        assertTrue(writerAllowed.ok)
        assertTrue(writerAllowed.text.contains("Saved login: Bank"))
        assertTrue(writerAllowed.text.contains("Username: corbin-bank"))
        assertNotNull(vault)
    }
}
